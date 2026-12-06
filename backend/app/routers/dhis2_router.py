from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from datetime import datetime
import httpx
import base64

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
    by_province = [{"province": r[0] or "Unknown", "count": r[1]} for r in province_q.all()]

    diag_q = await db.execute(
        select(Encounter.diagnosis, func.count(Encounter.encounter_id))
        .group_by(Encounter.diagnosis)
        .order_by(func.count(Encounter.encounter_id).desc())
        .limit(20)
    )
    by_diagnosis = [{"diagnosis": r[0] or "Unknown", "count": r[1]} for r in diag_q.all()]

    vax_q = await db.execute(
        select(Vaccination.vaccine_name, func.count(Vaccination.id)).group_by(Vaccination.vaccine_name)
    )
    by_vaccine = [{"vaccine": r[0] or "Unknown", "count": r[1]} for r in vax_q.all()]

    return {
        "generated_at": datetime.utcnow().isoformat(),
        "reporting_period": datetime.utcnow().strftime("%Y-%m"),
        "dataElements": {
            "totalPatients": await db.scalar(select(func.count(Patient.patient_id))) or 0,
            "totalEncounters": await db.scalar(select(func.count(Encounter.encounter_id))) or 0,
            "totalVaccinations": await db.scalar(select(func.count(Vaccination.id))) or 0,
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
    # 1. Get the summary data using the function above
    summary = await dhis2_summary(db, user)
    
    # 2. Map local data to DHIS2 Data Elements
    DATA_ELEMENT_MAP = {
        "totalPatients": "fbfJHSPpUQD",
        "totalEncounters": "cYeuwXTCPkU",
        "totalVaccinations": "Jtf34kNZhzP"
    }
    ORG_UNIT = "DiszpKrYNg8"
    
    # 3. Build the DHIS2 dataValueSet payload
    data_values = []
    for key, value in summary["dataElements"].items():
        if key in DATA_ELEMENT_MAP and value is not None:
            data_values.append({
                "dataElement": DATA_ELEMENT_MAP[key],
                "orgUnit": ORG_UNIT,
                "value": str(value)
            })

    payload = {
        "dataSet": "pBOMPrpg1QX",
        "period": summary["reporting_period"].replace("-", ""),
        "orgUnit": ORG_UNIT,
        "dataValues": data_values
    }

    # 4. Send to DHIS2 using Basic Auth
    auth_string = f"{settings.DHIS2_USERNAME}:{settings.DHIS2_PASSWORD}"
    auth_header = base64.b64encode(auth_string.encode()).decode()
    
    headers = {
        "Authorization": f"Basic {auth_header}",
        "Content-Type": "application/json"
    }

    try:
        async with httpx.AsyncClient() as client:
            response = await client.post(
                f"{settings.DHIS2_URL}/api/dataValueSets",
                json=payload,
                headers=headers,
                timeout=10.0
            )

        # THIS BLOCK IS NOW PROPERLY ALIGNED
        if response.status_code not in [200, 201]:
            error_detail = "DHIS2 rejected the payload. Check your Data Element UIDs."
            try:
                error_json = response.json()
                if "message" in error_json:
                    error_detail = error_json["message"]
            except Exception:
                pass
            
            raise HTTPException(
                status_code=response.status_code, 
                detail=error_detail
            )
            
        return {
            "status": "success", 
            "message": "Data exported to DHIS2 successfully",
            "dhis2_response": response.json()
        }
    except httpx.RequestError as exc:
        raise HTTPException(status_code=502, detail=f"DHIS2 Connection Error: {exc}")