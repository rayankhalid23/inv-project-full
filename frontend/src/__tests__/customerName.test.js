import { describe, it, expect } from 'vitest';
import { customerNameError, cleanCustomerName } from '../utils/customerName';
import { validateCheckout, classifyOrderError } from '../utils/checkoutValidation';

describe('قاعدة اسم العميل (مطابقة للخادم)', () => {
  it.each(['أحمد', 'أحمد علي', 'Sara Ali', '  محمد   الطاهر ', 'عبد الرَّحمن'])('يقبل %s', (name) => {
    expect(customerNameError(name)).toBeNull();
  });

  it.each(['', 'مح', 'A', 'م ح', 'أحمد@', 'أحمد_علي', 'Ali.', 'سارة!', 'أحمد-علي', 'أحمد123', 'زبون ٣', '😀😀😀'])(
    'يرفض %s',
    (name) => {
      expect(customerNameError(name)).toBeTruthy();
    }
  );

  it('رسائل واضحة', () => {
    expect(customerNameError('مح')).toBe('اسم العميل يجب أن يكون أكثر من حرفين');
    expect(customerNameError('أحمد#')).toContain('(#)');
    expect(customerNameError('أحمد1')).toContain('أرقام');
  });

  it('ينظف المسافات الزائدة', () => {
    expect(cleanCustomerName('  سارة   محمد ')).toBe('سارة محمد');
  });
});

describe('نموذج طلب المتجر مع درب السبيل', () => {
  const base = { name: 'اختبار تجريبي', phones: ['0912345678'], city: 'طرابلس', area: 'جنزور', addressDetails: 'قرب الجامع' };

  it('بيانات صحيحة بدون أخطاء', () => {
    expect(validateCheckout(base, { darbPricing: true })).toEqual([]);
  });

  it('الاسم غير الصالح يظهر على حقل الاسم', () => {
    const errs = validateCheckout({ ...base, name: 'أحمد$' }, { darbPricing: true });
    expect(errs[0].field).toBe('name');
    expect(errs[0].message).toContain('الرموز');
  });

  it('المنطقة والعنوان التفصيلي مطلوبان مع درب السبيل', () => {
    const errs = validateCheckout({ ...base, area: '', addressDetails: '' }, { darbPricing: true });
    expect(errs.map((e) => e.field)).toEqual(['area', 'addressDetails']);
    expect(errs[0].message).toBe('يرجى اختيار المنطقة من القائمة');
  });

  it('العنوان التفصيلي غير مطلوب في الأسعار اليدوية أو الاستلام', () => {
    expect(validateCheckout({ ...base, addressDetails: '' })).toEqual([]);
    expect(validateCheckout({ ...base, area: '', addressDetails: '' }, { isPickup: true, darbPricing: true })).toEqual([]);
  });

  it('أخطاء الخادم تُربط بالحقل الصحيح', () => {
    const err = (detail) => ({ response: { status: 422, data: { detail } } });
    expect(classifyOrderError(err('اسم العميل يجب أن يكون أكثر من حرفين')).field).toBe('name');
    expect(classifyOrderError(err('يرجى كتابة العنوان بالتفصيل أو أقرب نقطة دالة')).field).toBe('addressDetails');
    expect(classifyOrderError(err('يرجى اختيار المدينة والمنطقة من القائمة')).field).toBe('area');
  });
});
