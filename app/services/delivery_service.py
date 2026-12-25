from datetime import datetime
from decimal import Decimal
from typing import Dict, List, Optional

from fastapi import HTTPException
from sqlalchemy import func, or_, String
from sqlalchemy.orm import Session, joinedload

from app.crud.inventory_sync import sync_product_metrics
from app.models.inventory import InventoryMovement, Product, ProductVariant
from app.models.order import Order, OrderAction, OrderItem, OrderPayment
from app.models.user import User
from app.schemas.order_schema import (
    DeliveryAssignRequest,
    DeliveryCompleteRequest,
    SalesReturnExchangeCreate,
)
from app.services.audit_service import create_order_action_log
from app.services.order_search import build_order_search_filter


ACTIVE_DELIVERY_STATUSES = ("assigned", "picked_up", "on_hold")
FINAL_DELIVERY_STATUSES = ("delivered", "partial_delivery", "cancelled")


def _translate_arabic_digits(text: str) -> str:
    return text.translate(str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789"))


def _get_item_image(item: OrderItem) -> Optional[str]:
    if item.variant and item.variant.color and item.variant.color.color_image:
        return item.variant.color.color_image
    if item.product and item.product.main_image:
        return item.product.main_image
    return None


def _get_driver_authorized_order(db: Session, order_id: int, current_user: User, lock: bool = False) -> Order:
    q = (
        db.query(Order)
        .options(
            joinedload(Order.items).joinedload(OrderItem.product),
            joinedload(Order.items).joinedload(OrderItem.variant).joinedload(ProductVariant.color),
            joinedload(Order.items).joinedload(OrderItem.variant).joinedload(ProductVariant.size),
            joinedload(Order.delivery_employee),
        )
        .filter(Order.id == order_id, Order.deleted_at.is_(None))
    )
    if lock:
        q = q.with_for_update()
    order = q.first()
    if not order:
        raise HTTPException(status_code=404, detail="الطلب غير موجود")

    # عزل أمني: موظف التوصيل يرى ويتصرف في طلباته المسندة له فقط
    if current_user.role_id == 4 and order.delivery_employee_id != current_user.id:
        raise HTTPException(status_code=403, detail="غير مصرح لك بالوصول إلى هذا الطلب")
    return order


def _serialize_driver_order(order: Order) -> dict:
    """عرض بيانات التوصيل فقط مع إخفاء سعر التكلفة وهوامش الربح."""
    phones = order.customer_phones
    if isinstance(phones, str):
        phones = [phones]
    elif not isinstance(phones, list):
        phones = []

    items_out = []
    for it in order.items:
        if it.deleted_at is not None:
            continue
        color_name = it.variant.color.color_name if (it.variant and it.variant.color) else None
        size_name = it.variant.size.name if (it.variant and it.variant.size) else None
        items_out.append(
            {
                "id": it.id,
                "order_item_id": it.id,
                "variant_id": it.variant_id,
                "product_id": it.product_id,
                "product_name": it.product.name if it.product else "منتج",
                "color_name": color_name,
                "size": size_name,
                "image": _get_item_image(it),
                "quantity": it.quantity,
                "picked_quantity": it.picked_quantity or 0,
                "delivered_quantity": it.delivered_quantity or 0,
                "returned_quantity": it.returned_quantity or 0,
                "item_direction": it.item_direction or "outbound",
                "price_at_order": float(it.price_at_order or 0),
                "allow_inspection": bool(it.allow_inspection),
                "allow_try_on": bool(it.allow_try_on),
            }
        )

    order_kind = order.order_kind or "normal"
    return {
        "id": order.id,
        "order_id": order.id,
        "customer_name": order.customer_name,
        "customer_phones": phones,
        "address": order.address,
        "notes": order.notes,
        "total_price": float(order.total_price or 0),
        "original_total_price": float(order.original_total_price) if order.original_total_price is not None else float(order.total_price or 0),
        "delivery_fee": float(order.delivery_fee or 0),
        "status": order.status,
        "delivery_status": order.delivery_status or "assigned",
        "delivery_note": order.delivery_note,
        "delivery_info": order.delivery_info,
        "delivery_employee_id": order.delivery_employee_id,
        "delivery_employee_name": order.delivery_employee.name if order.delivery_employee else None,
        "delivery_picked_up_at": order.delivery_picked_up_at.isoformat() if order.delivery_picked_up_at else None,
        "delivery_completed_at": order.delivery_completed_at.isoformat() if order.delivery_completed_at else None,
        "customer_latitude": float(order.customer_latitude) if order.customer_latitude is not None else None,
        "customer_longitude": float(order.customer_longitude) if order.customer_longitude is not None else None,
        "delivery_gender": getattr(order, "delivery_gender", None),
        "customer_city": getattr(order, "customer_city", None),
        "customer_area": getattr(order, "customer_area", None),
        "order_kind": order_kind,
        "is_return_exchange": order_kind in ("return", "exchange", "mixed"),
        "parent_order_id": order.parent_order_id,
        "created_at": order.created_at.isoformat() if order.created_at else None,
        "items": items_out,
    }


def _record_cash_payment(
    db: Session,
    order: Order,
    amount: Decimal,
    collector_user_id: int,
    note: Optional[str] = None,
) -> Optional[OrderPayment]:
    """
    تسجيل عهدة النقد للسائق:
    - مبلغ موجب (> 0): method = 'cash' (تحصيل من الزبون)
    - مبلغ سالب (< 0): method = 'cash_refund' (رد مبلغ للزبون من عهدة السائق — يخصم تلقائياً من عهدته)
    """
    if amount is None or amount == Decimal("0.00"):
        return None

    # منع تكرار تسجيل نفس العهدة لنفس الطلب
    existing = (
        db.query(OrderPayment)
        .filter(OrderPayment.order_id == order.id, OrderPayment.deleted_at.is_(None))
        .first()
    )
    if existing:
        existing.amount = amount
        existing.method = "cash" if amount > 0 else "cash_refund"
        existing.collected_by = collector_user_id
        existing.note = note
        return existing

    payment = OrderPayment(
        order_id=order.id,
        amount=amount,
        method="cash" if amount > 0 else "cash_refund",
        collected_by=collector_user_id,
        collected_at=datetime.now(),
        note=note,
    )
    db.add(payment)
    return payment


def get_delivery_drivers_logic(db: Session) -> List[dict]:
    """جلب قائمة موظفي التوصيل النشطين (role_id == 4) مع عدد طلبياتهم النشطة."""
    drivers = (
        db.query(User)
        .filter(User.role_id == 4, User.deleted_at.is_(None), User.is_active == True)
        .order_by(User.name.asc())
        .all()
    )
    counts = dict(
        db.query(Order.delivery_employee_id, func.count(Order.id))
        .filter(
            Order.deleted_at.is_(None),
            Order.delivery_employee_id.isnot(None),
            Order.delivery_status.in_(ACTIVE_DELIVERY_STATUSES),
        )
        .group_by(Order.delivery_employee_id)
        .all()
    )
    return [
        {
            "id": d.id,
            "name": d.name,
            "phone": d.phone,
            "active_orders_count": int(counts.get(d.id, 0)),
        }
        for d in drivers
    ]


def assign_internal_delivery_logic(
    db: Session,
    order_id: int,
    delivery_data: DeliveryAssignRequest,
    user_id: int,
) -> Order:
    """
    إسناد التوصيل:
    - إذا تم تمرير delivery_employee_id: إسناد لموظف توصيل داخلي مع ضبط delivery_status
      (تلقائياً picked_up لطلب الراجع فقط، و assigned للبقية).
    - إذا لم يُمرّر delivery_employee_id: يعمل بنفس المنطق التقليدي تماماً (توافق 100%).
    """
    db_order = db.query(Order).filter(Order.id == order_id, Order.deleted_at.is_(None)).with_for_update().first()
    if not db_order:
        raise HTTPException(status_code=404, detail="الطلب غير موجود")
    if db_order.status in ("delivered", "cancelled") or db_order.delivery_status in FINAL_DELIVERY_STATUSES:
        raise HTTPException(status_code=400, detail="لا يمكن إسناد التوصيل لطلب مكتمل أو ملغي")

    delivery_type = delivery_data.delivery_type or "توصيل خاص"
    delivery_name = (delivery_data.delivery_name or "").strip()

    if delivery_data.delivery_employee_id:
        driver = (
            db.query(User)
            .filter(User.id == delivery_data.delivery_employee_id, User.deleted_at.is_(None))
            .first()
        )
        if not driver:
            raise HTTPException(status_code=404, detail="موظف التوصيل غير موجود")

        delivery_name = delivery_name or driver.name
        db_order.delivery_employee_id = driver.id
        db_order.shipping_provider = "custom"
        db_order.delivery_info = f"{driver.name} - {delivery_type}"
        db_order.status = "shipped"

        # قاعدة الراجع فقط: يتجاوز خطوة استلام المخزن تلقائياً
        if (db_order.order_kind or "normal") == "return":
            db_order.delivery_status = "picked_up"
            db_order.delivery_picked_up_at = datetime.now()
        else:
            db_order.delivery_status = "assigned"
    else:
        if not delivery_name:
            raise HTTPException(status_code=400, detail="يرجى إدخال اسم المندوب أو اختيار موظف توصيل")
        db_order.delivery_info = f"{delivery_name} - {delivery_type}"
        db_order.status = "shipped"

    create_order_action_log(
        db=db,
        order_id=order_id,
        user_id=user_id,
        action_type="delivery_assigned",
        details={
            "delivery_info": db_order.delivery_info,
            "company": delivery_name,
            "delivery_employee_id": db_order.delivery_employee_id,
            "delivery_status": db_order.delivery_status,
        },
    )

    try:
        db.commit()
        db.refresh(db_order)
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"فشل تحديث قاعدة البيانات: {str(e)}")

    return db_order


def ensure_private_delivery_not_picked_up(order: Order) -> None:
    """
    شرط تعديل إسناد التوصيل الخاص: الطلب مسند لموظف توصيل داخلي (ليس شركة شحن)
    والسائق لم يستلم الطلبية من المخزن بعد (delivery_status == 'assigned').
    """
    if order.status in ("delivered", "cancelled") or order.delivery_status in FINAL_DELIVERY_STATUSES:
        raise HTTPException(status_code=400, detail="لا يمكن تعديل التوصيل لطلب مكتمل أو ملغي")
    if (order.shipping_provider or "custom") != "custom" or not order.delivery_employee_id:
        raise HTTPException(status_code=400, detail="تعديل الإسناد متاح فقط لطلبات التوصيل الخاص المسندة لموظف توصيل")
    if order.delivery_status != "assigned":
        raise HTTPException(status_code=400, detail="لا يمكن تعديل الإسناد بعد استلام السائق للطلبية من المخزن")


def reassign_driver_logic(db: Session, order_id: int, new_driver_id: int, user_id: int) -> Order:
    """تغيير سائق التوصيل الخاص لطلب لم يُستلم بعد من المخزن."""
    db_order = db.query(Order).filter(Order.id == order_id, Order.deleted_at.is_(None)).with_for_update().first()
    if not db_order:
        raise HTTPException(status_code=404, detail="الطلب غير موجود")
    ensure_private_delivery_not_picked_up(db_order)

    if int(new_driver_id) == int(db_order.delivery_employee_id):
        raise HTTPException(status_code=400, detail="السائق المختار هو نفس السائق الحالي")

    new_driver = (
        db.query(User)
        .filter(User.id == new_driver_id, User.role_id == 4, User.deleted_at.is_(None), User.is_active == True)
        .first()
    )
    if not new_driver:
        raise HTTPException(status_code=404, detail="موظف التوصيل المختار غير موجود أو غير نشط")

    old_driver = db.query(User).filter(User.id == db_order.delivery_employee_id).first()
    old_info = db_order.delivery_info

    db_order.delivery_employee_id = new_driver.id
    db_order.delivery_info = f"{new_driver.name} - توصيل خاص"
    db_order.delivery_status = "assigned"

    create_order_action_log(
        db=db,
        order_id=order_id,
        user_id=user_id,
        action_type="driver_reassigned",
        details={
            "old_driver_id": old_driver.id if old_driver else None,
            "old_driver_name": old_driver.name if old_driver else old_info,
            "new_driver_id": new_driver.id,
            "new_driver_name": new_driver.name,
        },
    )

    try:
        db.commit()
        db.refresh(db_order)
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"فشل تحديث قاعدة البيانات: {str(e)}")
    return db_order


def get_driver_orders_logic(
    db: Session,
    current_user: User,
    delivery_filter: Optional[str] = None,
    search: Optional[str] = None,
    driver_id: Optional[int] = None,
) -> dict:
    """جلب طلبات موظف التوصيل مع العدادات الحية لكل حالة."""
    base_q = db.query(Order).filter(
        Order.deleted_at.is_(None),
        Order.delivery_employee_id.isnot(None),
    )

    # موظف التوصيل يرى طلباته فقط؛ الأدمن/المدير يمكنهم تصفية سائق محدد أو رؤية الكل
    if current_user.role_id == 4:
        base_q = base_q.filter(Order.delivery_employee_id == current_user.id)
    elif driver_id:
        base_q = base_q.filter(Order.delivery_employee_id == driver_id)

    # حساب العدادات قبل تطبيق فلتر التبويب والبحث
    raw_counts = (
        base_q.with_entities(Order.delivery_status, func.count(Order.id))
        .group_by(Order.delivery_status)
        .all()
    )
    count_map: Dict[str, int] = {k or "assigned": int(v) for k, v in raw_counts}

    counts = {
        "all": sum(count_map.values()),
        "assigned": count_map.get("assigned", 0),
        "picked_up": count_map.get("picked_up", 0),
        "on_hold": count_map.get("on_hold", 0),
        "delivered": count_map.get("delivered", 0) + count_map.get("partial_delivery", 0),
        "cancelled": count_map.get("cancelled", 0),
        "active_count": count_map.get("assigned", 0) + count_map.get("picked_up", 0) + count_map.get("on_hold", 0),
    }

    q = base_q.options(
        joinedload(Order.items).joinedload(OrderItem.product),
        joinedload(Order.items).joinedload(OrderItem.variant).joinedload(ProductVariant.color),
        joinedload(Order.items).joinedload(OrderItem.variant).joinedload(ProductVariant.size),
        joinedload(Order.delivery_employee),
    )

    if delivery_filter and delivery_filter != "all":
        if delivery_filter == "delivered":
            q = q.filter(Order.delivery_status.in_(("delivered", "partial_delivery")))
        else:
            q = q.filter(Order.delivery_status == delivery_filter)

    if search and search.strip():
        q = q.filter(build_order_search_filter(search, include_extended_fields=False))

    orders = q.order_by(Order.updated_at.desc(), Order.created_at.desc()).limit(200).all()
    return {
        "counts": counts,
        "orders": [_serialize_driver_order(o) for o in orders],
    }


def driver_confirm_pickup_logic(
    db: Session,
    order_id: int,
    current_user: User,
    note: Optional[str] = None,
) -> dict:
    order = _get_driver_authorized_order(db, order_id, current_user, lock=True)
    if order.delivery_status not in ("assigned", "on_hold", None):
        raise HTTPException(status_code=400, detail="لا يمكن تأكيد استلام هذا الطلب في حالته الحالية")

    order.delivery_status = "picked_up"
    order.delivery_picked_up_at = datetime.now()
    if note and note.strip():
        order.delivery_note = note.strip()

    create_order_action_log(
        db=db,
        order_id=order.id,
        user_id=current_user.id,
        action_type="delivery_picked_up",
        details={"note": note or "تم استلام الطلبية من المخزن"},
    )
    db.commit()
    db.refresh(order)
    return {"status": "success", "message": "تم تأكيد استلام الطلبية بنجاح", "order": _serialize_driver_order(order)}


def driver_hold_order_logic(
    db: Session,
    order_id: int,
    current_user: User,
    note: str,
) -> dict:
    if not note or not note.strip():
        raise HTTPException(status_code=400, detail="يرجى كتابة سبب التأجيل / الانتظار")

    order = _get_driver_authorized_order(db, order_id, current_user, lock=True)
    if order.delivery_status in FINAL_DELIVERY_STATUSES:
        raise HTTPException(status_code=400, detail="تم إنهاء هذا الطلب مسبقاً")
    if order.delivery_status not in ("picked_up", "on_hold"):
        raise HTTPException(status_code=400, detail="يجب تأكيد استلام الطلبية من المخزن أولاً قبل تحديث حالتها")

    order.delivery_status = "on_hold"
    order.delivery_note = note.strip()

    create_order_action_log(
        db=db,
        order_id=order.id,
        user_id=current_user.id,
        action_type="delivery_on_hold",
        details={"note": note.strip()},
    )
    db.commit()
    db.refresh(order)
    return {"status": "success", "message": "تم وضع الطلبية تحت الانتظار", "order": _serialize_driver_order(order)}


def driver_complete_order_logic(
    db: Session,
    order_id: int,
    current_user: User,
    payload: DeliveryCompleteRequest,
) -> dict:
    """
    إنهاء الطلبية عند الباب:
    - القاعدة الذهبية للمخزون (Zero Direct Stock Touch): لا يمس ProductVariant.quantity_available أبداً.
    - يسجل delivered_quantity و returned_quantity في order_items فقط.
    - يحسب التسوية المالية (عادي أو استبدال/راجع) ويسجل العهدة النقدية في order_payments.
    """
    outcome = (payload.outcome or "").strip()
    if outcome not in ("delivered", "partial_delivery", "cancelled"):
        raise HTTPException(status_code=400, detail="نتيجة التوصيل غير صالحة")

    order = _get_driver_authorized_order(db, order_id, current_user, lock=True)
    if order.delivery_status in FINAL_DELIVERY_STATUSES:
        raise HTTPException(status_code=400, detail="تم إنهاء هذا الطلب مسبقاً")
    if order.delivery_status not in ("picked_up", "on_hold"):
        raise HTTPException(status_code=400, detail="يجب تأكيد استلام الطلبية من المخزن أولاً قبل تحديث حالتها")

    active_items = [it for it in order.items if it.deleted_at is None]
    if order.original_total_price is None:
        order.original_total_price = order.total_price

    order_kind = order.order_kind or "normal"
    is_return_exchange = order_kind in ("return", "exchange", "mixed")
    delivery_fee = Decimal(str(order.delivery_fee or 0))
    now = datetime.now()
    note_clean = (payload.note or "").strip() or None

    if outcome == "delivered":
        for it in active_items:
            if (it.item_direction or "outbound") == "inbound_return":
                it.returned_quantity = it.quantity
                it.delivered_quantity = 0
            else:
                it.delivered_quantity = it.quantity
                it.returned_quantity = 0

        if is_return_exchange:
            outbound_sum = sum(
                Decimal(str(it.price_at_order or 0)) * (it.delivered_quantity or 0)
                for it in active_items
                if (it.item_direction or "outbound") != "inbound_return"
            )
            inbound_sum = sum(
                Decimal(str(it.price_at_order or 0)) * (it.returned_quantity or 0)
                for it in active_items
                if (it.item_direction or "outbound") == "inbound_return"
            )
            final_total = outbound_sum - inbound_sum + delivery_fee
        else:
            final_total = Decimal(str(order.total_price or 0))

        order.total_price = final_total
        order.delivery_status = "delivered"
        order.status = "delivered"
        order.delivery_completed_at = now
        if note_clean:
            order.delivery_note = note_clean

        collector_id = order.delivery_employee_id or current_user.id
        _record_cash_payment(db, order, final_total, collector_id, note=note_clean)

        action_type = "delivery_reconciled" if is_return_exchange else "delivery_completed"
        create_order_action_log(
            db=db,
            order_id=order.id,
            user_id=current_user.id,
            action_type=action_type,
            details={"outcome": "delivered", "final_total": float(final_total), "note": note_clean},
        )

    elif outcome == "partial_delivery":
        total_outbound_ordered = sum(
            (it.quantity or 0) for it in active_items if (it.item_direction or "outbound") != "inbound_return"
        )
        total_inbound_ordered = sum(
            (it.quantity or 0) for it in active_items if (it.item_direction or "outbound") == "inbound_return"
        )

        # منع التوصيل الجزئي لطلب عادي بقطعة واحدة أو طلب راجع بقطعة واحدة
        if order_kind == "normal" and total_outbound_ordered <= 1:
            raise HTTPException(
                status_code=400,
                detail="لا يمكن إجراء توصيل جزئي لطلب يحتوي على قطعة واحدة فقط — اختر تم التوصيل كامل أو تم الإلغاء",
            )
        if order_kind == "return" and total_inbound_ordered <= 1:
            raise HTTPException(
                status_code=400,
                detail="لا يمكن إجراء تسوية جزئية لطلب راجع يحتوي على قطعة واحدة فقط — اختر استلام كامل أو إلغاء",
            )

        items_input_by_id = {}
        items_input_by_variant = {}
        for inp in (payload.items or []):
            if inp.order_item_id:
                items_input_by_id[inp.order_item_id] = inp
            elif inp.variant_id:
                items_input_by_variant[inp.variant_id] = inp

        outbound_sum = Decimal("0.00")
        inbound_sum = Decimal("0.00")
        total_outbound_delivered = 0
        total_inbound_returned = 0

        for it in active_items:
            inp = items_input_by_id.get(it.id) or items_input_by_variant.get(it.variant_id)
            direction = it.item_direction or "outbound"
            if direction == "inbound_return":
                # قطعة قديمة يفترض أن يرجعها الزبون
                ret_qty = int(inp.returned_quantity) if inp else it.quantity
                ret_qty = max(0, min(ret_qty, it.quantity))
                it.returned_quantity = ret_qty
                it.delivered_quantity = 0
                total_inbound_returned += ret_qty
                inbound_sum += Decimal(str(it.price_at_order or 0)) * ret_qty
            else:
                # قطعة جديدة صادرة للزبون
                deliv_qty = int(inp.delivered_quantity) if inp else it.quantity
                deliv_qty = max(0, min(deliv_qty, it.quantity))
                it.delivered_quantity = deliv_qty
                it.returned_quantity = max(0, it.quantity - deliv_qty)
                total_outbound_delivered += deliv_qty
                outbound_sum += Decimal(str(it.price_at_order or 0)) * deliv_qty

        # التحقق المنطقي: منع حفظ توصيل جزئي إذا كانت كل القطع = 0 (إلغاء) أو كلها مكتملة (توصيل كامل)
        if order_kind == "normal":
            if total_outbound_delivered == 0:
                raise HTTPException(
                    status_code=400,
                    detail="لم يتم تسليم أي قطعة للزبون — هذه حالة إلغاء طلب وليست توصيلاً جزئياً",
                )
            if total_outbound_delivered >= total_outbound_ordered:
                raise HTTPException(
                    status_code=400,
                    detail="تم تحديد جميع القطع كمُسلّمة — يرجى استخدام خيار التوصيل الكامل بدلاً من الجزئي",
                )
        elif order_kind == "return":
            if total_inbound_returned == 0:
                raise HTTPException(
                    status_code=400,
                    detail="لم يتم استلام أي قطعة راجعة من الزبون — هذه حالة إلغاء طلب وليست تسوية جزئية",
                )
            if total_inbound_returned >= total_inbound_ordered:
                raise HTTPException(
                    status_code=400,
                    detail="تم استلام جميع القطع الراجعة — يرجى استخدام خيار التأكيد الكامل بدلاً من الجزئي",
                )
        else:  # exchange / mixed
            if total_outbound_delivered == 0 and total_inbound_returned == 0:
                raise HTTPException(
                    status_code=400,
                    detail="لم يتم تسليم أو استلام أي قطعة — هذه حالة إلغاء طلب وليست تسوية جزئية",
                )
            if total_outbound_delivered >= total_outbound_ordered and total_inbound_returned >= total_inbound_ordered:
                raise HTTPException(
                    status_code=400,
                    detail="جميع القطع مطابقة للطلب بالكامل — يرجى استخدام خيار التأكيد الكامل بدلاً من التسوية الجزئية",
                )

        final_total = outbound_sum - inbound_sum + delivery_fee
        order.total_price = final_total
        order.delivery_status = "partial_delivery"
        order.status = "delivered"
        order.delivery_completed_at = now
        if note_clean:
            order.delivery_note = note_clean

        collector_id = order.delivery_employee_id or current_user.id
        _record_cash_payment(db, order, final_total, collector_id, note=note_clean)

        action_type = "delivery_reconciled" if is_return_exchange else "delivery_partial"
        create_order_action_log(
            db=db,
            order_id=order.id,
            user_id=current_user.id,
            action_type=action_type,
            details={
                "outcome": "partial_delivery",
                "outbound_sum": float(outbound_sum),
                "inbound_sum": float(inbound_sum),
                "delivery_fee": float(delivery_fee),
                "final_total": float(final_total),
                "note": note_clean,
            },
        )

    else:  # cancelled
        for it in active_items:
            if (it.item_direction or "outbound") == "inbound_return":
                it.returned_quantity = 0
                it.delivered_quantity = 0
            else:
                it.delivered_quantity = 0
                it.returned_quantity = it.quantity

        order.delivery_status = "cancelled"
        order.status = "cancelled"
        order.delivery_completed_at = now
        if note_clean:
            order.delivery_note = note_clean

        create_order_action_log(
            db=db,
            order_id=order.id,
            user_id=current_user.id,
            action_type="delivery_cancelled",
            details={"outcome": "cancelled", "note": note_clean},
        )

    db.commit()
    db.refresh(order)
    return {
        "status": "success",
        "message": "تم تحديث حالة التوصيل بنجاح",
        "order": _serialize_driver_order(order),
    }


def get_already_returned_map(db: Session, parent_order_id: int) -> Dict[int, int]:
    """
    حساب إجمالي الكميات المرتجعة مسبقاً لكل variant_id عبر كل طلبات الاستبدال/الراجع
    السابقة غير الملغاة المرتبطة بنفس parent_order_id لمنع الإرجاع المكرر.
    """
    child_orders = (
        db.query(Order)
        .options(joinedload(Order.items))
        .filter(
            Order.parent_order_id == parent_order_id,
            Order.deleted_at.is_(None),
            Order.status != "cancelled",
        )
        .all()
    )
    returned_by_variant: Dict[int, int] = {}
    for co in child_orders:
        for it in co.items:
            if it.deleted_at is None and (it.item_direction or "outbound") == "inbound_return":
                returned_by_variant[it.variant_id] = returned_by_variant.get(it.variant_id, 0) + (it.quantity or 0)
    return returned_by_variant


def create_sales_return_exchange_logic(
    db: Session,
    parent_order_id: int,
    payload: SalesReturnExchangeCreate,
    current_user: User,
) -> dict:
    """
    إنشاء طلب استبدال / استرجاع / متداخل بواسطة موظف المبيعات:
    - يتحقق من عدم تجاوز الكميات المستلمة في الطلب الأصلي (باحتساب الطلبات الفرعية السابقة).
    - يحجز المخزون فوراً للقطع البديلة الصادرة (SELECT ... FOR UPDATE).
    - يسمح بالتحكم المرن في رسوم التوصيل (بما فيها 0 د.ل مجاني).
    - يدعم الإسناد الفوري لموظف التوصيل في حالة الاسترجاع فقط (return).
    """
    mode = (payload.request_mode or "").strip()
    if mode not in ("return", "exchange", "mixed"):
        raise HTTPException(status_code=400, detail="نوع العملية يجب أن يكون return أو exchange أو mixed")

    if not payload.return_items:
        raise HTTPException(status_code=400, detail="يرجى تحديد قطعة واحدة على الأقل للإرجاع من الطلب الأصلي")

    has_outbound = any((x.quantity or 0) > 0 for x in payload.exchange_items)
    # طلب «رواجع» أضيف له منتج جديد يصبح متداخلاً: فيه قطع صادرة تحتاج حجزاً وتجهيزاً من المخزن
    if mode == "return" and has_outbound:
        mode = "mixed"

    if mode in ("exchange", "mixed") and not has_outbound:
        raise HTTPException(status_code=400, detail="يرجى اختيار قطعة بديلة واحدة على الأقل للاستبدال")

    parent_order = (
        db.query(Order)
        .options(
            joinedload(Order.items).joinedload(OrderItem.product),
            joinedload(Order.items).joinedload(OrderItem.variant),
        )
        .filter(Order.id == parent_order_id, Order.deleted_at.is_(None))
        .with_for_update()
        .first()
    )
    if not parent_order:
        raise HTTPException(status_code=404, detail="الطلب الأصلي غير موجود")

    if parent_order.status in ("cancelled", "pending"):
        raise HTTPException(status_code=400, detail="لا يمكن إنشاء استبدال/استرجاع لطلب معلق أو ملغي")

    parent_items_map = {it.id: it for it in parent_order.items if it.deleted_at is None}
    already_returned_by_variant = get_already_returned_map(db, parent_order.id)

    try:
        inbound_sum = Decimal("0.00")
        outbound_sum = Decimal("0.00")
        new_order_items: List[OrderItem] = []
        movements_to_add: List[InventoryMovement] = []
        affected_product_ids = set()

        # 1. التحقق من القطع المرتجعة (inbound_return)
        for r_inp in payload.return_items:
            if r_inp.quantity <= 0:
                continue
            orig_item = parent_items_map.get(r_inp.order_item_id)
            if not orig_item:
                raise HTTPException(status_code=404, detail=f"العنصر #{r_inp.order_item_id} غير موجود في الطلب الأصلي")

            # الحد الأقصى القابل للإرجاع: delivered_quantity إذا كانت مسجلة، وإلا quantity
            max_delivered = (
                orig_item.delivered_quantity
                if (orig_item.delivered_quantity and orig_item.delivered_quantity > 0)
                else orig_item.quantity
            )
            prev_ret = already_returned_by_variant.get(orig_item.variant_id, 0)
            remaining_returnable = max(0, max_delivered - prev_ret)

            if r_inp.quantity > remaining_returnable:
                prod_name = orig_item.product.name if orig_item.product else f"#{orig_item.product_id}"
                raise HTTPException(
                    status_code=400,
                    detail=f"الكمية المطلوبة لإرجاع '{prod_name}' ({r_inp.quantity}) تتجاوز المتبقي القابل للإرجاع ({remaining_returnable})",
                )

            already_returned_by_variant[orig_item.variant_id] = prev_ret + r_inp.quantity
            unit_price = Decimal(str(orig_item.price_at_order or 0))
            inbound_sum += unit_price * r_inp.quantity

            new_order_items.append(
                OrderItem(
                    variant_id=orig_item.variant_id,
                    product_id=orig_item.product_id,
                    quantity=r_inp.quantity,
                    picked_quantity=r_inp.quantity,  # الراجع لا يحتاج تجهيزاً من المخزن
                    delivered_quantity=0,
                    returned_quantity=0,
                    item_direction="inbound_return",
                    price_at_order=unit_price,
                    allow_inspection=False,
                    allow_try_on=False,
                )
            )

        if not new_order_items:
            raise HTTPException(status_code=400, detail="يرجى تحديد كمية أكبر من صفر للإرجاع")

        # 2. حجز المخزون للقطع البديلة الجديدة (outbound)
        if mode in ("exchange", "mixed"):
            sorted_ex = sorted(payload.exchange_items, key=lambda x: x.variant_id)
            for ex_inp in sorted_ex:
                if ex_inp.quantity <= 0:
                    continue
                variant = (
                    db.query(ProductVariant)
                    .filter(ProductVariant.id == ex_inp.variant_id, ProductVariant.deleted_at.is_(None))
                    .with_for_update()
                    .first()
                )
                if not variant or not variant.color:
                    raise HTTPException(status_code=404, detail=f"المتغير #{ex_inp.variant_id} غير موجود")

                product = (
                    db.query(Product)
                    .filter(Product.id == variant.color.product_id, Product.deleted_at.is_(None))
                    .with_for_update()
                    .first()
                )
                if not product:
                    raise HTTPException(status_code=404, detail="المنتج البديل غير موجود")

                if (variant.quantity_available or 0) < ex_inp.quantity:
                    raise HTTPException(
                        status_code=400,
                        detail=f"المخزون غير كافٍ للبديل '{product.name}' (المتاح: {variant.quantity_available})",
                    )

                q_before = variant.quantity_available or 0
                variant.quantity_available = q_before - ex_inp.quantity
                variant.quantity_reserved = (variant.quantity_reserved or 0) + ex_inp.quantity
                q_after = variant.quantity_available
                db.add(variant)

                unit_price = Decimal(str(product.selling_price or 0))
                outbound_sum += unit_price * ex_inp.quantity
                affected_product_ids.add(product.id)

                new_order_items.append(
                    OrderItem(
                        variant_id=variant.id,
                        product_id=product.id,
                        quantity=ex_inp.quantity,
                        picked_quantity=0,
                        delivered_quantity=0,
                        returned_quantity=0,
                        item_direction="outbound",
                        price_at_order=unit_price,
                        allow_inspection=bool(ex_inp.allow_inspection),
                        allow_try_on=bool(ex_inp.allow_try_on),
                    )
                )

                movements_to_add.append(
                    InventoryMovement(
                        variant_id=variant.id,
                        product_id=product.id,
                        user_id=current_user.id,
                        quantity_change=-ex_inp.quantity,  # بالسالب مثل الطلب الجديد: يخصم من المتاح
                        quantity_before=q_before,
                        quantity_after=q_after,
                        movement_type="sale",
                        notes="حجز منتج إضافي" if ex_inp.is_addition else "حجز قطعة بديلة لطلب استبدال",
                    )
                )

        delivery_fee = Decimal(str(payload.delivery_fee or 0))
        net_total = outbound_sum - inbound_sum + delivery_fee

        # 3. إنشاء الطلب الفرعي
        initial_status = "prepared" if mode == "return" else "pending"
        assigned_driver = None
        delivery_status = None
        delivery_info = None
        picked_up_at = None

        if mode == "return" and payload.assign_driver_id:
            assigned_driver = (
                db.query(User)
                .filter(User.id == payload.assign_driver_id, User.deleted_at.is_(None))
                .first()
            )
            if not assigned_driver:
                raise HTTPException(status_code=404, detail="موظف التوصيل المختار غير موجود")
            initial_status = "shipped"
            delivery_status = "picked_up"
            delivery_info = f"{assigned_driver.name} - توصيل خاص"
            picked_up_at = datetime.now()

        mode_label = {"return": "استرجاع", "exchange": "استبدال", "mixed": "استبدال وراجع"}[mode]
        return_qty_total = sum(
            int(it.quantity or 0)
            for it in new_order_items
            if (it.item_direction or "outbound") == "inbound_return"
        )
        from app.services.order_service import build_return_exchange_summary_note
        summary_note = build_return_exchange_summary_note(
            order_kind=mode,
            outbound_sum=float(outbound_sum),
            inbound_sum=float(inbound_sum),
            return_qty=return_qty_total,
        )
        note_prefix = f"طلب {mode_label} مرتبط بالطلب #{parent_order.id} | {summary_note}"
        combined_notes = f"{note_prefix} — {payload.notes.strip()}" if (payload.notes and payload.notes.strip()) else note_prefix

        child_order = Order(
            customer_name=parent_order.customer_name,
            customer_phones=parent_order.customer_phones,
            address=parent_order.address,
            customer_city=getattr(parent_order, "customer_city", None),
            customer_area=getattr(parent_order, "customer_area", None),
            social_media_source=parent_order.social_media_source,
            notes=combined_notes,
            total_price=net_total,
            original_total_price=net_total,
            delivery_fee=delivery_fee,
            order_kind=mode,
            parent_order_id=parent_order.id,
            created_by=current_user.id,
            status=initial_status,
            shipping_provider="custom",
            delivery_employee_id=assigned_driver.id if assigned_driver else None,
            delivery_status=delivery_status,
            delivery_info=delivery_info,
            delivery_picked_up_at=picked_up_at,
            customer_latitude=parent_order.customer_latitude,
            delivery_gender=getattr(parent_order, "delivery_gender", None),
            customer_longitude=parent_order.customer_longitude,
        )
        db.add(child_order)
        db.flush()

        for item_obj in new_order_items:
            item_obj.order_id = child_order.id
            db.add(item_obj)

        for mov in movements_to_add:
            mov.related_order_id = child_order.id
            extra = " - منتج إضافي" if mov.notes == "حجز منتج إضافي" else ""
            mov.notes = f"Order #{child_order.id} - {mode_label}{extra} (Parent #{parent_order.id})"
            db.add(mov)

        action_details = {
            "mode": mode,
            "parent_order_id": parent_order.id,
            "child_order_id": child_order.id,
            "outbound_sum": float(outbound_sum),
            "inbound_sum": float(inbound_sum),
            "added_items": sum(1 for x in payload.exchange_items if x.is_addition and (x.quantity or 0) > 0),
            "delivery_fee": float(delivery_fee),
            "net_total": float(net_total),
            "assign_driver_id": assigned_driver.id if assigned_driver else None,
        }
        create_order_action_log(
            db=db,
            order_id=parent_order.id,
            user_id=current_user.id,
            action_type="return_exchange_created",
            details=action_details,
        )
        create_order_action_log(
            db=db,
            order_id=child_order.id,
            user_id=current_user.id,
            action_type="return_exchange_created",
            details=action_details,
        )

        db.flush()
        for p_id in affected_product_ids:
            sync_product_metrics(db, p_id)

        db.commit()
        db.refresh(child_order)

        return {
            "status": "success",
            "message": f"تم إنشاء طلب {mode_label} رقم #{child_order.id} بنجاح",
            "order_id": child_order.id,
            "parent_order_id": parent_order.id,
            "order_kind": mode,
            "total_price": float(net_total),
            "delivery_fee": float(delivery_fee),
            "order_status": child_order.status,
            "delivery_status": child_order.delivery_status,
        }

    except Exception as e:
        db.rollback()
        if isinstance(e, HTTPException):
            raise e
        raise HTTPException(status_code=500, detail=f"فشل إنشاء طلب الاستبدال/الاسترجاع: {str(e)}")


def get_cash_custody_summary_logic(
    db: Session,
    driver_id: Optional[int] = None,
    status_filter: str = "unsettled",
) -> dict:
    """
    ملخص عهدة النقد لكل موظف توصيل مع تفاصيل الحركات (بما فيها cash_refund السالبة).
    status_filter: 'unsettled' | 'settled' | 'all'
    """
    q = (
        db.query(OrderPayment)
        .options(
            joinedload(OrderPayment.collector),
            joinedload(OrderPayment.settler),
            joinedload(OrderPayment.order),
        )
        .filter(OrderPayment.deleted_at.is_(None))
    )

    if driver_id:
        q = q.filter(OrderPayment.collected_by == driver_id)
    if status_filter == "unsettled":
        q = q.filter(OrderPayment.settled_at.is_(None))
    elif status_filter == "settled":
        q = q.filter(OrderPayment.settled_at.isnot(None))

    payments = q.order_by(OrderPayment.collected_at.desc()).all()

    by_driver: Dict[int, dict] = {}
    total_unsettled = Decimal("0.00")
    total_settled = Decimal("0.00")

    for p in payments:
        d_id = p.collected_by
        if d_id not in by_driver:
            by_driver[d_id] = {
                "driver_id": d_id,
                "driver_name": p.collector.name if p.collector else f"سائق #{d_id}",
                "driver_phone": p.collector.phone if p.collector else "",
                "unsettled_total": Decimal("0.00"),
                "settled_total": Decimal("0.00"),
                "unsettled_count": 0,
                "settled_count": 0,
                "payments": [],
            }

        amt = Decimal(str(p.amount or 0))
        is_settled = p.settled_at is not None
        if is_settled:
            by_driver[d_id]["settled_total"] += amt
            by_driver[d_id]["settled_count"] += 1
            total_settled += amt
        else:
            by_driver[d_id]["unsettled_total"] += amt
            by_driver[d_id]["unsettled_count"] += 1
            total_unsettled += amt

        by_driver[d_id]["payments"].append(
            {
                "id": p.id,
                "order_id": p.order_id,
                "customer_name": p.order.customer_name if p.order else "",
                "order_kind": (p.order.order_kind or "normal") if p.order else "normal",
                "delivery_status": p.order.delivery_status if p.order else None,
                "amount": float(amt),
                "method": p.method,
                "collected_at": p.collected_at.isoformat() if p.collected_at else None,
                "settled_at": p.settled_at.isoformat() if p.settled_at else None,
                "settled_by_name": p.settler.name if p.settler else None,
                "note": p.note,
            }
        )

    drivers_list = []
    for d in by_driver.values():
        drivers_list.append(
            {
                **d,
                "unsettled_total": float(d["unsettled_total"]),
                "settled_total": float(d["settled_total"]),
            }
        )
    drivers_list.sort(key=lambda x: x["unsettled_total"], reverse=True)

    return {
        "summary": {
            "total_unsettled": float(total_unsettled),
            "total_settled": float(total_settled),
            "drivers_count": len(drivers_list),
        },
        "drivers": drivers_list,
    }


def settle_driver_cash_custody_logic(
    db: Session,
    driver_id: int,
    payment_ids: Optional[List[int]],
    note: Optional[str],
    current_user: User,
) -> dict:
    """تسوية عهدة النقد لموظف توصيل محدد (كل الحركات المعلقة أو حركات مختارة)."""
    q = db.query(OrderPayment).filter(
        OrderPayment.collected_by == driver_id,
        OrderPayment.settled_at.is_(None),
        OrderPayment.deleted_at.is_(None),
    )
    if payment_ids:
        q = q.filter(OrderPayment.id.in_(payment_ids))

    payments = q.with_for_update().all()
    if not payments:
        raise HTTPException(status_code=400, detail="لا توجد مبالغ غير مسوّاة لهذا السائق")

    now = datetime.now()
    total_settled = Decimal("0.00")
    for p in payments:
        p.settled_at = now
        p.settled_by = current_user.id
        if note and note.strip():
            p.note = f"{p.note} | {note.strip()}" if p.note else note.strip()
        total_settled += Decimal(str(p.amount or 0))

    db.commit()
    return {
        "status": "success",
        "message": f"تمت تسوية عهدة {len(payments)} طلبات بإجمالي {float(total_settled):.2f} د.ل بنجاح",
        "settled_count": len(payments),
        "settled_total": float(total_settled),
    }
