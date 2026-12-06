"""
اختبارات إصلاحات الفحص الأمني (2026-12-06) — SQLite معزولة:
2/3 صلاحيات المخزن، 4 الكمية السالبة، 5 حجز بديل استبدال الزبون، 6/7 صلاحيات الطلبات،
8 تحديد محاولات الدخول، 10 مطابقة سجل الحركات، 11 إخفاء توثيق الـ API، 12/13 الكتالوج وبيانات الموظفين.
"""
from decimal import Decimal

import pytest
from fastapi import HTTPException
from fastapi.routing import APIRoute
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.core.deps import RoleChecker
from app.models.base import Base
from app.models.inventory import Catalog, InventoryMovement, Product, ProductColor, ProductVariant, Size
from app.models.order import Order, OrderItem
from app.models.role import Role
from app.models.user import User
from app.schemas.order_schema import OrderCreate, OrderItemCreate, OrderUpdate
from app.services import inventory_movement_service, order_service
from app.services.storefront_catalog import sign_order_token
import importlib

storefront_router = importlib.import_module("app.routers.storefront_router")
order_router = importlib.import_module("app.routers.order_router")
users_router = importlib.import_module("app.routers.users")

ADMIN, MANAGER, EMPLOYEE, DRIVER = 1, 2, 3, 4


# ----------------------------------------------------------------------------- الصلاحيات على مستوى المسارات

def _role_sets(dependant):
    """كل مجموعات الرتب المسموح بها في سلسلة الاعتماديات (RoleChecker)."""
    found = []
    for dep in dependant.dependencies:
        if isinstance(dep.call, RoleChecker):
            found.append(set(dep.call.allowed_roles))
        found.extend(_role_sets(dep))
    return found


def _allowed(route, role):
    sets = _role_sets(route.dependant)
    return all(role in s for s in sets)


@pytest.fixture(scope="module")
def routes():
    from main import app
    table = {}
    for r in app.routes:
        if isinstance(r, APIRoute) and r.path.startswith("/api/"):
            for m in r.methods:
                table[(m, r.path)] = r
    return table


DRIVER_BLOCKED = [
    ("DELETE", "/api/inventory/movement/{movement_id}"),
    ("POST", "/api/inventory/add-stock"),
    ("POST", "/api/inventory/report-damage"),
    ("POST", "/api/inventory/clear-returns"),
    ("POST", "/api/inventory/direct-sale"),
    ("GET", "/api/orders/"),
    ("GET", "/api/orders/summary-counts"),
    ("POST", "/api/orders/create"),
    ("POST", "/api/orders/quick-sale"),
    ("PUT", "/api/orders/{order_id}/update"),
    ("DELETE", "/api/orders/{order_id}/delete"),
    ("GET", "/api/orders/all-with-variants"),
    ("PUT", "/api/catalogs/{catalog_id}"),
    ("GET", "/api/products/all"),
]


@pytest.mark.parametrize("method,path", DRIVER_BLOCKED)
def test_driver_blocked(routes, method, path):
    assert not _allowed(routes[(method, path)], DRIVER), f"{method} {path} still open to delivery drivers"


@pytest.mark.parametrize("method,path", [
    ("GET", "/api/orders/delivery/my-orders"),
    ("POST", "/api/orders/delivery/{order_id}/pickup"),
    ("POST", "/api/orders/delivery/{order_id}/hold"),
    ("POST", "/api/orders/delivery/{order_id}/complete"),
])
def test_driver_keeps_delivery_endpoints(routes, method, path):
    assert _allowed(routes[(method, path)], DRIVER)


@pytest.mark.parametrize("method,path", [
    ("DELETE", "/api/inventory/movement/{movement_id}"),
    ("POST", "/api/inventory/clear-returns"),
    ("POST", "/api/inventory/clear-damages"),
    ("PUT", "/api/catalogs/{catalog_id}"),
])
def test_manager_only(routes, method, path):
    r = routes[(method, path)]
    assert _allowed(r, ADMIN) and _allowed(r, MANAGER) and not _allowed(r, EMPLOYEE)


@pytest.mark.parametrize("method,path", [
    ("POST", "/api/inventory/add-stock"),
    ("POST", "/api/orders/create"),
    ("DELETE", "/api/orders/{order_id}/delete"),
    ("GET", "/api/orders/"),
])
def test_employee_keeps_daily_work(routes, method, path):
    assert _allowed(routes[(method, path)], EMPLOYEE)


def test_api_docs_hidden_by_default():
    from main import app
    assert app.docs_url is None and app.openapi_url is None and app.redoc_url is None


# ----------------------------------------------------------------------------- منطق قاعدة البيانات

@pytest.fixture()
def env():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(bind=engine)
    db = sessionmaker(autocommit=False, autoflush=False, bind=engine)()
    db.add_all([Role(id=i, name=n) for i, n in ((1, "Admin"), (2, "Manager"), (3, "Employee"), (4, "Delivery"))])
    admin = User(name="مدير", phone="0911111111", password_hash="x", role_id=1, is_active=True)
    employee = User(name="موظف", phone="0912222222", password_hash="x", role_id=3, is_active=True)
    driver = User(name="سائق", phone="0913333333", password_hash="x", role_id=4, is_active=True)
    db.add_all([admin, employee, driver])
    db.flush()
    cat = Catalog(name="ملابس", created_by=admin.id, is_active=True, show_in_store=True)
    size = Size(name="L", sort_order=1)
    db.add_all([cat, size])
    db.flush()

    def mk(name, price, stock, show=True):
        p = Product(catalog_id=cat.id, name=name, code=name, description="-", cost_price=Decimal("10"),
                    selling_price=Decimal(price), created_by=admin.id, show_in_store=show)
        db.add(p); db.flush()
        c = ProductColor(product_id=p.id, color_name="أسود"); db.add(c); db.flush()
        v = ProductVariant(product_color_id=c.id, size_id=size.id, quantity_available=0, quantity_reserved=0)
        db.add(v); db.flush()
        if stock:
            inventory_movement_service.record_stock_addition(db, v.id, admin.id, stock)
        return p, v

    p1, v1 = mk("قميص", "50", 10)
    p2, v2 = mk("مخفي", "90", 5, show=False)
    p3, v3 = mk("بنطلون", "70", 2)
    parent = Order(customer_name="سارة علي", customer_phones=["0914444444"], address="طرابلس",
                   total_price=Decimal("50"), status="delivered", delivery_status="delivered", created_by=admin.id)
    db.add(parent); db.flush()
    item = OrderItem(order_id=parent.id, variant_id=v1.id, product_id=p1.id, quantity=1, delivered_quantity=1,
                     price_at_order=Decimal("50"))
    db.add(item)
    db.commit()
    yield dict(db=db, admin=admin, employee=employee, driver=driver, v1=v1, v2=v2, v3=v3, parent=parent, item=item)
    db.close()


def _avail(env, key):
    env["db"].expire_all()
    v = env["db"].get(ProductVariant, env[key].id)
    return v.quantity_available, v.quantity_reserved


def _new_order(env, qty, key="v1"):
    return order_service.create_new_order_logic(env["db"], OrderCreate(
        customer_name="محمد علي", customer_phones=["0915555555"], address="طرابلس",
        items=[OrderItemCreate(variant_id=env[key].id, quantity=qty)]), env["employee"].id)


@pytest.mark.parametrize("qty", [-50, 0])
def test_negative_or_zero_quantity_order_refused(env, qty):
    with pytest.raises(HTTPException) as e:
        _new_order(env, qty)
    assert e.value.status_code == 422
    assert _avail(env, "v1") == (10, 0)


def _public_exchange(env, variant_key, qty):
    return storefront_router.create_public_return_exchange(
        store_identifier="bellagio", order_id=env["parent"].id, db=env["db"],
        payload={"tracking_token": sign_order_token(env["parent"].id),
                 "return_items": [{"order_item_id": env["item"].id, "quantity": 1}],
                 "exchange_items": [{"variant_id": env[variant_key].id, "quantity": qty}]})


def test_customer_exchange_reserves_and_cancel_restores_exactly(env):
    storefront_router._get_or_create_store_profile(env["db"])
    res = _public_exchange(env, "v3", 2)
    assert _avail(env, "v3") == (0, 2)
    order_service.delete_order_logic(env["db"], res["order_id"], env["admin"].id)
    assert _avail(env, "v3") == (2, 0)


def test_customer_exchange_refuses_hidden_or_too_many(env):
    storefront_router._get_or_create_store_profile(env["db"])
    with pytest.raises(HTTPException) as e:
        _public_exchange(env, "v2", 1)
    assert e.value.status_code == 400
    with pytest.raises(HTTPException) as e:
        _public_exchange(env, "v3", 500)
    assert e.value.status_code == 409
    assert _avail(env, "v3") == (2, 0) and _avail(env, "v2") == (5, 0)


def test_cancelling_legacy_unreserved_request_adds_no_phantom_stock(env):
    """طلب استبدال قديم (قبل الإصلاح) بلا حجز: إلغاؤه لا يضيف للمخزون."""
    db = env["db"]
    legacy = Order(customer_name="سارة علي", customer_phones=["0914444444"], address="طرابلس",
                   total_price=Decimal("0"), status="pending", order_source="storefront",
                   order_kind="exchange", parent_order_id=env["parent"].id)
    db.add(legacy); db.flush()
    db.add(OrderItem(order_id=legacy.id, variant_id=env["v3"].id, product_id=env["v3"].color.product_id,
                     quantity=500, price_at_order=Decimal("70"), item_direction="outbound"))
    db.commit()
    order_service.delete_order_logic(db, legacy.id, env["admin"].id)
    assert _avail(env, "v3") == (2, 0)


def _integrity(env, key):
    return inventory_movement_service.check_stock_integrity(env["db"], env[key].id)


def test_stock_history_matches_after_sale_edit_cancel(env):
    db = env["db"]
    assert _integrity(env, "v1")["integrity_status"] == "MATCH"
    order = _new_order(env, 3)
    assert _integrity(env, "v1")["integrity_status"] == "MATCH"
    order_service.update_order_master_logic(db, order.id, {"items": [{"variant_id": env["v1"].id, "quantity": 5}]},
                                            env["employee"].id)
    assert _avail(env, "v1")[0] == 5
    assert _integrity(env, "v1")["integrity_status"] == "MATCH"
    order_service.delete_order_logic(db, order.id, env["admin"].id)
    assert _avail(env, "v1") == (10, 0)
    assert _integrity(env, "v1")["integrity_status"] == "MATCH"
    types = {m.movement_type for m in db.query(InventoryMovement).filter(InventoryMovement.related_order_id == order.id)}
    assert {"order_edit", "order_cancel"} <= types


def test_deleting_sale_movement_reverses_in_right_direction(env):
    _new_order(env, 3)
    db = env["db"]
    mv = db.query(InventoryMovement).filter(InventoryMovement.movement_type == "sale").one()
    inventory_movement_service.delete_movement_service(db, mv.id, env["admin"].id)
    assert _avail(env, "v1")[0] == 10  # كان ينقص لـ 4 بدل أن يعود لـ 10


def test_user_details_only_self_or_manager(env):
    db = env["db"]
    with pytest.raises(HTTPException) as e:
        users_router.read_user_details(user_id=env["admin"].id, db=db, current_user=env["driver"])
    assert e.value.status_code == 403
    users_router.read_user_details(user_id=env["driver"].id, db=db, current_user=env["driver"])
    users_router.read_user_details(user_id=env["driver"].id, db=db, current_user=env["admin"])


def test_driver_sees_only_assigned_order_details(env):
    db = env["db"]
    with pytest.raises(HTTPException) as e:
        order_router.get_order_details(order_id=env["parent"].id, db=db, current_user=env["driver"])
    assert e.value.status_code == 403
    env["parent"].delivery_employee_id = env["driver"].id
    db.commit()
    assert order_router.get_order_details(order_id=env["parent"].id, db=db, current_user=env["driver"])
    assert order_router.get_order_details(order_id=env["parent"].id, db=db, current_user=env["employee"])


def test_login_throttle_blocks_after_five_failures():
    from app.core.login_throttle import LoginThrottle
    now = [0.0]
    t = LoginThrottle(clock=lambda: now[0])
    key = ("1.2.3.4", "0911111111")
    for _ in range(5):
        assert t.retry_after(key) == 0
        t.record_failure(key)
    assert t.retry_after(key) > 0
    now[0] += 15 * 60 + 1
    assert t.retry_after(key) == 0


def test_login_endpoint_uses_throttle():
    import inspect
    from app.routers import auth
    src = inspect.getsource(auth.login_for_access_token)
    assert "login_throttle.retry_after" in src and "record_failure" in src and "429" in src.replace("HTTP_429", "429")
