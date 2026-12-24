import os
from dotenv import load_dotenv

load_dotenv()

# --- إعدادات الأمان والتشفير ---

# المفتاح السري لتشفير التوكن (JWT)
# ملاحظة: في بيئة الإنتاج، يجب جلب هذا المفتاح من متغيرات البيئة لضمان السرية
SECRET_KEY = os.getenv("SECRET_KEY", "your-super-secret-key-inventory-2026")

# خوارزمية التشفير المستخدمة لتوليد التوكن
ALGORITHM = "HS256"

# مدة صلاحية الجلسة للموظفين والتوصيل (30 يوماً)
ACCESS_TOKEN_EXPIRE_MINUTES = 60 * 24 * 30

# أدوار تبقى جلستها مفتوحة بلا تاريخ انتهاء: المسؤول (1) والمدير (2).
# إيقاف الحساب أو حذفه يطردهم فوراً (يُفحص في كل طلب).
NEVER_EXPIRE_ROLE_IDS = (1, 2)