from sqlalchemy import (
    Column,
    Integer,
    String,
    Text,
    Boolean,
    ForeignKey,
    TIMESTAMP,
    LargeBinary,
    Index,
    func,
)
from sqlalchemy.dialects.mysql import MEDIUMBLOB
from sqlalchemy.orm import relationship
from app.models.base import Base


class SystemFeedback(Base):
    """
    تقييمات وآراء الموظفين والمسؤولين حول تجربتهم مع المنظومة (متجري / بيلاجو).
    يدعم التقييم النجمي (1-5)، التعليق المكتوب، والتسجيل الصوتي (حتى دقيقة)
    مع نسخة احتياطية للصوت داخل قاعدة البيانات، وموافقة الاستخدام التسويقي.
    """
    __tablename__ = "system_feedbacks"
    __table_args__ = (
        Index("ix_system_feedbacks_user_created", "user_id", "created_at"),
        {"extend_existing": True},
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    user_name = Column(String(255), nullable=False)
    user_role = Column(String(100), nullable=True)
    store_name = Column(String(255), nullable=False, default="بيلاجو")

    rating = Column(Integer, nullable=False)  # 1..5
    rating_label = Column(String(50), nullable=True)
    feedback_type = Column(String(20), nullable=False, default="text")  # text | audio | both
    comment = Column(Text, nullable=True)

    audio_url = Column(String(1000), nullable=True)
    audio_filename = Column(String(255), nullable=True, index=True)
    audio_mime_type = Column(String(80), nullable=True)
    audio_duration_sec = Column(Integer, nullable=True)
    audio_data = Column(LargeBinary().with_variant(MEDIUMBLOB, "mysql"), nullable=True)

    allow_marketing = Column(Boolean, nullable=False, default=False, server_default="0")

    created_at = Column(TIMESTAMP, server_default=func.now(), nullable=False)
    updated_at = Column(TIMESTAMP, server_default=func.now(), onupdate=func.now(), nullable=False)

    user = relationship("User")


class OwnerFeedbackPushSubscription(Base):
    """
    اشتراكات إشعارات قفل الشاشة (Web Push) الخاصة بصاحب منظومة متجري فقط
    لاستلام تنبيه فوري عند إضافة أي تقييم جديد من أي موظف أو مسؤول.
    """
    __tablename__ = "owner_feedback_push_subscriptions"
    __table_args__ = {"extend_existing": True}

    id = Column(Integer, primary_key=True, autoincrement=True)
    endpoint = Column(String(700), unique=True, nullable=False, index=True)
    p256dh = Column(String(255), nullable=False)
    auth = Column(String(255), nullable=False)
    user_agent = Column(String(500), nullable=True)
    is_active = Column(Boolean, nullable=False, default=True, server_default="1")
    last_notified_at = Column(TIMESTAMP, nullable=True)
    created_at = Column(TIMESTAMP, server_default=func.now(), nullable=False)
    updated_at = Column(TIMESTAMP, server_default=func.now(), onupdate=func.now(), nullable=False)
