"""
خدمة إشعارات Web Push (VAPID + RFC8291 AES-128-GCM) لنظام بيلاجو:
- إشعار الموظفين فور وصول طلب جديد من المتجر الإلكتروني.
- إشعار زبون المتجر الإلكتروني عند تغيّر حالة طلبه.
لا تعتمد على مكتبات خارجية إضافية (تستخدم cryptography و python-jose و requests الموجودة أصلاً).
"""
from __future__ import annotations

import os
import json
import time
import base64
import struct
import hashlib
import logging
from datetime import datetime
from urllib.parse import urlparse
from typing import Optional, Dict, Any

import requests
from jose import jws
from sqlalchemy.orm import Session
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from app.core.config import SECRET_KEY
from app.core.database import SessionLocal
from app.models.storefront import PushSubscription, StorefrontCustomerPushSubscription, StoreProfile

logger = logging.getLogger(__name__)

_VAPID_CACHE: Optional[Dict[str, Any]] = None


def _b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def _b64url_decode(val: str) -> bytes:
    pad = "=" * ((4 - len(val) % 4) % 4)
    return base64.urlsafe_b64decode(val + pad)


def _derive_deterministic_vapid_keys() -> Dict[str, Any]:
    """
    توليد مفتاح VAPID ثابت ومستقر من متغير البيئة VAPID_PRIVATE_KEY (إن وُجد)
    أو اشتقاقه حتمياً من SECRET_KEY حتى لا يتغير عند إعادة تشغيل الخادم.
    """
    global _VAPID_CACHE
    if _VAPID_CACHE is not None:
        return _VAPID_CACHE

    env_priv = os.getenv("VAPID_PRIVATE_KEY", "").strip()
    env_pub = os.getenv("VAPID_PUBLIC_KEY", "").strip()
    subject = os.getenv("VAPID_SUBJECT", "mailto:admin@bellagio.ly").strip()

    if env_priv and env_pub:
        try:
            priv_bytes = _b64url_decode(env_priv)
            priv_int = int.from_bytes(priv_bytes, "big")
            private_key = ec.derive_private_key(priv_int, ec.SECP256R1())
            _VAPID_CACHE = {
                "private_key": private_key,
                "public_key_b64": env_pub,
                "subject": subject,
            }
            return _VAPID_CACHE
        except Exception as exc:
            logger.warning(f"Invalid VAPID env keys, falling back to derived key: {exc}")

    seed = hashlib.sha256(f"bellagio-vapid-v1:{SECRET_KEY}".encode("utf-8")).digest()
    # SECP256R1 order n > 2^255, ensure non-zero private scalar
    priv_int = (int.from_bytes(seed, "big") % (2**255 - 19)) + 1
    private_key = ec.derive_private_key(priv_int, ec.SECP256R1())
    pub_bytes = private_key.public_key().public_bytes(
        encoding=serialization.Encoding.X962,
        format=serialization.PublicFormat.UncompressedPoint,
    )
    _VAPID_CACHE = {
        "private_key": private_key,
        "public_key_b64": _b64url_encode(pub_bytes),
        "subject": subject,
    }
    return _VAPID_CACHE


def get_vapid_public_key() -> str:
    return _derive_deterministic_vapid_keys()["public_key_b64"]


def _encrypt_webpush_payload(payload_bytes: bytes, p256dh_b64: str, auth_b64: str) -> bytes:
    """RFC 8291 (aes128gcm) content encoding."""
    client_pub_bytes = _b64url_decode(p256dh_b64)
    auth_secret = _b64url_decode(auth_b64)
    client_pub = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), client_pub_bytes)

    server_priv = ec.generate_private_key(ec.SECP256R1())
    server_pub_bytes = server_priv.public_key().public_bytes(
        encoding=serialization.Encoding.X962,
        format=serialization.PublicFormat.UncompressedPoint,
    )
    shared_secret = server_priv.exchange(ec.ECDH(), client_pub)
    salt = os.urandom(16)

    key_info = b"WebPush: info\x00" + client_pub_bytes + server_pub_bytes
    ikm = HKDF(
        algorithm=hashes.SHA256(),
        length=32,
        salt=auth_secret,
        info=key_info,
    ).derive(shared_secret)

    cek = HKDF(
        algorithm=hashes.SHA256(),
        length=16,
        salt=salt,
        info=b"Content-Encoding: aes128gcm\x00",
    ).derive(ikm)
    nonce = HKDF(
        algorithm=hashes.SHA256(),
        length=12,
        salt=salt,
        info=b"Content-Encoding: nonce\x00",
    ).derive(ikm)

    ciphertext = AESGCM(cek).encrypt(nonce, payload_bytes + b"\x02", None)
    header = salt + struct.pack("!I", 4096) + bytes([len(server_pub_bytes)]) + server_pub_bytes
    return header + ciphertext


def _build_vapid_headers(endpoint: str) -> Dict[str, str]:
    keys = _derive_deterministic_vapid_keys()
    parsed = urlparse(endpoint)
    aud = f"{parsed.scheme}://{parsed.netloc}"
    claims = {
        "aud": aud,
        "exp": int(time.time()) + 12 * 3600,
        "sub": keys["subject"],
    }
    pem = keys["private_key"].private_bytes(
        encoding=serialization.Encoding.PEM,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    )
    token = jws.sign(claims, pem, algorithm="ES256")
    return {
        "Authorization": f"vapid t={token}, k={keys['public_key_b64']}",
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        "TTL": "86400",
    }


def send_single_push(endpoint: str, p256dh: str, auth: str, payload: dict) -> tuple[bool, int]:
    try:
        body = _encrypt_webpush_payload(json.dumps(payload, ensure_ascii=False).encode("utf-8"), p256dh, auth)
        headers = _build_vapid_headers(endpoint)
        resp = requests.post(endpoint, data=body, headers=headers, timeout=8)
        return (200 <= resp.status_code < 300), resp.status_code
    except Exception as exc:
        logger.debug(f"WebPush send failed: {exc}")
        return False, 0


def notify_staff_new_storefront_order(order_id: int, customer_name: str = "") -> None:
    """إرسال Web Push لكل موظفي بيلاجو المشتركين عند وصول طلب جديد من المتجر."""
    db = SessionLocal()
    try:
        subs = db.query(PushSubscription).filter(PushSubscription.is_active.is_(True)).all()
        if not subs:
            return
        profile = db.query(StoreProfile).first()
        store_name = (profile.store_name if profile else None) or "بيلاجو"
        payload = {
            "title": f"🔥 طلب جديد في {store_name}!",
            "body": f"طلب رقم #{order_id} من المتجر الإلكتروني ينتظر التجهيز.",
            "url": f"/sales?order={order_id}",
            "order_id": order_id,
            "tag": f"bellagio-order-{order_id}",
        }
        now = datetime.utcnow()
        for sub in subs:
            ok, status_code = send_single_push(sub.endpoint, sub.p256dh, sub.auth, payload)
            if ok:
                sub.last_notified_at = now
            elif status_code in (404, 410):
                sub.is_active = False
        db.commit()
    except Exception as exc:
        logger.warning(f"notify_staff_new_storefront_order failed: {exc}")
    finally:
        db.close()


_STATUS_AR_MAP = {
    "pending": "قيد الانتظار",
    "in_preparation": "قيد التجهيز",
    "prepared": "جاهز للتوصيل",
    "shipped": "في الطريق إليك",
    "delivered": "تم التوصيل بنجاح",
    "completed": "مكتمل",
    "cancelled": "تم الإلغاء",
}


def notify_customer_order_status(order_id: int, new_status: str) -> None:
    """إشعار زبون المتجر الإلكتروني عند تحديث حالة طلبه."""
    db = SessionLocal()
    try:
        subs = (
            db.query(StorefrontCustomerPushSubscription)
            .filter(
                StorefrontCustomerPushSubscription.order_id == order_id,
                StorefrontCustomerPushSubscription.is_active.is_(True),
            )
            .all()
        )
        if not subs:
            return
        profile = db.query(StoreProfile).first()
        store_name = (profile.store_name if profile else None) or "بيلاجو"
        slug = (profile.store_slug if profile and profile.store_slug else "bellagio")
        status_ar = _STATUS_AR_MAP.get(str(new_status or "").lower(), str(new_status or ""))
        payload = {
            "title": f"تحديث طلبك #{order_id} — {store_name}",
            "body": f"حالة طلبك الآن: {status_ar}",
            "url": f"/shop/{slug}",
            "order_id": order_id,
            "tag": f"bellagio-cust-order-{order_id}",
        }
        now = datetime.utcnow()
        for sub in subs:
            ok, status_code = send_single_push(sub.endpoint, sub.p256dh, sub.auth, payload)
            if ok:
                sub.last_notified_at = now
            elif status_code in (404, 410):
                sub.is_active = False
        db.commit()
    except Exception as exc:
        logger.debug(f"notify_customer_order_status failed: {exc}")
    finally:
        db.close()


def notify_owner_new_feedback(
    feedback_id: int,
    user_name: str,
    store_name: str,
    rating: int,
    rating_label: str = "",
    has_audio: bool = False,
    comment: Optional[str] = None,
) -> None:
    """إرسال إشعار Web Push لشاشة القفل لصاحب منظومة متجري فقط فور إضافة أي تقييم جديد."""
    from app.models.feedback import OwnerFeedbackPushSubscription

    db = SessionLocal()
    try:
        subs = (
            db.query(OwnerFeedbackPushSubscription)
            .filter(OwnerFeedbackPushSubscription.is_active.is_(True))
            .all()
        )
        if not subs:
            return

        stars_str = "★" * max(1, min(5, int(rating)))
        if comment and comment.strip():
            snippet = comment.strip()
            if len(snippet) > 80:
                snippet = snippet[:77] + "..."
            body_text = f"{user_name}: «{snippet}»"
            if has_audio:
                body_text += " + تسجيل صوتي 🎙️"
        elif has_audio:
            body_text = f"{user_name} أرسل تقييماً صوتياً 🎙️ ({rating_label or stars_str})"
        else:
            body_text = f"{user_name} قيّم المنظومة بـ {rating}/5 ({rating_label or stars_str})"

        payload = {
            "title": f"⭐ تقييم جديد ({rating}/5) — {store_name}",
            "body": body_text,
            "url": "/owner/feedback",
            "feedback_id": feedback_id,
            "tag": f"matjari-owner-feedback-{feedback_id}",
        }
        now = datetime.utcnow()
        for sub in subs:
            ok, status_code = send_single_push(sub.endpoint, sub.p256dh, sub.auth, payload)
            if ok:
                sub.last_notified_at = now
            elif status_code in (404, 410):
                sub.is_active = False
        db.commit()
    except Exception as exc:
        logger.warning(f"notify_owner_new_feedback failed: {exc}")
    finally:
        db.close()
