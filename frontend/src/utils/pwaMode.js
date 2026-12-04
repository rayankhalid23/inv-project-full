export const PWA_SESSION_KEY = 'makhzani_pwa_session';
export const SHOP_PWA_SESSION_KEY = 'matjari_shop_pwa_session';

const STANDALONE_DISPLAY_MODES = [
  '(display-mode: standalone)',
  '(display-mode: fullscreen)',
  '(display-mode: minimal-ui)',
  '(display-mode: window-controls-overlay)',
];

/**
 * يحدد ما إذا كان المستخدم يشغّل متجر زبون مثبّت (Storefront PWA تحت /shop/...).
 */
export function isRunningAsShopPwa(win = typeof window !== 'undefined' ? window : undefined) {
  if (!win) return false;
  const pathname = win.location?.pathname || '';
  const isShopPath = pathname === '/shop' || pathname.startsWith('/shop/');
  try {
    const params = new URLSearchParams(win.location?.search || '');
    if (params.get('source') === 'shop_pwa') {
      try {
        win.sessionStorage?.setItem(SHOP_PWA_SESSION_KEY, '1');
      } catch {}
      return true;
    }
    if (isShopPath && win.sessionStorage?.getItem(SHOP_PWA_SESSION_KEY) === '1') {
      return true;
    }
  } catch {}

  if (!isShopPath) return false;

  if (typeof win.matchMedia === 'function') {
    for (const query of STANDALONE_DISPLAY_MODES) {
      try {
        if (win.matchMedia(query)?.matches) return true;
      } catch {}
    }
  }
  if (win.navigator?.standalone === true) return true;
  try {
    if (win.document?.referrer?.includes('android-app://')) return true;
  } catch {}
  return false;
}

/**
 * يحدد ما إذا كان التطبيق يعمل حالياً كتطبيق مثبّت (PWA)
 * وليس داخل تبويب متصفح ويب عادي.
 *
 * نعتمد على:
 * 1. استعلامات display-mode القياسية (Android / Desktop / Windows Overlay)
 * 2. navigator.standalone في Safari على iOS
 * 3. android-app:// في referrer لتطبيقات TWA
 * 4. معامل ?source=pwa القادم من manifest start_url (يُحفظ في sessionStorage فقط
 *    حتى لا يتسرب إلى تبويبات المتصفح العادية على نفس الهاتف).
 */
export function isRunningAsInstalledPwa(win = typeof window !== 'undefined' ? window : undefined) {
  if (!win) return false;

  if (typeof win.matchMedia === 'function') {
    for (const query of STANDALONE_DISPLAY_MODES) {
      try {
        if (win.matchMedia(query)?.matches) {
          return true;
        }
      } catch {
        // تجاهل الاستعلامات غير المدعومة في المتصفحات القديمة
      }
    }
  }

  if (win.navigator?.standalone === true) {
    return true;
  }

  try {
    if (win.document?.referrer?.includes('android-app://')) {
      return true;
    }
  } catch {
    // تجاهل أي قيود وصول إلى referrer
  }

  try {
    const search = win.location?.search || '';
    const params = new URLSearchParams(search);
    if (params.get('source') === 'pwa') {
      try {
        win.sessionStorage?.setItem(PWA_SESSION_KEY, '1');
      } catch {
        // تجاهل أخطاء التخزين في الوضع الخاص
      }
      return true;
    }
    if (win.sessionStorage?.getItem(PWA_SESSION_KEY) === '1') {
      return true;
    }
  } catch {
    // تجاهل أخطاء تحليل الرابط أو sessionStorage
  }

  return false;
}

/**
 * المسار الذي يُوجَّه إليه المستخدم فور تسجيل الخروج:
 * - في التطبيق المثبّت (PWA): صفحة تسجيل الدخول (/login)
 * - في متصفح الويب العادي: صفحة الهبوط (/)
 */
export function getPostLogoutRoute(win = typeof window !== 'undefined' ? window : undefined) {
  return isRunningAsInstalledPwa(win) ? '/login' : '/';
}

export function getDefaultHomeRoute(user) {
  if (!user) return '/login';
  if (Number(user?.role_id) === 4 && !user?.is_super_admin) {
    return '/delivery';
  }
  return '/dashboard';
}

/**
 * المسار البديل للجذر (/) في التطبيق المثبّت:
 * - في متصفح الويب العادي: null (يعرض صفحة الهبوط)
 * - في التطبيق المثبّت: /delivery لموظف التوصيل أو /dashboard للبقية إذا كان مسجّلاً، وإلا /login
 */
export function getPwaRootRedirect(user, win = typeof window !== 'undefined' ? window : undefined) {
  if (!isRunningAsInstalledPwa(win)) {
    return null;
  }
  return user ? getDefaultHomeRoute(user) : '/login';
}
