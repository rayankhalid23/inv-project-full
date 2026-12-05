"""
أدوات مشتركة للمتجر الإلكتروني لبيلاجو:
- تحويل منتجات المخزن إلى الصيغة التي تفهمها واجهة المتجر (StorePreviewCanvas).
- رموز تتبّع طلبات الزبون الموقّعة (بدون تخزين إضافي).
- ترجمة حالة الطلب الداخلية إلى تسمية واضحة للزبون.
- حساب رسوم التوصيل من إعدادات المتجر (لا يُعتمد على ما يرسله المتصفح).
"""
from __future__ import annotations

import hashlib
import hmac
import re
from decimal import Decimal
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy.orm import Session, selectinload, joinedload

from app.core.config import SECRET_KEY
from app.core.media import normalize_media_path
from app.models.inventory import Catalog, Product, ProductColor, ProductVariant

FALLBACK_PRODUCT_IMAGE = "/store-defaults/prod-bag.webp"

_HEX_COLOR_RE = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$")

_COLOR_NAME_HEX_MAP = {
    "أسود": "#111827", "اسود": "#111827", "black": "#111827", "فحمي": "#1F2937",
    "أبيض": "#FFFFFF", "ابيض": "#FFFFFF", "white": "#FFFFFF", "عاجي": "#F5F0E6", "كريمي": "#FAF3E0", "ivory": "#F5F0E6", "cream": "#FAF3E0",
    "رمادي": "#6B7280", "رصاصي": "#6B7280", "gray": "#6B7280", "grey": "#6B7280", "فضي": "#CBD5E1", "silver": "#CBD5E1",
    "بيج": "#D6C5B3", "رملي": "#D5C3AD", "beige": "#D6C5B3", "sand": "#D5C3AD", "جملي": "#C19A6B", "كاميل": "#C19A6B", "camel": "#C19A6B",
    "بني": "#6B4226", "كاكاو": "#4A3222", "كونياك": "#8C4A27", "شوكولاتة": "#4E2A1E", "brown": "#6B4226", "قهوة": "#5C4033", "موكا": "#6F4E37",
    "أحمر": "#DC2626", "احمر": "#DC2626", "red": "#DC2626", "قرمزي": "#B91C1C",
    "عنابي": "#7A1128", "برغندي": "#7A1128", "خمري": "#6D1A2B", "ماروني": "#800000", "burgundy": "#7A1128", "maroon": "#800000",
    "وردي": "#EC4899", "زهري": "#F472B6", "بمبي": "#F472B6", "pink": "#EC4899", "فوشيا": "#D946EF", "rose": "#E11D48",
    "برتقالي": "#EA580C", "orange": "#EA580C", "خوخي": "#FDBA74", "مرجاني": "#FB7185", "coral": "#FB7185",
    "أصفر": "#EAB308", "اصفر": "#EAB308", "yellow": "#EAB308", "خردلي": "#CA8A04", "ذهبي": "#C8A24A", "gold": "#C8A24A",
    "أخضر": "#16A34A", "اخضر": "#16A34A", "green": "#16A34A", "زيتوني": "#556B2F", "زيتي": "#4B5E2E", "olive": "#556B2F",
    "زمردي": "#059669", "نعناعي": "#6EE7B7", "mint": "#6EE7B7", "تركوازي": "#14B8A6", "فيروزي": "#06B6D4", "teal": "#0D9488",
    "أزرق": "#2563EB", "ازرق": "#2563EB", "blue": "#2563EB", "سماوي": "#38BDF8", "كحلي": "#1E3A5F", "نيلي": "#1D4ED8", "navy": "#1E3A5F",
    "بنفسجي": "#7C3AED", "موف": "#9333EA", "ليلكي": "#C084FC", "purple": "#7C3AED", "lavender": "#C4B5FD",
}


def infer_color_hex(color_name: Optional[str]) -> Optional[str]:
    """استنتاج كود اللون من اسمه، أو None إن لم يكن معروفاً."""
    if not color_name or not isinstance(color_name, str):
        return None
    raw = color_name.strip()
    if not raw or raw in ("افتراضي", "موحد", "default", "Default"):
        return None
    if _HEX_COLOR_RE.match(raw):
        return raw.upper()
    norm = raw.lower()
    if norm in _COLOR_NAME_HEX_MAP:
        return _COLOR_NAME_HEX_MAP[norm]
    for key, hex_val in _COLOR_NAME_HEX_MAP.items():
        if key in norm:
            return hex_val
    return None


def storefront_products_query(db: Session):
    """المنتجات الظاهرة في المتجر: غير محذوفة + مفعّلة للمتجر + كتالوجها نشط ومفعّل للمتجر."""
    return (
        db.query(Product)
        .join(Catalog, Product.catalog_id == Catalog.id)
        .filter(
            Product.deleted_at.is_(None),
            Product.show_in_store.is_(True),
            Catalog.deleted_at.is_(None),
            Catalog.is_active.is_(True),
            Catalog.show_in_store.is_(True),
        )
    )


def serialize_storefront_products(db: Session) -> List[Dict[str, Any]]:
    """تحويل منتجات المخزن إلى صيغة واجهة المتجر مع الصور والمخزون الحي لكل مقاس."""
    products = (
        storefront_products_query(db)
        .options(
            joinedload(Product.catalog),
            selectinload(Product.colors)
            .selectinload(ProductColor.variants)
            .joinedload(ProductVariant.size),
        )
        .order_by(Product.id.desc())
        .all()
    )

    out: List[Dict[str, Any]] = []
    for p in products:
        images: List[str] = []

        def _push(img: Optional[str]) -> None:
            clean = normalize_media_path(img) if img else None
            if clean and clean not in images:
                images.append(clean)

        _push(p.main_image)

        colors_list = []
        sizes_list: List[str] = []
        total_avail = 0
        first_variant_id = None
        first_available_variant_id = None

        for c in sorted(p.colors or [], key=lambda x: x.id):
            if c.deleted_at is not None:
                continue
            color_img = normalize_media_path(c.color_image) if c.color_image else None
            variants_list = []
            for v in sorted(c.variants or [], key=lambda x: x.id):
                if v.deleted_at is not None:
                    continue
                qty = max(0, int(v.quantity_available or 0))
                total_avail += qty
                size_name = v.size.name if v.size else "موحد"
                if size_name not in sizes_list:
                    sizes_list.append(size_name)
                if first_variant_id is None:
                    first_variant_id = v.id
                if first_available_variant_id is None and qty > 0:
                    first_available_variant_id = v.id
                variants_list.append({
                    "id": v.id,
                    "size_id": v.size_id,
                    "size_name": size_name,
                    "quantity_available": qty,
                    "variant_sku": v.variant_sku,
                    "image_url": color_img,
                })
            if not variants_list:
                continue
            _push(c.color_image)
            colors_list.append({
                "id": c.id,
                "name": c.color_name,
                "color_name": c.color_name,
                "color_image": color_img,
                "hex": infer_color_hex(c.color_name),
                "variants": variants_list,
            })

        # منتج بلا أي مقاس فعلي لا يمكن طلبه، فلا يُعرض في المتجر
        if not colors_list:
            continue

        clean_faqs = []
        if isinstance(p.faqs, list):
            for idx, item in enumerate(p.faqs):
                if not isinstance(item, dict):
                    continue
                q = str(item.get("question") or "").strip()
                a = str(item.get("answer") or "").strip()
                if q and a:
                    clean_faqs.append({"id": str(item.get("id") or f"faq-{idx + 1}"), "question": q, "answer": a})

        price = float(p.selling_price or 0)
        out.append({
            "id": p.id,
            "name": p.name,
            "code": p.code,
            "sku": p.code,
            "catalog_id": p.catalog_id,
            "catalog_name": p.catalog.name if p.catalog else "",
            "category": p.catalog.name if p.catalog else "منتجات المتجر",
            "description": p.description or "",
            "price": price,
            "selling_price": price,
            "oldPrice": None,
            "stockCount": total_avail,
            "total_available": total_avail,
            "sales_count": int(p.total_sold or 0),
            "main_image": images[0] if images else FALLBACK_PRODUCT_IMAGE,
            "images": images or [FALLBACK_PRODUCT_IMAGE],
            "colors": colors_list,
            "sizes": sizes_list or ["موحد"],
            "options": [],
            "faqs": clean_faqs,
            "default_variant_id": first_available_variant_id or first_variant_id,
        })
    return out


# =============================================================================
# رموز تتبّع الطلب
# =============================================================================

def sign_order_token(order_id: int) -> str:
    msg = f"bellagio:storefront-order:{int(order_id)}".encode("utf-8")
    key = (SECRET_KEY or "bellagio-storefront").encode("utf-8")
    return hmac.new(key, msg, hashlib.sha256).hexdigest()[:32]


def verify_order_token(order_id: int, token: Any) -> bool:
    if not token or not isinstance(token, str):
        return False
    return hmac.compare_digest(sign_order_token(order_id), token.strip())


# =============================================================================
# حالة الطلب كما يراها الزبون
# =============================================================================

def map_customer_order_status(raw_status: Optional[str], delivery_status: Optional[str] = None,
                              has_private_driver: bool = False) -> Dict[str, Any]:
    s = (raw_status or "pending").strip().lower()
    ds = (delivery_status or "").strip().lower()

    def _meta(status, label, sub, stage, completed=False, cancelled=False, partial=False, dstatus=None):
        return {
            "status": status,
            "delivery_status": dstatus,
            "status_label": label,
            "status_sublabel": sub,
            "stage": stage,
            "is_completed": completed,
            "is_cancelled": cancelled,
            "is_partial_delivery": partial,
        }

    if s in ("cancelled", "canceled") or ds == "cancelled":
        return _meta("cancelled", "تم إلغاء الطلب", "تم إلغاء هذا الطلب", 0, cancelled=True,
                     dstatus="cancelled" if ds == "cancelled" else None)
    if ds == "partial_delivery":
        return _meta("delivered", "مكتمل • تم التوصيل (جزئي)",
                     "تم تسليم المنتجات المستلمة وإرجاع باقي المنتجات للمتجر", 4,
                     completed=True, partial=True, dstatus="partial_delivery")
    if s in ("delivered", "completed") or ds == "delivered":
        return _meta("delivered", "مكتمل • تم التوصيل", "تم تسليم طلبك بنجاح، نتمنى أن ينال إعجابك", 4,
                     completed=True, dstatus="delivered" if ds == "delivered" else None)
    if s == "shipped":
        if has_private_driver:
            if ds == "on_hold":
                return _meta("shipped", "في الطريق • تحت الانتظار",
                             "تم تأجيل التسليم مؤقتاً، يمكنك التواصل مع موظف التوصيل مباشرة", 3, dstatus="on_hold")
            if ds == "picked_up":
                return _meta("shipped", "في الطريق إليك",
                             "موظف التوصيل استلم طلبك وهو في طريقه إليك الآن", 3, dstatus="picked_up")
            return _meta("prepared", "جاهز للتوصيل",
                         "تم تجهيز وتغليف طلبك وبانتظار استلام موظف التوصيل", 2, dstatus=ds or "assigned")
        return _meta("shipped", "في الطريق إليك", "تم تسليم طلبك لشركة التوصيل وهو في طريقه إليك", 3)
    if s == "prepared":
        return _meta("prepared", "جاهز للتوصيل", "تم تجهيز وتغليف طلبك وبانتظار موظف التوصيل", 2)
    if s == "in_preparation":
        return _meta("in_preparation", "جاري تجهيز الطلب", "فريق المخزن يقوم بتحضير طلبك الآن", 2)
    return _meta("pending", "تم استلام الطلب", "طلبك قيد المراجعة والتأكيد من المتجر", 1)


# =============================================================================
# رسوم التوصيل
# =============================================================================

def _to_decimal(val: Any, default: Decimal) -> Decimal:
    try:
        if val is None or val == "":
            return default
        return max(Decimal("0.00"), Decimal(str(val)))
    except Exception:
        return default


# نفس القيم الافتراضية في واجهة المتجر (DEFAULT_STORE_CONFIG.checkout في builderDefaults.js)
DEFAULT_HOME_CITY = "طرابلس"
DEFAULT_INSIDE_CITY_FEE = Decimal("10")
DEFAULT_OUTSIDE_CITY_FEE = Decimal("25")


class DeliveryDestinationError(ValueError):
    """الوجهة غير موجودة في قائمة درب السبيل — رسالة الخطأ تُعرض للزبون كما هي."""


def delivery_pricing_mode(theme: Optional[dict]) -> str:
    """'darb' (الافتراضي): أسعار درب السبيل حسب المدينة والمنطقة | 'manual': داخل/خارج المدينة."""
    theme = theme if isinstance(theme, dict) else {}
    checkout_cfg = theme.get("checkout") if isinstance(theme.get("checkout"), dict) else {}
    return "manual" if checkout_cfg.get("deliveryPricing") == "manual" else "darb"


def compute_delivery_fee(theme: Optional[dict], default_fee: Any = None, *, subtotal: Decimal,
                         city: Optional[str], is_pickup: bool, area: Optional[str] = None,
                         gender: Any = None) -> Tuple[Decimal, str]:
    """
    نفس معادلة واجهة المتجر حرفياً حتى يطابق ما يدفعه الزبون ما رآه على الشاشة:
    - أسعار درب السبيل (الافتراضي): نقل بين الفروع + توصيل للباب + 10 للتوصيل النسائي.
    - أو يدوياً: داخل المدينة / خارجها.
    ثم توصيل مجاني فوق حد معيّن / استلام من الفرع.
    (default_fee محفوظ للتوافق فقط؛ الواجهة لا تعتمد عليه.)
    """
    if is_pickup:
        return Decimal("0.00"), "استلام من الفرع (مجاني)"
    theme = theme if isinstance(theme, dict) else {}
    checkout_cfg = theme.get("checkout") if isinstance(theme.get("checkout"), dict) else {}
    cart_cfg = theme.get("cart") if isinstance(theme.get("cart"), dict) else {}
    free_threshold = _to_decimal(checkout_cfg.get("freeDeliveryThreshold"), Decimal("0.00"))
    is_free = free_threshold > 0 and subtotal >= free_threshold

    if delivery_pricing_mode(theme) == "darb":
        from app.services.darb_assabil_service import darb_assabil_service, normalize_delivery_gender
        chosen_city, chosen_area = (city or "").strip(), (area or "").strip()
        gender_label = normalize_delivery_gender(gender)
        quote = darb_assabil_service.quote_delivery_fee(chosen_city, chosen_area, gender_label)
        if quote is None:
            raise DeliveryDestinationError("يرجى اختيار المدينة والمنطقة من القائمة")
        fee = Decimal("0.00") if is_free else Decimal(str(quote))
        label = "توصيل مجاني" if is_free else "توصيل"
        price = "" if is_free else f" {float(fee):g} د.ل"
        return fee, f"{label} [{gender_label}] ({chosen_city} - {chosen_area}){price}"

    # مطابق لـ mergeStoreConfig: القيمة المحفوظة، وإلا cart.deliveryFee القديمة، وإلا الافتراضي
    legacy_fee = cart_cfg.get("deliveryFee")
    inside_raw = checkout_cfg.get("insideCityFee")
    if inside_raw is None:
        inside_raw = legacy_fee
    inside_fee = _to_decimal(inside_raw, DEFAULT_INSIDE_CITY_FEE)
    outside_raw = checkout_cfg.get("outsideCityFee")
    if outside_raw is None:
        outside_raw = legacy_fee
    outside_fee = _to_decimal(outside_raw, DEFAULT_OUTSIDE_CITY_FEE)
    home_city = str(checkout_cfg.get("homeCity") or DEFAULT_HOME_CITY).strip()
    chosen_city = (city or home_city).strip()

    if is_free:
        return Decimal("0.00"), f"توصيل مجاني ({chosen_city})"
    fee = inside_fee if chosen_city == home_city else outside_fee
    return fee, f"توصيل: {chosen_city} ({float(fee):g} د.ل)"
