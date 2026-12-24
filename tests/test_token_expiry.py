from datetime import timedelta
from jose import jwt
from app.core.config import SECRET_KEY, ALGORITHM, ACCESS_TOKEN_EXPIRE_MINUTES, NEVER_EXPIRE_ROLE_IDS
from app.core.security import create_access_token


def _decode(token):
    return jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])


def test_admin_and_manager_never_expire():
    assert NEVER_EXPIRE_ROLE_IDS == (1, 2)
    token = create_access_token({"sub": "1"}, timedelta(minutes=1), never_expires=True)
    assert "exp" not in _decode(token)


def test_others_expire_after_30_days():
    claims = _decode(create_access_token({"sub": "3"}, timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)))
    assert claims["exp"] - claims["iat"] == 30 * 24 * 3600
