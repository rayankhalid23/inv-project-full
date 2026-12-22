import os
import uuid
import shutil
import math
import arabic_reshaper
from bidi.algorithm import get_display
from app.core.database import SessionLocal
import io
import traceback
from  app.schemas.PD import VariantSchema,ColorSchema,ProductFullDetailSchema
from datetime import datetime
from typing import Optional, List
from app.core.deps import RoleChecker
from app.core.websocket_manager import manager

from fastapi import APIRouter, Depends, Form, File, UploadFile, status, HTTPException, Query, BackgroundTasks, Body
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session, joinedload, selectinload
from sqlalchemy import or_, and_, func
from app.services.order_service import get_inventory_dashboard_stats

# استيراد الموديلات والخدمات الخاصة بالمشروع
from app.core.database import get_db
from app.core.deps import RoleChecker
from app.models.user import User
from app.models.inventory import Product, ProductColor, ProductVariant, Size, Catalog
from app.schemas.product_display import PaginatedProductDashboard, ProductDeepDiveOut, ProductDashboardItem 
from app.schemas.inventory import VariantUpdatePartial
from app.services.qr_service import QRGeneratorService
from app.services.pdf_generator import generate_catalog_pdf, generate_catalog_images, build_catalog_display_list
from app.crud.inventory_sync import sync_product_metrics
from app.utils import delete_old_image, save_upload_sync

from app.services.shared_pdf_viewer import ensure_page_images
from app.services.audit_service import create_system_audit_log,log_product_data_update


router = APIRouter(tags=["Products"])
# مجلد الرفع يُدار مركزياً في app/core/media.py
from app.core.media import media_dir
UPLOAD_DIR = media_dir("product")

# التأكد من وجود مجلد الرفع
if not os.path.exists(UPLOAD_DIR):
    os.makedirs(UPLOAD_DIR, exist_ok=True)

@router.post("/", status_code=status.HTTP_201_CREATED)
def create_product(
    background_tasks: BackgroundTasks,
    name: str = Form(...),
    catalog_id: int = Form(...),
    selling_price: float = Form(...),
    cost_price: Optional[float] = Form(0.0),
    min_stock_threshold: int = Form(5),
    description: Optional[str] = Form(None),
    image_file: Optional[UploadFile] = File(None),
    db: Session = Depends(get_db),
    current_user = Depends(RoleChecker([1, 2]))
):
    db_image_path = None
  
    # تحققات السلامة (Validation)
    if not name or name.strip().lower() == "string":
        raise HTTPException(status_code=400, detail="اسم المنتج غير صالح أو فارغ")
    
    try:
        # حفظ الصورة
        if image_file and image_file.filename:
            try:
                # خط المعالجة الموحّد: تصغير + WEBP + مسار قانوني واحد.
                # كان يُحفظ الملف الخام كما هو (صور هواتف بعدة ميجابايت) ويُبنى
                # المسار يدوياً، فتباينت أشكال المسارات وثقلت الصفحات.
                db_image_path = save_upload_sync(image_file, "product", (1200, 1200), "prod")
            except Exception as e:
                raise HTTPException(status_code=500, detail="حدث خطأ أثناء حفظ صورة المنتج")

        new_product = Product(
            name=name, catalog_id=catalog_id, selling_price=selling_price,
            cost_price=cost_price, min_stock_threshold=min_stock_threshold,
            # العمود NOT NULL في الموديل، والحقل اختياري في النموذج — بدون هذا
            # التطبيع كان إنشاء منتج بلا وصف يرمي IntegrityError ويعيد 500.
            description=(description or "").strip(),
            code=f"PROD-TEMP-{uuid.uuid4().hex[:8]}",
            main_image=db_image_path, created_by=current_user.id
        )
        db.add(new_product)
        db.flush()
        # الكود يُبنى من ID الفعلي بعد الـ flush لضمان التفرد دون race condition
        product_code = f"PROD-{new_product.id:05d}"
        new_product.code = product_code

        # 5. تسجيل العملية في سجل الرقابة (Audit Log)
        create_system_audit_log(
          db=db,
          user_id=current_user.id,
          action_target="product",
          target_id=new_product.id,
          action_type="create",
          details={"name": name, "code": product_code, "price": selling_price}
        )

        db.commit()
        db.refresh(new_product)
        background_tasks.add_task(refresh_dashboard_ws)

        return {"status": "success", "data": new_product}
    
    except HTTPException as he:
        raise he
    except Exception as e:
        db.rollback()
        delete_old_image(db_image_path)
        raise HTTPException(status_code=500, detail=f"خطأ غير متوقع: {str(e)}")



@router.put("/{product_id}", status_code=status.HTTP_200_OK)
def update_product(
    product_id: int,
    name: Optional[str] = Form(None),
    catalog_id: Optional[int] = Form(None),
    selling_price: Optional[float] = Form(None),
    cost_price: Optional[float] = Form(None),
    min_stock_threshold: Optional[int] = Form(None),
    description: Optional[str] = Form(None),
    image_file: Optional[UploadFile] = File(None),
    db: Session = Depends(get_db),
    current_user = Depends(RoleChecker([1, 2])) 
):
    # استخدام db.get لضمان الحصول على أحدث نسخة من قاعدة البيانات
    product = db.query(Product).filter(Product.id == product_id, Product.deleted_at == None).first()
    if not product:
        raise HTTPException(status_code=404, detail="المنتج غير موجود.")
    
    # 1. التقاط الحالة القديمة "قبل التعديل" مباشرة
    # نستخدم dict(vars(product)) أو بناء يدوي لضمان عدم تأثرها بالـ Session لاحقاً
    old_snapshot = {
        "name": product.name,
        "catalog_id": product.catalog_id,
        "cost_price": float(product.cost_price or 0.0),
        "selling_price": float(product.selling_price or 0.0),
        "min_stock_threshold": product.min_stock_threshold,
        "description": product.description,
        "main_image": product.main_image
    }

    has_actual_changes = False
    saved_path = None

    try:
        # تحديث الاسم
        if name and name.strip().lower() != "string" and name.strip() != product.name:
            product.name = name.strip()
            has_actual_changes = True

        # تحديث الكتالوج
        if catalog_id is not None and catalog_id > 0 and catalog_id != product.catalog_id:
            product.catalog_id = catalog_id
            has_actual_changes = True

        # تحديث الأسعار
        if selling_price is not None and selling_price > 0 and float(selling_price) != float(product.selling_price or 0.0):
            product.selling_price = selling_price
            has_actual_changes = True

        if cost_price is not None and cost_price > 0 and float(cost_price) != float(product.cost_price or 0.0):
            product.cost_price = cost_price
            has_actual_changes = True

        if min_stock_threshold is not None and min_stock_threshold >= 0 and min_stock_threshold != product.min_stock_threshold:
            product.min_stock_threshold = min_stock_threshold
            has_actual_changes = True    

        # تحديث الوصف
        if description is not None:
            clean_desc = description.strip()
            if clean_desc.lower() != "string" and clean_desc != (product.description or ""):
                product.description = clean_desc
                has_actual_changes = True

        # تحديث الصورة (المكان الذي كان يسبب التكرار)
        if image_file and image_file.filename:
            old_img_path = product.main_image
            # نفس خط المعالجة، ويُخزَّن المسار القانوني لا مسار القرص
            saved_path = save_upload_sync(image_file, "product", (1200, 1200), "prod")
            product.main_image = saved_path
            has_actual_changes = True
            
            # نحذف القديمة فقط بعد التأكد من نجاح حفظ الجديدة في الذاكرة
            if old_img_path and os.path.exists(old_img_path):
                try: os.remove(old_img_path)
                except: pass

        if not has_actual_changes:
            return {"status": "success", "message": "لا يوجد تغييرات فعلية.", "data": product}

        # 2. مزامنة التغييرات مع قاعدة البيانات مؤقتاً لنحصل على الحالة الجديدة
        db.flush()

        new_snapshot = {
            "name": product.name,
            "catalog_id": product.catalog_id,
            "cost_price": float(product.cost_price or 0.0),
            "selling_price": float(product.selling_price or 0.0),
            "min_stock_threshold": product.min_stock_threshold,
            "description": product.description,
            "main_image": product.main_image
        }

        # 3. إرسال البيانات للمراقبة
        log_product_data_update(db, current_user.id, product.id, old_snapshot, new_snapshot)
        
        product.updated_at = datetime.utcnow()
        db.commit()
        db.refresh(product)
        return {"status": "success", "message": "تم التحديث بنجاح", "data": product}
    except Exception as e:
        db.rollback()
        if saved_path and os.path.exists(saved_path): os.remove(saved_path)
        raise e

        
@router.get("/dashboard", response_model=List[ProductDashboardItem])
def get_products_dashboard(
    offset: int = Query(0, ge=0, description="عدد العناصر التي تم تخطيها"),
    limit: int = Query(20, ge=1, le=100, description="عدد العناصر المراد جلبها في كل سحبة"),
    search: Optional[str] = Query(None, description="بحث بالاسم أو الكود"),
    catalog_id: Optional[int] = Query(None, description="فلترة بالتصنيف"),
    size_id: Optional[int] = Query(None, description="فلترة بمعرف المقاس"),
    size_name: Optional[str] = Query(None, description="فلترة باسم المقاس"),
    out_of_stock: bool = Query(False),
    low_stock: bool = Query(False),
    db: Session = Depends(get_db),
    current_user = Depends(RoleChecker([1, 2, 3]))
):
    try:
        # بناء الاستعلام الأساسي مع استبعاد المحذوفات
        query = db.query(Product).filter(Product.deleted_at == None)

        # 1. الفلترة بالبحث
        if search and isinstance(search, str) and search.strip():
            search_term = f"%{search.strip()}%"
            query = query.filter(or_(
                Product.name.ilike(search_term),
                Product.code.ilike(search_term)
            ))

        # 2. الفلترة بالكتالوج
        if catalog_id and isinstance(catalog_id, int):
            query = query.filter(Product.catalog_id == catalog_id)

        # 3. الربط للفلترة بالمقاس أو المخزون المنخفض
        clean_size_name = size_name.strip() if (size_name and isinstance(size_name, str)) else None
        valid_size_id = size_id if (size_id and isinstance(size_id, int)) else None
        if valid_size_id or clean_size_name or low_stock is True:
            query = query.join(
                ProductColor, 
                and_(Product.id == ProductColor.product_id, ProductColor.deleted_at == None)
            ).join(
                ProductVariant, 
                and_(ProductColor.id == ProductVariant.product_color_id, ProductVariant.deleted_at == None)
            )
            
            if valid_size_id:
                query = query.filter(
                    ProductVariant.size_id == valid_size_id,
                    # لا نُظهر المنتج إلا إذا كان المقاس المطلوب متوفراً بكمية > 0
                    ProductVariant.quantity_available > 0
                )

            if clean_size_name:
                query = query.join(
                    Size,
                    and_(ProductVariant.size_id == Size.id, Size.deleted_at == None)
                ).filter(
                    Size.name.ilike(clean_size_name),
                    # لا نُظهر المنتج إلا إذا كان المقاس المطلوب متوفراً بكمية > 0
                    ProductVariant.quantity_available > 0
                )

            if low_stock is True:
                query = query.filter(
                    ProductVariant.quantity_available <= ProductVariant.min_stock_threshold
                )
            
            query = query.distinct()

        if out_of_stock is True:
            query = query.filter(Product.total_available <= 0)

        safe_offset = offset if isinstance(offset, int) else 0
        safe_limit = limit if isinstance(limit, int) else 20

        # جلب البيانات باستخدام offset و limit للتحميل اللانهائي
        products = query.options(selectinload(Product.colors)) \
                        .order_by(Product.created_at.desc()) \
                        .offset(safe_offset) \
                        .limit(safe_limit) \
                        .all()

        items = []
        for p in products:
            # استخراج صور الألوان النشطة (image_2c2b38.png)
            active_color_images = [
                c.color_image for c in p.colors 
                if c.deleted_at is None and c.color_image is not None
            ]
            
            # منطق الصورة الاحترافي:
            # 1. الصورة الأساسية للمنتج أولاً
            # 2. إذا لم توجد، يأخذ أول صورة من المتغيرات (الألوان)
            # 3. إذا لم يوجد شيء، يبقى None (أو نص فارغ حسب الـ Schema)
            display_main_image = p.main_image
            if not display_main_image and active_color_images:
                display_main_image = active_color_images[0]

            items.append(ProductDashboardItem(
                id=p.id,
                name=p.name,
                code=p.code,
                main_image=display_main_image, # ستكون None إذا لم تتوفر أي صورة
                selling_price=p.selling_price or 0.0,
                total_available=p.total_available or 0,
                total_reserved=p.total_reserved or 0,
                total_sold=p.total_sold or 0,
                show_in_store=bool(getattr(p, "show_in_store", True)),
                color_images=active_color_images
            ))

        return items

    except Exception as e:
        print(f"Developer Log - Error: {str(e)}")
        raise HTTPException(
            status_code=500, 
            detail="فشل جلب البيانات، تأكد من اتصالات قاعدة البيانات"
        )



def _describe_filters(catalog_name, catalog_id, size_name, product_name, product_ref):
    """سطور تعرض الفلاتر كما وصلت للخادم فعلاً — أول ما يجب التأكد منه:
    أحياناً لا تصل قيمة الفلتر أصلاً من الواجهة."""
    lines = []
    if catalog_id is not None:
        label = f"{catalog_id}" + (f" ({catalog_name})" if catalog_name else " (⚠ لا يوجد كتالوج بهذا المعرّف)")
        lines.append(f"  • الكتالوج: {label}")
    else:
        lines.append("  • الكتالوج: (لم يُحدَّد)")
    lines.append(f"  • المقاس: {size_name}" if size_name else "  • المقاس: (لم يُحدَّد)")
    if product_name:
        lines.append(f"  • اسم المنتج: {product_name}")
    if product_ref:
        lines.append(f"  • مرجع المنتج: {product_ref}")
    return lines


def _explain_unrenderable(products, size_name_list=None):
    """لماذا لم يخرج أي كرت رغم مطابقة المنتجات للفلاتر؟

    كرت الـ PDF يحتاج: منتج ← لون غير محذوف ← مقاس (متغيّر) غير محذوف ← كمية متاحة > 0.
    كثير من المنتجات في النظام أُنشئت بلا ألوان أو بألوان بلا مقاسات، فتُطابق
    الفلتر ولا يوجد فيها ما يُرسَم — وكان الناتج ملف PDF فيه الترويسة فقط.

    شرط الكمية جزء من الفلترة (`build_catalog_display_list` يستبعد ما نفد)، ولذلك
    يجب أن يُذكر هنا صراحةً: بدونه كانت المنتجات النافدة تُصنَّف خطأً تحت
    "كل الألوان أو المقاسات محذوفة" رغم أن ألوانها ومقاساتها سليمة تماماً.

    `size_name_list`: مقاس واحد (نص، للتوافق مع الاستخدام القديم) أو قائمة مقاسات
    (اختيار متعدد) — أي منها يُطابق.
    """
    if isinstance(size_name_list, str):
        size_name_list = [size_name_list] if size_name_list.strip() else []
    size_name_list = [s for s in (size_name_list or []) if s]
    wanted = {s.strip().casefold() for s in size_name_list} if size_name_list else None
    size_display = "، ".join(size_name_list) if size_name_list else None
    no_colors = []
    colors_without_sizes = []
    size_mismatch = []
    out_of_stock = []

    def qty(v):
        return getattr(v, 'quantity_available', 0) or 0

    for p in products:
        live_colors = [c for c in getattr(p, 'colors', []) if not getattr(c, 'deleted_at', None)]
        if not live_colors:
            no_colors.append(p.code or str(p.id))
            continue

        live_variants = [v for c in live_colors for v in getattr(c, 'variants', [])
                         if not getattr(v, 'deleted_at', None)]
        if not live_variants:
            colors_without_sizes.append(p.code or str(p.id))
            continue

        if wanted:
            matching = [v for v in live_variants
                        if v.size and (v.size.name or '').strip().casefold() in wanted]
            if not matching:
                size_mismatch.append(p.code or str(p.id))
            elif not any(qty(v) > 0 for v in matching):
                out_of_stock.append(p.code or str(p.id))
        elif not any(qty(v) > 0 for v in live_variants):
            out_of_stock.append(p.code or str(p.id))

    def sample(codes):
        head = "، ".join(codes[:5])
        return head + (f" ... (+{len(codes) - 5})" if len(codes) > 5 else "")

    lines = []
    if no_colors:
        lines.append(f"  • {len(no_colors)} منتج بلا أي لون: {sample(no_colors)}")
    if colors_without_sizes:
        lines.append(f"  • {len(colors_without_sizes)} منتج له ألوان بلا مقاسات: {sample(colors_without_sizes)}")
    if size_mismatch:
        lines.append(f"  • {len(size_mismatch)} منتج مقاساته الحيّة لا تشمل المقاس المطلوب: {sample(size_mismatch)}")
    if out_of_stock:
        detail = f"المقاس «{size_display}» فيها" if size_display else "كل مقاساتها"
        lines.append(f"  • {len(out_of_stock)} منتج {detail} بكمية متاحة صفر (نفدت): {sample(out_of_stock)}")
    if not lines:
        lines.append("  • كل الألوان أو المقاسات محذوفة (deleted_at) في المنتجات المطابقة")
    return lines


def _size_availability_report(db, size_name, catalog_id=None, catalog_name=None):
    """يشرح **بالضبط** لماذا لم يُطابق فلتر المقاس شيئاً، ويعيد (سبب، سطور تفصيل).

    الرسالة السابقة كانت واحدة لكل الحالات ("المقاس قد يكون موجوداً في قائمة
    المقاسات فقط") رغم أن الأسباب مختلفة جذرياً وحلولها مختلفة:
      1. لا يوجد مقاس بهذا الاسم في النظام أصلاً (خطأ إملائي أو مقاس محذوف).
      2. المقاس مُعرَّف لكنه لم يُضف داخل أي منتج.
      3. المقاس مضاف لكن كميته المتاحة صفر في كل مكان (نفد).
      4. المقاس متوفر بكمية — لكن في كتالوجات أخرى غير الكتالوج المختار.
      5. المقاس موجود داخل الكتالوج المختار لكن كميته فيه صفر.
    """
    wanted = (size_name or '').strip()
    if not wanted:
        return None, []

    # 1) هل الاسم موجود في جدول المقاسات أصلاً؟
    size_exists = (
        db.query(Size.id)
        .filter(Size.deleted_at.is_(None), Size.name.ilike(wanted))
        .first()
    )
    if not size_exists:
        similar = (
            db.query(Size.name)
            .filter(Size.deleted_at.is_(None), Size.name.ilike(f"%{wanted}%"))
            .limit(5).all()
        )
        lines = []
        if similar:
            lines.append("  • مقاسات مشابهة في النظام: " + "، ".join(s[0] for s in similar))
        return (f"لا يوجد مقاس باسم «{wanted}» في قائمة المقاسات (قد يكون الاسم مكتوباً بشكل مختلف "
                f"أو المقاس محذوف). راجع قائمة المقاسات وأعد الاختيار منها."), lines

    # 2) أين يُستخدم هذا المقاس فعلاً، وبأي كمية؟
    usage = (
        db.query(
            Catalog.id.label('catalog_id'),
            Catalog.name.label('catalog_name'),
            Product.code.label('product_code'),
            func.sum(ProductVariant.quantity_available).label('qty'),
        )
        .join(ProductColor, ProductColor.product_id == Product.id)
        .join(ProductVariant, ProductVariant.product_color_id == ProductColor.id)
        .join(Size, Size.id == ProductVariant.size_id)
        .outerjoin(Catalog, Catalog.id == Product.catalog_id)
        .filter(
            Product.deleted_at.is_(None),
            ProductColor.deleted_at.is_(None),
            ProductVariant.deleted_at.is_(None),
            Size.deleted_at.is_(None),
            Size.name.ilike(wanted),
        )
        .group_by(Catalog.id, Catalog.name, Product.code)
        .all()
    )

    if not usage:
        return (f"المقاس «{wanted}» مُعرَّف في قائمة المقاسات لكنه غير مضاف داخل أي منتج بعد. "
                f"أضِفه إلى منتج (لون + مقاس + كمية) ثم أعد التصدير."), []

    in_stock = [r for r in usage if (r.qty or 0) > 0]

    def catalogs_of(rows):
        names = []
        for r in rows:
            n = r.catalog_name or f"كتالوج #{r.catalog_id}"
            if n not in names:
                names.append(n)
        return names

    def fmt(names):
        head = "، ".join(names[:5])
        return head + (f" ... (+{len(names) - 5})" if len(names) > 5 else "")

    # --- بدون فلتر كتالوج: يبقى سبب واحد محتمل وهو نفاد الكمية ---
    if not catalog_id:
        if not in_stock:
            codes = [r.product_code for r in usage if r.product_code]
            return (f"المقاس «{wanted}» مضاف في {len(usage)} منتج لكن الكمية المتاحة فيها كلها صفر (نفدت). "
                    f"الكتالوج يعرض فقط ما هو متوفر للبيع، لذلك لا يوجد ما يُطبع."), \
                   [f"  • المنتجات النافدة بهذا المقاس: {fmt(codes)}"]
        return None, []

    # --- مع فلتر كتالوج: نفرّق بين "غير موجود في الكتالوج" و"موجود لكن نفد" ---
    label = catalog_name or f"#{catalog_id}"
    rows_here = [r for r in usage if r.catalog_id == catalog_id]
    elsewhere_in_stock = catalogs_of([r for r in in_stock if r.catalog_id != catalog_id])

    if not rows_here:
        lines = []
        if elsewhere_in_stock:
            lines.append(f"  • متوفر بكمية في الكتالوجات: {fmt(elsewhere_in_stock)}")
        else:
            lines.append("  • وهو غير متوفر بكمية في أي كتالوج آخر أيضاً (كل الكميات صفر)")
        return (f"المقاس «{wanted}» غير مضاف إلى أي منتج داخل الكتالوج «{label}». "
                f"اختر كتالوجاً يحتوي هذا المقاس، أو أضِف المقاس لمنتجات هذا الكتالوج."), lines

    if not [r for r in rows_here if (r.qty or 0) > 0]:
        codes = [r.product_code for r in rows_here if r.product_code]
        lines = [f"  • المنتجات التي فيها هذا المقاس داخل «{label}» وكميتها صفر: {fmt(codes)}"]
        if elsewhere_in_stock:
            lines.append(f"  • نفس المقاس متوفر بكمية في: {fmt(elsewhere_in_stock)}")
        return (f"المقاس «{wanted}» موجود داخل الكتالوج «{label}» في {len(rows_here)} منتج، "
                f"لكن الكمية المتاحة فيها صفر (نفدت). أعد تعبئة المخزون أو اختر مقاساً آخر."), lines

    return None, []


def _size_list_availability_report(db, size_name_list, catalog_id=None, catalog_name=None):
    """نسخة من `_size_availability_report` تدعم أكثر من مقاس معاً (اختيار متعدد):
    تشرح لكل مقاس مطلوب لم يُطابق شيئاً سبب فشله على حدة، ثم تجمع كل الأسباب."""
    size_name_list = [s for s in (size_name_list or []) if s and s.strip()]
    if not size_name_list:
        return None, []
    if len(size_name_list) == 1:
        return _size_availability_report(db, size_name_list[0], catalog_id=catalog_id, catalog_name=catalog_name)

    reasons = []
    all_lines = []
    for s in size_name_list:
        reason, lines = _size_availability_report(db, s, catalog_id=catalog_id, catalog_name=catalog_name)
        if reason:
            reasons.append(f"[{s}] {reason}")
            all_lines.extend(lines)
    if not reasons:
        return None, []
    return "\n".join(reasons), all_lines


def _pdf_export_failure_detail(*, stage, counts, filter_lines, extra_lines=None, reason_override=None):
    """رسالة تشخيص تحدّد **الخطوة** التي انقطعت عندها النتائج، بالأرقام.

    الرسالة العامة السابقة (\"لا توجد منتجات مطابقة\") كانت تتّهم آخر فلتر مهما
    كان السبب الحقيقي — مثلاً تقول \"المقاس غير موجود\" بينما الكتالوج المختار
    فارغ أصلاً.
    """
    marker = " ← ✗ هنا انقطعت النتائج"
    steps = [
        f"  1. كل المنتجات غير المحذوفة: {counts['total']}"
            + (marker if stage == 'total' else ''),
        f"  2. بعد فلتر الكتالوج: {counts['after_catalog']}"
            + (marker if stage == 'catalog' else ''),
        f"  3. بعد فلتر المقاس: {counts['after_size']}"
            + (marker if stage == 'size' else ''),
        f"  4. بعد فلاتر الاسم/المرجع: {counts['after_text']}"
            + (marker if stage == 'text' else ''),
        f"  5. المنتجات القابلة للرسم (لون + مقاس): {counts['renderable']}"
            + (marker if stage == 'render' else ''),
    ]
    reasons = {
        'total': "لا يوجد أي منتج غير محذوف في قاعدة البيانات.",
        'catalog': "الكتالوج المختار لا يحتوي على أي منتج غير محذوف. اختر كتالوجاً آخر.",
        'size': "لا يوجد أي منتج (ضمن الفلاتر الأخرى) فيه هذا المقاس. المقاس قد يكون موجوداً في قائمة المقاسات فقط دون أن يُضاف داخل أي منتج.",
        'text': "فلتر الاسم أو المرجع لم يطابق أي منتج.",
        'render': ("المنتجات موجودة فعلاً ومطابقة للفلاتر، لكن لا يوجد فيها ما يُطبع "
                   "(كرت الـ PDF يحتاج لوناً ومقاساً واحداً على الأقل بكمية متاحة أكبر من صفر)."),
    }

    parts = [
        "تعذّر إنشاء ملف PDF — لا يوجد ما يُرسَم.",
        "",
        "الفلاتر كما وصلت للخادم:",
        *filter_lines,
        "",
        "مسار التصفية خطوة بخطوة:",
        *steps,
        "",
        f"سبب التوقف: {reason_override or reasons[stage]}",
    ]
    if extra_lines:
        parts += ["", "التفصيل:", *extra_lines]
    return "\n".join(parts)


def _cleanup_old_temp_entries(root_dir: str, max_age_days: int = 7) -> None:
    """تنظيف تلقائي للملفات المؤقتة الأقدم من أسبوع لمنع امتلاء القرص."""
    import time as _t
    import shutil as _sh
    if not os.path.isdir(root_dir):
        return
    cutoff = _t.time() - (max_age_days * 86400)
    try:
        for name in os.listdir(root_dir):
            full = os.path.join(root_dir, name)
            try:
                if os.path.getmtime(full) < cutoff:
                    if os.path.isdir(full):
                        _sh.rmtree(full, ignore_errors=True)
                    else:
                        os.remove(full)
            except OSError:
                pass
    except OSError:
        pass


def _resolve_catalog_export_cards(
    db: Session,
    *,
    size_name: str = None,
    size_names: str = None,
    catalog_id: int = None,
    catalog_ids: str = None,
    product_name: str = None,
    product_ref: str = None,
):
    """استعلام وتجهيز قائمة كروت الكتالوج المتوفرة (مشتركة بين PDF والرابط والصور)."""
    clean_size_name = size_name.strip() if (size_name and isinstance(size_name, str)) else None

    size_name_list = []
    if size_names and isinstance(size_names, str):
        seen = set()
        for part in size_names.split(','):
            s = part.strip()
            key = s.casefold()
            if s and key not in seen:
                seen.add(key)
                size_name_list.append(s)
    if not size_name_list and clean_size_name:
        size_name_list = [clean_size_name]

    catalog_id_list = []
    if catalog_ids and isinstance(catalog_ids, str):
        seen_c = set()
        for part in catalog_ids.split(','):
            p_str = part.strip()
            if p_str.isdigit():
                cid = int(p_str)
                if cid not in seen_c:
                    seen_c.add(cid)
                    catalog_id_list.append(cid)
    if not catalog_id_list and catalog_id:
        catalog_id_list = [int(catalog_id)]

    base = db.query(Product).filter(Product.deleted_at == None)
    counts = {"total": None, "after_catalog": None, "after_size": None,
              "after_text": None, "renderable": 0}

    catalog_name = None
    if catalog_id_list:
        cat_rows = db.query(Catalog).filter(Catalog.id.in_(catalog_id_list)).all()
        catalog_name = "، ".join(r.name for r in cat_rows if r.name) or None

    first_catalog_id = catalog_id_list[0] if len(catalog_id_list) == 1 else None
    filter_lines = _describe_filters(catalog_name, first_catalog_id,
                                     "، ".join(size_name_list) if size_name_list else None,
                                     product_name, product_ref)

    def fail(stage, extra_lines=None, reason_override=None):
        raise HTTPException(status_code=404, detail=_pdf_export_failure_detail(
            stage=stage, counts=counts, filter_lines=filter_lines,
            extra_lines=extra_lines, reason_override=reason_override))

    query = base
    if catalog_id_list:
        query = query.filter(Product.catalog_id.in_(catalog_id_list))

    if size_name_list:
        matching_product_ids = (
            db.query(ProductColor.product_id)
            .join(ProductVariant, ProductVariant.product_color_id == ProductColor.id)
            .join(Size, Size.id == ProductVariant.size_id)
            .filter(
                ProductColor.deleted_at.is_(None),
                ProductVariant.deleted_at.is_(None),
                Size.deleted_at.is_(None),
                or_(*[Size.name.ilike(s) for s in size_name_list]),
                ProductVariant.quantity_available > 0
            )
            .distinct()
            .subquery()
        )
        query = query.filter(Product.id.in_(matching_product_ids))

    if product_name:
        query = query.filter(Product.name.icontains(product_name))
    if product_ref:
        query = query.filter(Product.reference == product_ref)

    query = query.options(
        selectinload(Product.colors)
        .selectinload(ProductColor.variants)
        .selectinload(ProductVariant.size)
    )
    products_data = query.all()

    if not products_data:
        counts["total"] = base.count()
        if counts["total"] == 0:
            fail("total")
        if catalog_id_list:
            counts["after_catalog"] = base.filter(Product.catalog_id.in_(catalog_id_list)).count()
            if counts["after_catalog"] == 0:
                fail("catalog")
        if size_name_list:
            counts["after_size"] = 0
            reason, extra = _size_list_availability_report(
                db, size_name_list, catalog_id=first_catalog_id, catalog_name=catalog_name)
            fail("size", extra_lines=extra or None, reason_override=reason)
        fail("text")

    cards = build_catalog_display_list(products_data, size_names=size_name_list)
    counts["renderable"] = len(cards)
    if not cards:
        matched = len(products_data)
        for key in ("after_catalog", "after_size", "after_text"):
            counts[key] = matched
        reason, extra = _size_list_availability_report(
            db, size_name_list, catalog_id=catalog_id, catalog_name=catalog_name)
        fail("render",
             extra_lines=_explain_unrenderable(products_data, size_name_list) + (extra or []),
             reason_override=reason)

    return products_data, cards, catalog_id_list, size_name_list


@router.get("/export-pdf")
def export_products_pdf(
    size_name: str = Query(None),
    size_names: str = Query(None, description="أسماء مقاسات متعددة مفصولة بفاصلة، لاختيار أكثر من مقاس معاً"),
    catalog_id: int = Query(None),
    catalog_ids: str = Query(None, description="معرّفات كتالوجات متعددة مفصولة بفاصلة، لاختيار أكثر من كتالوج معاً"),
    product_name: str = Query(None),
    product_ref: str = Query(None),
    compact: bool = Query(False, description="نسخة خفيفة (6 كروت/صفحة وحجم أصغر)"),
    db: Session = Depends(get_db),
    current_user = Depends(RoleChecker([1, 2, 3]))
):
    products_data, cards, catalog_id_list, size_name_list = _resolve_catalog_export_cards(
        db,
        size_name=size_name,
        size_names=size_names,
        catalog_id=catalog_id,
        catalog_ids=catalog_ids,
        product_name=product_name,
        product_ref=product_ref,
    )

    try:
        buffer = io.BytesIO()
        generate_catalog_pdf(
            products_data, buffer, size_names=size_name_list,
            display_list=cards, compact=compact
        )
        buffer.seek(0)
        create_system_audit_log(
            db=db,
            user_id=current_user.id,
            action_target="report",
            target_id=0,
            action_type="export_pdf",
            details={"type": "catalog", "catalog_ids": catalog_id_list,
                     "size_names": size_name_list, "cards": len(cards), "compact": compact}
        )

        return StreamingResponse(
            buffer,
            media_type="application/pdf",
            headers={"Content-Disposition": "attachment; filename=BELLAGIO_Catalog.pdf",
                     "Cache-Control": "no-store"}
        )
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=(
            "فشل توليد ملف الـ PDF أثناء الرسم (المنتجات وُجدت والفلاتر صحيحة).\n"
            f"نوع الخطأ: {type(e).__name__}\n"
            f"الرسالة: {e}\n"
            f"عدد الكروت التي كانت ستُرسم: {len(cards)}"
        ))


@router.post("/export-pdf-link")
def export_products_pdf_link(
    size_name: str = Query(None),
    size_names: str = Query(None),
    catalog_id: int = Query(None),
    catalog_ids: str = Query(None),
    product_name: str = Query(None),
    product_ref: str = Query(None),
    compact: bool = Query(False),
    db: Session = Depends(get_db),
    current_user = Depends(RoleChecker([1, 2, 3]))
):
    """توليد ملف PDF وحفظه برابط مباشر قصير (/p/<token>.pdf) لنسخه وإرساله للزبون."""
    products_data, cards, catalog_id_list, size_name_list = _resolve_catalog_export_cards(
        db,
        size_name=size_name,
        size_names=size_names,
        catalog_id=catalog_id,
        catalog_ids=catalog_ids,
        product_name=product_name,
        product_ref=product_ref,
    )

    shared_dir = os.path.join("static", "temp", "shared_pdfs")
    os.makedirs(shared_dir, exist_ok=True)
    _cleanup_old_temp_entries(shared_dir, max_age_days=7)

    token = uuid.uuid4().hex[:10]
    out_path = os.path.join(shared_dir, f"{token}.pdf")
    try:
        generate_catalog_pdf(
            products_data, out_path, size_names=size_name_list,
            display_list=cards, compact=compact
        )
        size_bytes = os.path.getsize(out_path)
        # نجهّز صور العرض مسبقاً ليفتح الرابط فوراً عند الزبون
        try:
            ensure_page_images(token)
        except Exception:
            traceback.print_exc()
        create_system_audit_log(
            db=db,
            user_id=current_user.id,
            action_target="report",
            target_id=0,
            action_type="export_pdf",
            details={"type": "catalog_link", "catalog_ids": catalog_id_list,
                     "size_names": size_name_list, "cards": len(cards), "compact": compact}
        )
        return {
            "token": token,
            "url": f"/p/{token}.pdf",
            "size_bytes": size_bytes,
            "cards_count": len(cards),
            "compact": compact,
        }
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"فشل تجهيز رابط الـ PDF: {e}")


@router.post("/export-images")
def export_products_images(
    size_name: str = Query(None),
    size_names: str = Query(None),
    catalog_id: int = Query(None),
    catalog_ids: str = Query(None),
    product_name: str = Query(None),
    product_ref: str = Query(None),
    compact: bool = Query(False),
    db: Session = Depends(get_db),
    current_user = Depends(RoleChecker([1, 2, 3]))
):
    """توليد صفحات الكتالوج كصور JPEG جاهزة للمشاركة مباشرة في Meta / واتساب / ماسنجر / إنستغرام."""
    products_data, cards, catalog_id_list, size_name_list = _resolve_catalog_export_cards(
        db,
        size_name=size_name,
        size_names=size_names,
        catalog_id=catalog_id,
        catalog_ids=catalog_ids,
        product_name=product_name,
        product_ref=product_ref,
    )

    shared_root = os.path.join("static", "temp", "shared_catalogs")
    os.makedirs(shared_root, exist_ok=True)
    _cleanup_old_temp_entries(shared_root, max_age_days=7)

    token = uuid.uuid4().hex[:10]
    out_dir = os.path.join(shared_root, token)
    try:
        filenames = generate_catalog_images(cards, out_dir, compact=compact)
        pages = [f"/static/temp/shared_catalogs/{token}/{fn}" for fn in filenames]
        create_system_audit_log(
            db=db,
            user_id=current_user.id,
            action_target="report",
            target_id=0,
            action_type="export_pdf",
            details={"type": "catalog_images", "catalog_ids": catalog_id_list,
                     "size_names": size_name_list, "cards": len(cards), "pages": len(pages), "compact": compact}
        )
        return {
            "token": token,
            "pages": pages,
            "count": len(pages),
            "cards_count": len(cards),
            "compact": compact,
        }
    except Exception as e:
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=f"فشل توليد صور الكتالوج: {e}")


@router.get("/variant/{variant_id}")
def export_single_qr(
    variant_id: int,
     db: Session = Depends(get_db),
     current_user = Depends(RoleChecker([1, 2, 3]))
     ):
    """تصدير ملصق QR لمقاس معين (Single Variant)"""
    try:
        # استدعاء الخدمة المعدلة التي تعالج اللغة العربية داخلياً
        pdf_buffer = QRGeneratorService.get_variant_qr_pdf(db, variant_id)
        
        if not pdf_buffer:
            raise HTTPException(
                status_code=404, 
                detail=f"المقاس ذو الرقم {variant_id} غير موجود أو تم حذفه."
            )
            
        return StreamingResponse(
            pdf_buffer, 
            media_type="application/pdf", 
            headers={"Content-Disposition": f"attachment; filename=qr_variant_{variant_id}.pdf"}
        )
    except Exception as e:
        # تسجيل الخطأ داخلياً (Logger) يفضل هنا
        print(f"Error generating single QR: {str(e)}")
        raise HTTPException(status_code=500, detail="فشل في توليد ملف الـ QR.")

@router.get("/product/{product_id}")
def export_product_qrs(
    product_id: int,
     db: Session = Depends(get_db),
     current_user = Depends(RoleChecker([1, 2, 3]))
     ):
    """تصدير ملصقات QR لجميع مقاسات منتج معين (Full Product)"""
    try:
        pdf_buffer = QRGeneratorService.get_product_all_qrs_pdf(db, product_id)
        
        if not pdf_buffer:
            raise HTTPException(
                status_code=404, 
                detail="لا توجد بيانات مقاسات لهذا المنتج أو المنتج غير موجود."
            )

        create_system_audit_log(
         db=db,
         user_id=current_user.id, # ستحتاج لإضافة current_user كـ Depends في هذه الدالة
         action_target="report",
         target_id=0,
         action_type="export_pdf",
         details={"type": "catalog"}
        )     
            
        return StreamingResponse(
            pdf_buffer, 
            media_type="application/pdf", 
            headers={"Content-Disposition": f"attachment; filename=product_{product_id}_qrs.pdf"}
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail="خطأ في استخراج رموز المنتج.")

@router.get("/all")
def export_all_active_qrs(
    db: Session = Depends(get_db),
    current_user = Depends(RoleChecker([1, 2, 3]))
    ):
    """تصدير ملصقات QR لجميع المنتجات النشطة في المخزون"""
    try:
        pdf_buffer = QRGeneratorService.get_all_active_qrs_pdf(db)
        
        if not pdf_buffer:
            raise HTTPException(
                status_code=404, 
                detail="المخزون فارغ حالياً، لا توجد رموز لتصديرها."
            )

        create_system_audit_log(
            db=db,
            user_id=current_user.id, # ستحتاج لإضافة current_user كـ Depends في هذه الدالة
            action_target="report",
            target_id=0,
            action_type="export_pdf",
            details={"type": "catalog"}
        )    
            
        return StreamingResponse(
            pdf_buffer, 
            media_type="application/pdf", 
            headers={"Content-Disposition": "attachment; filename=all_active_qrs.pdf"}
        )
    except Exception as e:
        raise HTTPException(status_code=500, detail="فشل في تصدير الرموز الكلية.")


async def refresh_dashboard_ws():
    # نتخطى العمل كلياً إن لم يوجد متصل، ونحسب خارج حلقة الأحداث إن وُجد
    # (الحساب 5 استعلامات ~70 مللي كان يُجمّد الخادم بعد كل تعديل منتج)
    if not manager.has_connections:
        return

    from app.core.database import SessionLocal
    from fastapi.concurrency import run_in_threadpool

    def _compute():
        db = SessionLocal()
        try:
            return get_inventory_dashboard_stats(db)
        finally:
            db.close()

    try:
        stats = await run_in_threadpool(_compute)
        await manager.broadcast(stats)
    except Exception as e:
        print(f"WS refresh error: {e}")


@router.get("/{product_id}/details")
def get_product_full_details(
    product_id: int,
    db: Session = Depends(get_db),
    current_user = Depends(RoleChecker([1, 2, 3])) # الصلاحيات المناسبة
):
    """
    جلب كافة معلومات المنتج التفصيلية:
    - البيانات الأساسية والمالية.
    - معلومات الكتالوج.
    - الألوان المرتبطة وصورها.
    - المقاسات لكل لون مع الكميات والـ QR Code.
    """
    
    # استخدام Eager Loading لتحميل كافة المستويات في استعلام واحد كفؤ
    product = db.query(Product).filter(
        Product.id == product_id, 
        Product.deleted_at == None
    ).options(
        joinedload(Product.catalog), # جلب اسم الكتالوج
        selectinload(Product.colors) # جلب الألوان
            .selectinload(ProductColor.variants) # جلب المقاسات داخل الألوان
            .joinedload(ProductVariant.size) # جلب اسم المقاس
    ).first()

    if not product:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND, 
            detail="المنتج غير موجود أو تم حذفه مسبقاً."
        )

    # تجهيز مصفوفة الألوان مع تصفية المحذوف منها
    processed_colors = []
    for color in product.colors:
        if color.deleted_at is not None:
            continue
            
        processed_variants = []
        for variant in color.variants:
            if variant.deleted_at is not None:
                continue
            
            processed_variants.append({
                "id": variant.id,
                "size_id": variant.size_id,
                "size_name": variant.size.name if variant.size else "N/A",
                "quantity_available": variant.quantity_available,
                "qr_code": variant.qr_code,
                "variant_sku": variant.variant_sku
            })
            
        processed_colors.append({
            "id": color.id,
            "color_name": color.color_name,
            "color_image": color.color_image,
            "variants": processed_variants
        })

    # إرجاع البيانات النهائية متوافقة مع الـ Schema
    return {
        "id": product.id,
        "name": product.name,
        "code": product.code,
        "description": product.description,
        "catalog_id": product.catalog_id,
        "catalog_name": product.catalog.name if product.catalog else None,
        "main_image": product.main_image,
        "selling_price": product.selling_price or 0.0,
        "cost_price": product.cost_price or 0.0,
        "min_stock_threshold": product.min_stock_threshold or 0,
        "total_available": product.total_available or 0,
        "total_reserved": product.total_reserved or 0,
        "total_sold": product.total_sold or 0,
        "show_in_store": bool(getattr(product, "show_in_store", True)),
        "faqs": product.faqs if isinstance(getattr(product, "faqs", None), list) else [],
        "colors": processed_colors
    }


@router.patch("/{product_id}/toggle-store-visibility", summary="إظهار أو إخفاء منتج في المتجر الإلكتروني")
def toggle_product_store_visibility(
    product_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker([1, 2])),
):
    product = db.query(Product).filter(Product.id == product_id, Product.deleted_at.is_(None)).first()
    if not product:
        raise HTTPException(status_code=404, detail="المنتج غير موجود")
    product.show_in_store = not bool(getattr(product, "show_in_store", True))
    db.commit()
    db.refresh(product)
    return {
        "id": product.id,
        "name": product.name,
        "show_in_store": bool(product.show_in_store),
        "message": "تم إظهار المنتج في المتجر الإلكتروني" if product.show_in_store else "تم إخفاء المنتج من المتجر الإلكتروني",
    }


@router.get("/{product_id}/faqs", summary="جلب الأسئلة الشائعة للمنتج")
def get_product_faqs(
    product_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker([1, 2, 3])),
):
    product = db.query(Product).filter(Product.id == product_id, Product.deleted_at.is_(None)).first()
    if not product:
        raise HTTPException(status_code=404, detail="المنتج غير موجود")
    faqs = product.faqs if isinstance(product.faqs, list) else []
    return {"product_id": product.id, "faqs": faqs}


@router.put("/{product_id}/faqs", summary="حفظ الأسئلة الشائعة للمنتج")
def update_product_faqs(
    product_id: int,
    payload: dict = Body(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker([1, 2])),
):
    product = db.query(Product).filter(Product.id == product_id, Product.deleted_at.is_(None)).first()
    if not product:
        raise HTTPException(status_code=404, detail="المنتج غير موجود")
    raw_faqs = payload.get("faqs") if isinstance(payload, dict) else []
    cleaned = []
    if isinstance(raw_faqs, list):
        for idx, item in enumerate(raw_faqs[:30]):
            if not isinstance(item, dict):
                continue
            q = str(item.get("question") or "").strip()
            a = str(item.get("answer") or "").strip()
            if not q or not a:
                continue
            cleaned.append({
                "id": str(item.get("id") or f"faq-{idx + 1}"),
                "question": q[:300],
                "answer": a[:1000],
            })
    product.faqs = cleaned
    db.commit()
    db.refresh(product)
    return {"product_id": product.id, "faqs": cleaned, "message": "تم حفظ الأسئلة الشائعة بنجاح"}