/**
 * قاعدة اسم العميل — نفس القاعدة في الخادم: app/services/customer_validation.py
 * أكثر من حرفين، حروف ومسافات فقط (بدون أرقام أو رموز).
 */
export const MIN_NAME_LETTERS = 3;

export const cleanCustomerName = (name) => String(name || '').replace(/\s+/g, ' ').trim();

/** يعيد رسالة خطأ واضحة، أو null إن كان الاسم صالحاً. */
export function customerNameError(name) {
  const value = cleanCustomerName(name);
  if (!value) return 'يرجى إدخال اسم العميل';
  for (const ch of value) {
    if (ch === ' ' || /\p{L}|\p{Mn}/u.test(ch)) continue;
    if (/\p{Nd}/u.test(ch)) return 'اسم العميل لا يقبل أرقاماً — اكتب الاسم بالحروف فقط';
    return `اسم العميل لا يقبل الرموز مثل (${ch}) — اكتب الاسم بالحروف فقط`;
  }
  const letters = [...value].filter((ch) => /\p{L}/u.test(ch)).length;
  if (letters < MIN_NAME_LETTERS) return 'اسم العميل يجب أن يكون أكثر من حرفين';
  return null;
}
