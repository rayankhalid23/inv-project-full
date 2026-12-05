from sqlalchemy import create_engine, text
from sqlalchemy.orm import sessionmaker
from sqlalchemy.exc import SQLAlchemyError
import os
import sys
from dotenv import load_dotenv

load_dotenv()

# رابط قاعدة البيانات MySQL مع تطبيع المشغّل للعمل التزامني المستقر
raw_url = os.getenv("DATABASE_URL", "mysql+pymysql://root:root123@localhost/inventory_db")
if raw_url.startswith("mysql+asyncmy://"):
    SQLALCHEMY_DATABASE_URL = raw_url.replace("mysql+asyncmy://", "mysql+pymysql://", 1)
elif raw_url.startswith("mysql://") and not raw_url.startswith("mysql+"):
    SQLALCHEMY_DATABASE_URL = raw_url.replace("mysql://", "mysql+pymysql://", 1)
else:
    SQLALCHEMY_DATABASE_URL = raw_url

# ---------------------------------------------------------------------
# سعة الاتصالات لكل عملية (worker)
# ---------------------------------------------------------------------
DB_POOL_SIZE = int(os.getenv("DB_POOL_SIZE", "15"))
DB_MAX_OVERFLOW = int(os.getenv("DB_MAX_OVERFLOW", "30"))

# السعة القصوى لعملية واحدة — تُستخدم أيضاً لضبط عدد خيوط التنفيذ في main.py
DB_TOTAL_PER_WORKER = DB_POOL_SIZE + DB_MAX_OVERFLOW

try:
    engine = create_engine(
        SQLALCHEMY_DATABASE_URL,
        # --- إعدادات Connection Pool لمنع التعليق عند كثرة الطلبات ---
        pool_size=DB_POOL_SIZE,
        max_overflow=DB_MAX_OVERFLOW,
        pool_timeout=10,        # ثواني الانتظار قبل رفع خطأ بدلاً من التجميد
        pool_recycle=1800,      # إعادة تأهيل الاتصالات كل 30 دقيقة لمنع انقطاع MySQL
        pool_pre_ping=True,     # التحقق من حالة الاتصال قبل الاستخدام
        # --- إعدادات الأداء ---
        echo=False,             # إيقاف طباعة SQL في الإنتاج لتوفير الموارد
        connect_args={
            "connect_timeout": 10,
            "charset": "utf8mb4",
        }
    )
except Exception as e:
    print(f"CRITICAL ERROR: Failed to connect to database: {e}")
    sys.exit(1)

# إعداد مصنع الجلسات (Sessions)
SessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

def _stamp_alembic_head() -> None:
    """
    ختم قاعدة بيانات أُنشئت للتو بـ create_all على أحدث مراجعة في Alembic.

    بدون هذا الختم تبقى القاعدة الجديدة بلا جدول alembic_version، فتظن Alembic
    لاحقاً أنها قاعدة قديمة وتحاول تنفيذ 001 من الصفر على جداول موجودة فتفشل.
    الختم يُنفَّذ فقط على قاعدة كانت فارغة تماماً قبل create_all، لأن مخطط
    create_all مطابق حرفياً لناتج سلسلة الهجرات (متحقَّق منه باختبار المطابقة).
    """
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    project_root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    ini_path = os.path.join(project_root, "alembic.ini")
    if not os.path.exists(ini_path):
        return

    cfg = Config(ini_path)
    cfg.set_main_option("script_location", os.path.join(project_root, "alembic"))
    head = ScriptDirectory.from_config(cfg).get_current_head()
    if not head:
        return

    with engine.begin() as conn:
        conn.execute(text(
            "CREATE TABLE IF NOT EXISTS alembic_version ("
            "version_num VARCHAR(32) NOT NULL, "
            "CONSTRAINT alembic_version_pkc PRIMARY KEY (version_num))"
        ))
        conn.execute(text("DELETE FROM alembic_version"))
        conn.execute(text("INSERT INTO alembic_version (version_num) VALUES (:v)"), {"v": head})
    print(f"[DB] قاعدة بيانات جديدة — تم ختمها على مراجعة Alembic: {head}")


def init_db():
    """
    تهيئة قاعدة البيانات وإنشاء الجداول بناءً على الموديلات المعرفة في النظام.
    الاستيراد هنا (وليس أعلى الملف) مقصود: يضمن تسجيل كل الموديلات على
    app.models.base.Base قبل create_all، ويتجنب أي استيراد دائري مع app.models.
    """
    import app.models  # noqa: F401 — يُسجّل كل الموديلات على الـ Base
    from app.models.base import Base
    from sqlalchemy import inspect

    try:
        # نلتقط الحالة قبل create_all لنعرف إن كانت هذه أول تهيئة على الإطلاق
        was_empty = not inspect(engine).get_table_names()

        Base.metadata.create_all(bind=engine)

        # التأكد من وجود أعمدة الشحن والتوصيل والاستبدال الجديدة في جدول orders و order_items تلقائياً
        with engine.connect() as conn:
            order_columns_to_add = [
                ("shipping_provider", "VARCHAR(50) DEFAULT 'custom' NULL"),
                ("tracking_number", "VARCHAR(100) NULL"),
                ("shipment_id", "VARCHAR(100) NULL"),
                ("delivery_employee_id", "INT NULL"),
                ("delivery_status", "VARCHAR(30) NULL"),
                ("delivery_note", "TEXT NULL"),
                ("delivery_picked_up_at", "TIMESTAMP NULL"),
                ("delivery_completed_at", "TIMESTAMP NULL"),
                ("customer_latitude", "DECIMAL(10,7) NULL"),
                ("customer_longitude", "DECIMAL(10,7) NULL"),
                ("order_kind", "VARCHAR(20) DEFAULT 'normal' NULL"),
                ("parent_order_id", "INT NULL"),
                ("original_total_price", "DECIMAL(12,2) NULL"),
                ("delivery_fee", "DECIMAL(12,2) DEFAULT 0.00 NULL"),
                ("order_source", "VARCHAR(50) DEFAULT 'pos' NOT NULL"),
                ("idempotency_key", "VARCHAR(64) NULL"),
                ("customer_city", "VARCHAR(100) NULL"),
                ("customer_area", "VARCHAR(255) NULL"),
                ("delivery_gender", "VARCHAR(20) NULL"),
            ]
            for col_name, col_type in order_columns_to_add:
                try:
                    conn.execute(text(f"ALTER TABLE orders ADD COLUMN {col_name} {col_type}"))
                    conn.commit()
                except Exception:
                    pass

            item_columns_to_add = [
                ("delivered_quantity", "INT DEFAULT 0 NULL"),
                ("returned_quantity", "INT DEFAULT 0 NULL"),
                ("item_direction", "VARCHAR(20) DEFAULT 'outbound' NULL"),
            ]
            for col_name, col_type in item_columns_to_add:
                try:
                    conn.execute(text(f"ALTER TABLE order_items ADD COLUMN {col_name} {col_type}"))
                    conn.commit()
                except Exception:
                    pass

            catalog_columns_to_add = [
                ("show_in_store", "TINYINT(1) DEFAULT 1 NOT NULL"),
            ]
            for col_name, col_type in catalog_columns_to_add:
                try:
                    conn.execute(text(f"ALTER TABLE catalogs ADD COLUMN {col_name} {col_type}"))
                    conn.commit()
                except Exception:
                    pass

            product_columns_to_add = [
                ("show_in_store", "TINYINT(1) DEFAULT 1 NOT NULL"),
                ("faqs", "JSON NULL"),
            ]
            for col_name, col_type in product_columns_to_add:
                try:
                    conn.execute(text(f"ALTER TABLE products ADD COLUMN {col_name} {col_type}"))
                    conn.commit()
                except Exception:
                    pass

        # بذر الرتب والمستخدم الافتراضي عند أول تشغيل للسيرفر
        from app.models.role import Role
        from app.models.user import User
        from app.core.security import get_password_hash

        with SessionLocal() as db:
            existing_roles = {r.name.lower(): r for r in db.query(Role).all()}
            for role_name in ["Admin", "Manager", "Employee", "Delivery"]:
                if role_name.lower() not in existing_roles:
                    new_role = Role(name=role_name)
                    db.add(new_role)
                    db.flush()
                    existing_roles[role_name.lower()] = new_role
            
            # إذا كان جدول المستخدمين فارغاً تماماً (أول رفع للسيرفر)، إنشاء حساب مدير افتراضي
            if db.query(User).count() == 0 and "admin" in existing_roles:
                admin_role = existing_roles["admin"]
                default_admin = User(
                    name="المدير العام",
                    phone="0912345678",
                    password_hash=get_password_hash("123456"),
                    role_id=admin_role.id,
                    is_active=True
                )
                db.add(default_admin)

            # بذر ملف المتجر الإلكتروني الافتراضي لبيلاجو (سجل واحد آمن)
            from app.models.storefront import StoreProfile, StorefrontConfig
            if db.query(StoreProfile).first() is None:
                db.add(StoreProfile(
                    id=1,
                    store_name="بيلاجو",
                    store_slug="bellagio",
                    store_tagline="أرقى الأزياء والمنتجات",
                    store_category="ملابس وأزياء",
                    primary_color="#800000",
                    is_storefront_enabled=True,
                ))
            if db.query(StorefrontConfig).first() is None:
                db.add(StorefrontConfig(
                    store_id=1,
                    store_category="ملابس وأزياء",
                    primary_color="#800000",
                    font_family="Tajawal",
                    delivery_fee=10,
                    show_filters=True,
                ))

            db.commit()

        # الختم بعد نجاح الإنشاء والبذر، وعلى قاعدة كانت فارغة فقط.
        # فشله لا يجوز أن يمنع الخادم من الإقلاع — القاعدة نفسها سليمة بدونه.
        if was_empty:
            try:
                _stamp_alembic_head()
            except Exception as e:
                print(f"DATABASE WARNING: Alembic stamp skipped: {e}")
    except SQLAlchemyError as e:
        print(f"DATABASE ERROR: Table creation failed: {e}")

def get_db():
    """
    Dependency: دالة لتوفير جلسة قاعدة بيانات لكل طلب (Request).
    تضمن إغلاق الجلسة تلقائياً بعد انتهاء العملية لتوفير موارد الخادم.
    """
    db = SessionLocal()
    try:
        yield db
    except SQLAlchemyError as e:
        print(f"DATABASE SESSION ERROR: {e}")
        raise
    finally:
        db.close()
