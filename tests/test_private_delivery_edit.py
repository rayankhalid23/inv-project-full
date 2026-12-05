"""
تعديل إسناد التوصيل الخاص قبل استلام السائق للطلبية من المخزن (SQLite في الذاكرة، بدون درب السبيل الحقيقية):
- تغيير السائق مسموح فقط لطلب توصيل خاص حالته assigned
- التحويل لدرب السبيل يلغي إسناد السائق، ولا يتغير شيء لو رفضت درب السبيل الشحنة
- الطلب المسند لدرب السبيل أو المستلم من السائق مرفوض
"""
import importlib
from decimal import Decimal
from unittest.mock import patch

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.models.base import Base
from app.models.role import Role
from app.models.user import User
from app.models.inventory import Catalog, Product, ProductColor, Size, ProductVariant
from app.models.order import Order, OrderAction
from app.schemas.order_schema import DarbShipmentCreateRequest
from app.services.darb_assabil_service import darb_assabil_service

storefront_router = importlib.import_module("app.routers.storefront_router")
order_service = importlib.import_module("app.services.order_service")
delivery_service = importlib.import_module("app.services.delivery_service")


@pytest.fixture()
def env():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(bind=engine)
    db = sessionmaker(autocommit=False, autoflush=False, bind=engine)()
    db.add_all([Role(id=1, name="Admin"), Role(id=4, name="Delivery")])
    db.flush()
    admin = User(name="مدير", phone="0911111111", password_hash="x", role_id=1, is_active=True)
    d1 = User(name="أحمد علي", phone="0921111111", password_hash="x", role_id=4, is_active=True)
    d2 = User(name="محمد سالم", phone="0922222222", password_hash="x", role_id=4, is_active=True)
    db.add_all([admin, d1, d2])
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

    res = storefront_router.create_public_storefront_order("bellagio", payload={
        "customer_name": "اختبار تجريبي",
        "customer_phones": ["0912223344"],
        "customer_city": "طرابلس",
        "customer_area": "جنزور",
        "address_details": "قرب الجامع",
        "fulfillment_method": "delivery",
        "items": [{"variant_id": variant.id, "quantity": 1}],
    }, db=db)
    order = db.get(Order, res["order_id"])
    # طلب مسند لسائق توصيل خاص ولم يستلمه بعد
    order.status = "shipped"
    order.shipping_provider = "custom"
    order.delivery_employee_id = d1.id
    order.delivery_status = "assigned"
    order.delivery_info = f"{d1.name} - توصيل خاص"
    db.commit()
    yield {"db": db, "admin": admin, "d1": d1, "d2": d2, "order_id": order.id}
    db.close()


def _actions(db, order_id, action_type):
    return db.query(OrderAction).filter(OrderAction.order_id == order_id, OrderAction.action_type == action_type).all()


DARB_REQ = DarbShipmentCreateRequest(city="طرابلس", area="جنزور", address="قرب الجامع", delivery_gender="رجالي")


# ----------------------------------------------------------------------------- تغيير السائق

def test_reassign_driver_before_pickup(env):
    db, oid = env["db"], env["order_id"]
    order = delivery_service.reassign_driver_logic(db, oid, env["d2"].id, user_id=env["admin"].id)
    assert order.delivery_employee_id == env["d2"].id
    assert order.delivery_status == "assigned"
    assert env["d2"].name in order.delivery_info
    log = _actions(db, oid, "driver_reassigned")
    assert len(log) == 1


@pytest.mark.parametrize("state", ["picked_up", "on_hold", "delivered"])
def test_reassign_refused_after_pickup(env, state):
    db, oid = env["db"], env["order_id"]
    db.get(Order, oid).delivery_status = state
    db.commit()
    with pytest.raises(HTTPException) as e:
        delivery_service.reassign_driver_logic(db, oid, env["d2"].id, user_id=env["admin"].id)
    assert e.value.status_code == 400
    db.expire_all()
    assert db.get(Order, oid).delivery_employee_id == env["d1"].id


def test_reassign_refused_for_darb_order(env):
    db, oid = env["db"], env["order_id"]
    o = db.get(Order, oid)
    o.shipping_provider, o.delivery_employee_id, o.delivery_status = "darb_assabil", None, None
    db.commit()
    with pytest.raises(HTTPException) as e:
        delivery_service.reassign_driver_logic(db, oid, env["d2"].id, user_id=env["admin"].id)
    assert e.value.status_code == 400


def test_reassign_refused_same_driver_or_non_driver(env):
    db, oid = env["db"], env["order_id"]
    with pytest.raises(HTTPException):
        delivery_service.reassign_driver_logic(db, oid, env["d1"].id, user_id=env["admin"].id)
    with pytest.raises(HTTPException) as e:
        delivery_service.reassign_driver_logic(db, oid, env["admin"].id, user_id=env["admin"].id)
    assert e.value.status_code == 404


# ----------------------------------------------------------------------------- التحويل لدرب السبيل

def test_switch_to_darb_clears_driver(env):
    db, oid = env["db"], env["order_id"]
    ok = {"success": True, "tracking_number": "TRK-1", "shipment_id": "SH-1"}
    with patch.object(darb_assabil_service, "create_local_shipment", return_value=ok):
        res = order_service.switch_private_delivery_to_darb_logic(db, oid, DARB_REQ, user_id=env["admin"].id)
    assert res["tracking_number"] == "TRK-1"
    o = db.get(Order, oid)
    assert o.shipping_provider == "darb_assabil"
    assert o.delivery_employee_id is None and o.delivery_status is None
    assert o.status == "shipped" and "TRK-1" in o.delivery_info
    assert len(_actions(db, oid, "switched_to_darb")) == 1

    # الطلب لم يعد في قائمة السائق القديم
    data = delivery_service.get_driver_orders_logic(db=db, current_user=env["admin"], driver_id=env["d1"].id)
    assert all(x["id"] != oid for x in data["orders"])


def test_switch_to_darb_failure_keeps_driver(env):
    db, oid = env["db"], env["order_id"]
    with patch.object(darb_assabil_service, "create_local_shipment", return_value={"success": False, "error": "رفض"}):
        with pytest.raises(HTTPException) as e:
            order_service.switch_private_delivery_to_darb_logic(db, oid, DARB_REQ, user_id=env["admin"].id)
    assert e.value.status_code == 502
    db.expire_all()
    o = db.get(Order, oid)
    assert o.shipping_provider == "custom" and o.delivery_employee_id == env["d1"].id
    assert o.delivery_status == "assigned"
    assert _actions(db, oid, "switched_to_darb") == []


def test_switch_to_darb_refused_after_pickup(env):
    db, oid = env["db"], env["order_id"]
    db.get(Order, oid).delivery_status = "picked_up"
    db.commit()
    with patch.object(darb_assabil_service, "create_local_shipment") as send:
        with pytest.raises(HTTPException) as e:
            order_service.switch_private_delivery_to_darb_logic(db, oid, DARB_REQ, user_id=env["admin"].id)
    assert e.value.status_code == 400
    send.assert_not_called()
