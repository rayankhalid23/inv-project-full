import requests
from decimal import Decimal

from app.core.database import SessionLocal, init_db
from app.core.security import get_password_hash
from app.models.inventory import Catalog, Product, ProductColor, ProductVariant, Size
from app.models.user import User


BASE = "http://127.0.0.1:8000"


class _LiveClient:
    def get(self, path, **kw):
        return requests.get(BASE + path, timeout=15, **kw)

    def post(self, path, **kw):
        return requests.post(BASE + path, timeout=15, **kw)


client = _LiveClient()


def _login(phone: str, password: str) -> dict:
    resp = client.post("/auth/login", data={"username": phone, "password": password})
    assert resp.status_code == 200, f"Login failed for {phone}: {resp.text}"
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_full_delivery_return_exchange_and_cash_custody_flow():
    init_db()
    db = SessionLocal()
    try:
        # 1. التأكد من وجود سائق توصيل تجريبي (role_id=4) ومنتجين للمحاكاة
        driver = db.query(User).filter(User.phone == "0911111111").first()
        if not driver:
            driver = User(
                name="أحمد المندوب",
                phone="0911111111",
                password_hash=get_password_hash("123456"),
                role_id=4,
                is_active=True,
            )
            db.add(driver)
            db.flush()

        admin = db.query(User).filter(User.role_id == 1).first()
        cat = db.query(Catalog).filter(Catalog.name == "ملابس تجريبية").first()
        if not cat:
            cat = Catalog(name="ملابس تجريبية", is_active=True, created_by=admin.id)
            db.add(cat)
            db.flush()

        sz_m = db.query(Size).filter(Size.name == "M").first()
        if not sz_m:
            sz_m = Size(name="M", sort_order=1)
            db.add(sz_m)
            db.flush()

        sz_l = db.query(Size).filter(Size.name == "L").first()
        if not sz_l:
            sz_l = Size(name="L", sort_order=2)
            db.add(sz_l)
            db.flush()

        prod1 = db.query(Product).filter(Product.code == "TEST-DELIV-01").first()
        if not prod1:
            prod1 = Product(
                catalog_id=cat.id,
                name="بدلة شتوية فاخرة",
                code="TEST-DELIV-01",
                description="وصف تجريبي للمنتج",
                cost_price=Decimal("80.00"),
                selling_price=Decimal("150.00"),
                min_stock_threshold=2,
                total_available=20,
                created_by=admin.id,
            )
            db.add(prod1)
            db.flush()

        col1 = db.query(ProductColor).filter(ProductColor.product_id == prod1.id).first()
        if not col1:
            col1 = ProductColor(product_id=prod1.id, color_name="كحلي")
            db.add(col1)
            db.flush()

        var_m = db.query(ProductVariant).filter(
            ProductVariant.product_color_id == col1.id, ProductVariant.size_id == sz_m.id
        ).first()
        if not var_m:
            var_m = ProductVariant(
                product_color_id=col1.id,
                size_id=sz_m.id,
                quantity_available=15,
                quantity_reserved=0,
                variant_sku="TD01-1-M",
            )
            db.add(var_m)
            db.flush()
        else:
            var_m.quantity_available = max(var_m.quantity_available or 0, 15)

        var_l = db.query(ProductVariant).filter(
            ProductVariant.product_color_id == col1.id, ProductVariant.size_id == sz_l.id
        ).first()
        if not var_l:
            var_l = ProductVariant(
                product_color_id=col1.id,
                size_id=sz_l.id,
                quantity_available=15,
                quantity_reserved=0,
                variant_sku="TD01-1-L",
            )
            db.add(var_l)
            db.flush()
        else:
            var_l.quantity_available = max(var_l.quantity_available or 0, 15)

        db.commit()
        driver_id = driver.id
        var_m_id = var_m.id
        var_l_id = var_l.id
    finally:
        db.close()

    admin_headers = _login("0912345678", "123456")
    driver_headers = _login("0911111111", "123456")

    # 2. التحقق من قائمة السائقين
    r = client.get("/orders/delivery/drivers", headers=admin_headers)
    assert r.status_code == 200
    assert any(d["id"] == driver_id for d in r.json())

    # 3. إنشاء طلب عادي (2 قطعة مقاس M بسعر 150 = 300 د.ل) وتجهيزه بالمسح اليدوي
    r = client.post(
        "/orders/create",
        headers=admin_headers,
        json={
            "customer_name": "محمد الزبون",
            "customer_phones": ["0925554433"],
            "address": "طرابلس - بن عاشور",
            "items": [{"variant_id": var_m_id, "quantity": 2, "allow_inspection": True, "allow_try_on": True}],
        },
    )
    assert r.status_code == 200, r.text
    order_id = r.json()["id"]

    # تجهيز القطعتين
    for _ in range(2):
        sc = client.post(f"/orders/{order_id}/scan", headers=admin_headers, json={"variant_id": var_m_id})
        assert sc.status_code == 200, sc.text

    # قراءة المخزون قبل التوصيل للتحقق من قاعدة Zero Direct Stock Touch
    db = SessionLocal()
    stock_before_delivery = db.query(ProductVariant).filter(ProductVariant.id == var_m_id).first().quantity_available
    db.close()

    # 4. إسناد الطلب لموظف التوصيل الداخلي
    r = client.post(
        f"/orders/{order_id}/assign-delivery",
        headers=admin_headers,
        json={"delivery_employee_id": driver_id, "delivery_type": "توصيل خاص"},
    )
    assert r.status_code == 200, r.text

    # 5. السائق يرى الطلب في assigned (وبدون تسريب cost_price)
    r = client.get("/orders/delivery/my-orders", headers=driver_headers)
    assert r.status_code == 200, r.text
    driver_orders = r.json()["orders"]
    found = next((o for o in driver_orders if o["id"] == order_id), None)
    assert found is not None
    assert found["delivery_status"] == "assigned"
    assert "unit_cost" not in found["items"][0]
    assert "cost_price" not in found["items"][0]
    assert found["items"][0]["allow_inspection"] is True
    assert found["items"][0]["allow_try_on"] is True

    # 6. السائق يؤكد الاستلام من المخزن
    r = client.post(f"/orders/delivery/{order_id}/pickup", headers=driver_headers, json={})
    assert r.status_code == 200, r.text
    assert r.json()["order"]["delivery_status"] == "picked_up"

    # 7. السائق يضع الطلب تحت الانتظار: ملاحظة فارغة مرفوضة، صالحة مقبولة
    r_bad = client.post(f"/orders/delivery/{order_id}/hold", headers=driver_headers, json={"note": "   "})
    assert r_bad.status_code == 400
    r_hold = client.post(f"/orders/delivery/{order_id}/hold", headers=driver_headers, json={"note": "الزبون لا يرد"})
    assert r_hold.status_code == 200
    assert r_hold.json()["order"]["delivery_status"] == "on_hold"

    # 8. السائق ينهي التوصيل بالكامل (300 د.ل)
    r_done = client.post(
        f"/orders/delivery/{order_id}/complete",
        headers=driver_headers,
        json={"outcome": "delivered", "note": "تم التسليم نقداً"},
    )
    assert r_done.status_code == 200, r_done.text
    assert r_done.json()["order"]["delivery_status"] == "delivered"

    # التحقق من قاعدة Zero Direct Stock Touch
    db = SessionLocal()
    stock_after_delivery = db.query(ProductVariant).filter(ProductVariant.id == var_m_id).first().quantity_available
    db.close()
    assert stock_after_delivery == stock_before_delivery

    # جلب تفاصيل الطلب الأصلي لمعرفة order_item_id
    det = client.get(f"/orders/{order_id}/details", headers=admin_headers).json()
    orig_item_id = det["items"][0]["id"]
    assert det["items"][0]["remaining_returnable"] == 2

    # 9. موظف المبيعات ينشئ طلب استبدال (1 قطعة M راجع مقابل 1 قطعة L بديل، توصيل مجاني 0 د.ل)
    db = SessionLocal()
    l_avail_before = db.query(ProductVariant).filter(ProductVariant.id == var_l_id).first().quantity_available
    db.close()

    r_ex = client.post(
        f"/orders/{order_id}/return-exchange",
        headers=admin_headers,
        json={
            "request_mode": "exchange",
            "return_items": [{"order_item_id": orig_item_id, "quantity": 1}],
            "exchange_items": [{"variant_id": var_l_id, "quantity": 1, "allow_inspection": True, "allow_try_on": False}],
            "delivery_fee": 0,
            "notes": "تغيير مقاس من M إلى L",
        },
    )
    assert r_ex.status_code == 200, r_ex.text
    assert r_ex.json()["order_kind"] == "exchange"
    assert r_ex.json()["total_price"] == 0.0  # 150 - 150 + 0

    db = SessionLocal()
    l_avail_after = db.query(ProductVariant).filter(ProductVariant.id == var_l_id).first().quantity_available
    db.close()
    assert l_avail_after == l_avail_before - 1  # تم حجز البديل فوراً

    # 10. منع الإرجاع المكرر (المتبقي 1 فقط، محاولة إرجاع 2 تُرفض بـ 400)
    r_over = client.post(
        f"/orders/{order_id}/return-exchange",
        headers=admin_headers,
        json={
            "request_mode": "return",
            "return_items": [{"order_item_id": orig_item_id, "quantity": 2}],
            "exchange_items": [],
            "delivery_fee": 0,
        },
    )
    assert r_over.status_code == 400

    # 11. طلب راجع فقط للقطعة المتبقية مع إسناد فوري للسائق -> ينزل مباشرة picked_up وبصافي -150 د.ل
    r_ret = client.post(
        f"/orders/{order_id}/return-exchange",
        headers=admin_headers,
        json={
            "request_mode": "return",
            "return_items": [{"order_item_id": orig_item_id, "quantity": 1}],
            "exchange_items": [],
            "delivery_fee": 0,
            "assign_driver_id": driver_id,
            "notes": "استرجاع القطعة الثانية",
        },
    )
    assert r_ret.status_code == 200, r_ret.text
    ret_order_id = r_ret.json()["order_id"]
    assert r_ret.json()["delivery_status"] == "picked_up"
    assert r_ret.json()["total_price"] == -150.0

    # السائق ينهي طلب الراجع -> يُسجل cash_refund بقيمة -150 د.ل في عهدة النقد!
    r_ret_done = client.post(
        f"/orders/delivery/{ret_order_id}/complete",
        headers=driver_headers,
        json={"outcome": "delivered", "note": "تم استلام القطعة ورد المبلغ للزبون"},
    )
    assert r_ret_done.status_code == 200, r_ret_done.text

    # 12. عهدة النقد: 300 تحصيل - 150 رد للزبون = 150 د.ل صافي غير مسوّى، ثم تسويتها
    r_cust = client.get("/orders/cash-custody", headers=admin_headers, params={"driver_id": driver_id, "status_filter": "unsettled"})
    assert r_cust.status_code == 200, r_cust.text
    drv_entry = r_cust.json()["drivers"][0]
    assert drv_entry["unsettled_total"] == 150.0

    r_settle = client.post(
        "/orders/cash-custody/settle",
        headers=admin_headers,
        json={"driver_id": driver_id, "note": "تصفية يومية"},
    )
    assert r_settle.status_code == 200, r_settle.text
    assert r_settle.json()["settled_total"] == 150.0
