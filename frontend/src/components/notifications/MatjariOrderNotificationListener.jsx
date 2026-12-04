import { useEffect, useRef } from 'react';
import { toast } from 'react-hot-toast';
import { useAuth } from '../../context/AuthContext';
import { playMatjariSignatureSound } from '../../utils/matjariSound';

/**
 * مستمع لحظي (WebSocket) لإشعار موظفي بيلاجو فوراً عند وصول طلب جديد من المتجر الإلكتروني.
 */
export default function MatjariOrderNotificationListener() {
  const { user } = useAuth();
  const wsRef = useRef(null);
  const retryRef = useRef(null);

  useEffect(() => {
    if (!user?.id) return undefined;
    const token = localStorage.getItem('token');
    if (!token) return undefined;

    let cancelled = false;

    const connect = () => {
      if (cancelled || !navigator.onLine) return;
      try {
        const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
        const url = `${proto}//${window.location.host}/api/orders/ws/live?token=${encodeURIComponent(token)}`;
        const ws = new WebSocket(url);
        wsRef.current = ws;

        ws.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            if (data?.type === 'new_storefront_order') {
              playMatjariSignatureSound?.();
              toast.success(
                `🔥 طلب جديد من المتجر الإلكتروني #${data.order_id || ''}`,
                { duration: 5000 }
              );
              window.dispatchEvent(new CustomEvent('bellagio:new-storefront-order', { detail: data }));
            }
          } catch {}
        };

        ws.onclose = () => {
          if (!cancelled) {
            retryRef.current = setTimeout(connect, 5000);
          }
        };
        ws.onerror = () => {
          try { ws.close(); } catch {}
        };
      } catch {}
    };

    connect();
    return () => {
      cancelled = true;
      if (retryRef.current) clearTimeout(retryRef.current);
      try { wsRef.current?.close(); } catch {}
    };
  }, [user?.id]);

  return null;
}
