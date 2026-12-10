"""
اختبارات شاملة لمحرك البحث الموحّد عن الطلبات (app/services/order_search.py).

تتحقق من:
- البحث بالهاتف بصيغ ليبيا المختلفة (+218 / 00218 / 218 / 09 / 9 / مسافات / شرطات / أرقام عربية)
- توحيد الحروف العربية (أ/إ/آ→ا، ة→ه، ى→ي)
- البحث برقم الطلب مع أو بدون '#'
- البحث برقم التتبع (tracking_number)
- تطبيع الهاتف عند الحفظ من المتجر الإلكتروني
"""
from decimal import Decimal
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.models.base import Base
from app.models.order import Order
from app.services.order_search import (
    build_order_search_filter,
    extract_phone_search_variants,
    normalize_libyan_phone_for_storage,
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
                id=3199,
                customer_name="فاطمة",
                customer_phones=["0912906248"],
                address="مصراتة - راس التوته",
                total_price=Decimal("290.00"),
                status="shipped",
                shipping_provider="darb_assabil",
                tracking_number="SH2745134",
            ),
            Order(
                id=3200,
                customer_name="أحمد علي",
                customer_phones=["+218923334455"],
                address="طرابلس - الأندلس",
                total_price=Decimal("150.00"),
                status="pending",
                shipping_provider="custom",
            ),
            Order(
                id=3201,
                customer_name="إبراهيم المنصورى",
                customer_phones=["094 555-6677"],
                address="بنغازي - الفويهات",
                total_price=Decimal("400.00"),
                status="prepared",
                shipping_provider="custom",
            ),
        ])
        db.commit()
        yield db
    finally:
        db.close()


def _search_ids(db, query: str):
    rows = db.query(Order.id).filter(build_order_search_filter(query)).all()
    return {r[0] for r in rows}


@pytest.mark.parametrize("query", [
    "+218912906248",
    "218912906248",
    "00218912906248",
    "+218 91-290-6248",
    "0912906248",
    "0912906248 ",
    " 912906248 ",
    "٠٩١٢٩٠٦٢٤٨",
    "+٢١٨٩١٢٩٠٦٢٤٨",
    "\u200f912906248",
    "\u200f+218912906248",
    "\u200e0912906248\u200f",
])
def test_search_libyan_phone_variants_against_local_09_format(db_session, query):
    assert 3199 in _search_ids(db_session, query)


def test_search_local_09_against_plus218_stored_phone(db_session):
    assert 3200 in _search_ids(db_session, "0923334455")
    assert 3200 in _search_ids(db_session, "923334455")


def test_search_compact_against_spaced_and_dashed_stored_phone(db_session):
    assert 3201 in _search_ids(db_session, "0945556677")
    assert 3201 in _search_ids(db_session, "+218945556677")


def test_search_arabic_normalization(db_session):
    assert 3199 in _search_ids(db_session, "فاطمه")
    assert 3199 in _search_ids(db_session, "فاطمة")
    assert 3200 in _search_ids(db_session, "احمد على")
    assert 3200 in _search_ids(db_session, "الاندلس")
    assert 3201 in _search_ids(db_session, "ابراهيم المنصوري")


def test_search_order_id_with_and_without_hash(db_session):
    assert 3199 in _search_ids(db_session, "3199")
    assert 3199 in _search_ids(db_session, "#3199")
    assert 3199 in _search_ids(db_session, "#٣١٩٩")


def test_search_tracking_number(db_session):
    assert 3199 in _search_ids(db_session, "SH2745134")
    assert 3199 in _search_ids(db_session, "sh2745134")


def test_normalize_libyan_phone_for_storage():
    assert normalize_libyan_phone_for_storage("+218912906248") == "0912906248"
    assert normalize_libyan_phone_for_storage("+218 91-290-6248") == "0912906248"
    assert normalize_libyan_phone_for_storage("00218912906248") == "0912906248"
    assert normalize_libyan_phone_for_storage("218912906248") == "0912906248"
    assert normalize_libyan_phone_for_storage("912906248") == "0912906248"
    assert normalize_libyan_phone_for_storage("٠٩١٢٩٠٦٢٤٨") == "0912906248"
    assert normalize_libyan_phone_for_storage("0912906248") == "0912906248"


def test_extract_phone_variants_ignores_tracking_codes():
    assert extract_phone_search_variants("SH2745134") == []
