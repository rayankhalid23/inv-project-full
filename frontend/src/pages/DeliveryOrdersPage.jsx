import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { toast } from 'react-hot-toast';
import {
  Truck, Package, Clock, CheckCircle2, XCircle, PackageCheck,
  Phone, ClipboardCheck, MapPin, Copy, Check, Search, X,
  RefreshCw, Loader2, Minus, Plus, AlertTriangle, ArrowRight,
  ChevronLeft, User, Eye, Ruler, Layers
} from 'lucide-react';
import { orderApi } from '../api/orderApi';
import { useAuth } from '../context/AuthContext';
import { mediaUrl as resolveMediaUrl } from '../utils/media';

// ==================== الأيقونات المخصصة (Custom Inline SVGs) ==================== //

const PhoneCallSolidIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
    <path d="M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.01-.24c1.12.37 2.33.57 3.58.57a1 1 0 0 1 1 1V20a1 1 0 0 1-1 1C10.61 21 3 13.39 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1c0 1.25.2 2.46.57 3.58a1 1 0 0 1-.25 1.01l-2.2 2.2z" />
  </svg>
);

const WhatsAppIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
    <path d="M12.03 2C6.5 2 2 6.48 2 12c0 1.96.57 3.87 1.64 5.5L2 22l4.64-1.57A9.96 9.96 0 0 0 12.03 22C17.55 22 22 17.52 22 12S17.55 2 12.03 2zm5.82 14.12c-.25.7-1.44 1.34-2 1.42-.52.08-1.18.11-1.9-.12-.44-.14-1-.33-1.72-.64-3.02-1.3-4.99-4.35-5.14-4.55-.15-.2-1.23-1.64-1.23-3.13 0-1.49.78-2.22 1.06-2.52.28-.3.61-.38.81-.38.2 0 .41.01.58.02.19.01.44-.07.69.53.25.6.86 2.09.93 2.24.08.15.13.33.03.53-.1.2-.15.33-.3.5-.15.18-.32.4-.45.53-.15.15-.31.32-.13.62.18.3.79 1.3 1.7 2.11 1.17 1.04 2.15 1.37 2.45 1.52.3.15.48.13.66-.08.18-.2.75-.88.95-1.18.2-.3.4-.25.68-.15.28.1 1.77.84 2.07.99.3.15.5.22.58.35.08.13.08.73-.17 1.43z" />
  </svg>
);

const SmsBubbleSolidIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
    <path d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H8l-4 4V6a2 2 0 0 1 2-2z" fill="#FFFFFF" />
    <circle cx="8.5" cy="11" r="1.4" fill="#0284C7" />
    <circle cx="12" cy="11" r="1.4" fill="#0284C7" />
    <circle cx="15.5" cy="11" r="1.4" fill="#0284C7" />
  </svg>
);

const DeliveredBoxIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
    <rect x="3" y="5" width="14" height="14" rx="3" fill="#ECFDF5" stroke="#059669" strokeWidth="1.7" />
    <path d="M3 10h14" stroke="#059669" strokeWidth="1.5" />
    <circle cx="17.5" cy="17.5" r="5" fill="#10B981" />
    <path d="M15.3 17.5l1.5 1.5 3-3" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

export const PartialReturnIcon = ({ size = 24 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <rect x="3" y="6" width="14" height="13" rx="2.5" fill="#E0F2FE" stroke="#0284C7" strokeWidth="1.7" />
    <path d="M3 10h14" fill="#BAE6FD" stroke="#0284C7" strokeWidth="1.5" />
    <circle cx="17.5" cy="17.5" r="5" fill="#0EA5E9" />
    <path d="M19.2 17.5h-3.4m0 0 1.4-1.4m-1.4 1.4 1.4 1.4" stroke="#FFFFFF" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const CancelOrderIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
    <circle cx="12" cy="12" r="9.5" fill="#FEF2F2" stroke="#DC2626" strokeWidth="1.7" />
    <path d="M9 9l6 6m0-6l-6 6" stroke="#DC2626" strokeWidth="1.9" strokeLinecap="round" />
  </svg>
);

const OnHoldClockIcon = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
    <circle cx="12" cy="12" r="9.5" fill="#FFFBEB" stroke="#D97706" strokeWidth="1.7" />
    <path d="M12 7.5v4.8l3.2 1.8" stroke="#D97706" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// ==================== ثوابت ومساعدات ==================== //

const STATUS_META = {
  assigned: {
    label: 'بانتظار الاستلام',
    badge: 'bg-amber-50 text-amber-700 border-amber-200',
    iconBg: 'bg-amber-50 text-amber-700 border-amber-200',
    Icon: Package,
  },
  picked_up: {
    label: 'في الطريق',
    badge: 'bg-purple-50 text-purple-700 border-purple-200',
    iconBg: 'bg-purple-50 text-purple-700 border-purple-200',
    Icon: Truck,
  },
  on_hold: {
    label: 'تحت الانتظار',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
    iconBg: 'bg-amber-50 text-amber-800 border-amber-200',
    Icon: Clock,
  },
  delivered: {
    label: 'تم التوصيل كامل',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    iconBg: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    Icon: CheckCircle2,
  },
  partial_delivery: {
    label: 'تم التوصيل جزئي',
    badge: 'bg-sky-50 text-sky-700 border-sky-200',
    iconBg: 'bg-sky-50 text-sky-700 border-sky-200',
    Icon: CheckCircle2,
  },
  cancelled: {
    label: 'ملغية',
    badge: 'bg-red-50 text-red-700 border-red-200',
    iconBg: 'bg-red-50 text-red-700 border-red-200',
    Icon: XCircle,
  },
};

const HOLD_PRESET_REASONS = [
  'الزبون لا يرد على الهاتف',
  'الهاتف مغلق / خارج التغطية',
  'الزبون طلب التأجيل لغدٍ',
  'العنوان غير واضح',
];

const CANCEL_PRESET_REASONS = [
  'الزبون ألغى الطلب عند الباب',
  'القياس غير مناسب',
  'الزبون لم يعجبه المنتج',
  'عدم الرد المتكرر',
];

const FILTER_TABS = [
  { key: 'all', label: 'الكل' },
  { key: 'assigned', label: 'بانتظار الاستلام' },
  { key: 'picked_up', label: 'تم الاستلام' },
  { key: 'on_hold', label: 'تحت الانتظار' },
  { key: 'delivered', label: 'تم التوصيل' },
  { key: 'cancelled', label: 'ملغية' },
];

function formatLibyanWhatsAppNumber(rawPhone) {
  if (!rawPhone) return '';
  let digits = String(rawPhone).replace(/[^\d]/g, '');
  if (digits.startsWith('00218')) digits = digits.slice(2);
  else if (digits.startsWith('09') && digits.length === 10) digits = '218' + digits.slice(1);
  else if (digits.startsWith('9') && digits.length === 9) digits = '218' + digits;
  return digits;
}

function formatMoney(val) {
  const n = Number(val || 0);
  return n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

function canUsePartialDelivery(order) {
  if (!order) return false;
  const kind = order.order_kind || 'normal';
  const items = order.items || [];
  const totalOutbound = items
    .filter((i) => i.item_direction !== 'inbound_return')
    .reduce((acc, i) => acc + Number(i.quantity || 0), 0);
  const totalInbound = items
    .filter((i) => i.item_direction === 'inbound_return')
    .reduce((acc, i) => acc + Number(i.quantity || 0), 0);

  if (kind === 'normal') return totalOutbound > 1;
  if (kind === 'return') return totalInbound > 1;
  return totalOutbound + totalInbound > 1;
}

// ==================== المكون الرئيسي ==================== //

export default function DeliveryOrdersPage() {
  const { user } = useAuth();
  const isAdminOrManager = user?.role_id === 1 || user?.role_id === 2;

  const [orders, setOrders] = useState([]);
  const [counts, setCounts] = useState({
    all: 0, assigned: 0, picked_up: 0, on_hold: 0, delivered: 0, cancelled: 0, active_count: 0,
  });
  const [drivers, setDrivers] = useState([]);
  const [selectedDriverId, setSelectedDriverId] = useState('');

  const [activeFilter, setActiveFilter] = useState('all');
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [copiedId, setCopiedId] = useState(null);
  const [busyOrderId, setBusyOrderId] = useState(null);

  // Bottom Sheet state: null | { mode: 'contact'|'update_menu'|'deliver'|'partial'|'hold'|'cancel'|'details', order }
  const [sheet, setSheet] = useState(null);
  const [sheetNote, setSheetNote] = useState('');
  const [partialMap, setPartialMap] = useState({}); // { [itemId]: qty }
  const [submitting, setSubmitting] = useState(false);

  // Debounce search (280ms)
  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(searchInput), 280);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    if (isAdminOrManager) {
      orderApi.getDeliveryDrivers().then(setDrivers).catch(() => {});
    }
  }, [isAdminOrManager]);

  const fetchOrders = useCallback(async (isSilent = false) => {
    if (isSilent) setRefreshing(true);
    else setLoading(true);
    try {
      const res = await orderApi.getMyDeliveryOrders({
        delivery_filter: activeFilter,
        search: debouncedSearch,
        driver_id: isAdminOrManager && selectedDriverId ? Number(selectedDriverId) : null,
      });
      setOrders(res.orders || []);
      if (res.counts) setCounts(res.counts);
    } catch (err) {
      toast.error(typeof err === 'string' ? err : 'تعذّر جلب طلبات التوصيل');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [activeFilter, debouncedSearch, isAdminOrManager, selectedDriverId]);

  useEffect(() => {
    fetchOrders(false);
  }, [fetchOrders]);

  const handleCopyId = (e, orderId) => {
    e.stopPropagation();
    navigator.clipboard?.writeText(String(orderId)).catch(() => {});
    setCopiedId(orderId);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handlePickup = async (e, order) => {
    e.stopPropagation();
    setBusyOrderId(order.id);
    try {
      await orderApi.confirmDeliveryPickup(order.id);
      toast.success(`تم استلام الطلبية #${order.id}`);
      await fetchOrders(true);
    } catch (err) {
      toast.error(typeof err === 'string' ? err : 'تعذّر تأكيد الاستلام');
    } finally {
      setBusyOrderId(null);
    }
  };

  const openSheet = (mode, order, e) => {
    if (e) e.stopPropagation();
    setSheetNote(order.delivery_note || '');
    if (mode === 'partial') {
      const initial = {};
      (order.items || []).forEach((it) => {
        // للبضاعة الصادرة: افتراضياً الكمية الكاملة، وللراجع: افتراضياً الكمية الكاملة
        initial[it.id] = it.quantity;
      });
      setPartialMap(initial);
    }
    setSheet({ mode, order });
  };

  const closeSheet = () => {
    setSheet(null);
    setSheetNote('');
    setSubmitting(false);
  };

  // حساب الصافي اللحظي والتحقق المنطقي في نافذة التوصيل الجزئي / تسوية الاستبدال
  const partialCalculation = useMemo(() => {
    if (!sheet || sheet.mode !== 'partial') return null;
    const ord = sheet.order;
    const kind = ord.order_kind || 'normal';
    let outboundSum = 0;
    let inboundSum = 0;
    let totalOutboundOrdered = 0;
    let totalOutboundDelivered = 0;
    let totalInboundOrdered = 0;
    let totalInboundReturned = 0;

    (ord.items || []).forEach((it) => {
      const qty = Number(partialMap[it.id] ?? it.quantity);
      const maxQty = Number(it.quantity || 0);
      const price = Number(it.price_at_order || 0);
      if (it.item_direction === 'inbound_return') {
        totalInboundOrdered += maxQty;
        totalInboundReturned += qty;
        inboundSum += qty * price;
      } else {
        totalOutboundOrdered += maxQty;
        totalOutboundDelivered += qty;
        outboundSum += qty * price;
      }
    });
    const fee = Number(ord.delivery_fee || 0);
    const net = outboundSum - inboundSum + fee;

    let validationStatus = 'valid';
    if (kind === 'normal') {
      if (totalOutboundDelivered === 0) validationStatus = 'is_cancel';
      else if (totalOutboundDelivered >= totalOutboundOrdered) validationStatus = 'is_full';
    } else if (kind === 'return') {
      if (totalInboundReturned === 0) validationStatus = 'is_cancel';
      else if (totalInboundReturned >= totalInboundOrdered) validationStatus = 'is_full';
    } else {
      if (totalOutboundDelivered === 0 && totalInboundReturned === 0) validationStatus = 'is_cancel';
      else if (totalOutboundDelivered >= totalOutboundOrdered && totalInboundReturned >= totalInboundOrdered) validationStatus = 'is_full';
    }

    return {
      outboundSum,
      inboundSum,
      fee,
      net,
      validationStatus,
    };
  }, [sheet, partialMap]);

  const submitDeliverFull = async () => {
    if (!sheet?.order) return;
    setSubmitting(true);
    try {
      await orderApi.completeDeliveryOrder(sheet.order.id, {
        outcome: 'delivered',
        note: sheetNote.trim() || null,
      });
      toast.success(`تم تأكيد توصيل الطلب #${sheet.order.id}`);
      closeSheet();
      await fetchOrders(true);
    } catch (err) {
      toast.error(typeof err === 'string' ? err : 'فشل تأكيد التوصيل');
      setSubmitting(false);
    }
  };

  const submitPartialDelivery = async () => {
    if (!sheet?.order) return;
    setSubmitting(true);
    try {
      const itemsPayload = (sheet.order.items || []).map((it) => {
        const val = Number(partialMap[it.id] ?? it.quantity);
        if (it.item_direction === 'inbound_return') {
          return {
            order_item_id: it.id,
            variant_id: it.variant_id,
            delivered_quantity: 0,
            returned_quantity: val,
          };
        }
        return {
          order_item_id: it.id,
          variant_id: it.variant_id,
          delivered_quantity: val,
          returned_quantity: Math.max(0, it.quantity - val),
        };
      });
      await orderApi.completeDeliveryOrder(sheet.order.id, {
        outcome: 'partial_delivery',
        note: sheetNote.trim() || null,
        items: itemsPayload,
      });
      toast.success(`تم حفظ التوصيل الجزئي / التسوية للطلب #${sheet.order.id}`);
      closeSheet();
      await fetchOrders(true);
    } catch (err) {
      toast.error(typeof err === 'string' ? err : 'فشل حفظ التوصيل الجزئي');
      setSubmitting(false);
    }
  };

  const submitHold = async () => {
    if (!sheet?.order) return;
    if (!sheetNote.trim()) {
      toast.error('يرجى كتابة سبب التأجيل / الانتظار');
      return;
    }
    setSubmitting(true);
    try {
      await orderApi.holdDeliveryOrder(sheet.order.id, sheetNote.trim());
      toast.success(`تم وضع الطلب #${sheet.order.id} تحت الانتظار`);
      closeSheet();
      await fetchOrders(true);
    } catch (err) {
      toast.error(typeof err === 'string' ? err : 'فشل تحديث حالة الانتظار');
      setSubmitting(false);
    }
  };

  const submitCancel = async () => {
    if (!sheet?.order) return;
    setSubmitting(true);
    try {
      await orderApi.completeDeliveryOrder(sheet.order.id, {
        outcome: 'cancelled',
        note: sheetNote.trim() || 'تم الإلغاء عند الباب',
      });
      toast.success(`تم تسجيل إلغاء الطلب #${sheet.order.id}`);
      closeSheet();
      await fetchOrders(true);
    } catch (err) {
      toast.error(typeof err === 'string' ? err : 'فشل تسجيل الإلغاء');
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto pb-8 font-arabic" dir="rtl">
      {/* 1. الهيدر */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 mb-3 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-[#800000] to-[#5a0000] text-white flex items-center justify-center shadow-sm">
              <Truck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-black text-slate-900">طلبات التوصيل</h1>
              <p className="text-xs text-slate-500 font-bold">
                في العهدة النشطة:{' '}
                <span className="text-[#800000] font-mono tabular-nums font-black">
                  {counts.active_count || 0}
                </span>{' '}
                طلبية
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => fetchOrders(true)}
            className="min-w-[44px] min-h-[44px] px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 flex items-center justify-center gap-1.5 text-xs font-bold transition-colors"
            title="تحديث القائمة"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin text-[#800000]' : ''}`} />
            <span className="hidden sm:inline">تحديث</span>
          </button>
        </div>

        {/* فلتر السائق للأدمن والمدير فقط */}
        {isAdminOrManager && drivers.length > 0 && (
          <div className="mt-3 pt-3 border-t border-slate-100 flex items-center gap-2">
            <User className="w-4 h-4 text-slate-400 shrink-0" />
            <select
              value={selectedDriverId}
              onChange={(e) => setSelectedDriverId(e.target.value)}
              className="flex-1 h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold text-slate-700 outline-none focus:ring-2 focus:ring-[#800000]/20"
            >
              <option value="">جميع موظفي التوصيل</option>
              {drivers.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.active_orders_count} نشط)
                </option>
              ))}
            </select>
          </div>
        )}

        {/* حقل البحث */}
        <div className="mt-3 relative">
          <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="بحث بالكود، اسم الزبون، الهاتف، أو العنوان..."
            className="w-full h-11 pr-10 pl-9 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold text-slate-800 placeholder:text-slate-400 focus:bg-white focus:ring-2 focus:ring-[#800000]/20 focus:border-[#800000]/40 outline-none transition-all"
          />
          {searchInput && (
            <button
              type="button"
              onClick={() => setSearchInput('')}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-600"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* 6 تبويبات فلترة */}
        <div className="mt-3 flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {FILTER_TABS.map((tab) => {
            const isActive = activeFilter === tab.key;
            const c = counts[tab.key] ?? 0;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveFilter(tab.key)}
                className={`shrink-0 px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 border ${
                  isActive
                    ? 'bg-[#800000] text-white border-[#800000] shadow-sm'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`font-mono tabular-nums text-[11px] px-1.5 py-0.5 rounded-md ${
                    isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {c}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 2. قائمة البطاقات المضغوطة */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 py-16 flex flex-col items-center justify-center gap-2">
          <Loader2 className="w-7 h-7 animate-spin text-[#800000]" />
          <span className="text-xs font-bold text-slate-500">جاري تحميل طلبيات التوصيل...</span>
        </div>
      ) : orders.length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 py-14 px-6 text-center">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-center text-slate-400 mb-3">
            <Truck className="w-6 h-6" />
          </div>
          <p className="text-sm font-black text-slate-800">لا توجد طلبيات في هذه القائمة</p>
          <p className="text-xs text-slate-500 mt-1">ستظهر الطلبيات المسندة لك هنا فور إسنادها من المبيعات</p>
        </div>
      ) : (
        <div className="space-y-2.5">
          {orders.map((ord) => {
            const meta = STATUS_META[ord.delivery_status] || STATUS_META.assigned;
            const StatusIc = meta.Icon;
            const isFinished = ['delivered', 'partial_delivery', 'cancelled'].includes(ord.delivery_status);
            const isReturnOnly = ord.order_kind === 'return';
            const isExchange = ord.order_kind === 'exchange' || ord.order_kind === 'mixed';

            let cardTone = 'bg-white border-slate-200';
            if (!isFinished && isReturnOnly) {
              cardTone = 'bg-rose-50/40 border-rose-200 border-r-4 border-r-rose-500';
            } else if (!isFinished && isExchange) {
              cardTone = 'bg-white border-sky-200 border-r-4 border-r-sky-500';
            }

            const totalVal = Number(ord.total_price || 0);
            const priceColor =
              ord.delivery_status === 'cancelled'
                ? 'text-slate-400 line-through'
                : totalVal < 0
                ? 'text-rose-600'
                : 'text-emerald-600';

            return (
              <div
                key={ord.id}
                onClick={() => openSheet('details', ord)}
                className={`rounded-2xl border p-3.5 shadow-sm hover:shadow transition-all cursor-pointer ${cardTone}`}
              >
                {/* السطر الأول */}
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${meta.iconBg}`}>
                      <StatusIc className="w-[18px] h-[18px]" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-black text-sm text-slate-900 truncate">{ord.customer_name}</span>
                        {isReturnOnly && (
                          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-rose-100 text-rose-700">
                            راجع
                          </span>
                        )}
                        {ord.order_kind === 'exchange' && (
                          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-sky-100 text-sky-700">
                            استبدال
                          </span>
                        )}
                        {ord.order_kind === 'mixed' && (
                          <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-sky-100 text-sky-700">
                            استبدال وراجع
                          </span>
                        )}
                      </div>
                      {isAdminOrManager && ord.delivery_employee_name && (
                        <p className="text-[11px] font-bold text-slate-400">المندوب: {ord.delivery_employee_name}</p>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => handleCopyId(e, ord.id)}
                    className="shrink-0 flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-mono tabular-nums font-bold"
                    dir="ltr"
                  >
                    {copiedId === ord.id ? (
                      <Check className="w-2.5 h-2.5 text-emerald-600" />
                    ) : (
                      <Copy className="w-2.5 h-2.5 text-slate-400" />
                    )}
                    #{ord.id}
                  </button>
                </div>

                {/* السطر الثاني: العنوان + الصافي */}
                <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-1.5 text-slate-500 min-w-0">
                    <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                    <span className="truncate font-medium">{ord.address || 'بدون عنوان'}</span>
                  </div>
                  <div className={`shrink-0 font-mono tabular-nums font-black text-sm ${priceColor}`} dir="ltr">
                    {totalVal < 0 ? `-${formatMoney(Math.abs(totalVal))}` : formatMoney(totalVal)} د.ل
                  </div>
                </div>

                {/* ملاحظة الانتظار إن وجدت */}
                {ord.delivery_status === 'on_hold' && ord.delivery_note && (
                  <div className="mt-2 px-2.5 py-1.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-bold flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{ord.delivery_note}</span>
                  </div>
                )}

                {/* منطقة الإجراءات الديناميكية */}
                <div className="mt-3 pt-2.5 border-t border-slate-100">
                  {ord.delivery_status === 'assigned' && (
                    <button
                      type="button"
                      disabled={busyOrderId === ord.id}
                      onClick={(e) => handlePickup(e, ord)}
                      className="w-full h-11 rounded-xl bg-[#800000] hover:bg-[#660000] text-white text-xs font-extrabold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                    >
                      {busyOrderId === ord.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <PackageCheck className="w-4 h-4" />
                      )}
                      <span>استلام الطلبية من المخزن</span>
                    </button>
                  )}

                  {(ord.delivery_status === 'picked_up' || ord.delivery_status === 'on_hold') && (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={(e) => openSheet('contact', ord, e)}
                        className="h-11 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Phone className="w-3.5 h-3.5 text-[#800000]" />
                        <span>التواصل</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => openSheet('update_menu', ord, e)}
                        className="h-11 rounded-xl bg-[#800000] hover:bg-[#660000] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" />
                        <span>تحديث</span>
                      </button>
                    </div>
                  )}

                  {isFinished && (
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-[11px] px-2.5 py-1 rounded-full border font-extrabold ${meta.badge}`}>
                        {meta.label}
                      </span>
                      {ord.delivery_note && (
                        <span className="text-[11px] text-slate-500 truncate">{ord.delivery_note}</span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ==================== الـ 7 حالات للـ Bottom Sheet ==================== */}
      {sheet && (
        <div
          className="fixed inset-0 z-[90] bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
          onClick={closeSheet}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[90vh] flex flex-col"
          >
            {/* مقبض السحب العلوي للهاتف */}
            <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
              <div className="w-9 h-1 rounded-full bg-slate-200" />
            </div>

            {/* هيدر الـ Sheet */}
            <div className="px-4 py-3 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {['deliver', 'partial', 'hold', 'cancel'].includes(sheet.mode) && (
                  <button
                    type="button"
                    onClick={() => setSheet({ mode: 'update_menu', order: sheet.order })}
                    className="p-1.5 rounded-lg hover:bg-slate-200/70 text-slate-600"
                    title="رجوع"
                  >
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}
                <div className="min-w-0">
                  <h3 className="text-sm font-black text-slate-900 truncate">
                    {sheet.mode === 'contact' && 'التواصل مع الزبون'}
                    {sheet.mode === 'update_menu' && `تحديث حالة الطلب #${sheet.order.id}`}
                    {sheet.mode === 'deliver' && 'تأكيد التوصيل الكامل'}
                    {sheet.mode === 'partial' && (sheet.order.is_return_exchange ? 'تسوية الاستبدال والراجع' : 'التوصيل الجزئي')}
                    {sheet.mode === 'hold' && 'وضع الطلبية تحت الانتظار'}
                    {sheet.mode === 'cancel' && 'تأكيد إلغاء الطلبية'}
                    {sheet.mode === 'details' && `تفاصيل الطلب #${sheet.order.id}`}
                  </h3>
                  <p className="text-[11px] font-bold text-slate-500 truncate">{sheet.order.customer_name}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeSheet}
                className="p-2 rounded-xl hover:bg-slate-200/60 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* جسم الـ Sheet */}
            <div className="p-4 overflow-y-auto space-y-3">
              {/* 1) CONTACT SHEET */}
              {sheet.mode === 'contact' && (() => {
                const phone = (sheet.order.customer_phones || [])[0] || '';
                const waNum = formatLibyanWhatsAppNumber(phone);
                const waText = encodeURIComponent(
                  `السلام عليكم ${sheet.order.customer_name}، معك مندوب التوصيل بخصوص طلبيتك رقم #${sheet.order.id}.`
                );
                return (
                  <div className="space-y-2.5">
                    {phone ? (
                      <>
                        <div className="text-center py-2 bg-slate-50 rounded-xl border border-slate-200">
                          <span className="text-xs text-slate-500 font-bold block">رقم هاتف الزبون</span>
                          <span className="font-mono tabular-nums text-base font-black text-slate-900" dir="ltr">
                            {phone}
                          </span>
                        </div>
                        <a
                          href={`tel:${phone}`}
                          className="flex items-center justify-between p-3 rounded-xl bg-slate-50/80 hover:bg-slate-100 border border-slate-200 transition-colors"
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#22C55E] to-[#16A34A] text-white flex items-center justify-center shadow-sm">
                              <PhoneCallSolidIcon />
                            </div>
                            <div>
                              <div className="text-sm font-black text-slate-900">اتصال بالزبون</div>
                              <div className="text-[11px] text-slate-500 font-bold">مكالمة هاتفية مباشرة</div>
                            </div>
                          </div>
                          <ChevronLeft className="w-4 h-4 text-slate-400" />
                        </a>

                        <a
                          href={`https://wa.me/${waNum}?text=${waText}`}
                          target="_blank"
                          rel="noreferrer"
                          className="flex items-center justify-between p-3 rounded-xl bg-slate-50/80 hover:bg-slate-100 border border-slate-200 transition-colors"
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#25D366] to-[#128C7E] text-white flex items-center justify-center shadow-sm">
                              <WhatsAppIcon />
                            </div>
                            <div>
                              <div className="text-sm font-black text-slate-900">رسالة واتساب</div>
                              <div className="text-[11px] text-slate-500 font-bold">فتح محادثة برسالة جاهزة</div>
                            </div>
                          </div>
                          <ChevronLeft className="w-4 h-4 text-slate-400" />
                        </a>

                        <a
                          href={`sms:${phone}?body=${waText}`}
                          className="flex items-center justify-between p-3 rounded-xl bg-slate-50/80 hover:bg-slate-100 border border-slate-200 transition-colors"
                        >
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#38BDF8] to-[#0284C7] text-white flex items-center justify-center shadow-sm">
                              <SmsBubbleSolidIcon />
                            </div>
                            <div>
                              <div className="text-sm font-black text-slate-900">رسالة SMS</div>
                              <div className="text-[11px] text-slate-500 font-bold">رسالة نصية قصيرة</div>
                            </div>
                          </div>
                          <ChevronLeft className="w-4 h-4 text-slate-400" />
                        </a>
                      </>
                    ) : (
                      <p className="text-center text-sm text-slate-500 py-6 font-bold">لا يوجد رقم هاتف مسجل لهذا الطلب</p>
                    )}
                  </div>
                );
              })()}

              {/* 2) UPDATE MENU SHEET */}
              {sheet.mode === 'update_menu' && (() => {
                const showPartial = canUsePartialDelivery(sheet.order);
                const isReturnOnly = sheet.order.order_kind === 'return';
                return (
                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={() => openSheet('deliver', sheet.order)}
                    className="w-full flex items-center justify-between p-3.5 rounded-xl bg-slate-50/80 hover:bg-emerald-50/60 border border-slate-200 hover:border-emerald-200 transition-colors text-right"
                  >
                    <div className="flex items-center gap-3">
                      <DeliveredBoxIcon />
                      <div>
                        <div className="text-sm font-black text-slate-900">
                          {isReturnOnly ? 'تم استلام الراجع كامل' : 'تم التوصيل كامل'}
                        </div>
                        <div className="text-[11px] text-slate-500 font-bold">
                          {isReturnOnly ? 'استلام جميع القطع الراجعة من الزبون وردّ المبلغ' : 'تسليم جميع القطع وتحصيل الصافي'}
                        </div>
                      </div>
                    </div>
                    <ChevronLeft className="w-4 h-4 text-slate-400" />
                  </button>

                  {showPartial && (
                    <button
                      type="button"
                      onClick={() => openSheet('partial', sheet.order)}
                      className="w-full flex items-center justify-between p-3.5 rounded-xl bg-slate-50/80 hover:bg-sky-50/60 border border-slate-200 hover:border-sky-200 transition-colors text-right"
                    >
                      <div className="flex items-center gap-3">
                        <PartialReturnIcon />
                        <div>
                          <div className="text-sm font-black text-slate-900">
                            {sheet.order.is_return_exchange ? 'تسوية الاستبدال / جزئي' : 'تم التوصيل جزئي'}
                          </div>
                          <div className="text-[11px] text-slate-500 font-bold">تحديد الكميات المسلمة والمرتجعة وحساب الصافي</div>
                        </div>
                      </div>
                      <ChevronLeft className="w-4 h-4 text-slate-400" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => openSheet('hold', sheet.order)}
                    className="w-full flex items-center justify-between p-3.5 rounded-xl bg-slate-50/80 hover:bg-amber-50/60 border border-slate-200 hover:border-amber-200 transition-colors text-right"
                  >
                    <div className="flex items-center gap-3">
                      <OnHoldClockIcon />
                      <div>
                        <div className="text-sm font-black text-slate-900">تحت الانتظار</div>
                        <div className="text-[11px] text-slate-500 font-bold">تأجيل التوصيل مع ذكر السبب</div>
                      </div>
                    </div>
                    <ChevronLeft className="w-4 h-4 text-slate-400" />
                  </button>

                  <button
                    type="button"
                    onClick={() => openSheet('cancel', sheet.order)}
                    className="w-full flex items-center justify-between p-3.5 rounded-xl bg-slate-50/80 hover:bg-red-50/60 border border-slate-200 hover:border-red-200 transition-colors text-right"
                  >
                    <div className="flex items-center gap-3">
                      <CancelOrderIcon />
                      <div>
                        <div className="text-sm font-black text-slate-900">تم الإلغاء</div>
                        <div className="text-[11px] text-slate-500 font-bold">رفض الزبون واسترجاع كل القطع للمخزن</div>
                      </div>
                    </div>
                    <ChevronLeft className="w-4 h-4 text-slate-400" />
                  </button>
                </div>
                );
              })()}

              {/* 3) DELIVER FULL SHEET */}
              {sheet.mode === 'deliver' && (() => {
                const net = Number(sheet.order.total_price || 0);
                return (
                  <div className="space-y-3">
                    <div className={`p-3.5 rounded-xl border text-center ${
                      net < 0 ? 'bg-rose-50/70 border-rose-200' : 'bg-emerald-50/70 border-emerald-200'
                    }`}>
                      <span className="text-xs font-bold text-slate-600 block">
                        {net < 0 ? 'المبلغ الذي يُردّ للزبون عند الاستلام' : 'المبلغ المطلوب تحصيله من الزبون'}
                      </span>
                      <span
                        className={`text-2xl font-black font-mono tabular-nums mt-1 block ${
                          net < 0 ? 'text-rose-600' : 'text-emerald-600'
                        }`}
                        dir="ltr"
                      >
                        {net < 0 ? `-${formatMoney(Math.abs(net))}` : formatMoney(net)} د.ل
                      </span>
                    </div>

                    <p className="text-xs text-slate-500 font-bold text-center">
                      سيتم تحديث الحالة إلى مكتمل وتم التوصيل في النظام.
                    </p>

                    <div>
                      <label className="text-xs font-bold text-slate-600 mb-1 block">ملاحظة (اختيارية)</label>
                      <textarea
                        rows={2}
                        value={sheetNote}
                        onChange={(e) => setSheetNote(e.target.value)}
                        placeholder="أضف ملاحظة إن وجدت..."
                        className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold outline-none focus:ring-2 focus:ring-[#800000]/20"
                      />
                    </div>

                    <button
                      type="button"
                      disabled={submitting}
                      onClick={submitDeliverFull}
                      className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-black flex items-center justify-center gap-2 disabled:opacity-60"
                    >
                      {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                      <span>تأكيد التوصيل الكامل</span>
                    </button>
                  </div>
                );
              })()}

              {/* 4) PARTIAL / RECONCILE SHEET */}
              {sheet.mode === 'partial' && (() => {
                const outboundItems = (sheet.order.items || []).filter((i) => i.item_direction !== 'inbound_return');
                const inboundItems = (sheet.order.items || []).filter((i) => i.item_direction === 'inbound_return');
                const calc = partialCalculation;

                const renderStepper = (it, colorScheme) => {
                  const val = Number(partialMap[it.id] ?? it.quantity);
                  return (
                    <div key={it.id} className="p-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        {it.image ? (
                          <img src={resolveMediaUrl(it.image)} alt="" className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0" />
                        ) : (
                          <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                            <Package className="w-4 h-4" />
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-black text-slate-800 truncate">{it.product_name}</div>
                          <div className="text-[11px] text-slate-500 font-bold">
                            {[it.color_name, it.size].filter(Boolean).join(' • ')}{' '}
                            <span className={`font-mono ${colorScheme === 'rose' ? 'text-rose-600' : 'text-emerald-600'}`}>
                              ({colorScheme === 'rose' ? '-' : ''}{formatMoney(it.price_at_order)} د.ل)
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setPartialMap((prev) => ({ ...prev, [it.id]: Math.max(0, val - 1) }))}
                          className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-700"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <span className="w-8 text-center font-mono tabular-nums text-xs font-black text-slate-900">
                          {val}/{it.quantity}
                        </span>
                        <button
                          type="button"
                          onClick={() => setPartialMap((prev) => ({ ...prev, [it.id]: Math.min(it.quantity, val + 1) }))}
                          className="w-8 h-8 rounded-lg bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-700"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                };

                return (
                  <div className="space-y-3">
                    {outboundItems.length > 0 && (
                      <div>
                        <p className="text-[11px] font-extrabold text-emerald-700 mb-1.5">
                          ↑ القطع الجديدة التي استلمها الزبون
                        </p>
                        <div className="border border-emerald-200/80 rounded-xl divide-y divide-slate-100 bg-white">
                          {outboundItems.map((it) => renderStepper(it, 'emerald'))}
                        </div>
                      </div>
                    )}

                    {inboundItems.length > 0 && (
                      <div>
                        <p className="text-[11px] font-extrabold text-rose-600 mb-1.5">
                          ↓ القطع القديمة التي أرجعها الزبون
                        </p>
                        <div className="border border-rose-200/80 rounded-xl divide-y divide-slate-100 bg-white">
                          {inboundItems.map((it) => renderStepper(it, 'rose'))}
                        </div>
                      </div>
                    )}

                    {calc && (
                      <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-3 space-y-1.5 text-xs">
                        {outboundItems.length > 0 && (
                          <div className="flex justify-between font-bold text-emerald-700">
                            <span>قيمة القطع المستلمة</span>
                            <span className="font-mono tabular-nums" dir="ltr">+{formatMoney(calc.outboundSum)} د.ل</span>
                          </div>
                        )}
                        {inboundItems.length > 0 && (
                          <div className="flex justify-between font-bold text-rose-600">
                            <span>قيمة القطع المرتجعة</span>
                            <span className="font-mono tabular-nums" dir="ltr">-{formatMoney(calc.inboundSum)} د.ل</span>
                          </div>
                        )}
                        {calc.fee > 0 && (
                          <div className="flex justify-between font-bold text-slate-600">
                            <span>رسوم التوصيل</span>
                            <span className="font-mono tabular-nums" dir="ltr">+{formatMoney(calc.fee)} د.ل</span>
                          </div>
                        )}
                        <div className={`pt-2 mt-1 border-t border-slate-200 flex justify-between items-center font-black text-sm ${
                          calc.net < 0 ? 'text-rose-600' : 'text-emerald-600'
                        }`}>
                          <span>{calc.net < 0 ? 'يُردّ للزبون' : 'الصافي للتحصيل'}</span>
                          <span className="font-mono tabular-nums" dir="ltr">
                            {calc.net < 0 ? `-${formatMoney(Math.abs(calc.net))}` : formatMoney(calc.net)} د.ل
                          </span>
                        </div>
                      </div>
                    )}

                    <div>
                      <label className="text-xs font-bold text-slate-600 mb-1 block">ملاحظة (اختيارية)</label>
                      <textarea
                        rows={2}
                        value={sheetNote}
                        onChange={(e) => setSheetNote(e.target.value)}
                        placeholder="تفاصيل التوصيل الجزئي..."
                        className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold outline-none focus:ring-2 focus:ring-[#800000]/20"
                      />
                    </div>

                    {calc?.validationStatus === 'is_cancel' && (
                      <div className="rounded-xl border border-red-200 bg-red-50 p-3 flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 text-red-700 font-bold">
                          <AlertTriangle className="w-4 h-4 shrink-0" />
                          <span>لم يتم تسليم أو استلام أي قطعة — هذه حالة إلغاء طلب.</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => openSheet('cancel', sheet.order)}
                          className="shrink-0 px-2.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-extrabold text-[11px]"
                        >
                          إلغاء الطلب
                        </button>
                      </div>
                    )}

                    {calc?.validationStatus === 'is_full' && (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 text-emerald-800 font-bold">
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>كل القطع مكتملة — أنقص قطعة واحدة على الأقل أو اختر التوصيل الكامل.</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => openSheet('deliver', sheet.order)}
                          className="shrink-0 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-[11px]"
                        >
                          توصيل كامل
                        </button>
                      </div>
                    )}

                    <button
                      type="button"
                      disabled={submitting || calc?.validationStatus !== 'valid'}
                      onClick={submitPartialDelivery}
                      className="w-full h-11 rounded-xl bg-[#800000] hover:bg-[#660000] text-white text-sm font-black flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                      <span>تأكيد التوصيل الجزئي والتسوية</span>
                    </button>
                  </div>
                );
              })()}

              {/* 5) HOLD SHEET */}
              {sheet.mode === 'hold' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {HOLD_PRESET_REASONS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setSheetNote(r)}
                        className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                          sheetNote === r
                            ? 'bg-amber-100 text-amber-900 border-amber-300'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700 mb-1 block">
                      سبب الانتظار <span className="text-red-500">*</span>
                    </label>
                    <textarea
                      rows={3}
                      value={sheetNote}
                      onChange={(e) => setSheetNote(e.target.value)}
                      placeholder="اكتب السبب (يظهر لإدارة المبيعات)..."
                      className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold outline-none focus:ring-2 focus:ring-[#800000]/20"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={submitting || !sheetNote.trim()}
                    onClick={submitHold}
                    className="w-full h-11 rounded-xl bg-[#800000] hover:bg-[#660000] text-white text-sm font-black flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Clock className="w-4 h-4" />}
                    <span>تأكيد الوضع تحت الانتظار</span>
                  </button>
                </div>
              )}

              {/* 6) CANCEL SHEET */}
              {sheet.mode === 'cancel' && (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {CANCEL_PRESET_REASONS.map((r) => (
                      <button
                        key={r}
                        type="button"
                        onClick={() => setSheetNote(r)}
                        className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                          sheetNote === r
                            ? 'bg-red-100 text-red-800 border-red-300'
                            : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                  <div>
                    <label className="text-xs font-bold text-slate-700 mb-1 block">سبب الإلغاء (اختياري)</label>
                    <textarea
                      rows={2}
                      value={sheetNote}
                      onChange={(e) => setSheetNote(e.target.value)}
                      placeholder="ملاحظة إضافية..."
                      className="w-full p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold outline-none focus:ring-2 focus:ring-red-200"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={submitCancel}
                    className="w-full h-11 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-black flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <XCircle className="w-4 h-4" />}
                    <span>تأكيد إلغاء الطلبية</span>
                  </button>
                </div>
              )}

              {/* 7) DETAILS SHEET */}
              {sheet.mode === 'details' && (() => {
                const ord = sheet.order;
                const outboundItems = (ord.items || []).filter((i) => i.item_direction !== 'inbound_return');
                const inboundItems = (ord.items || []).filter((i) => i.item_direction === 'inbound_return');
                const hasCoords = ord.customer_latitude && ord.customer_longitude;
                const isFinished = ['delivered', 'partial_delivery', 'cancelled'].includes(ord.delivery_status);

                const renderItemRow = (it) => (
                  <div key={it.id} className="p-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {it.image ? (
                        <img src={resolveMediaUrl(it.image)} alt="" className="w-11 h-11 rounded-lg object-cover border border-slate-200 shrink-0" />
                      ) : (
                        <div className="w-11 h-11 rounded-lg bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                          <Package className="w-4 h-4" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-black text-slate-900 truncate">{it.product_name}</div>
                        <div className="text-[11px] font-bold text-slate-500">
                          {[it.color_name, it.size].filter(Boolean).join(' • ')} × {it.quantity}
                        </div>
                        {(it.allow_inspection || it.allow_try_on) && (
                          <div className="flex items-center gap-1 mt-1 flex-wrap">
                            {it.allow_inspection && (
                              <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 flex items-center gap-0.5">
                                <Eye className="w-2.5 h-2.5" /> مسموح بالمعاينة
                              </span>
                            )}
                            {it.allow_try_on && (
                              <span className="text-[10px] font-extrabold px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 flex items-center gap-0.5">
                                <Ruler className="w-2.5 h-2.5" /> مسموح بالقياس
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="font-mono tabular-nums text-xs font-black text-slate-800 shrink-0" dir="ltr">
                      {formatMoney(it.price_at_order)} د.ل
                    </div>
                  </div>
                );

                return (
                  <div className="space-y-3">
                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5 text-xs">
                      <div className="flex items-center gap-1.5 text-slate-700 font-bold">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{ord.address || 'بدون عنوان'}</span>
                      </div>
                      {ord.delivery_gender === 'نسائي' && (
                        <div data-testid="driver-female-delivery" className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 font-extrabold text-[11px]">
                          الزبون طلب توصيل نسائي
                        </div>
                      )}
                      {ord.notes && (
                        <div className="flex items-start gap-1.5 text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2 font-bold">
                          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                          <span>{ord.notes}</span>
                        </div>
                      )}
                      {hasCoords && (
                        <a
                          href={`https://www.google.com/maps?q=${ord.customer_latitude},${ord.customer_longitude}`}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-1 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-700 font-extrabold text-xs"
                        >
                          <MapPin className="w-3.5 h-3.5" />
                          <span>فتح موقع الزبون في خرائط Google</span>
                        </a>
                      )}
                    </div>

                    {outboundItems.length > 0 && (
                      <div>
                        <p className="text-[11px] font-extrabold text-emerald-700 mb-1">
                          {ord.is_return_exchange ? '↑ القطع الصادرة للزبون' : 'منتجات الطلبية'}
                        </p>
                        <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
                          {outboundItems.map(renderItemRow)}
                        </div>
                      </div>
                    )}

                    {inboundItems.length > 0 && (
                      <div>
                        <p className="text-[11px] font-extrabold text-rose-600 mb-1">
                          ↓ القطع الراجعة من الزبون (الطلب الأصلي #{ord.parent_order_id})
                        </p>
                        <div className="border border-rose-200 rounded-xl divide-y divide-slate-100">
                          {inboundItems.map(renderItemRow)}
                        </div>
                      </div>
                    )}

                    <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                      <span className="text-xs font-black text-slate-700">
                        {Number(ord.total_price) < 0 ? 'يُردّ للزبون' : 'صافي المبلغ'}
                      </span>
                      <span
                        className={`font-mono tabular-nums text-base font-black ${
                          Number(ord.total_price) < 0 ? 'text-rose-600' : 'text-emerald-600'
                        }`}
                        dir="ltr"
                      >
                        {Number(ord.total_price) < 0
                          ? `-${formatMoney(Math.abs(ord.total_price))}`
                          : formatMoney(ord.total_price)}{' '}
                        د.ل
                      </span>
                    </div>

                    {!isFinished && (
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => openSheet('contact', ord)}
                          className="h-11 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 text-xs font-extrabold flex items-center justify-center gap-1.5"
                        >
                          <Phone className="w-3.5 h-3.5 text-[#800000]" />
                          <span>التواصل</span>
                        </button>
                        {ord.delivery_status === 'assigned' ? (
                          <button
                            type="button"
                            onClick={(e) => { closeSheet(); handlePickup(e, ord); }}
                            className="h-11 rounded-xl bg-[#800000] hover:bg-[#660000] text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
                          >
                            <PackageCheck className="w-3.5 h-3.5" />
                            <span>استلام</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openSheet('update_menu', ord)}
                            className="h-11 rounded-xl bg-[#800000] hover:bg-[#660000] text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
                          >
                            <ClipboardCheck className="w-3.5 h-3.5" />
                            <span>تحديث</span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
