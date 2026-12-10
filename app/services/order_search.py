"""
أدوات موحّدة لبحث الطلبات وتطبيع أرقام الهواتف والنصوص العربية.

تُستخدم في:
- app/services/order_service.py  (بحث صفحة المبيعات)
- app/services/delivery_service.py (بحث صفحة موظف التوصيل)
- app/routers/storefront_router.py (تطبيع الهاتف عند إنشاء طلب المتجر)
"""
import re
from typing import List
from sqlalchemy import func, or_, String

from app.models.order import Order

_ARABIC_DIGITS_TRANS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789")
_TASHKEEL_RE = re.compile(r"[\u064b-\u065f\u0670\u0640]")
# محارف Unicode المخفية التي يضيفها واتساب وتطبيقات المحادثة عند نسخ الأرقام/النصوص (مثل RLM \u200f و LRM \u200e)
_INVISIBLE_CHARS_RE = re.compile(r"[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]")


def strip_invisible_chars(text: str) -> str:
    """إزالة محارف الاتجاه المخفية (مثل U+200F من واتساب) التي تكسر البحث بصمت."""
    return _INVISIBLE_CHARS_RE.sub("", str(text or ""))


def translate_digits(text: str) -> str:
    """إزالة المحارف المخفية وتحويل الأرقام العربية-الهندية والفارسية إلى أرقام إنجليزية."""
    return strip_invisible_chars(text).translate(_ARABIC_DIGITS_TRANS)


def normalize_arabic_text(text: str) -> str:
    """توحيد الحروف العربية الشائعة في البحث: أ/إ/آ→ا ، ة→ه ، ى→ي ، وحذف التشكيل والتطويل."""
    s = translate_digits(text).strip()
    s = _TASHKEEL_RE.sub("", s)
    s = (
        s.replace("أ", "ا")
        .replace("إ", "ا")
        .replace("آ", "ا")
        .replace("ٱ", "ا")
        .replace("ة", "ه")
        .replace("ى", "ي")
    )
    return re.sub(r"\s+", " ", s).strip()


def sql_normalize_arabic(col):
    """تعبير SQL (متوافق مع MySQL وSQLite) لتوحيد الحروف العربية في عمود نصي."""
    expr = func.coalesce(col, "")
    for src, dst in (
        ("أ", "ا"),
        ("إ", "ا"),
        ("آ", "ا"),
        ("ٱ", "ا"),
        ("ة", "ه"),
        ("ى", "ي"),
        ("ـ", ""),
    ):
        expr = func.replace(expr, src, dst)
    return expr


def extract_phone_search_variants(raw_query: str) -> List[str]:
    """
    توليد جميع الصيغ المكافئة لرقم الهاتف الليبي أثناء البحث:
    مثال: '+218912906248' أو '218 91-290-6248' أو '00218912906248' أو '0912906248' أو '912906248'
    تنتج كلها ['0912906248', '912906248', '218912906248', '+218912906248'] فتطابق أي صيغة محفوظة.
    """
    clean = translate_digits(raw_query).strip()
    # نتأكد أن النص لا يحتوي على حروف أبجدية (حتى لا نخلط رقم تتبع مثل SH2745134 برقم هاتف)
    if any(ch.isalpha() for ch in clean):
        return []

    digits = re.sub(r"\D+", "", clean)
    if len(digits) < 4:
        return []

    variants: List[str] = []

    def _add(val: str) -> None:
        if val and val not in variants:
            variants.append(val)

    _add(digits)

    core = None
    if digits.startswith("00218") and len(digits) > 5:
        core = digits[5:].lstrip("0") or digits[5:]
    elif digits.startswith("218") and len(digits) >= 10:
        core = digits[3:].lstrip("0") or digits[3:]
    elif digits.startswith("09") and len(digits) >= 6:
        core = digits[1:]
    elif digits.startswith("9") and len(digits) >= 6:
        core = digits

    if core:
        _add(f"0{core}")
        _add(core)
        _add(f"218{core}")
        _add(f"+218{core}")

    return variants


def normalize_libyan_phone_for_storage(raw_phone: str) -> str:
    """
    تطبيع رقم الهاتف عند الحفظ من المتجر الإلكتروني:
    '+218 91-290-6248' / '00218912906248' / '218912906248' / '912906248' -> '0912906248'
    """
    clean = translate_digits(raw_phone).strip()
    if not clean:
        return ""
    digits = re.sub(r"\D+", "", clean)
    if digits.startswith("00218"):
        rest = digits[5:]
        if rest.startswith("09") and len(rest) == 10:
            return rest
        if rest.startswith("9") and len(rest) == 9:
            return f"0{rest}"
    elif digits.startswith("218"):
        rest = digits[3:]
        if rest.startswith("09") and len(rest) == 10:
            return rest
        if rest.startswith("9") and len(rest) == 9:
            return f"0{rest}"
    elif digits.startswith("09") and len(digits) == 10:
        return digits
    elif digits.startswith("9") and len(digits) == 9:
        return f"0{digits}"
    return clean[:30]


def build_order_search_filter(search: str, *, include_extended_fields: bool = True):
    """
    بناء شرط SQLAlchemy شامل للبحث في الطلبات:
    - توحيد الحروف العربية (أ/إ/آ→ا، ة→ه، ى→ي)
    - دعم صيغ الهاتف الليبي (+218 / 00218 / 218 / 09 / 9 / مسافات / شرطات / أرقام عربية)
    - دعم رقم الطلب مع أو بدون '#' (مثلاً '#3199' أو '3199')
    - دعم رقم التتبع (tracking_number) والملاحظات والمدينة والمنطقة ومعلومات التوصيل
    """
    raw = strip_invisible_chars(search).strip()
    clean = translate_digits(raw)
    norm_ar = normalize_arabic_text(raw)

    raw_like = f"%{raw}%"
    clean_like = f"%{clean}%"
    norm_like = f"%{norm_ar}%"

    # إزالة المسافات والشرطات من عمود الهواتف أثناء المطابقة
    phones_cast = func.cast(Order.customer_phones, String)
    phones_compact = func.replace(func.replace(phones_cast, " ", ""), "-", "")

    conditions = [
        Order.customer_name.ilike(raw_like),
        Order.address.ilike(raw_like),
        phones_cast.ilike(raw_like),
        phones_compact.ilike(clean_like),
    ]

    if norm_ar:
        conditions.append(sql_normalize_arabic(Order.customer_name).ilike(norm_like))
        conditions.append(sql_normalize_arabic(Order.address).ilike(norm_like))

    if clean != raw:
        conditions.append(Order.customer_name.ilike(clean_like))
        conditions.append(phones_cast.ilike(clean_like))

    if include_extended_fields:
        conditions.extend([
            Order.social_media_source.ilike(raw_like),
            Order.tracking_number.ilike(clean_like),
            Order.delivery_info.ilike(raw_like),
            Order.notes.ilike(raw_like),
            Order.customer_city.ilike(raw_like),
            Order.customer_area.ilike(raw_like),
        ])
        if norm_ar:
            conditions.extend([
                sql_normalize_arabic(Order.social_media_source).ilike(norm_like),
                sql_normalize_arabic(Order.delivery_info).ilike(norm_like),
                sql_normalize_arabic(Order.notes).ilike(norm_like),
                sql_normalize_arabic(Order.customer_city).ilike(norm_like),
                sql_normalize_arabic(Order.customer_area).ilike(norm_like),
            ])
    else:
        conditions.append(Order.tracking_number.ilike(clean_like))

    # صيغ أرقام الهواتف (+218 / 218 / 09 / 9 ...)
    for phone_variant in extract_phone_search_variants(raw):
        conditions.append(phones_compact.ilike(f"%{phone_variant}%"))

    # رقم الطلب (يدعم '3199' و '#3199')
    id_candidate = clean.lstrip("#").strip()
    if id_candidate.isdigit() and len(id_candidate) <= 9:
        conditions.append(Order.id == int(id_candidate))

    return or_(*conditions)
