from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from pydantic import BaseModel
import bcrypt

from ..database import get_db
from ..models import User
from ..schemas import LoginRequest, TokenResponse
from ..security.jwt_handler import create_access_token
from ..security.rbac import Admin_only, CurrentUser

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


def _hash_password(pw: str) -> str:
    """Hashes a plaintext password using bcrypt."""
    return bcrypt.hashpw(pw.encode(), bcrypt.gensalt()).decode()


def verify_password(pw: str, hashed: str) -> bool:
    """Verifies a plaintext password against a bcrypt hash."""
    try:
        return bcrypt.checkpw(pw.encode(), hashed.encode())
    except ValueError:
        return False


@router.post("/login", response_model=TokenResponse)
async def login(body: LoginRequest, db: AsyncSession = Depends(get_db)):
    """
    Authenticates a user and returns a signed JWT token.
    Also returns the user's role so the frontend can apply role-based UI.
    """
    q = await db.execute(
        select(User).where(User.username == body.username, User.is_active.is_(True))
    )
    user = q.scalar_one_or_none()
    if not user or not verify_password(body.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid credentials"
        )

    # Create the JWT with the user's role and facility embedded in the payload
    token = create_access_token(
        subject=str(user.user_id),
        role=user.role,
        facility=user.facility_name,
        full_name=user.full_name,
    )

    # Return the token + role so the frontend can adjust the UI
    return TokenResponse(
        access_token=token,
        role=user.role,
        full_name=user.full_name,
        facility=user.facility_name,
    )


# ==========================================
# ADMIN: CREATE USER
# ==========================================
class CreateUserRequest(BaseModel):
    username: str
    password: str
    full_name: str
    role: str
    facility_name: str


@router.post("/users")
async def create_user(
    body: CreateUserRequest,
    db: AsyncSession = Depends(get_db),
    admin: CurrentUser = Depends(Admin_only),
):
    """Allows a SystemAdmin to provision a new user account."""
    if body.role not in ["CommunityHealthWorker", "MedicalOfficer", "SystemAdmin"]:
        raise HTTPException(status_code=400, detail="Invalid role")

    existing = await db.execute(select(User).where(User.username == body.username))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=409, detail="Username already exists")

    new_user = User(
        username=body.username,
        password_hash=_hash_password(body.password),
        full_name=body.full_name,
        role=body.role,
        facility_name=body.facility_name,
    )
    db.add(new_user)
    await db.commit()
    return {"status": "created", "username": body.username, "role": body.role}