/**
 * عند انتهاء الجلسة (401) نمسح بيانات الدخول ونحوّل لصفحة الدخول،
 * بدل عرض قوائم فارغة. العمليات المحفوظة بدون نت (IndexedDB) لا تُمس.
 */
export function handleAuthError(error) {
  const token = localStorage.getItem('token');
  const sent = error?.config?.headers?.Authorization;
  // فقط إذا رُفض التوكن الحالي نفسه: لا يشمل فشل تسجيل الدخول،
  // ولا رداً متأخراً لتوكن قديم بعد دخول جديد
  if (error?.response?.status === 401 && token && sent === `Bearer ${token}`) {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    window.location.replace('/login');
  }
  return Promise.reject(error);
}

export function attachAuthExpiry(client) {
  // الـ instances الوهمية في الاختبارات قد لا تملك interceptors
  client?.interceptors?.response?.use((response) => response, handleAuthError);
}
