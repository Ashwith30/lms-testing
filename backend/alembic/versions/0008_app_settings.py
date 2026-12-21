"""App settings (server-side runtime settings such as the Judge0 key)

Revision ID: 0008_app_settings
Revises: 0007_exam_links
Create Date: 2026-12-21 02:00:00.000000

"""
from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa

revision: str = '0008_app_settings'
down_revision: Union[str, None] = '0007_exam_links'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    if "app_settings" in inspector.get_table_names():
        return
    op.create_table(
        "app_settings",
        sa.Column("key", sa.String(length=100), primary_key=True),
        sa.Column("value", sa.Text(), nullable=True),
        sa.Column("updatedBy", sa.String(length=64), nullable=True),
        sa.Column("updatedAt", sa.String(length=64), nullable=True),
    )


def downgrade() -> None:
    op.drop_table("app_settings")
