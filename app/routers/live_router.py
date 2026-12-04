"""
قناة التحديث اللحظي (WebSocket) لإشعار الموظفين فوراً بطلبات المتجر وتحديثات الطلبات.
"""
from fastapi import APIRouter, WebSocket, WebSocketDisconnect, Query
from jose import jwt, JWTError

from app.core.config import SECRET_KEY, ALGORITHM
from app.core.websocket_manager import manager

router = APIRouter()


@router.websocket("/ws/live")
async def orders_live_ws(websocket: WebSocket, token: str = Query(default="")):
    user_id = None
    if token:
        try:
            payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
            sub = payload.get("sub")
            if sub and str(sub).isdigit():
                user_id = int(sub)
        except JWTError:
            user_id = None

    if not user_id:
        await websocket.close(code=1008)
        return

    await manager.connect(websocket, user_id)
    try:
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_text("pong")
    except WebSocketDisconnect:
        manager.disconnect(websocket, user_id)
    except Exception:
        manager.disconnect(websocket, user_id)
