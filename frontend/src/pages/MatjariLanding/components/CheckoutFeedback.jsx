import React, { useEffect } from 'react';
import { AlertCircle, X } from 'lucide-react';

/** رسالة الخطأ أسفل الحقل مباشرة. */
export function FieldError({ id, message }) {
  if (!message) return null;
  return (
    <p
      id={`checkout-error-${id}`}
      data-testid={`field-error-${id}`}
      role="alert"
      className="mt-1.5 flex items-start gap-1.5 text-[12px] font-bold text-rose-500 animate-in fade-in slide-in-from-top-1 duration-200"
    >
      <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </p>
  );
}

/** تنبيه علوي نظيف للأخطاء العامة التي لا تخص حقلاً بعينه. */
export function StoreErrorToast({ message, onClose, duration = 7000 }) {
  useEffect(() => {
    if (!message) return undefined;
    const timer = setTimeout(onClose, duration);
    return () => clearTimeout(timer);
  }, [message, duration]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!message) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 z-[60] flex justify-center px-3 top-[calc(0.75rem+var(--sf-top,0px))]">
      <div
        data-testid="store-error-toast"
        role="alert"
        className="pointer-events-auto w-full max-w-[420px] flex items-center gap-3 rounded-2xl border border-rose-100 bg-white px-3 py-2.5 shadow-[0_16px_40px_-12px_rgba(18,12,9,0.3)] animate-in fade-in slide-in-from-top-4 duration-300"
      >
        <span className="w-9 h-9 rounded-full bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
          <AlertCircle className="w-5 h-5" aria-hidden="true" />
        </span>
        <p className="flex-1 min-w-0 text-right text-[12.5px] font-bold leading-relaxed text-slate-800">{message}</p>
        <button
          type="button"
          aria-label="إغلاق التنبيه"
          data-testid="store-error-toast-close"
          onClick={(e) => {
            e.stopPropagation();
            onClose();
          }}
          className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 text-slate-400 hover:bg-slate-100 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
