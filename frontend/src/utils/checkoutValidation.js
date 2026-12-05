import { isNetworkError } from './netErrors';
import { customerNameError } from './customerName';

const MIN_PHONE_LENGTH = 8;

export const phoneFieldId = (idx) => `phone-${idx}`;

/** يعيد قائمة أخطاء النموذج بنفس ترتيب ظهور الحقول، حتى يكون الأول هو الأعلى في الشاشة. */
export function validateCheckout(customer, { isPickup = false, darbPricing = false } = {}) {
  const errors = [];
  if (!String(customer?.name || '').trim()) {
    errors.push({ field: 'name', message: 'يرجى إدخال الاسم الكامل' });
  } else {
    const nameError = customerNameError(customer.name);
    if (nameError) errors.push({ field: 'name', message: nameError });
  }

  const phones = Array.isArray(customer?.phones) && customer.phones.length ? customer.phones : [''];
  phones.forEach((raw, idx) => {
    const phone = String(raw || '').trim();
    if (!phone) {
      if (idx === 0) errors.push({ field: phoneFieldId(0), message: 'يرجى إدخال رقم الهاتف' });
      return;
    }
    if (phone.replace(/\D/g, '').length < MIN_PHONE_LENGTH) {
      errors.push({ field: phoneFieldId(idx), message: 'رقم الهاتف غير مكتمل، مثال: 0912345678' });
    }
  });

  if (!isPickup && !String(customer?.area || '').trim()) {
    errors.push({ field: 'area', message: darbPricing ? 'يرجى اختيار المنطقة من القائمة' : 'يرجى كتابة المنطقة / الحي' });
  }
  if (!isPickup && darbPricing && String(customer?.addressDetails || '').trim().length < 3) {
    errors.push({ field: 'addressDetails', message: 'يرجى كتابة العنوان بالتفصيل أو أقرب نقطة دالة' });
  }
  return errors;
}

const FIELD_BY_API_KEY = {
  customer_name: { field: 'name', message: 'تحقق من الاسم الكامل' },
  customer_phone: { field: phoneFieldId(0), message: 'تحقق من رقم الهاتف' },
  customer_phones: { field: phoneFieldId(0), message: 'تحقق من رقم الهاتف' },
  customer_area: { field: 'area', message: 'تحقق من المنطقة / الحي' },
  customer_address: { field: 'area', message: 'تحقق من المنطقة / الحي' },
  address_details: { field: 'addressDetails', message: 'تحقق من العنوان بالتفصيل' },
};

/**
 * يصنّف خطأ إرسال الطلب: إمّا خطأ يخص حقلاً بعينه { field, message }
 * أو خطأ عام { field: null, message } يظهر في التنبيه العلوي.
 */
export function classifyOrderError(err) {
  const general = (message) => ({ field: null, message });
  if (isNetworkError(err)) return general('تعذّر الاتصال. تأكد من الإنترنت ثم أعد المحاولة.');

  const status = Number(err?.response?.status || 0);
  if (status >= 500) return general('حدث خلل مؤقت في الخادم. حاول مرة أخرى بعد لحظات.');

  const detail = err?.response?.data?.detail;
  if (Array.isArray(detail)) {
    for (const item of detail) {
      const loc = Array.isArray(item?.loc) ? item.loc : [];
      const key = loc.find((part) => FIELD_BY_API_KEY[part]);
      if (key) return { ...FIELD_BY_API_KEY[key] };
    }
    return general('بعض بيانات الطلب غير صحيحة. راجعها ثم أعد المحاولة.');
  }

  if (typeof detail === 'string' && detail.trim()) {
    if (/اسم (الزبون|العميل)/.test(detail)) return { field: 'name', message: detail };
    if (/أقرب نقطة دالة|العنوان بالتفصيل/.test(detail)) return { field: 'addressDetails', message: detail };
    if (/رقم (ال)?هاتف/.test(detail)) return { field: phoneFieldId(0), message: detail };
    if (/المنطقة|العنوان/.test(detail)) return { field: 'area', message: detail };
    return general(detail);
  }

  // رسائل المكتبات الإنجليزية لا تُعرض للزبون
  const message = String(err?.message || '');
  return general(/[؀-ۿ]/.test(message) ? message : 'تعذر إرسال الطلب، حاول مجدداً');
}
