"""
ربط المتجر الإلكتروني بدرب السبيل — كله على قاعدة SQLite مؤقتة في الذاكرة، بدون أي اتصال حقيقي
بدرب السبيل وبدون لمس المخزون الفعلي:
- المدن والمناطق وأسعارها من درب السبيل (بدون «استلام من المكتب»)
- السعر = نقل بين الفروع + توصيل للباب + 10 للتوصيل النسائي
- الزبون يختار رجالي/نسائي ويُحفظ اختياره مع الطلب
- اسم العميل: أكثر من حرفين وبدون رموز (المتجر + إنشاء طلب من المبيعات)
- التوصيل الخاص يرى كل البيانات والموقع، ودرب السبيل تستلم حقولها المسموحة فقط
"""
import importlib
import json
from decimal import Decimal
from unittest.mock import MagicMock, patch

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.models.base import Base
from app.models.role import Role
from app.models.user import User
from app.models.inventory import Catalog, Product, ProductColor, Size, ProductVariant
from app.models.order import Order
from app.schemas.order_schema import OrderCreate, OrderItemCreate, DarbShipmentCreateRequest
from app.services.customer_validation import customer_name_error
from app.services.darb_assabil_service import darb_assabil_service, DEFAULT_SERVICES

storefront_router = importlib.import_module("app.routers.storefront_router")
order_service = importlib.import_module("app.services.order_service")
delivery_service = importlib.import_module("app.services.delivery_service")

MALE_SERVICE, FEMALE_SERVICE = DEFAULT_SERVICES[0]["id"], DEFAULT_SERVICES[1]["id"]


@pytest.fixture()
def env():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(bind=engine)
    db = sessionmaker(autocommit=False, autoflush=False, bind=engine)()
    db.add(Role(id=1, name="Admin"))
    db.flush()
    admin = User(name="مدير", phone="0911111111", password_hash="x", role_id=1, is_active=True)
    db.add(admin)
    db.flush()
    cat = Catalog(name="فساتين", created_by=admin.id, is_active=True, show_in_store=True)
    db.add(cat)
    db.flush()
    size = Size(name="M", sort_order=1)
    db.add(size)
    db.flush()
    prod = Product(catalog_id=cat.id, name="فستان تجربة", code="T-1", description="وصف", cost_price=Decimal("50"),
                   selling_price=Decimal("100"), min_stock_threshold=1, show_in_store=True, created_by=admin.id)
    db.add(prod)
    db.flush()
    color = ProductColor(product_id=prod.id, color_name="أحمر")
    db.add(color)
    db.flush()
    variant = ProductVariant(product_color_id=color.id, size_id=size.id, quantity_available=10, quantity_reserved=0)
    db.add(variant)
    db.commit()
    yield {"db": db, "admin": admin, "vid": variant.id}
    db.close()


def _order(db, vid, **extra):
    payload = {
        "customer_name": "اختبار تجريبي",
        "customer_phones": ["0912223344"],
        "customer_city": "طرابلس",
        "customer_area": "جنزور",
        "address_details": "اختبار تجريبي - قرب الجامع",
        "fulfillment_method": "delivery",
        "items": [{"variant_id": vid, "quantity": 1}],
    }
    payload.update(extra)
    return storefront_router.create_public_storefront_order("bellagio", payload=payload, db=db)


def _stock(db, vid):
    db.expire_all()
    v = db.get(ProductVariant, vid)
    return v.quantity_available, v.quantity_reserved


# ----------------------------------------------------------------------------- الأسعار

def test_destinations_list_darb_cities_and_prices_without_office_pickup():
    res = storefront_router.get_storefront_delivery_destinations("bellagio")
    assert res["female_fee"] == 10
    cities = {c["city"]: c for c in res["cities"]}
    assert len(cities) == 25
    assert {"طرابلس", "بنغازي", "مصراتة", "سبها", "الكفرة"} <= set(cities)
    for c in res["cities"]:
        for a in c["areas"]:
            assert "استلام" not in a["name"]
            assert a["fee"] == c["branch_fee"] + a["door_fee"]
    tripoli = {a["name"]: a["fee"] for a in cities["طرابلس"]["areas"]}
    assert tripoli["جنزور"] == 15 and tripoli["ورشفانة"] == 35
    assert cities["طرابلس"]["areas"][0]["name"] != "" and len(tripoli) > 90


@pytest.mark.parametrize("city,area,gender,expected", [
    ("طرابلس", "جنزور", "رجالي", 15),
    ("طرابلس", "جنزور", "نسائي", 25),          # مطابق لفواتير درب السبيل النسائية الفعلية
    ("طرابلس", "أربعة شوارع الجلدية", "نسائي", 30),
    ("بنغازي", "بنينا", "رجالي", 35),
    ("غريان", "غدامس", "رجالي", 50),
    ("الكفرة", "الكفرة", "female", 60),
    ("طرابلس", "حي الأندلس - استلام من المكتب", "رجالي", None),
    ("طرابلس", "منطقة غير موجودة", "رجالي", None),
    ("مدينة غير موجودة", "x", "رجالي", None),
])
def test_quote_matches_darb_invoice_formula(city, area, gender, expected):
    assert darb_assabil_service.quote_delivery_fee(city, area, gender) == expected


# ----------------------------------------------------------------------------- طلب المتجر

def test_female_delivery_chosen_by_customer_is_priced_and_saved(env):
    db, vid = env["db"], env["vid"]
    res = _order(db, vid, delivery_gender="نسائي", customer_latitude=32.85, customer_longitude=13.05)
    assert res["delivery_fee"] == 25.0 and res["total_price"] == 125.0
    order = db.get(Order, res["order_id"])
    assert order.delivery_gender == "نسائي"
    assert order.address == "طرابلس - جنزور - اختبار تجريبي - قرب الجامع"
    assert (order.customer_city, order.customer_area) == ("طرابلس", "جنزور")
    assert "[نسائي]" in order.delivery_info
    assert float(order.customer_latitude) == 32.85

    male = _order(db, vid)
    assert male["delivery_fee"] == 15.0
    assert db.get(Order, male["order_id"]).delivery_gender == "رجالي"


def test_free_delivery_threshold_still_applies_with_darb_prices(env):
    db, admin, vid = env["db"], env["admin"], env["vid"]
    storefront_router.update_my_storefront_config(
        payload={"store_theme": {"checkout": {"freeDeliveryThreshold": 150}}}, db=db, current_user=admin)
    assert _order(db, vid)["delivery_fee"] == 15.0
    two = _order(db, vid, items=[{"variant_id": vid, "quantity": 2}], delivery_gender="نسائي")
    assert two["delivery_fee"] == 0.0 and two["total_price"] == 200.0


def test_destination_outside_darb_list_is_rejected_without_touching_stock(env):
    db, vid = env["db"], env["vid"]
    before = _stock(db, vid)
    for bad in ({"customer_area": "منطقة مكتوبة باليد"},
                {"customer_area": "حي الأندلس - استلام من المكتب"},
                {"customer_city": "القاهرة"}):
        with pytest.raises(HTTPException) as e:
            _order(db, vid, **bad)
        assert e.value.status_code == 422 and "من القائمة" in e.value.detail
    with pytest.raises(HTTPException) as e:
        _order(db, vid, address_details="")
    assert "أقرب نقطة دالة" in e.value.detail
    assert _stock(db, vid) == before
    assert db.query(Order).count() == 0


# ----------------------------------------------------------------------------- اسم العميل

@pytest.mark.parametrize("name,ok", [
    ("أحمد", True), ("أحمد علي", True), ("Sara Ali", True), ("  محمد   الطاهر ", True), ("عبد الرَّحمن", True),
    ("", False), ("مح", False), ("A", False), ("م ح", False),
    ("أحمد@", False), ("أحمد_علي", False), ("Ali.", False), ("سارة!", False), ("أحمد-علي", False),
    ("أحمد123", False), ("زبون ٣", False), ("😀😀😀", False),
])
def test_customer_name_rule(name, ok):
    assert (customer_name_error(name) is None) is ok


def test_customer_name_error_messages_are_clear():
    assert customer_name_error("مح") == "اسم العميل يجب أن يكون أكثر من حرفين"
    assert "الرموز" in customer_name_error("أحمد#") and "#" in customer_name_error("أحمد#")
    assert "أرقام" in customer_name_error("أحمد1")


def test_storefront_rejects_bad_name_before_reserving_stock(env):
    db, vid = env["db"], env["vid"]
    before = _stock(db, vid)
    for bad in ("مح", "أحمد$", "Ali123"):
        with pytest.raises(HTTPException) as e:
            _order(db, vid, customer_name=bad)
        assert e.value.status_code == 422
    assert _stock(db, vid) == before and db.query(Order).count() == 0
    ok = _order(db, vid, customer_name="  سارة   محمد ")
    assert db.get(Order, ok["order_id"]).customer_name == "سارة محمد"


def test_sales_page_create_order_rejects_bad_name_without_touching_stock(env):
    db, admin, vid = env["db"], env["admin"], env["vid"]
    before = _stock(db, vid)
    for bad in ("مح", "أحمد*", "زبون 2"):
        data = OrderCreate(customer_name=bad, customer_phones=["0912223344"], address="طرابلس - جنزور - تجربة",
                           items=[OrderItemCreate(variant_id=vid, quantity=1)])
        with pytest.raises(HTTPException) as e:
            order_service.create_new_order_logic(db, data, admin.id)
        assert e.value.status_code == 422
    assert _stock(db, vid) == before and db.query(Order).count() == 0


# ----------------------------------------------------------------------------- الإسناد

def test_private_delivery_sees_all_customer_data_with_location(env):
    db, vid = env["db"], env["vid"]
    res = _order(db, vid, delivery_gender="نسائي", notes="اتصل قبل الوصول",
                 customer_latitude=32.8512345, customer_longitude=13.0512345)
    data = delivery_service._serialize_driver_order(db.get(Order, res["order_id"]))
    assert data["customer_name"] == "اختبار تجريبي"
    assert data["customer_phones"] == ["0912223344"]
    assert data["address"] == "طرابلس - جنزور - اختبار تجريبي - قرب الجامع"
    assert data["notes"] == "اتصل قبل الوصول"
    assert (data["customer_latitude"], data["customer_longitude"]) == (32.8512345, 13.0512345)
    assert data["delivery_gender"] == "نسائي"
    assert (data["customer_city"], data["customer_area"]) == ("طرابلس", "جنزور")

    details = order_service.get_order_full_details_logic(db, res["order_id"])
    assert details["customer"]["latitude"] == 32.8512345
    assert details["customer"]["delivery_gender"] == "نسائي"


DARB_ALLOWED_KEYS = {"service", "contacts", "paymentBy", "allowSplitting", "to", "products", "notes"}


def _send_to_darb(db, order_id, gender, service=MALE_SERVICE):
    captured = {}

    def fake_post(url, headers=None, json=None, timeout=None):
        captured["url"], captured["payload"] = url, json
        r = MagicMock()
        r.status_code = 201
        r.json.return_value = {"data": {"_id": "TEST-SHIPMENT", "reference": "TEST-REF"}}
        return r

    parsed_city, parsed_area = "طرابلس", "جنزور"
    req = DarbShipmentCreateRequest(service=service, city=parsed_city, area=parsed_area,
                                    address="اختبار تجريبي - قرب الجامع", delivery_gender=gender)
    with patch.object(darb_assabil_service, "create_contact_or_get_id", return_value="a" * 24), \
         patch("app.services.darb_assabil_service.requests.post", side_effect=fake_post), \
         patch.dict("os.environ", {"DARB_ASSABIL_API_KEY": "test-key", "DARB_ASSABIL_BASE_URL": "https://mock.sabil.ly"}):
        order_service.create_darb_shipment_for_order_logic(db, order_id, req, user_id=1)
    return captured


def test_darb_receives_only_its_fields_never_the_location(env):
    db, vid = env["db"], env["vid"]
    res = _order(db, vid, delivery_gender="نسائي", customer_latitude=32.85, customer_longitude=13.05)
    stock_before = _stock(db, vid)
    sent = _send_to_darb(db, res["order_id"], "نسائي")
    payload = sent["payload"]

    assert sent["url"].startswith("https://mock.sabil.ly")
    assert set(payload) == DARB_ALLOWED_KEYS
    assert set(payload["to"]) == {"countryCode", "city", "area", "address"}
    assert payload["to"] == {"countryCode": "lby", "city": "طرابلس", "area": "جنزور",
                             "address": "اختبار تجريبي - قرب الجامع"}
    dumped = json.dumps(payload, ensure_ascii=False)
    for leaked in ("32.85", "13.05", "latitude", "longitude", "geo"):
        assert leaked not in dumped
    for p in payload["products"]:
        assert set(p) == {"title", "quantity", "allowInspection", "allowTesting", "amount", "currency", "isChargeable"}

    # اختيار «نسائي» يُرسل باقة درب السبيل النسائية فعلاً (هي التي تحدد المندوبة والسعر)
    assert payload["service"] == FEMALE_SERVICE
    order = db.get(Order, res["order_id"])
    assert order.tracking_number == "TEST-REF" and order.delivery_gender == "نسائي"
    assert _stock(db, vid) == stock_before


@pytest.mark.parametrize("gender,service,expected", [
    ("رجالي", MALE_SERVICE, MALE_SERVICE),
    ("نسائي", MALE_SERVICE, FEMALE_SERVICE),
    ("رجالي", FEMALE_SERVICE, MALE_SERVICE),
    ("نسائي", "67f19a776dabff22987169e9", FEMALE_SERVICE),
])
def test_darb_service_follows_delivery_gender(env, gender, service, expected):
    db, vid = env["db"], env["vid"]
    res = _order(db, vid)
    assert _send_to_darb(db, res["order_id"], gender, service)["payload"]["service"] == expected
