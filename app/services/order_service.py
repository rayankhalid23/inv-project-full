from decimal import Decimal
import re
import traceback
from typing import Optional, List, Dict, Tuple
from sqlalchemy import func, case, and_, or_, String, Integer, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, joinedload, selectinload
from fastapi.responses import StreamingResponse
import asyncio
from app.core.websocket_manager import manager, ConnectionManager
from app.services.audit_service import create_system_audit_log, create_inventory_log
from app.models.inventory import InventoryMovement, Product, ProductVariant, ProductColor, Size, Catalog
from app.models.order import Order, OrderItem, OrderAction
from app.models.user import User
import json
import logging
from datetime import datetime, timedelta
from typing import List, Optional , Dict , Tuple
from sqlalchemy.orm import Session, joinedload, selectinload
from fastapi import HTTPException, status
from app.models.inventory import  ProductColor, Product
import os
import io
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import portrait
from reportlab.lib import colors
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
import arabic_reshaper
from bidi.algorithm import get_display

# استيراد الخدمات المركزية التي أنشأناها
from .audit_service import log_order_qr_scan, create_order_action_log, log_order_initialization
from .inventory_movement_service import record_return_to_stock, record_damage_entry
from app.crud.inventory_sync import sync_product_metrics
from app.services.darb_assabil_service import darb_assabil_service, normalize_delivery_gender

# استيراد الموديلات والسكيمات
from app.models.order import Order, OrderItem, OrderAction
from app.models.inventory import Product, ProductVariant
from app.schemas.order_schema import OrderCreate, OrderUpdate, DeliveryAssignRequest, DarbShipmentCreateRequest
from app.services.customer_validation import customer_name_error, clean_customer_name
from app.services.order_search import build_order_search_filter

logger = logging.getLogger(__name__)

def create_new_order_logic(db: Session, order_data: OrderCreate, user_id: int):
    name_error = customer_name_error(order_data.customer_name)
    if name_error:
        raise HTTPException(status_code=422, detail=name_error)
    order_data.customer_name = clean_customer_name(order_data.customer_name)

    if not order_data.items:
        raise HTTPException(status_code=400, detail="قائمة الطلب فارغة")
    # كمية سالبة أو صفر كانت تزيد المخزون وتنتج طلباً بإجمالي سالب
    if any(int(it.quantity or 0) <= 0 for it in order_data.items):
        raise HTTPException(status_code=422, detail="كمية كل منتج يجب أن تكون 1 أو أكثر")

    try:
        total_order_price = Decimal('0.00')
        order_items_to_add = []
        movements_to_add = []
        unique_product_ids = set()

        # ترتيب العناصر لمنع التعارض (Deadlocks)
        sorted_items = sorted(order_data.items, key=lambda x: x.variant_id)

        for item in sorted_items:
            # 1. جلب وقفل المتغير
            variant = db.query(ProductVariant).filter(
                ProductVariant.id == item.variant_id,
                ProductVariant.deleted_at.is_(None)
            ).with_for_update().first()

            if not variant:
                raise HTTPException(status_code=404, detail=f"المتغير {item.variant_id} غير موجود")

            # التحقق من وجود اللون والمنتج يدوياً لضمان عدم حدوث NoneType Error
            if not variant.color:
                raise HTTPException(status_code=400, detail=f"خطأ في بيانات المتغير {item.variant_id}: اللون غير مرتبط")

            p_id = variant.color.product_id
            
            # 2. جلب وقفل المنتج الرئيسي
            product = db.query(Product).filter(
                Product.id == p_id,
                Product.deleted_at.is_(None)
            ).with_for_update().first()

            if not product:
                raise HTTPException(status_code=404, detail="المنتج الرئيسي غير موجود")

            # 3. تحديث المخزون
            if variant.quantity_available < item.quantity:
                raise HTTPException(status_code=400, detail=f"المخزون غير كافٍ لـ {product.name}")
            
            q_before = variant.quantity_available
            variant.quantity_available -= item.quantity
            variant.quantity_reserved += item.quantity
            q_after = variant.quantity_available
            
            # إبلاغ SQLAlchemy أن الكائن تغير (هام جداً)
            db.add(variant)

            current_price = Decimal(str(product.selling_price))
            total_order_price += (current_price * item.quantity)
            unique_product_ids.add(product.id)

            order_items_to_add.append(OrderItem(
                variant_id=variant.id,
                product_id=product.id,
                quantity=item.quantity,
                price_at_order=current_price,
                allow_inspection=getattr(item, 'allow_inspection', False),
                allow_try_on=getattr(item, 'allow_try_on', False),
            ))


            movements_to_add.append(InventoryMovement(
                variant_id=variant.id,
                product_id=product.id,        # موجود في جدولك
                user_id=user_id,
                quantity_change=item.quantity, # هذا هو الاسم الصحيح في جدولك
                quantity_before=q_before,     # ملء حقل القبل
                quantity_after=q_after,       # ملء حقل البعد
                movement_type='sale',          # الحقل في جدولك اسمه movement_type
                notes="سيتم التحديث برقم الطلب"
            ))

        # 4. معالجة الهواتف (تأكد أنها قائمة وليست نص)
        phones = order_data.customer_phones
        if isinstance(phones, str):
            try:
                phones = json.loads(phones)
            except:
                phones = [phones] # تحويلها لقائمة إذا كانت نصاً عادياً

        darb_warning = None
        shipping_prov = order_data.shipping_provider or "custom"
        tracking_no = None
        shipment_identifier = None
        delivery_info_text = None

        new_order = Order(
            customer_name=order_data.customer_name,
            customer_phones=phones,
            address=order_data.address,
            social_media_source=order_data.social_media_source,
            notes=order_data.notes,
            total_price=total_order_price,
            created_by=user_id,
            status='pending',
            shipping_provider=shipping_prov,
            tracking_number=tracking_no,
            shipment_id=shipment_identifier,
            delivery_info=delivery_info_text
        )

        db.add(new_order)
        db.flush() # دفع البيانات للـ DB للحصول على ID الطلب

        for o_item in order_items_to_add:
            o_item.order_id = new_order.id
            db.add(o_item)

        for movement in movements_to_add:
            movement.related_order_id = new_order.id
            movement.notes = f"Order #{new_order.id} - Sale"
            db.add(movement)   

        # 5. تجهيز معلومات التوصيل الأولية
        if shipping_prov == "darb_assabil":
            delivery_city = order_data.darb_city or ""
            delivery_area = order_data.darb_area or ""
            gender_txt = f"[{order_data.delivery_gender}] " if order_data.delivery_gender else ""
            new_order.delivery_info = f"درب السبيل {gender_txt}({delivery_city} - {delivery_area})".strip()
            new_order.shipping_provider = "darb_assabil"
        if order_data.delivery_gender:
            new_order.delivery_gender = normalize_delivery_gender(order_data.delivery_gender)

        log_order_initialization(
            db=db,
            user_id=user_id,
            order_id=new_order.id,
            customer_name=order_data.customer_name,
            source=order_data.social_media_source or "غير محدد"
        )    

        # 6. المزامنة (قبل الـ Commit)
        db.flush() # ضروري لكي ترى دالة المزامنة التغييرات التي حدثت أعلاه
        for prod_id in unique_product_ids:
            sync_product_metrics(db, prod_id)

        # 7. الحفظ النهائي
        db.commit()
        db.refresh(new_order)
        
        # إرفاق التنبيه الذكي بالاستجابة إذا حدث تعثر
        if darb_warning:
            setattr(new_order, "darb_shipment_warning", darb_warning)
            
        return new_order

        

    except Exception as e:
        db.rollback()
        print("!!! ERROR DETECTED !!!")
        traceback.print_exc() # هذا سيطبع لك في الـ Terminal السطر والخطأ بالضبط
        if isinstance(e, HTTPException):
            raise e
        raise HTTPException(status_code=500, detail=f"خطأ تقني: {str(e)}")


# =====================================================================
# دالة البيع السريع - تُنشئ طلبًا وتُحوّل المخزون فورًا لـ "مباع"
# =====================================================================
def quick_sale_logic(db: Session, customer_name: str, items: list, user_id: int,
                     customer_phone: str = None):
    """
    ينشئ طلبًا جديدًا بحالة 'prepared' مباشرةً مع تحويل الكميات فورًا:
      quantity_available → total_sold  (بدون مرحلة الحجز)
    items: قائمة من {"variant_id": int, "quantity": int}
    customer_phone: اختياري — يُحفظ ضمن هواتف الزبون ويظهر في الفاتورة
    """
    if not items:
        raise HTTPException(status_code=400, detail="قائمة المنتجات فارغة")

    try:
        total_order_price = Decimal('0.00')
        order_items_to_add = []
        movements_to_add = []
        unique_product_ids = set()

        sorted_items = sorted(items, key=lambda x: x["variant_id"])

        for item in sorted_items:
            quantity = int(item["quantity"])
            if quantity <= 0:
                continue

            variant = db.query(ProductVariant).filter(
                ProductVariant.id == int(item["variant_id"]),
                ProductVariant.deleted_at.is_(None)
            ).with_for_update().first()

            if not variant:
                raise HTTPException(status_code=404, detail=f"المتغير {item['variant_id']} غير موجود")

            if not variant.color:
                raise HTTPException(status_code=400, detail=f"بيانات المتغير {item['variant_id']} غير مكتملة")

            p_id = variant.color.product_id
            product = db.query(Product).filter(
                Product.id == p_id,
                Product.deleted_at.is_(None)
            ).with_for_update().first()

            if not product:
                raise HTTPException(status_code=404, detail="المنتج الرئيسي غير موجود")

            if variant.quantity_available < quantity:
                raise HTTPException(
                    status_code=400,
                    detail=f"المخزون غير كافٍ لـ '{product.name}' (متاح: {variant.quantity_available}, مطلوب: {quantity})"
                )

            q_before = variant.quantity_available
            # 🔥 تحويل مباشر: متاح → مباع (بدون مرحلة الحجز)
            variant.quantity_available -= quantity
            variant.total_sold = (variant.total_sold or 0) + quantity
            q_after = variant.quantity_available
            db.add(variant)

            current_price = Decimal(str(product.selling_price or 0))
            total_order_price += current_price * quantity
            unique_product_ids.add(product.id)

            order_items_to_add.append(OrderItem(
                variant_id=variant.id,
                product_id=product.id,
                quantity=quantity,
                picked_quantity=quantity,   # كل القطع "ممسوحة" فورًا
                price_at_order=current_price
            ))

            movements_to_add.append(InventoryMovement(
                variant_id=variant.id,
                product_id=product.id,
                user_id=user_id,
                # ✅ بالسالب: البيع يُنقص المخزون. كانت مسجّلة بالموجب هنا وحدها
                # بينما بقية مسارات البيع تسجّلها بالسالب، ما يكسر مطابقة الجرد
                # (check_stock_integrity) ويقلب إشارة تقارير الحركة.
                quantity_change=-quantity,
                quantity_before=q_before,
                quantity_after=q_after,
                movement_type='sale',
                notes="بيع سريع مباشر"
            ))

        phone_clean = (customer_phone or "").strip()
        new_order = Order(
            customer_name=customer_name,
            # نحفظ الرقم فعلياً بدل العلامة الثابتة "—" حتى يظهر في الفاتورة والبحث
            customer_phones=[phone_clean] if phone_clean else [],
            address="بيع مباشر",
            social_media_source="بيع سريع",
            notes="طلب بيع سريع مباشر",
            total_price=total_order_price,
            created_by=user_id,
            status='prepared'          # مُعدّ مباشرةً بدون مراحل
        )
        db.add(new_order)
        db.flush()

        for o_item in order_items_to_add:
            o_item.order_id = new_order.id
            db.add(o_item)

        for movement in movements_to_add:
            movement.related_order_id = new_order.id
            movement.notes = f"بيع سريع #Order{new_order.id}"
            db.add(movement)

        log_order_initialization(
            db=db,
            user_id=user_id,
            order_id=new_order.id,
            customer_name=customer_name,
            source="بيع سريع"
        )

        db.flush()
        for prod_id in unique_product_ids:
            sync_product_metrics(db, prod_id)

        db.commit()
        db.refresh(new_order)

        # بناء تفاصيل البنود للإرجاع الفوري
        items_detail = []
        for o_item in order_items_to_add:
            v = db.query(ProductVariant).filter(ProductVariant.id == o_item.variant_id).first()
            color_name = v.color.color_name if v and v.color else ""
            color_image = v.color.color_image if v and v.color else None
            size_name = v.size.name if v and v.size else "افتراضي"
            prod = db.query(Product).filter(Product.id == o_item.product_id).first()
            items_detail.append({
                "variant_id": o_item.variant_id,
                "product_name": prod.name if prod else "",
                "main_image": prod.main_image if prod else None,
                "color_image": color_image,
                "color_name": color_name,
                "size": size_name,
                "quantity": o_item.quantity,
                "price_at_order": float(o_item.price_at_order),
            })

        return {
            "order_id": new_order.id,
            "customer_name": new_order.customer_name,
            "total_price": float(new_order.total_price),
            "status": new_order.status,
            "items": items_detail,
        }

    except Exception as e:
        db.rollback()
        traceback.print_exc()
        if isinstance(e, HTTPException):
            raise e
        raise HTTPException(status_code=500, detail=f"خطأ تقني في البيع السريع: {str(e)}")


def process_qr_scan_logic(
    db: Session, 
    order_id: int, 
    user_id: int, 
    qr_code: Optional[str] = None, 
    variant_id: Optional[int] = None
):
    # نضع الدالة بالكامل داخل try لضمان التراجع عن أي تغيير في حال حدوث أي خطأ
    try:
        # 1. تحديد المتغير (البحث يدوي أو عبر QR أو الكود)
        variant = None
        
        if variant_id:
            variant = db.query(ProductVariant).filter(
                ProductVariant.id == variant_id,
                ProductVariant.deleted_at.is_(None)
            ).with_for_update().first()
        elif qr_code and isinstance(qr_code, str):
            clean_qr = qr_code.strip()
            # استخدام المحلل الموحد الموثوق والسريع
            from app.services.inventory_movement_service import resolve_variant_by_scan
            variant = resolve_variant_by_scan(db, clean_qr, lock=True)

            if not variant:
                # محاولة مطابقة إضافية لرموز الأصناف في هذا الطلب
                order_item_candidate = db.query(OrderItem).join(ProductVariant).join(Product).filter(
                    OrderItem.order_id == order_id,
                    OrderItem.deleted_at.is_(None),
                    ProductVariant.deleted_at.is_(None),
                    or_(
                        Product.code == clean_qr,
                        ProductVariant.qr_code == clean_qr,
                        ProductVariant.id == (int(clean_qr) if clean_qr.isdigit() else -1)
                    )
                ).first()
                if order_item_candidate:
                    variant = db.query(ProductVariant).filter(ProductVariant.id == order_item_candidate.variant_id).with_for_update().first()
        
        if not variant:
            error_msg = f"المنتج غير مسجل في النظام (ID: {variant_id})" if variant_id else f"الكود الممسوح ({qr_code}) غير مسجل في النظام"
            raise HTTPException(status_code=404, detail=error_msg)

        # 2. التحقق من انتماء المنتج للطلب (القطع الصادرة من المخزن فقط — لا يُمسح inbound_return هنا)
        order_item = db.query(OrderItem).filter(
            OrderItem.order_id == order_id, 
            OrderItem.variant_id == variant.id,
            OrderItem.deleted_at.is_(None),
            or_(OrderItem.item_direction.is_(None), OrderItem.item_direction != 'inbound_return'),
            OrderItem.picked_quantity < OrderItem.quantity
        ).with_for_update().first()
        
        if not order_item:
            # التحقق إن كان المنتج ينتمي للطلب ولكنه مكتمل التجهيز بالفعل
            already_picked_item = db.query(OrderItem).filter(
                OrderItem.order_id == order_id, 
                OrderItem.variant_id == variant.id,
                OrderItem.deleted_at.is_(None)
            ).first()
            if already_picked_item:
                raise HTTPException(status_code=400, detail="تم مسح وتجهيز كافة القطع المطلوبة لهذا المنتج في هذا الطلب مسبقاً")
            else:
                raise HTTPException(status_code=400, detail="هذا المنتج لا ينتمي لأصناف هذا الطلب")

        # 3. تحديث الكمية الممسوحة
        order_item.picked_quantity += 1

        # جلب الطلب لتحديث حالته
        order = db.query(Order).filter(Order.id == order_id).with_for_update().first()
        if not order:
            raise HTTPException(status_code=404, detail="الطلب غير موجود")

        if order.status == 'pending':
            order.status = 'in_preparation'
        # تسجيل موظف المخزن بمجرد مسح قطعة واحدة على الأقل
        order.inventory_employee_id = user_id

        # 4. التحقق من اكتمال كافة بنود الطلب الصادرة فقط (استبعاد inbound_return حتى لا تُحسب كمبيعات جديدة!)
        outbound_items = db.query(OrderItem).filter(
            OrderItem.order_id == order_id,
            OrderItem.deleted_at.is_(None),
            or_(OrderItem.item_direction.is_(None), OrderItem.item_direction != 'inbound_return'),
        ).all()
        is_order_complete = all(item.picked_quantity >= item.quantity for item in outbound_items)

        if is_order_complete:
            affected_product_ids = set()
            variant_ids = [item.variant_id for item in outbound_items]
            variants_map = {
                v.id: v for v in db.query(ProductVariant)
                .filter(ProductVariant.id.in_(variant_ids))
                .with_for_update()
                .all()
            }
            for item in outbound_items:
                v = variants_map.get(item.variant_id)
                if v:
                    v.quantity_reserved = max(0, (v.quantity_reserved or 0) - item.quantity)
                    v.total_sold = (v.total_sold or 0) + item.quantity
                    if v.color:
                        affected_product_ids.add(v.color.product_id)
            
            db.flush()
            for p_id in affected_product_ids:
                sync_product_metrics(db, p_id)
                
            order.status = 'prepared'

        # 5. استخراج اسم الصنف بأمان بدون أخطاء Attribute
        prod_name = "منتج"
        if order_item.product and getattr(order_item.product, "name", None):
            prod_name = order_item.product.name
        elif order_item.variant and order_item.variant.color and getattr(order_item.variant.color, "product", None):
            prod_name = order_item.variant.color.product.name

        color_text = order_item.variant.color.color_name if (order_item.variant and order_item.variant.color) else ""
        size_text = order_item.variant.size.name if (order_item.variant and order_item.variant.size) else ""
        variant_desc = f"{color_text} - {size_text}".strip(" -")
        full_item_name = f"{prod_name} ({variant_desc})" if variant_desc else prod_name

        # 6. توثيق عملية المسح
        create_order_action_log(
            db=db,
            order_id=order_id,
            user_id=user_id,
            action_type="manual_scan" if variant_id else "qr_scan_success",
            details={
                "variant_id": variant.id, 
                "product_name": full_item_name,
                "is_complete": is_order_complete,
                "picked_qty": order_item.picked_quantity,
                "total_qty": order_item.quantity
            }
        )
        
        db.commit()
        
        scan_label = "المسح اليدوي لـ" if variant_id else "مسح"
        if is_order_complete:
            resp_msg = f"تم {scan_label} قطعة من ({full_item_name}) واكتمل تجهيز الطلب بالكامل! 🚀 ({order_item.picked_quantity}/{order_item.quantity})"
        else:
            resp_msg = f"تم {scan_label} قطعة من ({full_item_name}) بنجاح ({order_item.picked_quantity}/{order_item.quantity})"

        return {
            "status": order.status, 
            "is_complete": is_order_complete,
            "message": resp_msg,
            "product_name": full_item_name,
            "picked_quantity": order_item.picked_quantity,
            "total_quantity": order_item.quantity,
            "variant_id": variant.id
        }

    except Exception as e:
        db.rollback()
        if isinstance(e, HTTPException):
            raise e
        raise HTTPException(status_code=500, detail=f"خطأ في معالجة المسح: {str(e)}")


def standalone_return_logic(db: Session, qr_code: str, user_id: int, note: str = "مرتجع"):
    """منطق المرتجعات المباشرة للمخزن عبر رمز QR"""
    from app.services.inventory_movement_service import resolve_variant_by_scan
    variant = resolve_variant_by_scan(db, qr_code, lock=True)
    if not variant:
        raise HTTPException(status_code=404, detail=f"لم يتم العثور على منتج برمز QR: {qr_code}")

    # المرتجع مسموح دائماً حتى لو لم يُسجَّل بيع سابق للصنف (زبون يرجّع بضاعة
    # أو تصحيح مخزون): record_return_to_stock يضبط total_sold بحدّ أدنى صفر،
    # فلا يصبح سالباً. يزيد المتاح ويزيد returned_quantity فقط.
    q_before = variant.quantity_available or 0

    record_return_to_stock(db, variant_id=variant.id, user_id=user_id, quantity=1, notes=note)
    q_after = variant.quantity_available
    prod_obj = db.query(Product).filter(Product.id == variant.product_id).first()
    prod_name = prod_obj.name if prod_obj else "المنتج"
    c_name = variant.color.color_name if (variant.color and hasattr(variant.color, 'color_name')) else ""
    s_name = variant.size.name if (variant.size and hasattr(variant.size, 'name')) else ""
    v_desc = f"{c_name} - {s_name}".strip(" -")
    v_label = f"{prod_name} ({v_desc})" if v_desc else prod_name

    create_system_audit_log(
        db=db,
        user_id=user_id,
        action_target="inventory_return",
        target_id=variant.id,
        action_type="return",
        details={"qr_code": qr_code, "note": note, "product_name": v_label, "new_qty": q_after}
    )

    db.commit()
    return {
        "status": "success",
        "message": f"تم إرجاع قطعة من ({v_label}) إلى المخزن بنجاح 🔄 (الكمية المتاحة الآن: {q_after})",
        "product_name": v_label,
        "previous_qty": q_before,
        "new_qty": q_after
    }


def process_damage_logic(db: Session, qr_code: str, user_id: int, note: str = "تالف"):
    """تسجيل إتلاف قطعة عبر رمز QR وخصمها من المخزون"""
    from app.services.inventory_movement_service import resolve_variant_by_scan
    variant = resolve_variant_by_scan(db, qr_code, lock=True)
    if not variant:
        raise HTTPException(status_code=404, detail=f"لم يتم العثور على منتج برمز QR: {qr_code}")

    if (variant.quantity_available or 0) <= 0:
        raise HTTPException(status_code=400, detail="الكمية المتاحة صفر — لا توجد قطع متاحة بالمخزن لإتلافها")

    q_before = variant.quantity_available or 0

    record_damage_entry(db, variant.id, user_id, 1, "QR Scan Damage", note)
    q_after = variant.quantity_available

    prod_obj = db.query(Product).filter(Product.id == variant.product_id).first()
    prod_name = prod_obj.name if prod_obj else "المنتج"
    c_name = variant.color.color_name if (variant.color and hasattr(variant.color, 'color_name')) else ""
    s_name = variant.size.name if (variant.size and hasattr(variant.size, 'name')) else ""
    v_desc = f"{c_name} - {s_name}".strip(" -")
    v_label = f"{prod_name} ({v_desc})" if v_desc else prod_name

    create_system_audit_log(
        db=db,
        user_id=user_id,
        action_target="inventory_damage",
        target_id=variant.id,
        action_type="damaged_qr",
        details={"qr_code": qr_code, "note": note, "product_name": v_label, "new_qty": q_after}
    )

    db.commit()

    return {
        "status": "success",
        "message": f"تم تسجيل إتلاف قطعة من ({v_label}) بنجاح ⚠️ (الكمية المتبقية: {q_after})",
        "product_name": v_label,
        "previous_qty": q_before,
        "new_qty": q_after
    }

def assign_delivery_logic(db: Session, order_id: int, delivery_data: DeliveryAssignRequest, user_id: int):
    """إسناد شركة شحن أو موظف توصيل داخلي وتحديث الحالة"""
    from app.services.delivery_service import assign_internal_delivery_logic
    return assign_internal_delivery_logic(db=db, order_id=order_id, delivery_data=delivery_data, user_id=user_id)


def _format_money_short(value: float) -> str:
    """تنسيق المبلغ بشكل مختصر بدون أصفار عشرية غير لازمة (مثلاً 25 أو 25.5)."""
    v = round(float(value or 0), 2)
    return str(int(v)) if v == int(v) else f"{v:.2f}".rstrip("0").rstrip(".")


def build_return_exchange_summary_note(
    order_kind: str,
    outbound_sum: float,
    inbound_sum: float,
    return_qty: int,
) -> str:
    """
    ملاحظة مختصرة موحدة لطلبات الراجع والاستبدال والاستبدال+راجع توضح:
    - عدد القطع التي يرجعها الزبون
    - فرق السعر الذي حسبه النظام
    """
    kind = (order_kind or "normal").strip()
    if kind not in ("return", "exchange", "mixed"):
        return ""

    qty = int(return_qty or 0)
    qty_label = f"راجع من الزبون: {qty} قطعة"
    if kind == "return":
        return f"راجع | {qty_label} | قيمة الراجع: {_format_money_short(inbound_sum)} د.ل"

    diff = round(float(outbound_sum or 0) - float(inbound_sum or 0), 2)
    kind_label = "استبدال" if kind == "exchange" else "استبدال وراجع"
    if diff > 0:
        diff_label = f"فرق السعر: +{_format_money_short(diff)} د.ل (يدفعه الزبون)"
    elif diff < 0:
        diff_label = f"فرق السعر: {_format_money_short(diff)} د.ل (يُرد للزبون)"
    else:
        diff_label = "فرق السعر: 0 د.ل"
    return f"{kind_label} | {qty_label} | {diff_label}"


def _format_darb_item_title(item: OrderItem) -> str:
    v = item.variant
    color_name = v.color.color_name if v and v.color else ""
    size_name = v.size.name if v and v.size else ""
    return f"{item.product.name} ({color_name} - {size_name})".strip() if item.product else "منتج"


def _build_darb_shipment_payload(order: Order, shipment_data: DarbShipmentCreateRequest) -> dict:
    """
    بناء بيانات شحنة درب السبيل من الطلب (مشتركة بين الإرسال المباشر والتحويل من توصيل خاص):
    - يرسل القطع الصادرة فقط (outbound) ويستبعد القطع الراجعة (inbound_return) حتى لا تُحجز أو تُسعَّر.
    - في الاستبدال / الاستبدال+راجع:
      * إذا كان فرق السعر <= 0: يرسل isReplacement=True وكل المنتجات بـ amount=0 و isChargeable=False.
      * إذا كان فرق السعر > 0: يرسل isReplacement=False (لأن درب السبيل ترفض المنتجات القابلة للتحصيل مع isReplacement=True)
        ويضبط القيمة المرسلة لتساوي صافي فرق السعر فقط بدل السعر الكامل للقطع.
    - يضيف ملاحظة مختصرة توضح عدد القطع الراجعة وفرق السعر الذي حسبه النظام.
    """
    phones = order.customer_phones
    if isinstance(phones, str):
        try:
            phones = json.loads(phones)
        except Exception:
            phones = [phones]
    phone_to_use = phones[0] if phones and len(phones) > 0 else ""

    order_kind = (order.order_kind or "normal").strip()
    active_items = [it for it in order.items if it.deleted_at is None]
    outbound_items = [it for it in active_items if (it.item_direction or "outbound") != "inbound_return"]
    inbound_items = [it for it in active_items if (it.item_direction or "outbound") == "inbound_return"]

    outbound_sum = sum(float(it.price_at_order or 0) * int(it.quantity or 0) for it in outbound_items)
    inbound_sum = sum(float(it.price_at_order or 0) * int(it.quantity or 0) for it in inbound_items)
    return_qty = sum(int(it.quantity or 0) for it in inbound_items)
    price_diff = round(outbound_sum - inbound_sum, 2)

    is_replacement = False
    darb_products = []

    if order_kind in ("exchange", "mixed"):
        if price_diff <= 0:
            is_replacement = True
            for item in outbound_items:
                darb_products.append({
                    "title": _format_darb_item_title(item),
                    "quantity": int(item.quantity or 1),
                    "amount": 0.0,
                    "currency": "lyd",
                    "isChargeable": False,
                })
        else:
            # فرق السعر موجب: نضع فرق السعر فقط على منتج صادر واحد والباقي 0 غير قابل للتحصيل
            # بحيث يساوي إجمالي فاتورة المنتجات في درب السبيل صافي الفرق بدقة
            single_qty_idx = next(
                (idx for idx, it in enumerate(outbound_items) if int(it.quantity or 1) == 1),
                0,
            )
            for idx, item in enumerate(outbound_items):
                qty = int(item.quantity or 1)
                if idx == single_qty_idx:
                    unit_amt = round(price_diff / qty, 2)
                    chargeable = unit_amt > 0
                else:
                    unit_amt = 0.0
                    chargeable = False
                darb_products.append({
                    "title": _format_darb_item_title(item),
                    "quantity": qty,
                    "amount": unit_amt,
                    "currency": "lyd",
                    "isChargeable": chargeable,
                })
    else:
        for item in outbound_items:
            amt = max(0.0, float(item.price_at_order or 0))
            darb_products.append({
                "title": _format_darb_item_title(item),
                "quantity": int(item.quantity or 1),
                "amount": amt,
                "currency": "lyd",
                "isChargeable": amt > 0,
            })

    summary_note = build_return_exchange_summary_note(order_kind, outbound_sum, inbound_sum, return_qty)
    gender_text = f"نوع التوصيل: {shipment_data.delivery_gender}" if shipment_data.delivery_gender else ""
    raw_notes = (shipment_data.notes or order.notes or "").strip()

    note_parts = []
    if gender_text:
        note_parts.append(gender_text)
    if summary_note and summary_note not in raw_notes:
        note_parts.append(summary_note)
    if raw_notes:
        note_parts.append(raw_notes)
    combined_notes = " | ".join(note_parts)

    return {
        "service": shipment_data.service,
        "customer_phone": phone_to_use,
        "customer_name": order.customer_name,
        "city": shipment_data.city,
        "area": shipment_data.area,
        "address": shipment_data.address or order.address,
        "paymentBy": shipment_data.paymentBy or "receiver",
        "delivery_gender": shipment_data.delivery_gender or "رجالي",
        "isReplacement": is_replacement,
        "products": darb_products,
        "notes": combined_notes,
        "order_id": order.id,
        "total_amount": 0.0 if is_replacement else max(0.0, price_diff if order_kind in ("exchange", "mixed") else float(order.total_price or 0)),
    }


def _match_return_products_to_darb(
    inbound_items: List[OrderItem],
    darb_products: List[dict],
) -> List[dict]:
    """مطابقة القطع الراجعة في نظامنا مع معرفات المنتجات (_id) داخل شحنة درب السبيل الأصلية."""
    if not inbound_items or not darb_products:
        return []

    matched = []
    used_ids = set()

    for item in inbound_items:
        desired_title = _format_darb_item_title(item).strip().lower()
        prod_name = (item.product.name or "").strip().lower() if item.product else ""
        chosen = None

        # 1. تطابق تام للعنوان
        for dp in darb_products:
            dp_id = str(dp.get("_id") or "")
            if not dp_id or dp_id in used_ids:
                continue
            dp_title = str(dp.get("title") or "").strip().lower()
            if dp_title == desired_title:
                chosen = dp
                break

        # 2. تطابق جزئي باسم المنتج
        if not chosen and prod_name:
            for dp in darb_products:
                dp_id = str(dp.get("_id") or "")
                if not dp_id or dp_id in used_ids:
                    continue
                dp_title = str(dp.get("title") or "").strip().lower()
                if prod_name in dp_title:
                    chosen = dp
                    break

        # 3. فول-باك إذا كانت الشحنة الأصلية تحتوي على منتج واحد وطلب الراجع منتج واحد
        if not chosen and len(darb_products) == 1 and len(inbound_items) == 1:
            dp_id = str(darb_products[0].get("_id") or "")
            if dp_id and dp_id not in used_ids:
                chosen = darb_products[0]

        if chosen:
            dp_id = str(chosen.get("_id"))
            used_ids.add(dp_id)
            max_qty = int(chosen.get("quantity") or 1)
            ret_qty = max(1, min(int(item.quantity or 1), max_qty))
            matched.append({"_id": dp_id, "quantity": ret_qty})

    return matched


def _dispatch_order_to_darb(db: Session, order: Order, shipment_data: DarbShipmentCreateRequest) -> dict:
    """
    نقطة الإرسال الموحدة لدرب السبيل حسب نوع الطلب (order_kind):
    - return: يستخدم المسار الرسمي POST /api/local/shipments/request/return/{parent_shipment_id}
      بعد التحقق من اكتمال الشحنة الأصلية في درب السبيل ومطابقة المنتجات.
    - normal / exchange / mixed: يتحقق من صحة المنطقة ويرسل عبر POST /api/local/shipments.
    """
    order_kind = (order.order_kind or "normal").strip()

    if order_kind == "return":
        if not order.parent_order_id:
            return {
                "success": False,
                "error": "لا يمكن إرسال طلب الراجع لدرب السبيل لأنه غير مرتبط بطلب أصلي.",
            }
        parent_order = db.get(Order, order.parent_order_id)
        if not parent_order or not parent_order.shipment_id:
            return {
                "success": False,
                "error": "لا يمكن إرسال طلب الراجع لدرب السبيل لأن الطلب الأصلي غير مرتبط بشحنة في درب السبيل.",
            }

        parent_shipment = darb_assabil_service.get_shipment_by_id(parent_order.shipment_id)
        if not parent_shipment:
            return {
                "success": False,
                "error": "تعذر جلب تفاصيل الشحنة الأصلية من درب السبيل للتحقق من إمكانية الراجع.",
            }

        parent_status = str(parent_shipment.get("status") or "").lower()
        if parent_status != "completed":
            return {
                "success": False,
                "error": f"درب السبيل لا يسمح بإنشاء طلب راجع إلا بعد اكتمال الشحنة الأصلية (الحالة الحالية: {parent_status or 'غير معروفة'}).",
            }
        if parent_shipment.get("isReturnCreated"):
            return {
                "success": False,
                "error": "تم إنشاء طلب راجع مسبقاً لهذه الشحنة في درب السبيل.",
            }

        inbound_items = [
            it for it in order.items
            if it.deleted_at is None and (it.item_direction or "outbound") == "inbound_return"
        ]
        darb_products = parent_shipment.get("products") or []
        matched = _match_return_products_to_darb(inbound_items, darb_products)
        if not matched:
            return {
                "success": False,
                "error": "تعذر مطابقة القطع الراجعة مع منتجات الشحنة الأصلية في درب السبيل.",
            }

        return darb_assabil_service.request_return_shipment(parent_order.shipment_id, matched)

    # التحقق من أن المنطقة المختارة صالحة وليست "وسط المدينة" غير المعتمدة لدى درب السبيل
    raw_city = (shipment_data.city or "").strip()
    raw_area = (shipment_data.area or "").strip()
    ship_city, ship_area = darb_assabil_service.resolve_shipping_destination(raw_city, raw_area)
    if not ship_area or ship_area == "وسط المدينة":
        known_city_areas = (darb_assabil_service.get_area_rates().get(ship_city) or {})
        if not ship_area or (known_city_areas and ship_area not in known_city_areas):
            return {
                "success": False,
                "error": f"يرجى اختيار منطقة صحيحة لمدينة '{ship_city}' من قائمة مناطق درب السبيل (المنطقة '{ship_area or 'فارغة'}' غير معتمدة).",
            }

    return darb_assabil_service.create_local_shipment(_build_darb_shipment_payload(order, shipment_data))


def switch_private_delivery_to_darb_logic(db: Session, order_id: int, shipment_data: DarbShipmentCreateRequest, user_id: int):
    """
    تحويل طلب مسند لسائق توصيل خاص إلى شركة درب السبيل، بشرط أن السائق لم يستلمه من المخزن.
    لا يتغير أي شيء في الطلب إلا إذا قبلت درب السبيل الشحنة.
    """
    from app.services.delivery_service import ensure_private_delivery_not_picked_up

    order = db.query(Order).filter(Order.id == order_id, Order.deleted_at.is_(None)).with_for_update().first()
    if not order:
        raise HTTPException(status_code=404, detail="الطلب غير موجود")
    ensure_private_delivery_not_picked_up(order)

    shipment_res = _dispatch_order_to_darb(db, order, shipment_data)
    if not shipment_res.get("success"):
        db.rollback()
        err = shipment_res.get("error") or "فشل في إرسال الشحنة لشركة درب السبيل"
        raise HTTPException(status_code=502, detail=f"لم يتم التحويل، الطلب ما زال مع السائق: {err}")

    old_driver_id = order.delivery_employee_id
    old_info = order.delivery_info

    order.delivery_employee_id = None
    order.delivery_status = None
    order.delivery_picked_up_at = None
    order.shipping_provider = "darb_assabil"
    order.tracking_number = shipment_res.get("tracking_number")
    order.shipment_id = shipment_res.get("shipment_id")
    if shipment_data.delivery_gender:
        order.delivery_gender = normalize_delivery_gender(shipment_data.delivery_gender)
    gender_desc = f" ({shipment_data.delivery_gender})" if shipment_data.delivery_gender else ""
    order.delivery_info = (
        f"درب السبيل{gender_desc} (تتبع: {order.tracking_number})" if order.tracking_number else f"شركة درب السبيل{gender_desc}"
    )
    order.status = "shipped"

    create_order_action_log(
        db=db,
        order_id=order.id,
        user_id=user_id,
        action_type="switched_to_darb",
        details={
            "old_driver_id": old_driver_id,
            "old_delivery_info": old_info,
            "tracking_number": order.tracking_number,
            "shipment_id": order.shipment_id,
            "city": shipment_data.city,
            "area": shipment_data.area,
        },
    )
    try:
        db.commit()
        db.refresh(order)
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"تم إنشاء الشحنة لكن فشل حفظ الطلب: {str(e)}")

    return {
        "status": "success",
        "message": f"تم تحويل الطلب لدرب السبيل برقم تتبع: {order.tracking_number}" if order.tracking_number else "تم تحويل الطلب لدرب السبيل",
        "tracking_number": order.tracking_number,
        "shipment_id": order.shipment_id,
        "order_id": order.id,
        "delivery_info": order.delivery_info,
    }


def create_darb_shipment_for_order_logic(db: Session, order_id: int, shipment_data: DarbShipmentCreateRequest, user_id: int):
    """
    إنشاء شحنة جديدة لطلب موجود وإرسالها لشركة درب السبيل وتحديث بوليصة الشحن
    """
    order = db.get(Order, order_id)
    if not order:
        raise HTTPException(status_code=404, detail="الطلب غير موجود")

    shipment_res = _dispatch_order_to_darb(db, order, shipment_data)
    if shipment_res.get("success"):
        order.shipping_provider = "darb_assabil"
        order.tracking_number = shipment_res.get("tracking_number")
        order.shipment_id = shipment_res.get("shipment_id")
        if shipment_data.delivery_gender:
            order.delivery_gender = normalize_delivery_gender(shipment_data.delivery_gender)
        gender_desc = f" ({shipment_data.delivery_gender})" if shipment_data.delivery_gender else ""
        order.delivery_info = f"درب السبيل{gender_desc} (تتبع: {order.tracking_number})" if order.tracking_number else f"شركة درب السبيل{gender_desc}"
        order.status = "shipped"
        create_order_action_log(
            db=db,
            order_id=order.id,
            user_id=user_id,
            action_type="darb_assabil_shipped",
            details={
                "tracking_number": order.tracking_number,
                "shipment_id": order.shipment_id,
                "city": shipment_data.city,
                "area": shipment_data.area
            }
        )
        db.commit()
        db.refresh(order)
        return {
            "status": "success",
            "message": f"تم إنشاء بوليصة الشحن بنجاح برقم تتبع: {order.tracking_number}",
            "tracking_number": order.tracking_number,
            "shipment_id": order.shipment_id,
            "order_id": order.id
        }
    else:
        err = shipment_res.get("error") or "فشل في إرسال الشحنة لشركة درب السبيل"
        create_order_action_log(
            db=db,
            order_id=order.id,
            user_id=user_id,
            action_type="darb_assabil_failed",
            details={
                "error": err,
                "city": shipment_data.city,
                "area": shipment_data.area,
                "order_kind": order.order_kind or "normal",
            }
        )
        db.commit()
        raise HTTPException(
            status_code=502,
            detail=f"لم يتم إرسال الشحنة لدرب السبيل (بقيت حالة الطلب كما هي): {err}",
        )


def delete_order_logic(db: Session, order_id: int, user_id: int):
    """
    إلغاء الطلب وإعادة المخزون بناءً على حالة الطلب الحالية.
    يسمح بحذف الطلبات بمختلف الحالات (بما فيها المشحونة والجاهزة) 
    ويقوم بإعادة ضبط الكميات في المستودع بدقة تلقائياً.
    """
    from datetime import datetime, timedelta
    from fastapi import HTTPException
    from app.models.inventory import ProductVariant
    from app.models.order import OrderAction
    from app.services.order_service import sync_product_metrics

    # 1. جلب الطلب مع قفل (Row-level Lock) لضمان عدم تعديله بالتزامن من مستخدم آخر
    db_order = db.query(Order).filter(
        Order.id == order_id, 
        Order.deleted_at.is_(None)
    ).with_for_update().first()

    if not db_order:
        raise HTTPException(status_code=404, detail="الطلب غير موجود أو تم حذفه مسبقاً")

    # منع إلغاء الطلب إذا كان في حالة تم الإسناد للتوصيل
    if db_order.status in ('shipped', 'تم اسناده للتوصيل', 'جاري الشحن', 'delivered', 'تم التوصيل'):
        raise HTTPException(
            status_code=400,
            detail="لا يمكن إلغاء الطلب لأنه في حالة 'تم الإسناد للتوصيل' بالفعل"
        )

    try:
        affected_product_ids = set()

        # طلبات الاستبدال القديمة من المتجر (قبل إصلاح الحجز) لم تُحجز قطعها البديلة؛
        # إلغاؤها لا يُرجع شيئاً للمخزون وإلا نتج مخزون وهمي. نعرفها بغياب حركة الحجز.
        unreserved_legacy_request = False
        if db_order.parent_order_id and (db_order.order_source or "") == "storefront":
            from app.models.inventory import InventoryMovement
            unreserved_legacy_request = (
                db.query(InventoryMovement.id)
                .filter(InventoryMovement.related_order_id == db_order.id, InventoryMovement.movement_type == "sale")
                .first()
                is None
            )

        cancel_before = {}
        # 2. معالجة عناصر الطلب وعكس الكميات في المستودع (للقطع الصادرة فقط — القطع الراجعة inbound_return لم تُخصم من المخزن أصلاً!)
        for item in db_order.items:
            if item.deleted_at is not None:
                continue
            if (item.item_direction or 'outbound') == 'inbound_return':
                continue
            if unreserved_legacy_request:
                continue
            variant = db.query(ProductVariant).filter(
                ProductVariant.id == item.variant_id
            ).with_for_update().first()

            if variant is not None and variant.id not in cancel_before:
                cancel_before[variant.id] = (variant, int(variant.quantity_available or 0))
            if variant:
                # الاحتفاظ بمعرف المنتج الأب لمزامنة المؤشرات الكلية لاحقاً
                if variant.color:
                    affected_product_ids.add(variant.color.product_id)

                # المنطق الرياضي المحدث:
                if db_order.status in ('prepared', 'shipped'):
                    variant.quantity_available += item.quantity
                    variant.total_sold = max(0, (variant.total_sold or 0) - item.quantity)
                else:
                    variant.quantity_available += item.quantity
                    variant.quantity_reserved = max(0, (variant.quantity_reserved or 0) - item.quantity)

                db.add(variant)

        _log_available_changes(db, cancel_before, user_id, order_id, "order_cancel",
                               f"إلغاء الطلب #{order_id} وإعادة الكمية للمخزن")

        # 3. تنفيذ الحذف الناعم (Soft Delete) للطلب وعناصره
        now = datetime.now()
        
        db_order.deleted_at = now
        db_order.status = 'cancelled'

        for item in db_order.items:
            item.deleted_at = now
        
        db.query(OrderAction).filter(OrderAction.order_id == order_id).update({"deleted_at": now})
        
        create_order_action_log(
            db=db,
            order_id=order_id,
            user_id=user_id,
            action_type="order_cancelled",
            notes="تم إلغاء الطلب وإعادة المنتجات للمخزون تلقائياً بناءً على حالته قبل الحذف"
        )
        
        db.flush()
        for p_id in affected_product_ids:
            sync_product_metrics(db, p_id)

        db.commit()
    
        return {
            "status": "success", 
            "message": f"تم إلغاء الطلب رقم {order_id} وإعادة الكميات للمخزن بنجاح"
        }

    except Exception as e:
        db.rollback()
        if isinstance(e, HTTPException):
            raise e
        raise HTTPException(status_code=500, detail=f"خطأ أثناء عملية الحذف: {str(e)}")


def _get_locked_order_and_variants(db: Session, order_id: int, new_item_ids: List[int]):
    db_order = db.query(Order).filter(Order.id == order_id).with_for_update().first()
    if not db_order:
        raise HTTPException(status_code=404, detail="الطلب غير موجود")

    current_variant_ids = [item.variant_id for item in db_order.items if item.deleted_at is None]
    all_target_ids = list(set(current_variant_ids + new_item_ids))
    
    locked_variants = db.query(ProductVariant).filter(
        ProductVariant.id.in_(all_target_ids)
    ).with_for_update().all()

    return db_order


def _update_basic_info(db_order: Order, update_data: Dict):
    fields = [
        "customer_name", "address", "social_media_source", "notes", 
        "delivery_info", "inventory_employee_id", "shipping_provider", 
        "tracking_number", "shipment_id"
    ]
    for field in fields:
        if field in update_data and update_data[field] is not None:
            setattr(db_order, field, update_data[field])
    
    d_name = update_data.get("delivery_name")
    d_type = update_data.get("delivery_type")

    if d_name and d_type:
        db_order.delivery_info = f"{d_name} - {d_type}"
    elif d_name:
        db_order.delivery_info = d_name

    # مزامنة وجهة درب السبيل (المدينة - المنطقة) مع delivery_info عند تعديل الطلب،
    # حتى تظهر نفس الوجهة المحفوظة عند إعادة فتح الطلب أو إرساله لدرب السبيل.
    darb_city = (update_data.get("darb_city") or "").strip()
    darb_area = (update_data.get("darb_area") or "").strip()
    provider = update_data.get("shipping_provider") or db_order.shipping_provider

    if darb_city and provider == "darb_assabil" and not db_order.tracking_number:
        # الحفاظ على وسم نوع التوصيل [رجالي]/[نسائي] إن كان مسجّلاً سابقاً
        gender_txt = ""
        if db_order.delivery_info:
            gender_match = re.search(r"\[([^\]]+)\]", db_order.delivery_info)
            if gender_match:
                gender_txt = f"[{gender_match.group(1)}] "
        db_order.delivery_info = f"درب السبيل {gender_txt}({darb_city} - {darb_area or 'وسط المدينة'})".strip()
        db_order.shipping_provider = "darb_assabil"

    if "customer_phones" in update_data and update_data["customer_phones"] is not None:
        phones_val = update_data["customer_phones"]
        if isinstance(phones_val, str):
            phones_val = [p.strip() for p in phones_val.split(",") if p.strip()]
        elif isinstance(phones_val, list):
            phones_val = [str(p).strip() for p in phones_val if str(p).strip()]
        db_order.customer_phones = phones_val    


def _log_available_changes(db: Session, variants_before: Dict, user_id: Optional[int], order_id: int,
                           movement_type: str, notes: str) -> None:
    """تسجيل أي تغيّر في المتاح كحركة مخزن، حتى يطابق سجل الحركات المخزون الفعلي."""
    if not user_id:
        return
    for variant, q_before in variants_before.values():
        q_after = int(variant.quantity_available or 0)
        if q_after == q_before:
            continue
        create_inventory_log(
            db=db,
            variant_id=variant.id,
            product_id=variant.color.product_id if variant.color else None,
            user_id=user_id,
            movement_type=movement_type,
            quantity_change=q_after - q_before,
            quantity_before=q_before,
            quantity_after=q_after,
            related_order_id=order_id,
            notes=notes,
        )


def _apply_inventory_delta(db: Session, db_order: Order, new_items: List[Dict], user_id: Optional[int] = None):
    variants_before = {}
    current_items = {item.variant_id: item for item in db_order.items if item.deleted_at is None}
    new_items_dict = {item['variant_id']: item for item in new_items if item['quantity'] > 0}
    to_be_removed_ids = [item['variant_id'] for item in new_items if item['quantity'] <= 0]
    
    total_price = Decimal('0.00')
    items_changed = False
    affected_product_ids = set()

    # 1. معالجة المحذوف والمعدل
    for v_id, db_item in current_items.items():
        variant = db.query(ProductVariant).filter(ProductVariant.id == v_id).with_for_update().first()
        if variant is not None and variant.id not in variants_before:
            variants_before[variant.id] = (variant, int(variant.quantity_available or 0))
        if not variant:
            continue
            
        p_id = variant.color.product_id if (variant.color and variant.color.product_id) else db_item.product_id
        if p_id:
            affected_product_ids.add(p_id)
        
        if v_id not in new_items_dict or v_id in to_be_removed_ids:
            _reverse_stock(db_order.status, variant, db_item.quantity)
            db_item.deleted_at = datetime.now()
            db_item.picked_quantity = 0 
            items_changed = True
        else:
            item_data = new_items_dict[v_id]
            new_qty = item_data['quantity']
            if db_item.quantity != new_qty:
                _adjust_stock(db_order.status, variant, db_item.quantity, new_qty)
                db_item.quantity = new_qty
                
                if new_qty < db_item.picked_quantity: 
                    removed_from_box = db_item.picked_quantity - new_qty
                    db_item.picked_quantity = new_qty
                    print(f"ALERT: Remove {removed_from_box} pieces of {variant.id} from box")
                items_changed = True
            
            if 'allow_inspection' in item_data:
                db_item.allow_inspection = bool(item_data['allow_inspection'])
            if 'allow_try_on' in item_data:
                db_item.allow_try_on = bool(item_data['allow_try_on'])
            
            total_price += (db_item.price_at_order * Decimal(str(db_item.quantity)))
            del new_items_dict[v_id]

    # 2. معالجة المضاف الجديد
    for v_id, item_data in new_items_dict.items():
        variant = db.query(ProductVariant).filter(ProductVariant.id == v_id).with_for_update().first()
        if variant is not None and variant.id not in variants_before:
            variants_before[variant.id] = (variant, int(variant.quantity_available or 0))
        if not variant or variant.quantity_available < item_data['quantity']:
            raise HTTPException(status_code=400, detail=f"المخزون غير كافٍ للمنتج {v_id}")
        
        p_id = variant.color.product_id if (variant.color and variant.color.product_id) else None
        if p_id:
            affected_product_ids.add(p_id)

        variant.quantity_available -= item_data['quantity']
        variant.quantity_reserved = (variant.quantity_reserved or 0) + item_data['quantity']
        
        product_price = Decimal(str(variant.color.product.selling_price if (variant.color and variant.color.product) else 0))
        new_item = OrderItem(
            order_id=db_order.id,
            variant_id=v_id,
            product_id=p_id or 0,
            quantity=item_data['quantity'],
            price_at_order=product_price,
            picked_quantity=0,
            allow_inspection=bool(item_data.get('allow_inspection', False)),
            allow_try_on=bool(item_data.get('allow_try_on', False))
        )
        db.add(new_item)
        total_price += (product_price * Decimal(str(item_data['quantity'])))
        items_changed = True

    _log_available_changes(db, variants_before, user_id, db_order.id, "order_edit",
                           f"تعديل منتجات الطلب #{db_order.id}")
    db.flush()

    for p_id in affected_product_ids:
        sync_product_metrics(db, p_id)

    return total_price, items_changed

def _reverse_stock(status, variant, qty):
    variant.quantity_available += qty
    if status in ('prepared', 'shipped'):
        variant.total_sold = max(0, (variant.total_sold or 0) - qty)
    else:
        variant.quantity_reserved = max(0, (variant.quantity_reserved or 0) - qty)

def _adjust_stock(status, variant, old_qty, new_qty):
    diff = new_qty - old_qty
    abs_diff = abs(diff)

    if status in ('prepared', 'shipped'):
        # --- القاعدة الذهبية للطلبات الجاهزة (التعامل مع المباع) ---
        if diff > 0: # زيادة في طلب مكتمل (نأخذ من المتاح ونضيف للمباع)
            if variant.quantity_available < diff:
                raise HTTPException(status_code=400, detail="المخزون لا يكفي للزيادة")
            variant.quantity_available -= diff
            variant.total_sold = (variant.total_sold or 0) + diff
        else: # تقليل في طلب مكتمل (نطرح من المباع ونعيد للمتاح)
            variant.quantity_available += abs_diff
            variant.total_sold = max(0, (variant.total_sold or 0) - abs_diff)
    else:
        # --- القاعدة الذهبية للطلبات المعلقة أو قيد التجهيز (التعامل مع المحجوز) ---
        if diff > 0: # زيادة (نأخذ من المتاح ونضيف للمحجوز)
            if variant.quantity_available < diff:
                raise HTTPException(status_code=400, detail="المخزون لا يكفي للزيادة")
            variant.quantity_available -= diff
            variant.quantity_reserved = (variant.quantity_reserved or 0) + diff
        else: # تقليل (نطرح من المحجوز ونعيد للمتاح)
            variant.quantity_available += abs_diff
            variant.quantity_reserved = max(0, (variant.quantity_reserved or 0) - abs_diff)

def transition_order_status(db: Session, db_order: Order, old_status: str, new_status: str):
    """منطق تحويل المخزون عند تغير حالة الطلب"""
    # الحالات التي يعتبر فيها المخزون محجوزاً
    reserved_statuses = ('pending', 'in_preparation')
    # الحالات التي يعتبر فيها المخزون مباعاً ومخصوماً نهائياً
    sold_statuses = ('prepared', 'shipped')

    if old_status in reserved_statuses and new_status in sold_statuses:
        # من محجوز إلى مباع
        affected_product_ids = set()
        active_items = [item for item in db_order.items if item.deleted_at is None]
        # ✅ إصلاح N+1: جلب كل variants دفعة واحدة
        variant_ids = [item.variant_id for item in active_items]
        variants_map = {
            v.id: v for v in db.query(ProductVariant)
            .filter(ProductVariant.id.in_(variant_ids))
            .with_for_update()
            .all()
        }
        for item in active_items:
            variant = variants_map.get(item.variant_id)
            if variant:
                variant.quantity_reserved = max(0, (variant.quantity_reserved or 0) - item.quantity)
                variant.total_sold = (variant.total_sold or 0) + item.quantity
                db.add(variant)
                if variant.color:
                    affected_product_ids.add(variant.color.product_id)
        db.flush()
        for p_id in affected_product_ids:
            sync_product_metrics(db, p_id)

    elif old_status in sold_statuses and new_status in reserved_statuses:
        # إرجاع من مباع إلى محجوز
        affected_product_ids = set()
        active_items = [item for item in db_order.items if item.deleted_at is None]
        # ✅ إصلاح N+1: جلب كل variants دفعة واحدة
        variant_ids = [item.variant_id for item in active_items]
        variants_map = {
            v.id: v for v in db.query(ProductVariant)
            .filter(ProductVariant.id.in_(variant_ids))
            .with_for_update()
            .all()
        }
        for item in active_items:
            variant = variants_map.get(item.variant_id)
            if variant:
                variant.total_sold = max(0, (variant.total_sold or 0) - item.quantity)
                variant.quantity_reserved = (variant.quantity_reserved or 0) + item.quantity
                db.add(variant)
                if variant.color:
                    affected_product_ids.add(variant.color.product_id)
        db.flush()
        for p_id in affected_product_ids:
            sync_product_metrics(db, p_id)

def update_order_master_logic(db: Session, order_id: int, update_data: Dict, user_id: int):
    new_item_ids = [it['variant_id'] for it in update_data.get('items', [])] if 'items' in update_data else []
    db_order = _get_locked_order_and_variants(db, order_id, new_item_ids)

    if db_order.status == 'shipped' and 'items' in update_data:
        raise HTTPException(status_code=400, detail="ممنوع تعديل منتجات طلب تم شحنه")

    # حفظ الحالة القديمة للتحقق من الانتقال
    old_status = db_order.status

    try:
        _update_basic_info(db_order, update_data)

        if 'status' in update_data:
            db_order.status = update_data['status']

        if 'items' in update_data:
            new_total, changed = _apply_inventory_delta(db, db_order, update_data['items'], user_id)
            db_order.total_price = new_total
            
            # إجبار تحديث كائنات OrderItem داخل db_order.items
            db.expire(db_order, ['items']) 
            
            if changed:
                # جلب العناصر النشطة بعد التعديل مباشرة من DB
                active_items = db.query(OrderItem).filter(
                    OrderItem.order_id == order_id, 
                    OrderItem.deleted_at.is_(None)
                ).all()
                
                if not active_items:
                    db_order.status = 'pending'
                else:
                    total_qty = sum(it.quantity for it in active_items)
                    total_picked = sum(it.picked_quantity for it in active_items)
                    
                    if total_picked == 0:
                        db_order.status = 'pending'
                    elif total_picked >= total_qty: # استخدام >= للأمان
                        db_order.status = 'prepared'
                    else:
                        db_order.status = 'in_preparation'

        db_order.updated_at = datetime.now()
        
        # تشغيل انتقال الحالة إذا تغيرت
        transition_order_status(db, db_order, old_status, db_order.status)

        create_order_action_log(
            db=db,
            order_id=order_id,
            user_id=user_id,
            action_type="order_edit_full",
            details={"updated_keys": list(update_data.keys())} # يسجل ما هي الحقول التي تم تعديلها
        )

        db.commit() # الحفظ النهائي
        db.refresh(db_order)
        return db_order

    except Exception as e:
        db.rollback()
        raise e
  #===================================================
  #                 دوال العرض للطلب     
  #===================================================

def get_time_ago_ar(dt: datetime) -> str:
    """تحويل التاريخ إلى صيغة مقروءة (منذ دقيقة، منذ ساعة...)"""
    if not dt:
        return ""
    
    diff = datetime.now() - dt
    seconds = diff.total_seconds()
    
    if seconds < 60:
        return "منذ لحظات"
    elif seconds < 3600:
        minutes = int(seconds / 60)
        return f"منذ {minutes} دقيقة"
    elif seconds < 86400:
        hours = int(seconds / 3600)
        return f"منذ {hours} ساعة"
    else:
        days = int(seconds / 86400)
        return f"منذ {days} يوم"   


def _apply_employee_and_date_filter(
    db: Session,
    query,
    employee_id: Optional[int] = None,
    date_filter: Optional[str] = None,
    order_source: Optional[str] = None,
):
    """تطبيق فلترة الموظف (مبيعات / مخزن / توصيل) والتاريخ (YYYY-MM-DD) ومصدر الطلب بشكل موحّد."""
    if order_source and order_source.strip():
        query = query.filter(Order.order_source == order_source.strip())

    target_date = None
    day_start = None
    day_end = None
    if date_filter and date_filter.strip():
        try:
            target_date = datetime.strptime(date_filter.strip(), "%Y-%m-%d").date()
            day_start = datetime.combine(target_date, datetime.min.time())
            day_end = day_start + timedelta(days=1)
        except ValueError:
            target_date = None

    def _on_day(col):
        return and_(col >= day_start, col < day_end)

    if employee_id:
        scan_subq = db.query(OrderAction.order_id).filter(
            OrderAction.user_id == employee_id,
            OrderAction.action_type.in_(('qr_scan_success', 'manual_scan')),
            OrderAction.deleted_at.is_(None),
        )
        if target_date:
            scan_subq = scan_subq.filter(_on_day(OrderAction.created_at))

        emp_conds = [
            and_(Order.created_by == employee_id, _on_day(Order.created_at)) if target_date else (Order.created_by == employee_id),
            Order.id.in_(scan_subq),
            and_(
                Order.delivery_employee_id == employee_id,
                or_(
                    _on_day(Order.delivery_picked_up_at),
                    _on_day(Order.delivery_completed_at),
                    _on_day(Order.created_at),
                ),
            ) if target_date else (Order.delivery_employee_id == employee_id),
        ]
        if not target_date:
            emp_conds.append(Order.inventory_employee_id == employee_id)
        query = query.filter(or_(*emp_conds))
    elif target_date:
        action_date_subq = db.query(OrderAction.order_id).filter(
            _on_day(OrderAction.created_at),
            OrderAction.deleted_at.is_(None),
        )
        query = query.filter(
            or_(
                _on_day(Order.created_at),
                _on_day(Order.delivery_picked_up_at),
                _on_day(Order.delivery_completed_at),
                Order.id.in_(action_date_subq),
            )
        )
    return query


def get_orders_summary_counts_logic(
    db: Session,
    employee_id: Optional[int] = None,
    date_filter: Optional[str] = None,
    order_source: Optional[str] = None,
) -> Dict[str, int]:
    """
    حساب عدادات حالات الطلبات والإحصائيات مباشرة من قاعدة البيانات في استعلام واحد.
    مقيدة بالموظف والتاريخ فقط (ولا تتأثر بفلتر الحالة أو البحث) حتى لا تتصفر
    الإحصائيات أو عدادات الفلاتر عند التنقل بين التبويبات.
    """
    pending_vals = ('pending', 'معلق')
    prep_vals = ('in_preparation', 'قيد التجهيز')
    ready_vals = ('prepared', 'تم التجهيز')
    shipped_vals = ('shipped', 'تم اسناده للتوصيل', 'جاري الشحن')
    delivered_vals = ('delivered', 'تم التوصيل')
    cancelled_vals = ('cancelled', 'ملغي')

    q = db.query(
        func.count(Order.id).label("total"),
        func.coalesce(func.sum(case((Order.status.in_(pending_vals), 1), else_=0)), 0).label("pending"),
        func.coalesce(func.sum(case((Order.status.in_(prep_vals), 1), else_=0)), 0).label("in_preparation"),
        func.coalesce(func.sum(case((Order.status.in_(ready_vals), 1), else_=0)), 0).label("prepared"),
        func.coalesce(func.sum(case((Order.status.in_(shipped_vals), 1), else_=0)), 0).label("shipped"),
        func.coalesce(func.sum(case((
            and_(
                Order.status.in_(shipped_vals),
                or_(Order.delivery_status.is_(None), ~Order.delivery_status.in_(('picked_up', 'on_hold'))),
            ), 1), else_=0)), 0).label("assigned"),
        func.coalesce(func.sum(case((
            and_(
                Order.delivery_status == 'picked_up',
                or_(Order.status.is_(None), ~Order.status.in_(delivered_vals + cancelled_vals)),
            ), 1), else_=0)), 0).label("on_way"),
        func.coalesce(func.sum(case((Order.delivery_status == 'on_hold', 1), else_=0)), 0).label("on_hold"),
        func.coalesce(func.sum(case((Order.status.in_(delivered_vals), 1), else_=0)), 0).label("delivered"),
        func.coalesce(func.sum(case((Order.status.in_(cancelled_vals), 1), else_=0)), 0).label("cancelled"),
        func.coalesce(func.sum(case((Order.order_kind == 'exchange', 1), else_=0)), 0).label("exchange"),
        func.coalesce(func.sum(case((Order.order_kind == 'return', 1), else_=0)), 0).label("return_count"),
        func.coalesce(func.sum(case((Order.order_kind == 'mixed', 1), else_=0)), 0).label("mixed"),
    ).filter(Order.deleted_at.is_(None))

    q = _apply_employee_and_date_filter(
        db, q, employee_id=employee_id, date_filter=date_filter, order_source=order_source,
    )
    row = q.one()

    return {
        "total": int(row.total or 0),
        "pending": int(row.pending or 0),
        "in_preparation": int(row.in_preparation or 0),
        "prepared": int(row.prepared or 0),
        "shipped": int(row.shipped or 0),
        "assigned": int(row.assigned or 0),
        "on_way": int(row.on_way or 0),
        "on_hold": int(row.on_hold or 0),
        "delivered": int(row.delivered or 0),
        "cancelled": int(row.cancelled or 0),
        "exchange": int(row.exchange or 0),
        "return": int(row.return_count or 0),
        "mixed": int(row.mixed or 0),
    }


def get_orders_comprehensive_logic(
    db: Session,
    skip: int = 0,
    limit: int = 100,
    status: Optional[str] = None,
    search: Optional[str] = None,
    employee_id: Optional[int] = None,
    date_filter: Optional[str] = None,
    order_source: Optional[str] = None,
):
    """جلب كافة الطلبات مع دعم فلترة متقدمة (الحالة، تحت الانتظار، الموظف، التاريخ، مصدر الطلب، البحث)"""
    
    # 1. بناء الاستعلام مع استبعاد المحذوفات وجلب كافة العلاقات اللازمة في ضربة واحدة لمنع مشكلة N+1
    query = db.query(Order).filter(Order.deleted_at.is_(None)).options(
        joinedload(Order.creator), # جلب بيانات الموظف (المستخدم الذي أنشأ الطلب)
        joinedload(Order.inventory_employee),
        joinedload(Order.delivery_employee), # موظف التوصيل الداخلي
        joinedload(Order.items).joinedload(OrderItem.variant).joinedload(ProductVariant.color), # لجلب صورة اللون
        joinedload(Order.items).joinedload(OrderItem.product) # لجلب صورة المنتج الأساسية
    )
    
    # 2. الفلترة حسب الحالة (دعم الحالات بالعربية والإنجليزية + حالة تحت الانتظار)
    if status and status != 'الكل':
        if status in ('on_hold', 'تحت الانتظار'):
            query = query.filter(Order.delivery_status == 'on_hold')
        else:
            status_map = {
                'pending': ['pending', 'معلق'],
                'in_preparation': ['in_preparation', 'قيد التجهيز'],
                'prepared': ['prepared', 'تم التجهيز'],
                'shipped': ['shipped', 'تم اسناده للتوصيل', 'جاري الشحن'],
                'delivered': ['delivered', 'تم التوصيل'],
                'cancelled': ['cancelled', 'ملغي'],
                'returned': ['returned', 'مرتجع بالكامل'],
            }
            equivalent = status_map.get(status)
            if not equivalent:
                for k, v in status_map.items():
                    if status in v:
                        equivalent = v
                        break
            if equivalent:
                query = query.filter(Order.status.in_(equivalent))
            else:
                query = query.filter(Order.status == status)

    # 2.5 فلترة دقيقة حسب الموظف (مبيعات / مخزن / توصيل) والتاريخ (YYYY-MM-DD)
    query = _apply_employee_and_date_filter(
        db, query, employee_id=employee_id, date_filter=date_filter, order_source=order_source,
    )

    # 3. نظام البحث المتقدم والشامل (يدعم +218/09، توحيد الحروف العربية، #رقم الطلب، ورقم التتبع)
    if search and search.strip():
        query = query.filter(build_order_search_filter(search, include_extended_fields=True))
    
    # 4. تنفيذ الاستعلام
    db_orders = query.order_by(Order.created_at.desc()).offset(skip).limit(limit).all()
    
    # 5. تشكيل المخرجات (Formatting Data)
    result = []

    for order in db_orders:
        total_qty = 0
        total_picked = 0
        product_images = []
        
        for item in order.items:
            if item.deleted_at is not None:
                continue
            total_qty += item.quantity
            total_picked += (item.picked_quantity or 0)
            
            image = None

            # 1. الأولوية لصورة اللون (Variant Color Image)
            if item.variant and item.variant.color and item.variant.color.color_image:
                image = item.variant.color.color_image

            # 2. إذا لم يجد صورة للون، يبحث عن صورة المنتج الأساسي (Fallback)
            if not image:
                product = getattr(item, 'product', None)
                if product and product.main_image:
                    image = product.main_image
            
            # 3. إضافة الصورة للقائمة النهائية "فقط إذا وجدت" ومع "منع التكرار"
            if image and image not in product_images:
                product_images.append(image)


        # تجهيز نص الحالة (مثال: "قيد التجهيز - تم سحب 2/4")
        status_with_progress = f"{order.status} ({total_picked}/{total_qty})" if total_qty > 0 else order.status

        # تجهيز اسم الموظف
        employee_name = (
            order.creator.name
            if order.creator
            else ("المتجر الإلكتروني" if getattr(order, "order_source", None) == "storefront" else "غير معروف")
        )

        # بناء القاموس النهائي لكل طلب
        result.append({
            "order_id": order.id,
            "customer_name": order.customer_name,
            "social_media_source": order.social_media_source,
            "order_source": getattr(order, "order_source", None) or "pos",
            "customer_city": getattr(order, "customer_city", None),
            "customer_area": getattr(order, "customer_area", None),
            "notes": order.notes,
            "customer_phones": order.customer_phones,
            "total_price": order.total_price,
            "status": order.status,
            "progress_status": status_with_progress, # مثال: 4/2
            "employee_name": employee_name,
            "time_ago": get_time_ago_ar(order.created_at),
            "product_images": product_images, # مصفوفة تحتوي على روابط/مسارات الصور
            "shipping_provider": order.shipping_provider or "custom",
            "tracking_number": order.tracking_number,
            "shipment_id": order.shipment_id,
            "delivery_info": order.delivery_info,
            "delivery_employee_id": order.delivery_employee_id,
            "delivery_employee_name": order.delivery_employee.name if order.delivery_employee else None,
            "delivery_status": order.delivery_status,
            "delivery_note": order.delivery_note,
            "order_kind": order.order_kind or "normal",
            "parent_order_id": order.parent_order_id,
            "delivery_fee": float(order.delivery_fee or 0),
            "original_total_price": float(order.original_total_price) if order.original_total_price is not None else float(order.total_price or 0),
        })

    return result

def get_item_image(item):
    """منطق الشلال: صورة اللون -> صورة المنتج الأساسية -> None"""
    # 1. محاولة جلب صورة اللون من الـ variant
    if item.variant and item.variant.color and item.variant.color.color_image:
        return item.variant.color.color_image
    
    # 2. التراجع لصورة المنتج الأساسية
    if item.product and item.product.main_image:
        return item.product.main_image
        
    return None




def get_order_full_details_logic(db: Session, order_id: int):
    # 1. جلب الطلب مع كل العلاقات في استعلام واحد (Performance optimization)
    order = db.query(Order).options(
        joinedload(Order.creator),
        joinedload(Order.inventory_employee),
        joinedload(Order.delivery_employee),
        joinedload(Order.items).joinedload(OrderItem.product),
        joinedload(Order.items).joinedload(OrderItem.variant).joinedload(ProductVariant.color),
        joinedload(Order.actions).joinedload(OrderAction.user)
    ).filter(Order.id == order_id).first()

    if not order:
        return None

    # 2. حساب إجمالي الكميات للمسح (القطع الصادرة فقط)
    outbound_items = [item for item in order.items if item.deleted_at is None and (item.item_direction or "outbound") != "inbound_return"]
    total_ordered = sum(item.quantity for item in outbound_items)
    total_picked = sum(item.picked_quantity or 0 for item in outbound_items)

    # 3. معالجة بيانات الموظفين: جمع أسماء كل موظفي المخزن الذين مسحوا قطعة واحدة على الأقل
    scanner_names = []
    for act in sorted(order.actions, key=lambda x: x.created_at or datetime.min):
        if act.action_type in ("qr_scan_success", "manual_scan") and act.user and act.user.name:
            if act.user.name not in scanner_names:
                scanner_names.append(act.user.name)
    if not scanner_names and order.inventory_employee and order.inventory_employee.name:
        scanner_names.append(order.inventory_employee.name)

    personnel = {
        "created_by": order.creator.name if order.creator else "النظام",
        "inventory_employee": "، ".join(scanner_names) if scanner_names else None,
    }
    
    # شرطك: لا يظهر رجل التوصيل إلا إذا كانت الحالة 'shipped'
    if order.status.lower() == "shipped":
        personnel["delivery_man"] = order.delivery_info or "جاري التعيين"
    else:
        personnel["delivery_man"] = None

    # 4. تجهيز قائمة المنتجات مع الصور والمسح الجزئي وحساب المتبقي القابل للإرجاع
    from app.services.delivery_service import get_already_returned_map
    already_returned_map = get_already_returned_map(db, order.id)

    items_list = []
    for item in order.items:
        if item.deleted_at is not None:
            continue
        color_name = item.variant.color.color_name if item.variant and item.variant.color else None
        size_name = item.variant.size.name if item.variant and item.variant.size else None
        max_deliv = item.delivered_quantity if (item.delivered_quantity and item.delivered_quantity > 0) else item.quantity
        prev_ret = already_returned_map.get(item.variant_id, 0)
        remaining_ret = max(0, max_deliv - prev_ret)

        items_list.append({
            "id": item.id,
            "product_id": item.product_id,
            "product_name": item.product.name,
            "variant_id": item.variant_id,
            "color_name": color_name,
            "size": size_name,
            "quantity": item.quantity,
            "picked_quantity": item.picked_quantity or 0,
            "delivered_quantity": item.delivered_quantity or 0,
            "returned_quantity": item.returned_quantity or 0,
            "remaining_returnable": remaining_ret,
            "item_direction": item.item_direction or "outbound",
            "allow_inspection": bool(item.allow_inspection),
            "allow_try_on": bool(item.allow_try_on),
            "price": item.price_at_order,
            "image": get_item_image(item), # استخدام الدالة المساعدة
            "is_fully_picked": (item.picked_quantity or 0) >= item.quantity
        })

    # 4.5. تجهيز قائمة الحركات (Actions)
    actions_list = []
    for action in sorted(order.actions, key=lambda x: x.created_at or datetime.min, reverse=True):
        actions_list.append({
            "action_type": action.action_type,
            "user_name": action.user.name if action.user else "النظام",
            "created_at": action.created_at.isoformat() if action.created_at else None,
            "details": action.details
        })

    # 4.6. جلب الطلبات الفرعية المرتبطة (استبدال / استرجاع / مختلط) لعرض ملخص دقيق في حالة تم التوصيل
    child_orders_db = (
        db.query(Order)
        .options(
            joinedload(Order.items).joinedload(OrderItem.product),
            joinedload(Order.items).joinedload(OrderItem.variant).joinedload(ProductVariant.color),
            joinedload(Order.items).joinedload(OrderItem.variant).joinedload(ProductVariant.size),
        )
        .filter(Order.parent_order_id == order.id, Order.deleted_at.is_(None))
        .order_by(Order.created_at.asc())
        .all()
    )
    child_orders_list = []
    for co in child_orders_db:
        co_items = []
        for ci in co.items:
            if ci.deleted_at is not None:
                continue
            co_items.append({
                "id": ci.id,
                "product_id": ci.product_id,
                "variant_id": ci.variant_id,
                "product_name": ci.product.name if ci.product else "منتج",
                "color_name": ci.variant.color.color_name if (ci.variant and ci.variant.color) else None,
                "size": ci.variant.size.name if (ci.variant and ci.variant.size) else None,
                "image": get_item_image(ci),
                "quantity": ci.quantity,
                "delivered_quantity": ci.delivered_quantity or 0,
                "returned_quantity": ci.returned_quantity or 0,
                "item_direction": ci.item_direction or "outbound",
                "price": float(ci.price_at_order or 0),
            })
        child_orders_list.append({
            "order_id": co.id,
            "order_kind": co.order_kind or "normal",
            "status": co.status,
            "delivery_status": co.delivery_status,
            "delivery_note": co.delivery_note,
            "total_price": float(co.total_price or 0),
            "created_at": co.created_at.isoformat() if co.created_at else None,
            "items": co_items,
        })

    # 5. تجميع الرد النهائي
    return {
        "order_id": order.id,
        "status": order.status,
        "order_source": getattr(order, "order_source", None) or "pos",
        "notes": order.notes,
        "time_ago": get_time_ago_ar(order.created_at),
        "customer": {
            "name": order.customer_name,
            "phones": order.customer_phones,
            "address": order.address,
            "city": getattr(order, "customer_city", None),
            "area": getattr(order, "customer_area", None),
            "latitude": float(order.customer_latitude) if order.customer_latitude is not None else None,
            "longitude": float(order.customer_longitude) if order.customer_longitude is not None else None,
            "delivery_gender": getattr(order, "delivery_gender", None),
            "source": order.social_media_source,
            "notes": order.notes
        },
        "personnel": personnel,
        "shipping": {
            "provider": order.shipping_provider or "custom",
            "tracking_number": order.tracking_number,
            "shipment_id": order.shipment_id,
            "delivery_info": order.delivery_info
        },
        "shipping_provider": order.shipping_provider or "custom",
        "tracking_number": order.tracking_number,
        "shipment_id": order.shipment_id,
        "delivery_employee_id": order.delivery_employee_id,
        "delivery_employee_name": order.delivery_employee.name if order.delivery_employee else None,
        "delivery_status": order.delivery_status,
        "delivery_note": order.delivery_note,
        "order_kind": order.order_kind or "normal",
        "parent_order_id": order.parent_order_id,
        "delivery_fee": float(order.delivery_fee or 0),
        "original_total_price": float(order.original_total_price) if order.original_total_price is not None else float(order.total_price or 0),
        "items": items_list,
        "actions": actions_list,
        "child_orders": child_orders_list,
        "summary": {
            "total_price": order.total_price,
            "total_items_count": len(order.items),
            "total_ordered_qty": total_ordered,
            "total_picked_qty": total_picked,
            "overall_progress_percentage": (total_picked / total_ordered * 100) if total_ordered > 0 else 0
        }
    }
from sqlalchemy.orm import Session
from sqlalchemy import func, case, and_, or_
import traceback
# الاستدعاءات صحيحة ومطابقة للمخطط بنسبة 100%
from app.models.inventory import Product, ProductVariant, ProductColor, Size
from app.models.order import Order
from app.models.user import User 

from sqlalchemy.orm import Session
from sqlalchemy import func, case, and_, or_
import traceback
from app.models.inventory import Product, ProductVariant, ProductColor, Size
from app.models.order import Order
from app.models.user import User
from fastapi import HTTPException
import traceback
import traceback
from datetime import datetime, timedelta, timedelta
from sqlalchemy import func, case, and_, or_
from sqlalchemy.orm import Session
from sqlalchemy import func, case, String
from fastapi import HTTPException
 
# ✅ كاش بسيط في الذاكرة لمنع تشغيل 4 استعلامات DB عند كل تحديث
# TTL = 30 ثانية — يُحافظ على دقة البيانات مع تقليل الضغط بشكل كبير
_stats_cache: dict = {}
_STATS_CACHE_TTL_SECONDS = 30

def _get_cached_stats(key: str):
    entry = _stats_cache.get(key)
    if entry and (datetime.now() - entry['ts']).total_seconds() < _STATS_CACHE_TTL_SECONDS:
        return entry['data']
    return None

def _set_cached_stats(key: str, data):
    _stats_cache[key] = {'data': data, 'ts': datetime.now()}

def get_dashboard_financials(db: Session):
    """
    الملخّص المالي للوحة التحكم — للمسؤول فقط.

    يُحسب على مستوى المتغيّر (variant) لا على أعمدة المنتج التجميعية، لأن
    الكميات الحقيقية تعيش في المتغيّرات والأعمدة التجميعية في جدول المنتجات
    مشتقّة منها وقد تتأخّر عن التحديث.

    ما يُرجعه:
      • stock_cost_value  : رأس المال المجمّد في المخزون الحالي (سعر التكلفة)
      • sold_revenue      : إجمالي ما بيع بسعر البيع
      • sold_cost         : تكلفة ما بيع (لازمة لاشتقاق الربح)
      • gross_profit      : الربح الإجمالي = البيع − تكلفة المباع
      • damaged_cost_loss : الخسارة من التوالف، بسعر التكلفة فقط كما هو مطلوب
                            محاسبياً (التالف لم يُبع، فلا ربح ضائع يُحتسب فيه)

    ملاحظة: التوالف والرواجع لا تُطرح من قيمة المخزون هنا لأن
    quantity_available يعكس الرصيد بعد خصمها أصلاً.
    """
    cached = _get_cached_stats('dashboard_financials')
    if cached:
        return cached

    # Numeric * Integer في MySQL يعيد Decimal — نحوّله لـ float عند البناء فقط
    # حتى لا نفقد الدقة أثناء الجمع.
    row = (
        db.query(
            func.coalesce(
                func.sum(Product.cost_price * ProductVariant.quantity_available), 0
            ).label("stock_cost_value"),
            func.coalesce(
                func.sum(Product.selling_price * ProductVariant.total_sold), 0
            ).label("sold_revenue"),
            func.coalesce(
                func.sum(Product.cost_price * ProductVariant.total_sold), 0
            ).label("sold_cost"),
            func.coalesce(
                func.sum(Product.cost_price * ProductVariant.damaged_quantity), 0
            ).label("damaged_cost_loss"),
            func.coalesce(func.sum(ProductVariant.quantity_available), 0).label("stock_units"),
            func.coalesce(func.sum(ProductVariant.total_sold), 0).label("sold_units"),
            func.coalesce(func.sum(ProductVariant.damaged_quantity), 0).label("damaged_units"),
        )
        .select_from(ProductVariant)
        .join(ProductColor, ProductVariant.product_color_id == ProductColor.id)
        .join(Product, ProductColor.product_id == Product.id)
        .filter(
            ProductVariant.deleted_at.is_(None),
            Product.deleted_at.is_(None),
        )
        .first()
    )

    def _f(value):
        return round(float(value or 0), 2)

    stock_cost_value = _f(row.stock_cost_value if row else 0)
    sold_revenue = _f(row.sold_revenue if row else 0)
    sold_cost = _f(row.sold_cost if row else 0)
    damaged_cost_loss = _f(row.damaged_cost_loss if row else 0)

    result = {
        "stock_cost_value": stock_cost_value,
        "sold_revenue": sold_revenue,
        "sold_cost": sold_cost,
        "gross_profit": round(sold_revenue - sold_cost, 2),
        "damaged_cost_loss": damaged_cost_loss,
        # صافي الربح بعد خصم خسارة التوالف — الرقم الذي يهم المسؤول فعلياً
        "net_profit_after_damage": round(sold_revenue - sold_cost - damaged_cost_loss, 2),
        "currency": "LYD",
        "units": {
            "in_stock": int((row.stock_units if row else 0) or 0),
            "sold": int((row.sold_units if row else 0) or 0),
            "damaged": int((row.damaged_units if row else 0) or 0),
        },
    }
    _set_cached_stats('dashboard_financials', result)
    return result


def get_inventory_dashboard_stats(db: Session, period: str = '7d'):
    try:
        # ✅ تحقق من الكاش أولاً قبل تشغيل أي استعلام
        cached = _get_cached_stats(f'dashboard_{period}')
        if cached:
            return cached

        # حساب تاريخ بداية الفترة
        now = datetime.now()
        start_date = None
        if period and period != "all":
            if period == "today":
                start_date = now.replace(hour=0, minute=0, second=0, microsecond=0)
            elif period in ["7d", "week"]:
                start_date = now - timedelta(days=7)
            elif period in ["1m", "month", "30d"]:
                start_date = now - timedelta(days=30)
            elif period == "3m":
                start_date = now - timedelta(days=90)
            elif period == "6m":
                start_date = now - timedelta(days=180)
            elif period in ["1y", "year"]:
                start_date = now - timedelta(days=365)
            else:
                from app.services.time_helper import get_report_time_range
                start_date, _ = get_report_time_range(period)

        # =========================================================================
        # 1. إحصائيات المخزون العامة
        # =========================================================================
        inventory_stats = db.query(
            func.count(Product.id).label("total_products_count"),
            func.coalesce(func.sum(Product.total_available), 0).label("total_inventory"),
            func.coalesce(func.sum(Product.total_reserved), 0).label("total_reserved"),
            func.coalesce(func.sum(Product.total_sold), 0).label("total_sold"),
            func.coalesce(func.sum(Product.total_damaged), 0).label("total_damaged"),
            func.coalesce(func.sum(Product.total_returns), 0).label("total_returns")
        ).filter(Product.deleted_at.is_(None)).first()

        # 2. إحصائيات الطلبات (مطابقة تماماً لحالات الـ Enum في الصورة المرفقة)
        # =========================================================================
        order_query = db.query(
            # حساب العدد الإجمالي للطلبات وضمان عدم رجوعه كـ None
            func.coalesce(func.count(Order.id), 0).label("total_orders"),
    
            # حالة: معلق (pending)
            func.coalesce(
                func.sum(
                    case(
                        ((func.cast(Order.status, String) == 'pending', 1)),
                        else_=0
                    )
                ), 0
            ).label("pending_orders"),
    
            # حالة: قيد التجهيز (in_preparation) - مربوط بـ processing في الواجهات القديمة
            func.coalesce(
                func.sum(
                    case(
                        ((func.cast(Order.status, String) == 'in_preparation', 1)),
                        else_=0
                    )
                ), 0
            ).label("processing_orders"),

            # حالة: تم التجهيز (prepared) - مطابقة للصورة والفرونت إند المحدث
            func.coalesce(
                func.sum(
                    case(
                        ((func.cast(Order.status, String) == 'prepared', 1)),
                        else_=0
                    )
                ), 0
            ).label("ready_orders"),

            # حالة: تم الشحن/التوصيل (shipped) - مطابقة للصورة والفرونت إند المحدث
            func.coalesce(
                func.sum(
                    case(
                        ((func.cast(Order.status, String) == 'shipped', 1)),
                        else_=0
                    )
                ), 0
            ).label("shipping_orders"),

            # حالة: ملغي (cancelled) - تمت إضافتها احتياطاً لربطها بأي كروت مستقبلية
            func.coalesce(
                func.sum(
                    case(
                        ((func.cast(Order.status, String) == 'cancelled', 1)),
                        else_=0
                    )
                ), 0
            ).label("cancelled_orders")
        ).filter(Order.deleted_at.is_(None))

        # تطبيق شرط التاريخ إذا كانت الفترة الزمنية محددة
        if start_date:
            order_query = order_query.filter(Order.created_at >= start_date)

        order_stats = order_query.first()

        # =========================================================================
        # 3. إحصائيات المستخدمين
        # =========================================================================
        user_stats = db.query(
            func.count(User.id).label("total_users"),
            func.sum(case(((User.is_active == True) & (User.deleted_at.is_(None)), 1), else_=0)).label("active_users"),
            func.sum(case((User.deleted_at.is_not(None), 1), else_=0)).label("deleted_users"),
            func.sum(case((User.role_id == 2, 1), else_=0)).label("managers_count"),
            func.sum(case((User.role_id == 3, 1), else_=0)).label("staff_count")
        ).first()

        # =========================================================================
        # 4. استعلام تنبيهات المتغيرات (Variants Alerts)
        # =========================================================================
        variants_alerts_query = db.query(
            ProductVariant,
            Product.name.label("product_name"),
            Product.code.label("product_code"),
            ProductColor.color_name.label("color_name"),
            ProductColor.color_image.label("color_image"),
            Size.name.label("size_name")
        ).select_from(ProductVariant)\
         .join(ProductColor, ProductVariant.product_color_id == ProductColor.id, isouter=True)\
         .join(Product, ProductColor.product_id == Product.id, isouter=True)\
         .join(Size, ProductVariant.size_id == Size.id, isouter=True)\
         .filter(
             and_(
                 ProductVariant.deleted_at.is_(None),
                 Product.deleted_at.is_(None),
                 or_(
                     # الشرط الأول: نفاد تام (الكمية صفر) + مبيعات المتغير أكبر من صفر
                     and_(ProductVariant.quantity_available == 0, ProductVariant.total_sold > 0),
                     # الشرط الثاني: قارب على النفاد (الكمية أكبر من صفر وأقل من أو تساوي الحد الأدنى)
                     and_(ProductVariant.quantity_available > 0, ProductVariant.quantity_available <= ProductVariant.min_stock_threshold)
                 )
             )
         ).all()

        out_of_stock_variants_list = []
        low_stock_variants_list = []

        for row in variants_alerts_query:
            v = row.ProductVariant
            variant_data = {
                "variant_id": v.id,
                "product_name": row.product_name or "بدون اسم",
                "product_code": row.product_code or "N/A",
                "color": row.color_name or "افتراضي",
                "size": row.size_name or "افتراضي",
                "image": row.color_image,
                "available_quantity": int(v.quantity_available or 0),
                "total_sold": int(v.total_sold or 0),
                "min_threshold": v.min_stock_threshold
            }
            if v.quantity_available == 0:
                out_of_stock_variants_list.append(variant_data)
            else:
                low_stock_variants_list.append(variant_data)

        # =========================================================================
        # 5. استعلام تنبيهات المنتجات الأساسية (Products Alerts)
        # =========================================================================
        products_alerts_query = db.query(Product).filter(
            and_(
                Product.deleted_at.is_(None),
                or_(
                    # الشرط الأول: نفاد تام (الكمية صفر) + مبيعات المنتج أكبر من صفر
                    and_(Product.total_available == 0, Product.total_sold > 0),
                    # الشرط الثاني: قارب على النفاد (الكمية أكبر من صفر وأقل من أو تساوي الحد الأدنى)
                    and_(Product.total_available > 0, Product.total_available <= Product.min_stock_threshold)
                )
            )
        ).all()

        out_of_stock_products_list = []
        low_stock_products_list = []

        for p in products_alerts_query:
            product_data = {
                "product_id": p.id,
                "name": p.name,
                "code": p.code,
                "image": p.main_image,
                "available_quantity": int(p.total_available or 0),
                "total_sold": int(p.total_sold or 0),
                "min_threshold": p.min_stock_threshold
            }
            if p.total_available == 0:
                out_of_stock_products_list.append(product_data)
            else:
                low_stock_products_list.append(product_data)

        # =========================================================================
        # 6. إرجاع القاموس المنظم الموحد للفرونت إند
        # =========================================================================
        # ✅ حفظ النتيجة في الكاش قبل الإرجاع
        result = {
            "inventory": {
                "total_products": int((inventory_stats.total_products_count if inventory_stats else 0) or 0),
                "total_inventory": int((inventory_stats.total_inventory if inventory_stats else 0) or 0),
                "total_reserved": int((inventory_stats.total_reserved if inventory_stats else 0) or 0),
                "total_sold": int((inventory_stats.total_sold if inventory_stats else 0) or 0),
                "damaged": int((inventory_stats.total_damaged if inventory_stats else 0) or 0),
                "returns": int((inventory_stats.total_returns if inventory_stats else 0) or 0),
                "waste_rate": round(((inventory_stats.total_damaged if inventory_stats else 0) or 0) / ((inventory_stats.total_inventory if inventory_stats else 1) or 1) * 100, 2)
            },
            "orders": {
                "total": int((order_stats.total_orders if order_stats else 0) or 0),
                "pending": int((order_stats.pending_orders if order_stats else 0) or 0),
                "processing": int((order_stats.processing_orders if order_stats else 0) or 0),
                "ready": int((order_stats.ready_orders if order_stats else 0) or 0),
                "shipping": int((order_stats.shipping_orders if order_stats else 0) or 0),
                "cancelled": int((order_stats.cancelled_orders if order_stats else 0) or 0)
            },
            "users": {
                "total_system_users": int((user_stats.total_users if user_stats else 0) or 0),
                "active_now": int((user_stats.active_users if user_stats else 0) or 0),
                "deleted_history": int((user_stats.deleted_users if user_stats else 0) or 0),
                "managers_level": int((user_stats.managers_count if user_stats else 0) or 0),
                "staff_level": int((user_stats.staff_count if user_stats else 0) or 0)
            },
            "alerts": {
                "counters": {
                    "out_of_stock_products_count": len(out_of_stock_products_list or []),
                    "low_stock_products_count": len(low_stock_products_list or []),
                    "out_of_stock_variants_count": len(out_of_stock_variants_list or []),
                    "low_stock_variants_count": len(low_stock_variants_list or [])
                },
                "products": {
                    "out_of_stock": out_of_stock_products_list or [],
                    "low_stock": low_stock_products_list or []
                },
                "variants": {
                    "out_of_stock": out_of_stock_variants_list or [],
                    "low_stock": low_stock_variants_list or []
                }
            }
        }
        _set_cached_stats(f'dashboard_{period}', result)
        return result

    except Exception as e:
        print("!!! DASHBOARD LOGIC ERROR !!!")
        print(traceback.format_exc())
        raise HTTPException(
            status_code=500, 
            detail=f"Error in stats: {str(e)}" 
        )
# --- الإعدادات العامة (نفس التي استعملناها سابقاً) ---
BASE_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FONT_PATH = os.path.join(BASE_DIR, "static", "fonts", "Amiri-Regular.ttf")
MAROON_COLOR = colors.HexColor("#800000")

try:
    pdfmetrics.registerFont(TTFont('ArabicFont', FONT_PATH))
    ARABIC_FONT = "ArabicFont"
except:
    ARABIC_FONT = "Helvetica"

def format_ar(text):
    if not text: return ""
    reshaped_text = arabic_reshaper.reshape(str(text))
    return get_display(reshaped_text)

def get_abs_img_path(relative_path):
    if not relative_path: return None
    clean_path = relative_path.lstrip('/')
    abs_path = os.path.join(BASE_DIR, clean_path)
    return abs_path if os.path.exists(abs_path) else None

class OrderInvoiceService:
    # حجم الورق الحراري القياسي (80mm عرض، والارتفاع يتمدد حسب الطلب)
    # سنفترض ارتفاع 200mm كبداية ونعدله برمجياً
    PAGE_WIDTH = 80 * mm
    
    @classmethod
    def generate_order_pdf(cls, order_data):
        """
        order_data: القاموس الذي يخرج من دالة get_order_full_details_logic
        يدعم بدقة الطلبات العادية وطلبات الاستبدال والاسترجاع والاستبدال+الاسترجاع.
        """
        buffer = io.BytesIO()
        order_kind = order_data.get("order_kind") or "normal"
        parent_id = order_data.get("parent_order_id")
        all_items = order_data.get("items") or []
        outbound_items = [it for it in all_items if (it.get("item_direction") or "outbound") != "inbound_return"]
        inbound_items = [it for it in all_items if (it.get("item_direction") or "outbound") == "inbound_return"]

        extra_section_mm = 15 if (outbound_items and inbound_items) else 0
        estimated_height = (115 + extra_section_mm) * mm + (len(all_items) * 24 * mm)
        custom_size = (cls.PAGE_WIDTH, estimated_height)

        c = canvas.Canvas(buffer, pagesize=custom_size)
        width, height = custom_size

        # --- 1. الهيدر ---
        c.setFillColor(MAROON_COLOR)
        c.rect(0, height - 25*mm, width, 25*mm, fill=1, stroke=0)

        c.setFillColor(colors.white)
        c.setFont("Helvetica-Bold", 18)
        c.drawCentredString(width/2, height - 12*mm, "BELLAGIO")
        subtitle_map = {
            "return": "RETURN RECEIPT",
            "exchange": "EXCHANGE SLIP",
            "mixed": "EXCHANGE & RETURN SLIP",
        }
        c.setFont("Helvetica", 8)
        c.drawCentredString(width/2, height - 18*mm, subtitle_map.get(order_kind, "PREMIUM DELIVERY SLIP"))

        # --- 2. بيانات العميل ---
        y = height - 32*mm
        c.setFillColor(colors.black)

        kind_ar = {
            "return": "فاتورة استرجاع",
            "exchange": "فاتورة استبدال",
            "mixed": "استبدال واسترجاع",
        }.get(order_kind, "رقم الطلب")
        title_line = f"{kind_ar}: #{order_data['order_id']}"
        if parent_id:
            title_line += f" (الأصل #{parent_id})"

        c.setFont(ARABIC_FONT, 11)
        c.drawRightString(width - 5*mm, y, format_ar(title_line))

        y -= 7*mm
        c.setFont(ARABIC_FONT, 10)
        c.drawRightString(width - 5*mm, y, format_ar(f"العميل: {order_data['customer']['name']}"))

        phones_raw = order_data['customer'].get('phones')
        phones_str = " / ".join(phones_raw) if isinstance(phones_raw, list) else str(phones_raw or "")
        y -= 6*mm
        c.drawRightString(width - 5*mm, y, format_ar(f"الهاتف: {phones_str}"))

        y -= 6*mm
        c.setFont(ARABIC_FONT, 9)
        c.drawRightString(width - 5*mm, y, format_ar(f"العنوان: {order_data['customer']['address']}"))

        y -= 8*mm
        c.setLineWidth(0.1)
        c.line(5*mm, y, width - 5*mm, y)

        def draw_items_section(section_title, items_list, sign_prefix="", is_inbound=False):
            nonlocal y
            y -= 7*mm
            c.setFillColor(colors.black)
            c.setFont(ARABIC_FONT, 9)
            c.drawRightString(width - 5*mm, y, format_ar(section_title))
            y -= 5*mm

            is_partial = order_data.get("delivery_status") == "partial_delivery"

            for item in items_list:
                c.setStrokeColor(colors.lightgrey)
                c.roundRect(4*mm, y - 20*mm, width - 8*mm, 18*mm, 2, stroke=1, fill=0)

                img_path = get_abs_img_path(item.get('image'))
                if img_path:
                    try:
                        c.drawImage(img_path, 5*mm, y - 18*mm, width=15*mm, height=15*mm, preserveAspectRatio=True)
                    except Exception:
                        pass

                c.setFillColor(colors.black)
                c.setFont(ARABIC_FONT, 8)
                p_name = item['product_name'][:28] + ".." if len(item['product_name']) > 28 else item['product_name']
                c.drawRightString(width - 7*mm, y - 5*mm, format_ar(p_name))

                # حساب الكمية الفعلية في الفاتورة (يراعي التوصيل الجزئي بدقة)
                if is_partial:
                    effective_qty = int(item.get('returned_quantity') or 0) if is_inbound else int(item.get('delivered_quantity') or 0)
                else:
                    effective_qty = int(item.get('quantity') or 0)

                variant_parts = [p for p in [item.get('size'), item.get('color_name')] if p]
                variant_lbl = " . ".join(variant_parts)
                qty_lbl = f"المستلم: {effective_qty}/{item['quantity']}" if (is_partial and not is_inbound) else f"الكمية: {effective_qty}"
                detail_str = f"{variant_lbl} | {qty_lbl} | {item['price']} LYD" if variant_lbl else f"{qty_lbl} | السعر: {item['price']} LYD"
                c.setFont(ARABIC_FONT, 7)
                c.drawRightString(width - 7*mm, y - 10*mm, format_ar(detail_str))

                subtotal = float(effective_qty) * float(item['price'])
                c.setFont("Helvetica-Bold", 8)
                c.drawRightString(width - 7*mm, y - 16*mm, f"{sign_prefix}{subtotal:.2f} LYD")

                y -= 22*mm
                if y < 22*mm:
                    c.showPage()
                    y = height - 20*mm

        # --- 3. جدول المنتجات (مفصول بوضوح بين الصادر والراجع) ---
        if order_kind == "normal":
            draw_items_section("المنتجات:", all_items, "", is_inbound=False)
        else:
            if outbound_items:
                draw_items_section("المنتجات البديلة (الصادرة):", outbound_items, "+", is_inbound=False)
            if inbound_items:
                draw_items_section("المنتجات المرتجعة (من العميل):", inbound_items, "-", is_inbound=True)

        # --- 4. الملخص النهائي (الصافي بدقة) ---
        y -= 5*mm
        c.setFillColor(MAROON_COLOR)
        c.rect(4*mm, y - 12*mm, width - 8*mm, 10*mm, fill=1, stroke=0)

        net_total = float(order_data['summary']['total_price'] or 0)
        if order_kind == "normal":
            total_text = f"إجمالي الطلب: {net_total:.2f} LYD"
        elif net_total > 0:
            total_text = f"الصافي (يدفع العميل): +{net_total:.2f} LYD"
        elif net_total < 0:
            total_text = f"الصافي (يُردّ للعميل): -{abs(net_total):.2f} LYD"
        else:
            total_text = "تبديل متساوي: 0.00 LYD"

        c.setFillColor(colors.white)
        c.setFont(ARABIC_FONT, 10)
        c.drawRightString(width - 8*mm, y - 8*mm, format_ar(total_text))

        # --- 5. تذييل الإيصال ---
        y -= 20*mm
        c.setFillColor(colors.grey)
        c.setFont(ARABIC_FONT, 7)
        c.drawCentredString(width/2, y, format_ar("شكراً لتبضعكم من بيلاجو"))

        c.save()
        buffer.seek(0)
        return buffer


from sqlalchemy.orm import Session, joinedload
from sqlalchemy import and_
import traceback

def get_products_with_variants_logic(db: Session):
    try:
        # ✅ إصلاح: استبدال joinedload بـ selectinload لمنع Cartesian Product
        # joinedload على علاقات متداخلة 3 مستويات = ضرب الصفوف أسياً في SQL
        # selectinload = استعلام IN منفصل لكل مستوى — أسرع بـ 3-5x للعلاقات المتداخلة
        from sqlalchemy.orm import selectinload
        products = db.query(Product).options(
            selectinload(Product.colors).selectinload(ProductColor.variants).selectinload(ProductVariant.size)
        ).filter(
            Product.deleted_at.is_(None)
        ).order_by(Product.created_at.desc()).all()

        result_list = []

        # 2. المرور على المنتجات وتجميع البيانات والإجماليات
        for p in products:
            
            # مصفوفة لتجميع كافة المتغيرات الخاصة بهذا المنتج عبر ألوانه المختلفة
            product_variants_list = []
            
            # المرور عبر الألوان غير المحذوفة للمنتج لإنتاج شجرة المتغيرات
            for color in p.colors:
                if color.deleted_at is not None:
                  continue
                
                for v in color.variants:
                    # تصفية المتغيرات غير المحذوفة فقط
                    if v.deleted_at is not None:
                        continue
                        
                    product_variants_list.append({
                        "variant_id": v.id,
                        "color_name": color.color_name,      # من جدول product_colors
                        "color_image": color.color_image,    # من جدول product_colors
                        "size_name": v.size.name if v.size else "افتراضي", # من جدول sizes
                        "quantity_available": int(v.quantity_available or 0),
                        "quantity_reserved": int(v.quantity_reserved or 0),
                        "total_sold": int(v.total_sold or 0),
                        "returned_quantity": int(v.returned_quantity or 0),
                        "damaged_quantity": int(v.damaged_quantity or 0),
                        "qr_code": v.qr_code,
                        "variant_sku": v.variant_sku,
                        # الكود المعروض في الواجهة: نفضّل الصيغة القصيرة 00075-1-1
                        # بدل مسار صورة الـ QR الطويل
                        "sku": v.variant_sku or v.qr_code or str(v.id)
                    })

            # 3. بناء هيكل الرد الخاص بالمنتج الرئيسي والإجماليات المخزنة (Cache Columns)
            product_data = {
                "product_id": p.id,
                "product_name": p.name,
                "product_code": p.code or "N/A",
                "main_image": p.main_image,
                "prices": {
                    "cost_price": float(p.cost_price or 0.0),
                    "selling_price": float(p.selling_price or 0.0)
                },
                "inventory_summary": {
                    "total_available": int(p.total_available or 0),   # المتوفر حالياً
                    "total_reserved": int(p.total_reserved or 0),     # المحجوز في طلبات قيد التحضير
                    "total_sold": int(p.total_sold or 0),             # تم بيعه
                    "total_returns": int(p.total_returns or 0),       # الراجع
                    "total_damaged": int(p.total_damaged or 0)        # التالف
                },
                # دمج كافة المتغيرات التابعة له
                "variants": product_variants_list
            }

            result_list.append(product_data)

        # 4. إرجاع النتيجة النهائية المنظمة للفرونت إند
        return {
            "success": True,
            "total_active_products": len(result_list),
            "products": result_list
        }

    except Exception as e:
        print("!!! GET PRODUCTS WITH VARIANTS LOGIC ERROR !!!")
        print(traceback.format_exc())
        return {
            "success": False,
            "message": "حدث خطأ أثناء جلب المنتجات والمخزون",
            "error": str(e)
        }


def get_top_and_bottom_inventory_report_logic(db: Session):
    """
    دالة تقارير متقدمة: تجلب أفضل وأقل المتغيرات أداءً في (المبيعات، التوالف، الرواجع)
    بناءً على العلاقات المباشرة ومعالجة البيانات بشكل تجميعي فائق السرعة.
    """
    try:
        # 1. جلب المنتجات النشطة مع كافة العلاقات المرتبطة بها في استعلام واحد محسن
        # ✅ إصلاح N+1: بدون selectinload كانت الحلقات أدناه (p.colors ثم
        # color.variants ثم v.size) تُطلق استعلاماً منفصلاً لكل منتج ولون ومقاس
        # عبر الكتالوج بالكامل. نستخدم selectinload لا joinedload لتفادي
        # الضرب الديكارتي (نفس النمط المستخدم في get_products_with_variants_logic).
        products = (
            db.query(Product)
            .options(
                selectinload(Product.colors)
                .selectinload(ProductColor.variants)
                .selectinload(ProductVariant.size)
            )
            .filter(Product.deleted_at == None)
            .all()
        )
        
        all_variants_flat_list = []
        
        # 2. تحويل البيانات إلى قائمة مسطحة (Flat List) لسهولة الفرز البرمجي السريع
        for p in products:
            for color in p.colors:
                if color.deleted_at is not None:
                    continue
                    
                for v in color.variants:
                    if v.deleted_at is not None:
                        continue
                        
                    # تجميع كل بيانات المتغير المطلوبة في قاموس موحد
                    all_variants_flat_list.append({
                        "product_id": p.id,
                        "product_name": p.name,
                        "product_code": p.code,
                        "main_image": p.main_image,
                        "variant_id": v.id,
                        "color_name": color.color_name,
                        "color_image": color.color_image,
                        "size_name": v.size.name if v.size else "افتراضي",
                        "quantity_available": int(v.quantity_available or 0),
                        "quantity_reserved": int(v.quantity_reserved or 0),
                        "total_sold": int(v.total_sold or 0),
                        "damaged_quantity": int(v.damaged_quantity or 0),
                        "returned_quantity": int(v.returned_quantity or 0)
                    })
        
        # 3. عمليات الفرز الذكي (Sorting) بناءً على شروط التقارير المطلوبة
        
        # أ - أعلى 5 متغيرات مبيعاً (ترتيب تنازلي حسب total_sold)
        top_5_selling = sorted(all_variants_flat_list, key=lambda x: x["total_sold"], reverse=True)[:5]
        
        # ب - أقل 5 متغيرات مبيعاً (ترتيب تصاعدي حسب total_sold)
        bottom_5_selling = sorted(all_variants_flat_list, key=lambda x: x["total_sold"])[:5]
        
        # ج - أعلى 5 متغيرات في التوالف (ترتيب تنازلي حسب damaged_quantity)
        top_5_damaged = sorted(all_variants_flat_list, key=lambda x: x["damaged_quantity"], reverse=True)[:5]
        
        # د - أعلى 5 متغيرات في الرواجع (ترتيب تنازلي حسب returned_quantity)
        top_5_returned = sorted(all_variants_flat_list, key=lambda x: x["returned_quantity"], reverse=True)[:5]
        
        return {
            "success": True,
            "data": {
                "top_5_selling": top_5_selling,
                "bottom_5_selling": bottom_5_selling,
                "top_5_damaged": top_5_damaged,
                "top_5_returned": top_5_returned
            }
        }
        
    except Exception as e:
        print(f"🔴 Analytics Service Error: {str(e)}")
        return {
            "success": False,
            "message": f"حدث خطأ أثناء إعداد تقارير المخزن: {str(e)}"
        }        