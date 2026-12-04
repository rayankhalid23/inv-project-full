# =============================================================================
# tests/test_pdf_size_filter.py
# اختبار فلترة تصدير PDF حسب المقاس (يدعم مقاسات بالحروف والأرقام معاً مثل "5 سنوات")
# =============================================================================

import sys, os
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..')))

import io
import unittest
from datetime import datetime
from sqlalchemy import create_engine, and_
from sqlalchemy.orm import sessionmaker, joinedload

from app.models.base import Base
from app.models.inventory import Product, ProductColor, ProductVariant, Size, Catalog
from app.models.user import User
from app.models.role import Role
from app.services.pdf_generator import build_catalog_display_list, generate_catalog_pdf


class TestPdfSizeFilter(unittest.TestCase):
    """يحاكي منطق فلترة /export-pdf في app/routers/products.py مباشرة على قاعدة بيانات SQLite في الذاكرة."""

    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(cls.engine)
        cls.Session = sessionmaker(bind=cls.engine)

    def setUp(self):
        self.db = self.Session()

        role = Role(name="admin")
        self.db.add(role)
        self.db.flush()

        user = User(name="tester", phone="0900000000", password_hash="x", role_id=role.id)
        self.db.add(user)
        self.db.flush()

        catalog = Catalog(name="كتالوج تجريبي", created_by=user.id)
        self.db.add(catalog)
        self.db.flush()

        # مقاسات تحتوي على حروف وأرقام معاً
        self.size_5_years = Size(name="5 سنوات")
        self.size_m = Size(name="M")
        self.size_36 = Size(name="36")
        self.db.add_all([self.size_5_years, self.size_m, self.size_36])
        self.db.flush()

        def make_product(name, code, size, quantity_available=5):
            p = Product(
                name=name, code=code, catalog_id=catalog.id,
                description="", cost_price=0, selling_price=10,
            )
            self.db.add(p)
            self.db.flush()
            color = ProductColor(product_id=p.id, color_name="أحمر")
            self.db.add(color)
            self.db.flush()
            variant = ProductVariant(product_color_id=color.id, size_id=size.id, quantity_available=quantity_available)
            self.db.add(variant)
            self.db.flush()
            return p

        self.product_kids = make_product("قميص أطفال", "P-KIDS", self.size_5_years)
        self.product_m = make_product("قميص كبار", "P-M", self.size_m)
        self.product_shoe = make_product("حذاء", "P-SHOE", self.size_36)
        # منتج موجود فعلاً بهذا المقاس لكن نفدت كميته حالياً (0 متوفر) — يجب أن
        # يظهر في تصدير PDF لأنه منتج حقيقي في الكتالوج، وليس فلترة "متوفر للبيع فقط"
        self.product_out_of_stock = make_product("فستان نفدت كميته", "P-OOS", self.size_5_years, quantity_available=0)
        self.db.commit()

    def tearDown(self):
        self.db.rollback()
        for table in reversed(Base.metadata.sorted_tables):
            self.db.execute(table.delete())
        self.db.commit()
        self.db.close()

    def _query_by_size(self, size_name):
        """يكرر بالضبط منطق الفلترة في export_products_pdf بعد الإصلاح."""
        query = self.db.query(Product).options(
            joinedload(Product.colors).joinedload(ProductColor.variants)
        )
        clean_size_name = size_name.strip() if (size_name and isinstance(size_name, str)) else None
        if clean_size_name:
            query = query.filter(Product.colors.any(ProductColor.variants.any(
                and_(
                    ProductVariant.size.has(Size.name.ilike(clean_size_name)),
                    ProductVariant.deleted_at == None
                )
            )))
        return query.all()

    def test_filters_by_alphanumeric_size_name(self):
        """مقاس يحتوي على حروف وأرقام معاً مثل '5 سنوات' يجب أن يعمل بشكل صحيح،
        ويشمل المنتجات التي نفدت كميتها المتوفرة (0) طالما هي موجودة فعلاً بهذا المقاس."""
        results = self._query_by_size("5 سنوات")
        names = {p.name for p in results}
        self.assertEqual(names, {"قميص أطفال", "فستان نفدت كميته"})

    def test_filter_includes_out_of_stock_products(self):
        """قبل الإصلاح: كان الفلتر يستبعد أي منتج قيمة quantity_available فيه = 0،
        فيظهر 'لا توجد منتجات' رغم وجود المنتج فعلياً بهذا المقاس في الكتالوج."""
        results = self._query_by_size("5 سنوات")
        names = {p.name for p in results}
        self.assertIn("فستان نفدت كميته", names)

    def test_filters_by_pure_letters_size(self):
        results = self._query_by_size("M")
        names = {p.name for p in results}
        self.assertEqual(names, {"قميص كبار"})

    def test_filters_by_pure_number_size(self):
        results = self._query_by_size("36")
        names = {p.name for p in results}
        self.assertEqual(names, {"حذاء"})

    def test_filter_is_case_insensitive_and_trims_whitespace(self):
        results = self._query_by_size("  m  ")
        names = {p.name for p in results}
        self.assertEqual(names, {"قميص كبار"})

    def test_no_filter_returns_all_products(self):
        results = self._query_by_size(None)
        names = {p.name for p in results}
        self.assertEqual(names, {"قميص أطفال", "قميص كبار", "حذاء", "فستان نفدت كميته"})

    def test_duplicate_product_names_are_allowed(self):
        """لا يجب رفض إنشاء منتج بنفس اسم منتج آخر — القيد أُزيل من create_product/update_product."""
        p2 = Product(
            name="قميص أطفال",  # نفس اسم self.product_kids تماماً
            code="P-KIDS-2",
            catalog_id=self.product_kids.catalog_id,
            description="", cost_price=0, selling_price=15,
        )
        self.db.add(p2)
        self.db.commit()  # يجب ألا يرمي أي استثناء بسبب تكرار الاسم

        same_name_products = self.db.query(Product).filter(Product.name == "قميص أطفال").all()
        self.assertEqual(len(same_name_products), 2)


class TestPdfOutputRespectsSizeFilter(unittest.TestCase):
    """قبل الإصلاح: استعلام الفلترة كان يختار المنتجات الصحيحة، لكن مُولّد الـ PDF
    يرسم *كل* مقاسات المنتج ويستبعد أي مقاس كميته صفر — فيخرج الملف إمّا بمقاسات
    لم يطلبها المستخدم، أو فارغاً تماماً (ترويسة بلا كروت) دون أي رسالة خطأ."""

    @classmethod
    def setUpClass(cls):
        cls.engine = create_engine("sqlite:///:memory:")
        Base.metadata.create_all(cls.engine)
        cls.Session = sessionmaker(bind=cls.engine)

    def setUp(self):
        self.db = self.Session()

        role = Role(name="admin")
        self.db.add(role)
        self.db.flush()
        user = User(name="tester", phone="0900000001", password_hash="x", role_id=role.id)
        self.db.add(user)
        self.db.flush()
        catalog = Catalog(name="كتالوج", created_by=user.id)
        self.db.add(catalog)
        self.db.flush()

        self.size_6y = Size(name="6 سنوات")
        self.size_xl = Size(name="XL")
        self.db.add_all([self.size_6y, self.size_xl])
        self.db.flush()

        self.product = Product(
            name="فستان", code="P-1", catalog_id=catalog.id,
            description="", cost_price=0, selling_price=20,
        )
        self.db.add(self.product)
        self.db.flush()
        self.color = ProductColor(product_id=self.product.id, color_name="أحمر")
        self.db.add(self.color)
        self.db.flush()
        self.db.add_all([
            ProductVariant(product_color_id=self.color.id, size_id=self.size_6y.id, quantity_available=0),
            ProductVariant(product_color_id=self.color.id, size_id=self.size_xl.id, quantity_available=7),
        ])
        self.db.commit()
        self.db.refresh(self.product)

    def tearDown(self):
        self.db.rollback()
        for table in reversed(Base.metadata.sorted_tables):
            self.db.execute(table.delete())
        self.db.commit()
        self.db.close()

    def test_output_contains_only_the_filtered_size(self):
        cards = build_catalog_display_list([self.product], size_name="XL")
        self.assertEqual(len(cards), 1)
        self.assertEqual(cards[0]["sizes_list"], ["XL"])
        self.assertNotIn("6 سنوات", cards[0]["sizes_list"])

    def test_out_of_stock_size_is_hidden(self):
        """المقاس الذي نفدت كميته لا يظهر في الكتالوج (والراوتر يردّ 404 مفهوماً)."""
        self.assertEqual(build_catalog_display_list([self.product], size_name="6 سنوات"), [])

    def test_out_of_stock_color_is_hidden(self):
        """لون نفدت كل مقاساته لا يظهر له كرت، بينما اللون المتوفر يظهر."""
        empty_color = ProductColor(product_id=self.product.id, color_name="أزرق")
        self.db.add(empty_color)
        self.db.flush()
        self.db.add(ProductVariant(product_color_id=empty_color.id, size_id=self.size_xl.id, quantity_available=0))
        self.db.commit()
        self.db.refresh(self.product)
        cards = build_catalog_display_list([self.product])
        self.assertEqual([c["color_name"] for c in cards], ["أحمر"])

    def test_fully_out_of_stock_product_is_hidden(self):
        for v in self.db.query(ProductVariant).all():
            v.quantity_available = 0
        self.db.commit()
        self.db.refresh(self.product)
        self.assertEqual(build_catalog_display_list([self.product]), [])

    def test_deleted_size_is_excluded(self):
        self.size_xl.deleted_at = datetime(2026, 1, 1)
        self.db.commit()
        self.db.refresh(self.product)
        self.assertEqual(build_catalog_display_list([self.product]), [])

    def test_size_match_ignores_case_and_whitespace(self):
        cards = build_catalog_display_list([self.product], size_name="  xl  ")
        self.assertEqual(len(cards), 1)
        self.assertEqual(cards[0]["sizes_list"], ["XL"])

    def test_without_filter_only_in_stock_sizes_are_rendered(self):
        cards = build_catalog_display_list([self.product])
        self.assertEqual(len(cards), 1)
        self.assertEqual(cards[0]["sizes_list"], ["XL"])

    def test_unknown_size_yields_no_cards(self):
        """صفر كروت هو ما يجعل الراوتر يردّ 404 برسالة مفهومة بدل ملف فارغ."""
        self.assertEqual(build_catalog_display_list([self.product], size_name="مقاس غير موجود"), [])

    def test_deleted_variant_is_excluded(self):
        variant = self.db.query(ProductVariant).filter(
            ProductVariant.size_id == self.size_xl.id
        ).first()
        variant.deleted_at = datetime(2026, 1, 1)
        self.db.commit()
        self.db.refresh(self.product)
        self.assertEqual(build_catalog_display_list([self.product], size_name="XL"), [])

    def test_deleted_color_is_excluded(self):
        self.color.deleted_at = datetime(2026, 1, 1)
        self.db.commit()
        self.db.refresh(self.product)
        self.assertEqual(build_catalog_display_list([self.product]), [])

    def test_generated_pdf_is_a_valid_non_empty_file(self):
        buffer = io.BytesIO()
        generate_catalog_pdf([self.product], buffer, size_name="XL")
        data = buffer.getvalue()
        self.assertTrue(data.startswith(b"%PDF"))
        self.assertGreater(len(data), 1000)


if __name__ == "__main__":
    unittest.main(verbosity=2)
