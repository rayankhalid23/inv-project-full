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


def _preload_images_parallel(items):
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
        results = pool.map(_prepare_thumb_bytes, abs_list)
        for abs_p, raw_bytes in zip(abs_list, results):
            if raw_bytes:
                bytes_by_abs[abs_p] = raw_bytes

    return {raw: bytes_by_abs.get(abs_p) for raw, abs_p in unique_paths.items()}


def generate_catalog_pdf(products_or_display_list, output_path, size_name=None, display_list=None, size_names=None):
    """توليد PDF الكتالوج بسرعة عالية (معالجة صور متوازية + كاش دائم + ضغط PDF)."""
    c = canvas.Canvas(output_path, pagesize=A4, pageCompression=1)
    width, height = A4
    
    # إعدادات التنسيق (كارت المنتج)
    margin = 1.2 * cm
    card_width = (width - 3 * margin) / 2 # عمودين في الصفحة
    card_height = 10.5 * cm 
    gap = 0.5 * cm
    y_position = height - 5.2 * cm

    def draw_header(canvas_obj):
        # 1. خلفية العنوان (مستطيل عنابي)
        canvas_obj.setFillColor(MAROON_COLOR)
        canvas_obj.rect(0, height - 3.8*cm, width, 3.8*cm, fill=1, stroke=0)
        
        # 2. نصوص العنوان باللون الأبيض
        canvas_obj.setFillColor(colors.white)
        canvas_obj.setFont("Helvetica-Bold", 28)
        canvas_obj.drawCentredString(width/2, height - 1.8*cm, "BELLAGIO")
        
        canvas_obj.setFont("Helvetica", 12)
        canvas_obj.drawCentredString(width/2, height - 2.8*cm, "PREMIUM COLLECTION")

    draw_header(c)

    # إذا مُرِّرت display_list جاهزة نستخدمها مباشرة (لا نُعيد بناءها)
    # وإلا نبنيها من قائمة المنتجات ORM
    if display_list is not None:
        items = display_list
    else:
        items = build_catalog_display_list(products_or_display_list, size_name=size_name, size_names=size_names)

    # تحميل وتصغير كل الصور بالتوازي في الذاكرة (بدون ملفات مؤقتة)
    preloaded_images = _preload_images_parallel(items)

    for i, item in enumerate(items):
        if y_position < card_height + margin:
            c.showPage()
            draw_header(c)
            y_position = height - 5.2 * cm

        col = i % 2
        current_x = margin if col == 0 else margin + card_width + margin

        # --- مظهر كرت المنتج ---
        c.setStrokeColor(colors.lightgrey)
        c.setFillColor(colors.white)
        c.roundRect(current_x, y_position - card_height, card_width, card_height, 12, stroke=1, fill=1)

        # --- رسم الصورة من الذاكرة مباشرة ---
        img_area_height = 6 * cm
        img_bytes = preloaded_images.get(item.get('img'))
        
        if img_bytes:
            try:
                img_reader = ImageReader(io.BytesIO(img_bytes))
                c.drawImage(img_reader, current_x + 0.2*cm, y_position - img_area_height - 0.2*cm,
                            width=card_width-0.4*cm, height=img_area_height, preserveAspectRatio=True)
            except Exception:
                c.setFillColor(colors.grey)
                c.drawCentredString(current_x + card_width/2, y_position - 3*cm, "Image Error")
        else:
            c.setFillColor(colors.lightgrey)
            c.drawCentredString(current_x + card_width/2, y_position - 3*cm, format_ar("بدون صورة"))

        # --- عرض البيانات ---
        c.setFillColor(colors.black)
        
        # 1. اسم المنتج (عربي)
        c.setFont(ARABIC_FONT, 12)
        c.drawRightString(current_x + card_width - 0.5*cm, y_position - 6.8*cm, format_ar(item['name']))

        # 2. اللون (رمادي)
        c.setFont(ARABIC_FONT, 9)
        c.setFillColor(colors.grey)
        c.drawRightString(current_x + card_width - 0.5*cm, y_position - 7.5*cm, format_ar(f"اللون: {item['color_name']}"))
        
        # 3. المقاسات مع لفّ النص على عدة أسطر
        c.setFillColor(MAROON_COLOR)
        c.setFont(ARABIC_FONT, 10)
        sizes_max_width = card_width - 1 * cm
        sizes_lines = wrap_sizes_lines(c, item['sizes_list'], "المقاسات: ", sizes_max_width, ARABIC_FONT, 10)
        sizes_line_height = 0.45 * cm
        for line_idx, line_text in enumerate(sizes_lines):
            c.drawRightString(current_x + card_width - 0.5*cm, y_position - 8.2*cm - (line_idx * sizes_line_height), line_text)

        # 4. السعر
        c.setFillColor(colors.black)
        c.setFont("Helvetica-Bold", 14)
        c.drawRightString(current_x + card_width - 0.5*cm, y_position - 9.2*cm, f"LYD {item['price']}")

        # 5. كود المنتج
        c.setFont("Helvetica", 7)
        c.setFillColor(colors.grey)
        c.drawString(current_x + 0.5*cm, y_position - 10*cm, f"REF: {item['ref']}")

        if col == 1:
            y_position -= (card_height + gap)

    c.save()