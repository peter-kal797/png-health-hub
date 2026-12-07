from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from uuid import UUID
import datetime

from ..database import get_db
from ..models import Patient, Vaccination, MaternalRecord, NutritionRecord, DOTSLog
from ..schemas import VaccinationIn, VaccinationOut, MaternalRecordIn, MaternalRecordOut
from ..security.rbac import CHW_or_above, CurrentUser

router = APIRouter(prefix="/api/v1/clinical", tags=["clinical"])

# ==========================================
# 1. VACCINATIONS
# ==========================================
@router.post("/vaccinations", response_model=VaccinationOut, status_code=201)
async def add_vaccination(
    body: VaccinationIn,
    db: AsyncSession = Depends(get_db),
    user: CurrentUser = Depends(CHW_or_above),
):
    """
    Records a new vaccination event for a specific patient.
    """
    # Ensure the patient actually exists before attaching a record
    pq = await db.execute(select(Patient).where(Patient.patient_id == body.patient_id))
    if not pq.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Patient not found. Cannot attach vaccination.")

    vax = Vaccination(**body.model_dump())
    db.add(vax)
    await db.commit()
    await db.refresh(vax)
    return vax

@router.get("/vaccinations/{patient_id}", response_model=list[VaccinationOut])
async def list_vaccinations(
    patient_id: str,
    db: AsyncSession = Depends(get_db),
    user: CurrentUser = Depends(CHW_or_above),
):
    """
    Retrieves the full vaccination history for a patient, newest first.
    """
    q = await db.execute(
        select(Vaccination)
        .where(Vaccination.patient_id == patient_id)
        .order_by(Vaccination.date_administered.desc())
    )
    return q.scalars().all()

# ==========================================
# 2. MATERNAL HEALTH (ANC)
# ==========================================
@router.post("/maternal", response_model=MaternalRecordOut, status_code=201)
async def add_maternal_record(
    body: MaternalRecordIn,
    db: AsyncSession = Depends(get_db),
    user: CurrentUser = Depends(CHW_or_above),
):
    """
    Records an Antenatal Care (ANC) visit. Includes BP, weight, and fetal HR.
    """
    pq = await db.execute(select(Patient).where(Patient.patient_id == body.patient_id))
    if not pq.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Patient not found. Cannot attach maternal record.")

    rec = MaternalRecord(**body.model_dump())
    db.add(rec)
    await db.commit()
    await db.refresh(rec)
    return rec

@router.get("/maternal/{patient_id}", response_model=list[MaternalRecordOut])
async def list_maternal_records(
    patient_id: str,
    db: AsyncSession = Depends(get_db),
    user: CurrentUser = Depends(CHW_or_above),
):
    """
    Retrieves the ANC history for a patient.
    """
    q = await db.execute(
        select(MaternalRecord)
        .where(MaternalRecord.patient_id == patient_id)
        .order_by(MaternalRecord.visit_date.desc())
    )
    return q.scalars().all()

# ==========================================
# 3. NUTRITION / MUAC (VHA Focus)
# ==========================================
@router.post("/nutrition", status_code=201)
async def add_nutrition_record(
    body: dict,
    db: AsyncSession = Depends(get_db),
    user: CurrentUser = Depends(CHW_or_above),
):
    """
    Records a MUAC (Mid-Upper Arm Circumference) measurement.
    Automatically calculates SAM/MAM status based on WHO guidelines.
    """
    muac = body.get("muac_cm", 0)
    status = "NORMAL"
    
    # WHO Thresholds for children 6-59 months
    if muac > 0 and muac < 11.5:
        status = "SAM" # Severe Acute Malnutrition
    elif muac < 12.5:
        status = "MAM" # Moderate Acute Malnutrition

    rec = NutritionRecord(
        patient_id=body["patient_id"],
        muac_cm=muac,
        weight_kg=body.get("weight_kg"),
        height_cm=body.get("height_cm"),
        status=status
    )
    db.add(rec)
    await db.commit()
    await db.refresh(rec)
    return rec

@router.get("/nutrition/{patient_id}")
async def list_nutrition_records(
    patient_id: str,
    db: AsyncSession = Depends(get_db),
    user: CurrentUser = Depends(CHW_or_above),
):
    """
    Retrieves the nutrition screening history for a patient.
    """
    q = await db.execute(select(NutritionRecord).where(NutritionRecord.patient_id == patient_id).order_by(NutritionRecord.created_at.desc()))
    return q.scalars().all()

# ==========================================
# 4. TB DOTS TRACKER
# ==========================================
@router.post("/dots", status_code=201)
async def add_dots_log(
    body: dict,
    db: AsyncSession = Depends(get_db),
    user: CurrentUser = Depends(CHW_or_above),
):
    """
    Logs a Directly Observed Treatment (DOTS) event for a TB patient.
    """
    obs_date = body.get("observed_date") or datetime.date.today().isoformat()
    
    rec = DOTSLog(
        patient_id=body["patient_id"],
        observed_by=body.get("observed_by") or user.full_name or "CHW",
        observed_date=obs_date
    )
    db.add(rec)
    await db.commit()
    await db.refresh(rec)
    return rec

@router.get("/dots/{patient_id}")
async def list_dots_logs(
    patient_id: str,
    db: AsyncSession = Depends(get_db),
    user: CurrentUser = Depends(CHW_or_above),
):
    """
    Retrieves the DOTS adherence history for a patient.
    """
    q = await db.execute(select(DOTSLog).where(DOTSLog.patient_id == patient_id).order_by(DOTSLog.observed_date.desc()))
    return q.scalars().all()