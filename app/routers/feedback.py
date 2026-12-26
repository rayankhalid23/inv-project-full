import hmac
import os
import uuid
from datetime import datetime, timedelta, timezone
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, File, Form, Header, HTTPException, Query, Request, UploadFile, status
from jose import JWTError, jwt
from pydantic import BaseModel
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.core.config import ALGORITHM, SECRET_KEY
from app.core.database import get_db
from app.core.deps import get_current_user
from app.core.media import build_media_path, media_dir
from app.models.feedback import OwnerFeedbackPushSubscription, SystemFeedback
from app.models.storefront import StoreProfile
from app.models.user import User
from app.schemas.feedback import (
    FeedbackAdminListOut,
    FeedbackItemOut,
    FeedbackMyStatusOut,
    FeedbackStatsOut,
)
from app.services.push_notification_service import get_vapid_public_key, notify_owner_new_feedback

router = APIRouter()

RATING_LABELS = {
    1: "سيئة",
    2: "مقبولة",
    3: "جيدة",
    4: "كويسة",
    5: "ممتازة",
}

MAX_AUDIO_BYTES = 10 * 1024 * 1024  # 10 MB

AUDIO_EXT_BY_MIME = {
    "audio/webm": ".webm",
    "audio/ogg": ".ogg",
    "audio/mp4": ".m4a",
    "audio/mpeg": ".mp3",
    "audio/wav": ".wav",
    "audio/x-wav": ".wav",
    "audio/aac": ".aac",
    "video/webm": ".webm",
}


class OwnerLoginPayload(BaseModel):
    owner_key: str


class OwnerPushSubscribePayload(BaseModel):
    endpoint: str
    p256dh: str
    auth: str


class OwnerPushUnsubscribePayload(BaseModel):
    endpoint: str


def _get_owner_secret_key() -> str:
    return (os.getenv("FEEDBACK_OWNER_KEY") or "matjari-owner-2026").strip()


def _create_owner_token() -> str:
    expire = datetime.now(timezone.utc) + timedelta(days=30)
    payload = {
        "purpose": "feedback_owner",
        "exp": expire,
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)


def require_feedback_owner(authorization: Optional[str] = Header(None)) -> bool:
    """التحقق من توكن صاحب منظومة متجري الخاص (معزول تماماً عن حسابات المتجر)."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="مطلوب تسجيل الدخول برمز المالك الخاص",
        )
    token = authorization.split(" ", 1)[1].strip()
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        if payload.get("purpose") != "feedback_owner":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="صلاحية غير كافية — هذه اللوحة خاصة بصاحب المنظومة فقط",
            )
        return True
    except JWTError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="انتهت جلسة المالك أو الرمز غير صالح",
        )


def _get_current_store_name(db: Session) -> str:
    profile = db.query(StoreProfile).filter(StoreProfile.id == 1).first()
    if profile and profile.store_name and profile.store_name.strip():
        return profile.store_name.strip()
    return "بيلاجو"


# =====================================================================
# 1. مسارات الموظفين والمسؤولين داخل التطبيق (إرسال التقييم والتحقق)
# =====================================================================

@router.get("/my-status", response_model=FeedbackMyStatusOut)
def get_my_feedback_status(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    latest = (
        db.query(SystemFeedback)
        .filter(SystemFeedback.user_id == current_user.id)
        .order_by(SystemFeedback.created_at.desc(), SystemFeedback.id.desc())
        .first()
    )
    return FeedbackMyStatusOut(
        has_submitted=latest is not None,
        store_name=_get_current_store_name(db),
        latest_feedback=latest,
    )


@router.post("/submit", response_model=FeedbackItemOut, status_code=status.HTTP_201_CREATED)
async def submit_feedback(
    background_tasks: BackgroundTasks,
    rating: int = Form(...),
    comment: Optional[str] = Form(None),
    allow_marketing: bool = Form(False),
    audio_duration_sec: Optional[int] = Form(None),
    audio_file: Optional[UploadFile] = File(None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    if rating < 1 or rating > 5:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="يجب اختيار تقييم من 1 إلى 5 نجوم",
        )

    clean_comment = (comment or "").strip() or None
    audio_url: Optional[str] = None
    audio_filename: Optional[str] = None
    audio_mime: Optional[str] = None
    audio_bytes: Optional[bytes] = None
    clean_duration: Optional[int] = None

    if audio_file is not None and audio_file.filename:
        raw_bytes = await audio_file.read()
        if len(raw_bytes) > MAX_AUDIO_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail="حجم التسجيل الصوتي كبير جداً (الحد الأقصى 10 ميغابايت)",
            )
        if len(raw_bytes) > 0:
            base_mime = (audio_file.content_type or "audio/webm").split(";")[0].strip().lower()
            ext = AUDIO_EXT_BY_MIME.get(base_mime)
            if not ext:
                orig_ext = os.path.splitext(audio_file.filename)[1].lower()
                ext = orig_ext if orig_ext in {".webm", ".ogg", ".m4a", ".mp3", ".wav", ".aac", ".mp4"} else ".webm"

            audio_filename = f"fb_{uuid.uuid4().hex}{ext}"
            target_dir = media_dir("feedback_audio")
            os.makedirs(target_dir, exist_ok=True)
            with open(os.path.join(target_dir, audio_filename), "wb") as fh:
                fh.write(raw_bytes)

            audio_url = build_media_path("feedback_audio", audio_filename)
            audio_mime = base_mime
            audio_bytes = raw_bytes
            if audio_duration_sec is not None:
                clean_duration = max(1, min(int(audio_duration_sec), 60))

    if clean_comment and audio_url:
        feedback_type = "both"
    elif audio_url:
        feedback_type = "audio"
    else:
        feedback_type = "text"

    role_name = current_user.role.name if current_user.role else "موظف"
    store_name = _get_current_store_name(db)

    entry = SystemFeedback(
        user_id=current_user.id,
        user_name=current_user.name,
        user_role=role_name,
        store_name=store_name,
        rating=rating,
        rating_label=RATING_LABELS.get(rating, ""),
        feedback_type=feedback_type,
        comment=clean_comment,
        audio_url=audio_url,
        audio_filename=audio_filename,
        audio_mime_type=audio_mime,
        audio_duration_sec=clean_duration,
        audio_data=audio_bytes,
        allow_marketing=bool(allow_marketing),
    )
    db.add(entry)
    db.commit()
    db.refresh(entry)

    # إشعار شاشة القفل (Web Push) لصاحب منظومة متجري فقط — لا يصل لمسؤول المتجر
    background_tasks.add_task(
        notify_owner_new_feedback,
        feedback_id=entry.id,
        user_name=entry.user_name,
        store_name=entry.store_name,
        rating=entry.rating,
        rating_label=entry.rating_label or "",
        has_audio=bool(entry.audio_url),
        comment=entry.comment,
    )

    return entry


# =====================================================================
# 2. مسارات لوحة تحكم صاحب منظومة متجري الخاصة (معزولة برمز سري خاص)
# =====================================================================

@router.post("/owner/login")
def owner_login(payload: OwnerLoginPayload):
    expected = _get_owner_secret_key()
    provided = (payload.owner_key or "").strip()
    if not provided or not hmac.compare_digest(provided, expected):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="رمز الدخول الخاص بالمالك غير صحيح",
        )
    return {
        "access_token": _create_owner_token(),
        "token_type": "bearer",
    }


@router.get("/owner/list", response_model=FeedbackAdminListOut)
def list_owner_feedbacks(
    rating: Optional[int] = Query(None, ge=1, le=5),
    feedback_type: Optional[str] = Query(None),  # all | text | audio
    marketing_only: bool = Query(False),
    search: Optional[str] = Query(None),
    db: Session = Depends(get_db),
    _: bool = Depends(require_feedback_owner),
):
    all_rows = db.query(SystemFeedback).all()
    total_count = len(all_rows)
    avg_rating = round(sum(r.rating for r in all_rows) / total_count, 2) if total_count else 0.0
    marketing_approved_count = sum(1 for r in all_rows if r.allow_marketing)
    audio_count = sum(1 for r in all_rows if r.audio_url)
    text_count = sum(1 for r in all_rows if r.comment)
    breakdown = {str(star): sum(1 for r in all_rows if r.rating == star) for star in range(1, 6)}

    query = db.query(SystemFeedback)
    if rating is not None:
        query = query.filter(SystemFeedback.rating == rating)
    if feedback_type == "audio":
        query = query.filter(SystemFeedback.audio_url.isnot(None))
    elif feedback_type == "text":
        query = query.filter(SystemFeedback.comment.isnot(None))
    if marketing_only:
        query = query.filter(SystemFeedback.allow_marketing.is_(True))
    if search and search.strip():
        like = f"%{search.strip()}%"
        query = query.filter(
            or_(
                SystemFeedback.user_name.ilike(like),
                SystemFeedback.store_name.ilike(like),
                SystemFeedback.comment.ilike(like),
                SystemFeedback.user_role.ilike(like),
            )
        )

    items = query.order_by(SystemFeedback.created_at.desc(), SystemFeedback.id.desc()).all()

    return FeedbackAdminListOut(
        stats=FeedbackStatsOut(
            total_count=total_count,
            avg_rating=avg_rating,
            marketing_approved_count=marketing_approved_count,
            audio_count=audio_count,
            text_count=text_count,
            rating_breakdown=breakdown,
        ),
        items=items,
    )


@router.delete("/owner/{feedback_id}", status_code=status.HTTP_200_OK)
def delete_owner_feedback(
    feedback_id: int,
    db: Session = Depends(get_db),
    _: bool = Depends(require_feedback_owner),
):
    row = db.query(SystemFeedback).filter(SystemFeedback.id == feedback_id).first()
    if not row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="التقييم غير موجود")

    if row.audio_filename:
        try:
            file_path = os.path.join(media_dir("feedback_audio"), row.audio_filename)
            if os.path.isfile(file_path):
                os.remove(file_path)
        except OSError:
            pass

    db.delete(row)
    db.commit()
    return {"detail": "تم حذف التقييم بنجاح", "id": feedback_id}


@router.get("/owner/push/vapid-public-key")
def get_owner_push_vapid_key(_: bool = Depends(require_feedback_owner)):
    return {"public_key": get_vapid_public_key()}


@router.post("/owner/push/subscribe")
def subscribe_owner_push(
    payload: OwnerPushSubscribePayload,
    request: Request,
    db: Session = Depends(get_db),
    _: bool = Depends(require_feedback_owner),
):
    endpoint = (payload.endpoint or "").strip()
    if not endpoint:
        raise HTTPException(status_code=422, detail="رابط الاشتراك غير صالح")

    ua = (request.headers.get("user-agent") or "")[:500]
    existing = (
        db.query(OwnerFeedbackPushSubscription)
        .filter(OwnerFeedbackPushSubscription.endpoint == endpoint)
        .first()
    )
    if existing:
        existing.p256dh = payload.p256dh
        existing.auth = payload.auth
        existing.user_agent = ua
        existing.is_active = True
    else:
        db.add(
            OwnerFeedbackPushSubscription(
                endpoint=endpoint,
                p256dh=payload.p256dh,
                auth=payload.auth,
                user_agent=ua,
                is_active=True,
            )
        )
    db.commit()
    return {"status": "subscribed"}


@router.post("/owner/push/unsubscribe")
def unsubscribe_owner_push(
    payload: OwnerPushUnsubscribePayload,
    db: Session = Depends(get_db),
    _: bool = Depends(require_feedback_owner),
):
    existing = (
        db.query(OwnerFeedbackPushSubscription)
        .filter(OwnerFeedbackPushSubscription.endpoint == (payload.endpoint or "").strip())
        .first()
    )
    if existing:
        existing.is_active = False
        db.commit()
    return {"status": "unsubscribed"}
