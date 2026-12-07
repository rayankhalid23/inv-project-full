"""
توليد وسوم Open Graph و Twitter Card ديناميكياً لروابط متجر بيلاجو والمنتجات
(/shop و /shop/bellagio و /shop?product={id})
حتى تظهر صورة المنتج أو شعار بيلاجو عند مشاركة الرابط في واتساب وفيسبوك وتيليجرام.
"""
from __future__ import annotations

import html
import re
from typing import Optional
from urllib.parse import urljoin

from sqlalchemy.orm import joinedload

from app.core.database import SessionLocal
from app.core.media import normalize_media_path
from app.models.inventory import Product
from app.models.storefront import StoreProfile

FIXED_PLATFORM_SUBTITLE = "متجر بيلاجو الإلكتروني"
_SHOP_PATH_RE = re.compile(r"^/?shop(?:/([^/?#]+))?/?$", re.IGNORECASE)

_TITLE_RE = re.compile(r"<title>.*?</title>", re.IGNORECASE | re.DOTALL)
_META_DESC_RE = re.compile(r'<meta\s+name=["\']description["\'][^>]*>', re.IGNORECASE)
_OG_TITLE_RE = re.compile(r'<meta\s+property=["\']og:title["\'][^>]*>', re.IGNORECASE)
_OG_DESC_RE = re.compile(r'<meta\s+property=["\']og:description["\'][^>]*>', re.IGNORECASE)
_OG_IMAGE_RE = re.compile(r'<meta\s+property=["\']og:image(?::[a-z_]+)?["\'][^>]*>', re.IGNORECASE)
_OG_URL_RE = re.compile(r'<meta\s+property=["\']og:url["\'][^>]*>', re.IGNORECASE)
_OG_SITE_NAME_RE = re.compile(r'<meta\s+property=["\']og:site_name["\'][^>]*>', re.IGNORECASE)
_TW_TITLE_RE = re.compile(r'<meta\s+name=["\']twitter:title["\'][^>]*>', re.IGNORECASE)
_TW_DESC_RE = re.compile(r'<meta\s+name=["\']twitter:description["\'][^>]*>', re.IGNORECASE)
_TW_IMAGE_RE = re.compile(r'<meta\s+name=["\']twitter:image["\'][^>]*>', re.IGNORECASE)
_MANIFEST_LINK_RE = re.compile(r'<link\s+rel=["\']manifest["\'][^>]*>', re.IGNORECASE)
_APPLE_TITLE_RE = re.compile(r'<meta\s+name=["\']apple-mobile-web-app-title["\'][^>]*>', re.IGNORECASE)
_APPLE_ICON_RE = re.compile(r'<link\s+rel=["\']apple-touch-icon["\'][^>]*>', re.IGNORECASE)
_THEME_COLOR_RE = re.compile(r'<meta\s+name=["\']theme-color["\'][^>]*>', re.IGNORECASE)


def extract_shop_identifier(full_path: str) -> Optional[str]:
    m = _SHOP_PATH_RE.match((full_path or "").strip())
    if not m:
        return None
    return (m.group(1) or "bellagio").strip()


def resolve_public_base_url(request) -> str:
    proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "https").split(",")[0].strip()
    host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc or "").split(",")[0].strip()
    if not host:
        return str(request.base_url).rstrip("/")
    return f"{proto}://{host}".rstrip("/")


def _to_absolute_url(base_url: str, path: Optional[str]) -> Optional[str]:
    if not path:
        return None
    val = str(path).strip()
    if not val:
        return None
    if val.startswith(("http://", "https://")):
        return val
    return urljoin(base_url.rstrip("/") + "/", val.lstrip("/"))


def resolve_storefront_og_metadata(
    *,
    store_identifier: str,
    product_id_raw: Optional[str],
    base_url: str,
    page_url: str,
    handoff_token: Optional[str] = None,
) -> Optional[dict]:
    db = SessionLocal()
    try:
        profile = db.query(StoreProfile).first()
        store_name = (profile.store_name if profile else None) or "بيلاجو"
        store_tagline = (profile.store_tagline if profile else None) or FIXED_PLATFORM_SUBTITLE
        primary_color = (profile.primary_color if profile else None) or "#800000"
        logo_url = _to_absolute_url(base_url, normalize_media_path(profile.logo_url) if profile and profile.logo_url else None)

        title = store_name
        description = store_tagline
        image_url = logo_url

        if product_id_raw and str(product_id_raw).strip().isdigit():
            pid = int(str(product_id_raw).strip())
            product = (
                db.query(Product)
                .options(joinedload(Product.colors))
                .filter(Product.id == pid, Product.deleted_at.is_(None))
                .first()
            )
            if product:
                title = f"{product.name} | {store_name}"
                price_str = f"{float(product.selling_price or 0):.0f} د.ل"
                description = f"{price_str} — {product.description[:140]}" if product.description else f"{price_str} — {store_name}"
                img_path = normalize_media_path(product.main_image) if product.main_image else None
                if not img_path and product.colors:
                    for c in product.colors:
                        if c.deleted_at is None and c.color_image:
                            img_path = normalize_media_path(c.color_image)
                            if img_path:
                                break
                if img_path:
                    image_url = _to_absolute_url(base_url, img_path)

        slug = (profile.store_slug if profile and profile.store_slug else None) or store_identifier or "bellagio"
        manifest_url = f"/shop/{slug}/manifest.json"
        if handoff_token:
            manifest_url += f"?handoff={html.escape(str(handoff_token), quote=True)}"

        # استخدام صورة OG بصيغة JPEG أبعاد 1200x630 مضمونة القبول في Meta وواتساب وآيفون
        og_img_url = f"{base_url}/shop/og-image.jpg"
        if product_id_raw and str(product_id_raw).strip().isdigit():
            og_img_url = f"{base_url}/shop/og-image.jpg?product={str(product_id_raw).strip()}"

        return {
            "title": title,
            "description": description,
            "image": og_img_url,
            "url": page_url,
            "site_name": store_name,
            "theme_color": primary_color,
            "manifest_url": manifest_url,
            "apple_icon": logo_url or f"{base_url}/favicon.svg",
        }
    finally:
        db.close()


def render_storefront_og_jpeg(product_id_raw: Optional[str] = None) -> bytes:
    """
    توليد صورة معاينة Open Graph قياسية بصيغة JPEG (1200x630) مقبولة 100% في Meta
    (فيسبوك / ماسنجر / إنستغرام / Meta Business Suite) وواتساب.
    """
    import io
    import os
    from PIL import Image, ImageOps

    W, H = 1200, 630
    db = SessionLocal()
    src_rel = None
    bg_hex = "#800000"
    try:
        profile = db.query(StoreProfile).first()
        if profile and profile.primary_color and str(profile.primary_color).startswith("#") and len(str(profile.primary_color)) == 7:
            bg_hex = str(profile.primary_color)
        if profile and profile.logo_url:
            src_rel = normalize_media_path(profile.logo_url)

        if product_id_raw and str(product_id_raw).strip().isdigit():
            pid = int(str(product_id_raw).strip())
            product = (
                db.query(Product)
                .options(joinedload(Product.colors))
                .filter(Product.id == pid, Product.deleted_at.is_(None))
                .first()
            )
            if product:
                p_img = normalize_media_path(product.main_image) if product.main_image else None
                if not p_img and product.colors:
                    for c in product.colors:
                        if c.deleted_at is None and c.color_image:
                            p_img = normalize_media_path(c.color_image)
                            if p_img:
                                break
                if p_img:
                    src_rel = p_img
    finally:
        db.close()

    try:
        r = int(bg_hex[1:3], 16)
        g = int(bg_hex[3:5], 16)
        b = int(bg_hex[5:7], 16)
    except Exception:
        r, g, b = 128, 0, 0

    canvas = Image.new("RGB", (W, H), (255, 255, 255))
    # شريط علوي وسفلي رفيع بلون هوية بيلاجو
    from PIL import ImageDraw
    draw = ImageDraw.Draw(canvas)
    draw.rectangle([0, 0, W, 14], fill=(r, g, b))
    draw.rectangle([0, H - 14, W, H], fill=(r, g, b))

    if src_rel:
        clean = str(src_rel).lstrip("/").replace("\\", "/")
        abs_path = os.path.abspath(clean)
        if os.path.isfile(abs_path):
            try:
                with Image.open(abs_path) as im:
                    im = ImageOps.exif_transpose(im)
                    if im.mode in ("RGBA", "LA", "P"):
                        bg = Image.new("RGB", im.size, (255, 255, 255))
                        rgba = im.convert("RGBA")
                        bg.paste(rgba, mask=rgba.split()[-1])
                        im = bg
                    elif im.mode != "RGB":
                        im = im.convert("RGB")
                    im.thumbnail((W - 120, H - 80), Image.Resampling.LANCZOS)
                    px = (W - im.width) // 2
                    py = (H - im.height) // 2
                    canvas.paste(im, (px, py))
            except Exception:
                pass

    buf = io.BytesIO()
    canvas.save(buf, format="JPEG", quality=86, optimize=True, subsampling="4:2:0")
    return buf.getvalue()


def inject_og_meta_into_html(raw_html: str, meta: dict) -> str:
    t = html.escape(str(meta.get("title") or "بيلاجو"), quote=True)
    d = html.escape(str(meta.get("description") or FIXED_PLATFORM_SUBTITLE), quote=True)
    img = html.escape(str(meta.get("image") or ""), quote=True)
    url = html.escape(str(meta.get("url") or ""), quote=True)
    site = html.escape(str(meta.get("site_name") or "بيلاجو"), quote=True)
    color = html.escape(str(meta.get("theme_color") or "#800000"), quote=True)
    manifest_url = html.escape(str(meta.get("manifest_url") or "/shop/bellagio/manifest.json"), quote=True)
    apple_icon = html.escape(str(meta.get("apple_icon") or "/favicon.svg"), quote=True)

    out = raw_html
    for rx in (
        _TITLE_RE, _META_DESC_RE, _OG_TITLE_RE, _OG_DESC_RE, _OG_IMAGE_RE,
        _OG_URL_RE, _OG_SITE_NAME_RE, _TW_TITLE_RE, _TW_DESC_RE, _TW_IMAGE_RE,
        _MANIFEST_LINK_RE, _APPLE_TITLE_RE, _APPLE_ICON_RE, _THEME_COLOR_RE,
    ):
        out = rx.sub("", out)

    injected = f"""
    <title>{t}</title>
    <meta name="description" content="{d}" />
    <meta name="theme-color" content="{color}" />
    <link rel="canonical" href="{url}" />
    <link rel="manifest" href="{manifest_url}" />
    <meta name="apple-mobile-web-app-title" content="{site}" />
    <link rel="apple-touch-icon" href="{apple_icon}" />
    <meta property="og:type" content="website" />
    <meta property="og:locale" content="ar_AR" />
    <meta property="og:site_name" content="{site}" />
    <meta property="og:title" content="{t}" />
    <meta property="og:description" content="{d}" />
    <meta property="og:image" content="{img}" />
    <meta property="og:image:secure_url" content="{img}" />
    <meta property="og:image:type" content="image/jpeg" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta property="og:url" content="{url}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="{t}" />
    <meta name="twitter:description" content="{d}" />
    <meta name="twitter:image" content="{img}" />
    """
    return out.replace("</head>", f"{injected}\n</head>", 1)
