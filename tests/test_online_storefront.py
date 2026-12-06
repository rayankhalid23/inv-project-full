"""
اختبارات شاملة لمنظومة المتجر الإلكتروني في بيلاجو (SQLite معزولة — بدون httpx):
- إعدادات المتجر وتخصيص التصميم
- إظهار/إخفاء الكتالوجات والمنتجات والأسئلة الشائعة
- إنشاء طلب من المتجر العام + حجز المخزون + منع التكرار (idempotency_key)
- تتبع الطلب للزبون + طلب استبدال/استرجاع
- Dynamic PWA Manifest & Handoff & الإشعارات
"""
from decimal import Decimal
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.models.base import Base
from app.models.role import Role
from app.models.user import User
from app.models.inventory import Catalog, Product, ProductColor, Size, ProductVariant
from app.models.order import Order
import importlib
storefront_router = importlib.import_module("app.routers.storefront_router")
catalogs_router = importlib.import_module("app.routers.catalogs")
products_router = importlib.import_module("app.routers.products")
notifications_router = importlib.import_module("app.routers.notifications")


@pytest.fixture()
def storefront_env():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    TestingSession = sessionmaker(autocommit=False, autoflush=False, bind=engine)
    db = TestingSession()

    admin_role = Role(id=1, name="Admin")
    db.add(admin_role)
    db.flush()

    admin = User(
        name="مدير بيلاجو",
        phone="0911111111",
        password_hash="hashed",
        role_id=1,
        is_active=True,
    )
    db.add(admin)
    db.flush()

    cat = Catalog(name="ملابس رجالية", created_by=admin.id, is_active=True, show_in_store=True)
    db.add(cat)
    db.flush()

    size = Size(name="L", sort_order=1)
    db.add(size)
    db.flush()

    prod = Product(
        catalog_id=cat.id,
        name="جاكيت بيلاجو الفاخر",
        code="BEL-001",
        description="جاكيت شتوي ممتاز",
        cost_price=Decimal("100.00"),
        selling_price=Decimal("180.00"),
        min_stock_threshold=1,
        total_available=5,
        show_in_store=True,
        created_by=admin.id,
    )
    db.add(prod)
    db.flush()

    color = ProductColor(product_id=prod.id, color_name="أسود")
    db.add(color)
    db.flush()

    variant = ProductVariant(
        product_color_id=color.id,
        size_id=size.id,
        quantity_available=5,
        quantity_reserved=0,
    )
    db.add(variant)
    db.commit()

    yield {
        "db": db,
        "admin": admin,
        "catalog_id": cat.id,
        "product_id": prod.id,
        "variant_id": variant.id,
    }
    db.close()


def test_store_settings_and_builder_config(storefront_env):
    db = storefront_env["db"]
    admin = storefront_env["admin"]

    res = storefront_router.get_store_settings(db=db, current_user=admin)
    assert res["store"]["store_slug"] == "bellagio"

    upd = storefront_router.update_store_settings(
        payload={
            "store_name": "بيلاجو الرسمي",
            "whatsapp_number": "0912345678",
            "working_hours": "10 صباحاً - 10 مساءً",
            "delivery_fee": 15,
        },
        db=db,
        current_user=admin,
    )
    assert upd["store"]["store_name"] == "بيلاجو الرسمي"
    assert upd["store"]["delivery_fee"] == 15.0

    cfg = storefront_router.update_my_storefront_config(
        payload={
            "primary_color": "#800000",
            "font_family": "Tajawal",
            "delivery_fee": 15,
            "store_theme": {"header": {"template": 2}, "hero": {"template": 1}},
        },
        db=db,
        current_user=admin,
    )
    assert cfg["header_template"] == 2


def test_public_storefront_order_stock_and_idempotency(storefront_env):
    db = storefront_env["db"]
    admin = storefront_env["admin"]
    vid = storefront_env["variant_id"]
    pid = storefront_env["product_id"]

    # حفظ أسئلة شائعة للمنتج
    faq_res = products_router.update_product_faqs(
        product_id=pid,
        payload={"faqs": [{"id": "f1", "question": "هل المقاس مضبوط؟", "answer": "نعم مطابق للقياس الأوروبي."}]},
        db=db,
        current_user=admin,
    )
    assert len(faq_res["faqs"]) == 1

    # جلب المتجر العام
    data = storefront_router.get_public_storefront("bellagio", db=db)
    assert len(data["products"]) == 1
    assert data["products"][0]["faqs"][0]["question"] == "هل المقاس مضبوط؟"

    # إنشاء طلب من المتجر مع ملاحظة + idempotency_key
    order_payload = {
        "customer_name": "أحمد الطرابلسي",
        "customer_phones": ["0915556677"],
        "customer_city": "طرابلس",
        "customer_area": "بن عاشور",
        "address_details": "شارع الجمهورية قرب الجامع",
        "notes": "التوصيل بعد الساعة 5 مساءً",
        "idempotency_key": "idem-bellagio-001",
        "items": [{"variant_id": vid, "quantity": 2}],
    }
    o1 = storefront_router.create_public_storefront_order("bellagio", payload=order_payload, db=db)
    oid = o1["order_id"]
    assert o1["total_price"] == 375.0  # 2 * 180 + 15 (درب السبيل: نقل 10 + توصيل بن عاشور 5)

    # إعادة إرسال نفس الطلب بنفس idempotency_key لا يكرر الطلب ولا يخصم المخزون مرتين
    o2 = storefront_router.create_public_storefront_order("bellagio", payload=order_payload, db=db)
    assert o2["order_id"] == oid
    assert o2.get("duplicate") is True

    # التحقق من حجز المخزون في القاعدة
    db.expire_all()
    var = db.query(ProductVariant).filter(ProductVariant.id == vid).first()
    assert var.quantity_available == 3
    assert var.quantity_reserved == 2

    order_row = db.query(Order).filter(Order.id == oid).first()
    assert order_row.order_source == "storefront"
    assert order_row.notes == "التوصيل بعد الساعة 5 مساءً"

    # تتبع الطلب من الزبون
    st = storefront_router.get_public_storefront_orders_status(
        "bellagio",
        payload={"orders": [{"order_id": oid, "tracking_token": o1["tracking_token"]}]},
        db=db,
    )
    assert len(st["orders"]) == 1
    assert st["orders"][0]["order_id"] == oid

    # التحقق من وصول إشعار داخلي للموظف
    notifs = notifications_router.list_notifications(limit=20, db=db, current_user=admin)
    assert notifs["unread_count"] >= 1


def test_pwa_handoff_and_visibility(storefront_env):
    db = storefront_env["db"]
    admin = storefront_env["admin"]
    cid = storefront_env["catalog_id"]

    profile = storefront_router._get_or_create_store_profile(db)
    m = storefront_router.build_storefront_manifest_dict(profile=profile, media_base_url="https://bellagio.ly")
    assert m["display"] == "standalone"
    assert m["start_url"] == "/shop/bellagio"

    ho = storefront_router.create_pwa_handoff("bellagio", payload={"orders": [101]}, db=db)
    tok = ho["token"]
    ho_get = storefront_router.get_pwa_handoff("bellagio", handoff_token=tok, db=db)
    assert ho_get["payload"]["orders"] == [101]

    # إخفاء الكتالوج من المتجر
    tog = catalogs_router.toggle_catalog_store_visibility(catalog_id=cid, db=db, current_user=admin)
    assert tog["show_in_store"] is False

    pub_after = storefront_router.get_public_storefront("bellagio", db=db)
    assert len(pub_after["products"]) == 0


def _wa_social(theme):
    return [s for s in theme["footer"]["socials"] if s["id"] == "soc-wa"]


def test_whatsapp_field_reaches_storefront_and_survives_builder_save(storefront_env):
    """رقم الواتساب من خانته فقط: يصل للمتجر العام، لا يدخل أرقام التواصل، ولا يمسحه حفظ المصمم."""
    db, admin = storefront_env["db"], storefront_env["admin"]
    storefront_router.update_store_settings(
        payload={
            "store_name": "بيلاجو",
            "whatsapp_number": "0925550000",
            "phones": [{"id": "ph-1", "number": "0911112222", "label": "المبيعات"}],
            # الواجهة ترسل soc-wa مكرراً ضمن socials
            "socials": [
                {"id": "soc-wa", "label": "واتساب", "handle": "", "enabled": False},
                {"id": "soc-wa", "label": "واتساب", "handle": "0925550000", "enabled": True},
            ],
        },
        db=db,
        current_user=admin,
    )

    # نسخة قديمة من المصمم: بلا واتساب وبرقم تواصل مختلف
    storefront_router.update_my_storefront_config(
        payload={
            "store_theme": {
                "footer": {
                    "template": 2,
                    "phones": [{"id": "ph-1", "number": "0999999999", "label": ""}],
                    "socials": [{"id": "soc-wa", "label": "واتساب", "handle": "", "enabled": False}],
                },
            }
        },
        db=db,
        current_user=admin,
    )

    pub = storefront_router.get_public_storefront(store_identifier="bellagio", db=db)
    theme = pub["store"]["store_theme"]
    wa = _wa_social(theme)
    assert len(wa) == 1 and wa[0]["handle"] == "0925550000" and wa[0]["enabled"] is True
    assert [p["number"] for p in theme["footer"]["phones"]] == ["0911112222"]
    assert theme["footer"]["template"] == 2  # التصميم نفسه يُحفظ
    assert pub["store"]["phone_primary"] == "0911112222"

    mine = storefront_router.get_my_storefront_config(db=db, current_user=admin)
    assert _wa_social(mine["store_theme"])[0]["handle"] == "0925550000"

    settings = storefront_router.get_store_settings(db=db, current_user=admin)["store"]
    assert settings["whatsapp_number"] == "0925550000"
    assert all(p["number"] != "0925550000" for p in settings["phones"])


def test_clearing_whatsapp_disables_it_on_storefront(storefront_env):
    db, admin = storefront_env["db"], storefront_env["admin"]
    storefront_router.update_store_settings(
        payload={"store_name": "بيلاجو", "whatsapp_number": "0925550000"}, db=db, current_user=admin
    )
    storefront_router.update_store_settings(
        payload={"store_name": "بيلاجو", "whatsapp_number": ""}, db=db, current_user=admin
    )
    theme = storefront_router.get_public_storefront(store_identifier="bellagio", db=db)["store"]["store_theme"]
    wa = _wa_social(theme)
    assert wa[0]["handle"] == "" and wa[0]["enabled"] is False


def test_builder_fills_contact_data_only_when_settings_never_saved(storefront_env):
    db, admin = storefront_env["db"], storefront_env["admin"]
    storefront_router.update_my_storefront_config(
        payload={"store_theme": {"footer": {"phones": [{"id": "ph-1", "number": "0913334444", "label": ""}]}}},
        db=db,
        current_user=admin,
    )
    settings = storefront_router.get_store_settings(db=db, current_user=admin)["store"]
    assert [p["number"] for p in settings["phones"]] == ["0913334444"]
