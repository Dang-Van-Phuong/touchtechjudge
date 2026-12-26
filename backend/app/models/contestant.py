from __future__ import annotations

from datetime import datetime
from sqlalchemy import DateTime, Float, ForeignKey, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base
from app.models.user import new_uuid, utcnow


class Contestant(Base):
    __tablename__ = "contestants"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_uuid)
    contest_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("contests.id", ondelete="CASCADE"), index=True, nullable=False
    )
    sbd: Mapped[str] = mapped_column(String(64), nullable=False)
    full_name: Mapped[str] = mapped_column(String(200), nullable=False)
    dob: Mapped[str] = mapped_column(String(32), default="", nullable=False)
    class_name: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    school: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    organization: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    exam_room: Mapped[str] = mapped_column(String(64), default="", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="active", nullable=False)  # active | disqualified | absent
    bonus_points: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    bonus_reason: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    user_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False
    )

    __table_args__ = (
        UniqueConstraint("contest_id", "sbd", name="uq_contestant_contest_sbd"),
    )
