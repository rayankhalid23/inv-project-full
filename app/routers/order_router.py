from fastapi import APIRouter, Depends, HTTPException, status, BackgroundTasks, WebSocket, WebSocketDisconnect
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from sqlalchemy import func, case, and_
from typing import Optional, List
import json

# الاتصال بقاعدة البيانات والإعدادات الأساسية
from app.core.database import get_db, SessionLocal
from app.core.deps import get_current_user, get_current_active_user, RoleChecker, require_staff
from app.core.websocket_manager import manager, ConnectionManager

# الموديلات والسكيمات
from app.models.user import User
from app.models.order import Order
from app.schemas.order_schema import (
    OrderCreate, OrderUpdate, OrderResponse, 
    OrderFullDetailResponse, DeliveryAssignRequest, QRScanRequest, QuickSaleRequest,
    DeliveryPickupRequest, DeliveryHoldRequest, DeliveryCompleteRequest,
    SalesReturnExchangeCreate, CashCustodySettleRequest, DriverReassignRequest,
)
from app.services.delivery_service import (
    reassign_driver_logic,
    get_delivery_drivers_logic,
    get_driver_orders_logic,
    driver_confirm_pickup_logic,
    driver_hold_order_logic,
    driver_complete_order_logic,
    create_sales_return_exchange_logic,
    get_cash_custody_summary_logic,
    settle_driver_cash_custody_logic,
)

# الخدمات (Services)
from app.routers.users import sync_dashboard_after_user_change
from app.services.audit_service import create_order_action_log
from app.services.order_service import (
    create_new_order_logic,
    quick_sale_logic,
    update_order_master_logic,
    delete_order_logic, 
    get_orders_comprehensive_logic,
    get_orders_summary_counts_logic,
    process_qr_scan_logic, 
    assign_delivery_logic, 
    standalone_return_logic,
    process_damage_logic,
    get_order_full_details_logic,
    get_inventory_dashboard_stats,
    get_dashboard_financials,
    OrderInvoiceService,
    get_products_with_variants_logic,
    get_top_and_bottom_inventory_report_logic,
    create_darb_shipment_for_order_logic,
    switch_private_delivery_to_darb_logic,
)
from app.services.darb_assabil_service import darb_assabil_service
from app.schemas.order_schema import DarbShipmentCreateRequest

router = APIRouter(tags=["Orders"])

# ==================== مسارات الربط مع شركة درب السبيل ==================== #

@router.get("/shipping/darb-assabil/services", dependencies=[Depends(require_staff)])
def get_darb_assabil_services(current_user: User = Depends(get_current_user)):
    """جلب قائمة باقات الخدمة المتاحة من شركة درب السبيل"""
    return darb_assabil_service.get_services()


@router.get("/shipping/darb-assabil/cities", dependencies=[Depends(require_staff)])
def get_darb_assabil_cities(current_user: User = Depends(get_current_user)):
    """جلب قائمة المدن من درب السبيل"""
    return darb_assabil_service.get_cities()


@router.get("/shipping/darb-assabil/areas", dependencies=[Depends(require_staff)])
def get_darb_assabil_areas(
    city: Optional[str] = None,
    city_id: Optional[str] = None,
    current_user: User = Depends(get_current_user)
):
    """جلب قائمة المناطق لمدينة محددة من درب السبيل"""
    return darb_assabil_service.get_areas(city=city, city_id=city_id)


@router.get("/shipping/darb-assabil/cities-areas", dependencies=[Depends(require_staff)])
def get_darb_assabil_cities_and_areas(current_user: User = Depends(get_current_user)):
    """جلب قائمة المدن والمناطق المدعومة للتوصيل مع درب السبيل"""
    return darb_assabil_service.get_cities_and_areas()


@router.post("/{order_id}/shipping/darb-assabil/create-shipment", dependencies=[Depends(require_staff)])
def create_darb_assabil_shipment(
    order_id: int,
    shipment_data: DarbShipmentCreateRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    """إنشاء أو إعادة محاولة إرسال بوليصة الشحن لشركة درب السبيل لطلب محدد"""
    res = create_darb_shipment_for_order_logic(db=db, order_id=order_id, shipment_data=shipment_data, user_id=current_user.id)
    background_tasks.add_task(broadcast_inventory_update, SessionLocal, manager)
    return res


async def broadcast_inventory_update(db_session_factory, manager):
    """بث إشعار خفيف فقط بدلاً من تشغيل 5 استعلامات ثقيلة في كل عملية"""
    try:
        await manager.broadcast({"event": "inventory_updated", "ts": __import__('time').time()})
    except Exception as e:
        print(f"WS Notify Error: {e}")


@router.post("/create", dependencies=[Depends(require_staff)], response_model=OrderResponse)
def create_order(
    order_in: OrderCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user = Depends(get_current_user)
):
    new_order = create_new_order_logic(db, order_in, current_user.id)
    background_tasks.add_task(broadcast_inventory_update, SessionLocal, manager)
    return new_order


@router.post("/quick-sale", dependencies=[Depends(require_staff)])
def quick_sale(
    sale_in: QuickSaleRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user = Depends(get_current_user)
):
    items_list = [item.dict() for item in sale_in.items]
    res = quick_sale_logic(db, sale_in.customer_name, items_list, current_user.id,
                           customer_phone=sale_in.customer_phone)
    background_tasks.add_task(broadcast_inventory_update, SessionLocal, manager)
    return res



@router.get("/", dependencies=[Depends(require_staff)])
def read_orders(
    db: Session = Depends(get_db), 
    skip: int = 0, 
    limit: int = 50, 
    status: Optional[str] = None, 
    search: Optional[str] = None,
    employee_id: Optional[int] = None,
    date_filter: Optional[str] = None,
    order_source: Optional[str] = None,
):
    orders = get_orders_comprehensive_logic(
        db=db,
        skip=skip,
        limit=limit,
        status=status,
        search=search,
        employee_id=employee_id,
        date_filter=date_filter,
        order_source=order_source,
    )
    return orders


@router.get("/summary-counts", dependencies=[Depends(require_staff)])
def read_orders_summary_counts(
    db: Session = Depends(get_db),
    employee_id: Optional[int] = None,
    date_filter: Optional[str] = None,
    order_source: Optional[str] = None,
):
    """جلب عدادات الإحصائيات والفلاتر الكاملة من قاعدة البيانات (ثابتة عند التنقل بين الحالات)"""
    return get_orders_summary_counts_logic(
        db=db,
        employee_id=employee_id,
        date_filter=date_filter,
        order_source=order_source,
    )


@router.post("/{order_id}/scan", dependencies=[Depends(require_staff)])
def scan_order_item(
    order_id: int,
    request: QRScanRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    result = process_qr_scan_logic(db=db, order_id=order_id, user_id=current_user.id, qr_code=request.qr_code, variant_id=request.variant_id)
    background_tasks.add_task(broadcast_inventory_update, SessionLocal, manager)
    return result

    
@router.post("/return-item-by-qr", dependencies=[Depends(require_staff)])
def return_item(
    qr_code: str,
    background_tasks: BackgroundTasks, 
    db: Session = Depends(get_db),
    current_user = Depends(get_current_user),
    note: str = "مرتجع مخزني"
):
    result = standalone_return_logic(db, qr_code, current_user.id, note)
    background_tasks.add_task(sync_dashboard_after_user_change)
    background_tasks.add_task(broadcast_inventory_update, SessionLocal, manager)
    return result


@router.post("/mark-as-damaged", dependencies=[Depends(require_staff)])
def mark_damaged(
    qr_code: str,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user = Depends(get_current_user),
    note: str = "توالف مخزنية"
):
    # متزامنة عن قصد (def وليس async def):
    # process_damage_logic تنفّذ استعلامات متزامنة وتأخذ أقفال صفوف
    # (SELECT ... FOR UPDATE). حين كانت async def كانت تعمل على حلقة الأحداث،
    # فيتجمّد الخادم بأكمله وهو ينتظر قفلاً يحمله طلب آخر — وهذا هو السبب
    # المباشر لتعليق واجهة المبيعات عند تنفيذ عمليات متزامنة من عدة مستخدمين.
    # كـ def تُنفَّذ في thread pool فلا تحجب أحداً.
    result = process_damage_logic(db, qr_code, current_user.id, note)
    
    async def notify_ws():
        # لا نحسب الإحصائيات إن لم يكن هناك مستمع، ولا نحسبها على حلقة الأحداث.
        # كذلك نستخدم جلسة مستقلة: جلسة الطلب تُغلق قبل تشغيل مهام الخلفية.
        from app.core.websocket_manager import manager
        if not manager.has_connections:
            return
        try:
            from app.services.order_service import get_inventory_dashboard_stats
            from fastapi.concurrency import run_in_threadpool

            def _compute():
                s = SessionLocal()
                try:
                    return get_inventory_dashboard_stats(s)
                finally:
                    s.close()

            stats = await run_in_threadpool(_compute)
            await manager.broadcast(stats)
        except Exception as e:
            print(f"WS Sync Error: {e}")

    background_tasks.add_task(notify_ws)
    return result


def _ensure_can_view_order(db: Session, order_id: int, user: User) -> None:
    """الموظفون يرون كل الطلبات؛ موظف التوصيل يرى الطلبات المسندة إليه فقط."""
    if user.role_id in (1, 2, 3):
        return
    assigned = db.query(Order.id).filter(Order.id == order_id, Order.delivery_employee_id == user.id).first()
    if not assigned:
        raise HTTPException(status_code=403, detail="لا تملك صلاحية عرض هذا الطلب")


@router.get("/{order_id}/details")
def get_order_details(order_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _ensure_can_view_order(db, order_id, current_user)
    details = get_order_full_details_logic(db, order_id)
    if not details:
        raise HTTPException(status_code=404, detail="الطلب غير موجود")
    return details


@router.put("/{order_id}/update", dependencies=[Depends(require_staff)], response_model=OrderResponse)
def update_order(
    order_id: int, 
    order_in: OrderUpdate,
    background_tasks: BackgroundTasks, 
    db: Session = Depends(get_db), 
    current_user = Depends(get_current_user)
):
    update_data = order_in.dict(exclude_unset=True)
    order = update_order_master_logic(db=db, order_id=order_id, update_data=update_data, user_id=current_user.id)
    background_tasks.add_task(sync_dashboard_after_user_change)
    background_tasks.add_task(broadcast_inventory_update, SessionLocal, manager)
    return order


@router.post("/{order_id}/assign-delivery", response_model=OrderResponse)
def assign_delivery(
    order_id: int, 
    delivery_data: DeliveryAssignRequest, 
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db), 
    current_user = Depends(RoleChecker([1, 2, 3]))
):
    order = assign_delivery_logic(db=db, order_id=order_id, delivery_data=delivery_data, user_id=current_user.id)
    background_tasks.add_task(broadcast_inventory_update, SessionLocal, manager)
    return order


@router.post("/{order_id}/reassign-driver", response_model=OrderResponse)
def reassign_driver(
    order_id: int,
    payload: DriverReassignRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user=Depends(RoleChecker([1, 2, 3])),
):
    """تغيير سائق التوصيل الخاص قبل استلامه للطلبية من المخزن"""
    order = reassign_driver_logic(db=db, order_id=order_id, new_driver_id=payload.delivery_employee_id, user_id=current_user.id)
    background_tasks.add_task(broadcast_inventory_update, SessionLocal, manager)
    return order


@router.post("/{order_id}/switch-to-darb")
def switch_to_darb(
    order_id: int,
    shipment_data: DarbShipmentCreateRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user=Depends(RoleChecker([1, 2, 3])),
):
    """تحويل طلب توصيل خاص (لم يستلمه السائق بعد) إلى شركة درب السبيل"""
    res = switch_private_delivery_to_darb_logic(db=db, order_id=order_id, shipment_data=shipment_data, user_id=current_user.id)
    background_tasks.add_task(broadcast_inventory_update, SessionLocal, manager)
    return res


# ==================== مسارات نظام موظف التوصيل ==================== #

@router.get("/delivery/drivers")
def get_delivery_drivers(
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker([1, 2, 3])),
):
    """جلب قائمة موظفي التوصيل النشطين (الرتبة 4) للاختيار عند الإسناد"""
    return get_delivery_drivers_logic(db)


@router.get("/delivery/my-orders")
def get_my_delivery_orders(
    delivery_filter: Optional[str] = None,
    search: Optional[str] = None,
    driver_id: Optional[int] = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker([1, 2, 4])),
):
    """جلب طلبات موظف التوصيل مع العدادات الحية لكل حالة"""
    return get_driver_orders_logic(
        db=db,
        current_user=current_user,
        delivery_filter=delivery_filter,
        search=search,
        driver_id=driver_id,
    )


@router.post("/delivery/{order_id}/pickup")
def confirm_delivery_pickup(
    order_id: int,
    payload: Optional[DeliveryPickupRequest] = None,
    background_tasks: BackgroundTasks = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker([1, 2, 4])),
):
    """تأكيد استلام الطلبية من المخزن"""
    res = driver_confirm_pickup_logic(
        db=db,
        order_id=order_id,
        current_user=current_user,
        note=payload.note if payload else None,
    )
    if background_tasks:
        background_tasks.add_task(broadcast_inventory_update, SessionLocal, manager)
    return res


@router.post("/delivery/{order_id}/hold")
def hold_delivery_order(
    order_id: int,
    payload: DeliveryHoldRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker([1, 2, 4])),
):
    """وضع الطلبية تحت الانتظار مع سبب إجباري"""
    res = driver_hold_order_logic(
        db=db,
        order_id=order_id,
        current_user=current_user,
        note=payload.note,
    )
    background_tasks.add_task(broadcast_inventory_update, SessionLocal, manager)
    return res


@router.post("/delivery/{order_id}/complete")
def complete_delivery_order(
    order_id: int,
    payload: DeliveryCompleteRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker([1, 2, 4])),
):
    """إنهاء الطلبية عند الباب (توصيل كامل / جزئي / تسوية استبدال / إلغاء)"""
    res = driver_complete_order_logic(
        db=db,
        order_id=order_id,
        current_user=current_user,
        payload=payload,
    )
    background_tasks.add_task(broadcast_inventory_update, SessionLocal, manager)
    return res


# ==================== مسار الاستبدال والاسترجاع عبر موظف المبيعات ==================== #

@router.post("/{order_id}/return-exchange")
def create_sales_return_exchange(
    order_id: int,
    payload: SalesReturnExchangeCreate,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker([1, 2, 3])),
):
    """إنشاء طلب استبدال أو استرجاع أو متداخل مرتبط بطلب سابق"""
    res = create_sales_return_exchange_logic(
        db=db,
        parent_order_id=order_id,
        payload=payload,
        current_user=current_user,
    )
    background_tasks.add_task(broadcast_inventory_update, SessionLocal, manager)
    return res


# ==================== مسارات عهدة النقد (Cash Custody) ==================== #

@router.get("/cash-custody")
def get_cash_custody(
    driver_id: Optional[int] = None,
    status_filter: str = "unsettled",
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker([1, 2])),
):
    """جلب ملخص وتفاصيل عهدة النقد لكل موظف توصيل"""
    return get_cash_custody_summary_logic(
        db=db,
        driver_id=driver_id,
        status_filter=status_filter,
    )


@router.post("/cash-custody/settle")
def settle_cash_custody(
    payload: CashCustodySettleRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker([1, 2])),
):
    """تسوية عهدة النقد لموظف توصيل محدد"""
    res = settle_driver_cash_custody_logic(
        db=db,
        driver_id=payload.driver_id,
        payment_ids=payload.payment_ids,
        note=payload.note,
        current_user=current_user,
    )
    background_tasks.add_task(broadcast_inventory_update, SessionLocal, manager)
    return res


@router.delete("/{order_id}/delete", dependencies=[Depends(require_staff)])
def delete_order(
    order_id: int, 
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db), 
    current_user: User = Depends(get_current_active_user)
):
    result = delete_order_logic(db=db, order_id=order_id, user_id=current_user.id)
    background_tasks.add_task(broadcast_inventory_update, SessionLocal, manager)
    return result


@router.websocket("/ws/inventory-stats")
async def websocket_endpoint(
    websocket: WebSocket,
    user_id: int,
    db: Session = Depends(get_db)
):
    await manager.connect(websocket, user_id)
    initial_stats = get_inventory_dashboard_stats(db)
    await websocket.send_json(initial_stats)
    
    try:
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect(websocket, user_id)
   

@router.get("/inventory-stats/test", dependencies=[Depends(require_staff)], tags=["Testing"])
def test_inventory_stats(period: str = "all"):
    try:
        with SessionLocal() as db:
            stats = get_inventory_dashboard_stats(db, period=period)
            # (أُزيلت طباعة تشخيصية كانت تُنفَّذ مع كل طلب لوحة تحكم)
            return {
                "status": "success",
                "data": stats
            }
    except Exception as e:
        import traceback
        print("Router Alert Error:")
        print(traceback.format_exc())
        raise HTTPException(
            status_code=500, 
            detail=f"Error calculating stats: {str(e)}"
        )
        

@router.get("/dashboard/financials", tags=["Dashboard"])
def dashboard_financials(
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker([1])),   # المسؤول فقط
):
    """
    الملخّص المالي للوحة الرئيسية: قيمة المخزون بالتكلفة، إجمالي المبيعات
    بسعر البيع، الربح، وخسارة التوالف بسعر التكلفة.

    نقطة منفصلة عن /inventory-stats عمداً: تلك مفتوحة لكل مستخدم مسجَّل،
    وهذه أرقام مالية لا يجوز أن يراها الموظف — فتُحمى بدورها الخاص.
    """
    return get_dashboard_financials(db)


# =====================================================================
# تنظيف الطلبات المكتملة (للأدمن فقط)
# =====================================================================
# "المكتملة" = الحالة النهائية shipped فقط، أي البضاعة خرجت وسُلّمت.
# الهدف: عدم الاحتفاظ ببيانات لم تعد لازمة.
#
# ما يُحذف: الطلب + عناصره + سجل أفعاله + حركات المخزون المرتبطة به.
# ما لا يُمس إطلاقاً:
#   • كميات المخزون (البضاعة بيعت فعلاً فلا تُعاد للرصيد)
#   • بيانات المنتجات — إجمالياتها تُحسب من أعمدة المتغيرات لا من الحركات
#   • بيانات الموظفين
#   • التقارير — لا تقرأ إلا حركات return و damage، وهذه لا تُحذف
COMPLETED_STATUSES = ["shipped"]


def _completed_orders_query(db: Session):
    return db.query(Order).filter(
        Order.status.in_(COMPLETED_STATUSES),
        Order.deleted_at.is_(None),
    )


@router.get("/completed/purge-preview")
def preview_completed_purge(
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker([1])),   # الأدمن فقط
):
    """معاينة ما سيُحذف قبل التنفيذ — لا تُعدّل شيئاً."""
    from app.models.order import OrderItem
    from app.models.inventory import InventoryMovement

    orders = _completed_orders_query(db).all()
    ids = [o.id for o in orders]
    if not ids:
        return {"orders": 0, "items": 0, "movements": 0, "total_value": 0.0}

    items = db.query(func.count(OrderItem.id)).filter(OrderItem.order_id.in_(ids)).scalar() or 0
    movements = db.query(func.count(InventoryMovement.id)).filter(
        InventoryMovement.related_order_id.in_(ids)
    ).scalar() or 0
    total_value = sum(float(o.total_price or 0) for o in orders)

    return {
        "orders": len(ids),
        "items": int(items),
        "movements": int(movements),
        "total_value": round(total_value, 2),
        "statuses": COMPLETED_STATUSES,
    }


@router.delete("/completed/purge")
def purge_completed_orders(
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker([1])),   # الأدمن فقط
):
    """حذف نهائي للطلبات المكتملة وحركات مخزونها. لا يمكن التراجع."""
    from app.models.order import OrderItem, OrderAction
    from app.models.inventory import InventoryMovement
    from app.services.audit_service import create_system_audit_log

    orders = _completed_orders_query(db).all()
    ids = [o.id for o in orders]
    if not ids:
        return {"status": "success", "message": "لا توجد طلبات مكتملة للحذف",
                "deleted_orders": 0, "deleted_movements": 0}

    total_value = sum(float(o.total_price or 0) for o in orders)

    try:
        # الترتيب مهم: الأبناء قبل الآباء احتراماً للمفاتيح الأجنبية
        deleted_movements = db.query(InventoryMovement).filter(
            InventoryMovement.related_order_id.in_(ids)
        ).delete(synchronize_session=False)

        db.query(OrderAction).filter(OrderAction.order_id.in_(ids)).delete(synchronize_session=False)
        deleted_items = db.query(OrderItem).filter(OrderItem.order_id.in_(ids)).delete(synchronize_session=False)
        deleted_orders = db.query(Order).filter(Order.id.in_(ids)).delete(synchronize_session=False)

        # أثر رقابي للعملية نفسها (لا يُحذف مع الطلبات)
        create_system_audit_log(
            db=db,
            user_id=current_user.id,
            action_target="orders",
            target_id=0,
            action_type="purge_completed_orders",
            details={
                "deleted_orders": deleted_orders,
                "deleted_items": deleted_items,
                "deleted_movements": deleted_movements,
                "total_value": round(total_value, 2),
                "statuses": COMPLETED_STATUSES,
            },
        )
        db.commit()
    except Exception as e:
        db.rollback()
        raise HTTPException(status_code=500, detail=f"فشل حذف الطلبات المكتملة: {str(e)}")

    return {
        "status": "success",
        "message": f"تم حذف {deleted_orders} طلباً مكتملاً و{deleted_movements} حركة مخزون مرتبطة بها",
        "deleted_orders": deleted_orders,
        "deleted_items": deleted_items,
        "deleted_movements": deleted_movements,
    }


@router.get("/orders/{order_id}/invoice")
def get_order_invoice(order_id: int, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    _ensure_can_view_order(db, order_id, current_user)
    order_data = get_order_full_details_logic(db, order_id)
    if not order_data:
        raise HTTPException(status_code=404, detail="Order not found")
    
    create_order_action_log(
        db=db,
        order_id=order_id,
        user_id=current_user.id,
        action_type="invoice_downloaded",
        notes="تم تصدير فاتورة الطلب كملف PDF"
    )

    try:
        db.commit()
    except Exception as e:
        db.rollback()
        print(f"Error logging invoice generation: {e}")

    pdf_buffer = OrderInvoiceService.generate_order_pdf(order_data)
    return StreamingResponse(
        pdf_buffer, 
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename=invoice_{order_id}.pdf"}
    )


@router.get("/all-with-variants", dependencies=[Depends(require_staff)])
def get_all_products_with_variants(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    result = get_products_with_variants_logic(db=db)
    if not result.get("success"):
        raise HTTPException(
            status_code=500,
            detail=result.get("message", "حدث خطأ داخلي أثناء معالجة بيانات المخزون")
        )
    return result   


@router.get("/inventory-analytics/top-bottom", dependencies=[Depends(require_staff)])
def get_inventory_top_bottom_reports(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_active_user)
):
    result = get_top_and_bottom_inventory_report_logic(db=db)
    if not result.get("success"):
        raise HTTPException(
            status_code=500,
            detail=result.get("message", "فشلت عملية جلب البيانات التحليلية من السيرفر")
        )
    return result


@router.get("/test-orders-only", dependencies=[Depends(require_staff)])
def test_orders_only(db: Session = Depends(get_db)):
    try:
        from sqlalchemy import func, case, String
        stats = db.query(
            func.count(Order.id).label("total"),
            func.sum(case((func.cast(Order.status, String) == 'pending', 1), else_=0)).label("pending")
        ).filter(Order.deleted_at.is_(None)).first()
        
        return {
            "total_orders_from_code": stats.total if stats else 0,
            "pending_orders_from_code": stats.pending if stats else 0
        }
    except Exception as e:
        import traceback
        return {"error_details": traceback.format_exc()}