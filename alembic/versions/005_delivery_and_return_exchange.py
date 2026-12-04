"""add delivery system, return/exchange fields, and order_payments table

Revision ID: 005
Revises: 004
Create Date: 2026-12-04 00:00:00.000000

إضافة آمنة تماماً (Additive-Only):
- إضافة أعمدة التوصيل الخاص والاستبدال والاسترجاع والموقع الجغرافي إلى orders
- إضافة أعمدة delivered_quantity و returned_quantity و item_direction إلى order_items
- إنشاء جدول order_payments لإدارة عهدة النقد (Cash Custody)
- إضافة رتبة Delivery (id=4) في جدول roles
"""

from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.engine.reflection import Inspector


revision: str = '005'
down_revision: Union[str, None] = '004'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = Inspector.from_engine(bind)

    # 1. أعمدة orders الجديدة (كلها nullable أو بقيم افتراضية آمنة)
    order_cols = {c['name'] for c in inspector.get_columns('orders')}
    order_indexes = {i['name'] for i in inspector.get_indexes('orders')}

    new_order_cols = [
        ('delivery_employee_id', sa.Column('delivery_employee_id', sa.Integer(), sa.ForeignKey('users.id'), nullable=True)),
        ('delivery_status', sa.Column('delivery_status', sa.String(30), nullable=True)),
        ('delivery_note', sa.Column('delivery_note', sa.Text(), nullable=True)),
        ('delivery_picked_up_at', sa.Column('delivery_picked_up_at', sa.TIMESTAMP(), nullable=True)),
        ('delivery_completed_at', sa.Column('delivery_completed_at', sa.TIMESTAMP(), nullable=True)),
        ('customer_latitude', sa.Column('customer_latitude', sa.DECIMAL(10, 7), nullable=True)),
        ('customer_longitude', sa.Column('customer_longitude', sa.DECIMAL(10, 7), nullable=True)),
        ('order_kind', sa.Column('order_kind', sa.String(20), nullable=True, server_default='normal')),
        ('parent_order_id', sa.Column('parent_order_id', sa.Integer(), sa.ForeignKey('orders.id'), nullable=True)),
        ('original_total_price', sa.Column('original_total_price', sa.DECIMAL(12, 2), nullable=True)),
        ('delivery_fee', sa.Column('delivery_fee', sa.DECIMAL(12, 2), nullable=True, server_default='0.00')),
    ]
    for col_name, col_def in new_order_cols:
        if col_name not in order_cols:
            op.add_column('orders', col_def)

    if 'ix_orders_delivery_employee' not in order_indexes:
        op.create_index('ix_orders_delivery_employee', 'orders', ['delivery_employee_id', 'deleted_at'])
    if 'ix_orders_parent_order_id' not in order_indexes:
        op.create_index('ix_orders_parent_order_id', 'orders', ['parent_order_id'])

    # 2. أعمدة order_items الجديدة
    item_cols = {c['name'] for c in inspector.get_columns('order_items')}
    new_item_cols = [
        ('delivered_quantity', sa.Column('delivered_quantity', sa.Integer(), nullable=True, server_default='0')),
        ('returned_quantity', sa.Column('returned_quantity', sa.Integer(), nullable=True, server_default='0')),
        ('item_direction', sa.Column('item_direction', sa.String(20), nullable=True, server_default='outbound')),
    ]
    for col_name, col_def in new_item_cols:
        if col_name not in item_cols:
            op.add_column('order_items', col_def)

    # 3. جدول order_payments (عهدة النقد)
    existing_tables = set(inspector.get_table_names())
    if 'order_payments' not in existing_tables:
        op.create_table(
            'order_payments',
            sa.Column('id', sa.Integer(), primary_key=True, autoincrement=True),
            sa.Column('order_id', sa.Integer(), sa.ForeignKey('orders.id', ondelete='CASCADE'), nullable=False),
            sa.Column('amount', sa.DECIMAL(12, 2), nullable=False),
            sa.Column('method', sa.String(30), nullable=False, server_default='cash'),
            sa.Column('collected_by', sa.Integer(), sa.ForeignKey('users.id'), nullable=False),
            sa.Column('collected_at', sa.TIMESTAMP(), server_default=sa.func.now()),
            sa.Column('settled_at', sa.TIMESTAMP(), nullable=True),
            sa.Column('settled_by', sa.Integer(), sa.ForeignKey('users.id'), nullable=True),
            sa.Column('note', sa.Text(), nullable=True),
            sa.Column('created_at', sa.TIMESTAMP(), server_default=sa.func.now()),
            sa.Column('updated_at', sa.TIMESTAMP(), server_default=sa.func.now(), onupdate=sa.func.now()),
            sa.Column('deleted_at', sa.TIMESTAMP(), nullable=True),
        )
        op.create_index('ix_order_payments_order_id', 'order_payments', ['order_id'])
        op.create_index('ix_order_payments_collected_by', 'order_payments', ['collected_by', 'settled_at'])

    # 4. إضافة رتبة Delivery (id=4) إن لم تكن موجودة
    existing_role = bind.execute(
        sa.text("SELECT id FROM roles WHERE id = 4 OR name = 'Delivery'")
    ).fetchone()
    if not existing_role:
        bind.execute(sa.text("INSERT INTO roles (id, name) VALUES (4, 'Delivery')"))


def downgrade() -> None:
    bind = op.get_bind()
    inspector = Inspector.from_engine(bind)
    existing_tables = set(inspector.get_table_names())

    if 'order_payments' in existing_tables:
        op.drop_table('order_payments')

    item_cols = {c['name'] for c in inspector.get_columns('order_items')}
    for col in ('item_direction', 'returned_quantity', 'delivered_quantity'):
        if col in item_cols:
            op.drop_column('order_items', col)

    order_indexes = {i['name'] for i in inspector.get_indexes('orders')}
    for idx in ('ix_orders_parent_order_id', 'ix_orders_delivery_employee'):
        if idx in order_indexes:
            op.drop_index(idx, table_name='orders')

    order_cols = {c['name'] for c in inspector.get_columns('orders')}
    for col in (
        'delivery_fee', 'original_total_price', 'parent_order_id', 'order_kind',
        'customer_longitude', 'customer_latitude', 'delivery_completed_at',
        'delivery_picked_up_at', 'delivery_note', 'delivery_status', 'delivery_employee_id'
    ):
        if col in order_cols:
            op.drop_column('orders', col)
