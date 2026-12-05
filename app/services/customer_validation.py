"""
قواعد موحّدة لبيانات العميل — تُطبّق في المتجر الإلكتروني وفي إنشاء طلب من صفحة المبيعات.
نفس القواعد موجودة في الواجهة: frontend/src/utils/customerName.js
"""
import re
import unicodedata

MIN_NAME_LETTERS = 3


def customer_name_error(name: str) -> str | None:
    """يعيد رسالة خطأ واضحة إن كان اسم العميل غير صالح، وإلا None."""
    value = re.sub(r"\s+", " ", str(name or "")).strip()
    if not value:
        return "يرجى إدخال اسم العميل"
    for ch in value:
        if ch == " " or ch.isalpha() or unicodedata.category(ch) == "Mn":
            continue
        if ch.isdigit():
            return "اسم العميل لا يقبل أرقاماً — اكتب الاسم بالحروف فقط"
        return f"اسم العميل لا يقبل الرموز مثل ({ch}) — اكتب الاسم بالحروف فقط"
    letters = sum(1 for ch in value if ch.isalpha())
    if letters < MIN_NAME_LETTERS:
        return "اسم العميل يجب أن يكون أكثر من حرفين"
    return None


def clean_customer_name(name: str) -> str:
    return re.sub(r"\s+", " ", str(name or "")).strip()
