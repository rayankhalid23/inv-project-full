/**
 * معالج إشعارات Web Push المخصص لمنصة «متجري» داخل Service Worker.
 * يتم استيراده تلقائياً عبر workbox.importScripts في vite.config.js
 * للحفاظ على بنية Workbox والعمل أوفلاين الحالية دون أي تعارض.
 */

const MATJARI_DEFAULT_ICON = '/matjari-icon-192.png';
const MATJARI_DEFAULT_BADGE = '/matjari-badge-96.png';

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    if (event.data) {
      payload = event.data.json();
    }
  } catch {
    try {
      const txt = event.data ? event.data.text() : '';
      payload = txt ? JSON.parse(txt) : {};
    } catch {
      payload = {};
    }
  }

  const orderId = payload.order_id || '';
  const isSuperAdminNotif = payload.scope === 'super_admin';
  const isCustomerOrderNotif = payload.scope === 'customer_order';
  const type = isSuperAdminNotif
    ? payload.type || 'new_store_trial'
    : isCustomerOrderNotif
      ? payload.type || 'order_status_update'
      : payload.type === 'returning_customer'
        ? 'returning_customer'
        : 'new_order';

  const title =
    payload.title ||
    (isSuperAdminNotif
      ? '🔔 إشعار جديد في منصة متجري'
      : isCustomerOrderNotif
        ? `تحديث حالة طلبك #${orderId}`
        : type === 'returning_customer'
          ? '❤️ زبونك رجع يطلب!'
          : '🔥 طلب جديد!');

  const body =
    payload.body ||
    (isSuperAdminNotif
      ? 'لديك تحديث جديد في لوحة مالك المنصة.'
      : isCustomerOrderNotif
        ? `تم تحديث حالة طلبك رقم #${orderId}. اضغط لعرض التفاصيل.`
        : type === 'returning_customer'
          ? `طلب رقم #${orderId} من زبون عائد.`
          : `طلب رقم #${orderId} ينتظرك في متجرك.`);

  const targetUrl =
    payload.url ||
    (isSuperAdminNotif
      ? '/dashboard?tab=notifications'
      : isCustomerOrderNotif && payload.store_slug
        ? `/shop/${payload.store_slug}?view=orders&order=${orderId}`
        : orderId
          ? `/sales?orderId=${orderId}`
          : '/sales');

  const options = {
    body,
    icon: payload.icon || MATJARI_DEFAULT_ICON,
    badge: payload.badge || MATJARI_DEFAULT_BADGE,
    tag:
      payload.tag ||
      (isSuperAdminNotif
        ? `matjari-admin-${payload.notification_id || Date.now()}`
        : isCustomerOrderNotif
          ? `matjari-customer-order-${orderId || Date.now()}`
          : `matjari-order-${orderId || Date.now()}`),
    silent: false,
    renotify: true,
    requireInteraction: false,
    dir: 'rtl',
    lang: 'ar',
    vibrate: [90, 50, 90, 50, 140],
    data: {
      url: targetUrl,
      scope: payload.scope || 'store',
      notification_id: payload.notification_id || null,
      category: payload.category || null,
      tab: payload.tab || null,
      order_id: orderId,
      store_id: payload.store_id || null,
      type,
      sound: payload.sound || '/sounds/matjari-signature.wav',
    },
  };

  event.waitUntil(
    (async () => {
      await self.registration.showNotification(title, options);

      // إبلاغ أي نافذة مفتوحة للتطبيق بتشغيل الهوية الصوتية الأصلية وتحديث الطلبات
      const clientList = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });
      for (const client of clientList) {
        try {
          client.postMessage({
            type: 'MATJARI_PUSH_RECEIVED',
            notification: {
              ...payload,
              title,
              body,
              icon: options.icon,
              url: targetUrl,
            },
          });
        } catch {
          // تجاهل أي نافذة مغلقة
        }
      }
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = event.notification?.data?.url || '/sales';

  event.waitUntil(
    (async () => {
      const clientList = await self.clients.matchAll({
        type: 'window',
        includeUncontrolled: true,
      });

      for (const client of clientList) {
        if ('focus' in client) {
          await client.focus();
          try {
            client.postMessage({
              type: 'MATJARI_NOTIFICATION_CLICK',
              url: targetUrl,
              order_id: event.notification?.data?.order_id || null,
            });
          } catch {
            // ignore
          }
          if ('navigate' in client) {
            try {
              await client.navigate(targetUrl);
            } catch {
              // ignore navigation errors on cross-origin
            }
          }
          return;
        }
      }

      if (self.clients.openWindow) {
        await self.clients.openWindow(targetUrl);
      }
    })()
  );
});
