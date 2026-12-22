"""
صفحة عرض الكتالوج المشترك (/p/<token>.pdf).

المتصفح الداخلي في واتساب وفيسبوك على أندرويد لا يعرض ملفات PDF، فيظهر
الرابط للزبون كأنه لا يفتح. الحل: نحوّل صفحات الملف إلى صور ونعرضها في صفحة
HTML عادية بدون أي JavaScript، مع زر لتنزيل الملف الأصلي.

الصور تُولّد مرة واحدة بجانب الملف، وتُمسح معه بعد 7 أيام.
"""
import os
import shutil
import threading
import uuid

import pypdfium2 as pdfium

SHARED_PDF_DIR = os.path.join("static", "temp", "shared_pdfs")
PAGE_WIDTH_PX = 1080
# صورة معاينة الرابط تبقى JPEG لأن معاينة المحادثات لا تضمن دعم WebP
PREVIEW_IMAGE = "preview.jpg"

# مكتبة PDFium ليست آمنة مع الخيوط المتوازية
_render_lock = threading.Lock()


def pdf_path_for(token: str) -> str:
    return os.path.join(SHARED_PDF_DIR, f"{token}.pdf")


def pages_dir_for(token: str) -> str:
    return os.path.join(SHARED_PDF_DIR, f"{token}_pages")


def _list_pages(pages_dir: str) -> list:
    if not os.path.isdir(pages_dir):
        return []
    return sorted(n for n in os.listdir(pages_dir) if n.endswith(".webp"))


def ensure_page_images(token: str) -> list:
    """يعيد أسماء صور الصفحات، ويولّدها من ملف الـ PDF إن لم تكن موجودة."""
    pages_dir = pages_dir_for(token)
    pages = _list_pages(pages_dir)
    if pages:
        return pages

    with _render_lock:
        pages = _list_pages(pages_dir)
        if pages:
            return pages

        pdf_path = pdf_path_for(token)
        # نرسم في مجلد مؤقت ثم نعيد تسميته، حتى لا يرى أحد صفحات ناقصة
        tmp_dir = f"{pages_dir}.{uuid.uuid4().hex[:6]}.tmp"
        os.makedirs(tmp_dir)
        try:
            doc = pdfium.PdfDocument(pdf_path)
            try:
                for index in range(len(doc)):
                    page = doc[index]
                    bitmap = page.render(scale=PAGE_WIDTH_PX / page.get_width())
                    image = bitmap.to_pil().convert("RGB")
                    # WebP أخف من JPEG بأكثر من النصف بنفس المقاس
                    image.save(os.path.join(tmp_dir, f"{index + 1:03d}.webp"),
                               "WEBP", quality=75)
                    if index == 0:
                        image.save(os.path.join(tmp_dir, PREVIEW_IMAGE),
                                   "JPEG", quality=80, optimize=True)
                    page.close()
            finally:
                doc.close()
            # تاريخ المجلد = تاريخ الملف، فيُمسحان معاً في نفس الموعد
            mtime = os.path.getmtime(pdf_path)
            os.utime(tmp_dir, (mtime, mtime))
            # مجلد قديم بصيغة سابقة (بدون صفحات WebP) يُستبدل
            shutil.rmtree(pages_dir, ignore_errors=True)
            try:
                os.rename(tmp_dir, pages_dir)
            except OSError:
                if not _list_pages(pages_dir):
                    raise
        finally:
            shutil.rmtree(tmp_dir, ignore_errors=True)

    return _list_pages(pages_dir)


_PAGE = """<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>كتالوج BELLAGIO</title>
{meta}<style>
body{{margin:0;background:#f1f1f1;font-family:system-ui,sans-serif;text-align:center;color:#333}}
main{{max-width:760px;margin:0 auto;padding:0 0 88px}}
img{{display:block;width:100%;height:auto;margin:0 0 8px;background:#fff}}
p{{padding:48px 24px;font-size:18px;line-height:1.8}}
a.dl{{position:fixed;bottom:16px;left:16px;right:16px;max-width:360px;margin:0 auto;
padding:14px;border-radius:12px;background:#800000;color:#fff;font-weight:700;
text-decoration:none;box-shadow:0 4px 14px rgba(0,0,0,.25)}}
</style>
</head>
<body>
<main>
{body}
</main>
</body>
</html>
"""


def render_viewer_html(token: str, pages: list, base_url: str) -> str:
    images = [f"/static/temp/shared_pdfs/{token}_pages/{name}" for name in pages]
    # معاينة الرابط داخل المحادثة
    meta = (
        '<meta property="og:title" content="كتالوج BELLAGIO">\n'
        f'<meta property="og:image" content="{base_url}/static/temp/shared_pdfs/'
        f'{token}_pages/{PREVIEW_IMAGE}">\n'
    )
    lazy = ' loading="lazy"'
    body = "\n".join(
        f'<img src="{src}" alt="صفحة {i}" width="{PAGE_WIDTH_PX}" height="1527"'
        f'{lazy if i > 1 else ""}>'
        for i, src in enumerate(images, start=1)
    )
    body += f'\n<a class="dl" href="/p/{token}.pdf?download=1">تنزيل الملف PDF</a>'
    return _PAGE.format(meta=meta, body=body)


def render_expired_html() -> str:
    return _PAGE.format(
        meta="",
        body="<p>انتهت صلاحية رابط الكتالوج.<br>اطلب من المتجر رابطاً جديداً.</p>",
    )
