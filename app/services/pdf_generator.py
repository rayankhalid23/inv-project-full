import os
import io
import hashlib
from functools import lru_cache
from concurrent.futures import ThreadPoolExecutor
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from reportlab.lib import colors
from reportlab.lib.units import cm
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
import arabic_reshaper
from bidi.algorithm import get_display

# --- إعداد المسارات والألوان ---
BASE_DIR = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
FONT_PATH = os.path.join(BASE_DIR, "static", "fonts", "Amiri-Regular.ttf")
PDF_THUMB_CACHE_DIR = os.path.join(BASE_DIR, "static", "temp", "pdf_thumbs")
os.makedirs(PDF_THUMB_CACHE_DIR, exist_ok=True)
MAROON_COLOR = colors.HexColor("#800000") # اللون العنابي للهوية البصرية

# تسجيل الخط العربي
try:
    pdfmetrics.registerFont(TTFont('Amiri', FONT_PATH))
    ARABIC_FONT = "Amiri"
except Exception:
    ARABIC_FONT = "Helvetica"

@lru_cache(maxsize=4096)
def format_ar(text):
    if not text: return ""
    # إعادة تشكيل النص العربي ومعالجة اتجاه الكتابة مع تخزين مؤقت LRU لمنع آلاف التكرارات
    reshaped_text = arabic_reshaper.reshape(str(text))
    return get_display(reshaped_text)

def get_absolute_path(relative_path):
    """تحويل المسار النسبي أو الرابط الكامل إلى مسار مطلق على القرص ليتمكن النظام من قراءة الصورة"""
    if not relative_path: return None
    clean_path = str(relative_path).strip().replace('\\', '/')
    # إذا كان رابطاً كاملاً يحتوي على الدومين (http:// أو https://) نأخذ المسار النسبي فقط
    if clean_path.startswith('http://') or clean_path.startswith('https://'):
        without_scheme = clean_path.split('://', 1)[1]
        clean_path = without_scheme.split('/', 1)[1] if '/' in without_scheme else clean_path
    clean_path = clean_path.lstrip('/')
    abs_path = os.path.join(BASE_DIR, clean_path)
    return abs_path if os.path.exists(abs_path) else None

def wrap_sizes_lines(canvas_obj, sizes_list, prefix, max_width, font, font_size, max_lines=2):
    """يلف قائمة المقاسات على عدة أسطر تبقى داخل حدود الكرت بدل ما تطلع برّا حدوده.
    لو المقاسات كتيرة وما تكفيش max_lines سطر، يقتطع الباقي ويعرض "+N" بدل ما يفيض."""
    if not sizes_list:
        return [format_ar(prefix.strip())]

    def width_of(text):
        return canvas_obj.stringWidth(format_ar(text), font, font_size)

    def render(items, is_first, suffix=""):
        text = " - ".join(items) + suffix
        return (prefix + text) if is_first else text

    # لفّ طبيعي: كل سطر يمتلئ بأكبر عدد عناصر يدخل داخل العرض المتاح
    lines_items = []
    remaining = list(sizes_list)
    while remaining:
        is_first = len(lines_items) == 0
        current = []
        while remaining:
            trial = current + [remaining[0]]
            if current and width_of(render(trial, is_first)) > max_width:
                break
            current.append(remaining.pop(0))
        lines_items.append(current)

    if len(lines_items) <= max_lines:
        return [format_ar(render(items, i == 0)) for i, items in enumerate(lines_items)]

    # المقاسات أكتر من الأسطر المسموح بيها — نقتطع ونعرض "+N" بدل الفيضان برّا الكرت
    kept = lines_items[:max_lines]
    leftover_count = sum(len(items) for items in lines_items[max_lines:])

    last_idx = max_lines - 1
    last_items = kept[last_idx]
    is_first_last = last_idx == 0
    extra = leftover_count
    while last_items and width_of(render(last_items, is_first_last, f" +{extra}")) > max_width:
        last_items = last_items[:-1]
        extra += 1

    result = []
    for i in range(max_lines):
        if i == last_idx:
            if last_items:
                result.append(format_ar(render(last_items, is_first_last, f" +{extra}")))
            else:
                result.append(format_ar((prefix + f"+{extra}") if is_first_last else f"+{extra}"))
        else:
            result.append(format_ar(render(kept[i], i == 0)))
    return result

def _normalize_wanted_sizes(size_name=None, size_names=None):
    """يوحّد مدخل المقاس (نص مفرد قديم أو قائمة مقاسات جديدة) إلى مجموعة
    أسماء منسّقة (casefold + trim) تُستخدم للمطابقة، بدون التأثير على الاستخدام
    القديم بمقاس واحد (نص)."""
    wanted = set()
    if isinstance(size_names, (list, tuple, set)):
        for s in size_names:
            if isinstance(s, str) and s.strip():
                wanted.add(s.strip().casefold())
    if isinstance(size_name, str) and size_name.strip():
        wanted.add(size_name.strip().casefold())
    return wanted


def build_catalog_display_list(products, size_name=None, size_names=None):
    """يبني قائمة الكروت المراد رسمها في الـ PDF.

    `size_name`: (مقاس واحد، للتوافق مع الاستخدام القديم) حين يُمرَّر، يُرسم
    المقاس المطلوب فقط ولا تظهر إلا الألوان التي تملكه فعلاً.
    `size_names`: قائمة مقاسات متعددة — تعمل بنفس المنطق لكن تسمح باختيار أكثر
    من مقاس معاً (أي مقاس من القائمة يُطابق). بدونهما كان تصدير "فلترة حسب
    المقاس" يخرج بكل مقاسات المنتج، فيبدو الفلتر كأنه لم يُطبَّق إطلاقاً.

    قاعدة المخزون: الكتالوج يعكس فقط ما هو متوفر للبيع فعلاً.
    - المقاس الذي نفدت كميته (quantity_available <= 0) لا يظهر.
    - اللون الذي نفدت كل مقاساته لا يظهر له كرت.
    - المنتج الذي نفدت كل ألوانه لا يظهر إطلاقاً.
    (quantity_available صافٍ بعد الحجز، فالمحجوز لطلبات لا يُحسب متوفراً.)
    """
    wanted_sizes = _normalize_wanted_sizes(size_name, size_names)

    display_list = []
    for product in products:
        for color in getattr(product, 'colors', []):
            if getattr(color, 'deleted_at', None):
                continue

            # نستبعد المتغيرات المحذوفة أو التي نفدت كميتها أو مقاسها محذوف
            variants = [v for v in getattr(color, 'variants', [])
                        if not getattr(v, 'deleted_at', None)
                        and (getattr(v, 'quantity_available', 0) or 0) > 0
                        and not (v.size is not None and getattr(v.size, 'deleted_at', None))]

            if wanted_sizes:
                variants = [v for v in variants
                            if v.size and (v.size.name or '').strip().casefold() in wanted_sizes]

            if not variants:
                continue

            sizes_list = [v.size.name for v in variants if v.size]

            # تحديد مسار الصورة
            img_path = getattr(color, 'color_image', None) or getattr(product, 'main_image', None)

            display_list.append({
                "name": getattr(product, 'name', 'N/A'),
                "color_name": getattr(color, 'color_name', ''),
                "sizes_list": sizes_list,
                "price": getattr(product, 'selling_price', '0.00'),
                "ref": getattr(product, 'reference', f"ID: {product.id}"),
                "img": img_path
            })

    return display_list


def _prepare_thumb_bytes(img_path, max_w_px=260, max_h_px=260, quality=58):
    """
    تجهيز صورة مصغرة بصيغة JPEG عالية الحدة ومضغوطة (LANCZOS + optimize + 4:2:0)
    في الذاكرة مع كاش دائم على القرص — تقلل حجم الـ PDF بنسبة ~50-65% مع نفس الوضوح البصري.
    """
    if not img_path or not os.path.exists(img_path):
        return None
    try:
        st = os.stat(img_path)
        cache_key = hashlib.md5(f"{img_path}|{st.st_mtime_ns}|{st.st_size}|{max_w_px}x{max_h_px}q{quality}v2".encode("utf-8")).hexdigest()
        cache_file = os.path.join(PDF_THUMB_CACHE_DIR, f"{cache_key}.jpg")
        if os.path.exists(cache_file):
            with open(cache_file, "rb") as f:
                return f.read()

        from PIL import Image as PILImage, ImageOps as PILImageOps
        with PILImage.open(img_path) as img:
            img = PILImageOps.exif_transpose(img)
            if img.format == "JPEG":
                try:
                    img.draft("RGB", (max_w_px * 2, max_h_px * 2))
                except Exception:
                    pass
            resample_filter = getattr(PILImage, "Resampling", PILImage).LANCZOS
            img.thumbnail((max_w_px, max_h_px), resample_filter)
            if img.mode in ("RGBA", "LA", "P"):
                bg = PILImage.new("RGB", img.size, (255, 255, 255))
                im_rgba = img.convert("RGBA")
                bg.paste(im_rgba, mask=im_rgba.split()[-1])
                img = bg
            elif img.mode != "RGB":
                img = img.convert("RGB")
            buf = io.BytesIO()
            img.save(buf, "JPEG", quality=quality, optimize=True, subsampling="4:2:0")
            data = buf.getvalue()
            try:
                with open(cache_file, "wb") as f:
                    f.write(data)
            except Exception:
                pass
            return data
    except Exception:
        return None


def _preload_images_parallel(items, max_w_px=260, max_h_px=260, quality=58):
    """معالجة وتصغير جميع الصور الفريدة بالتوازي على عدة خيوط قبل بدء الرسم."""
    unique_paths = {}
    for it in items:
        raw = it.get("img")
        if raw and raw not in unique_paths:
            abs_p = get_absolute_path(raw)
            if abs_p:
                unique_paths[raw] = abs_p

    if not unique_paths:
        return {}

    abs_list = list(set(unique_paths.values()))
    workers = min(8, max(2, len(abs_list)))
    bytes_by_abs = {}
    with ThreadPoolExecutor(max_workers=workers) as pool:
        results = pool.map(lambda p: _prepare_thumb_bytes(p, max_w_px=max_w_px, max_h_px=max_h_px, quality=quality), abs_list)
        for abs_p, raw_bytes in zip(abs_list, results):
            if raw_bytes:
                bytes_by_abs[abs_p] = raw_bytes

    return {raw: bytes_by_abs.get(abs_p) for raw, abs_p in unique_paths.items()}


def generate_catalog_pdf(products_or_display_list, output_path, size_name=None, display_list=None, size_names=None, compact=False):
    """توليد PDF الكتالوج بسرعة عالية مع دعم النسخة العادية (4 كروت/صفحة) والخفيفة (6 كروت/صفحة)."""
    c = canvas.Canvas(output_path, pagesize=A4, pageCompression=1)
    width, height = A4

    # إعدادات التنسيق (كارت المنتج)
    margin = 1.0 * cm if compact else 1.2 * cm
    card_width = (width - 3 * margin) / 2  # عمودين في الصفحة
    card_height = 7.6 * cm if compact else 10.5 * cm
    gap = 0.35 * cm if compact else 0.5 * cm
    header_h = 2.8 * cm if compact else 3.8 * cm
    start_y = height - header_h - (0.6 * cm if compact else 1.4 * cm)
    y_position = start_y

    def draw_header(canvas_obj):
        canvas_obj.setFillColor(MAROON_COLOR)
        canvas_obj.rect(0, height - header_h, width, header_h, fill=1, stroke=0)

        canvas_obj.setFillColor(colors.white)
        canvas_obj.setFont("Helvetica-Bold", 22 if compact else 28)
        canvas_obj.drawCentredString(width / 2, height - (1.4 * cm if compact else 1.8 * cm), "BELLAGIO")

        canvas_obj.setFont("Helvetica", 10 if compact else 12)
        canvas_obj.drawCentredString(width / 2, height - (2.2 * cm if compact else 2.8 * cm), "PREMIUM COLLECTION")

    draw_header(c)

    if display_list is not None:
        items = display_list
    else:
        items = build_catalog_display_list(products_or_display_list, size_name=size_name, size_names=size_names)

    # تحميل وتصغير كل الصور بالتوازي في الذاكرة
    if compact:
        preloaded_images = _preload_images_parallel(items, max_w_px=210, max_h_px=210, quality=52)
    else:
        preloaded_images = _preload_images_parallel(items, max_w_px=260, max_h_px=260, quality=58)

    img_area_height = 3.8 * cm if compact else 6.0 * cm
    avail_green = colors.HexColor("#15803D")

    for i, item in enumerate(items):
        if y_position < card_height + margin:
            c.showPage()
            draw_header(c)
            y_position = start_y

        col = i % 2
        current_x = margin if col == 0 else margin + card_width + margin

        # --- مظهر كرت المنتج ---
        c.setStrokeColor(colors.lightgrey)
        c.setFillColor(colors.white)
        c.roundRect(current_x, y_position - card_height, card_width, card_height, 10 if compact else 12, stroke=1, fill=1)

        # --- رسم الصورة من الذاكرة مباشرة ---
        img_bytes = preloaded_images.get(item.get('img'))
        if img_bytes:
            try:
                img_reader = ImageReader(io.BytesIO(img_bytes))
                c.drawImage(img_reader, current_x + 0.2 * cm, y_position - img_area_height - 0.18 * cm,
                            width=card_width - 0.4 * cm, height=img_area_height, preserveAspectRatio=True)
            except Exception:
                c.setFillColor(colors.grey)
                c.drawCentredString(current_x + card_width / 2, y_position - img_area_height / 2, "Image Error")
        else:
            c.setFillColor(colors.lightgrey)
            c.drawCentredString(current_x + card_width / 2, y_position - img_area_height / 2, format_ar("بدون صورة"))

        # --- شارة التوفر ---
        c.setFillColor(avail_green)
        c.setFont(ARABIC_FONT, 8 if compact else 9)
        c.drawString(current_x + 0.35 * cm, y_position - (img_area_height + (0.65 * cm if compact else 0.8 * cm)), format_ar("متوفر"))

        # --- عرض البيانات ---
        c.setFillColor(colors.black)
        if compact:
            c.setFont(ARABIC_FONT, 10)
            c.drawRightString(current_x + card_width - 0.35 * cm, y_position - 4.45 * cm, format_ar(item['name']))

            c.setFont(ARABIC_FONT, 8)
            c.setFillColor(colors.grey)
            c.drawRightString(current_x + card_width - 0.35 * cm, y_position - 5.0 * cm, format_ar(f"اللون: {item['color_name']}"))

            c.setFillColor(MAROON_COLOR)
            c.setFont(ARABIC_FONT, 8.5)
            sizes_max_width = card_width - 0.7 * cm
            sizes_lines = wrap_sizes_lines(c, item['sizes_list'], "المقاسات: ", sizes_max_width, ARABIC_FONT, 8.5, max_lines=2)
            for line_idx, line_text in enumerate(sizes_lines):
                c.drawRightString(current_x + card_width - 0.35 * cm, y_position - 5.55 * cm - (line_idx * 0.38 * cm), line_text)

            c.setFillColor(colors.black)
            c.setFont("Helvetica-Bold", 11)
            c.drawRightString(current_x + card_width - 0.35 * cm, y_position - 6.75 * cm, f"LYD {item['price']}")

            c.setFont("Helvetica", 6.5)
            c.setFillColor(colors.grey)
            c.drawString(current_x + 0.35 * cm, y_position - 7.2 * cm, f"REF: {item['ref']}")
        else:
            c.setFont(ARABIC_FONT, 12)
            c.drawRightString(current_x + card_width - 0.5 * cm, y_position - 6.8 * cm, format_ar(item['name']))

            c.setFont(ARABIC_FONT, 9)
            c.setFillColor(colors.grey)
            c.drawRightString(current_x + card_width - 0.5 * cm, y_position - 7.5 * cm, format_ar(f"اللون: {item['color_name']}"))

            c.setFillColor(MAROON_COLOR)
            c.setFont(ARABIC_FONT, 10)
            sizes_max_width = card_width - 1 * cm
            sizes_lines = wrap_sizes_lines(c, item['sizes_list'], "المقاسات: ", sizes_max_width, ARABIC_FONT, 10)
            sizes_line_height = 0.45 * cm
            for line_idx, line_text in enumerate(sizes_lines):
                c.drawRightString(current_x + card_width - 0.5 * cm, y_position - 8.2 * cm - (line_idx * sizes_line_height), line_text)

            c.setFillColor(colors.black)
            c.setFont("Helvetica-Bold", 14)
            c.drawRightString(current_x + card_width - 0.5 * cm, y_position - 9.2 * cm, f"LYD {item['price']}")

            c.setFont("Helvetica", 7)
            c.setFillColor(colors.grey)
            c.drawString(current_x + 0.5 * cm, y_position - 10 * cm, f"REF: {item['ref']}")

        if col == 1:
            y_position -= (card_height + gap)

    c.save()


def generate_catalog_images(display_list, output_dir, compact=False):
    """
    توليد صفحات الكتالوج كصور JPEG جاهزة للمشاركة مباشرة في Meta / واتساب / ماسنجر / إنستغرام
    بنفس تصميم وهوية بيلاجو (صورة كل لون متوفر + الاسم + اللون + متوفر + المقاسات + السعر + كود REF).
    """
    from PIL import Image as PILImage, ImageDraw, ImageFont, ImageOps, features as PILFeatures

    # إذا كان Pillow مبنياً مع libraqm (HarfBuzz/FriBidi على لينكس)، فهو يشكّل ويُرتّب
    # العربية تلقائياً بـ direction="rtl" — استخدام format_ar معه يقلب الحروف مرتين!
    use_raqm = bool(PILFeatures.check("raqm"))

    os.makedirs(output_dir, exist_ok=True)
    W, H = 900, 1260
    cols = 2
    rows = 3 if compact else 2
    per_page = cols * rows

    header_h = 108 if compact else 132
    margin_x = 28
    gap_x = 22
    gap_y = 20 if compact else 24
    margin_bottom = 26

    card_w = (W - (2 * margin_x) - gap_x) // 2
    avail_h = H - header_h - 24 - margin_bottom - ((rows - 1) * gap_y)
    card_h = avail_h // rows

    def _load_font(size):
        try:
            return ImageFont.truetype(FONT_PATH, size)
        except Exception:
            return ImageFont.load_default()

    f_brand = _load_font(42 if not compact else 36)
    f_sub = _load_font(18 if not compact else 15)
    f_name = _load_font(22 if not compact else 18)
    f_meta = _load_font(17 if not compact else 14)
    f_sizes = _load_font(18 if not compact else 15)
    f_price = _load_font(24 if not compact else 20)
    f_ref = _load_font(14 if not compact else 12)

    img_box_h = int(card_h * (0.52 if compact else 0.57))
    preloaded = _preload_images_parallel(
        display_list,
        max_w_px=card_w - 20,
        max_h_px=img_box_h - 12,
        quality=82,
    )

    def _ar_width(draw, text, font):
        if use_raqm:
            return draw.textlength(str(text), font=font, direction="rtl")
        return draw.textlength(format_ar(text), font=font)

    def _draw_ar_right(draw, x_right, y, text, font, fill):
        if use_raqm:
            s = str(text)
            bbox = draw.textbbox((0, 0), s, font=font, direction="rtl")
            tw = bbox[2] - bbox[0]
            draw.text((x_right - tw, y), s, font=font, fill=fill, direction="rtl")
        else:
            shaped = format_ar(text)
            bbox = draw.textbbox((0, 0), shaped, font=font)
            tw = bbox[2] - bbox[0]
            draw.text((x_right - tw, y), shaped, font=font, fill=fill)

    def _draw_ar_centered(draw, box_x, box_w, y, text, font, fill):
        tw = _ar_width(draw, text, font)
        if use_raqm:
            draw.text((box_x + (box_w - tw) / 2, y), str(text), font=font, fill=fill, direction="rtl")
        else:
            draw.text((box_x + (box_w - tw) / 2, y), format_ar(text), font=font, fill=fill)

    def _fit_sizes_text(draw, sizes_list, max_w, font):
        if not sizes_list:
            return "المقاسات: متوفرة"
        prefix = "المقاسات: "
        kept = []
        for idx, s in enumerate(sizes_list):
            trial = prefix + " - ".join(kept + [s])
            if _ar_width(draw, trial, font) > max_w and kept:
                rem = len(sizes_list) - idx
                return prefix + " - ".join(kept) + f" +{rem}"
            kept.append(s)
        return prefix + " - ".join(kept)

    saved_files = []
    total_pages = (len(display_list) + per_page - 1) // per_page

    for page_idx in range(total_pages):
        page_items = display_list[page_idx * per_page : (page_idx + 1) * per_page]
        canvas_img = PILImage.new("RGB", (W, H), (248, 250, 252))
        draw = ImageDraw.Draw(canvas_img)

        # هيدر بيلاجو العنابي
        draw.rectangle([0, 0, W, header_h], fill=(128, 0, 0))
        bw = draw.textlength("BELLAGIO", font=f_brand)
        draw.text(((W - bw) / 2, 16 if compact else 24), "BELLAGIO", font=f_brand, fill=(255, 255, 255))
        sub_txt = f"PREMIUM COLLECTION  •  {page_idx + 1}/{total_pages}"
        sw = draw.textlength(sub_txt, font=f_sub)
        draw.text(((W - sw) / 2, 68 if compact else 82), sub_txt, font=f_sub, fill=(245, 225, 225))

        for idx_on_page, item in enumerate(page_items):
            r = idx_on_page // cols
            c_idx = idx_on_page % cols
            # في العربية: العمود الأول يمين والعمود الثاني يسار
            x = (W - margin_x - card_w) if c_idx == 0 else margin_x
            y = header_h + 24 + r * (card_h + gap_y)

            draw.rounded_rectangle(
                [x, y, x + card_w, y + card_h],
                radius=18,
                fill=(255, 255, 255),
                outline=(226, 232, 240),
                width=2,
            )

            # الصورة
            img_bytes = preloaded.get(item.get("img"))
            if img_bytes:
                try:
                    with PILImage.open(io.BytesIO(img_bytes)) as pim:
                        pim = ImageOps.exif_transpose(pim).convert("RGB")
                        pim.thumbnail((card_w - 20, img_box_h - 14), PILImage.Resampling.LANCZOS)
                        px = x + (card_w - pim.width) // 2
                        py = y + 10 + (img_box_h - 14 - pim.height) // 2
                        canvas_img.paste(pim, (px, py))
                except Exception:
                    pass

            # شارة "متوفر" الخضراء
            badge_y = y + 14
            badge_x = x + 14
            draw.rounded_rectangle([badge_x, badge_y, badge_x + 76, badge_y + 28], radius=12, fill=(220, 252, 231))
            _draw_ar_centered(draw, badge_x, 76, badge_y + 4, "متوفر", f_ref, (21, 128, 61))

            # تفاصيل المنتج
            text_y = y + img_box_h + (6 if compact else 10)
            xr = x + card_w - 16
            max_tw = card_w - 32

            name_str = str(item.get("name") or "")[:34]
            _draw_ar_right(draw, xr, text_y, name_str, f_name, (15, 23, 42))

            color_y = text_y + (28 if compact else 36)
            _draw_ar_right(draw, xr, color_y, f"اللون: {item.get('color_name') or ''}", f_meta, (100, 116, 139))

            sizes_y = color_y + (24 if compact else 32)
            sizes_str = _fit_sizes_text(draw, item.get("sizes_list") or [], max_tw, f_sizes)
            _draw_ar_right(draw, xr, sizes_y, sizes_str, f_sizes, (128, 0, 0))

            footer_y = y + card_h - (36 if compact else 46)
            price_str = f"LYD {item.get('price', '0')}"
            pw = draw.textlength(price_str, font=f_price)
            draw.text((xr - pw, footer_y), price_str, font=f_price, fill=(15, 23, 42))

            ref_str = f"REF: {item.get('ref', '')}"
            draw.text((x + 16, footer_y + (6 if compact else 8)), ref_str, font=f_ref, fill=(148, 163, 184))

        filename = f"page_{page_idx + 1:02d}.jpg"
        out_path = os.path.join(output_dir, filename)
        canvas_img.save(out_path, "JPEG", quality=82, optimize=True, subsampling="4:2:0")
        saved_files.append(filename)

    return saved_files