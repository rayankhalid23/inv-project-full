from datetime import timedelta
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session
from app.core.database import get_db
from app.crud.auth import authenticate_user
from app.core.security import create_access_token
from app.core.database import SessionLocal
from app.core.config import ACCESS_TOKEN_EXPIRE_MINUTES, NEVER_EXPIRE_ROLE_IDS
from app.core.login_throttle import login_throttle
from app.schemas.token import Token
from app.models.user import User
from app.models.role import Role

router = APIRouter()

@router.post("/login", response_model=dict)
def login_for_access_token(
    request: Request,
    db: Session = Depends(get_db),
    form_data: OAuth2PasswordRequestForm = Depends(),
):
    # 5 محاولات خاطئة لنفس الرقم (ومن نفس العنوان) خلال 15 دقيقة => إيقاف مؤقت
    throttle_key = (request.client.host if request.client else "", form_data.username.strip())
    wait_seconds = login_throttle.retry_after(throttle_key)
    if wait_seconds:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"محاولات دخول خاطئة كثيرة. حاول بعد {wait_seconds // 60 + 1} دقيقة.",
            headers={"Retry-After": str(wait_seconds)},
        )

    user = authenticate_user(db, phone=form_data.username, password=form_data.password)

    if not user:
        login_throttle.record_failure(throttle_key)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="⚠️ عذراً، رقم الهاتف أو كلمة المرور غير صحيحة.",
            headers={"WWW-Authenticate": "Bearer"},
        )

    login_throttle.reset(throttle_key)

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="🚫 حسابك موقوف حالياً."
        )

    access_token_expires = timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    access_token = create_access_token(
        data={"sub": str(user.id)}, 
        expires_delta=access_token_expires,
        never_expires=user.role_id in NEVER_EXPIRE_ROLE_IDS,
    )

    role_name = user.role.name if user.role else "بدون رتبة"
    
    # الإرجاع المعدل ليشمل بيانات المستخدم الضرورية للفرونت إند
    return {
        "access_token": access_token,
        "token_type": "bearer",
        "user": {
            "id": user.id,
            "name": user.name,
            "role_id":user.role_id ,
            "role": role_name,  # تأكد أن الحقل يسمى role في قاعدة بياناتك
            "phone": user.phone
        },
        "message": f"أهلاً بك يا {user.name}، تم تسجيل الدخول بنجاح!"
    }