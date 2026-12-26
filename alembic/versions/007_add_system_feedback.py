"""add system_feedbacks table

Revision ID: 007
Revises: 006
Create Date: 2026-12-26 07:50:00.000000

إضافة جدول تقييمات وآراء الموظفين والمسؤولين (system_feedbacks).
"""

from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.mysql import MEDIUMBLOB
from sqlalchemy.engine.reflection import Inspector


revision: str = "007"
down_revision: Union[str, None] = "006"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = Inspector.from_engine(bind)
    existing_tables = set(inspector.get_table_names())

    if "system_feedbacks" not in existing_tables:
        op.create_table(
            "system_feedbacks",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("user_name", sa.String(255), nullable=False),
            sa.Column("user_role", sa.String(100), nullable=True),
            sa.Column("store_name", sa.String(255), nullable=False, server_default="بيلاجو"),
            sa.Column("rating", sa.Integer(), nullable=False),
            sa.Column("rating_label", sa.String(50), nullable=True),
            sa.Column("feedback_type", sa.String(20), nullable=False, server_default="text"),
            sa.Column("comment", sa.Text(), nullable=True),
            sa.Column("audio_url", sa.String(1000), nullable=True),
            sa.Column("audio_filename", sa.String(255), nullable=True),
            sa.Column("audio_mime_type", sa.String(80), nullable=True),
            sa.Column("audio_duration_sec", sa.Integer(), nullable=True),
            sa.Column(
                "audio_data",
                sa.LargeBinary().with_variant(MEDIUMBLOB, "mysql"),
                nullable=True,
            ),
            sa.Column("allow_marketing", sa.Boolean(), nullable=False, server_default=sa.text("0")),
            sa.Column("created_at", sa.TIMESTAMP(), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.TIMESTAMP(), server_default=sa.func.now(), nullable=False),
        )
        op.create_index("ix_system_feedbacks_user_id", "system_feedbacks", ["user_id"])
        op.create_index("ix_system_feedbacks_audio_filename", "system_feedbacks", ["audio_filename"])
        op.create_index("ix_system_feedbacks_user_created", "system_feedbacks", ["user_id", "created_at"])

    if "owner_feedback_push_subscriptions" not in existing_tables:
        op.create_table(
            "owner_feedback_push_subscriptions",
            sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column("endpoint", sa.String(700), unique=True, nullable=False),
            sa.Column("p256dh", sa.String(255), nullable=False),
            sa.Column("auth", sa.String(255), nullable=False),
            sa.Column("user_agent", sa.String(500), nullable=True),
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("1")),
            sa.Column("last_notified_at", sa.TIMESTAMP(), nullable=True),
            sa.Column("created_at", sa.TIMESTAMP(), server_default=sa.func.now(), nullable=False),
            sa.Column("updated_at", sa.TIMESTAMP(), server_default=sa.func.now(), nullable=False),
        )
        op.create_index("ix_owner_feedback_push_endpoint", "owner_feedback_push_subscriptions", ["endpoint"], unique=True)


def downgrade() -> None:
    bind = op.get_bind()
    inspector = Inspector.from_engine(bind)
    existing_tables = set(inspector.get_table_names())

    if "owner_feedback_push_subscriptions" in existing_tables:
        op.drop_table("owner_feedback_push_subscriptions")
    if "system_feedbacks" in existing_tables:
        op.drop_table("system_feedbacks")
