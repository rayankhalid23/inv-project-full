# =============================================================================
# tests/test_darb_assabil_payload.py
#
# اختبارات صارمة للتأكد من صحة بنية payload الشحنة لـ Darb Assabil API
# =============================================================================

import json
import unittest
from unittest.mock import MagicMock, patch

import sys, os
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

from app.services.darb_assabil_service import DarbAssabilService

VALID_SERVICE_ID = "6783c612dcf305c9e775c987"
FAKE_CONTACT_ID  = "aabbccddee1122334455aabb"

BASE_ORDER = {
    "order_id":       "ORD-001",
    "customer_phone": "0910000000",
    "customer_name":  "احمد محمد",
    "service":        VALID_SERVICE_ID,
    "paymentBy":      "receiver",
    "countryCode":    "lby",
    "city":           "طرابلس",
    "area":           "بن عاشور",
    "address":        "شارع الجمهورية",
    "notes":          "اتصل قبل التوصيل",
    "products": [
        {
            "title":        "قميص قطني",
            "quantity":     2,
            "amount":       85.0,
            "currency":     "lyd",
            "isChargeable": True,
        }
    ],
}


def _build_payload_via_mock(order_data, contact_id=FAKE_CONTACT_ID):
    svc = DarbAssabilService()
    captured = {}

    def fake_post(url, headers=None, json=None, timeout=None):
        if captured.get("payload") is None:
            captured["payload"] = json
        fake_resp = MagicMock()
        fake_resp.status_code = 201
        fake_resp.json.return_value = {"data": {"_id": "s123", "reference": "R001"}}
        return fake_resp

    with patch.object(svc, "create_contact_or_get_id", return_value=contact_id), \
         patch("requests.post", side_effect=fake_post), \
         patch.dict("os.environ", {
             "DARB_ASSABIL_API_KEY":    "test-api-key",
             "DARB_ASSABIL_ACCOUNT_ID": FAKE_CONTACT_ID,
             "DARB_ASSABIL_BASE_URL":   "https://mock.sabil.ly",
         }):
        svc.create_local_shipment(order_data)

    assert "payload" in captured, "لم يُستدعَ requests.post — راجع mock"
    return captured["payload"]


# ======== أ) allowSplitting ========
class TestAllowSplitting(unittest.TestCase):

    def _p(self, o=None):
        return _build_payload_via_mock(o or BASE_ORDER)

    def test_a1_key_exists(self):
        self.assertIn("allowSplitting", self._p(),
                      "allowSplitting غائب من المستوى الأعلى")

    def test_a2_value_is_true(self):
        self.assertIs(self._p()["allowSplitting"], True,
                      "allowSplitting يجب ان يكون True")

    def test_a3_not_nested_in_to_or_products(self):
        p = self._p()
        self.assertNotIn("allowSplitting", p.get("to", {}))
        for prod in p.get("products", []):
            self.assertNotIn("allowSplitting", prod)


# ======== ب) allowInspection و allowTesting في كل منتج ========
class TestProductFlags(unittest.TestCase):

    def test_b1_single_product_has_both_flags(self):
        p = _build_payload_via_mock(BASE_ORDER)
        prod = p["products"][0]
        self.assertIs(prod.get("allowInspection"), True)
        self.assertIs(prod.get("allowTesting"),    True)

    def test_b2_multiple_products_all_have_flags(self):
        order = {**BASE_ORDER, "products": [
            {"title": "منتج أ", "quantity": 1, "amount": 50.0,  "currency": "lyd", "isChargeable": True},
            {"title": "منتج ب", "quantity": 3, "amount": 120.0, "currency": "lyd", "isChargeable": True},
            {"title": "منتج ج", "quantity": 2, "amount": 30.0,  "currency": "lyd", "isChargeable": False},
        ]}
        p = _build_payload_via_mock(order)
        self.assertEqual(len(p["products"]), 3)
        for i, prod in enumerate(p["products"]):
            with self.subTest(i=i):
                self.assertIs(prod.get("allowInspection"), True,
                              f"allowInspection خاطئ في المنتج [{i}]")
                self.assertIs(prod.get("allowTesting"),    True,
                              f"allowTesting خاطئ في المنتج [{i}]")


# ======== ج) حالات الحافة — لا crash ========
class TestEdgeCases(unittest.TestCase):

    def test_c1_empty_products_no_crash(self):
        order = {**BASE_ORDER, "products": [], "total_amount": 200.0}
        try:
            p = _build_payload_via_mock(order)
        except Exception as e:
            self.fail(f"crash عند products=[]: {e}")
        self.assertGreater(len(p["products"]), 0)
        self.assertIs(p["products"][0].get("allowInspection"), True)
        self.assertIs(p["products"][0].get("allowTesting"),    True)
        self.assertIs(p["allowSplitting"], True)

    def test_c2_single_product_no_crash(self):
        order = {**BASE_ORDER, "products": [
            {"title": "حذاء", "quantity": 1, "amount": 95.0, "currency": "lyd", "isChargeable": True}
        ]}
        try:
            p = _build_payload_via_mock(order)
        except Exception as e:
            self.fail(f"crash عند منتج واحد: {e}")
        self.assertEqual(len(p["products"]), 1)

    def test_c3_missing_quantity_defaults_to_1(self):
        order = {**BASE_ORDER, "products": [
            {"title": "عطر", "amount": 60.0, "currency": "lyd", "isChargeable": True}
        ]}
        try:
            p = _build_payload_via_mock(order)
        except Exception as e:
            self.fail(f"crash عند غياب quantity: {e}")
        self.assertEqual(p["products"][0]["quantity"], 1)


# ======== د) الحقول الأساسية سليمة ========
class TestCoreFieldsIntact(unittest.TestCase):

    def setUp(self):
        self.p = _build_payload_via_mock(BASE_ORDER)

    def test_d1_service(self):
        self.assertEqual(self.p.get("service"), VALID_SERVICE_ID)

    def test_d2_contacts(self):
        self.assertIsInstance(self.p.get("contacts"), list)
        self.assertEqual(self.p["contacts"][0], FAKE_CONTACT_ID)

    def test_d3_payment_by(self):
        self.assertEqual(self.p.get("paymentBy"), "receiver")

    def test_d4_to_subkeys(self):
        to = self.p.get("to", {})
        for k in ["countryCode", "city", "area", "address"]:
            self.assertIn(k, to)
        self.assertEqual(to["city"], "طرابلس")
        self.assertEqual(to["area"], "بن عاشور")

    def test_d5_product_core_fields(self):
        prod = self.p["products"][0]
        self.assertEqual(prod["title"],    "قميص قطني")
        self.assertEqual(prod["quantity"], 2)
        self.assertAlmostEqual(prod["amount"], 85.0)
        self.assertEqual(prod["currency"], "lyd")
        self.assertIs(prod["isChargeable"], True)

    def test_d6_notes_present(self):
        self.assertIn("notes", self.p)


# ======== هـ) JSON النهائي مطابق للبنية المتوقعة ========
class TestFullPayloadStructureMock(unittest.TestCase):

    def test_e1_exact_json_structure(self):
        p = _build_payload_via_mock(BASE_ORDER)
        j = json.loads(json.dumps(p, ensure_ascii=False))
        for key in ["service", "contacts", "paymentBy", "allowSplitting", "to", "products", "notes"]:
            self.assertIn(key, j, f"الحقل '{key}' غائب من JSON النهائي")
        self.assertIs(j["allowSplitting"], True)
        for i, prod in enumerate(j.get("products", [])):
            with self.subTest(i=i):
                self.assertIs(prod.get("allowInspection"), True)
                self.assertIs(prod.get("allowTesting"),    True)

    def test_e2_json_serializable(self):
        p = _build_payload_via_mock(BASE_ORDER)
        try:
            json.dumps(p)
        except (TypeError, ValueError) as e:
            self.fail(f"payload غير قابل لـ JSON: {e}")


# ======== و) اختبارات سلبية — أسماء خاطئة يجب أن تغيب ========
class TestNegativeFieldNames(unittest.TestCase):

    def setUp(self):
        self.p = _build_payload_via_mock(BASE_ORDER)

    # -- المستوى الأعلى --
    def test_f1_no_splittable(self):
        self.assertNotIn("splittable",   self.p, "splittable اسم خاطئ")

    def test_f2_no_allow_split(self):
        self.assertNotIn("allowSplit",   self.p, "allowSplit اسم خاطئ")

    def test_f3_no_is_splittable(self):
        self.assertNotIn("isSplittable", self.p, "isSplittable اسم خاطئ")

    # -- داخل المنتجات --
    def test_f4_no_inspection(self):
        for i, prod in enumerate(self.p.get("products", [])):
            with self.subTest(i=i):
                self.assertNotIn("inspection", prod)

    def test_f5_no_allow_open(self):
        for i, prod in enumerate(self.p.get("products", [])):
            with self.subTest(i=i):
                self.assertNotIn("allowOpen", prod)

    def test_f6_no_testing(self):
        for i, prod in enumerate(self.p.get("products", [])):
            with self.subTest(i=i):
                self.assertNotIn("testing", prod)

    def test_f7_no_allow_try(self):
        for i, prod in enumerate(self.p.get("products", [])):
            with self.subTest(i=i):
                self.assertNotIn("allowTry", prod)

    def test_f8_no_is_testable(self):
        for i, prod in enumerate(self.p.get("products", [])):
            with self.subTest(i=i):
                self.assertNotIn("isTestable", prod)


# ======== ز) الوضع الصحيح للحقول — لا تختلط المستويات (النقطة 2) ========
class TestPlacementCorrectness(unittest.TestCase):
    """
    تأكيد أن allowInspection و allowTesting غير موجودين في المستوى الأعلى،
    وأن allowSplitting غير موجود داخل عناصر products.
    """

    def setUp(self):
        self.p = _build_payload_via_mock(BASE_ORDER)

    def test_g1_allow_inspection_not_at_top_level(self):
        """allowInspection يجب ألا يكون في المستوى الأعلى من body"""
        self.assertNotIn(
            "allowInspection", self.p,
            "allowInspection وُجد في المستوى الأعلى — يجب أن يكون داخل products فقط"
        )

    def test_g2_allow_testing_not_at_top_level(self):
        """allowTesting يجب ألا يكون في المستوى الأعلى من body"""
        self.assertNotIn(
            "allowTesting", self.p,
            "allowTesting وُجد في المستوى الأعلى — يجب أن يكون داخل products فقط"
        )

    def test_g3_allow_splitting_not_inside_any_product(self):
        """allowSplitting يجب ألا يكون داخل أي عنصر من products"""
        for i, prod in enumerate(self.p.get("products", [])):
            with self.subTest(product_index=i):
                self.assertNotIn(
                    "allowSplitting", prod,
                    f"allowSplitting وُجد داخل المنتج [{i}] — يجب أن يكون في المستوى الأعلى فقط"
                )

    def test_g4_multiple_products_flags_only_in_products(self):
        """مع منتجات متعددة: الحقول في أماكنها الصحيحة حصراً"""
        order = {**BASE_ORDER, "products": [
            {"title": "منتج 1", "quantity": 1, "amount": 40.0, "currency": "lyd", "isChargeable": True},
            {"title": "منتج 2", "quantity": 2, "amount": 80.0, "currency": "lyd", "isChargeable": True},
        ]}
        p = _build_payload_via_mock(order)
        # allowSplitting فقط في الأعلى
        self.assertIn("allowSplitting", p)
        self.assertNotIn("allowInspection", p)
        self.assertNotIn("allowTesting", p)
        # allowInspection + allowTesting فقط داخل كل منتج
        for i, prod in enumerate(p.get("products", [])):
            with self.subTest(i=i):
                self.assertNotIn("allowSplitting", prod,
                                 f"allowSplitting خطأ داخل المنتج [{i}]")
                self.assertIn("allowInspection", prod)
                self.assertIn("allowTesting", prod)


# ======== ح) الثبات الإلزامي — القيم hardcoded لا تتغير بأي إدخال خارجي (النقطة 4) ========
class TestHardcodedImmutability(unittest.TestCase):
    """
    يتأكد أن القيم الثلاثة دائماً True حتى لو جاء order_data بقيم false.
    الدالة تفرض True وتتجاهل أي إدخال خارجي.
    """

    def test_h1_allow_splitting_stays_true_even_if_order_says_false(self):
        """حتى لو order_data يحتوي allowSplitting=False، الـ payload يرسل True"""
        order = {**BASE_ORDER, "allowSplitting": False}
        p = _build_payload_via_mock(order)
        self.assertIs(
            p.get("allowSplitting"), True,
            "allowSplitting أصبح False — يجب أن يكون hardcoded True دائماً"
        )

    def test_h2_allow_inspection_stays_true_even_if_product_says_false(self):
        """حتى لو منتج في order_data يحتوي allowInspection=False، الـ payload يرسل True"""
        order = {**BASE_ORDER, "products": [
            {
                "title": "منتج", "quantity": 1, "amount": 50.0,
                "currency": "lyd", "isChargeable": True,
                "allowInspection": False,   # إدخال خارجي خاطئ
            }
        ]}
        p = _build_payload_via_mock(order)
        prod = p["products"][0]
        self.assertIs(
            prod.get("allowInspection"), True,
            "allowInspection أصبح False — يجب أن يكون hardcoded True دائماً"
        )

    def test_h3_allow_testing_stays_true_even_if_product_says_false(self):
        """حتى لو منتج في order_data يحتوي allowTesting=False، الـ payload يرسل True"""
        order = {**BASE_ORDER, "products": [
            {
                "title": "منتج", "quantity": 1, "amount": 50.0,
                "currency": "lyd", "isChargeable": True,
                "allowTesting": False,   # إدخال خارجي خاطئ
            }
        ]}
        p = _build_payload_via_mock(order)
        prod = p["products"][0]
        self.assertIs(
            prod.get("allowTesting"), True,
            "allowTesting أصبح False — يجب أن يكون hardcoded True دائماً"
        )

    def test_h4_all_three_stay_true_with_all_false_inputs(self):
        """الحالة الأسوأ: كل القيم الثلاثة جاءت False من الخارج — تبقى True"""
        order = {
            **BASE_ORDER,
            "allowSplitting": False,
            "products": [
                {
                    "title": "منتج أ", "quantity": 1, "amount": 30.0,
                    "currency": "lyd", "isChargeable": True,
                    "allowInspection": False,
                    "allowTesting": False,
                },
                {
                    "title": "منتج ب", "quantity": 2, "amount": 70.0,
                    "currency": "lyd", "isChargeable": False,
                    "allowInspection": False,
                    "allowTesting": False,
                },
            ]
        }
        p = _build_payload_via_mock(order)
        self.assertIs(p.get("allowSplitting"), True,
                      "allowSplitting يجب أن يكون True رغم الإدخال الخارجي")
        for i, prod in enumerate(p.get("products", [])):
            with self.subTest(product_index=i):
                self.assertIs(prod.get("allowInspection"), True,
                              f"allowInspection في المنتج [{i}] يجب أن يبقى True")
                self.assertIs(prod.get("allowTesting"), True,
                              f"allowTesting في المنتج [{i}] يجب أن يبقى True")

    def test_h5_allow_splitting_not_read_from_order_data(self):
        """
        يتأكد أن allowSplitting في payload لا يأتي من order_data،
        بل هو مكتوب ثابتاً في كود بناء الـ payload.
        """
        # حتى لو allowSplitting غائب تماماً من order_data، يجب أن يكون موجوداً في payload
        order = {k: v for k, v in BASE_ORDER.items() if k != "allowSplitting"}
        p = _build_payload_via_mock(order)
        self.assertIn("allowSplitting", p,
                      "allowSplitting يجب أن يكون موجوداً حتى لو غائب من order_data")
        self.assertIs(p["allowSplitting"], True)


class TestDarbCitiesAndCoverage(unittest.TestCase):
    """
    اختبارات التحقق من تغطية المدن والمناطق الحقيقية لدرب السبيل
    (البريقة، جالو اوجلة، تازربو، القره بولي، وغيرها)
    """

    def setUp(self):
        self.service = DarbAssabilService()

    def test_requested_cities_present_in_cities_and_areas(self):
        """التحقق من وجود المدن والمناطق المطلوبة صراحة من المستخدم"""
        cities_areas = self.service.get_cities_and_areas()

        # 1. البريقة
        self.assertIn("البريقة", cities_areas, "يجب أن تكون البريقة موجودة في قائمة المدن")
        brega_areas = cities_areas["البريقة"]
        self.assertTrue(any("العقيلة" in a or "بشر" in a or "البريقة" in a for a in brega_areas))

        # 2. جالو اوجلة
        self.assertIn("جالو اوجلة", cities_areas, "يجب أن تكون جالو اوجلة موجودة في قائمة المدن")
        jalu_areas = cities_areas["جالو اوجلة"]
        self.assertTrue(any("تازربو" in a or "الواحات" in a for a in jalu_areas))

        # 3. تازربو (متاحة كمدينة وموجودة أيضاً تحت جالو اوجلة)
        self.assertIn("تازربو", cities_areas, "يجب أن تكون تازربو متاحة للاختيار")

        # 4. القره بولي (متاحة كمدينة وموجودة تحت قصر خيار)
        self.assertIn("القره بولي", cities_areas, "يجب أن تكون القره بولي متاحة للاختيار")
        self.assertIn("قصر خيار", cities_areas, "يجب أن يكون فرع قصر خيار موجوداً")

    def test_resolve_shipping_destination(self):
        """التحقق من توجيه الوجهة لفرع درب السبيل المعتمد رسمياً"""
        # القره بولي تتبع فرع قصر خيار
        city, area = self.service.resolve_shipping_destination("القره بولي", "وسط المدينة")
        self.assertEqual(city, "قصر خيار")
        self.assertEqual(area, "القره بولي")

        # تازربو تتبع فرع جالو اوجلة
        city, area = self.service.resolve_shipping_destination("تازربو", "وسط المدينة")
        self.assertEqual(city, "جالو اوجلة")
        self.assertEqual(area, "تازربو")

        # جالو اوجلة كمدينة والمنطقة تازربو
        city, area = self.service.resolve_shipping_destination("جالو اوجلة", "تازربو")
        self.assertEqual(city, "جالو اوجلة")
        self.assertEqual(area, "تازربو")

        # البريقة كمدينة والمنطقة العقيلة أو بشر
        city, area = self.service.resolve_shipping_destination("البريقة", "العقيلة")
        self.assertEqual(city, "البريقة")
        self.assertEqual(area, "العقيلة")

        city, area = self.service.resolve_shipping_destination("البريقة", "وسط المدينة")
        self.assertEqual(city, "البريقة")
        self.assertEqual(area, "وسط المدينة")

        # طرابلس
        city, area = self.service.resolve_shipping_destination("طرابلس", "حي الأندلس")
        self.assertEqual(city, "طرابلس")
        self.assertEqual(area, "حي الأندلس")

    def test_create_shipment_payload_with_qarabulli(self):
        """التحقق من تجهيز payload الشحنة عند اختيار القره بولي"""
        order = {
            **BASE_ORDER,
            "city": "القره بولي",
            "area": "وسط المدينة",
        }
        payload = _build_payload_via_mock(order)
        self.assertEqual(payload["to"]["city"], "قصر خيار")
        self.assertEqual(payload["to"]["area"], "القره بولي")

    def test_create_shipment_payload_with_tazerbo(self):
        """التحقق من تجهيز payload الشحنة عند اختيار تازربو"""
        order = {
            **BASE_ORDER,
            "city": "تازربو",
            "area": "وسط المدينة",
        }
        payload = _build_payload_via_mock(order)
        self.assertEqual(payload["to"]["city"], "جالو اوجلة")
        self.assertEqual(payload["to"]["area"], "تازربو")

    def test_create_shipment_payload_with_brega(self):
        """التحقق من تجهيز payload الشحنة عند اختيار البريقة"""
        order = {
            **BASE_ORDER,
            "city": "البريقة",
            "area": "العقيلة",
        }
        payload = _build_payload_via_mock(order)
        self.assertEqual(payload["to"]["city"], "البريقة")
        self.assertEqual(payload["to"]["area"], "العقيلة")


class TestDarbReturnAndExchangeFlows(unittest.TestCase):
    """
    اختبارات شاملة لطلبات الاستبدال والراجع والاستبدال+راجع مع درب السبيل (mocked بالكامل).
    """

    def _make_item(self, name, color, size, qty, price, direction="outbound"):
        item = MagicMock()
        item.deleted_at = None
        item.quantity = qty
        item.price_at_order = price
        item.item_direction = direction
        item.product = MagicMock()
        item.product.name = name
        item.variant = MagicMock()
        item.variant.color = MagicMock()
        item.variant.color.color_name = color
        item.variant.size = MagicMock()
        item.variant.size.name = size
        return item

    def _make_order(self, order_kind, items, parent_order_id=100, notes=""):
        order = MagicMock()
        order.id = 500
        order.order_kind = order_kind
        order.parent_order_id = parent_order_id
        order.customer_name = "عميل اختبار"
        order.customer_phones = ["0911111111"]
        order.address = "شارع النصر"
        order.notes = notes
        order.total_price = 0
        order.items = items
        order.status = "prepared"
        return order

    def _make_shipment_req(self, area="الظهرة", notes=None):
        from app.schemas.order_schema import DarbShipmentCreateRequest
        return DarbShipmentCreateRequest(
            service=VALID_SERVICE_ID,
            city="طرابلس",
            area=area,
            address="شارع النصر",
            paymentBy="receiver",
            delivery_gender="رجالي",
            notes=notes,
        )

    def test_exchange_same_price_sends_only_outbound_and_is_replacement_true(self):
        from app.services.order_service import _build_darb_shipment_payload
        order = self._make_order("exchange", [
            self._make_item("بدلة قديمة", "أزرق", "سنة", 1, 165, "inbound_return"),
            self._make_item("بدلة جديدة", "أحمر", "سنتين", 1, 165, "outbound"),
        ])
        data = _build_darb_shipment_payload(order, self._make_shipment_req())
        self.assertIs(data["isReplacement"], True)
        self.assertEqual(len(data["products"]), 1)
        self.assertIn("بدلة جديدة", data["products"][0]["title"])
        self.assertEqual(data["products"][0]["amount"], 0.0)
        self.assertIs(data["products"][0]["isChargeable"], False)
        self.assertIn("راجع من الزبون: 1 قطعة", data["notes"])
        self.assertIn("فرق السعر: 0 د.ل", data["notes"])

        # تأكيد وصول isReplacement=True في الـ JSON النهائي لدرب السبيل
        sent = _build_payload_via_mock(data)
        self.assertIs(sent.get("isReplacement"), True)
        self.assertEqual(sent["products"][0]["amount"], 0.0)
        self.assertIs(sent["products"][0]["isChargeable"], False)

    def test_exchange_cheaper_replacement_is_replacement_true_and_negative_diff_in_note(self):
        from app.services.order_service import _build_darb_shipment_payload
        order = self._make_order("exchange", [
            self._make_item("فستان قديم", "وردي", "3 سنوات", 1, 200, "inbound_return"),
            self._make_item("فستان جديد", "أبيض", "3 سنوات", 1, 170, "outbound"),
        ])
        data = _build_darb_shipment_payload(order, self._make_shipment_req())
        self.assertIs(data["isReplacement"], True)
        self.assertEqual(len(data["products"]), 1)
        self.assertEqual(data["products"][0]["amount"], 0.0)
        self.assertIs(data["products"][0]["isChargeable"], False)
        self.assertIn("راجع من الزبون: 1 قطعة", data["notes"])
        self.assertIn("فرق السعر: -30 د.ل (يُرد للزبون)", data["notes"])

    def test_exchange_more_expensive_sends_only_price_diff_and_is_replacement_false(self):
        from app.services.order_service import _build_darb_shipment_payload
        order = self._make_order("exchange", [
            self._make_item("بدلة قديمة", "بيج", "سنة", 1, 150, "inbound_return"),
            self._make_item("بدلة أغلى", "أسود", "سنتين", 1, 175, "outbound"),
        ])
        data = _build_darb_shipment_payload(order, self._make_shipment_req())
        self.assertIs(data["isReplacement"], False)
        self.assertEqual(len(data["products"]), 1)
        self.assertEqual(data["products"][0]["amount"], 25.0)
        self.assertIs(data["products"][0]["isChargeable"], True)
        self.assertIn("راجع من الزبون: 1 قطعة", data["notes"])
        self.assertIn("فرق السعر: +25 د.ل (يدفعه الزبون)", data["notes"])

        sent = _build_payload_via_mock(data)
        self.assertNotIn("isReplacement", sent)
        self.assertEqual(sent["products"][0]["amount"], 25.0)
        self.assertIs(sent["products"][0]["isChargeable"], True)

    def test_mixed_excludes_inbound_and_calculates_exact_net_diff(self):
        from app.services.order_service import _build_darb_shipment_payload
        order = self._make_order("mixed", [
            self._make_item("قطعة راجعة 1", "أحمر", "M", 2, 100, "inbound_return"),
            self._make_item("بديل", "أزرق", "L", 1, 120, "outbound"),
            self._make_item("إضافي", "أسود", "L", 1, 110, "outbound"),
        ])
        data = _build_darb_shipment_payload(order, self._make_shipment_req())
        # outbound=230, inbound=200 -> diff=+30
        self.assertIs(data["isReplacement"], False)
        self.assertEqual(len(data["products"]), 2)
        total_sent = sum(p["amount"] * p["quantity"] for p in data["products"])
        self.assertAlmostEqual(total_sent, 30.0)
        self.assertIn("راجع من الزبون: 2 قطعة", data["notes"])
        self.assertIn("فرق السعر: +30 د.ل (يدفعه الزبون)", data["notes"])

    def test_return_order_uses_official_request_return_endpoint(self):
        from app.services.order_service import _dispatch_order_to_darb
        order = self._make_order("return", [
            self._make_item("فستان بنات", "حني", "سنة", 1, 165, "inbound_return"),
        ])
        parent_order = MagicMock()
        parent_order.shipment_id = "parent_ship_id_123"
        db = MagicMock()
        db.get.return_value = parent_order

        fake_parent_shipment = {
            "_id": "parent_ship_id_123",
            "status": "completed",
            "isReturnCreated": False,
            "products": [
                {"_id": "darb_prod_1", "title": "فستان بنات (حني - سنة)", "quantity": 1},
            ],
        }

        with patch("app.services.order_service.darb_assabil_service.get_shipment_by_id", return_value=fake_parent_shipment), \
             patch("app.services.order_service.darb_assabil_service.request_return_shipment", return_value={"success": True, "tracking_number": "RET-1", "shipment_id": "ret_1"}) as mock_ret:
            res = _dispatch_order_to_darb(db, order, self._make_shipment_req())
            self.assertTrue(res["success"])
            mock_ret.assert_called_once_with("parent_ship_id_123", [{"_id": "darb_prod_1", "quantity": 1}])

    def test_return_order_rejected_if_parent_not_completed(self):
        from app.services.order_service import _dispatch_order_to_darb
        order = self._make_order("return", [
            self._make_item("فستان بنات", "حني", "سنة", 1, 165, "inbound_return"),
        ])
        parent_order = MagicMock()
        parent_order.shipment_id = "parent_ship_id_123"
        db = MagicMock()
        db.get.return_value = parent_order

        with patch("app.services.order_service.darb_assabil_service.get_shipment_by_id", return_value={"_id": "parent_ship_id_123", "status": "pending", "products": []}):
            res = _dispatch_order_to_darb(db, order, self._make_shipment_req())
            self.assertFalse(res["success"])
            self.assertIn("اكتمال الشحنة الأصلية", res["error"])

    def test_invalid_area_wasat_almadina_rejected_for_tripoli(self):
        from app.services.order_service import _dispatch_order_to_darb
        order = self._make_order("normal", [
            self._make_item("قميص", "أبيض", "L", 1, 100, "outbound"),
        ])
        db = MagicMock()
        with patch("app.services.order_service.darb_assabil_service.get_area_rates", return_value={"طرابلس": {"الظهرة": 5, "بن عاشور": 5}}):
            res = _dispatch_order_to_darb(db, order, self._make_shipment_req(area="وسط المدينة"))
            self.assertFalse(res["success"])
            self.assertIn("غير معتمدة", res["error"])

    def test_failed_darb_shipment_does_not_mark_order_shipped(self):
        from fastapi import HTTPException
        from app.services.order_service import create_darb_shipment_for_order_logic
        order = self._make_order("normal", [
            self._make_item("قميص", "أبيض", "L", 1, 100, "outbound"),
        ])
        order.status = "prepared"
        db = MagicMock()
        db.get.return_value = order

        with patch("app.services.order_service._dispatch_order_to_darb", return_value={"success": False, "error": "خطأ تجريبي"}), \
             patch("app.services.order_service.create_order_action_log"):
            with self.assertRaises(HTTPException) as ctx:
                create_darb_shipment_for_order_logic(db, order.id, self._make_shipment_req(), user_id=1)
            self.assertEqual(ctx.exception.status_code, 502)
            self.assertEqual(order.status, "prepared")


if __name__ == "__main__":
    unittest.main(verbosity=2)

