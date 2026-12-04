import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Bell, CheckCheck, ShoppingBag, RefreshCw } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { saasApi } from '../../api/saasApi';

export default function NotificationBell() {
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const ref = useRef(null);

  const loadNotifications = useCallback(async () => {
    if (!navigator.onLine) return;
    try {
      setLoading(true);
      const data = await saasApi.getNotifications(25);
      setItems(Array.isArray(data?.items) ? data.items : []);
      setUnreadCount(Number(data?.unread_count || 0));
    } catch {
      // silent
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadNotifications();
    const timer = setInterval(loadNotifications, 30000);
    const onNewOrder = () => loadNotifications();
    window.addEventListener('bellagio:new-storefront-order', onNewOrder);
    return () => {
      clearInterval(timer);
      window.removeEventListener('bellagio:new-storefront-order', onNewOrder);
    };
  }, [loadNotifications]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, []);

  const handleMarkAllRead = async () => {
    try {
      await saasApi.markAllNotificationsRead();
      setItems((prev) => prev.map((it) => ({ ...it, is_read: true })));
      setUnreadCount(0);
    } catch {}
  };

  const handleClickItem = async (item) => {
    setOpen(false);
    if (!item.is_read) {
      saasApi.markNotificationRead(item.id).catch(() => {});
      setItems((prev) => prev.map((x) => (x.id === item.id ? { ...x, is_read: true } : x)));
      setUnreadCount((c) => Math.max(0, c - 1));
    }
    if (item.action_url) {
      navigate(item.action_url);
    }
  };

  return (
    <div className="relative" ref={ref}>
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          if (!open) loadNotifications();
        }}
        className="relative p-2.5 rounded-xl hover:bg-slate-100 text-slate-600 transition-colors"
        title="الإشعارات"
      >
        <Bell className="w-5 h-5" />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#800000] text-white text-[10px] font-black flex items-center justify-center shadow">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute left-0 mt-2 w-80 sm:w-96 bg-white rounded-2xl shadow-xl border border-slate-100 overflow-hidden z-50" dir="rtl">
          <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
            <span className="font-black text-sm text-slate-800">الإشعارات</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={loadNotifications}
                className="p-1.5 rounded-lg hover:bg-slate-200/70 text-slate-500"
                title="تحديث"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={handleMarkAllRead}
                  className="flex items-center gap-1 text-[11px] font-bold text-[#800000] hover:underline"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  تحديد الكل كمقروء
                </button>
              )}
            </div>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
            {items.length === 0 ? (
              <div className="py-10 text-center text-slate-400 text-xs font-bold">
                لا توجد إشعارات حالياً
              </div>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleClickItem(item)}
                  className={`w-full text-right px-4 py-3 hover:bg-slate-50 transition-colors flex items-start gap-3 ${
                    item.is_read ? 'opacity-70' : 'bg-[#800000]/[0.03]'
                  }`}
                >
                  <div className="w-8 h-8 rounded-xl bg-[#800000]/10 text-[#800000] flex items-center justify-center shrink-0 mt-0.5">
                    <ShoppingBag className="w-4 h-4" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-black text-slate-900 truncate">{item.title}</p>
                    <p className="text-[11px] text-slate-600 mt-0.5 line-clamp-2">{item.body}</p>
                  </div>
                  {!item.is_read && <span className="w-2 h-2 rounded-full bg-[#800000] shrink-0 mt-2" />}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
