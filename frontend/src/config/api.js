/**
 * المصدر الموحد لعنوان الـ API في واجهة بيلاجو.
 * يعمل تلقائياً مع نفس النطاق (window.location.origin + /api) في الإنتاج والتطوير.
 */
const rawApiUrl =
  import.meta.env?.VITE_API_URL ||
  (typeof window !== 'undefined' && window.location?.origin
    ? `${window.location.origin}/api`
    : '/api');

export const API_BASE_URL = String(rawApiUrl).replace(/\/+$/, '');
export const BACKEND_ORIGIN = API_BASE_URL.replace(/\/api$/, '');
