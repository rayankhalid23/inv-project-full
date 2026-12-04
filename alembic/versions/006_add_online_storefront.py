"""add online storefront tables and additive columns

Revision ID: 006
Revises: 005
Create Date: 2026-12-04 23:55:00.000000

إضافة آمنة تماماً (Additive-Only):
- إنشاء جداول المتجر الإلكتروني والإشعارات:
  store_profile, storefront_configs, storefront_media, storefront_pwa_handoffs,
  push_subscriptions, storefront_customer_push_subscriptions,
  store_notifications, store_notification_reads
- إضافة show_in_store إلى catalogs و products و faqs إلى products
- إضافة order_source, idempotency_key, customer_city, customer_area إلى orders
"""

from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.mysql import MEDIUMBLOB
from sqlalchemy.engine.reflection import Inspector


revision: str = "006"
down_revision: Union[str, None] = "005"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = Inspector.from_engine(bind)
    existing_tables = set(inspector.get_table_names())

    # 1. أعمدة catalogs الجديدة
    catalog_cols = {c["name"] for c in inspector.get_columns("catalogs")}
    if "show_in_store" not in catalog_cols:
        op.add_column(
            "catalogs",
            sa.Column("show_in_store", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        )

    # 2. أعمدة products الجديدة
    product_cols = {c["name"] for c in inspector.get_columns("products")}
    if "show_in_store" not in product_cols:
        op.add_column(
            "products",
            sa.Column("show_in_store", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        )
    if "faqs" not in product_cols:
        op.add_column("products", sa.Column("faqs", sa.JSON(), nullable=True))

    # 3. أعمدة orders الجديدة
    order_cols = {c["name"] for c in inspector.get_columns("orders")}
    if "order_source" not in order_cols:
        op.add_column(
            "orders",
            sa.Column("order_source", sa.String(50), nullable=False, server_default="pos"),
        )
    if "idempotency_key" not in order_cols:
        op.add_column("orders", sa.Column("idempotency_key", sa.String(64), nullable=True))
    if "customer_city" not in order_cols:
        op.add_column("orders", sa.Column("customer_city", sa.String(100), nullable=True))
    if "customer_area" not in order_cols:
        op.add_column("orders", sa.Column("customer_area", sa.String(255), nullable=True))

    # 4. الجداول الجديدة
    if "store_profile" not in existing_tables:
        op.create_table(
            "store_profile",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("store_name", sa.String(255), nullable=False, server_default="بيلاجو"),
            sa.Column("store_slug", sa.String(100), unique=True, nullable=True, index=True),
            sa.Column("store_tagline", sa.String(255), nullable=True),
            sa.Column("store_category", sa.String(100), nullable=True),
            sa.Column("primary_color", sa.String(20), nullable=True, server_default="#800000"),
            sa.Column("store_theme", sa.JSON(), nullable=True),
            sa.Column("is_storefront_enabled", sa.Boolean(), nullable=False, server_default=sa.text("1")),
            sa.Column("is_customization_completed", sa.Boolean(), nullable=False, server_default=sa.text("0")),
            sa.Column("customization_completed_at", sa.DateTime(), nullable=True),
            sa.Column("logo_url", sa.String(1000), nullable=True),
            sa.Column("phone_primary", sa.String(30), nullable=True),
            sa.Column("phone_secondary", sa.String(30), nullable=True),
            sa.Column("address", sa.String(500), nullable=True),
            sa.Column("invoice_policy", sa.Text(), nullable=True),
            sa.Column("show_prices_in_catalog", sa.Boolean(), nullable=False, server_default=sa.text("1")),
            sa.Column("created_at", sa.TIMESTAMP(), server_default=sa.func.now()),
            sa.Column("updated_at", sa.TIMESTAMP(), server_default=sa.func.now()),
        )

    if "storefront_configs" not in existing_tables:
        op.create_table(
            "storefront_configs",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("store_id", sa.Integer(), unique=True, nullable=False, server_default="1"),
            sa.Column("store_category", sa.String(100), nullable=True),
            sa.Column("primary_color", sa.String(20), nullable=True, server_default="#800000"),
            sa.Column("font_family", sa.String(80), nullable=True, server_default="Tajawal"),
            sa.Column("header_template", sa.Integer(), nullable=False, server_default="1"),
            sa.Column("hero_template", sa.Integer(), nullable=False, server_default="1"),
            sa.Column("products_template", sa.Integer(), nullable=False, server_default="1"),
            sa.Column("product_details_template", sa.Integer(), nullable=False, server_default="1"),
            sa.Column("footer_template", sa.Integer(), nullable=False, server_default="1"),
            sa.Column("delivery_fee", sa.Numeric(12, 2), nullable=False, server_default="10"),
            sa.Column("show_filters", sa.Boolean(), nullable=False, server_default=sa.text("1")),
            sa.Column("is_customization_completed", sa.Boolean(), nullable=False, server_default=sa.text("0")),
            sa.Column("customization_completed_at", sa.DateTime(), nullable=True),
            sa.Column("theme_version", sa.Integer(), nullable=False, server_default="1"),
            sa.Column("theme_json", sa.JSON(), nullable=True),
            sa.Column("created_at", sa.TIMESTAMP(), server_default=sa.func.now()),
            sa.Column("updated_at", sa.TIMESTAMP(), server_default=sa.func.now()),
        )

    if "storefront_media" not in existing_tables:
        op.create_table(
            "storefront_media",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("category", sa.String(40), nullable=False, server_default="storefront"),
            sa.Column("filename", sa.String(255), nullable=False, unique=True),
            sa.Column("content_type", sa.String(80), nullable=False, server_default="image/webp"),
            sa.Column("size_bytes", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("data", sa.LargeBinary().with_variant(MEDIUMBLOB, "mysql"), nullable=False),
            sa.Column("created_at", sa.TIMESTAMP(), server_default=sa.func.now()),
        )

    if "storefront_pwa_handoffs" not in existing_tables:
        op.create_table(
            "storefront_pwa_handoffs",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("token", sa.String(64), nullable=False, unique=True),
            sa.Column("payload_json", sa.JSON(), nullable=False),
            sa.Column("created_at", sa.TIMESTAMP(), server_default=sa.func.now()),
            sa.Column("expires_at", sa.DateTime(), nullable=False),
        )

    if "push_subscriptions" not in existing_tables:
        op.create_table(
            "push_subscriptions",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("endpoint", sa.String(700), nullable=False, unique=True),
            sa.Column("p256dh", sa.String(255), nullable=False),
            sa.Column("auth", sa.String(255), nullable=False),
            sa.Column("user_agent", sa.String(500), nullable=True),
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("1")),
            sa.Column("last_notified_at", sa.DateTime(), nullable=True),
            sa.Column("created_at", sa.TIMESTAMP(), server_default=sa.func.now()),
            sa.Column("updated_at", sa.TIMESTAMP(), server_default=sa.func.now()),
        )

    if "storefront_customer_push_subscriptions" not in existing_tables:
        op.create_table(
            "storefront_customer_push_subscriptions",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("order_id", sa.Integer(), sa.ForeignKey("orders.id", ondelete="CASCADE"), nullable=False),
            sa.Column("endpoint", sa.String(700), nullable=False),
            sa.Column("endpoint_hash", sa.String(64), nullable=False),
            sa.Column("p256dh", sa.String(255), nullable=False),
            sa.Column("auth", sa.String(255), nullable=False),
            sa.Column("user_agent", sa.String(500), nullable=True),
            sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("1")),
            sa.Column("last_notified_at", sa.DateTime(), nullable=True),
            sa.Column("created_at", sa.TIMESTAMP(), server_default=sa.func.now()),
            sa.Column("updated_at", sa.TIMESTAMP(), server_default=sa.func.now()),
        )

    if "store_notifications" not in existing_tables:
        op.create_table(
            "store_notifications",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("actor_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
            sa.Column("target_user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=True),
            sa.Column("min_role_level", sa.String(30), nullable=False, server_default="all"),
            sa.Column("category", sa.String(50), nullable=False, server_default="order"),
            sa.Column("priority", sa.String(20), nullable=False, server_default="normal"),
            sa.Column("title", sa.String(255), nullable=False),
            sa.Column("body", sa.Text(), nullable=False),
            sa.Column("action_url", sa.String(255), nullable=True),
            sa.Column("created_at", sa.TIMESTAMP(), server_default=sa.func.now()),
        )

    if "store_notification_reads" not in existing_tables:
        op.create_table(
            "store_notification_reads",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("notification_id", sa.Integer(), sa.ForeignKey("store_notifications.id", ondelete="CASCADE"), nullable=False),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("read_at", sa.TIMESTAMP(), server_default=sa.func.now()),
        )


def downgrade() -> None:
    for tbl in [
        "store_notification_reads",
        "store_notifications",
        "storefront_customer_push_subscriptions",
        "push_subscriptions",
        "storefront_pwa_handoffs",
        "storefront_media",
        "storefront_configs",
        "store_profile",
    ]:
        try:
            op.drop_table(tbl)
        except Exception:
            pass
