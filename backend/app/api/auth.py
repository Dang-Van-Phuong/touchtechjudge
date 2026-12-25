from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_client_ip, get_current_user, require_super_admin
from app.core.audit import write_audit_log
from app.core.security import (
    VALID_ROLES,
    create_access_token,
    hash_password,
    rate_limiter,
    verify_password,
)
from app.database import get_db
from app.models.user import User
from app.schemas.common import LoginRequest, TokenResponse, UserCreate, UserOut, UserUpdate

router = APIRouter(prefix="/api/auth", tags=["Xác thực & Tài khoản"])


@router.post("/login", response_model=TokenResponse)
async def login(payload: LoginRequest, request: Request, db: AsyncSession = Depends(get_db)) -> TokenResponse:
    ip = get_client_ip(request)
    allowed, retry_after = rate_limiter.check(f"login:{ip}:{payload.username}", limit=20, window_seconds=60)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Quá nhiều lần đăng nhập. Vui lòng thử lại sau {retry_after} giây.",
        )

    user = (
        await db.execute(select(User).where(User.username == payload.username.strip()))
    ).scalar_one_or_none()

    if not user or not verify_password(payload.password, user.password_hash):
        await write_audit_log(
            db,
            action="auth.login_failed",
            resource_type="user",
            message=f"Đăng nhập thất bại cho tài khoản '{payload.username}'.",
            ip_address=ip,
            severity="warning",
        )
        await db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Tên đăng nhập hoặc mật khẩu không chính xác.",
        )
    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Tài khoản đã bị khóa.",
        )

    token = create_access_token(subject=user.id, role=user.role, username=user.username)
    await write_audit_log(
        db,
        user=user,
        action="auth.login",
        resource_type="user",
        resource_id=user.id,
        message=f"Người dùng '{user.username}' ({user.role}) đăng nhập thành công.",
        ip_address=ip,
    )
    await db.commit()
    return TokenResponse(access_token=token, user=UserOut.model_validate(user))


@router.get("/me", response_model=UserOut)
async def get_me(user: User = Depends(get_current_user)) -> UserOut:
    return UserOut.model_validate(user)


@router.get("/users", response_model=list[UserOut])
async def list_users(
    _admin: User = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
) -> list[UserOut]:
    users = (await db.execute(select(User).order_by(User.created_at.desc()))).scalars().all()
    return [UserOut.model_validate(u) for u in users]


@router.post("/users", response_model=UserOut, status_code=status.HTTP_201_CREATED)
async def create_user(
    payload: UserCreate,
    request: Request,
    admin: User = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
) -> UserOut:
    if payload.role not in VALID_ROLES:
        raise HTTPException(status_code=400, detail="Vai trò người dùng không hợp lệ.")
    dup = (
        await db.execute(
            select(User).where((User.username == payload.username) | (User.email == payload.email))
        )
    ).scalar_one_or_none()
    if dup:
        raise HTTPException(status_code=409, detail="Tên đăng nhập hoặc email đã tồn tại.")

    user = User(
        username=payload.username.strip(),
        email=payload.email.strip(),
        full_name=payload.full_name.strip(),
        password_hash=hash_password(payload.password),
        role=payload.role,
        contestant_sbd=payload.contestant_sbd,
        is_active=payload.is_active,
    )
    db.add(user)
    await db.flush()
    await write_audit_log(
        db,
        user=admin,
        action="user.create",
        resource_type="user",
        resource_id=user.id,
        message=f"Tạo tài khoản '{user.username}' với vai trò '{user.role}'.",
        ip_address=get_client_ip(request),
    )
    await db.commit()
    return UserOut.model_validate(user)


@router.patch("/users/{user_id}", response_model=UserOut)
async def update_user(
    user_id: str,
    payload: UserUpdate,
    request: Request,
    admin: User = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
) -> UserOut:
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="Không tìm thấy người dùng.")
    if payload.role is not None:
        if payload.role not in VALID_ROLES:
            raise HTTPException(status_code=400, detail="Vai trò không hợp lệ.")
        user.role = payload.role
    if payload.email is not None:
        user.email = payload.email
    if payload.full_name is not None:
        user.full_name = payload.full_name
    if payload.contestant_sbd is not None:
        user.contestant_sbd = payload.contestant_sbd
    if payload.is_active is not None:
        if user.id == admin.id and not payload.is_active:
            raise HTTPException(status_code=400, detail="Không thể tự khóa tài khoản đang đăng nhập.")
        user.is_active = payload.is_active
    if payload.password:
        user.password_hash = hash_password(payload.password)

    await write_audit_log(
        db,
        user=admin,
        action="user.update",
        resource_type="user",
        resource_id=user.id,
        message=f"Cập nhật thông tin tài khoản '{user.username}'.",
        ip_address=get_client_ip(request),
    )
    await db.commit()
    return UserOut.model_validate(user)


@router.delete("/users/{user_id}")
async def delete_user(
    user_id: str,
    request: Request,
    admin: User = Depends(require_super_admin),
    db: AsyncSession = Depends(get_db),
) -> dict[str, str]:
    user = (await db.execute(select(User).where(User.id == user_id))).scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="Không tìm thấy người dùng.")
    if user.id == admin.id:
        raise HTTPException(status_code=400, detail="Không thể xóa tài khoản đang đăng nhập.")
    username = user.username
    await db.delete(user)
    await write_audit_log(
        db,
        user=admin,
        action="user.delete",
        resource_type="user",
        resource_id=user_id,
        message=f"Xóa tài khoản '{username}'.",
        ip_address=get_client_ip(request),
        severity="warning",
    )
    await db.commit()
    return {"message": f"Đã xóa tài khoản {username}."}
