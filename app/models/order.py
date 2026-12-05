from sqlalchemy import Column, Integer, String, Text, DECIMAL, Boolean, Enum, ForeignKey, JSON, TIMESTAMP, func, Index
from sqlalchemy.orm import relationship
from app.models.base import BaseModel


class OrderItem(BaseModel):
    __tablename__ = "order_items"
    __table_args__ = {'extend_existing': True}

    id = Column(Integer, primary_key=True, index=True)

    order_id = Column(Integer, ForeignKey("orders.id", ondelete="CASCADE"), nullable=False)
    variant_id = Column(Integer, ForeignKey("product_variants.id"), nullable=False)
    product_id = Column(Integer, ForeignKey("products.id"), nullable=False) # أضف هذا السطر
    quantity = Column(Integer, nullable=False)
    picked_quantity = Column(Integer, default=0)
    delivered_quantity = Column(Integer, default=0, nullable=True)
    returned_quantity = Column(Integer, default=0, nullable=True)
    item_direction = Column(String(20), default="outbound", nullable=True)  # 'outbound' | 'inbound_return'
    price_at_order = Column(DECIMAL(12, 2), nullable=False)
    allow_inspection = Column(Boolean, default=False, nullable=False)
    allow_try_on = Column(Boolean, default=False, nullable=False)
  

    order = relationship("Order", back_populates="items")
    variant = relationship("ProductVariant")
    product = relationship("Product")

    

class OrderAction(BaseModel):
    __tablename__ = "order_actions"
    __table_args__ = {'extend_existing': True}

    id = Column(Integer, primary_key=True)
    order_id = Column(Integer, ForeignKey("orders.id", ondelete="CASCADE"), nullable=False)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    action_type = Column(String(200), nullable=False)
    details = Column(JSON, nullable=True) # تم التأكد من وجوده لدعم تتبع التغييرات
    created_at = Column(TIMESTAMP, server_default=func.now())

    order = relationship("Order", back_populates="actions")
    user = relationship("User", foreign_keys=[user_id])


class Order(BaseModel):
    __tablename__ = "orders"
    # ✅ Indexes: تسريع أكثر الاستعلامات شيوعاً (filter by status, sort by date, soft-delete)
    __table_args__ = (
        Index('ix_orders_status', 'status'),
        Index('ix_orders_created_at', 'created_at'),
        Index('ix_orders_deleted_at', 'deleted_at'),
        Index('ix_orders_created_by', 'created_by'),
        Index('ix_orders_delivery_employee', 'delivery_employee_id', 'deleted_at'),
        Index('ix_orders_parent_order_id', 'parent_order_id'),
        {'extend_existing': True},
    )
    id = Column(Integer, primary_key=True)
    customer_name = Column(String(255), nullable=False)
    customer_phones = Column(JSON, nullable=False) # تأكد من استيراد JSON من sqlalchemy
    address = Column(String(255), nullable=False)
    social_media_source = Column(String(100), nullable=True)
    notes = Column(Text, nullable=True)
    total_price = Column(DECIMAL(12, 2), nullable=False)
    status = Column(String(50), default='pending')
    
    # حقول الموظفين (الموجودة في الصورة)
    created_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    inventory_employee_id = Column(Integer, ForeignKey("users.id"), nullable=True)

    # معلومات الشحن
    delivery_info = Column(String(255), nullable=True)
    shipping_provider = Column(String(50), nullable=True, default='custom') # 'custom' | 'darb_assabil'
    tracking_number = Column(String(100), nullable=True)
    shipment_id = Column(String(100), nullable=True)

    # حقول موظف التوصيل الداخلي
    delivery_employee_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    delivery_status = Column(String(30), nullable=True)  # assigned | picked_up | on_hold | delivered | partial_delivery | cancelled
    delivery_note = Column(Text, nullable=True)
    delivery_picked_up_at = Column(TIMESTAMP, nullable=True)
    delivery_completed_at = Column(TIMESTAMP, nullable=True)

    # إحداثيات موقع الزبون (اختياري)
    customer_latitude = Column(DECIMAL(10, 7), nullable=True)
    customer_longitude = Column(DECIMAL(10, 7), nullable=True)

    # حقول الاستبدال والاسترجاع ورسوم التوصيل
    order_kind = Column(String(20), nullable=True, default='normal')  # normal | exchange | return | mixed
    parent_order_id = Column(Integer, ForeignKey("orders.id"), nullable=True)
    original_total_price = Column(DECIMAL(12, 2), nullable=True)
    delivery_fee = Column(DECIMAL(12, 2), nullable=True, default=0)

    # حقول المتجر الإلكتروني (Additive-Only)
    order_source = Column(String(50), nullable=False, default='pos', server_default='pos')  # 'pos' | 'storefront' | 'whatsapp'
    idempotency_key = Column(String(64), nullable=True, unique=True)
    customer_city = Column(String(100), nullable=True)
    customer_area = Column(String(255), nullable=True)
    delivery_gender = Column(String(20), nullable=True)  # 'رجالي' | 'نسائي' — نوع المندوب الذي اختاره الزبون

    # حقول التوقيت (الموجودة في أسفل الصورة)
    created_at = Column(TIMESTAMP, server_default=func.now())
    updated_at = Column(TIMESTAMP, onupdate=func.now())
    deleted_at = Column(TIMESTAMP, nullable=True)

    # العلاقات
    items = relationship("OrderItem", back_populates="order", cascade="all, delete-orphan")
    actions = relationship("OrderAction", back_populates="order", cascade="all, delete-orphan")
    payments = relationship("OrderPayment", back_populates="order", cascade="all, delete-orphan")

    creator = relationship("User", foreign_keys=[created_by])
    inventory_employee = relationship("User", foreign_keys=[inventory_employee_id])
    delivery_employee = relationship("User", foreign_keys=[delivery_employee_id])
    parent_order = relationship("Order", remote_side=[id], foreign_keys=[parent_order_id])


class OrderPayment(BaseModel):
    __tablename__ = "order_payments"
    __table_args__ = (
        Index('ix_order_payments_order_id', 'order_id'),
        Index('ix_order_payments_collected_by', 'collected_by', 'settled_at'),
        {'extend_existing': True},
    )

    id = Column(Integer, primary_key=True, index=True)
    order_id = Column(Integer, ForeignKey("orders.id", ondelete="CASCADE"), nullable=False)
    amount = Column(DECIMAL(12, 2), nullable=False)  # موجب للتحصيل، سالب للرد للزبون (cash_refund)
    method = Column(String(30), nullable=False, default="cash")  # 'cash' | 'cash_refund'
    collected_by = Column(Integer, ForeignKey("users.id"), nullable=False)
    collected_at = Column(TIMESTAMP, server_default=func.now())
    settled_at = Column(TIMESTAMP, nullable=True)
    settled_by = Column(Integer, ForeignKey("users.id"), nullable=True)
    note = Column(Text, nullable=True)

    order = relationship("Order", back_populates="payments")
    collector = relationship("User", foreign_keys=[collected_by])
    settler = relationship("User", foreign_keys=[settled_by])