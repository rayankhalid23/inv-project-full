import sys
import os
import asyncio
import logging
from dotenv import load_dotenv

# تحميل متغيرات البيئة من ملف .env في بداية تشغيل التطبيق
load_dotenv()

from contextlib import asynccontextmanager
from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response, HTMLResponse
from starlette.exceptions import HTTPException as StarletteHTTPException
import re
import traceback
import anyio

# 1. حل مشكلة Windows
if sys.platform == 'win32':
    asyncio.set_event_loop_policy(asyncio.WindowsProactorEventLoopPolicy())

    # فرض ترميز UTF-8 على المخرجات.
    # كونسول ويندوز العربي يستخدم cp1256 الذي لا يدعم الرموز التعبيرية،
    # فكان أي print يحتوي إيموجي يرمي UnicodeEncodeError ويُسقط الطلب بـ 500.
    # errors='replace' يضمن ألا يُسقط أي سطر طباعة طلباً مهما كان محتواه.
    for _stream in (sys.stdout, sys.stderr):
        try:
            _stream.reconfigure(encoding='utf-8', errors='replace')
        except (AttributeError, ValueError):
            pass

# 2. الاستيرادات
from app.core.database import init_db
from app.routers import api_router

# 3. إعداد الـ Lifespan (إدارة بداية ونهاية التطبيق)
# عدد الخيوط المتاحة لتنفيذ معالجات المسارات المتزامنة (def).
# مشتق تلقائياً من سعة اتصالات قاعدة البيانات حتى يبقيا متطابقين دائماً:
# لا فائدة من خيوط أكثر من الاتصالات المتاحة، بل تسبب انتظاراً ثم مهلة.
from app.core.database import DB_TOTAL_PER_WORKER

SYNC_WORKER_THREADS = int(os.getenv("SYNC_WORKER_THREADS", str(DB_TOTAL_PER_WORKER)))


@asynccontextmanager
async def lifespan(app: FastAPI):
    logging.info("Starting Bellagio System...")

    # توسيع الـ thread pool: الافتراضي 40 خيطاً فقط، وهو سقف عدد الطلبات
    # المتزامنة التي يمكن للخادم معالجتها فعلياً لأن كل معالجاتنا متزامنة.
    try:
        import anyio.to_thread
        anyio.to_thread.current_default_thread_limiter().total_tokens = SYNC_WORKER_THREADS
    except Exception as e:
        logging.warning(f"Could not resize thread pool: {e}")
    # إنشاء مجلدات الرفع تلقائياً
    # مجلدات الوسائط تُنشأ من المصدر الموحّد app/core/media.py
    from app.core.media import ensure_media_dirs
    ensure_media_dirs()
    os.makedirs("static/temp", exist_ok=True)
    
    # تهيئة قاعدة البيانات
    init_db() 
    yield
    logging.info("Shutting down Bellagio System...")

# 4. إنشاء التطبيق (يجب أن يكون قبل الـ Middleware والـ Routers)
# توثيق الـ API (/docs, /openapi.json) يكشف خريطة كل النقاط: مغلق افتراضياً، يُفتح محلياً بـ ENABLE_API_DOCS=1
_API_DOCS = os.getenv("ENABLE_API_DOCS", "0") == "1"
app = FastAPI(
    title="Bellagio Inventory System",
    version="1.1.0",
    lifespan=lifespan,
    docs_url="/docs" if _API_DOCS else None,
    redoc_url="/redoc" if _API_DOCS else None,
    openapi_url="/openapi.json" if _API_DOCS else None,
)

# 5. ضغط الاستجابات تلقائياً (GZip) — يُقلل حجم JSON بـ 60-80% على النت البطيء
app.add_middleware(GZipMiddleware, minimum_size=500)

# 6. إعدادات الـ CORS الكاملة لكل الأجهزة
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],  # السماح لجميع الأجهزة بالوصول (هواتف، أجهزة لوحية، إلخ)
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# 6. معالج أخطاء المدخلات (Validation)
@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    errors = exc.errors()
    if errors:
        full_message = errors[0].get("msg", "خطأ في البيانات")
        clean_message = full_message.replace("Value error, ", "")
        return JSONResponse(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, content={"detail": clean_message})
    return JSONResponse(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, content={"detail": "خطأ غير معروف"})

# 7. الملفات الثابتة وسيرفر الـ PWA
# أسماء الملفات المرفوعة مبنية على UUID فلا تتغير محتوياتها أبداً بعد إنشائها،
# لذا نسمح بتخزينها طويلاً في المتصفح: تحميل أسرع وعمل كامل بدون إنترنت
# بدل طلب تحقّق عبر الشبكة مع كل صورة منتج أو رمز QR.
_DB_FALLBACK_MEDIA_RE = re.compile(
    r"^uploads/(logos|storefront|feedback_audio)/([A-Za-z0-9._-]+)$"
)


def _load_storefront_media_from_db(category: str, filename: str):
    """استرجاع ملف الوسائط (صور المتجر أو صوتيات التقييمات) من قاعدة البيانات عند فقدانه من القرص المحلي."""
    from app.core.database import SessionLocal
    from app.models.storefront import StorefrontMedia
    from app.models.feedback import SystemFeedback

    db = SessionLocal()
    try:
        if category == "feedback_audio":
            row = (
                db.query(SystemFeedback)
                .filter(SystemFeedback.audio_filename == filename)
                .first()
            )
            if not row or not row.audio_data:
                return None
            raw_bytes = bytes(row.audio_data)
            content_type = row.audio_mime_type or "audio/webm"
        else:
            row = (
                db.query(StorefrontMedia)
                .filter(
                    StorefrontMedia.category == category,
                    StorefrontMedia.filename == filename,
                )
                .first()
            )
            if not row or not row.data:
                return None
            raw_bytes = bytes(row.data)
            content_type = row.content_type or "image/webp"
    finally:
        db.close()

    try:
        target_dir = os.path.join("static", "uploads", category)
        os.makedirs(target_dir, exist_ok=True)
        with open(os.path.join(target_dir, filename), "wb") as fh:
            fh.write(raw_bytes)
    except OSError:
        pass
    return raw_bytes, content_type


class ImmutableStaticFiles(StaticFiles):
    def file_response(self, *args, **kwargs):
        response = super().file_response(*args, **kwargs)
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return response

    async def get_response(self, path: str, scope):
        try:
            return await super().get_response(path, scope)
        except StarletteHTTPException as exc:
            if exc.status_code != 404 or scope.get("method") not in ("GET", "HEAD"):
                raise
            clean_path = (path or "").lstrip("/").replace("\\", "/")
            match = _DB_FALLBACK_MEDIA_RE.match(clean_path)
            if not match:
                raise
            category, filename = match.group(1), match.group(2)
            found = await anyio.to_thread.run_sync(_load_storefront_media_from_db, category, filename)
            if not found:
                raise
            raw_bytes, content_type = found
            return Response(
                content=b"" if scope.get("method") == "HEAD" else raw_bytes,
                media_type=content_type,
                headers={
                    "Content-Length": str(len(raw_bytes)),
                    "Cache-Control": "public, max-age=31536000, immutable",
                },
            )


app.mount("/static", ImmutableStaticFiles(directory="static"), name="static")

# 8. تسجيل مسارات الـ API
app.include_router(api_router)
app.include_router(api_router, prefix="/api", include_in_schema=False)

# 9. تقديم ملفات الـ PWA والواجهة المبنية تلقائياً عند التوظيف
if os.path.exists("frontend/dist"):
    app.mount("/assets", StaticFiles(directory="frontend/dist/assets"), name="frontend-assets")
    
    @app.get("/sw.js", include_in_schema=False)
    def serve_sw():
        from fastapi.responses import FileResponse
        return FileResponse(
            "frontend/dist/sw.js",
            media_type="application/javascript",
            headers={
                "Service-Worker-Allowed": "/",
                "Cache-Control": "no-cache, no-store, must-revalidate",
            },
        )

    @app.get("/manifest.json", include_in_schema=False)
    def serve_manifest():
        from fastapi.responses import FileResponse
        return FileResponse("frontend/dist/manifest.json", media_type="application/json")

    @app.get("/favicon.svg", include_in_schema=False)
    def serve_favicon():
        from fastapi.responses import FileResponse
        return FileResponse("frontend/dist/favicon.svg", media_type="image/svg+xml")

# HEAD مدعوم صراحةً: أدوات المراقبة وفاحصات الروابط ترسل HEAD،
# وFastAPI لا يضيفه تلقائياً مع @app.get فكان يردّ 405.
@app.api_route("/api/health", methods=["GET", "HEAD"], tags=["Health"])
def status_check():
    return {
        "status": "online",
        "system": "Bellagio V1.1 PWA Engine",
        "platform": sys.platform,
        "message": "Welcome to Bellagio Backend API"
    }


@app.api_route("/p/{token}.pdf", methods=["GET", "HEAD"], include_in_schema=False)
def serve_shared_catalog_pdf(token: str, request: Request, download: bool = False):
    """رابط الكتالوج للزبون: صفحة تعرض الصفحات كصور، و?download=1 ينزّل ملف PDF."""
    from fastapi.responses import FileResponse, HTMLResponse
    from app.services import shared_pdf_viewer as viewer
    from app.services.storefront_og import resolve_public_base_url
    if not re.fullmatch(r"[A-Za-z0-9_-]{6,32}", token or ""):
        return JSONResponse(status_code=404, content={"detail": "Not Found"})
    pdf_path = viewer.pdf_path_for(token)
    if not os.path.isfile(pdf_path):
        return HTMLResponse(viewer.render_expired_html(), status_code=404,
                            headers={"Cache-Control": "no-store"})

    pages = []
    if not download:
        try:
            pages = viewer.ensure_page_images(token)
        except Exception:
            traceback.print_exc()

    # تنزيل صريح، أو تعذّر توليد الصور: نرسل الملف نفسه
    if not pages:
        disposition = "attachment" if download else "inline"
        return FileResponse(
            pdf_path,
            media_type="application/pdf",
            headers={
                "Content-Disposition": f'{disposition}; filename="BELLAGIO_Catalog.pdf"',
                "Cache-Control": "public, max-age=3600",
            },
        )
    return HTMLResponse(
        viewer.render_viewer_html(token, pages, resolve_public_base_url(request)),
        headers={"Cache-Control": "no-cache"},
    )


@app.api_route("/shop/og-image.jpg", methods=["GET", "HEAD"], include_in_schema=False)
def serve_storefront_og_image(request: Request):
    """تقديم صورة معاينة Open Graph قياسية (1200x630 JPEG) لـ Meta وواتساب."""
    from app.services.storefront_og import render_storefront_og_jpeg
    prod_param = request.query_params.get("product") or request.query_params.get("p")
    img_bytes = render_storefront_og_jpeg(product_id_raw=prod_param)
    return Response(
        content=b"" if request.method == "HEAD" else img_bytes,
        media_type="image/jpeg",
        headers={
            "Content-Length": str(len(img_bytes)),
            "Cache-Control": "public, max-age=3600",
        },
    )


@app.api_route("/shop/manifest.json", methods=["GET", "HEAD"], include_in_schema=False)
@app.api_route("/shop/{store_identifier}/manifest.json", methods=["GET", "HEAD"], include_in_schema=False)
def serve_storefront_dynamic_manifest(request: Request, store_identifier: str = "bellagio"):
    """تقديم ملف Web App Manifest مستقل لمتجر بيلاجو لتثبيته كتطبيق على هواتف الزبائن."""
    from app.core.database import SessionLocal
    from app.routers.storefront_router import _get_or_create_store_profile, build_storefront_manifest_dict
    from app.services.storefront_og import resolve_public_base_url

    db = SessionLocal()
    try:
        profile = _get_or_create_store_profile(db)
        if not profile.is_storefront_enabled:
            return JSONResponse(status_code=404, content={"detail": "Storefront unavailable"})
        manifest = build_storefront_manifest_dict(
            profile=profile,
            media_base_url=resolve_public_base_url(request),
            handoff_token=request.query_params.get("handoff"),
            app_origin=request.query_params.get("origin"),
        )
        if request.method == "HEAD":
            return Response(
                content=b"",
                media_type="application/manifest+json",
                headers={"Cache-Control": "no-cache, no-store, must-revalidate"},
            )
        return JSONResponse(
            content=manifest,
            media_type="application/manifest+json",
            headers={"Cache-Control": "no-cache, no-store, must-revalidate"},
        )
    except Exception:
        return JSONResponse(status_code=404, content={"detail": "Store not found"})
    finally:
        db.close()


# 10. SPA fallback — يجب أن يبقى آخر مسار مُسجَّل على الإطلاق.
# أي مسار واجهة (/, /sales, /products ...) يُقدَّم عبر index.html ليتولى
# React Router التوجيه. بدون هذا كان فتح التطبيق من عنوان الخادم يعطي 404
# على كل المسارات، فلا يمكن تثبيته أو تشغيله على أي جهاز.
if os.path.exists("frontend/dist"):

    # GET و HEAD معاً: بدون HEAD كانت كل الأيقونات وmanifest.json وصفحات
    # التطبيق ترد 405 على طلبات HEAD التي تستخدمها أدوات فحص تثبيت الـ PWA.
    @app.api_route("/{full_path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    def serve_spa(full_path: str, request: Request):
        from fastapi.responses import FileResponse
        from app.services.storefront_og import (
            extract_shop_identifier,
            resolve_public_base_url,
            resolve_storefront_og_metadata,
            inject_og_meta_into_html,
        )

        # لا نبتلع مسارات الـ API — نُعيد 404 صريحاً بدل صفحة HTML
        if full_path.startswith(("api/", "static/", "assets/")):
            return JSONResponse(status_code=404, content={"detail": "Not Found"})

        candidate = os.path.join("frontend/dist", full_path)
        if full_path and os.path.isfile(candidate):
            return FileResponse(candidate)

        # حقن وسوم Open Graph ديناميكياً لروابط المتجر والمنتجات (/shop و /shop/bellagio?product={id})
        shop_ident = extract_shop_identifier(full_path)
        if shop_ident:
            try:
                base_url = resolve_public_base_url(request)
                query_str = f"?{request.url.query}" if request.url.query else ""
                page_url = f"{base_url}/{full_path.lstrip('/')}{query_str}"
                prod_param = request.query_params.get("product") or request.query_params.get("p")
                handoff_param = request.query_params.get("handoff")
                og_meta = resolve_storefront_og_metadata(
                    store_identifier=shop_ident,
                    product_id_raw=prod_param,
                    base_url=base_url,
                    page_url=page_url,
                    handoff_token=handoff_param,
                )
                if og_meta:
                    with open("frontend/dist/index.html", "r", encoding="utf-8") as fh:
                        raw_html = fh.read()
                    rendered_html = inject_og_meta_into_html(raw_html, og_meta)
                    return HTMLResponse(
                        content="" if request.method == "HEAD" else rendered_html,
                        headers={"Cache-Control": "public, max-age=60, must-revalidate"},
                    )
            except Exception as exc:
                logging.warning(f"Storefront OG meta injection fallback: {exc}")

        return FileResponse(
            "frontend/dist/index.html",
            media_type="text/html",
            headers={"Cache-Control": "no-cache, no-store, must-revalidate"},
        )


def recommended_workers() -> int:
    """
    عدد العمليات المقترح: نصف عدد الأنوية تقريباً (بحد أدنى 1 وأقصى 8).
    لا نأخذ كل الأنوية لأن MySQL يعمل على نفس الجهاز ويحتاج نصيبه من المعالج.
    يمكن تجاوز القيمة عبر متغير البيئة BELLAGIO_WORKERS.
    """
    env = os.getenv("BELLAGIO_WORKERS")
    if env:
        try:
            return max(1, int(env))
        except ValueError:
            pass
    cores = os.cpu_count() or 2
    return max(1, min(8, cores // 2))


if __name__ == "__main__":
    import uvicorn

    workers = recommended_workers()
    reload_mode = os.getenv("BELLAGIO_RELOAD", "0") == "1"

    # ملاحظة مهمة: reload و workers لا يجتمعان في uvicorn.
    # وضع التطوير (reload) يعمل بعملية واحدة، والإنتاج يعمل بعدة عمليات.
    if reload_mode:
        print("[MODE] development — عملية واحدة مع إعادة التحميل التلقائي", flush=True)
        uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
    else:
        total_conns = workers * DB_TOTAL_PER_WORKER
        print(f"[MODE] production — {workers} عمليات × {SYNC_WORKER_THREADS} خيط", flush=True)
        print(f"[DB]   إجمالي اتصالات قاعدة البيانات: {total_conns} "
              f"(تأكد أن max_connections في MySQL أكبر منها)", flush=True)
        # host=0.0.0.0 يجعل السيرفر يستمع على جميع واجهات الشبكة (Wi-Fi, LAN)
        uvicorn.run("main:app", host="0.0.0.0", port=8000, workers=workers)