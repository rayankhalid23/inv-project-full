"""منتج إضافي جديد داخل الاستبدال/الرواجع: يُحجز من المخزون مثل الطلب الجديد ويعود عند الإلغاء (SQLite معزولة)."""
from decimal import Decimal

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.models.base import Base
from app.models.inventory import Catalog, InventoryMovement, Product, ProductColor, ProductVariant, Size
from app.models.order import Order, OrderItem
from app.models.role import Role
from app.models.user import User
from app.schemas.order_schema import SalesExchangeItemInput, SalesReturnExchangeCreate, SalesReturnItemInput
from app.services import delivery_service, order_service


@pytest.fixture()
def env():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(bind=engine)
    db = sessionmaker(autocommit=False, autoflush=False, bind=engine)()
    db.add_all([Role(id=1, name="Admin"), Role(id=4, name="delivery")])
    admin = User(name="مدير", phone="0911111111", password_hash="x", role_id=1, is_active=True)
    driver = User(name="سائق", phone="0912222222", password_hash="x", role_id=4, is_active=True)
    db.add_all([admin, driver])
    db.flush()
    cat = Catalog(name="ملابس", created_by=admin.id, is_active=True)
    size = Size(name="L", sort_order=1)
    db.add_all([cat, size])
    db.flush()
    dress = Product(catalog_id=cat.id, name="فستان", code="DR1", description="-", cost_price=Decimal("60"), selling_price=Decimal("120"), created_by=admin.id)
    bag = Product(catalog_id=cat.id, name="حقيبة", code="BAG7", description="-", cost_price=Decimal("40"), selling_price=Decimal("85"), created_by=admin.id)
    db.add_all([dress, bag])
    db.flush()
    c1, c2 = ProductColor(product_id=dress.id, color_name="أسود"), ProductColor(product_id=bag.id, color_name="بيج")
    db.add_all([c1, c2])
    db.flush()
    v_dress = ProductVariant(product_color_id=c1.id, size_id=size.id, quantity_available=5, quantity_reserved=0)
    v_bag = ProductVariant(product_color_id=c2.id, size_id=size.id, quantity_available=3, quantity_reserved=0)
    db.add_all([v_dress, v_bag])
    db.flush()
    parent = Order(customer_name="سارة علي", customer_phones=["0913334444"], address="طرابلس",
                   total_price=Decimal("120"), status="delivered", delivery_status="delivered", created_by=admin.id)
    db.add(parent)
    db.flush()
    item = OrderItem(order_id=parent.id, variant_id=v_dress.id, product_id=dress.id, quantity=1,
                     delivered_quantity=1, price_at_order=Decimal("120"))
    db.add(item)
    db.commit()
    yield {"db": db, "admin": admin, "driver": driver, "parent": parent, "item": item, "v_bag": v_bag, "v_dress": v_dress}
    db.close()


def _create(env, mode, extra_qty, **kw):
    return delivery_service.create_sales_return_exchange_logic(
        env["db"], env["parent"].id,
        SalesReturnExchangeCreate(
            request_mode=mode,
            return_items=[SalesReturnItemInput(order_item_id=env["item"].id, quantity=1)],
            exchange_items=[SalesExchangeItemInput(variant_id=env["v_bag"].id, quantity=extra_qty, is_addition=True)],
            **kw,
        ),
        env["admin"],
    )


@pytest.mark.parametrize("mode", ["return", "exchange", "mixed"])
def test_added_product_reserves_stock_in_every_mode(env, mode):
    db = env["db"]
    res = _create(env, mode, 2, assign_driver_id=env["driver"].id)
    child = db.get(Order, res["order_id"])
    expected_kind = "mixed" if mode == "return" else mode
    assert child.order_kind == expected_kind
    # فيه قطعة تحتاج تجهيز من المخزن: لا إسناد فوري ولا «تم الاستلام»
    assert child.status == "pending" and child.delivery_employee_id is None
    assert Decimal(str(child.total_price)) == Decimal("50.00")  # 2×85 - 120
    assert sorted((i.item_direction, i.quantity) for i in child.items) == [("inbound_return", 1), ("outbound", 2)]

    db.expire_all()
    bag = db.get(ProductVariant, env["v_bag"].id)
    assert bag.quantity_available == 1 and bag.quantity_reserved == 2
    mov = db.query(InventoryMovement).filter(InventoryMovement.related_order_id == child.id).one()
    assert mov.quantity_change == -2 and mov.movement_type == "sale" and "منتج إضافي" in mov.notes
    # الراجع لا يُضاف للمخزون قبل مسحه من المخزن
    assert db.get(ProductVariant, env["v_dress"].id).quantity_available == 5


def test_cancel_returns_added_product_to_stock(env):
    db = env["db"]
    res = _create(env, "exchange", 2)
    order_service.delete_order_logic(db, res["order_id"], env["admin"].id)
    db.expire_all()
    bag = db.get(ProductVariant, env["v_bag"].id)
    assert bag.quantity_available == 3 and bag.quantity_reserved == 0
    # بعد الإلغاء يمكن إرجاع القطعة الأصلية من جديد
    res2 = _create(env, "return", 1)
    assert db.get(Order, res2["order_id"]).order_kind == "mixed"


def test_added_product_over_stock_is_refused_without_side_effects(env):
    db = env["db"]
    with pytest.raises(HTTPException) as e:
        _create(env, "exchange", 4)
    assert e.value.status_code == 400
    db.expire_all()
    bag = db.get(ProductVariant, env["v_bag"].id)
    assert bag.quantity_available == 3 and bag.quantity_reserved == 0
    assert db.query(Order).filter(Order.parent_order_id == env["parent"].id).count() == 0


def test_plain_return_still_allows_instant_driver_pickup(env):
    db = env["db"]
    res = delivery_service.create_sales_return_exchange_logic(
        db, env["parent"].id,
        SalesReturnExchangeCreate(
            request_mode="return",
            return_items=[SalesReturnItemInput(order_item_id=env["item"].id, quantity=1)],
            assign_driver_id=env["driver"].id,
        ),
        env["admin"],
    )
    child = db.get(Order, res["order_id"])
    assert child.order_kind == "return" and child.delivery_status == "picked_up"
    assert Decimal(str(child.total_price)) == Decimal("-120.00")


def test_replacement_and_added_product_together(env):
    db = env["db"]
    res = delivery_service.create_sales_return_exchange_logic(
        db, env["parent"].id,
        SalesReturnExchangeCreate(
            request_mode="exchange",
            return_items=[SalesReturnItemInput(order_item_id=env["item"].id, quantity=1)],
            exchange_items=[
                SalesExchangeItemInput(variant_id=env["v_dress"].id, quantity=1),
                SalesExchangeItemInput(variant_id=env["v_bag"].id, quantity=1, is_addition=True),
            ],
        ),
        env["admin"],
    )
    child = db.get(Order, res["order_id"])
    assert Decimal(str(child.total_price)) == Decimal("85.00")  # 120 + 85 - 120
    db.expire_all()
    assert db.get(ProductVariant, env["v_dress"].id).quantity_available == 4
    assert db.get(ProductVariant, env["v_bag"].id).quantity_available == 2
    notes = sorted(m.notes for m in db.query(InventoryMovement).filter(InventoryMovement.related_order_id == child.id))
    assert sum("منتج إضافي" in n for n in notes) == 1
