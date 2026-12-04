"""
مركز الإشعارات الداخلية للموظفين والإدارة (In-App Notifications).
"""
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy import or_

from app.core.database import get_db
from app.core.deps import get_current_user
from app.models.user import User
from app.models.storefront import StoreNotification, StoreNotificationRead

router = APIRouter()


def _visible_notifications_query(db: Session, current_user: User):
    role_id = int(getattr(current_user, "role_id", 3) or 3)
    allowed_levels = ["all"]
    if role_id in (1, 2):
        allowed_levels.append("manager")
    if role_id == 1:
        allowed_levels.append("admin")

    return db.query(StoreNotification).filter(
        or_(
            StoreNotification.target_user_id == current_user.id,
            StoreNotification.target_user_id.is_(None),
        ),
        StoreNotification.min_role_level.in_(allowed_levels),
    )


@router.get("/")
def list_notifications(
    limit: int = Query(30, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rows = (
        _visible_notifications_query(db, current_user)
        .order_by(StoreNotification.created_at.desc(), StoreNotification.id.desc())
        .limit(limit)
        .all()
    )
    notif_ids = [r.id for r in rows]
    read_ids = set()
    if notif_ids:
        read_ids = {
            rr.notification_id
            for rr in db.query(StoreNotificationRead)
            .filter(
                StoreNotificationRead.user_id == current_user.id,
                StoreNotificationRead.notification_id.in_(notif_ids),
            )
            .all()
        }

    items = [
        {
            "id": r.id,
            "category": r.category,
            "priority": r.priority,
            "title": r.title,
            "body": r.body,
            "action_url": r.action_url,
            "is_read": r.id in read_ids,
            "created_at": r.created_at.isoformat() if r.created_at else None,
        }
        for r in rows
    ]
    unread_count = sum(1 for item in items if not item["is_read"])
    return {"items": items, "unread_count": unread_count}


@router.post("/{notification_id}/read")
def mark_notification_read(
    notification_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    notif = db.query(StoreNotification).filter(StoreNotification.id == notification_id).first()
    if not notif:
        raise HTTPException(status_code=404, detail="الإشعار غير موجود")
    existing = (
        db.query(StoreNotificationRead)
        .filter(
            StoreNotificationRead.notification_id == notification_id,
            StoreNotificationRead.user_id == current_user.id,
        )
        .first()
    )
    if not existing:
        db.add(StoreNotificationRead(notification_id=notification_id, user_id=current_user.id))
        db.commit()
    return {"status": "ok"}


@router.post("/read-all")
def mark_all_notifications_read(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    rows = _visible_notifications_query(db, current_user).all()
    if not rows:
        return {"status": "ok", "marked": 0}
    existing_ids = {
        rr.notification_id
        for rr in db.query(StoreNotificationRead)
        .filter(StoreNotificationRead.user_id == current_user.id)
        .all()
    }
    added = 0
    for r in rows:
        if r.id not in existing_ids:
            db.add(StoreNotificationRead(notification_id=r.id, user_id=current_user.id))
            added += 1
    db.commit()
    return {"status": "ok", "marked": added}
