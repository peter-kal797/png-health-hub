from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from datetime import datetime
import httpx
import base64
import uuid

from ..database import get_db
from ..models import Patient, Encounter, Vaccination
from ..security.rbac import MO_or_admin, CHW_or_above, CurrentUser
from ..config import settings

router = APIRouter(prefix="/api/v1/dhis2", tags=["dhis2"])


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


@router.post("/tracker/push/{encounter_id}/")  # <--- ADDED TRAILING SLASH
async def push_to_tracker(
    encounter_id: str,
    db: AsyncSession = Depends(get_db),
    user: CurrentUser = Depends(CHW_or_above),
):
    """
    Pushes a single clinical encounter to the DHIS2 Tracker API.
    """
    # 1. Fetch the encounter and associated patient from local DB
    enc_q = await db.execute(select(Encounter).where(Encounter.encounter_id == encounter_id))
    encounter = enc_q.scalar_one_or_none()
    if not encounter:
        raise HTTPException(status_code=404, detail="Encounter not found")

    pat_q = await db.execute(select(Patient).where(Patient.patient_id == encounter.patient_id))
    patient = pat_q.scalar_one_or_none()

    # 2. Build the DHIS2 Tracker Event payload
    # Note: DHIS2 requires specific 11-character UIDs for every Data Element (field).
    # We are using placeholders here. When you have the real UIDs from the demo server, replace them.
    event_payload = {
        "events": [
            {
                "event": str(uuid.uuid4()),
                "program": settings.DHIS2_TRACKER_PROGRAM_UID,
                "programStage": "dummy_stage_uid",  # Needs real UID of the Program Stage
                "orgUnit": settings.DHIS2_TRACKER_ORG_UNIT_UID,
                "occurredAt": datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%S.000"),
                "status": "COMPLETED",
                "trackedEntityInstance": patient.patient_id,  # We use our patient_id as the TEI
                "dataValues": [
                    # Map our local fields to DHIS2 Data Element UIDs
                    {"dataElement": "dummy_element_symptoms", "value": encounter.symptoms},
                    {"dataElement": "dummy_element_diagnosis", "value": encounter.diagnosis},
                    {"dataElement": "dummy_element_meds", "value": encounter.medications_prescribed},
                ]
            }
        ]
    }

    # 3. Send to DHIS2
    auth_string = f"{settings.DHIS2_USERNAME}:{settings.DHIS2_PASSWORD}"
    auth_header = base64.b64encode(auth_string.encode()).decode()
    headers = {
        "Authorization": f"Basic {auth_header}",
        "Content-Type": "application/json"
    }

    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{settings.DHIS2_URL}/api/tracker/events",
                json=event_payload,
                headers=headers,
                timeout=10.0
            )

        if response.status_code not in [200, 201]:
            raise HTTPException(
                status_code=response.status_code, 
                detail=f"DHIS2 Rejected the payload: {response.text}"
            )
            
        return {
            "status": "success", 
            "message": "Encounter pushed to DHIS2 Tracker successfully",
            "dhis2_response": response.json()
        }
    except httpx.RequestError as exc:
        raise HTTPException(status_code=502, detail=f"DHIS2 Connection Error: {exc}")