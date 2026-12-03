from fastapi import APIRouter, Depends
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from datetime import datetime, timedelta

from ..database import get_db
from ..models import Patient, Encounter
from ..security.rbac import CHW_or_above, CurrentUser

router = APIRouter(prefix="/api/v1/analytics", tags=["analytics"])

@router.get("")
async def get_analytics(
    db: AsyncSession = Depends(get_db),
    user: CurrentUser = Depends(CHW_or_above),
):
    # 1. Count total patients
    patient_count = await db.scalar(select(func.count()).select_from(Patient))
    
    # 2. Count total encounters
    encounter_count = await db.scalar(select(func.count()).select_from(Encounter))
    
    # 3. Get top 5 diagnoses
    diag_query = (
        select(Encounter.diagnosis, func.count(Encounter.diagnosis).label("count"))
        .where(Encounter.diagnosis.isnot(None))
        .group_by(Encounter.diagnosis)
        .order_by(func.count(Encounter.diagnosis).desc())
        .limit(5)
    )
    diag_res = await db.execute(diag_query)
    top_diagnoses = [{"diagnosis": row[0], "count": row[1]} for row in diag_res.all()]

    # 4. Get Encounters for the last 7 days (For the Line Chart)
    # Note: This assumes your DB uses standard timestamps
    seven_days_ago = datetime.utcnow() - timedelta(days=7)
    
    timeline_query = (
        select(func.date(Encounter.created_at).label('date'), func.count(Encounter.encounter_id))
        .where(Encounter.created_at >= seven_days_ago)
        .group_by(func.date(Encounter.created_at))
        .order_by(func.date(Encounter.created_at))
    )
    timeline_res = await db.execute(timeline_query)
    
    # Format dates as strings for the chart
    timeline_data = [
        {"date": str(row[0]), "count": row[1]} 
        for row in timeline_res.all()
    ]

    return {
        "total_patients": patient_count or 0,
        "total_encounters": encounter_count or 0,
        "top_diagnoses": top_diagnoses,
        "timeline": timeline_data
    }