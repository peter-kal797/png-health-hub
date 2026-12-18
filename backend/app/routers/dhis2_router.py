from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from datetime import datetime
import httpx
import base64
import uuid
import random
import string

from ..database import get_db
from ..models import Patient, Encounter, Vaccination
from ..security.rbac import MO_or_admin, CHW_or_above, CurrentUser
from ..config import settings

router = APIRouter(prefix="/api/v1/dhis2", tags=["dhis2"])


def generate_dhis2_uid() -> str:
    first_char = random.choice(string.ascii_letters)
    rest = ''.join(random.choices(string.ascii_letters + string.digits, k=10))
    return first_char + rest


@router.get("/summary")
async def dhis2_summary(
    db: AsyncSession = Depends(get_db),
    user: CurrentUser = Depends(MO_or_admin),
):
    province_q = await db.execute(
        select(Patient.home_province, func.count(Patient.patient_id)).group_by(Patient.home_province)
    )
    by_province = [{"province": r[0], "count": r[1]} for r in province_q.all()]

    diag_q = await db.execute(
        select(Encounter.diagnosis, func.count(Encounter.encounter_id))
        .group_by(Encounter.diagnosis)
        .order_by(func.count(Encounter.encounter_id).desc())
        .limit(20)
    )
    by_diagnosis = [{"diagnosis": r[0], "count": r[1]} for r in diag_q.all()]

    vax_q = await db.execute(
        select(Vaccination.vaccine_name, func.count(Vaccination.id)).group_by(Vaccination.vaccine_name)
    )
    by_vaccine = [{"vaccine": r[0], "count": r[1]} for r in vax_q.all()]

    return {
        "generated_at": datetime.utcnow().isoformat(),
        "reporting_period": datetime.utcnow().strftime("%Y-%m"),
        "dataElements": {
            "totalPatients": await db.scalar(select(func.count(Patient.patient_id))),
            "totalEncounters": await db.scalar(select(func.count(Encounter.encounter_id))),
            "totalVaccinations": await db.scalar(select(func.count(Vaccination.id))),
        },
        "byProvince": by_province,
        "byDiagnosis": by_diagnosis,
        "byVaccine": by_vaccine,
    }


@router.post("/export")
async def export_to_dhis2(
    db: AsyncSession = Depends(get_db),
    user: CurrentUser = Depends(CHW_or_above),
):
    """Push aggregate counts to DHIS2 Data Value Sets API."""
    summary = await dhis2_summary(db, user)

    DATA_ELEMENT_MAP = {
        "totalPatients": "fbfJHSPpUQD",
        "totalEncounters": "cYeuwXTCPkU",
        "totalVaccinations": "Jtf34kNZhzP",
    }
    ORG_UNIT = settings.DHIS2_TRACKER_ORG_UNIT_UID

    data_values = []
    for key, value in summary["dataElements"].items():
        if key in DATA_ELEMENT_MAP and value is not None:
            data_values.append({
                "dataElement": DATA_ELEMENT_MAP[key],
                "orgUnit": ORG_UNIT,
                "value": str(value),
            })

    payload = {
        "dataSet": "pBOMPrpg1QX",
        "period": summary["reporting_period"].replace("-", ""),
        "orgUnit": ORG_UNIT,
        "dataValues": data_values,
    }

    auth_string = f"{settings.DHIS2_USERNAME}:{settings.DHIS2_PASSWORD}"
    auth_header = base64.b64encode(auth_string.encode()).decode()
    headers = {
        "Authorization": f"Basic {auth_header}",
        "Content-Type": "application/json",
    }

    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{settings.DHIS2_URL}/api/dataValueSets",
                json=payload,
                headers=headers,
                timeout=10.0,
            )

        if response.status_code not in [200, 201]:
            raise HTTPException(
                status_code=500,
                detail=f"DHIS2 Error: {response.text}",
            )

        return {
            "status": "success",
            "message": "Data exported to DHIS2 successfully",
            "dhis2_response": response.json(),
        }
    except httpx.RequestError as exc:
        raise HTTPException(status_code=502, detail=f"DHIS2 Connection Error: {exc}")


@router.post("/tracker/push/{encounter_id}")
async def push_to_tracker(
    encounter_id: str,
    db: AsyncSession = Depends(get_db),
    user: CurrentUser = Depends(CHW_or_above),
):
    enc_q = await db.execute(select(Encounter).where(Encounter.encounter_id == encounter_id))
    encounter = enc_q.scalar_one_or_none()
    if not encounter:
        raise HTTPException(status_code=404, detail="Encounter not found")

    pat_q = await db.execute(select(Patient).where(Patient.patient_id == encounter.patient_id))
    patient = pat_q.scalar_one_or_none()

    sys_bp = None
    dia_bp = None
    if encounter.blood_pressure and "/" in encounter.blood_pressure:
        parts = encounter.blood_pressure.split("/")
        sys_bp = parts[0].strip()
        dia_bp = parts[1].strip()

    data_values = []
    if sys_bp:
        data_values.append({"dataElement": settings.DHIS2_ELEMENT_SYSTOLIC, "value": sys_bp})
    if dia_bp:
        data_values.append({"dataElement": settings.DHIS2_ELEMENT_DIASTOLIC, "value": dia_bp})
    if encounter.medications_prescribed and encounter.medications_prescribed != "None":
        data_values.append({"dataElement": settings.DHIS2_ELEMENT_MEDS, "value": encounter.medications_prescribed})

    tei_id = generate_dhis2_uid()
    enrollment_id = generate_dhis2_uid()
    event_id = generate_dhis2_uid()
    current_date = datetime.utcnow().strftime("%Y-%m-%d")

    event_payload = {
        "trackedEntities": [
            {
                "trackedEntity": tei_id,
                "trackedEntityType": "woQGZGvSQJt",
                "orgUnit": settings.DHIS2_TRACKER_ORG_UNIT_UID,
                "attributes": [
                    {"attribute": "tPiycyHdxNH", "value": patient.patient_id},
                    {"attribute": "XgLygYbMseO", "value": patient.first_name},
                    {"attribute": "jgyUlleYQri", "value": patient.last_name},
                    {"attribute": "XdewKopCrfh", "value": patient.date_of_birth.isoformat()},
                ],
                "enrollments": [
                    {
                        "enrollment": enrollment_id,
                        "program": settings.DHIS2_TRACKER_PROGRAM_UID,
                        "orgUnit": settings.DHIS2_TRACKER_ORG_UNIT_UID,
                        "trackedEntityType": "woQGZGvSQJt",
                        "enrolledAt": current_date,
                        "occurredAt": current_date,
                        "status": "ACTIVE",
                        "events": [
                            {
                                "event": event_id,
                                "program": settings.DHIS2_TRACKER_PROGRAM_UID,
                                "programStage": settings.DHIS2_TRACKER_STAGE_UID,
                                "orgUnit": settings.DHIS2_TRACKER_ORG_UNIT_UID,
                                "occurredAt": datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%S.000"),
                                "status": "COMPLETED",
                                "dataValues": data_values,
                            }
                        ],
                    }
                ],
            }
        ]
    }

    auth_string = f"{settings.DHIS2_USERNAME}:{settings.DHIS2_PASSWORD}"
    auth_header = base64.b64encode(auth_string.encode()).decode()
    headers = {
        "Authorization": f"Basic {auth_header}",
        "Content-Type": "application/json",
    }

    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{settings.DHIS2_URL}/api/tracker",
                json=event_payload,
                headers=headers,
                timeout=10.0,
            )

        if response.status_code not in [200, 201]:
            raise HTTPException(
                status_code=response.status_code,
                detail=f"DHIS2 Rejected the payload: {response.text}",
            )

        return {
            "status": "success",
            "message": "Encounter pushed to DHIS2 Tracker successfully",
            "dhis2_response": response.json(),
        }
    except httpx.RequestError as exc:
        raise HTTPException(status_code=502, detail=f"DHIS2 Connection Error: {exc}")