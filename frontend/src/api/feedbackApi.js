import axios from 'axios';

const API_URL = window.location.origin;
const OWNER_TOKEN_KEY = 'matjari_owner_feedback_token';

const getStaffAuthHeaders = (extra = {}) => {
  const token = localStorage.getItem('token');
  return {
    headers: {
      Authorization: `Bearer ${token}`,
      ...extra,
    },
  };
};

export const getOwnerToken = () => localStorage.getItem(OWNER_TOKEN_KEY) || '';
export const setOwnerToken = (token) => localStorage.setItem(OWNER_TOKEN_KEY, token);
export const clearOwnerToken = () => localStorage.removeItem(OWNER_TOKEN_KEY);

const getOwnerAuthHeaders = (extra = {}) => ({
  headers: {
    Authorization: `Bearer ${getOwnerToken()}`,
    ...extra,
  },
});

// --- مسارات الموظفين والمسؤولين ---

export const getMyFeedbackStatusApi = async () => {
  const response = await axios.get(`${API_URL}/api/feedback/my-status`, getStaffAuthHeaders());
  return response.data;
};

export const submitFeedbackApi = async ({
  rating,
  comment,
  allowMarketing,
  audioBlob,
  audioDurationSec,
}) => {
  const formData = new FormData();
  formData.append('rating', String(rating));
  if (comment && comment.trim()) {
    formData.append('comment', comment.trim());
  }
  formData.append('allow_marketing', allowMarketing ? 'true' : 'false');
  if (audioBlob) {
    const ext = audioBlob.type?.includes('mp4')
      ? 'm4a'
      : audioBlob.type?.includes('ogg')
      ? 'ogg'
      : 'webm';
    formData.append('audio_file', audioBlob, `voice_feedback.${ext}`);
    if (audioDurationSec) {
      formData.append('audio_duration_sec', String(Math.min(60, Math.max(1, Math.round(audioDurationSec)))));
    }
  }

  const response = await axios.post(`${API_URL}/api/feedback/submit`, formData, {
    ...getStaffAuthHeaders({ 'Content-Type': 'multipart/form-data' }),
  });
  return response.data;
};

// --- مسارات لوحة تحكم صاحب منظومة متجري الخاصة ---

export const ownerFeedbackLoginApi = async (ownerKey) => {
  const response = await axios.post(`${API_URL}/api/feedback/owner/login`, {
    owner_key: ownerKey,
  });
  return response.data;
};

export const getOwnerFeedbacksApi = async (params = {}) => {
  const response = await axios.get(`${API_URL}/api/feedback/owner/list`, {
    params,
    ...getOwnerAuthHeaders(),
  });
  return response.data;
};

export const deleteOwnerFeedbackApi = async (feedbackId) => {
  const response = await axios.delete(
    `${API_URL}/api/feedback/owner/${feedbackId}`,
    getOwnerAuthHeaders()
  );
  return response.data;
};

export const getOwnerPushVapidKeyApi = async () => {
  const response = await axios.get(
    `${API_URL}/api/feedback/owner/push/vapid-public-key`,
    getOwnerAuthHeaders()
  );
  return response.data;
};

export const subscribeOwnerPushApi = async ({ endpoint, p256dh, auth }) => {
  const response = await axios.post(
    `${API_URL}/api/feedback/owner/push/subscribe`,
    { endpoint, p256dh, auth },
    getOwnerAuthHeaders()
  );
  return response.data;
};
