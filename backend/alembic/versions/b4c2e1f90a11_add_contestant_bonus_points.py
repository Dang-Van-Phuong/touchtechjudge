"""add contestant bonus points

Revision ID: b4c2e1f90a11
Revises: c03368708cc9
Create Date: 2026-12-26 09:46:00.000000
"""
from __future__ import annotations

from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa


revision: str = "b4c2e1f90a11"
down_revision: Union[str, None] = "c03368708cc9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "contestants",
        sa.Column("bonus_points", sa.Float(), nullable=False, server_default="0"),
    )
    op.add_column(
        "contestants",
        sa.Column("bonus_reason", sa.String(length=255), nullable=False, server_default=""),
    )


def downgrade() -> None:
    op.drop_column("contestants", "bonus_reason")
    op.drop_column("contestants", "bonus_points")
