import { saasApi } from '../api/saasApi';

const SW_READY_TIMEOUT_MS = 10000;

/**
 * تحويل مفتاح VAPID العام من صيغة Base64URL إلى Uint8Array المطلوبة لـ PushManager.subscribe
 */
export function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

/**
 * مقارنة مفتاح الخادم (applicationServerKey) في الاشتراك الحالي مع مفتاح VAPID الحالي من السيرفر.
 * إذا اختلف المفتاحان، سترفض Apple Web Push / FCM الإشعارات بكود 401/403، لذا يجب تجديد الاشتراك.
 */
export function isSameApplicationServerKey(subscription, vapidPublicKey) {
  try {
    const existingKeyBuffer = subscription?.options?.applicationServerKey;
    if (!existingKeyBuffer || !vapidPublicKey) return false;
    const existingBytes = new Uint8Array(existingKeyBuffer);
    const targetBytes = urlBase64ToUint8Array(vapidPublicKey);
    if (existingBytes.length !== targetBytes.length) return false;
    for (let i = 0; i < existingBytes.length; i += 1) {
      if (existingBytes[i] !== targetBytes[i]) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function isStandaloneMode() {
  if (typeof window === 'undefined') return false;
  const mqStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  return Boolean(
    mqStandalone ||
      window.navigator?.standalone === true ||
      (typeof document !== 'undefined' && document.referrer?.includes('android-app://'))
  );
}

export function isIOSDevice() {
  if (typeof navigator === 'undefined') return false;
  const ua = (navigator.userAgent || '').toLowerCase();
  const isClassicIOS = /iphone|ipad|ipod/.test(ua);
  // iPadOS 13+ يظهر أحياناً كـ Macintosh مع دعم اللمس المتعدد
  const isIPadOS = navigator.platform === 'MacIntel' && (navigator.maxTouchPoints || 0) > 1;
  return isClassicIOS || isIPadOS;
}

export function isAndroidDevice() {
  if (typeof navigator === 'undefined') return false;
  return /android/i.test(navigator.userAgent || '');
}

export function isWebPushSupported() {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function getNotificationPermissionState() {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission; // 'default' | 'granted' | 'denied'
}

/**
 * كشف دقيق لبيئة الهاتف وحالة دعم إشعارات شاشة القفل (آيفون / أندرويد / كمبيوتر).
 */
export function detectNotificationEnvironment() {
  const ios = isIOSDevice();
  const android = isAndroidDevice();
  const platform = ios ? 'ios' : android ? 'android' : 'desktop';
  const standalone = isStandaloneMode();
  const supported = isWebPushSupported();
  const permission = getNotificationPermissionState();

  let status = 'supported';
  if (ios && !standalone && !supported) {
    // على الآيفون (iOS 16.4+) لا تتوفر واجهة Web Push إلا بعد التثبيت على الشاشة الرئيسية
    status = 'ios-needs-install';
  } else if (!supported) {
    status = 'unsupported';
  } else if (permission === 'denied') {
    status = 'denied';
  }

  return {
    platform,
    isIOS: ios,
    isAndroid: android,
    isMobile: ios || android,
    isStandalone: standalone,
    isWebPushSupported: supported,
    permission,
    status,
  };
}

/**
 * ضمان وجود Service Worker نشط وجاهز مع مهلة زمنية حتى لا يتجمد الطلب أبداً.
 */
export async function getServiceWorkerRegistration() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
    throw new Error('المتصفح لا يدعم Service Worker.');
  }

  let existing = null;
  try {
    existing = await navigator.serviceWorker.getRegistration('/');
  } catch {
    existing = null;
  }

  if (!existing) {
    try {
      await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    } catch {
      // قد يكون مسجلاً مسبقاً بنطاق مختلف أو تحت Vite dev server
    }
  }

  const readyPromise = navigator.serviceWorker.ready;
  const timeoutPromise = new Promise((_, reject) => {
    setTimeout(() => {
      reject(new Error('تعذر تجهيز خدمة الإشعارات في الخلفية. أعد تحميل الصفحة وحاول مجدداً.'));
    }, SW_READY_TIMEOUT_MS);
  });

  return Promise.race([readyPromise, timeoutPromise]);
}

export async function getActivePushSubscription() {
  if (!isWebPushSupported()) return null;
  try {
    const registration = await getServiceWorkerRegistration();
    return await registration.pushManager.getSubscription();
  } catch {
    return null;
  }
}

export async function savePushSubscriptionToServer(subscriptionOrJson) {
  const subJson =
    typeof subscriptionOrJson?.toJSON === 'function'
      ? subscriptionOrJson.toJSON()
      : subscriptionOrJson;

  if (!subJson?.endpoint || !subJson?.keys?.p256dh || !subJson?.keys?.auth) {
    throw new Error('بيانات اشتراك الإشعارات غير مكتملة.');
  }

  await saasApi.subscribePushNotifications({
    endpoint: subJson.endpoint,
    keys: {
      p256dh: subJson.keys.p256dh,
      auth: subJson.keys.auth,
    },
  });

  return subJson;
}

async function subscribeWithFreshKey(registration, vapidPublicKey) {
  let subscription = await registration.pushManager.getSubscription();

  // إذا كان هناك اشتراك قديم بمفتاح VAPID مختلف، نلغيه وننشئ اشتراكاً جديداً مطابقاً للسيرفر
  if (subscription && !isSameApplicationServerKey(subscription, vapidPublicKey)) {
    try {
      await subscription.unsubscribe();
    } catch {
      // ignore
    }
    subscription = null;
  }

  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
    });
  }

  return subscription;
}

/**
 * طلب إذن الإشعارات والاشتراك في Web Push وحفظ الاشتراك في قاعدة البيانات لمتجر التاجر الحالي.
 * مهم جداً لآيفون (iOS Safari): يتم استدعاء Notification.requestPermission() أولاً قبل أي await
 * ليبقى مرتبطاً مباشرةً بنقرة المستخدم.
 */
export async function enableMatjariPushNotifications() {
  const env = detectNotificationEnvironment();
  if (env.status === 'ios-needs-install') {
    throw new Error(
      'على الآيفون، يرجى إضافة التطبيق إلى الشاشة الرئيسية أولاً عبر زر المشاركة في Safari ثم فتحه من الشاشة الرئيسية لتفعيل الإشعارات.'
    );
  }
  if (!env.isWebPushSupported) {
    throw new Error('هذا المتصفح لا يدعم إشعارات الهاتف في الخلفية.');
  }

  let permission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }

  if (permission !== 'granted') {
    throw new Error(
      env.isIOS
        ? 'تم رفض إذن الإشعارات. يمكنك تفعيله من إعدادات الآيفون ← متجري ← الإشعارات.'
        : 'لم يتم منح إذن الإشعارات. يرجى تفعيله من إعدادات المتصفح أو الهاتف.'
    );
  }

  const registration = await getServiceWorkerRegistration();
  const { public_key: vapidPublicKey } = await saasApi.getVapidPublicKey();
  if (!vapidPublicKey) {
    throw new Error('تعذر جلب مفتاح الإشعارات من الخادم.');
  }

  const subscription = await subscribeWithFreshKey(registration, vapidPublicKey);
  await savePushSubscriptionToServer(subscription);
  return subscription;
}

/**
 * مزامنة صامتة للاشتراك إذا كان المستخدم قد منح الإذن مسبقاً.
 * تتحقق أيضاً من تطابق مفتاح VAPID وتجدّد الاشتراك تلقائياً عند الحاجة.
 */
export async function syncExistingPushSubscription() {
  if (!isWebPushSupported() || Notification.permission !== 'granted') return null;
  try {
    const registration = await getServiceWorkerRegistration();
    const { public_key: vapidPublicKey } = await saasApi.getVapidPublicKey();
    if (!vapidPublicKey) return null;

    const subscription = await subscribeWithFreshKey(registration, vapidPublicKey);
    await savePushSubscriptionToServer(subscription);
    return subscription;
  } catch {
    return null;
  }
}

export async function disableMatjariPushNotifications() {
  const subscription = await getActivePushSubscription();
  if (!subscription) return;
  const endpoint = subscription.endpoint;
  try {
    await saasApi.unsubscribePushNotifications(endpoint);
  } catch {
    // نستمر بإلغاء الاشتراك المحلي حتى لو تعذر الاتصال
  }
  try {
    await subscription.unsubscribe();
  } catch {
    // ignore
  }
}
