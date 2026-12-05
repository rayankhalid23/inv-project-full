"""
اختبارات الربط الدقيق بين المخزن والمتجر الإلكتروني:
- صيغة المنتجات التي تحتاجها واجهة المتجر (صور، سعر، كتالوج، مخزون، ألوان ومقاسات)
- إظهار/إخفاء المنتج والكتالوج ينعكس فوراً على المتجر
- خصم المخزون عند الطلب + سجل حركة المخزون + مزامنة إجماليات المنتج
- عدم الخصم الجزئي عند نقص كمية أي صنف، ومنع طلب منتج مخفي
- منع تكرار الطلب بمفتاح client_request_id
- رسوم التوصيل تُحسب من إعدادات المتجر لا من المتصفح
- إلغاء الطلب يعيد المخزون، والتجهيز يحوّل المحجوز إلى مباع
- تتبّع الطلب برمز موقّع فقط، والاسترجاع/الاستبدال للطلبات المكتملة فقط
- حفظ التصميم يزامن اسم المتجر ولونه وشعاره ويحوّل صور Base64 إلى ملفات
"""
import base64
import io
from decimal import Decimal

import pytest
from fastapi import HTTPException
from PIL import Image
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

import importlib
from app.models.base import Base
from app.models.role import Role
from app.models.user import User
from app.models.inventory import Catalog, Product, ProductColor, Size, ProductVariant, InventoryMovement
from app.models.order import Order

storefront_router = importlib.import_module("app.routers.storefront_router")
products_router = importlib.import_module("app.routers.products")
catalogs_router = importlib.import_module("app.routers.catalogs")
order_service = importlib.import_module("app.services.order_service")


@pytest.fixture()
def env(tmp_path, monkeypatch):
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(bind=engine)
    db = sessionmaker(autocommit=False, autoflush=False, bind=engine)()

    db.add(Role(id=1, name="Admin"))
    db.flush()
    admin = User(name="مدير", phone="0911111111", password_hash="x", role_id=1, is_active=True)
    db.add(admin)
    db.flush()

    cat = Catalog(name="ملابس أولاد", created_by=admin.id, is_active=True, show_in_store=True)
    inactive_cat = Catalog(name="كتالوج مقفل", created_by=admin.id, is_active=False, show_in_store=True)
    db.add_all([cat, inactive_cat])
    db.flush()
    s_m, s_l = Size(name="M", sort_order=1), Size(name="L", sort_order=2)
    db.add_all([s_m, s_l])
    db.flush()

    def make_product(name, code, price, catalog, colors):
        p = Product(catalog_id=catalog.id, name=name, code=code, cost_price=Decimal("50"),
                    selling_price=Decimal(str(price)), min_stock_threshold=1, show_in_store=True, description=f"وصف {name}",
                    created_by=admin.id, main_image=f"/static/uploads/products/{code}.webp")
        db.add(p)
        db.flush()
        vids = []
        for cname, sizes in colors:
            c = ProductColor(product_id=p.id, color_name=cname, color_image=f"/static/uploads/colors/{code}_{cname}.webp")
            db.add(c)
            db.flush()
            for size, qty in sizes:
                v = ProductVariant(product_color_id=c.id, size_id=size.id, quantity_available=qty, quantity_reserved=0)
                db.add(v)
                db.flush()
                vids.append(v.id)
        return p, vids

    jacket, jacket_vids = make_product("جاكيت", "J-1", 100, cat, [("أسود", [(s_m, 5), (s_l, 0)]), ("كحلي", [(s_m, 2)])])
    shirt, shirt_vids = make_product("قميص", "S-1", 40, cat, [("أبيض", [(s_l, 1)])])
    empty, _ = make_product("بدون مقاسات", "E-1", 30, cat, [])
    hidden_cat_prod, hidden_vids = make_product("في كتالوج مقفل", "H-1", 20, inactive_cat, [("أحمر", [(s_m, 3)])])
    db.commit()

    media_root = tmp_path / "media"
    monkeypatch.setattr(storefront_router, "media_dir", lambda cat: str(media_root / cat))
    monkeypatch.setattr(storefront_router, "ensure_media_dirs", lambda: None)

    yield {
        "db": db, "admin": admin, "cat": cat, "jacket": jacket, "jacket_vids": jacket_vids,
        "shirt": shirt, "shirt_vids": shirt_vids, "empty": empty, "hidden_vids": hidden_vids,
    }
    db.close()


def _order(db, items, **extra):
    payload = {
        "customer_name": "زبون تجربة",
        "customer_phone": "0912223344",
        "customer_phones": ["0912223344"],
        "customer_city": "طرابلس",
        "customer_area": "النوفليين",
        "address_details": "قرب جامع التجربة",
        "fulfillment_method": "delivery",
        "items": items,
    }
    payload.update(extra)
    return storefront_router.create_public_storefront_order("bellagio", payload=payload, db=db)


def test_public_products_have_fields_the_store_needs(env):
    data = storefront_router.get_public_storefront("bellagio", db=env["db"])
    names = {p["name"] for p in data["products"]}
    # المنتج بلا مقاسات والمنتج في كتالوج مقفل لا يظهران
    assert names == {"جاكيت", "قميص"}

    jacket = next(p for p in data["products"] if p["name"] == "جاكيت")
    assert jacket["price"] == 100.0
    assert jacket["category"] == "ملابس أولاد"
    assert jacket["stockCount"] == 7
    assert jacket["images"][0] == "/static/uploads/products/J-1.webp"
    assert "/static/uploads/colors/J-1_أسود.webp" in jacket["images"]
    assert {c["name"] for c in jacket["colors"]} == {"أسود", "كحلي"}
    assert next(c for c in jacket["colors"] if c["name"] == "أسود")["hex"] == "#111827"
    assert jacket["sizes"] == ["M", "L"]
    # المقاس الافتراضي هو أول مقاس متوفر فعلاً
    assert jacket["default_variant_id"] == env["jacket_vids"][0]
    assert [c["name"] for c in data["catalogs"]] == ["ملابس أولاد"]
    assert data["store"]["store_theme"] == {} or isinstance(data["store"]["store_theme"], dict)


def test_hiding_product_or_catalog_reflects_in_store(env):
    db, admin = env["db"], env["admin"]
    products_router.toggle_product_store_visibility(product_id=env["shirt"].id, db=db, current_user=admin)
    names = {p["name"] for p in storefront_router.get_public_storefront("bellagio", db=db)["products"]}
    assert names == {"جاكيت"}

    # طلب منتج مخفي مرفوض حتى لو أرسل المتصفح رقم مقاسه
    with pytest.raises(HTTPException) as e:
        _order(db, [{"variant_id": env["shirt_vids"][0], "quantity": 1}])
    assert e.value.status_code == 404

    catalogs_router.toggle_catalog_store_visibility(catalog_id=env["cat"].id, db=db, current_user=admin)
    assert storefront_router.get_public_storefront("bellagio", db=db)["products"] == []

    # منتج في كتالوج مقفل لا يُطلب
    with pytest.raises(HTTPException):
        _order(db, [{"variant_id": env["hidden_vids"][0], "quantity": 1}])


def test_order_deducts_stock_logs_movement_and_syncs_totals(env):
    db = env["db"]
    v_black_m, _, v_navy_m = env["jacket_vids"]
    res = _order(db, [
        {"product_id": env["jacket"].id, "variant_id": v_black_m, "quantity": 2},
        {"product_id": env["jacket"].id, "variant_id": v_black_m, "quantity": 1},  # نفس المقاس مرتين يُدمج
        {"product_id": env["jacket"].id, "variant_id": v_navy_m, "quantity": 1},
    ], client_request_id="req-0001-abcdef")
    assert res["tracking_token"]
    assert res["subtotal_price"] == 400.0
    assert res["delivery_fee"] == 15.0  # درب السبيل: طرابلس (10) + النوفليين (5)
    assert res["total_price"] == 415.0

    db.expire_all()
    black = db.get(ProductVariant, v_black_m)
    navy = db.get(ProductVariant, v_navy_m)
    assert (black.quantity_available, black.quantity_reserved) == (2, 3)
    assert (navy.quantity_available, navy.quantity_reserved) == (1, 1)

    jacket = db.get(Product, env["jacket"].id)
    assert jacket.total_available == 3
    assert jacket.total_reserved == 4

    moves = db.query(InventoryMovement).filter(InventoryMovement.related_order_id == res["order_id"]).all()
    assert sorted((m.variant_id, m.quantity_change, m.quantity_before, m.quantity_after) for m in moves) == sorted([
        (v_black_m, 3, 5, 2), (v_navy_m, 1, 2, 1),
    ])
    assert all(m.movement_type == "sale" and m.user_id == env["admin"].id for m in moves)

    # المتجر يعرض المخزون الجديد فوراً
    pub = storefront_router.get_public_storefront("bellagio", db=db)
    assert next(p for p in pub["products"] if p["name"] == "جاكيت")["stockCount"] == 3

    # إعادة الإرسال بنفس المفتاح لا تكرر الطلب ولا الخصم
    again = _order(db, [{"variant_id": v_black_m, "quantity": 3}, {"variant_id": v_navy_m, "quantity": 1}],
                   client_request_id="req-0001-abcdef")
    assert again["order_id"] == res["order_id"] and again["duplicate"] is True
    db.expire_all()
    assert db.get(ProductVariant, v_black_m).quantity_available == 2
    assert db.query(Order).count() == 1


def test_insufficient_stock_rejects_whole_order_without_partial_deduction(env):
    db = env["db"]
    v_black_m = env["jacket_vids"][0]
    v_white_l = env["shirt_vids"][0]
    with pytest.raises(HTTPException) as e:
        _order(db, [{"variant_id": v_black_m, "quantity": 2}, {"variant_id": v_white_l, "quantity": 2}])
    assert e.value.status_code == 409
    db.expire_all()
    assert db.get(ProductVariant, v_black_m).quantity_available == 5
    assert db.get(ProductVariant, v_black_m).quantity_reserved == 0
    assert db.query(Order).count() == 0

    # مقاس نفد مخزونه
    with pytest.raises(HTTPException) as e2:
        _order(db, [{"variant_id": env["jacket_vids"][1], "quantity": 1}])
    assert e2.value.status_code == 409


def test_delivery_fee_comes_from_store_settings_not_browser(env):
    db, admin = env["db"], env["admin"]
    storefront_router.update_my_storefront_config(payload={"store_theme": {
        "checkout": {"deliveryPricing": "manual", "homeCity": "طرابلس", "insideCityFee": 7, "outsideCityFee": 25, "freeDeliveryThreshold": 300},
    }}, db=db, current_user=admin)
    v = env["jacket_vids"][0]

    inside = _order(db, [{"variant_id": v, "quantity": 1}], delivery_fee=0)
    assert inside["delivery_fee"] == 7.0 and inside["total_price"] == 107.0

    outside = _order(db, [{"variant_id": v, "quantity": 1}], customer_city="بنغازي", delivery_fee=0)
    assert outside["delivery_fee"] == 25.0

    free = _order(db, [{"variant_id": v, "quantity": 3}], customer_city="بنغازي")
    assert free["delivery_fee"] == 0.0 and free["total_price"] == 300.0

    pickup = _order(db, [{"variant_id": env["jacket_vids"][2], "quantity": 1}], fulfillment_method="pickup")
    assert pickup["delivery_fee"] == 0.0
    order = db.get(Order, pickup["order_id"])
    assert order.address == "استلام من الفرع"


def test_cancel_restores_stock_and_prepare_moves_reserved_to_sold(env):
    db, admin = env["db"], env["admin"]
    v = env["jacket_vids"][0]
    a = _order(db, [{"variant_id": v, "quantity": 2}])
    b = _order(db, [{"variant_id": v, "quantity": 1}])

    order_service.delete_order_logic(db, a["order_id"], admin.id)
    db.expire_all()
    var = db.get(ProductVariant, v)
    assert (var.quantity_available, var.quantity_reserved) == (4, 1)

    ob = db.get(Order, b["order_id"])
    order_service.transition_order_status(db, ob, "pending", "prepared")
    ob.status = "prepared"
    db.commit()
    db.expire_all()
    var = db.get(ProductVariant, v)
    assert (var.quantity_available, var.quantity_reserved, var.total_sold) == (4, 0, 1)
    assert db.get(Product, env["jacket"].id).total_sold == 1


def test_order_tracking_requires_signed_token(env):
    db = env["db"]
    res = _order(db, [{"variant_id": env["jacket_vids"][0], "quantity": 1}])
    oid = res["order_id"]

    ok = storefront_router.get_public_storefront_orders_status(
        "bellagio", payload={"orders": [{"order_id": oid, "tracking_token": res["tracking_token"]}]}, db=db)
    assert len(ok["orders"]) == 1
    o = ok["orders"][0]
    assert o["status"] == "pending" and o["stage"] == 1 and o["status_label"]
    assert o["items"][0]["name"] == "جاكيت" and o["items"][0]["colorName"] == "أسود" and o["items"][0]["sizeName"] == "M"

    bad = storefront_router.get_public_storefront_orders_status(
        "bellagio", payload={"orders": [{"order_id": oid, "tracking_token": "x" * 32}, {"order_id": oid}]}, db=db)
    assert bad["orders"] == []

    order = db.get(Order, oid)
    order.status = "in_preparation"
    db.commit()
    st = storefront_router.get_public_storefront_orders_status(
        "bellagio", payload={"orders": [{"order_id": oid, "tracking_token": res["tracking_token"]}]}, db=db)
    assert st["orders"][0]["status"] == "in_preparation" and st["orders"][0]["stage"] == 2


def test_return_exchange_only_for_delivered_orders_with_token(env):
    db = env["db"]
    res = _order(db, [{"variant_id": env["jacket_vids"][0], "quantity": 2}])
    oid, tok = res["order_id"], res["tracking_token"]
    item_id = db.get(Order, oid).items[0].id

    with pytest.raises(HTTPException) as e:
        storefront_router.create_public_return_exchange(
            "bellagio", oid, payload={"tracking_token": "bad", "return_items": [{"order_item_id": item_id, "quantity": 1}]}, db=db)
    assert e.value.status_code == 403

    with pytest.raises(HTTPException) as e2:
        storefront_router.create_public_return_exchange(
            "bellagio", oid, payload={"tracking_token": tok, "return_items": [{"order_item_id": item_id, "quantity": 1}]}, db=db)
    assert e2.value.status_code == 400  # الطلب لم يكتمل بعد

    order = db.get(Order, oid)
    order.status = "delivered"
    db.commit()

    with pytest.raises(HTTPException):
        storefront_router.create_public_return_exchange(
            "bellagio", oid, payload={"tracking_token": tok, "return_items": [{"order_item_id": item_id, "quantity": 5}]}, db=db)

    ex = storefront_router.create_public_return_exchange("bellagio", oid, payload={
        "tracking_token": tok,
        "return_items": [{"order_item_id": item_id, "quantity": 1}],
        "exchange_items": [{"variant_id": env["jacket_vids"][2], "quantity": 1}],
        "request_mode": "exchange",
        "notes": "المقاس صغير",
    }, db=db)
    assert ex["order_kind"] == "exchange" and ex["parent_order_id"] == oid and ex["tracking_token"]
    child = db.get(Order, ex["order_id"])
    assert child.order_source == "storefront" and child.status == "pending"
    assert sorted(i.item_direction for i in child.items) == ["inbound_return", "outbound"]
    assert "المقاس صغير" in child.notes


def _png_data_url():
    buf = io.BytesIO()
    Image.new("RGB", (40, 20), (128, 0, 0)).save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode()


def test_builder_save_syncs_identity_and_persists_images(env):
    db, admin = env["db"], env["admin"]
    theme = {
        "initial": {"storeName": "بيلاجو كيدز", "tagline": "أناقة الصغار", "primaryColor": "#123456",
                    "logoUrl": _png_data_url(), "fontFamily": "Cairo"},
        "header": {"template": 3},
        "hero": {"template": 2, "images": [_png_data_url(), "/store-defaults/hero-warm-oasis.webp"], "bgImage": ""},
        "products": {"template": 2, "showFilters": False},
        "checkout": {"deliveryPricing": "manual", "insideCityFee": 12, "successMessage": "شكراً لطلبك"},
        "footer": {"phones": [{"number": "0917778899"}], "workingHours": "9-5"},
    }
    res = storefront_router.update_my_storefront_config(
        payload={"store_theme": theme, "is_customization_completed": True}, db=db, current_user=admin)

    saved = res["store_theme"]
    assert saved["initial"]["logoUrl"].startswith("/static/uploads/logos/")
    assert saved["hero"]["images"][0].startswith("/static/uploads/storefront/")
    assert saved["hero"]["images"][1] == "/store-defaults/hero-warm-oasis.webp"
    assert saved["hero"]["bgImage"] == saved["hero"]["images"][0]
    assert res["store_name"] == "بيلاجو كيدز"
    assert res["primary_color"] == "#123456"
    assert res["font_family"] == "Cairo"
    assert res["header_template"] == 3 and res["products_template"] == 2
    assert res["delivery_fee"] == 12.0
    assert res["is_customization_completed"] is True
    assert res["logo_url"] == saved["initial"]["logoUrl"]

    pub = storefront_router.get_public_storefront("bellagio", db=db)
    assert pub["store"]["store_theme"]["initial"]["storeName"] == "بيلاجو كيدز"
    assert pub["store"]["phone_primary"] == "0917778899"

    order = _order(db, [{"variant_id": env["jacket_vids"][0], "quantity": 1}])
    assert order["delivery_fee"] == 12.0
    assert order["message"] == "شكراً لطلبك"

    # لون غير صالح لا يُحفظ في بيانات المتجر
    storefront_router.update_my_storefront_config(
        payload={"store_theme": {"initial": {"primaryColor": "red;}"}}}, db=db, current_user=admin)
    assert storefront_router.get_store_settings(db=db, current_user=admin)["store"]["primary_color"] == "#123456"

    my = storefront_router.get_my_storefront_config(db=db, current_user=admin)
    assert {p["name"] for p in my["products"]} == {"جاكيت", "قميص"}


def test_return_cannot_exceed_already_returned_quantity(env):
    db = env["db"]
    res = _order(db, [{"variant_id": env["jacket_vids"][0], "quantity": 2}])
    oid, tok = res["order_id"], res["tracking_token"]
    order = db.get(Order, oid)
    order.status = "delivered"
    db.commit()
    item_id = order.items[0].id

    first = storefront_router.create_public_return_exchange(
        "bellagio", oid, payload={"tracking_token": tok, "return_items": [{"order_item_id": item_id, "quantity": 2}]}, db=db)
    assert first["order_kind"] == "return"
    with pytest.raises(HTTPException) as e:
        storefront_router.create_public_return_exchange(
            "bellagio", oid, payload={"tracking_token": tok, "return_items": [{"order_item_id": item_id, "quantity": 1}]}, db=db)
    assert e.value.status_code == 400


def test_delivery_fee_defaults_match_store_screen_before_any_design_is_saved(env):
    """قبل حفظ أي تصميم: أسعار درب السبيل هي الافتراضية في الواجهة والخادم معاً."""
    db = env["db"]
    v = env["jacket_vids"][0]
    assert _order(db, [{"variant_id": v, "quantity": 1}])["delivery_fee"] == 15.0
    assert _order(db, [{"variant_id": v, "quantity": 1}], customer_city="بنغازي",
                  customer_area="الصابري")["delivery_fee"] == 30.0

    # تصميم قديم محفوظ بالصيغة المسطحة يُعامل كأنه غير موجود (كما تفعل الواجهة)
    cfg = storefront_router._get_or_create_storefront_config(db)
    cfg.theme_json = {"storeName": "قديم", "checkout": {"insideCityFee": 99, "outsideCityFee": 99}}
    db.commit()
    assert _order(db, [{"variant_id": v, "quantity": 1}], customer_city="مصراتة",
                  customer_area="مصراتة")["delivery_fee"] == 20.0

    # متجر قديم حفظ cart.deliveryFee فقط ويختار الأسعار اليدوية: يُطبَّق داخل وخارج المدينة
    cfg.theme_json = {"initial": {"storeName": "x"}, "cart": {"deliveryFee": 15},
                      "checkout": {"deliveryPricing": "manual"}}
    db.commit()
    assert _order(db, [{"variant_id": env["jacket_vids"][2], "quantity": 1}], customer_city="سبها")["delivery_fee"] == 15.0
