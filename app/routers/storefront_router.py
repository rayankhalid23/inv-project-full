"""
راوتر المتجر الإلكتروني وإعدادات الهوية والإشعارات لبيلاجو (Single-Store, Isolated).
لا يمس أي راوتر قديم؛ يعمل بشكل معزول تماماً فوق جداول المتجر الإلكتروني والمخزون.
"""
from __future__ import annotations

import os
import io
import re
import uuid
import hashlib
import logging
import threading
from decimal import Decimal
from datetime import datetime, timedelta
from typing import Optional, List, Any, Dict

from PIL import Image
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Request, Body
from sqlalchemy.orm import Session, joinedload

from app.core.database import get_db
from app.core.deps import get_current_user, RoleChecker
from app.core.media import media_dir, build_media_path, normalize_media_path, ensure_media_dirs
from app.crud.inventory_sync import sync_product_metrics
from app.models.inventory import Catalog, Product, ProductColor, ProductVariant
from app.models.order import Order, OrderItem
from app.models.user import User
from app.models.storefront import (
    StoreProfile,
    StorefrontConfig,
    StorefrontMedia,
    StorefrontPwaHandoff,
    PushSubscription,
    StorefrontCustomerPushSubscription,
)
from app.services.notification_service import create_store_notification, broadcast_live_event_sync
from app.services.push_notification_service import (
    get_vapid_public_key,
    notify_staff_new_storefront_order,
    send_single_push,
)

logger = logging.getLogger(__name__)
router = APIRouter()


def _get_or_create_store_profile(db: Session) -> StoreProfile:
    profile = db.query(StoreProfile).first()
    if not profile:
        profile = StoreProfile(
            id=1,
            store_name="بيلاجو",
            store_slug="bellagio",
            store_tagline="أرقى الأزياء والمنتجات",
            store_category="ملابس وأزياء",
            primary_color="#800000",
            is_storefront_enabled=True,
        )
        db.add(profile)
        db.commit()
        db.refresh(profile)
    return profile


def _get_or_create_storefront_config(db: Session, profile: Optional[StoreProfile] = None) -> StorefrontConfig:
    cfg = db.query(StorefrontConfig).first()
    if not cfg:
        prof = profile or _get_or_create_store_profile(db)
        cfg = StorefrontConfig(
            store_id=1,
            store_category=prof.store_category or "ملابس وأزياء",
            primary_color=prof.primary_color or "#800000",
            font_family="Tajawal",
            delivery_fee=Decimal("10.00"),
            show_filters=True,
        )
        db.add(cfg)
        db.commit()
        db.refresh(cfg)
    return cfg


def _normalize_phone_digits(phone: str) -> str:
    digits = re.sub(r"\D+", "", str(phone or ""))
    if digits.startswith("218"):
        digits = "0" + digits[3:]
    return digits


def _phones_match(phone_a: str, phone_b: str) -> bool:
    da = _normalize_phone_digits(phone_a)
    db_digits = _normalize_phone_digits(phone_b)
    if not da or not db_digits:
        return False
    return da[-7:] == db_digits[-7:]


def _save_storefront_image_file(
    db: Session,
    upload: UploadFile,
    category: str = "storefront",
    max_width: int = 1600,
) -> str:
    ensure_media_dirs()
    raw = upload.file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="الملف المرفوع فارغ")
    if len(raw) > 12 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="حجم الصورة يتجاوز الحد المسموح (12 ميجابايت)")

    try:
        img = Image.open(io.BytesIO(raw))
        if img.mode not in ("RGB", "RGBA"):
            img = img.convert("RGBA" if "A" in img.getbands() else "RGB")
        if img.width > max_width:
            ratio = max_width / float(img.width)
            img = img.resize((max_width, max(1, int(img.height * ratio))), Image.Resampling.LANCZOS)
        out_buf = io.BytesIO()
        img.save(out_buf, format="WEBP", quality=85, method=4)
        final_bytes = out_buf.getvalue()
        content_type = "image/webp"
        ext = "webp"
    except Exception:
        final_bytes = raw
        content_type = upload.content_type or "image/jpeg"
        ext = (os.path.splitext(upload.filename or "")[1].lstrip(".") or "jpg").lower()

    media_cat = "logo" if category == "logos" else "storefront"
    folder_name = "logos" if media_cat == "logo" else "storefront"
    filename = f"{folder_name}_{uuid.uuid4().hex[:16]}.{ext}"
    disk_dir = media_dir(media_cat)
    os.makedirs(disk_dir, exist_ok=True)
    disk_path = os.path.join(disk_dir, filename)
    with open(disk_path, "wb") as fh:
        fh.write(final_bytes)

    try:
        db.add(
            StorefrontMedia(
                category=folder_name,
                filename=filename,
                content_type=content_type,
                size_bytes=len(final_bytes),
                data=final_bytes,
            )
        )
        db.commit()
    except Exception as exc:
        db.rollback()
        logger.warning(f"StorefrontMedia DB backup skipped: {exc}")

    return build_media_path(media_cat, filename)


def _serialize_store_profile(profile: StoreProfile, cfg: Optional[StorefrontConfig] = None) -> dict:
    extras = profile.store_theme if isinstance(profile.store_theme, dict) else {}
    return {
        "id": profile.id,
        "store_name": profile.store_name or "بيلاجو",
        "store_slug": profile.store_slug or "bellagio",
        "store_tagline": profile.store_tagline or "",
        "store_category": profile.store_category or "ملابس وأزياء",
        "primary_color": profile.primary_color or "#800000",
        "logo_url": normalize_media_path(profile.logo_url),
        "phone_primary": profile.phone_primary or "",
        "phone_secondary": profile.phone_secondary or "",
        "address": profile.address or "",
        "invoice_policy": profile.invoice_policy or "",
        "show_prices_in_catalog": bool(profile.show_prices_in_catalog),
        "is_storefront_enabled": bool(profile.is_storefront_enabled),
        "is_customization_completed": bool(profile.is_customization_completed),
        "phones": extras.get("phones") or [],
        "branches": extras.get("branches") or [],
        "socials": extras.get("socials") or [],
        "whatsapp_number": extras.get("whatsapp_number") or "",
        "working_hours": extras.get("working_hours") or "",
        "order_success_message": extras.get("order_success_message") or "",
        "delivery_fee": float(cfg.delivery_fee) if cfg and cfg.delivery_fee is not None else 10.0,
    }


def _serialize_storefront_config(profile: StoreProfile, cfg: StorefrontConfig) -> dict:
    theme = dict(cfg.theme_json) if isinstance(cfg.theme_json, dict) else {}
    extras = profile.store_theme if isinstance(profile.store_theme, dict) else {}
    return {
        "store_id": 1,
        "store_name": profile.store_name or "بيلاجو",
        "store_slug": profile.store_slug or "bellagio",
        "store_tagline": profile.store_tagline or "",
        "store_category": cfg.store_category or profile.store_category or "ملابس وأزياء",
        "primary_color": cfg.primary_color or profile.primary_color or "#800000",
        "font_family": cfg.font_family or "Tajawal",
        "logo_url": normalize_media_path(profile.logo_url),
        "is_storefront_enabled": bool(profile.is_storefront_enabled),
        "is_customization_completed": bool(cfg.is_customization_completed or profile.is_customization_completed),
        "header_template": int(cfg.header_template or 1),
        "hero_template": int(cfg.hero_template or 1),
        "products_template": int(cfg.products_template or 1),
        "product_details_template": int(cfg.product_details_template or 1),
        "footer_template": int(cfg.footer_template or 1),
        "delivery_fee": float(cfg.delivery_fee if cfg.delivery_fee is not None else 10),
        "show_filters": bool(cfg.show_filters),
        "show_prices_in_catalog": bool(profile.show_prices_in_catalog),
        "theme_version": int(cfg.theme_version or 1),
        "store_theme": theme,
        "theme_json": theme,
        "phones": extras.get("phones") or [],
        "branches": extras.get("branches") or [],
        "socials": extras.get("socials") or [],
        "whatsapp_number": extras.get("whatsapp_number") or "",
        "working_hours": extras.get("working_hours") or "",
        "invoice_policy": profile.invoice_policy or "",
        "order_success_message": extras.get("order_success_message") or "",
    }


# =============================================================================
# 1. إعدادات المتجر الأساسية (محمية للمدير والمشرف)
# =============================================================================

@router.get("/store-settings")
def get_store_settings(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    profile = _get_or_create_store_profile(db)
    cfg = _get_or_create_storefront_config(db, profile)
    return {"store": _serialize_store_profile(profile, cfg)}


@router.put("/store-settings")
def update_store_settings(
    payload: dict = Body(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker([1, 2])),
):
    profile = _get_or_create_store_profile(db)
    cfg = _get_or_create_storefront_config(db, profile)

    if "store_name" in payload and str(payload["store_name"]).strip():
        profile.store_name = str(payload["store_name"]).strip()[:255]
    if "store_slug" in payload and str(payload["store_slug"]).strip():
        clean_slug = re.sub(r"[^a-z0-9\-]+", "", str(payload["store_slug"]).strip().lower())
        if clean_slug:
            profile.store_slug = clean_slug[:80]
    if "store_tagline" in payload:
        profile.store_tagline = str(payload["store_tagline"] or "").strip()[:255]
    if "store_category" in payload:
        profile.store_category = str(payload["store_category"] or "").strip()[:100]
        cfg.store_category = profile.store_category
    if "primary_color" in payload and payload["primary_color"]:
        profile.primary_color = str(payload["primary_color"]).strip()[:20]
        cfg.primary_color = profile.primary_color
    if "is_storefront_enabled" in payload:
        profile.is_storefront_enabled = bool(payload["is_storefront_enabled"])
    if "show_prices_in_catalog" in payload:
        profile.show_prices_in_catalog = bool(payload["show_prices_in_catalog"])
    if "invoice_policy" in payload:
        profile.invoice_policy = str(payload["invoice_policy"] or "").strip()
    if "phone_primary" in payload:
        profile.phone_primary = str(payload["phone_primary"] or "").strip()[:30]
    if "phone_secondary" in payload:
        profile.phone_secondary = str(payload["phone_secondary"] or "").strip()[:30]
    if "address" in payload:
        profile.address = str(payload["address"] or "").strip()[:500]
    if payload.get("clear_logo"):
        profile.logo_url = None
    if "delivery_fee" in payload and payload["delivery_fee"] is not None:
        try:
            cfg.delivery_fee = Decimal(str(max(0.0, float(payload["delivery_fee"]))))
        except Exception:
            pass

    extras = dict(profile.store_theme) if isinstance(profile.store_theme, dict) else {}
    for key in ("phones", "branches", "socials", "whatsapp_number", "working_hours", "order_success_message"):
        if key in payload:
            extras[key] = payload[key]
    # مزامنة الهاتف الأول والثاني من مصفوفة phones
    if isinstance(extras.get("phones"), list) and extras["phones"]:
        nums = [str(p.get("number") or "").strip() for p in extras["phones"] if isinstance(p, dict) and str(p.get("number") or "").strip()]
        if nums:
            profile.phone_primary = nums[0][:30]
            profile.phone_secondary = nums[1][:30] if len(nums) > 1 else ""
    if isinstance(extras.get("branches"), list) and extras["branches"]:
        addrs = [str(b.get("address") or b.get("name") or "").strip() for b in extras["branches"] if isinstance(b, dict)]
        addrs = [a for a in addrs if a]
        if addrs:
            profile.address = "\n".join(addrs[:5])[:500]

    profile.store_theme = extras
    db.commit()
    db.refresh(profile)
    db.refresh(cfg)
    return {"store": _serialize_store_profile(profile, cfg), "message": "تم حفظ إعدادات المتجر بنجاح"}


@router.post("/store-settings/logo")
def upload_store_logo(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker([1, 2])),
):
    profile = _get_or_create_store_profile(db)
    logo_path = _save_storefront_image_file(db, file, category="logos", max_width=600)
    profile.logo_url = logo_path
    db.commit()
    db.refresh(profile)
    return {"logo_url": logo_path, "message": "تم رفع شعار المتجر بنجاح"}


# =============================================================================
# 2. مُخصّص تصميم المتجر الإلكتروني (Builder Config)
# =============================================================================

@router.get("/storefront/my-config")
def get_my_storefront_config(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    profile = _get_or_create_store_profile(db)
    cfg = _get_or_create_storefront_config(db, profile)
    return _serialize_storefront_config(profile, cfg)


@router.put("/storefront/my-config")
def update_my_storefront_config(
    payload: dict = Body(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker([1, 2])),
):
    profile = _get_or_create_store_profile(db)
    cfg = _get_or_create_storefront_config(db, profile)

    theme_in = payload.get("store_theme") or payload.get("theme_json") or payload.get("config")
    if isinstance(theme_in, dict):
        cfg.theme_json = theme_in
        if theme_in.get("primaryColor"):
            cfg.primary_color = str(theme_in["primaryColor"])[:20]
            profile.primary_color = cfg.primary_color
        if theme_in.get("fontFamily"):
            cfg.font_family = str(theme_in["fontFamily"])[:80]
        if theme_in.get("storeName"):
            profile.store_name = str(theme_in["storeName"]).strip()[:255]
        if isinstance(theme_in.get("header"), dict) and theme_in["header"].get("template"):
            cfg.header_template = int(theme_in["header"]["template"])
        if isinstance(theme_in.get("hero"), dict) and theme_in["hero"].get("template"):
            cfg.hero_template = int(theme_in["hero"]["template"])
        if isinstance(theme_in.get("products"), dict) and theme_in["products"].get("template"):
            cfg.products_template = int(theme_in["products"]["template"])
        if isinstance(theme_in.get("productDetails"), dict) and theme_in["productDetails"].get("template"):
            cfg.product_details_template = int(theme_in["productDetails"]["template"])
        if isinstance(theme_in.get("footer"), dict) and theme_in["footer"].get("template"):
            cfg.footer_template = int(theme_in["footer"]["template"])
        if theme_in.get("deliveryFee") is not None:
            try:
                cfg.delivery_fee = Decimal(str(max(0.0, float(theme_in["deliveryFee"]))))
            except Exception:
                pass
        if "showFilters" in theme_in:
            cfg.show_filters = bool(theme_in["showFilters"])

    for col in ("primary_color", "font_family", "store_category"):
        if payload.get(col):
            setattr(cfg, col, str(payload[col])[:100])
    if payload.get("primary_color"):
        profile.primary_color = str(payload["primary_color"])[:20]
    if payload.get("store_name"):
        profile.store_name = str(payload["store_name"]).strip()[:255]
    if "is_storefront_enabled" in payload:
        profile.is_storefront_enabled = bool(payload["is_storefront_enabled"])
    if payload.get("delivery_fee") is not None:
        try:
            cfg.delivery_fee = Decimal(str(max(0.0, float(payload["delivery_fee"]))))
        except Exception:
            pass
    if "show_filters" in payload:
        cfg.show_filters = bool(payload["show_filters"])
    if payload.get("is_customization_completed"):
        cfg.is_customization_completed = True
        profile.is_customization_completed = True
        now = datetime.utcnow()
        cfg.customization_completed_at = now
        profile.customization_completed_at = now

    cfg.theme_version = int(cfg.theme_version or 1) + 1
    db.commit()
    db.refresh(profile)
    db.refresh(cfg)
    return _serialize_storefront_config(profile, cfg)


@router.post("/storefront/upload-image")
def upload_storefront_image(
    file: UploadFile = File(...),
    kind: str = Form("hero"),
    db: Session = Depends(get_db),
    current_user: User = Depends(RoleChecker([1, 2])),
):
    cat = "logos" if kind == "logo" else "storefront"
    max_w = 600 if kind == "logo" else 1600
    url = _save_storefront_image_file(db, file, category=cat, max_width=max_w)
    if kind == "logo":
        profile = _get_or_create_store_profile(db)
        profile.logo_url = url
        db.commit()
    return {"url": url, "image_url": url, "kind": kind}


# =============================================================================
# 3. واجهة المتجر الإلكتروني العامة للزبائن (بدون تسجيل دخول)
# =============================================================================

@router.get("/storefront/public/{store_identifier}")
def get_public_storefront(
    store_identifier: str,
    db: Session = Depends(get_db),
):
    profile = _get_or_create_store_profile(db)
    if not profile.is_storefront_enabled:
        raise HTTPException(status_code=404, detail="المتجر الإلكتروني مغلق مؤقتاً")

    cfg = _get_or_create_storefront_config(db, profile)

    visible_catalogs = (
        db.query(Catalog)
        .filter(
            Catalog.deleted_at.is_(None),
            Catalog.is_active.is_(True),
            Catalog.show_in_store.is_(True),
        )
        .order_by(Catalog.name.asc())
        .all()
    )
    visible_catalog_ids = [c.id for c in visible_catalogs]

    products_out = []
    if visible_catalog_ids:
        products = (
            db.query(Product)
            .options(
                joinedload(Product.catalog),
                joinedload(Product.colors).joinedload(ProductColor.variants).joinedload(ProductVariant.size),
            )
            .filter(
                Product.deleted_at.is_(None),
                Product.show_in_store.is_(True),
                Product.catalog_id.in_(visible_catalog_ids),
            )
            .order_by(Product.id.desc())
            .all()
        )
        for p in products:
            colors_out = []
            total_avail = 0
            for c in p.colors:
                if c.deleted_at is not None:
                    continue
                variants_out = []
                for v in c.variants:
                    if v.deleted_at is not None:
                        continue
                    qty = max(0, int(v.quantity_available or 0))
                    total_avail += qty
                    variants_out.append({
                        "id": v.id,
                        "size_id": v.size_id,
                        "size_name": v.size.name if v.size else "موحد",
                        "quantity_available": qty,
                        "variant_sku": v.variant_sku,
                    })
                if variants_out:
                    colors_out.append({
                        "id": c.id,
                        "color_name": c.color_name,
                        "color_image": normalize_media_path(c.color_image),
                        "variants": variants_out,
                    })
            if not colors_out:
                continue
            products_out.append({
                "id": p.id,
                "catalog_id": p.catalog_id,
                "catalog_name": p.catalog.name if p.catalog else "",
                "name": p.name,
                "code": p.code,
                "description": p.description or "",
                "main_image": normalize_media_path(p.main_image),
                "selling_price": float(p.selling_price or 0),
                "total_available": total_avail,
                "faqs": p.faqs if isinstance(p.faqs, list) else [],
                "colors": colors_out,
            })

    catalogs_out = [
        {"id": c.id, "name": c.name}
        for c in visible_catalogs
        if any(p["catalog_id"] == c.id for p in products_out)
    ]

    return {
        "store": _serialize_store_profile(profile, cfg),
        "storefront_config": _serialize_storefront_config(profile, cfg),
        "catalogs": catalogs_out,
        "products": products_out,
    }


@router.post("/storefront/public/{store_identifier}/orders")
def create_public_storefront_order(
    store_identifier: str,
    payload: dict = Body(...),
    db: Session = Depends(get_db),
):
    profile = _get_or_create_store_profile(db)
    if not profile.is_storefront_enabled:
        raise HTTPException(status_code=403, detail="المتجر الإلكتروني مغلق حالياً")

    cfg = _get_or_create_storefront_config(db, profile)

    # 1. حماية منع التكرار (Idempotency)
    idem_key = str(payload.get("idempotency_key") or "").strip()[:64] or None
    if idem_key:
        existing = db.query(Order).filter(Order.idempotency_key == idem_key).first()
        if existing:
            return {
                "order_id": existing.id,
                "status": existing.status,
                "total_price": float(existing.total_price or 0),
                "delivery_fee": float(existing.delivery_fee or 0),
                "duplicate": True,
                "message": "تم استلام طلبك بنجاح",
            }

    customer_name = str(payload.get("customer_name") or "").strip()
    if len(customer_name) < 2:
        raise HTTPException(status_code=422, detail="يرجى إدخال اسم الزبون بشكل صحيح")

    raw_phones = payload.get("customer_phones")
    if isinstance(raw_phones, str):
        phones = [raw_phones.strip()] if raw_phones.strip() else []
    elif isinstance(raw_phones, list):
        phones = [str(p).strip() for p in raw_phones if str(p or "").strip()]
    else:
        phones = []
    if not phones and payload.get("customer_phone"):
        phones = [str(payload["customer_phone"]).strip()]
    if not phones:
        raise HTTPException(status_code=422, detail="يرجى إدخال رقم هاتف صحيح للتواصل")

    city = str(payload.get("customer_city") or payload.get("city") or "").strip()[:100]
    area = str(payload.get("customer_area") or payload.get("area") or "").strip()[:255]
    raw_address = str(payload.get("address") or "").strip()
    full_address = raw_address or " - ".join([x for x in (city, area) if x])
    if not full_address:
        raise HTTPException(status_code=422, detail="يرجى إدخال عنوان التوصيل")

    items_in = payload.get("items") or []
    if not isinstance(items_in, list) or not items_in:
        raise HTTPException(status_code=422, detail="سلة المشتريات فارغة")

    # 2. التحقق من المخزون وحجزه ذرياً
    resolved_items = []
    subtotal = Decimal("0.00")
    affected_product_ids = set()

    for entry in items_in:
        vid = entry.get("variant_id")
        qty = int(entry.get("quantity") or 0)
        if not vid or qty <= 0:
            raise HTTPException(status_code=422, detail="بيانات المنتج أو الكمية غير صالحة")
        variant = (
            db.query(ProductVariant)
            .options(joinedload(ProductVariant.color).joinedload(ProductColor.product))
            .filter(ProductVariant.id == int(vid), ProductVariant.deleted_at.is_(None))
            .first()
        )
        if not variant or not variant.color or not variant.color.product or variant.color.product.deleted_at is not None:
            raise HTTPException(status_code=404, detail="أحد المنتجات المختارة لم يعد متاحاً")
        if int(variant.quantity_available or 0) < qty:
            raise HTTPException(
                status_code=409,
                detail=f"الكمية المتوفرة من «{variant.color.product.name}» غير كافية (المتوفر: {variant.quantity_available})",
            )
        unit_price = Decimal(str(variant.color.product.selling_price or 0))
        subtotal += unit_price * qty
        resolved_items.append((variant, variant.color.product, qty, unit_price))
        affected_product_ids.add(variant.color.product.id)

    delivery_fee = Decimal(str(cfg.delivery_fee if cfg.delivery_fee is not None else 0))
    if payload.get("delivery_fee") is not None:
        try:
            delivery_fee = Decimal(str(max(0.0, float(payload["delivery_fee"]))))
        except Exception:
            pass
    total_price = subtotal + delivery_fee

    lat = payload.get("customer_latitude")
    lng = payload.get("customer_longitude")
    try:
        lat_val = Decimal(str(lat)) if lat is not None and str(lat) != "" else None
        lng_val = Decimal(str(lng)) if lng is not None and str(lng) != "" else None
    except Exception:
        lat_val, lng_val = None, None

    new_order = Order(
        customer_name=customer_name[:255],
        customer_phones=phones,
        address=full_address[:255],
        customer_city=city or None,
        customer_area=area or None,
        customer_latitude=lat_val,
        customer_longitude=lng_val,
        social_media_source="المتجر الإلكتروني",
        notes=str(payload.get("notes") or "").strip() or None,
        total_price=total_price,
        delivery_fee=delivery_fee,
        status="pending",
        order_source="storefront",
        order_kind="normal",
        idempotency_key=idem_key,
        shipping_provider="custom",
    )
    db.add(new_order)
    db.flush()

    for variant, product, qty, unit_price in resolved_items:
        variant.quantity_available = int(variant.quantity_available or 0) - qty
        variant.quantity_reserved = int(variant.quantity_reserved or 0) + qty
        db.add(
            OrderItem(
                order_id=new_order.id,
                variant_id=variant.id,
                product_id=product.id,
                quantity=qty,
                picked_quantity=0,
                price_at_order=unit_price,
                item_direction="outbound",
            )
        )

    for pid in affected_product_ids:
        sync_product_metrics(db, pid)

    create_store_notification(
        db,
        title=f"🔥 طلب جديد من المتجر الإلكتروني #{new_order.id}",
        body=f"طلب جديد من {customer_name} بقيمة {float(total_price):.0f} د.ل — ينتظر المراجعة والتجهيز.",
        category="order",
        priority="normal",
        min_role_level="all",
        action_url=f"/sales?order={new_order.id}",
        commit=False,
    )
    db.commit()
    db.refresh(new_order)

    # إشعار لحظي + Web Push في الخلفية بدون تأخير استجابة الزبون
    broadcast_live_event_sync(
        "new_storefront_order",
        {
            "order_id": new_order.id,
            "customer_name": customer_name,
            "total_price": float(total_price),
            "order_source": "storefront",
        },
    )
    threading.Thread(
        target=notify_staff_new_storefront_order,
        args=(new_order.id, customer_name),
        daemon=True,
    ).start()

    extras = profile.store_theme if isinstance(profile.store_theme, dict) else {}
    return {
        "order_id": new_order.id,
        "id": new_order.id,
        "status": new_order.status,
        "subtotal": float(subtotal),
        "delivery_fee": float(delivery_fee),
        "total_price": float(total_price),
        "created_at": new_order.created_at.isoformat() if new_order.created_at else datetime.utcnow().isoformat(),
        "message": extras.get("order_success_message") or "تم استلام طلبك بنجاح! سنتواصل معك قريباً لتأكيد التوصيل.",
    }


@router.post("/storefront/public/{store_identifier}/orders/status")
def get_public_storefront_orders_status(
    store_identifier: str,
    payload: dict = Body(...),
    db: Session = Depends(get_db),
):
    req_orders = payload.get("orders") or []
    if not isinstance(req_orders, list):
        return {"orders": []}

    results = []
    for entry in req_orders[:30]:
        oid = entry.get("order_id") or entry.get("id")
        phone = entry.get("phone") or ""
        if not oid or not str(oid).isdigit():
            continue
        order = (
            db.query(Order)
            .options(joinedload(Order.items).joinedload(OrderItem.product))
            .filter(Order.id == int(oid), Order.deleted_at.is_(None))
            .first()
        )
        if not order:
            continue
        order_phones = order.customer_phones if isinstance(order.customer_phones, list) else [str(order.customer_phones or "")]
        if phone and not any(_phones_match(phone, op) for op in order_phones):
            continue
        results.append({
            "order_id": order.id,
            "status": order.status,
            "delivery_status": order.delivery_status,
            "total_price": float(order.total_price or 0),
            "delivery_fee": float(order.delivery_fee or 0),
            "created_at": order.created_at.isoformat() if order.created_at else None,
            "items": [
                {
                    "id": it.id,
                    "product_id": it.product_id,
                    "variant_id": it.variant_id,
                    "product_name": it.product.name if it.product else "",
                    "quantity": int(it.quantity or 0),
                    "price_at_order": float(it.price_at_order or 0),
                }
                for it in order.items
            ],
        })
    return {"orders": results}


@router.post("/storefront/public/{store_identifier}/orders/{order_id}/return-exchange")
def create_public_return_exchange(
    store_identifier: str,
    order_id: int,
    payload: dict = Body(...),
    db: Session = Depends(get_db),
):
    parent = db.query(Order).filter(Order.id == order_id, Order.deleted_at.is_(None)).first()
    if not parent:
        raise HTTPException(status_code=404, detail="الطلب الأصلي غير موجود")

    phone = str(payload.get("phone") or "").strip()
    parent_phones = parent.customer_phones if isinstance(parent.customer_phones, list) else [str(parent.customer_phones or "")]
    if phone and not any(_phones_match(phone, op) for op in parent_phones):
        raise HTTPException(status_code=403, detail="رقم الهاتف غير مطابق للطلب")

    mode = str(payload.get("request_mode") or "return").strip().lower()
    if mode not in ("return", "exchange"):
        mode = "return"
    reason = str(payload.get("notes") or payload.get("reason") or "").strip()

    req_order = Order(
        customer_name=parent.customer_name,
        customer_phones=parent.customer_phones,
        address=parent.address,
        customer_city=parent.customer_city,
        customer_area=parent.customer_area,
        social_media_source="المتجر الإلكتروني",
        notes=f"طلب {'استبدال' if mode == 'exchange' else 'استرجاع'} من المتجر للطلب #{parent.id}" + (f" — {reason}" if reason else ""),
        total_price=Decimal("0.00"),
        delivery_fee=Decimal("0.00"),
        status="pending",
        order_source="storefront",
        order_kind=mode,
        parent_order_id=parent.id,
    )
    db.add(req_order)
    db.flush()

    create_store_notification(
        db,
        title=f"🔄 طلب {'استبدال' if mode == 'exchange' else 'استرجاع'} للطلب #{parent.id}",
        body=f"الزبون {parent.customer_name} أرسل طلب {'استبدال' if mode == 'exchange' else 'استرجاع'} من المتجر الإلكتروني.",
        category="damage_return",
        priority="warning",
        min_role_level="manager",
        action_url=f"/sales?order={req_order.id}",
        commit=False,
    )
    db.commit()
    db.refresh(req_order)
    broadcast_live_event_sync("new_storefront_order", {"order_id": req_order.id, "order_source": "storefront"})
    return {"order_id": req_order.id, "status": "pending", "message": "تم استلام طلبك بنجاح وسيتواصل معك فريق المتجر."}


# =============================================================================
# 4. PWA المستقل للمتجر الإلكتروني + Handoff + Web Push
# =============================================================================

def build_storefront_manifest_dict(
    *,
    profile: StoreProfile,
    media_base_url: str = "",
    handoff_token: Optional[str] = None,
    app_origin: Optional[str] = None,
) -> dict:
    slug = profile.store_slug or "bellagio"
    start_url = f"/shop/{slug}"
    if handoff_token:
        start_url += f"?handoff={handoff_token}"
    logo = normalize_media_path(profile.logo_url) or "/favicon.svg"
    icon_src = f"{media_base_url.rstrip('/')}{logo}" if media_base_url and logo.startswith("/") else logo
    color = profile.primary_color or "#800000"
    return {
        "name": profile.store_name or "بيلاجو",
        "short_name": (profile.store_name or "بيلاجو")[:16],
        "description": profile.store_tagline or "متجر بيلاجو الإلكتروني",
        "start_url": start_url,
        "scope": f"/shop/{slug}",
        "display": "standalone",
        "dir": "rtl",
        "lang": "ar",
        "background_color": "#ffffff",
        "theme_color": color,
        "icons": [
            {"src": icon_src, "sizes": "192x192", "type": "image/png", "purpose": "any maskable"},
            {"src": icon_src, "sizes": "512x512", "type": "image/png", "purpose": "any maskable"},
        ],
    }


@router.get("/storefront/public/{store_identifier}/manifest.json")
def get_public_storefront_manifest(
    store_identifier: str,
    request: Request,
    db: Session = Depends(get_db),
):
    profile = _get_or_create_store_profile(db)
    from app.services.storefront_og import resolve_public_base_url
    return build_storefront_manifest_dict(
        profile=profile,
        media_base_url=resolve_public_base_url(request),
        handoff_token=request.query_params.get("handoff"),
    )


@router.post("/storefront/public/{store_identifier}/pwa-handoff")
def create_pwa_handoff(
    store_identifier: str,
    payload: dict = Body(...),
    db: Session = Depends(get_db),
):
    token = uuid.uuid4().hex
    row = StorefrontPwaHandoff(
        token=token,
        payload_json=payload if isinstance(payload, dict) else {},
        expires_at=datetime.utcnow() + timedelta(days=7),
    )
    db.add(row)
    db.commit()
    return {"token": token, "handoff_token": token}


@router.get("/storefront/public/{store_identifier}/pwa-handoff/{handoff_token}")
def get_pwa_handoff(
    store_identifier: str,
    handoff_token: str,
    db: Session = Depends(get_db),
):
    row = db.query(StorefrontPwaHandoff).filter(StorefrontPwaHandoff.token == handoff_token).first()
    if not row or (row.expires_at and row.expires_at < datetime.utcnow()):
        raise HTTPException(status_code=404, detail="انتهت صلاحية رابط النقل")
    return {"payload": row.payload_json}


@router.get("/storefront/public/vapid-public-key")
def get_public_vapid_key():
    return {"public_key": get_vapid_public_key()}


@router.post("/storefront/public/{store_identifier}/push/subscribe")
def subscribe_customer_push(
    store_identifier: str,
    payload: dict = Body(...),
    request: Request = None,
    db: Session = Depends(get_db),
):
    order_id = payload.get("order_id")
    sub = payload.get("subscription") or payload
    endpoint = str(sub.get("endpoint") or "").strip()
    keys = sub.get("keys") or {}
    p256dh = str(keys.get("p256dh") or sub.get("p256dh") or "").strip()
    auth = str(keys.get("auth") or sub.get("auth") or "").strip()
    if not order_id or not endpoint or not p256dh or not auth:
        raise HTTPException(status_code=422, detail="بيانات الاشتراك غير مكتملة")

    ep_hash = hashlib.sha256(endpoint.encode("utf-8")).hexdigest()
    existing = (
        db.query(StorefrontCustomerPushSubscription)
        .filter(
            StorefrontCustomerPushSubscription.endpoint_hash == ep_hash,
            StorefrontCustomerPushSubscription.order_id == int(order_id),
        )
        .first()
    )
    if existing:
        existing.p256dh = p256dh
        existing.auth = auth
        existing.is_active = True
    else:
        db.add(
            StorefrontCustomerPushSubscription(
                order_id=int(order_id),
                endpoint=endpoint[:700],
                endpoint_hash=ep_hash,
                p256dh=p256dh[:255],
                auth=auth[:255],
                user_agent=(request.headers.get("user-agent")[:500] if request else None),
                is_active=True,
            )
        )
    db.commit()
    return {"status": "subscribed"}


@router.post("/storefront/public/{store_identifier}/push/unsubscribe")
def unsubscribe_customer_push(
    store_identifier: str,
    payload: dict = Body(...),
    db: Session = Depends(get_db),
):
    endpoint = str(payload.get("endpoint") or "").strip()
    if endpoint:
        ep_hash = hashlib.sha256(endpoint.encode("utf-8")).hexdigest()
        db.query(StorefrontCustomerPushSubscription).filter(
            StorefrontCustomerPushSubscription.endpoint_hash == ep_hash
        ).update({"is_active": False})
        db.commit()
    return {"status": "unsubscribed"}


# =============================================================================
# 5. اشتراكات إشعارات Web Push للموظفين
# =============================================================================

@router.get("/notifications/vapid-public-key")
def get_staff_vapid_key(current_user: User = Depends(get_current_user)):
    return {"public_key": get_vapid_public_key()}


@router.get("/notifications/status")
def get_staff_push_status(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    active_count = (
        db.query(PushSubscription)
        .filter(PushSubscription.user_id == current_user.id, PushSubscription.is_active.is_(True))
        .count()
    )
    return {"subscribed": active_count > 0, "active_devices": active_count}


@router.post("/notifications/subscribe")
def subscribe_staff_push(
    payload: dict = Body(...),
    request: Request = None,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    sub = payload.get("subscription") or payload
    endpoint = str(sub.get("endpoint") or "").strip()
    keys = sub.get("keys") or {}
    p256dh = str(keys.get("p256dh") or sub.get("p256dh") or "").strip()
    auth = str(keys.get("auth") or sub.get("auth") or "").strip()
    if not endpoint or not p256dh or not auth:
        raise HTTPException(status_code=422, detail="بيانات الاشتراك غير مكتملة")

    existing = db.query(PushSubscription).filter(PushSubscription.endpoint == endpoint).first()
    if existing:
        existing.user_id = current_user.id
        existing.p256dh = p256dh[:255]
        existing.auth = auth[:255]
        existing.is_active = True
    else:
        db.add(
            PushSubscription(
                user_id=current_user.id,
                endpoint=endpoint[:700],
                p256dh=p256dh[:255],
                auth=auth[:255],
                user_agent=(request.headers.get("user-agent")[:500] if request else None),
                is_active=True,
            )
        )
    db.commit()
    return {"status": "subscribed"}


@router.post("/notifications/unsubscribe")
def unsubscribe_staff_push(
    payload: dict = Body(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    endpoint = str(payload.get("endpoint") or "").strip()
    q = db.query(PushSubscription).filter(PushSubscription.user_id == current_user.id)
    if endpoint:
        q = q.filter(PushSubscription.endpoint == endpoint)
    q.update({"is_active": False})
    db.commit()
    return {"status": "unsubscribed"}


@router.post("/notifications/test")
def test_staff_push(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    subs = (
        db.query(PushSubscription)
        .filter(PushSubscription.user_id == current_user.id, PushSubscription.is_active.is_(True))
        .all()
    )
    sent = 0
    for s in subs:
        ok, _ = send_single_push(
            s.endpoint,
            s.p256dh,
            s.auth,
            {"title": "بيلاجو — اختبار الإشعارات", "body": "إشعارات طلبات المتجر تعمل بنجاح!", "url": "/sales"},
        )
        if ok:
            sent += 1
    return {"sent": sent, "total_devices": len(subs)}
