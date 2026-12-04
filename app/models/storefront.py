from sqlalchemy import (
    Column,
    Integer,
    String,
    Text,
    Boolean,
    DateTime,
    TIMESTAMP,
    ForeignKey,
    Numeric,
    JSON,
    LargeBinary,
    func,
    Index,
)
from sqlalchemy.dialects.mysql import MEDIUMBLOB
from sqlalchemy.orm import relationship
from app.models.base import Base


class StoreProfile(Base):
    """
    إعدادات وهوية متجر بيلاجو (Single-Store Profile).
    سجل واحد (id=1) يجمع الاسم، الشعار، أرقام التواصل، الفروع، سياسة الاستبدال،
    وإعدادات الظهور في المتجر الإلكتروني.
    """
    __tablename__ = "store_profile"
    __table_args__ = {"extend_existing": True}

    id = Column(Integer, primary_key=True)
    store_name = Column(String(255), nullable=False, default="بيلاجو")
    store_slug = Column(String(100), unique=True, nullable=True, index=True, default="bellagio")
    store_tagline = Column(String(255), nullable=True, default="أرقى الأزياء والمنتجات")
    store_category = Column(String(100), nullable=True, default="ملابس وأزياء")
    primary_color = Column(String(20), nullable=True, default="#800000")
    store_theme = Column(JSON, nullable=True)

    is_storefront_enabled = Column(Boolean, default=True, server_default="1", nullable=False)
    is_customization_completed = Column(Boolean, default=False, server_default="0", nullable=False)
    customization_completed_at = Column(DateTime, nullable=True)

    logo_url = Column(String(1000), nullable=True)
    phone_primary = Column(String(30), nullable=True)
    phone_secondary = Column(String(30), nullable=True)
    address = Column(String(500), nullable=True)
    invoice_policy = Column(
        Text,
        nullable=True,
        default="البضاعة المباعة تُستبدل خلال 3 أيام من تاريخ الفاتورة بشرط وجود ملصق الـ QR وسلامة القطعة.",
    )
    show_prices_in_catalog = Column(Boolean, default=True, server_default="1", nullable=False)

    created_at = Column(TIMESTAMP, server_default=func.now())
    updated_at = Column(TIMESTAMP, server_default=func.now(), onupdate=func.now())


class StorefrontConfig(Base):
    """
    إعدادات وتصميم المتجر الإلكتروني (القوالب، الألوان، الخطوط، رسوم التوصيل، JSON الثيم).
    """
    __tablename__ = "storefront_configs"
    __table_args__ = {"extend_existing": True}

    id = Column(Integer, primary_key=True)
    store_id = Column(Integer, unique=True, nullable=False, default=1, index=True)

    store_category = Column(String(100), nullable=True, default="ملابس وأزياء")
    primary_color = Column(String(20), nullable=True, default="#800000")
    font_family = Column(String(80), nullable=True, default="Tajawal")

    header_template = Column(Integer, nullable=False, default=1)
    hero_template = Column(Integer, nullable=False, default=1)
    products_template = Column(Integer, nullable=False, default=1)
    product_details_template = Column(Integer, nullable=False, default=1)
    footer_template = Column(Integer, nullable=False, default=1)

    delivery_fee = Column(Numeric(12, 2), nullable=False, default=10)
    show_filters = Column(Boolean, nullable=False, default=True)
    is_customization_completed = Column(Boolean, nullable=False, default=False, server_default="0")
    customization_completed_at = Column(DateTime, nullable=True)

    theme_version = Column(Integer, nullable=False, default=1)
    theme_json = Column(JSON, nullable=True)

    created_at = Column(TIMESTAMP, server_default=func.now())
    updated_at = Column(TIMESTAMP, server_default=func.now(), onupdate=func.now())


class StorefrontMedia(Base):
    """
    نسخة احتياطية دائمة لصور المتجر الإلكتروني (الشعار وبانرات الواجهة) داخل قاعدة البيانات.
    """
    __tablename__ = "storefront_media"
    __table_args__ = (
        Index("ix_storefront_media_cat_file", "category", "filename", unique=True),
        {"extend_existing": True},
    )

    id = Column(Integer, primary_key=True)
    category = Column(String(40), nullable=False, default="storefront")  # 'logos' | 'storefront'
    filename = Column(String(255), nullable=False, unique=True, index=True)
    content_type = Column(String(80), nullable=False, default="image/webp")
    size_bytes = Column(Integer, nullable=False, default=0)
    data = Column(LargeBinary().with_variant(MEDIUMBLOB, "mysql"), nullable=False)
    created_at = Column(TIMESTAMP, server_default=func.now())


class StorefrontPwaHandoff(Base):
    """
    حزمة نقل تلقائي مؤمّنة لبيانات وطلبات الزبون من المتصفح إلى تطبيق المتجر المثبّت (PWA).
    """
    __tablename__ = "storefront_pwa_handoffs"
    __table_args__ = (
        Index("ix_sf_pwa_handoff_exp", "expires_at"),
        {"extend_existing": True},
    )

    id = Column(Integer, primary_key=True)
    token = Column(String(64), unique=True, nullable=False, index=True)
    payload_json = Column(JSON, nullable=False)
    created_at = Column(TIMESTAMP, server_default=func.now())
    expires_at = Column(DateTime, nullable=False, index=True)


class PushSubscription(Base):
    """
    اشتراكات إشعارات Web Push الخاصة بموظفي وإدارة بيلاجو.
    """
    __tablename__ = "push_subscriptions"
    __table_args__ = (
        Index("ix_push_subs_user_active", "user_id", "is_active"),
        {"extend_existing": True},
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)

    endpoint = Column(String(700), unique=True, nullable=False, index=True)
    p256dh = Column(String(255), nullable=False)
    auth = Column(String(255), nullable=False)
    user_agent = Column(String(500), nullable=True)

    is_active = Column(Boolean, default=True, nullable=False)
    last_notified_at = Column(DateTime, nullable=True)
    created_at = Column(TIMESTAMP, server_default=func.now())
    updated_at = Column(TIMESTAMP, server_default=func.now(), onupdate=func.now())

    user = relationship("User", foreign_keys=[user_id])


class StorefrontCustomerPushSubscription(Base):
    """
    اشتراكات إشعارات Web Push الخاصة بزبائن المتجر الإلكتروني لمتابعة تحديثات حالة طلباتهم.
    """
    __tablename__ = "storefront_customer_push_subscriptions"
    __table_args__ = (
        Index("ix_sf_cust_push_ep_order", "endpoint_hash", "order_id", unique=True),
        Index("ix_sf_cust_push_order_active", "order_id", "is_active"),
        {"extend_existing": True},
    )

    id = Column(Integer, primary_key=True)
    order_id = Column(Integer, ForeignKey("orders.id", ondelete="CASCADE"), nullable=False, index=True)

    endpoint = Column(String(700), nullable=False)
    endpoint_hash = Column(String(64), nullable=False)
    p256dh = Column(String(255), nullable=False)
    auth = Column(String(255), nullable=False)
    user_agent = Column(String(500), nullable=True)

    is_active = Column(Boolean, default=True, nullable=False)
    last_notified_at = Column(DateTime, nullable=True)
    created_at = Column(TIMESTAMP, server_default=func.now())
    updated_at = Column(TIMESTAMP, server_default=func.now(), onupdate=func.now())

    order = relationship("Order")


class StoreNotification(Base):
    """
    جدول الإشعارات الداخلية للنظام (In-App Notification Center).
    """
    __tablename__ = "store_notifications"
    __table_args__ = (
        Index("ix_store_notifs_role_created", "min_role_level", "created_at"),
        {"extend_existing": True},
    )

    id = Column(Integer, primary_key=True)
    actor_id = Column(Integer, ForeignKey("users.id", ondelete="SET NULL"), nullable=True, index=True)
    target_user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)

    min_role_level = Column(String(30), nullable=False, default="all", index=True)  # 'all' | 'manager' | 'admin'
    category = Column(String(50), nullable=False, default="order", index=True)
    priority = Column(String(20), nullable=False, default="normal")  # 'normal' | 'warning' | 'critical'

    title = Column(String(255), nullable=False)
    body = Column(Text, nullable=False)
    action_url = Column(String(255), nullable=True)

    created_at = Column(TIMESTAMP, server_default=func.now(), index=True)

    actor = relationship("User", foreign_keys=[actor_id])
    target_user = relationship("User", foreign_keys=[target_user_id])
    reads = relationship("StoreNotificationRead", back_populates="notification", cascade="all, delete-orphan")


class StoreNotificationRead(Base):
    """
    حالة قراءة الإشعار لكل مستخدم على حدة.
    """
    __tablename__ = "store_notification_reads"
    __table_args__ = (
        Index("ix_notif_reads_user_notif", "user_id", "notification_id", unique=True),
        {"extend_existing": True},
    )

    id = Column(Integer, primary_key=True)
    notification_id = Column(Integer, ForeignKey("store_notifications.id", ondelete="CASCADE"), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    read_at = Column(TIMESTAMP, server_default=func.now())

    notification = relationship("StoreNotification", back_populates="reads")
    user = relationship("User", foreign_keys=[user_id])
