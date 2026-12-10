"""
فلتر مصدر الطلب (order_source) في صفحة المبيعات.

يتحقق من أن فلتر "المتجر الإلكتروني" يعرض طلبات order_source == 'storefront' فقط،
وأن عدادات summary-counts تتبع الفلتر نفسه، وأن الفلتر بدون قيمة يعرض الكل.
"""
from decimal import Decimal

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.models.base import Base
from app.models.order import Order
from app.services.order_service import (
    get_orders_comprehensive_logic,
    get_orders_summary_counts_logic,
)


@pytest.fixture()
def db_session():
    engine = create_engine("sqlite:///:memory:")
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine)
    db = Session()
    try:
        db.add_all([
            Order(
                id=1,
                customer_name="زبون المتجر",
                customer_phones=["0912345678"],
                address="طرابلس",
                total_price=Decimal("100.00"),
                status="pending",
                order_source="storefront",
            ),
            Order(
                id=2,
                customer_name="زبون الكاشير",
                customer_phones=["0923456789"],
                address="بنغازي",
                total_price=Decimal("200.00"),
                status="pending",
                order_source="pos",
            ),
            Order(
                id=3,
                customer_name="زبون واتساب",
                customer_phones=["0934567890"],
                address="مصراتة",
                total_price=Decimal("300.00"),
                status="delivered",
                order_source="whatsapp",
            ),
        ])
        db.commit()
        yield db
    finally:
        db.close()


def _ids(orders):
    return sorted(o["id"] if "id" in o else o["order_id"] for o in orders)


def test_storefront_filter_returns_only_storefront_orders(db_session):
    result = get_orders_comprehensive_logic(db_session, limit=100, order_source="storefront")
    assert _ids(result) == [1]


def test_no_source_filter_returns_all_orders(db_session):
    result = get_orders_comprehensive_logic(db_session, limit=100)
    assert _ids(result) == [1, 2, 3]


def test_blank_source_is_ignored(db_session):
    result = get_orders_comprehensive_logic(db_session, limit=100, order_source="   ")
    assert _ids(result) == [1, 2, 3]


def test_summary_counts_follow_source_filter(db_session):
    counts = get_orders_summary_counts_logic(db_session, order_source="storefront")
    assert counts["total"] == 1
    assert counts["pending"] == 1
    assert counts["delivered"] == 0

    all_counts = get_orders_summary_counts_logic(db_session)
    assert all_counts["total"] == 3
