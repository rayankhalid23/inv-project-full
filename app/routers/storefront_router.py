"""
راوتر المتجر الإلكتروني وإعدادات الهوية والإشعارات لبيلاجو (Single-Store, Isolated).
لا يمس أي راوتر قديم؛ يعمل بشكل معزول تماماً فوق جداول المتجر الإلكتروني والمخزون.
"""
from __future__ import annotations

import os
import io
import re
import copy
import uuid
import base64
import hashlib
import logging
import threading
from decimal import Decimal
from datetime import datetime, timedelta
from typing import Optional, List, Any, Dict

from PIL import Image, ImageOps
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File, Form, Request, Body, Query
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload
from sqlalchemy.orm.attributes import flag_modified

from app.core.database import get_db
from app.core.deps import get_current_user, RoleChecker
from app.core.media import media_dir, build_media_path, normalize_media_path, ensure_media_dirs
from app.crud.inventory_sync import sync_product_metrics
from app.models.inventory import Catalog, Product, ProductColor, ProductVariant, InventoryMovement
from app.models.order import Order, OrderItem
from app.models.user import User
from app.services.storefront_catalog import (
    serialize_storefront_products,
    sign_order_token,
    verify_order_token,
    map_customer_order_status,
    compute_delivery_fee,
    delivery_pricing_mode,
    DeliveryDestinationError,
)
from app.services.customer_validation import customer_name_error, clean_customer_name
from app.services.darb_assabil_service import darb_assabil_service, normalize_delivery_gender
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
    raw = upload.file.read()
    return _save_storefront_image_bytes(
        db, raw, category=category, max_width=max_width,
        fallback_content_type=upload.content_type, fallback_filename=upload.filename,
    )


def _save_storefront_image_bytes(
    db: Session,
    raw: bytes,
    category: str = "storefront",
    max_width: int = 1600,
    fallback_content_type: Optional[str] = None,
    fallback_filename: Optional[str] = None,
) -> str:
    ensure_media_dirs()
    if not raw:
        raise HTTPException(status_code=400, detail="الملف المرفوع فارغ")
    if len(raw) > 12 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="حجم الصورة يتجاوز الحد المسموح (12 ميجابايت)")

    try:
        img = Image.open(io.BytesIO(raw))
        img = ImageOps.exif_transpose(img)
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
        content_type = fallback_content_type or "image/jpeg"
        ext = (os.path.splitext(fallback_filename or "")[1].lstrip(".") or "jpg").lower()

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


# بيانات التواصل يملكها «البيانات الأساسية للمتجر» (profile.store_theme) وليس مصمم المتجر.
# تُركَّب فوق تصميم المتجر عند العرض، فرقم الواتساب يُقرأ من خانته فقط ولا يضيع بحفظ المصمم.
_SETTINGS_FOOTER_KEYS = (("phones", "phones"), ("branches", "branches"), ("workingHours", "working_hours"))


def _theme_with_settings(profile: StoreProfile, theme_in: Any) -> dict:
    theme = copy.deepcopy(theme_in) if isinstance(theme_in, dict) else {}
    extras = profile.store_theme if isinstance(profile.store_theme, dict) else {}
    footer = dict(theme.get("footer")) if isinstance(theme.get("footer"), dict) else {}
    for footer_key, extra_key in _SETTINGS_FOOTER_KEYS:
        if extras.get(extra_key) is not None:
            footer[footer_key] = copy.deepcopy(extras[extra_key])
    src_socials = extras.get("socials") if isinstance(extras.get("socials"), list) else footer.get("socials")
    socials = [dict(s) for s in (src_socials or []) if isinstance(s, dict)]
    if "whatsapp_number" in extras:
        wa = str(extras.get("whatsapp_number") or "").strip()
        socials = [s for s in socials if s.get("id") != "soc-wa"]
        socials.append({"id": "soc-wa", "label": "واتساب", "handle": wa, "enabled": bool(wa)})
    if socials:
        footer["socials"] = socials
    if footer:
        theme["footer"] = footer
    if extras.get("order_success_message") is not None:
        checkout = dict(theme.get("checkout")) if isinstance(theme.get("checkout"), dict) else {}
        checkout["successMessage"] = str(extras.get("order_success_message") or "")
        theme["checkout"] = checkout
    return theme


def _serialize_storefront_config(profile: StoreProfile, cfg: StorefrontConfig) -> dict:
    theme = _theme_with_settings(profile, cfg.theme_json)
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
        "phone_primary": profile.phone_primary or "",
    }


_DATA_URL_IMAGE_RE = re.compile(r"^data:image/[a-zA-Z0-9.+-]+(?:;[^;,]+)*;base64,(.+)$", re.IGNORECASE | re.DOTALL)
_HEX_COLOR_RE = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$")


def _persist_theme_image(db: Session, value: Any, *, category: str, max_width: int) -> Optional[str]:
    """صور Base64 داخل التصميم تُحفظ كملفات WebP ويُستبدل بها رابطها حتى لا يتضخم JSON."""
    if not isinstance(value, str):
        return None
    trimmed = value.strip()
    if not trimmed:
        return ""
    if not trimmed.startswith("data:image/"):
        return trimmed[:1000]
    match = _DATA_URL_IMAGE_RE.match(trimmed)
    if not match:
        raise HTTPException(status_code=400, detail="صيغة الصورة المرفقة غير صالحة، يرجى إعادة اختيار الصورة.")
    try:
        raw = base64.b64decode(re.sub(r"\s+", "", match.group(1)), validate=True)
        Image.open(io.BytesIO(raw)).verify()
    except Exception:
        raise HTTPException(status_code=400, detail="تعذر قراءة الصورة المرفقة، يرجى إعادة اختيارها.")
    return _save_storefront_image_bytes(db, raw, category=category, max_width=max_width)


def _clean_theme_media(db: Session, theme: dict) -> dict:
    clean = copy.deepcopy(theme)
    initial = clean.get("initial") if isinstance(clean.get("initial"), dict) else None
    if initial is not None and "logoUrl" in initial:
        persisted = _persist_theme_image(db, initial.get("logoUrl"), category="logos", max_width=600)
        initial["logoUrl"] = persisted or ""
    hero = clean.get("hero") if isinstance(clean.get("hero"), dict) else None
    if hero is not None:
        cache: Dict[str, str] = {}

        def _hero_img(val: Any) -> Optional[str]:
            if isinstance(val, str) and val in cache:
                return cache[val]
            res = _persist_theme_image(db, val, category="storefront", max_width=1600)
            if isinstance(val, str) and res:
                cache[val] = res
            return res or None

        if isinstance(hero.get("images"), list):
            imgs = [x for x in (_hero_img(i) for i in hero["images"][:5]) if x]
            hero["images"] = imgs
            if imgs:
                hero["bgImage"] = imgs[0]
            elif isinstance(hero.get("bgImage"), str):
                hero["bgImage"] = _hero_img(hero["bgImage"]) or ""
        elif isinstance(hero.get("bgImage"), str):
            hero["bgImage"] = _hero_img(hero["bgImage"]) or ""
    return clean


def _apply_theme_to_store(db: Session, profile: StoreProfile, cfg: StorefrontConfig, theme_in: dict) -> None:
    """مزامنة التصميم الكامل (الصيغة المتداخلة initial/hero/…) مع بيانات المتجر الأساسية."""
    theme = _clean_theme_media(db, theme_in)
    initial = theme.get("initial") if isinstance(theme.get("initial"), dict) else {}

    name = str(initial.get("storeName") or "").strip()
    if name:
        profile.store_name = name[:255]
    if initial.get("tagline") is not None:
        profile.store_tagline = str(initial.get("tagline") or "").strip()[:255]
    category = str(initial.get("category") or "").strip()
    if category:
        profile.store_category = category[:100]
        cfg.store_category = profile.store_category
    color = str(initial.get("primaryColor") or "").strip()
    if _HEX_COLOR_RE.match(color):
        profile.primary_color = color
        cfg.primary_color = color
    if "logoUrl" in initial:
        profile.logo_url = initial.get("logoUrl") or None
    if initial.get("fontFamily"):
        cfg.font_family = str(initial["fontFamily"])[:80]

    def _tpl(section: str, current: Optional[int]) -> int:
        sec = theme.get(section) if isinstance(theme.get(section), dict) else {}
        try:
            return int(sec.get("template") or current or 1)
        except (TypeError, ValueError):
            return int(current or 1)

    cfg.header_template = _tpl("header", cfg.header_template)
    cfg.hero_template = _tpl("hero", cfg.hero_template)
    cfg.products_template = _tpl("products", cfg.products_template)
    cfg.product_details_template = _tpl("productDetails", cfg.product_details_template)
    cfg.footer_template = _tpl("footer", cfg.footer_template)

    checkout = theme.get("checkout") if isinstance(theme.get("checkout"), dict) else {}
    cart = theme.get("cart") if isinstance(theme.get("cart"), dict) else {}
    fee_raw = checkout.get("insideCityFee") if checkout.get("insideCityFee") is not None else cart.get("deliveryFee")
    if fee_raw is not None:
        try:
            cfg.delivery_fee = Decimal(str(max(0.0, float(fee_raw))))
        except (TypeError, ValueError):
            pass
    products_cfg = theme.get("products") if isinstance(theme.get("products"), dict) else {}
    if "showFilters" in products_cfg:
        cfg.show_filters = bool(products_cfg.get("showFilters"))

    footer = theme.get("footer") if isinstance(theme.get("footer"), dict) else {}
    phones = footer.get("phones") if isinstance(footer.get("phones"), list) else []
    nums = [str(p.get("number") or "").strip() for p in phones if isinstance(p, dict)]
    nums = [n for n in nums if n]
    # حفظ المصمم لا يكتب فوق بيانات التواصل المحفوظة من الإعدادات (كانت نسخة المصمم القديمة تمسح الواتساب)؛
    # يملأ فقط ما لم يُحفظ من الإعدادات بعد
    extras = dict(profile.store_theme) if isinstance(profile.store_theme, dict) else {}
    changed = False
    if nums and "phones" not in extras:
        profile.phone_primary = nums[0][:30]
        profile.phone_secondary = nums[1][:30] if len(nums) > 1 else ""
    if checkout.get("successMessage") is not None and "order_success_message" not in extras:
        extras["order_success_message"] = str(checkout.get("successMessage") or "")
        changed = True
    if phones and "phones" not in extras:
        extras["phones"] = phones
        changed = True
    if isinstance(footer.get("branches"), list) and "branches" not in extras:
        extras["branches"] = footer["branches"]
        changed = True
    if isinstance(footer.get("socials"), list) and "socials" not in extras:
        extras["socials"] = footer["socials"]
        changed = True
    if footer.get("workingHours") is not None and "working_hours" not in extras:
        extras["working_hours"] = footer.get("workingHours") or ""
        changed = True
    if changed:
        profile.store_theme = extras
        flag_modified(profile, "store_theme")

    cfg.theme_json = theme
    flag_modified(cfg, "theme_json")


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
    invalidate_public_storefront_cache()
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
    data = _serialize_storefront_config(profile, cfg)
    data["products"] = serialize_storefront_products(db)
    return data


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
        _apply_theme_to_store(db, profile, cfg, theme_in)

    if payload.get("font_family"):
        cfg.font_family = str(payload["font_family"])[:80]
    if payload.get("store_category"):
        cfg.store_category = str(payload["store_category"])[:100]
        profile.store_category = cfg.store_category
    if payload.get("primary_color") and _HEX_COLOR_RE.match(str(payload["primary_color"]).strip()):
        profile.primary_color = str(payload["primary_color"]).strip()
        cfg.primary_color = profile.primary_color
    if payload.get("store_name"):
        profile.store_name = str(payload["store_name"]).strip()[:255]
    if payload.get("store_tagline") is not None and "store_tagline" in payload:
        profile.store_tagline = str(payload["store_tagline"] or "").strip()[:255]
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
    invalidate_public_storefront_cache()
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
# 3. واجهة المتجر الإلكتروني العامة للزبائن (بدون تسجيل دخول) + كاش + صور مصغّرة
# =============================================================================

_PUBLIC_CACHE_LOCK = threading.Lock()
_PUBLIC_CACHE_TTL_SEC = 25.0
_PUBLIC_CACHE_ENTRY: Dict[str, Any] = {"ts": 0.0, "payload": None}
_STOREFRONT_THUMB_DIR = os.path.join("static", "temp", "storefront_thumbs")


def invalidate_public_storefront_cache() -> None:
    with _PUBLIC_CACHE_LOCK:
        _PUBLIC_CACHE_ENTRY["ts"] = 0.0
        _PUBLIC_CACHE_ENTRY["payload"] = None


@router.get("/storefront/thumb")
def get_storefront_thumbnail(
    src: str = Query(..., description="مسار الصورة داخل /static/uploads/"),
    w: int = Query(420, ge=120, le=800),
):
    """توليد وتخزين صورة مصغّرة WebP خفيفة لبطاقات المتجر (20-35KB بدل 150-180KB)."""
    clean = str(src or "").strip().replace("\\", "/")
    if not clean.startswith("/static/uploads/") or ".." in clean:
        raise HTTPException(status_code=400, detail="مسار صورة غير صالح")

    rel = clean.lstrip("/")
    abs_root = os.path.abspath("static/uploads")
    abs_src = os.path.abspath(rel)
    if not abs_src.startswith(abs_root + os.sep) or not os.path.isfile(abs_src):
        raise HTTPException(status_code=404, detail="الصورة غير موجودة")

    os.makedirs(_STOREFRONT_THUMB_DIR, exist_ok=True)
    st = os.stat(abs_src)
    key = hashlib.md5(f"{abs_src}|{st.st_mtime_ns}|{st.st_size}|w{w}".encode("utf-8")).hexdigest()
    thumb_path = os.path.join(_STOREFRONT_THUMB_DIR, f"{key}.webp")

    if not os.path.isfile(thumb_path):
        try:
            with Image.open(abs_src) as img:
                img = ImageOps.exif_transpose(img)
                if img.mode not in ("RGB", "RGBA"):
                    img = img.convert("RGBA" if "A" in img.getbands() else "RGB")
                if img.width > w:
                    ratio = w / float(img.width)
                    img = img.resize((w, max(1, int(img.height * ratio))), Image.Resampling.LANCZOS)
                tmp_path = f"{thumb_path}.{uuid.uuid4().hex[:8]}.tmp"
                img.save(tmp_path, format="WEBP", quality=78, method=4)
                os.replace(tmp_path, thumb_path)
        except Exception:
            return FileResponse(
                abs_src,
                headers={"Cache-Control": "public, max-age=2592000, immutable"},
            )

    return FileResponse(
        thumb_path,
        media_type="image/webp",
        headers={"Cache-Control": "public, max-age=31536000, immutable"},
    )


@router.get("/storefront/public/{store_identifier}")
def get_public_storefront(
    store_identifier: str,
    db: Session = Depends(get_db),
):
    import time as _time
    now = _time.monotonic()
    with _PUBLIC_CACHE_LOCK:
        cached = _PUBLIC_CACHE_ENTRY["payload"]
        if cached is not None and (now - _PUBLIC_CACHE_ENTRY["ts"]) < _PUBLIC_CACHE_TTL_SEC:
            return JSONResponse(
                content=cached,
                headers={"Cache-Control": "public, max-age=15, stale-while-revalidate=60"},
            )

    profile = _get_or_create_store_profile(db)
    if not profile.is_storefront_enabled:
        raise HTTPException(status_code=404, detail="المتجر الإلكتروني مغلق مؤقتاً")

    cfg = _get_or_create_storefront_config(db, profile)
    products_out = serialize_storefront_products(db)

    seen_catalogs: Dict[int, str] = {}
    for p in products_out:
        if p["catalog_id"] not in seen_catalogs:
            seen_catalogs[p["catalog_id"]] = p["catalog_name"]
    catalogs_out = [{"id": cid, "name": name} for cid, name in sorted(seen_catalogs.items(), key=lambda x: x[1])]

    store_data = _serialize_store_profile(profile, cfg)
    store_data["store_theme"] = _theme_with_settings(profile, cfg.theme_json)
    store_data["theme_version"] = int(cfg.theme_version or 1)

    payload = {
        "store": store_data,
        "storefront_config": _serialize_storefront_config(profile, cfg),
        "catalogs": catalogs_out,
        "products": products_out,
    }
    with _PUBLIC_CACHE_LOCK:
        _PUBLIC_CACHE_ENTRY["ts"] = _time.monotonic()
        _PUBLIC_CACHE_ENTRY["payload"] = payload

    return JSONResponse(
        content=payload,
        headers={"Cache-Control": "public, max-age=15, stale-while-revalidate=60"},
    )


def _storefront_acting_user_id(db: Session) -> Optional[int]:
    """حركات المخزون تتطلب مستخدماً: نسجّلها باسم أول مدير نشط (أقل role_id)."""
    row = (
        db.query(User.id)
        .filter(User.deleted_at.is_(None))
        .order_by(User.role_id.asc(), User.id.asc())
        .first()
    )
    return int(row.id) if row else None


def _repeated_order_response(order: Order, phones: List[str]) -> dict:
    order_phones = order.customer_phones if isinstance(order.customer_phones, list) else [str(order.customer_phones or "")]
    if phones and not any(_phones_match(ph, op) for ph in phones for op in order_phones):
        raise HTTPException(status_code=409, detail="رمز الطلب مستعمل. حدّث الصفحة وحاول من جديد.")
    total = float(order.total_price or 0)
    fee = float(order.delivery_fee or 0)
    return {
        "status": "success",
        "order_id": order.id,
        "id": order.id,
        "tracking_token": sign_order_token(order.id),
        "subtotal": total - fee,
        "subtotal_price": total - fee,
        "delivery_fee": fee,
        "delivery_info": order.delivery_info,
        "total_price": total,
        "duplicate": True,
        "created_at": order.created_at.isoformat() if order.created_at else None,
        "message": f"✅ طلبك #{order.id} مسجّل بالفعل.",
    }


@router.get("/storefront/public/{store_identifier}/delivery-destinations")
def get_storefront_delivery_destinations(store_identifier: str):
    """
    مدن ومناطق درب السبيل مع سعر التوصيل لكل منطقة، ليختار منها زبون المتجر.
    السعر = نقل بين الفروع (حسب المدينة) + توصيل للباب (حسب المنطقة)، و+10 للتوصيل النسائي.
    """
    from app.services.darb_assabil_service import DARB_FEMALE_SERVICE_FEE
    return {
        "provider": "darb_assabil",
        "female_fee": DARB_FEMALE_SERVICE_FEE,
        "cities": darb_assabil_service.get_storefront_destinations(),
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

    name_error = customer_name_error(payload.get("customer_name"))
    if name_error:
        raise HTTPException(status_code=422, detail=name_error)
    customer_name = clean_customer_name(payload.get("customer_name"))

    from app.services.order_search import normalize_libyan_phone_for_storage

    raw_phones = payload.get("customer_phones")
    if isinstance(raw_phones, str):
        phones = [raw_phones.strip()] if raw_phones.strip() else []
    elif isinstance(raw_phones, list):
        phones = [str(p).strip() for p in raw_phones if str(p or "").strip()]
    else:
        phones = []
    primary_phone = str(payload.get("customer_phone") or "").strip()
    if primary_phone and primary_phone not in phones:
        phones.insert(0, primary_phone)
    phones = [normalize_libyan_phone_for_storage(p) for p in phones]
    phones = [p[:30] for p in phones if p][:3]
    if not phones or len(re.sub(r"\D+", "", phones[0])) < 8:
        raise HTTPException(status_code=422, detail="يرجى إدخال رقم هاتف صحيح للتواصل")

    # 1. منع تكرار نفس الطلب عند إعادة الإرسال (المتصفح يرسل client_request_id لكل محاولة)
    idem_key = str(payload.get("client_request_id") or payload.get("idempotency_key") or "").strip()[:64] or None
    if idem_key:
        existing = db.query(Order).filter(Order.idempotency_key == idem_key).first()
        if existing:
            return _repeated_order_response(existing, phones)

    fulfillment = str(payload.get("fulfillment_method") or "delivery").strip().lower()
    is_pickup = fulfillment == "pickup"
    city = str(payload.get("customer_city") or payload.get("city") or "").strip()[:100]
    area = str(payload.get("customer_area") or payload.get("area") or "").strip()[:255]
    delivery_gender = normalize_delivery_gender(payload.get("delivery_gender"))
    theme_for_fee = cfg.theme_json if isinstance(cfg.theme_json, dict) else {}
    if "storeName" in theme_for_fee:
        # تصميم قديم بالصيغة المسطحة: الواجهة تتجاهله وتستخدم القيم الافتراضية، فنفعل مثلها
        theme_for_fee = {}
    if is_pickup:
        full_address = "استلام من الفرع"
    else:
        # العنوان التفصيلي (أقرب نقطة دالة) — يُرسل لدرب السبيل وللمندوب الخاص
        detailed = str(payload.get("address_details") or "").strip()
        raw_address = str(payload.get("address") or payload.get("customer_address") or "").strip()
        if delivery_pricing_mode(theme_for_fee) == "darb":
            if darb_assabil_service.quote_delivery_fee(city, area) is None:
                raise HTTPException(status_code=422, detail="يرجى اختيار المدينة والمنطقة من القائمة")
            if len(detailed) < 3:
                raise HTTPException(status_code=422, detail="يرجى كتابة العنوان بالتفصيل أو أقرب نقطة دالة")
            full_address = " - ".join([city, area, detailed])
        else:
            full_address = " - ".join([x for x in (city, area or raw_address, detailed) if x])
        if not full_address:
            raise HTTPException(status_code=422, detail="يرجى إدخال عنوان التوصيل")

    items_in = payload.get("items") or []
    if not isinstance(items_in, list) or not items_in:
        raise HTTPException(status_code=422, detail="سلة المشتريات فارغة")

    # دمج تكرار نفس المقاس في السلة قبل الحجز
    qty_by_variant: Dict[int, int] = {}
    for entry in items_in:
        if not isinstance(entry, dict):
            raise HTTPException(status_code=422, detail="بيانات المنتج أو الكمية غير صالحة")
        try:
            vid = int(entry.get("variant_id") or 0)
            qty = int(entry.get("quantity") or 0)
        except (TypeError, ValueError):
            raise HTTPException(status_code=422, detail="بيانات المنتج أو الكمية غير صالحة")
        if vid <= 0 or qty <= 0:
            raise HTTPException(status_code=422, detail="يرجى اختيار المقاس واللون لكل منتج في السلة")
        qty_by_variant[vid] = qty_by_variant.get(vid, 0) + qty

    acting_user_id = _storefront_acting_user_id(db)

    # 2. حجز المخزون ذرياً: قفل كل مقاس (بترتيب ثابت لمنع التعارض) ثم التحقق والخصم
    resolved_items = []
    subtotal = Decimal("0.00")
    affected_product_ids = set()
    try:
        for vid in sorted(qty_by_variant):
            qty = qty_by_variant[vid]
            variant = (
                db.query(ProductVariant)
                .filter(ProductVariant.id == vid, ProductVariant.deleted_at.is_(None))
                .with_for_update()
                .first()
            )
            color = variant.color if variant else None
            product = color.product if color else None
            catalog = product.catalog if product else None
            if (
                not variant or not color or color.deleted_at is not None
                or not product or product.deleted_at is not None
                or not bool(product.show_in_store)
                or not catalog or catalog.deleted_at is not None
                or not bool(catalog.is_active) or not bool(catalog.show_in_store)
            ):
                raise HTTPException(status_code=404, detail="أحد المنتجات المختارة لم يعد متاحاً في المتجر")
            available = int(variant.quantity_available or 0)
            if available < qty:
                size_name = variant.size.name if variant.size else ""
                raise HTTPException(
                    status_code=409,
                    detail=f"الكمية المتوفرة من «{product.name}» ({color.color_name} {size_name}) غير كافية — المتوفر: {available}",
                )
            unit_price = Decimal(str(product.selling_price or 0))
            subtotal += unit_price * qty
            resolved_items.append((variant, product, qty, unit_price))
            affected_product_ids.add(product.id)

        try:
            delivery_fee, delivery_info = compute_delivery_fee(
                theme_for_fee, cfg.delivery_fee, subtotal=subtotal, city=city, is_pickup=is_pickup,
                area=area, gender=delivery_gender,
            )
        except DeliveryDestinationError as e:
            raise HTTPException(status_code=422, detail=str(e))
        total_price = subtotal + delivery_fee

        lat_val = lng_val = None
        if not is_pickup:
            try:
                lat = float(payload.get("customer_latitude"))
                lng = float(payload.get("customer_longitude"))
                if -90 <= lat <= 90 and -180 <= lng <= 180:
                    lat_val, lng_val = Decimal(f"{lat:.7f}"), Decimal(f"{lng:.7f}")
            except (TypeError, ValueError):
                pass

        notes = str(payload.get("notes") or "").strip()
        new_order = Order(
            customer_name=customer_name[:255],
            customer_phones=phones,
            address=full_address[:255],
            customer_city=(city or None) if not is_pickup else None,
            customer_area=(area or None) if not is_pickup else None,
            delivery_gender=delivery_gender if not is_pickup else None,
            customer_latitude=lat_val,
            customer_longitude=lng_val,
            social_media_source="المتجر الإلكتروني",
            notes=notes or None,
            total_price=total_price,
            delivery_fee=delivery_fee,
            delivery_info=delivery_info[:255],
            status="pending",
            order_source="storefront",
            order_kind="normal",
            idempotency_key=idem_key,
            shipping_provider="custom",
        )
        db.add(new_order)
        db.flush()

        for variant, product, qty, unit_price in resolved_items:
            q_before = int(variant.quantity_available or 0)
            variant.quantity_available = q_before - qty
            variant.quantity_reserved = int(variant.quantity_reserved or 0) + qty
            db.add(OrderItem(
                order_id=new_order.id,
                variant_id=variant.id,
                product_id=product.id,
                quantity=qty,
                picked_quantity=0,
                price_at_order=unit_price,
                item_direction="outbound",
            ))
            if acting_user_id:
                db.add(InventoryMovement(
                    variant_id=variant.id,
                    product_id=product.id,
                    user_id=acting_user_id,
                    movement_type="sale",
                    quantity_change=qty,
                    quantity_before=q_before,
                    quantity_after=int(variant.quantity_available),
                    related_order_id=new_order.id,
                    notes=f"Order #{new_order.id} - Storefront",
                ))

        db.flush()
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
    except IntegrityError:
        # وصلت نسختان من نفس الطلب في نفس اللحظة: الأولى حُفظت، وهذه تُلغى كاملة مع خصمها
        db.rollback()
        if idem_key:
            existing = db.query(Order).filter(Order.idempotency_key == idem_key).first()
            if existing:
                return _repeated_order_response(existing, phones)
        raise
    except Exception:
        db.rollback()
        raise

    db.refresh(new_order)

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
        "status": "success",
        "order_id": new_order.id,
        "id": new_order.id,
        "tracking_token": sign_order_token(new_order.id),
        "order_status": new_order.status,
        "subtotal": float(subtotal),
        "subtotal_price": float(subtotal),
        "delivery_fee": float(delivery_fee),
        "delivery_info": new_order.delivery_info,
        "total_price": float(total_price),
        "created_at": new_order.created_at.isoformat() if new_order.created_at else datetime.utcnow().isoformat(),
        "message": extras.get("order_success_message") or "تم استلام طلبك بنجاح! سنتواصل معك قريباً لتأكيد التوصيل.",
    }


def _order_item_summary(it: OrderItem) -> dict:
    variant = it.variant
    color = variant.color if variant else None
    img = None
    if color and color.color_image:
        img = normalize_media_path(color.color_image)
    elif it.product and it.product.main_image:
        img = normalize_media_path(it.product.main_image)
    return {
        "id": it.id,
        "product_id": it.product_id,
        "variant_id": it.variant_id,
        "name": it.product.name if it.product else "منتج",
        "product_name": it.product.name if it.product else "منتج",
        "colorName": color.color_name if color else None,
        "sizeName": variant.size.name if variant and variant.size else None,
        "image": img,
        "qty": int(it.quantity or 0),
        "quantity": int(it.quantity or 0),
        "delivered_quantity": int(it.delivered_quantity) if it.delivered_quantity is not None else None,
        "returned_quantity": int(it.returned_quantity or 0),
        "item_direction": it.item_direction or "outbound",
        "unit_price": float(it.price_at_order or 0),
        "price_at_order": float(it.price_at_order or 0),
    }


@router.post("/storefront/public/{store_identifier}/orders/status")
def get_public_storefront_orders_status(
    store_identifier: str,
    payload: dict = Body(...),
    db: Session = Depends(get_db),
):
    """حالة طلبات الزبون المحفوظة على جهازه — فقط بالطلبات التي يملك رمز تتبّعها الموقّع."""
    req_orders = payload.get("orders") or []
    if not isinstance(req_orders, list):
        return {"orders": []}

    valid_ids: List[int] = []
    for entry in req_orders[:30]:
        if not isinstance(entry, dict):
            continue
        oid = entry.get("order_id") or entry.get("id")
        try:
            oid = int(oid)
        except (TypeError, ValueError):
            continue
        if verify_order_token(oid, entry.get("tracking_token")):
            valid_ids.append(oid)
    if not valid_ids:
        return {"orders": []}

    rows = (
        db.query(Order)
        .options(
            joinedload(Order.delivery_employee),
            joinedload(Order.items).joinedload(OrderItem.product),
            joinedload(Order.items).joinedload(OrderItem.variant).joinedload(ProductVariant.color),
            joinedload(Order.items).joinedload(OrderItem.variant).joinedload(ProductVariant.size),
        )
        .filter(Order.id.in_(valid_ids), Order.deleted_at.is_(None))
        .order_by(Order.created_at.desc())
        .all()
    )

    results = []
    for order in rows:
        has_private_driver = bool(order.delivery_employee_id and order.delivery_employee)
        meta = map_customer_order_status(order.status, order.delivery_status, has_private_driver)
        driver = None
        if (
            has_private_driver
            and (order.status or "").lower() == "shipped"
            and (order.delivery_status or "").lower() in ("picked_up", "on_hold")
        ):
            driver = {"name": order.delivery_employee.name, "phone": getattr(order.delivery_employee, "phone", None)}
        results.append({
            "order_id": order.id,
            **meta,
            "order_kind": order.order_kind or "normal",
            "parent_order_id": order.parent_order_id,
            "delivery_fee": float(order.delivery_fee or 0),
            "total_price": float(order.total_price or 0),
            "tracking_number": order.tracking_number,
            "delivery_driver": driver,
            "items": [_order_item_summary(it) for it in (order.items or []) if it.deleted_at is None],
            "created_at": order.created_at.isoformat() if order.created_at else None,
        })
    return {"orders": results}


@router.post("/storefront/public/{store_identifier}/orders/{order_id}/return-exchange")
def create_public_return_exchange(
    store_identifier: str,
    order_id: int,
    payload: dict = Body(...),
    db: Session = Depends(get_db),
):
    """طلب استرجاع/استبدال من الزبون على طلب مكتمل؛ يُسجَّل كطلب «قيد المراجعة» يعالجه فريق المبيعات."""
    if not verify_order_token(order_id, payload.get("tracking_token")):
        raise HTTPException(status_code=403, detail="تعذر التحقق من صلاحية الوصول لهذه الطلبية.")

    parent = (
        db.query(Order)
        .options(
            joinedload(Order.items).joinedload(OrderItem.product),
            joinedload(Order.items).joinedload(OrderItem.variant).joinedload(ProductVariant.color),
            joinedload(Order.items).joinedload(OrderItem.variant).joinedload(ProductVariant.size),
        )
        .filter(Order.id == order_id, Order.deleted_at.is_(None))
        .first()
    )
    if not parent:
        raise HTTPException(status_code=404, detail="الطلب الأصلي غير موجود")
    if (parent.status or "").lower() != "delivered":
        raise HTTPException(status_code=400, detail="يمكن طلب الاسترجاع أو الاستبدال للطلبات المكتملة فقط.")

    return_in = payload.get("return_items") or []
    exchange_in = payload.get("exchange_items") or []
    if not isinstance(return_in, list) or not isinstance(exchange_in, list) or (not return_in and not exchange_in):
        raise HTTPException(status_code=400, detail="يرجى اختيار قطعة واحدة على الأقل للاسترجاع أو الاستبدال.")

    orig_items = {
        it.id: it for it in (parent.items or [])
        if it.deleted_at is None and (it.item_direction or "outbound") == "outbound"
    }
    from app.services.delivery_service import get_already_returned_map
    already_returned = get_already_returned_map(db, parent.id)
    inbound_rows = []
    inbound_sum = Decimal("0.00")
    for r in return_in:
        try:
            it = orig_items.get(int(r.get("order_item_id")))
            qty = int(r.get("quantity") or 0)
        except (TypeError, ValueError, AttributeError):
            it, qty = None, 0
        if not it:
            raise HTTPException(status_code=400, detail="أحد المنتجات المختارة للإرجاع غير موجود في الطلبية الأصلية.")
        # نفس قاعدة شاشة الاسترجاع عند الموظف: الكمية المستلمة إن سُجّلت وإلا المطلوبة، ناقص ما أُرجع سابقاً
        delivered = int(it.delivered_quantity or 0)
        max_qty = delivered if delivered > 0 else int(it.quantity or 0)
        max_qty -= already_returned.get(it.variant_id, 0)
        already_returned[it.variant_id] = already_returned.get(it.variant_id, 0) + max(qty, 0)
        if qty <= 0 or qty > max_qty:
            raise HTTPException(status_code=400, detail="كمية الإرجاع المحددة غير صالحة.")
        unit_p = Decimal(str(it.price_at_order or 0))
        inbound_sum += unit_p * qty
        inbound_rows.append((it, qty, unit_p))

    # القطع البديلة تُحجز من المخزون مثل الطلب الجديد: نفس شروط الظهور في المتجر والتوفر،
    # بقفل كل مقاس (بترتيب ثابت). كانت تُقبل بلا حجز فيُنتج إلغاؤها مخزوناً وهمياً.
    qty_by_variant: Dict[int, int] = {}
    for e in exchange_in:
        try:
            vid = int(e.get("variant_id"))
            qty = int(e.get("quantity") or 0)
        except (TypeError, ValueError, AttributeError):
            vid, qty = 0, 0
        if vid <= 0:
            raise HTTPException(status_code=400, detail="أحد المتغيرات البديلة غير متوفر حالياً في المتجر.")
        if qty <= 0:
            raise HTTPException(status_code=400, detail="كمية القطعة البديلة غير صالحة.")
        qty_by_variant[vid] = qty_by_variant.get(vid, 0) + qty

    outbound_rows = []
    outbound_sum = Decimal("0.00")
    for vid in sorted(qty_by_variant):
        qty = qty_by_variant[vid]
        var = (
            db.query(ProductVariant)
            .filter(ProductVariant.id == vid, ProductVariant.deleted_at.is_(None))
            .with_for_update()
            .first()
        )
        color = var.color if var else None
        prod = color.product if color else None
        catalog = prod.catalog if prod else None
        if (
            not var or not color or color.deleted_at is not None
            or not prod or prod.deleted_at is not None or not bool(prod.show_in_store)
            or not catalog or catalog.deleted_at is not None
            or not bool(catalog.is_active) or not bool(catalog.show_in_store)
        ):
            raise HTTPException(status_code=400, detail="أحد المتغيرات البديلة غير متوفر حالياً في المتجر.")
        available = int(var.quantity_available or 0)
        if available < qty:
            raise HTTPException(
                status_code=409,
                detail=f"الكمية المتوفرة من «{prod.name}» غير كافية للاستبدال — المتوفر: {available}",
            )
        unit_p = Decimal(str(prod.selling_price or 0))
        outbound_sum += unit_p * qty
        outbound_rows.append((var, prod, qty, unit_p))

    mode_req = str(payload.get("request_mode") or "").strip().lower()
    if outbound_rows and inbound_rows:
        order_kind = "mixed" if (mode_req == "mixed" or len(inbound_rows) > len(outbound_rows)) else "exchange"
    elif outbound_rows:
        order_kind = "exchange"
    else:
        order_kind = "return"

    delivery_fee = Decimal(str(parent.delivery_fee or 0))
    net_total = (outbound_sum - inbound_sum + delivery_fee).quantize(Decimal("0.01"))
    kind_ar = "استبدال وإرجاع" if order_kind == "mixed" else ("استبدال" if order_kind == "exchange" else "استرجاع")
    reason = str(payload.get("notes") or payload.get("reason") or "").strip()
    auto_note = f"طلب {kind_ar} من المتجر مرتبط بالطلبية #{parent.id}"

    req_order = Order(
        customer_name=parent.customer_name,
        customer_phones=parent.customer_phones,
        address=parent.address,
        customer_city=parent.customer_city,
        customer_area=parent.customer_area,
        customer_latitude=parent.customer_latitude,
        delivery_gender=getattr(parent, "delivery_gender", None),
        customer_longitude=parent.customer_longitude,
        social_media_source="المتجر الإلكتروني",
        notes=f"{auto_note} — {reason}" if reason else auto_note,
        total_price=net_total,
        delivery_fee=delivery_fee,
        status="pending",
        order_source="storefront",
        order_kind=order_kind,
        parent_order_id=parent.id,
    )
    db.add(req_order)
    db.flush()

    acting_user_id = _storefront_acting_user_id(db) if outbound_rows else None
    for var, prod, qty, unit_p in outbound_rows:
        db.add(OrderItem(order_id=req_order.id, variant_id=var.id, product_id=prod.id, quantity=qty,
                         picked_quantity=0, price_at_order=unit_p, item_direction="outbound"))
        q_before = int(var.quantity_available or 0)
        var.quantity_available = q_before - qty
        var.quantity_reserved = int(var.quantity_reserved or 0) + qty
        if acting_user_id:
            db.add(InventoryMovement(
                variant_id=var.id,
                product_id=prod.id,
                user_id=acting_user_id,
                movement_type="sale",
                quantity_change=qty,
                quantity_before=q_before,
                quantity_after=int(var.quantity_available),
                related_order_id=req_order.id,
                notes=f"Order #{req_order.id} - Storefront exchange (Parent #{parent.id})",
            ))
    for it, qty, unit_p in inbound_rows:
        db.add(OrderItem(order_id=req_order.id, variant_id=it.variant_id, product_id=it.product_id, quantity=qty,
                         picked_quantity=0, price_at_order=unit_p, item_direction="inbound_return"))

    create_store_notification(
        db,
        title=f"🔄 طلب {kind_ar} للطلب #{parent.id}",
        body=f"الزبون {parent.customer_name} أرسل طلب {kind_ar} من المتجر الإلكتروني — الصافي: {float(net_total):.2f} د.ل.",
        category="damage_return",
        priority="warning",
        min_role_level="manager",
        action_url=f"/sales?order={req_order.id}",
        commit=False,
    )
    if outbound_rows:
        db.flush()
        for pid in {prod.id for _v, prod, _q, _u in outbound_rows}:
            sync_product_metrics(db, pid)
    db.commit()
    db.refresh(req_order)
    broadcast_live_event_sync("new_storefront_order", {"order_id": req_order.id, "order_source": "storefront"})

    req_order = (
        db.query(Order)
        .options(
            joinedload(Order.items).joinedload(OrderItem.product),
            joinedload(Order.items).joinedload(OrderItem.variant).joinedload(ProductVariant.color),
            joinedload(Order.items).joinedload(OrderItem.variant).joinedload(ProductVariant.size),
        )
        .filter(Order.id == req_order.id)
        .first()
    )
    return {
        "order_id": req_order.id,
        "tracking_token": sign_order_token(req_order.id),
        "order_kind": order_kind,
        "parent_order_id": parent.id,
        "status": "pending",
        "stage": 1,
        "label": f"طلب {kind_ar} قيد المراجعة",
        "delivery_fee": float(delivery_fee),
        "returned_subtotal": float(inbound_sum),
        "exchange_subtotal": float(outbound_sum),
        "total_price": float(net_total),
        "items": [_order_item_summary(it) for it in req_order.items],
        "created_at": req_order.created_at.isoformat() if req_order.created_at else None,
        "message": "تم استلام طلبك بنجاح وسيتواصل معك فريق المتجر.",
    }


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
