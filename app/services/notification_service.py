"""
خدمة الإشعارات الداخلية والبث اللحظي لنظام بيلاجو (Single-Store).
لا ترمي أي استثناءات قد تُعطّل إنشاء الطلبات أو تحديث حالتها.
"""
from __future__ import annotations

import logging
from typing import Optional
from sqlalchemy.orm import Session

from app.models.storefront import StoreNotification
from app.core.websocket_manager import manager

logger = logging.getLogger(__name__)


def create_store_notification(
    db: Session,
    *,
    title: str,
    body: str,
    category: str = "order",
    priority: str = "normal",
    min_role_level: str = "all",
    action_url: Optional[str] = "/sales",
    actor_id: Optional[int] = None,
    target_user_id: Optional[int] = None,
    commit: bool = True,
) -> Optional[StoreNotification]:
    try:
        notif = StoreNotification(
            actor_id=actor_id,
            target_user_id=target_user_id,
            min_role_level=min_role_level,
            category=category,
            priority=priority,
            title=str(title)[:255],
            body=str(body),
            action_url=action_url,
        )
        db.add(notif)
        if commit:
            db.commit()
            db.refresh(notif)
        else:
            db.flush()
        return notif
    except Exception as exc:
        logger.warning(f"Failed to create store notification: {exc}")
        return None


def broadcast_live_event_sync(event_type: str, payload: dict) -> None:
    """بث حدث لحظي عبر WebSocket بأمان من داخل المسارات المتزامنة (def)."""
    try:
        import anyio

        data = {"type": event_type, **(payload or {})}
        try:
            anyio.from_thread.run(manager.broadcast, data)
        except Exception:
            import asyncio
            try:
                loop = asyncio.get_running_loop()
                loop.create_task(manager.broadcast(data))
            except RuntimeError:
                pass
    except Exception as exc:
        logger.debug(f"Live broadcast skipped: {exc}")
