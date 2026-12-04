import { saasApi } from '../api/saasApi';
import { API_BASE_URL, BACKEND_ORIGIN } from '../config/api';
import {
  urlBase64ToUint8Array,
  isSameApplicationServerKey,
  getServiceWorkerRegistration,
  isWebPushSupported,
  getNotificationPermissionState,
  isIOSDevice,
  isAndroidDevice,
} from './pushNotifications';
import { isRunningAsShopPwa } from './pwaMode';

let activeManifestBlobUrl = null;

/**
 * كشف بيئة تثبيت تطبيق المتجر على هاتف الزبون بدقة (أندرويد، آيفون Safari، متصفح داخل تطبيق، كمبيوتر).
 */
export function detectStorefrontInstallEnv() {
  if (typeof navigator === 'undefined' || typeof window === 'undefined') {
    return {
      kind: 'desktop',
      isIOS: false,
      isAndroid: false,
      isInAppBrowser: false,
      isStandalone: false,
      pushSupported: false,
      pushPermission: 'unsupported',
    };
  }

  const ua = (navigator.userAgent || '').toLowerCase();
  const isIOS = isIOSDevice();
  const isAndroid = isAndroidDevice();
  const isInAppBrowser =
    /instagram|fban|fbav|fb_iab|messenger|whatsapp|snapchat|tiktok|bytedance|musical_ly|telegram|linkedin|twitter|micromessenger|line\//.test(
      ua
    );
  const isIOSNonSafari = isIOS && (/crios|fxios|opios|edgios|mercury|duckduckgo|gsa\//.test(ua) || isInAppBrowser);
  const isStandalone = isRunningAsShopPwa(window);

  let kind = 'desktop';
  if (isInAppBrowser) {
    kind = 'in-app-browser';
  } else if (isIOS) {
    kind = isIOSNonSafari ? 'ios-wrong-browser' : 'ios-safari';
  } else if (isAndroid) {
    kind = 'android';
  }

  return {
    kind,
    isIOS,
    isAndroid,
    isInAppBrowser,
    isStandalone,
    pushSupported: isWebPushSupported(),
    pushPermission: getNotificationPermissionState(),
  };
}

/**
 * تحويل مسار شعار المتجر إلى رابط مطلق صالح للأيقونات.
 */
function resolveAbsoluteIconUrl(rawLogoUrl) {
  const clean = String(rawLogoUrl || '').trim();
  if (!clean || clean.startsWith('data:') || clean.startsWith('blob:')) return '';
  if (clean.startsWith('http://') || clean.startsWith('https://')) return clean;
  const origin =
    BACKEND_ORIGIN && BACKEND_ORIGIN.startsWith('http')
      ? BACKEND_ORIGIN
      : typeof window !== 'undefined'
        ? window.location.origin
        : '';
  const path = clean.startsWith('/') ? clean : `/${clean}`;
  return origin ? `${origin}${path}` : path;
}

function inferIconType(url) {
  const low = String(url || '').toLowerCase().split('?')[0];
  if (low.endsWith('.webp')) return 'image/webp';
  if (low.endsWith('.svg')) return 'image/svg+xml';
  if (low.endsWith('.jpg') || low.endsWith('.jpeg')) return 'image/jpeg';
  return 'image/png';
}

function upsertHeadLink(rel, attrs) {
  if (typeof document === 'undefined' || !document.head) return null;
  let el = document.head.querySelector(`link[rel="${rel}"]`);
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    document.head.appendChild(el);
  }
  Object.entries(attrs).forEach(([k, v]) => {
    if (v !== undefined && v !== null) el.setAttribute(k, String(v));
  });
  return el;
}

function upsertHeadMeta(name, content) {
  if (typeof document === 'undefined' || !document.head) return null;
  let el = document.head.querySelector(`meta[name="${name}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute('name', name);
    document.head.appendChild(el);
  }
  el.setAttribute('content', String(content));
  return el;
}

/**
 * تطبيق هوية الـ PWA الديناميكية للمتجر داخل <head> (Manifest + أيقونة الآيفون + الاسم + اللون)
 * وتحديث رابط الصفحة بـ ?handoff=... حتى يحفظه Safari و Chrome تلقائياً عند التثبيت.
 */
export function applyStorefrontPwaHead({
  storeIdentifier,
  storeName,
  themeColor = '#7A1C32',
  bgColor = '#FFFFFF',
  logoUrl = '',
  handoffToken = '',
  syncBrowserUrl = false,
}) {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  const slug = String(storeIdentifier || '').trim();
  if (!slug) return;

  const cleanName = String(storeName || 'متجري').trim() || 'متجري';
  const cleanShortName = cleanName.slice(0, 18).trim() || 'متجري';
  const cleanHandoff = String(handoffToken || '').trim();
  const origin = window.location.origin;

  const sameOriginBackend =
    !BACKEND_ORIGIN ||
    BACKEND_ORIGIN === origin ||
    !BACKEND_ORIGIN.startsWith('http');

  const absLogo = resolveAbsoluteIconUrl(logoUrl);
  const appleIcon = absLogo || `${origin}/apple-touch-icon.png`;

  upsertHeadMeta('apple-mobile-web-app-title', cleanName);
  upsertHeadMeta('apple-mobile-web-app-status-bar-style', 'default');
  upsertHeadMeta('theme-color', themeColor || '#7A1C32');
  upsertHeadLink('apple-touch-icon', { sizes: '180x180', href: appleIcon });

  if (!sameOriginBackend && isIOSDevice() && API_BASE_URL.startsWith('http')) {
    // Safari على iOS لا يعتمد على Manifest بصيغة blob: نطلبه من الخادم مع أصل الواجهة
    const params = new URLSearchParams({ origin });
    if (cleanHandoff) params.set('handoff', cleanHandoff);
    upsertHeadLink('manifest', {
      href: `${API_BASE_URL}/saas/storefront/public/${encodeURIComponent(slug)}/manifest.json?${params.toString()}`,
    });
  } else if (sameOriginBackend) {
    const qs = cleanHandoff ? `?handoff=${encodeURIComponent(cleanHandoff)}` : '';
    const manifestHref = `/shop/${encodeURIComponent(slug)}/manifest.json${qs}`;
    upsertHeadLink('manifest', { href: manifestHref });
  } else {
    // في حالة فصل الواجهة (Vercel) عن الخادم (Render): نولّد Manifest متطابق الأصل (same-origin start_url)
    const params = new URLSearchParams({ source: 'shop_pwa' });
    if (cleanHandoff) params.set('handoff', cleanHandoff);
    const basePath = `/shop/${encodeURIComponent(slug)}`;
    const startUrl = `${origin}${basePath}?${params.toString()}`;
    const ordersParams = new URLSearchParams(params);
    ordersParams.set('view', 'orders');

    const icons = [];
    if (absLogo) {
      const mime = inferIconType(absLogo);
      icons.push(
        { src: absLogo, sizes: '192x192', type: mime, purpose: 'any' },
        { src: absLogo, sizes: '512x512', type: mime, purpose: 'any' }
      );
    }
    icons.push(
      { src: `${origin}/pwa-192x192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
      { src: `${origin}/pwa-512x512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
      { src: `${origin}/maskable-icon-512x512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' }
    );

    const manifestObj = {
      id: `${origin}${basePath}`,
      name: cleanName,
      short_name: cleanShortName,
      description: `تطبيق متجر ${cleanName} للتسوق ومتابعة الطلبات`,
      start_url: startUrl,
      scope: `${origin}${basePath}`,
      display: 'standalone',
      orientation: 'any',
      background_color: bgColor || '#FFFFFF',
      theme_color: themeColor || '#7A1C32',
      dir: 'rtl',
      lang: 'ar',
      prefer_related_applications: false,
      icons,
      shortcuts: [
        {
          name: 'طلباتي',
          short_name: 'طلباتي',
          url: `${origin}${basePath}?${ordersParams.toString()}`,
          icons: [{ src: icons[0].src, sizes: '192x192' }],
        },
      ],
    };

    try {
      const blob = new Blob([JSON.stringify(manifestObj)], { type: 'application/manifest+json' });
      const nextUrl = URL.createObjectURL(blob);
      upsertHeadLink('manifest', { href: nextUrl });
      if (activeManifestBlobUrl) {
        try {
          URL.revokeObjectURL(activeManifestBlobUrl);
        } catch {}
      }
      activeManifestBlobUrl = nextUrl;
    } catch {
      // fallback silently
    }
  }

  // تضمين رمز النقل في رابط المتصفح الحالي حتى يحفظه Safari على iOS عند "إضافة للشاشة الرئيسية"
  if (syncBrowserUrl && cleanHandoff && typeof window.history?.replaceState === 'function') {
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('handoff', cleanHandoff);
      window.history.replaceState(null, '', `${url.pathname}?${url.searchParams.toString()}`);
    } catch {}
  }
}

/**
 * تفعيل إشعارات حالة الطلب للزبون (Web Push) وربطها بكافة طلباته الموثقة في هذا المتجر.
 * يستدعي Notification.requestPermission() أولاً قبل أي await لتوافق تام مع iOS Safari.
 */
export async function enableStorefrontCustomerPush({ storeIdentifier, orders }) {
  const env = detectStorefrontInstallEnv();
  if (env.isIOS && !env.isStandalone && !env.pushSupported) {
    throw new Error(
      'على الآيفون، أضف المتجر للشاشة الرئيسية أولاً ثم افتحه من الأيقونة لتفعيل إشعارات حالة طلبيتك.'
    );
  }
  if (!env.pushSupported) {
    throw new Error('هذا المتصفح لا يدعم إشعارات الهاتف حالياً.');
  }

  const validOrders = (orders || [])
    .filter((o) => o?.order_id && o?.tracking_token)
    .map((o) => ({ order_id: Number(o.order_id), tracking_token: String(o.tracking_token) }));

  if (validOrders.length === 0) {
    throw new Error('لا توجد طلبات مسجّلة لربط الإشعارات بها.');
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    throw new Error(
      env.isIOS
        ? 'تم رفض إذن الإشعارات. يمكنك تفعيله من إعدادات الآيفون ← الإشعارات.'
        : 'لم يتم منح إذن الإشعارات. يمكنك تفعيله من إعدادات المتصفح.'
    );
  }

  const registration = await getServiceWorkerRegistration();
  const { public_key: vapidPublicKey } = await saasApi.getPublicStorefrontVapidKey();
  if (!vapidPublicKey) {
    throw new Error('تعذر تهيئة مفتاح الإشعارات من الخادم.');
  }

  let subscription = await registration.pushManager.getSubscription();
  if (subscription && !isSameApplicationServerKey(subscription, vapidPublicKey)) {
    try {
      await subscription.unsubscribe();
    } catch {}
    subscription = null;
  }

  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    });
  }

  const subJson = typeof subscription.toJSON === 'function' ? subscription.toJSON() : subscription;
  if (!subJson?.endpoint || !subJson?.keys?.p256dh || !subJson?.keys?.auth) {
    throw new Error('بيانات اشتراك الإشعارات غير مكتملة.');
  }

  const res = await saasApi.subscribeStorefrontCustomerPush(storeIdentifier, {
    endpoint: subJson.endpoint,
    keys: {
      p256dh: subJson.keys.p256dh,
      auth: subJson.keys.auth,
    },
    orders: validOrders,
  });

  return { subscription: subJson, ...res };
}

/**
 * مزامنة صامتة لربط أي طلبات جديدة باشتراك الإشعارات إذا كان الزبون قد وافق على الإشعارات مسبقاً.
 */
export async function syncExistingStorefrontCustomerPush({ storeIdentifier, orders }) {
  if (!isWebPushSupported() || getNotificationPermissionState() !== 'granted') return null;
  const validOrders = (orders || [])
    .filter((o) => o?.order_id && o?.tracking_token)
    .map((o) => ({ order_id: Number(o.order_id), tracking_token: String(o.tracking_token) }));
  if (!validOrders.length) return null;

  try {
    const registration = await getServiceWorkerRegistration();
    const { public_key: vapidPublicKey } = await saasApi.getPublicStorefrontVapidKey();
    if (!vapidPublicKey) return null;

    let subscription = await registration.pushManager.getSubscription();
    if (subscription && !isSameApplicationServerKey(subscription, vapidPublicKey)) {
      try {
        await subscription.unsubscribe();
      } catch {}
      subscription = null;
    }
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });
    }
    const subJson = typeof subscription.toJSON === 'function' ? subscription.toJSON() : subscription;
    if (!subJson?.endpoint || !subJson?.keys?.p256dh || !subJson?.keys?.auth) return null;

    return await saasApi.subscribeStorefrontCustomerPush(storeIdentifier, {
      endpoint: subJson.endpoint,
      keys: {
        p256dh: subJson.keys.p256dh,
        auth: subJson.keys.auth,
      },
      orders: validOrders,
    });
  } catch {
    return null;
  }
}

/**
 * بناء رابط التتبع السحري المباشر لطلب الزبون (يعمل على أي هاتف أو متصفح بدون تثبيت).
 */
export function buildMagicTrackingUrl({ storeIdentifier, orderId, trackingToken, origin }) {
  const baseOrigin =
    origin || (typeof window !== 'undefined' ? window.location.origin : '');
  const slug = encodeURIComponent(String(storeIdentifier || '1').trim());
  const params = new URLSearchParams();
  if (orderId) params.set('track', String(orderId));
  if (trackingToken) params.set('t', String(trackingToken));
  const qs = params.toString();
  return `${baseOrigin}/shop/${slug}${qs ? `?${qs}` : ''}`;
}

/**
 * بناء رابط حفظ التتبع عبر واتساب (خيار ثانوي لمن لا يريد تحميل التطبيق).
 */
export function buildWhatsappSaveTrackingUrl({
  storeName,
  orderId,
  trackingUrl,
  storeWhatsappNumber = '',
  totalLabel = '',
}) {
  const lines = [
    `📦 رابط متابعة طلبي رقم #${orderId} من متجر ${storeName || 'متجري'}`,
    totalLabel ? `الإجمالي: ${totalLabel}` : '',
    `رابط المتابعة المباشر:`,
    trackingUrl,
  ].filter(Boolean);

  const text = encodeURIComponent(lines.join('\n'));
  const cleanWa = String(storeWhatsappNumber || '').replace(/\D/g, '');
  if (cleanWa) {
    return `https://wa.me/${cleanWa}?text=${text}`;
  }
  return `https://wa.me/?text=${text}`;
}

// ---------------------------------------------------------------------------
// رمز المزامنة الثابت لجهاز الزبون: يربط متصفح Safari بالتطبيق المثبّت على الشاشة الرئيسية
// ---------------------------------------------------------------------------
const SYNC_CACHE_NAME = 'matjari-shop-sync';
const SYNC_TOKEN_RE = /^[A-Za-z0-9_-]{8,64}$/;

const syncTokenKey = (scope) => `matjari_sync_token_v1_${scope}`;
const syncCookieName = (scope) => `mj_shop_sync_${encodeURIComponent(scope)}`;
const syncCacheKey = (scope) => `/shop/__sync__/${encodeURIComponent(scope)}`;

function generateSyncToken() {
  if (!globalThis.crypto?.getRandomValues) return '';
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(24));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** حفظ الرمز في localStorage + Cookie + Cache Storage (الأخيران احتياطيان لانتقاله إلى التطبيق المثبّت). */
export function rememberStorefrontSyncToken(scope, token) {
  if (!SYNC_TOKEN_RE.test(String(token || ''))) return;
  try {
    localStorage.setItem(syncTokenKey(scope), token);
  } catch {}
  try {
    const secure = window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${syncCookieName(scope)}=${token}; Max-Age=31536000; Path=/shop; SameSite=Lax${secure}`;
  } catch {}
  try {
    globalThis.caches
      ?.open(SYNC_CACHE_NAME)
      .then((cache) => cache.put(syncCacheKey(scope), new Response(token)))
      .catch(() => {});
  } catch {}
}

export function getOrCreateStorefrontSyncToken(scope) {
  try {
    const existing = localStorage.getItem(syncTokenKey(scope));
    if (existing && SYNC_TOKEN_RE.test(existing)) return existing;
  } catch {}
  const token = generateSyncToken();
  if (token) rememberStorefrontSyncToken(scope, token);
  return token;
}

/** يُستخدم داخل التطبيق المثبّت الفارغ إذا فتحه النظام بدون ?handoff في الرابط. */
export async function recoverStorefrontSyncToken(scope) {
  try {
    const prefix = `${syncCookieName(scope)}=`;
    const hit = String(document.cookie || '')
      .split('; ')
      .find((part) => part.startsWith(prefix));
    const value = hit ? hit.slice(prefix.length) : '';
    if (SYNC_TOKEN_RE.test(value)) return value;
  } catch {}
  try {
    const cache = await globalThis.caches?.open(SYNC_CACHE_NAME);
    const res = await cache?.match(syncCacheKey(scope));
    const value = res ? (await res.text()).trim() : '';
    if (SYNC_TOKEN_RE.test(value)) return value;
  } catch {}
  return '';
}
