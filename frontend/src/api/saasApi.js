import axios from 'axios';
import { API_BASE_URL as API_URL } from '../config/api';

const getAuthHeaders = (isMultipart = false) => {
  const token = localStorage.getItem('token');
  const headers = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (!isMultipart) {
    headers['Content-Type'] = 'application/json';
  }
  return { headers };
};

export const saasApi = {
  // 1. إعدادات المتجر الأساسية والهوية
  getStoreSettings: async () => {
    const res = await axios.get(`${API_URL}/saas/store-settings`, getAuthHeaders());
    return res.data;
  },

  updateStoreSettings: async (payload) => {
    const res = await axios.put(`${API_URL}/saas/store-settings`, payload, getAuthHeaders());
    return res.data;
  },

  uploadStoreLogo: async (file) => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await axios.post(`${API_URL}/saas/store-settings/logo`, formData, getAuthHeaders(true));
    return res.data;
  },

  // 2. مُخصّص تصميم المتجر الإلكتروني
  getMyStorefrontConfig: async () => {
    const auth = getAuthHeaders();
    const res = await axios.get(`${API_URL}/saas/storefront/my-config`, {
      params: { _t: Date.now() },
      headers: {
        ...auth.headers,
        'Cache-Control': 'no-cache',
      },
    });
    return res.data;
  },

  uploadStorefrontImage: async (file, kind = 'hero') => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('kind', kind);
    const res = await axios.post(`${API_URL}/saas/storefront/upload-image`, formData, getAuthHeaders(true));
    return res.data;
  },

  updateMyStorefrontConfig: async (payload) => {
    const res = await axios.put(`${API_URL}/saas/storefront/my-config`, payload, getAuthHeaders());
    return res.data;
  },

  // 3. المتجر العام للزبائن (بدون تسجيل دخول)
  getPublicStorefront: async (storeIdentifier = 'bellagio', options = {}) => {
    const slug = storeIdentifier || 'bellagio';
    const config = options?.fresh
      ? { params: { _t: Date.now() }, headers: { 'Cache-Control': 'no-cache' } }
      : undefined;
    const res = await axios.get(`${API_URL}/saas/storefront/public/${slug}`, config);
    return res.data;
  },

  createPublicStorefrontOrder: async (storeIdentifier = 'bellagio', payload) => {
    const slug = storeIdentifier || 'bellagio';
    const res = await axios.post(`${API_URL}/saas/storefront/public/${slug}/orders`, payload);
    return res.data;
  },

  getPublicStorefrontOrderStatuses: async (storeIdentifier = 'bellagio', orders) => {
    const slug = storeIdentifier || 'bellagio';
    const res = await axios.post(`${API_URL}/saas/storefront/public/${slug}/orders/status`, { orders });
    return res.data;
  },

  createPublicReturnExchange: async (storeIdentifier = 'bellagio', orderId, payload) => {
    const slug = storeIdentifier || 'bellagio';
    const res = await axios.post(
      `${API_URL}/saas/storefront/public/${slug}/orders/${orderId}/return-exchange`,
      payload
    );
    return res.data;
  },

  // 4. PWA المستقل للمتجر + Handoff + Web Push للزبون
  getPublicStorefrontVapidKey: async () => {
    const res = await axios.get(`${API_URL}/saas/storefront/public/vapid-public-key`);
    return res.data;
  },

  createStorefrontPwaHandoff: async (storeIdentifier = 'bellagio', payload) => {
    const slug = storeIdentifier || 'bellagio';
    const res = await axios.post(`${API_URL}/saas/storefront/public/${slug}/pwa-handoff`, payload);
    return res.data;
  },

  getStorefrontPwaHandoff: async (storeIdentifier = 'bellagio', handoffToken) => {
    const slug = storeIdentifier || 'bellagio';
    const res = await axios.get(
      `${API_URL}/saas/storefront/public/${slug}/pwa-handoff/${encodeURIComponent(handoffToken)}`
    );
    return res.data;
  },

  subscribeStorefrontCustomerPush: async (storeIdentifier = 'bellagio', payload) => {
    const slug = storeIdentifier || 'bellagio';
    const res = await axios.post(`${API_URL}/saas/storefront/public/${slug}/push/subscribe`, payload);
    return res.data;
  },

  unsubscribeStorefrontCustomerPush: async (storeIdentifier = 'bellagio', endpoint) => {
    const slug = storeIdentifier || 'bellagio';
    const res = await axios.post(`${API_URL}/saas/storefront/public/${slug}/push/unsubscribe`, { endpoint });
    return res.data;
  },

  // 5. إشعارات الموظفين (In-App + Web Push)
  getNotifications: async (limit = 30) => {
    const res = await axios.get(`${API_URL}/notifications/`, { params: { limit }, ...getAuthHeaders() });
    return res.data;
  },

  markNotificationRead: async (notificationId) => {
    const res = await axios.post(`${API_URL}/notifications/${notificationId}/read`, {}, getAuthHeaders());
    return res.data;
  },

  markAllNotificationsRead: async () => {
    const res = await axios.post(`${API_URL}/notifications/read-all`, {}, getAuthHeaders());
    return res.data;
  },

  getPushVapidKey: async () => {
    const res = await axios.get(`${API_URL}/saas/notifications/vapid-public-key`, getAuthHeaders());
    return res.data;
  },

  getPushStatus: async () => {
    const res = await axios.get(`${API_URL}/saas/notifications/status`, getAuthHeaders());
    return res.data;
  },

  subscribePush: async (subscription) => {
    const res = await axios.post(`${API_URL}/saas/notifications/subscribe`, { subscription }, getAuthHeaders());
    return res.data;
  },

  unsubscribePush: async (endpoint = '') => {
    const res = await axios.post(`${API_URL}/saas/notifications/unsubscribe`, { endpoint }, getAuthHeaders());
    return res.data;
  },

  sendTestPush: async () => {
    const res = await axios.post(`${API_URL}/saas/notifications/test`, {}, getAuthHeaders());
    return res.data;
  },
};
