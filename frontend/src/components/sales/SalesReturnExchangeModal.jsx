import React, { useState, useEffect, useMemo } from 'react';
import { toast } from 'react-hot-toast';
import {
  X, ArrowLeftRight, Layers, Package, Minus, Plus, Search,
  Loader2, CheckCircle2, Check, ChevronDown, ChevronUp
} from 'lucide-react';
import { orderApi } from '../../api/orderApi';
import { mediaUrl as resolveMediaUrl } from '../../utils/media';
import { PartialReturnIcon } from '../../pages/DeliveryOrdersPage';

const QUICK_NOTES = ['تغيير مقاس', 'تغيير لون', 'عيب مصنعي', 'استبدال بموديل آخر'];

function formatMoney(v) {
  return Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export default function SalesReturnExchangeModal({
  isOpen,
  onClose,
  initialOrder = null,
  availableProducts = [],
  onSuccess,
}) {
  const [parentOrder, setParentOrder] = useState(null);
  const [loadingOrder, setLoadingOrder] = useState(false);
  const [productsCatalog, setProductsCatalog] = useState(availableProducts || []);

  // البحث عن الطلب الأصلي عند الفتح من هيدر المبيعات
  const [lookupQuery, setLookupQuery] = useState('');
  const [lookupResults, setLookupResults] = useState([]);
  const [searchingOrders, setSearchingOrders] = useState(false);

  // الوضع: 'exchange' | 'return' | 'mixed'
  const [mode, setMode] = useState('exchange');

  // حالة كل سطر أصلي: { [orderItemId]: { action: 'none' | 'exchange' | 'return', qty: 1, replacement: null | {...} } }
  const [rowStates, setRowStates] = useState({});

  // نافذة تبديل اللون/المقاس السريع لنفس المنتج (عند الضغط على اللون/المقاس في العمود 1)
  const [swapTarget, setSwapTarget] = useState(null); // { item, product }
  const [swapColorKey, setSwapColorKey] = useState('');
  const [swapVariantId, setSwapVariantId] = useState(null);

  // نافذة اختيار منتج بديل آخر (+ في العمود 2) — التفاصيل مخفية افتراضياً وتُفتح بالضغط على المنتج
  const [pickerRowItem, setPickerRowItem] = useState(null);
  const [pickerSearch, setPickerSearch] = useState('');
  const [expandedProdIds, setExpandedProdIds] = useState({});

  // منتجات إضافية جديدة للزبون (ليست بديلاً لقطعة راجعة) — تُحجز من المخزون عند التأكيد
  const [extraItems, setExtraItems] = useState([]);

  // ملاحظات
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (availableProducts && availableProducts.length > 0) {
      setProductsCatalog(availableProducts);
    }
  }, [availableProducts]);

  const ensureProductsLoaded = async () => {
    if (productsCatalog.length > 0) return productsCatalog;
    try {
      const list = await orderApi.getAllProductsWithVariants();
      setProductsCatalog(list || []);
      return list || [];
    } catch {
      return [];
    }
  };

  const hydrateOrder = async (orderId) => {
    setLoadingOrder(true);
    try {
      const [details] = await Promise.all([
        orderApi.getOrderDetails(orderId),
        ensureProductsLoaded(),
      ]);
      setParentOrder(details);
      const init = {};
      (details.items || []).forEach((it) => {
        if (it.item_direction !== 'inbound_return') {
          init[it.id] = { action: 'none', qty: 1, replacement: null };
        }
      });
      setRowStates(init);
    } catch (err) {
      toast.error(typeof err === 'string' ? err : 'تعذّر جلب تفاصيل الطلب الأصلي');
    } finally {
      setLoadingOrder(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setMode('exchange');
    setNotes('');
    setExtraItems([]);
    setLookupQuery('');
    setLookupResults([]);
    setSwapTarget(null);
    setPickerRowItem(null);
    setPickerSearch('');
    setExpandedProdIds({});

    if (initialOrder?.id) {
      hydrateOrder(initialOrder.id);
    } else {
      setParentOrder(null);
      setRowStates({});
      ensureProductsLoaded();
    }
  }, [isOpen, initialOrder]);

  const handleModeChange = (nextMode) => {
    setMode(nextMode);
    // تنظيف الحالات غير المتوافقة مع التبويب الجديد
    setRowStates((prev) => {
      const next = {};
      Object.entries(prev).forEach(([id, st]) => {
        if (nextMode === 'return') {
          next[id] = st.action === 'return' ? st : { action: 'none', qty: 1, replacement: null };
        } else if (nextMode === 'exchange') {
          next[id] = st.action === 'exchange' ? st : { action: 'none', qty: 1, replacement: null };
        } else {
          next[id] = st;
        }
      });
      return next;
    });
  };

  const handleSearchParent = async (e) => {
    e?.preventDefault();
    const raw = lookupQuery.trim();
    if (!raw) return;

    // تحويل الأرقام العربية وإزالة # إن وُجد
    const normalized = raw
      .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
      .trim();
    const explicitHash = normalized.startsWith('#');
    const withoutHash = explicitHash ? normalized.slice(1).trim() : normalized;
    const isOrderCodeQuery =
      (explicitHash && /^\d+$/.test(withoutHash)) ||
      (/^\d{1,6}$/.test(withoutHash) && !withoutHash.startsWith('09'));

    setSearchingOrders(true);
    try {
      const res = await orderApi.getOrders({ search: withoutHash, limit: 30 });
      let eligible = (res || []).filter((o) => !['ملغي', 'معلق'].includes(o.status));

      if (isOrderCodeQuery) {
        const targetId = Number(withoutHash);
        const exactMatch = eligible.filter((o) => Number(o.id) === targetId);
        eligible = exactMatch;
      }

      setLookupResults(eligible);
      if (eligible.length === 0) {
        toast.error(
          isOrderCodeQuery
            ? `لم يتم العثور على طلب قابل للاستبدال/الاسترجاع بالكود #${withoutHash}`
            : 'لم يتم العثور على طلبات مطابقة قابلة للاستبدال/الاسترجاع'
        );
      }
    } catch {
      toast.error('فشل البحث عن الطلب');
    } finally {
      setSearchingOrders(false);
    }
  };

  // تبديل اللون/المقاس من العمود الأول لنفس المنتج
  const openInlineSwap = async (item) => {
    const maxRet = Number(item.remaining_returnable ?? item.quantity ?? 0);
    if (maxRet <= 0) {
      toast.error('تم إرجاع كمية هذا المنتج بالكامل مسبقاً');
      return;
    }
    const list = await ensureProductsLoaded();
    const prod =
      list.find((p) => Number(p.id) === Number(item.product_id)) ||
      list.find((p) => p.name === item.product_name);

    if (!prod || !prod.colors || prod.colors.length === 0) {
      // إذا لم يُعثر على نفس المنتج نفتح منتقي المنتجات مباشرة
      openReplacementPicker(item);
      return;
    }

    const matchingColor =
      prod.colors.find((c) => c.color_name === item.color_name) || prod.colors[0];
    setSwapTarget({ item, product: prod });
    setSwapColorKey(matchingColor?.color_name || '');
    setSwapVariantId(null);
  };

  const confirmInlineSwap = () => {
    if (!swapTarget || !swapVariantId) return;
    const { item, product } = swapTarget;
    const colObj = product.colors.find((c) => c.color_name === swapColorKey);
    const varObj = colObj?.variants?.find((v) => Number(v.id) === Number(swapVariantId));
    if (!varObj) return;

    setRowStates((prev) => ({
      ...prev,
      [item.id]: {
        action: 'exchange',
        qty: Math.min(prev[item.id]?.qty || 1, Number(item.remaining_returnable ?? item.quantity ?? 1)),
        replacement: {
          variant_id: varObj.id,
          product_id: product.id,
          product_name: product.name,
          color_name: colObj.color_name,
          size_name: varObj.size_name,
          price: Number(product.price || 0),
          image: colObj.color_image || product.image || null,
          quantity_available: varObj.quantity_available,
        },
      },
    }));
    setSwapTarget(null);
  };

  // فتح نافذة اختيار منتج بديل آخر (+ في العمود الثاني)
  const openReplacementPicker = async (item) => {
    const maxRet = Number(item.remaining_returnable ?? item.quantity ?? 0);
    if (maxRet <= 0) {
      toast.error('تم إرجاع كمية هذا المنتج بالكامل مسبقاً');
      return;
    }
    await ensureProductsLoaded();
    setPickerSearch('');
    setExpandedProdIds({});
    setPickerRowItem(item);
  };

  const openExtraPicker = async () => {
    await ensureProductsLoaded();
    setPickerSearch('');
    setExpandedProdIds({});
    setPickerRowItem({ __extra: true });
  };

  const addExtraVariant = (product, colorObj, variantObj) => {
    const avail = Number(variantObj.quantity_available || 0);
    setExtraItems((prev) => {
      const existing = prev.find((x) => Number(x.variant_id) === Number(variantObj.id));
      if (existing) {
        if (existing.qty >= avail) {
          toast.error('لا توجد كمية إضافية متاحة من هذا المقاس');
          return prev;
        }
        return prev.map((x) => (x === existing ? { ...x, qty: x.qty + 1 } : x));
      }
      return [
        ...prev,
        {
          variant_id: variantObj.id,
          product_id: product.id,
          product_name: product.name,
          color_name: colorObj.color_name,
          size_name: variantObj.size_name,
          price: Number(product.price || 0),
          image: colorObj.color_image || product.image || null,
          quantity_available: avail,
          qty: 1,
        },
      ];
    });
    setPickerRowItem(null);
  };

  const updateExtraQty = (variantId, delta) => {
    setExtraItems((prev) =>
      prev.map((x) =>
        Number(x.variant_id) === Number(variantId)
          ? { ...x, qty: Math.max(1, Math.min(Number(x.quantity_available || 1), x.qty + delta)) }
          : x
      )
    );
  };

  const removeExtra = (variantId) => {
    setExtraItems((prev) => prev.filter((x) => Number(x.variant_id) !== Number(variantId)));
  };

  const pickReplacementVariant = (product, colorObj, variantObj) => {
    if (!pickerRowItem) return;
    if (pickerRowItem.__extra) {
      addExtraVariant(product, colorObj, variantObj);
      return;
    }
    setRowStates((prev) => ({
      ...prev,
      [pickerRowItem.id]: {
        action: 'exchange',
        qty: Math.min(prev[pickerRowItem.id]?.qty || 1, Number(pickerRowItem.remaining_returnable ?? pickerRowItem.quantity ?? 1)),
        replacement: {
          variant_id: variantObj.id,
          product_id: product.id,
          product_name: product.name,
          color_name: colorObj.color_name,
          size_name: variantObj.size_name,
          price: Number(product.price || 0),
          image: colorObj.color_image || product.image || null,
          quantity_available: variantObj.quantity_available,
        },
      },
    }));
    setPickerRowItem(null);
  };

  const toggleReturnRow = (item) => {
    const maxRet = Number(item.remaining_returnable ?? item.quantity ?? 0);
    if (maxRet <= 0) {
      toast.error('تم إرجاع كمية هذا المنتج بالكامل مسبقاً');
      return;
    }
    setRowStates((prev) => {
      const cur = prev[item.id];
      if (cur?.action === 'return') {
        return { ...prev, [item.id]: { action: 'none', qty: 1, replacement: null } };
      }
      return { ...prev, [item.id]: { action: 'return', qty: Math.min(cur?.qty || 1, maxRet), replacement: null } };
    });
  };

  const updateRowQty = (item, delta) => {
    const maxRet = Number(item.remaining_returnable ?? item.quantity ?? 1);
    setRowStates((prev) => {
      const cur = prev[item.id] || { action: 'none', qty: 1, replacement: null };
      const maxAllowed =
        cur.action === 'exchange' && cur.replacement?.quantity_available != null
          ? Math.min(maxRet, Number(cur.replacement.quantity_available))
          : maxRet;
      const nextQty = Math.max(1, Math.min(maxAllowed, (cur.qty || 1) + delta));
      return { ...prev, [item.id]: { ...cur, qty: nextQty } };
    });
  };

  const clearRow = (itemId) => {
    setRowStates((prev) => ({
      ...prev,
      [itemId]: { action: 'none', qty: 1, replacement: null },
    }));
  };

  // تصفية المنتجات في نافذة اختيار البديل (بالاسم أو الكود)
  // البحث بالاسم أو كود المنتج أو كود القطعة (SKU/QR)، والمتوفر أولاً
  const filteredPickerProducts = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    const stockOf = (p) =>
      (p.colors || []).reduce(
        (s, c) => s + (c.variants || []).reduce((vs, v) => vs + Number(v.quantity_available || 0), 0),
        0
      );
    const list = !q
      ? productsCatalog
      : productsCatalog.filter((p) => {
          if ((p.name || '').toLowerCase().includes(q)) return true;
          if ((p.code || '').toLowerCase().includes(q)) return true;
          return (p.colors || []).some((c) =>
            (c.variants || []).some(
              (v) =>
                String(v.sku || '').toLowerCase().includes(q) ||
                String(v.qr_code || '').toLowerCase() === q
            )
          );
        });
    return [...list].sort((a, b) => (stockOf(b) > 0) - (stockOf(a) > 0));
  }, [productsCatalog, pickerSearch]);

  const eligibleParentItems = useMemo(
    () => (parentOrder?.items || []).filter((it) => it.item_direction !== 'inbound_return'),
    [parentOrder]
  );

  // حساب الصافي المالي الموحّد (بدون أي رسوم توصيل)
  const financialSummary = useMemo(() => {
    let inboundSum = 0;
    let outboundSum = 0;
    let returnCount = 0;
    let exchangeCount = 0;

    eligibleParentItems.forEach((item) => {
      const st = rowStates[item.id];
      if (!st || st.action === 'none') return;
      const qty = Number(st.qty || 1);
      const origPrice = Number(item.price_at_order || 0);

      if (st.action === 'return') {
        inboundSum += origPrice * qty;
        returnCount += 1;
      } else if (st.action === 'exchange' && st.replacement) {
        inboundSum += origPrice * qty;
        outboundSum += Number(st.replacement.price || 0) * qty;
        exchangeCount += 1;
      }
    });

    let extraSum = 0;
    extraItems.forEach((x) => {
      extraSum += Number(x.price || 0) * Number(x.qty || 1);
    });
    outboundSum += extraSum;

    return {
      extraSum,
      extraCount: extraItems.length,
      inboundSum,
      outboundSum,
      net: outboundSum - inboundSum,
      returnCount,
      exchangeCount,
    };
  }, [eligibleParentItems, rowStates, extraItems]);

  const handleSubmit = async () => {
    if (!parentOrder) return;

    const returnItemsPayload = [];
    const exchangeItemsPayload = [];

    eligibleParentItems.forEach((item) => {
      const st = rowStates[item.id];
      if (!st || st.action === 'none') return;
      const qty = Number(st.qty || 1);

      if (st.action === 'return') {
        returnItemsPayload.push({ order_item_id: item.id, quantity: qty });
      } else if (st.action === 'exchange' && st.replacement) {
        returnItemsPayload.push({ order_item_id: item.id, quantity: qty });
        exchangeItemsPayload.push({
          variant_id: st.replacement.variant_id,
          quantity: qty,
          allow_inspection: false,
          allow_try_on: false,
        });
      }
    });

    extraItems.forEach((x) => {
      exchangeItemsPayload.push({
        variant_id: x.variant_id,
        quantity: Number(x.qty || 1),
        allow_inspection: false,
        allow_try_on: false,
        is_addition: true,
      });
    });

    if (returnItemsPayload.length === 0) {
      toast.error(mode === 'return' ? 'يرجى تحديد منتج واحد على الأقل للإرجاع' : 'يرجى تحديد منتج واحد على الأقل للاستبدال أو الإرجاع');
      return;
    }

    // تحديد نوع الطلب الفعلي بدقة
    // أي قطعة صادرة (بديل أو منتج إضافي) مع راجع مباشر => متداخل
    let effectiveMode = mode;
    if (exchangeItemsPayload.length === 0) effectiveMode = 'return';
    else if (financialSummary.returnCount > 0) effectiveMode = 'mixed';
    else effectiveMode = 'exchange';

    setSubmitting(true);
    try {
      const payload = {
        request_mode: effectiveMode,
        return_items: returnItemsPayload,
        exchange_items: exchangeItemsPayload,
        delivery_fee: 0,
        assign_driver_id: null,
        notes: notes.trim() || null,
      };
      const res = await orderApi.createSalesReturnExchange(parentOrder.id, payload);
      toast.success(res.message || 'تم إنشاء طلب الاستبدال/الاسترجاع بنجاح');
      onSuccess?.(res);
      onClose();
    } catch (err) {
      toast.error(typeof err === 'string' ? err : 'تعذّر إنشاء الطلب');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  const renderDiffText = (diff) => {
    if (diff > 0) return <span className="font-mono tabular-nums font-black text-emerald-600" dir="ltr">+{formatMoney(diff)} د.ل</span>;
    if (diff < 0) return <span className="font-mono tabular-nums font-black text-rose-600" dir="ltr">-{formatMoney(Math.abs(diff))} د.ل</span>;
    return <span className="font-mono tabular-nums font-bold text-slate-500" dir="ltr">0 د.ل</span>;
  };

  // قسم «منتجات إضافية» — نفس شكل سطر البديل، يظهر في كل الأوضاع
  const renderExtrasSection = () => (
    <div className="space-y-2" data-testid="extra-items-section">
      {extraItems.length > 0 && (
        <div className="text-[11px] font-black text-slate-500">منتجات إضافية (جديدة للزبون):</div>
      )}
      {extraItems.map((x) => (
        <div
          key={x.variant_id}
          className="flex items-center justify-between gap-2 p-2 rounded-xl bg-sky-50/70 border border-sky-200"
        >
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {x.image ? (
              <img src={resolveMediaUrl(x.image)} alt="" className="w-9 h-9 rounded-lg object-cover border border-sky-200 shrink-0" />
            ) : (
              <div className="w-9 h-9 rounded-lg bg-white flex items-center justify-center text-slate-400 border border-sky-200 shrink-0">
                <Package className="w-4 h-4" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-black text-slate-900 truncate">{x.product_name}</span>
                <span className="px-1.5 py-0.5 rounded-full bg-sky-100 text-sky-700 font-black text-[9px] shrink-0">جديد</span>
              </div>
              <div className="text-[10px] font-bold text-slate-600 truncate">
                {[x.color_name, x.size_name].filter(Boolean).join(' • ')} ·{' '}
                <span className="font-mono text-sky-700" dir="ltr">{formatMoney(x.price)} د.ل</span>
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="flex items-center rounded-lg border border-slate-200 bg-white">
              <button type="button" onClick={() => updateExtraQty(x.variant_id, 1)} className="no-tap-target w-6 h-6 flex items-center justify-center text-slate-600" aria-label="زيادة">
                <Plus className="w-3 h-3" />
              </button>
              <span className="w-5 text-center text-[11px] font-black tabular-nums">{x.qty}</span>
              <button type="button" onClick={() => updateExtraQty(x.variant_id, -1)} className="no-tap-target w-6 h-6 flex items-center justify-center text-slate-600" aria-label="إنقاص">
                <Minus className="w-3 h-3" />
              </button>
            </div>
            <div className="text-xs">{renderDiffText(Number(x.price || 0) * Number(x.qty || 1))}</div>
            <button
              type="button"
              onClick={() => removeExtra(x.variant_id)}
              className="no-tap-target w-6 h-6 rounded-md bg-white border border-slate-200 hover:bg-rose-600 hover:text-white hover:border-rose-600 text-slate-500 flex items-center justify-center transition-colors"
              title="إزالة المنتج الإضافي"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={openExtraPicker}
        className="no-tap-target w-full h-9 px-3 rounded-xl border border-dashed border-sky-300 hover:border-[#800000] hover:bg-[#800000]/5 text-sky-700 hover:text-[#800000] inline-flex items-center justify-center gap-1.5 transition-all text-xs font-extrabold"
      >
        <Plus className="w-3.5 h-3.5" />
        <span>إضافة منتج جديد للطلبية</span>
      </button>
    </div>
  );

  const netLabel = (net) =>
    net > 0 ? 'الإجمالي — العميل يدفع زيادة:' : net < 0 ? 'الإجمالي — المتجر يردّ للعميل:' : 'الإجمالي — تبديل متساوي:';

  return (
    <div
      className="fixed inset-0 z-[120] bg-slate-900/50 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 font-arabic"
      dir="rtl"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white w-full sm:max-w-2xl rounded-t-2xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden max-h-[92vh] flex flex-col"
      >
        {/* مقبض للهاتف */}
        <div className="flex justify-center pt-2.5 pb-1 sm:hidden">
          <div className="w-9 h-1 rounded-full bg-slate-200" />
        </div>

        {/* الهيدر */}
        <div className="px-4 py-3.5 bg-slate-50/80 border-b border-slate-100 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-sky-50 border border-sky-200 flex items-center justify-center">
              <PartialReturnIcon size={20} />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900">
                {parentOrder ? `استبدال / استرجاع للطلب #${parentOrder.id}` : 'إنشاء طلب استبدال أو استرجاع'}
              </h3>
              <p className="text-[11px] font-bold text-slate-500">
                {parentOrder ? parentOrder.customer_name : 'ابحث عن الطلب الأصلي برقم الطلب أو هاتف الزبون'}
              </p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-xl hover:bg-slate-200/60 text-slate-500">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* المحتوى */}
        <div className="p-4 overflow-y-auto space-y-4">
          {loadingOrder ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2">
              <Loader2 className="w-7 h-7 animate-spin text-[#800000]" />
              <span className="text-xs font-bold text-slate-500">جاري تحميل تفاصيل الطلب الأصلي...</span>
            </div>
          ) : !parentOrder ? (
            <div className="space-y-3">
              <form onSubmit={handleSearchParent} className="flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={lookupQuery}
                    onChange={(e) => setLookupQuery(e.target.value)}
                    placeholder="اكتب رقم الطلب أو رقم الهاتف أو اسم الزبون..."
                    className="w-full h-11 pr-9 pl-3 rounded-xl bg-slate-50 border border-slate-200 text-sm font-bold outline-none focus:ring-2 focus:ring-[#800000]/20"
                  />
                </div>
                <button
                  type="submit"
                  disabled={searchingOrders}
                  className="px-4 h-11 rounded-xl bg-[#800000] hover:bg-[#660000] text-white text-xs font-black disabled:opacity-50"
                >
                  {searchingOrders ? <Loader2 className="w-4 h-4 animate-spin" /> : 'بحث'}
                </button>
              </form>

              {lookupResults.length > 0 && (
                <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-72 overflow-y-auto">
                  {lookupResults.map((o) => (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() => hydrateOrder(o.id)}
                      className="w-full p-3 hover:bg-slate-50 flex items-center justify-between text-right transition-colors"
                    >
                      <div>
                        <div className="text-xs font-black text-slate-900">
                          #{o.id} — {o.customer_name}
                        </div>
                        <div className="text-[11px] text-slate-500 font-bold">
                          {o.status} • {o.time_ago}
                        </div>
                      </div>
                      <span className="font-mono tabular-nums text-xs font-black text-emerald-600" dir="ltr">
                        {formatMoney(o.total_price)} د.ل
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
              {/* مبدل الـ 3 واجهات */}
              <div className="bg-slate-100 p-1 rounded-xl grid grid-cols-3 gap-1">
                {[
                  { id: 'exchange', label: 'استبدال', Icon: ArrowLeftRight },
                  { id: 'return', label: 'رواجع فقط', Icon: null },
                  { id: 'mixed', label: 'استبدال + رواجع', Icon: Layers },
                ].map((opt) => {
                  const active = mode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleModeChange(opt.id)}
                      className={`py-2 px-2 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all ${
                        active ? 'bg-[#800000] text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {opt.Icon ? <opt.Icon className="w-3.5 h-3.5" /> : <PartialReturnIcon size={15} />}
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* ===================== 1. واجهة الرواجع فقط ===================== */}
              {mode === 'return' && (
                <div className="space-y-2.5">
                  <p className="text-[11px] font-bold text-slate-500">
                    اضغط على مربع الاختيار بجانب المنتج لتحديده كراجع (ينشطب السطر ويُحسب المبلغ المسترجع فوراً):
                  </p>

                  <div className="space-y-2">
                    {eligibleParentItems.map((item) => {
                      const st = rowStates[item.id] || { action: 'none', qty: 1 };
                      const isRet = st.action === 'return';
                      const maxRet = Number(item.remaining_returnable ?? item.quantity ?? 0);
                      const rowQty = isRet ? st.qty : item.quantity;
                      const rowPrice = Number(item.price_at_order || 0) * rowQty;

                      return (
                        <div
                          key={item.id}
                          onClick={() => maxRet > 0 && toggleReturnRow(item)}
                          className={`relative p-3 rounded-xl border transition-all flex items-center justify-between gap-3 ${
                            maxRet <= 0
                              ? 'opacity-40 cursor-not-allowed bg-slate-50 border-slate-200'
                              : isRet
                              ? 'cursor-pointer bg-rose-50/40 border-rose-300 opacity-60'
                              : 'cursor-pointer bg-white border-slate-200 hover:border-[#800000]/40'
                          }`}
                        >
                          {/* خط كامل على السطر عند التحديد */}
                          {isRet && (
                            <div className="pointer-events-none absolute left-3 right-3 top-1/2 h-[2px] bg-rose-500/80 z-10" />
                          )}

                          <div className="flex items-center gap-3 min-w-0">
                            {/* مربع الاختيار (Checkbox) */}
                            <button
                              type="button"
                              disabled={maxRet <= 0}
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleReturnRow(item);
                              }}
                              className={`no-tap-target relative z-20 w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition-all ${
                                isRet
                                  ? 'bg-rose-600 border-rose-600 text-white'
                                  : 'bg-white border-slate-300 hover:border-[#800000]'
                              }`}
                            >
                              {isRet && <Check className="w-3 h-3 stroke-[3px]" />}
                            </button>

                            {item.image_url ? (
                              <img
                                src={resolveMediaUrl(item.image_url)}
                                alt=""
                                className="w-11 h-11 rounded-xl object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <div className="w-11 h-11 rounded-xl bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                                <Package className="w-4 h-4" />
                              </div>
                            )}

                            <div className="min-w-0">
                              <div className="text-xs sm:text-sm font-black text-slate-900 truncate">
                                {item.product_name}
                              </div>
                              <div className="text-[11px] font-bold text-slate-500 mt-0.5">
                                {[item.color_name, item.size].filter(Boolean).join(' • ') || 'بدون تفاصيل'}
                              </div>
                              {maxRet <= 0 && (
                                <span className="text-[10px] font-bold text-amber-600">تم إرجاعه بالكامل مسبقاً</span>
                              )}
                            </div>
                          </div>

                          {/* الجهة اليسرى: العدد + السعر */}
                          <div className="flex items-center gap-3 shrink-0 relative z-20" onClick={(e) => e.stopPropagation()}>
                            {isRet && maxRet > 1 ? (
                              <div className="flex items-center gap-1 bg-white border border-rose-200 rounded-lg px-1 py-0.5">
                                <button
                                  type="button"
                                  onClick={() => updateRowQty(item, -1)}
                                  className="no-tap-target w-6 h-6 rounded flex items-center justify-center hover:bg-slate-100 text-slate-700"
                                >
                                  <Minus className="w-3 h-3" />
                                </button>
                                <span className="w-6 text-center font-mono text-xs font-black text-slate-900">
                                  {st.qty}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => updateRowQty(item, 1)}
                                  className="no-tap-target w-6 h-6 rounded flex items-center justify-center hover:bg-slate-100 text-slate-700"
                                >
                                  <Plus className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <div className="text-center">
                                <div className="text-[10px] font-bold text-slate-400">العدد</div>
                                <div className="font-mono text-xs font-black text-slate-800">{rowQty}</div>
                              </div>
                            )}

                            <div
                              className={`font-mono tabular-nums font-black text-sm min-w-[66px] text-left ${
                                isRet ? 'text-rose-600' : 'text-slate-800'
                              }`}
                              dir="ltr"
                            >
                              {isRet ? `-${formatMoney(rowPrice)}` : formatMoney(rowPrice)} د.ل
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {renderExtrasSection()}

                  {/* سطر الإجمالي للرواجع */}
                  <div className={`p-3 rounded-xl border flex items-center justify-between ${
                    financialSummary.net < 0
                      ? 'bg-rose-50/70 border-rose-200 text-rose-700'
                      : financialSummary.net > 0
                      ? 'bg-emerald-50/70 border-emerald-200 text-emerald-700'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}>
                    <span className="text-xs font-black">
                      {financialSummary.returnCount === 0 && financialSummary.extraCount === 0
                        ? 'لم يتم تحديد أي منتج للإرجاع'
                        : netLabel(financialSummary.net)}
                    </span>
                    <span className="text-base">{renderDiffText(financialSummary.net)}</span>
                  </div>
                </div>
              )}

              {/* ===================== 2. واجهة الاستبدال & الاستبدال + رواجع (جدول 3 أعمدة) ===================== */}
              {(mode === 'exchange' || mode === 'mixed') && (
                <div className="space-y-2">
                  <p className="text-[11px] font-bold text-slate-500">
                    {mode === 'exchange'
                      ? 'اضغط على (اللون • المقاس) في العمود الأول لتغييره لنفس المنتج، أو اضغط مربع (+) لاختيار منتج آخر:'
                      : 'لكل منتج: استبدله عبر اللون/المقاس أو مربع (+)، أو حدد مربع «إرجاع» لشطبه وإرجاعه:'}
                  </p>

                  {/* ===== عرض الهاتف (بطاقات مرتبة بدون تداخل) ===== */}
                  <div className="sm:hidden space-y-2.5">
                    {eligibleParentItems.map((item) => {
                      const st = rowStates[item.id] || { action: 'none', qty: 1, replacement: null };
                      const isRet = mode === 'mixed' && st.action === 'return';
                      const rep = st.action === 'exchange' ? st.replacement : null;
                      const maxRet = Number(item.remaining_returnable ?? item.quantity ?? 0);
                      const qty = Number(st.qty || 1);
                      const origPrice = Number(item.price_at_order || 0);

                      let diff = 0;
                      if (isRet) diff = -origPrice * qty;
                      else if (rep) diff = (Number(rep.price || 0) - origPrice) * qty;

                      return (
                        <div
                          key={item.id}
                          className={`rounded-xl border p-3 transition-all space-y-2.5 ${
                            isRet
                              ? 'bg-rose-50/50 border-rose-200'
                              : rep
                              ? 'bg-white border-emerald-200'
                              : 'bg-white border-slate-200'
                          }`}
                        >
                          {/* السطر العلوي: المنتج الأصلي */}
                          <div className="flex items-center gap-2.5">
                            {mode === 'mixed' && (
                              <button
                                type="button"
                                disabled={maxRet <= 0}
                                onClick={() => toggleReturnRow(item)}
                                title="تحديد كراجع"
                                className={`no-tap-target w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition-all disabled:opacity-40 ${
                                  isRet
                                    ? 'bg-rose-600 border-rose-600 text-white'
                                    : 'bg-white border-slate-300 hover:border-[#800000]'
                                }`}
                              >
                                {isRet && <Check className="w-3 h-3 stroke-[3px]" />}
                              </button>
                            )}
                            {item.image_url ? (
                              <img
                                src={resolveMediaUrl(item.image_url)}
                                alt=""
                                className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                                <Package className="w-4 h-4" />
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className={`text-xs font-black text-slate-900 truncate ${isRet ? 'line-through decoration-rose-500 decoration-2 opacity-70' : ''}`}>
                                {item.product_name}
                              </div>
                              <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                <button
                                  type="button"
                                  disabled={maxRet <= 0 || isRet}
                                  onClick={() => openInlineSwap(item)}
                                  className="no-tap-target text-[11px] px-2 py-0.5 rounded-md bg-slate-100 hover:bg-[#800000]/10 hover:text-[#800000] border border-slate-200 text-slate-700 font-bold transition-colors disabled:opacity-40"
                                >
                                  {[item.color_name, item.size].filter(Boolean).join(' • ') || 'تغيير'} ✎
                                </button>
                                <span className="text-[11px] font-mono font-bold text-slate-500" dir="ltr">
                                  {formatMoney(origPrice)} د.ل
                                </span>
                              </div>
                            </div>
                          </div>

                          {/* السطر السفلي: البديل أو حالة الراجع + الفرق */}
                          <div className="pt-2 border-t border-slate-100">
                            {maxRet <= 0 ? (
                              <div className="text-[11px] font-bold text-amber-600 text-center py-1">
                                تم إرجاع هذا المنتج بالكامل مسبقاً
                              </div>
                            ) : isRet ? (
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="px-2.5 py-0.5 rounded-full bg-rose-100 text-rose-700 font-black text-[11px]">
                                    راجع
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => toggleReturnRow(item)}
                                    className="no-tap-target text-[11px] font-bold underline text-slate-500"
                                  >
                                    تراجع
                                  </button>
                                </div>
                                <div className="text-xs">{renderDiffText(diff)}</div>
                              </div>
                            ) : rep ? (
                              <div className="flex items-center justify-between gap-2 p-2 rounded-xl bg-emerald-50/70 border border-emerald-200">
                                <div className="flex items-center gap-2 min-w-0 flex-1">
                                  {rep.image ? (
                                    <img
                                      src={resolveMediaUrl(rep.image)}
                                      alt=""
                                      className="w-9 h-9 rounded-lg object-cover border border-emerald-200 shrink-0"
                                    />
                                  ) : (
                                    <div className="w-9 h-9 rounded-lg bg-white flex items-center justify-center text-slate-400 border border-emerald-200 shrink-0">
                                      <Package className="w-4 h-4" />
                                    </div>
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <div className="text-[11px] font-black text-slate-900 truncate">{rep.product_name}</div>
                                    <div className="text-[10px] font-bold text-slate-600 truncate">
                                      {[rep.color_name, rep.size_name].filter(Boolean).join(' • ')} ·{' '}
                                      <span className="font-mono text-emerald-700" dir="ltr">{formatMoney(rep.price)} د.ل</span>
                                    </div>
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <div className="text-xs">{renderDiffText(diff)}</div>
                                  <button
                                    type="button"
                                    onClick={() => clearRow(item.id)}
                                    className="no-tap-target w-6 h-6 rounded-md bg-white border border-slate-200 hover:bg-rose-600 hover:text-white hover:border-rose-600 text-slate-500 flex items-center justify-center transition-colors"
                                    title="إزالة البديل"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => openReplacementPicker(item)}
                                className="no-tap-target w-full h-9 px-3 rounded-xl border border-dashed border-slate-300 hover:border-[#800000] hover:bg-[#800000]/5 text-slate-600 hover:text-[#800000] inline-flex items-center justify-center gap-1.5 transition-all text-xs font-extrabold"
                              >
                                <Plus className="w-3.5 h-3.5" />
                                <span>اختر منتج بديل</span>
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}

                    {renderExtrasSection()}

                    {/* سطر الإجمالي للهاتف */}
                    <div className={`p-3 rounded-xl border flex items-center justify-between ${
                      financialSummary.net > 0
                        ? 'bg-emerald-50/70 border-emerald-200'
                        : financialSummary.net < 0
                        ? 'bg-rose-50/70 border-rose-200'
                        : 'bg-slate-50 border-slate-200'
                    }`}>
                      <span className="text-xs font-black text-slate-800">
                        {financialSummary.net > 0
                          ? 'الإجمالي — العميل يدفع زيادة:'
                          : financialSummary.net < 0
                          ? 'الإجمالي — المتجر يردّ للعميل:'
                          : 'الإجمالي — تبديل متساوي:'}
                      </span>
                      <div className="text-sm">{renderDiffText(financialSummary.net)}</div>
                    </div>
                  </div>

                  {/* ===== عرض الديسكتوب (جدول 3 أعمدة مضغوط) ===== */}
                  <div className="hidden sm:block rounded-xl border border-slate-200 overflow-hidden bg-white">
                    <table className="w-full border-collapse">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-black text-slate-600">
                          <th className="py-2 px-2 text-right w-[41%]">المنتج الأصلي</th>
                          <th className="py-2 px-2 text-center w-[39%]">المنتج البديل</th>
                          <th className="py-2 px-1.5 text-center w-[20%]">الفرق</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {eligibleParentItems.map((item) => {
                          const st = rowStates[item.id] || { action: 'none', qty: 1, replacement: null };
                          const isRet = mode === 'mixed' && st.action === 'return';
                          const rep = st.action === 'exchange' ? st.replacement : null;
                          const maxRet = Number(item.remaining_returnable ?? item.quantity ?? 0);
                          const qty = Number(st.qty || 1);
                          const origPrice = Number(item.price_at_order || 0);

                          let diff = 0;
                          if (isRet) diff = -origPrice * qty;
                          else if (rep) diff = (Number(rep.price || 0) - origPrice) * qty;

                          return (
                            <tr
                              key={item.id}
                              className={`transition-all ${isRet ? 'bg-rose-50/40 opacity-60' : 'hover:bg-slate-50/40'}`}
                            >
                              {/* العمود 1: أفقي ومضغوط (مربع اختيار في المختلط + صورة + اسم + مقاس/لون) */}
                              <td className="p-2 align-middle">
                                <div className="flex items-center gap-2 min-w-0">
                                  {mode === 'mixed' && (
                                    <button
                                      type="button"
                                      disabled={maxRet <= 0}
                                      onClick={() => toggleReturnRow(item)}
                                      title="تحديد كراجع"
                                      className={`no-tap-target w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition-all disabled:opacity-40 ${
                                        isRet
                                          ? 'bg-rose-600 border-rose-600 text-white'
                                          : 'bg-white border-slate-300 hover:border-[#800000]'
                                      }`}
                                    >
                                      {isRet && <Check className="w-3 h-3 stroke-[3px]" />}
                                    </button>
                                  )}
                                  {item.image_url ? (
                                    <img
                                      src={resolveMediaUrl(item.image_url)}
                                      alt=""
                                      className="w-9 h-9 rounded-lg object-cover border border-slate-200 shrink-0"
                                    />
                                  ) : (
                                    <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                                      <Package className="w-4 h-4" />
                                    </div>
                                  )}
                                  <div className="min-w-0 flex-1">
                                    <div className={`text-[11px] font-black text-slate-900 truncate leading-tight ${isRet ? 'line-through decoration-rose-500 decoration-2' : ''}`}>
                                      {item.product_name}
                                    </div>
                                    <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                                      <button
                                        type="button"
                                        disabled={maxRet <= 0 || isRet}
                                        onClick={() => openInlineSwap(item)}
                                        title="اضغط لتغيير اللون أو المقاس لنفس المنتج"
                                        className="no-tap-target text-[10px] px-1.5 py-0.5 rounded bg-slate-100 hover:bg-[#800000]/10 hover:text-[#800000] border border-slate-200 text-slate-600 font-bold transition-colors disabled:opacity-40"
                                      >
                                        {[item.color_name, item.size].filter(Boolean).join('•') || 'تغيير'} ✎
                                      </button>
                                      <span className="text-[10px] font-mono font-bold text-slate-400" dir="ltr">
                                        {formatMoney(origPrice)}
                                      </span>
                                    </div>
                                  </div>
                                </div>
                              </td>

                              {/* العمود 2: البديل المضغوط أو زر + */}
                              <td className="p-2 align-middle text-center">
                                {maxRet <= 0 ? (
                                  <span className="text-[10px] font-bold text-amber-600">أُرجع مسبقاً</span>
                                ) : isRet ? (
                                  <div className="inline-flex items-center gap-1.5">
                                    <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 font-black text-[10px]">
                                      راجع
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => toggleReturnRow(item)}
                                      className="no-tap-target text-[10px] font-bold underline text-slate-500"
                                    >
                                      إلغاء
                                    </button>
                                  </div>
                                ) : rep ? (
                                  <div className="relative flex items-center gap-1.5 p-1.5 rounded-lg bg-emerald-50/60 border border-emerald-200 text-right">
                                    {rep.image ? (
                                      <img
                                        src={resolveMediaUrl(rep.image)}
                                        alt=""
                                        className="w-8 h-8 rounded-md object-cover border border-emerald-200 shrink-0"
                                      />
                                    ) : (
                                      <div className="w-8 h-8 rounded-md bg-white flex items-center justify-center text-slate-400 border border-emerald-200 shrink-0">
                                        <Package className="w-3.5 h-3.5" />
                                      </div>
                                    )}
                                    <div className="min-w-0 flex-1">
                                      <div className="text-[11px] font-black text-slate-900 truncate leading-tight">{rep.product_name}</div>
                                      <div className="text-[10px] font-bold text-slate-600 truncate">
                                        {[rep.color_name, rep.size_name].filter(Boolean).join('•')} ·{' '}
                                        <span className="font-mono text-emerald-700" dir="ltr">{formatMoney(rep.price)}</span>
                                      </div>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => clearRow(item.id)}
                                      className="no-tap-target p-1 rounded hover:bg-rose-600 hover:text-white text-slate-400 shrink-0"
                                      title="إزالة"
                                    >
                                      <X className="w-3 h-3" />
                                    </button>
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => openReplacementPicker(item)}
                                    className="no-tap-target w-full h-10 px-2.5 rounded-xl border border-dashed border-slate-300 hover:border-[#800000] hover:bg-[#800000]/5 text-slate-500 hover:text-[#800000] inline-flex items-center justify-center gap-1 transition-all text-[11px] font-extrabold"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    <span>اختر بديل</span>
                                  </button>
                                )}
                              </td>

                              {/* العمود 3: فرق السعر */}
                              <td className="p-2 align-middle text-center">
                                {(rep || isRet) ? (
                                  <div className="text-xs leading-tight">{renderDiffText(diff)}</div>
                                ) : (
                                  <span className="text-xs text-slate-300 font-bold">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                        {extraItems.map((x) => (
                          <tr key={`extra-${x.variant_id}`} className="bg-sky-50/40">
                            <td className="p-2 align-middle">
                              <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-700 font-black text-[10px]">منتج إضافي جديد</span>
                            </td>
                            <td className="p-2 align-middle">
                              <div className="flex items-center gap-1.5 p-1.5 rounded-lg bg-sky-50 border border-sky-200">
                                <div className="min-w-0 flex-1">
                                  <div className="text-[11px] font-black text-slate-900 truncate leading-tight">{x.product_name}</div>
                                  <div className="text-[10px] font-bold text-slate-600 truncate">
                                    {[x.color_name, x.size_name].filter(Boolean).join('•')} ·{' '}
                                    <span className="font-mono text-sky-700" dir="ltr">{formatMoney(x.price)}</span>
                                  </div>
                                </div>
                                <div className="flex items-center rounded-md border border-slate-200 bg-white shrink-0">
                                  <button type="button" onClick={() => updateExtraQty(x.variant_id, 1)} className="no-tap-target w-5 h-5 flex items-center justify-center" aria-label="زيادة"><Plus className="w-3 h-3" /></button>
                                  <span className="w-4 text-center text-[11px] font-black tabular-nums">{x.qty}</span>
                                  <button type="button" onClick={() => updateExtraQty(x.variant_id, -1)} className="no-tap-target w-5 h-5 flex items-center justify-center" aria-label="إنقاص"><Minus className="w-3 h-3" /></button>
                                </div>
                                <button type="button" onClick={() => removeExtra(x.variant_id)} className="no-tap-target p-1 rounded hover:bg-rose-600 hover:text-white text-slate-400 shrink-0" title="إزالة">
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            </td>
                            <td className="p-2 align-middle text-center">
                              <div className="text-xs leading-tight">{renderDiffText(Number(x.price || 0) * Number(x.qty || 1))}</div>
                            </td>
                          </tr>
                        ))}
                        <tr>
                          <td colSpan={3} className="p-2">
                            <button
                              type="button"
                              onClick={openExtraPicker}
                              className="no-tap-target w-full h-9 px-3 rounded-xl border border-dashed border-sky-300 hover:border-[#800000] hover:bg-[#800000]/5 text-sky-700 hover:text-[#800000] inline-flex items-center justify-center gap-1.5 transition-all text-xs font-extrabold"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>إضافة منتج جديد للطلبية</span>
                            </button>
                          </td>
                        </tr>
                      </tbody>

                      {/* السطر الأخير: الإجمالي النهائي */}
                      <tfoot>
                        <tr className={`border-t-2 border-slate-200 ${
                          financialSummary.net > 0
                            ? 'bg-emerald-50/70'
                            : financialSummary.net < 0
                            ? 'bg-rose-50/70'
                            : 'bg-slate-50'
                        }`}>
                          <td colSpan={2} className="py-2.5 px-3 text-xs font-black text-slate-800">
                            {financialSummary.net > 0
                              ? 'الإجمالي — العميل يدفع زيادة:'
                              : financialSummary.net < 0
                              ? 'الإجمالي — المتجر يردّ للعميل:'
                              : 'الإجمالي — تبديل متساوي:'}
                          </td>
                          <td className="py-2.5 px-2 text-center text-xs">
                            {renderDiffText(financialSummary.net)}
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )}

              {/* الملاحظات السريعة */}
              <div className="space-y-1.5 pt-1">
                <div className="flex flex-wrap gap-1.5">
                  {QUICK_NOTES.map((qn) => (
                    <button
                      key={qn}
                      type="button"
                      onClick={() => setNotes(qn)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border ${
                        notes === qn
                          ? 'bg-slate-800 text-white border-slate-800'
                          : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {qn}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="ملاحظة إضافية (اختيارية)..."
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold outline-none focus:ring-2 focus:ring-[#800000]/20"
                />
              </div>
            </>
          )}
        </div>

        {/* الفوتر */}
        {parentOrder && (
          <div className="p-3.5 bg-slate-50/80 border-t border-slate-100 flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 h-10 rounded-xl border border-slate-200 bg-white text-xs font-black text-slate-600 hover:bg-slate-100"
            >
              إلغاء
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleSubmit}
              className="flex-1 h-10 rounded-xl bg-[#800000] hover:bg-[#660000] text-white text-xs font-black flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
              <span>
                {mode === 'return'
                  ? 'تأكيد وإنشاء طلب الاسترجاع'
                  : mode === 'mixed'
                  ? 'تأكيد وإنشاء الاستبدال والرواجع'
                  : 'تأكيد وإنشاء طلب الاستبدال'}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* ===================== نافذة تبديل اللون/المقاس السريع لنفس المنتج ===================== */}
      {swapTarget && (() => {
        const { product } = swapTarget;
        const activeColorObj =
          product.colors.find((c) => c.color_name === swapColorKey) || product.colors[0];

        return (
          <div
            className="fixed inset-0 z-[130] bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4"
            onClick={() => setSwapTarget(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-sm p-4 space-y-3.5"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                <div className="min-w-0">
                  <div className="text-sm font-black text-slate-900 truncate">{product.name}</div>
                  <div className="text-[11px] font-bold text-slate-500">اختر اللون والمقاس البديل المتاح في المخزون</div>
                </div>
                <button type="button" onClick={() => setSwapTarget(null)} className="p-1.5 rounded-lg hover:bg-slate-100 text-slate-500">
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* صورة اللون المختار */}
              <div className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200">
                {activeColorObj?.color_image || product.image ? (
                  <img
                    src={resolveMediaUrl(activeColorObj?.color_image || product.image)}
                    alt=""
                    className="w-12 h-12 rounded-xl object-cover border border-slate-200 shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-white flex items-center justify-center text-slate-400 border border-slate-200">
                    <Package className="w-5 h-5" />
                  </div>
                )}
                <div>
                  <div className="text-xs font-black text-slate-800">{activeColorObj?.color_name}</div>
                  <div className="text-[11px] font-mono font-bold text-emerald-600" dir="ltr">
                    {formatMoney(product.price)} د.ل
                  </div>
                </div>
              </div>

              {/* الألوان */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-extrabold text-slate-600">اللون:</div>
                <div className="flex flex-wrap gap-1.5">
                  {product.colors.map((c) => {
                    const active = c.color_name === swapColorKey;
                    return (
                      <button
                        key={c.color_name}
                        type="button"
                        onClick={() => {
                          setSwapColorKey(c.color_name);
                          setSwapVariantId(null);
                        }}
                        className={`px-2.5 py-1.5 rounded-xl border text-xs font-bold transition-all ${
                          active
                            ? 'bg-[#800000]/10 border-[#800000] text-[#800000]'
                            : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {c.color_name}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* المقاسات مع المخزون */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-extrabold text-slate-600">المقاس (المتوفر في المخزون):</div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(activeColorObj?.variants || []).map((v) => {
                    const avail = Number(v.quantity_available || 0);
                    const disabled = avail <= 0;
                    const active = Number(swapVariantId) === Number(v.id);
                    return (
                      <button
                        key={v.id}
                        type="button"
                        disabled={disabled}
                        onClick={() => setSwapVariantId(v.id)}
                        className={`p-2 rounded-xl border text-center transition-all ${
                          disabled
                            ? 'opacity-40 cursor-not-allowed bg-slate-50 border-slate-200'
                            : active
                            ? 'bg-[#800000] text-white border-[#800000] shadow-sm'
                            : 'bg-white border-slate-200 hover:border-[#800000]/50'
                        }`}
                      >
                        <div className="text-xs font-black">{v.size_name}</div>
                        <div className={`text-[10px] font-bold ${active ? 'text-white/80' : disabled ? 'text-rose-500' : 'text-emerald-600'}`}>
                          {disabled ? 'نفد' : `متاح: ${avail}`}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <button
                type="button"
                disabled={!swapVariantId}
                onClick={confirmInlineSwap}
                className="w-full h-10 rounded-xl bg-[#800000] hover:bg-[#660000] text-white text-xs font-black disabled:opacity-40"
              >
                اعتماد البديل في العمود الثاني
              </button>
            </div>
          </div>
        );
      })()}

      {/* ===================== نافذة اختيار منتج بديل آخر (+ في العمود الثاني) ===================== */}
      {pickerRowItem && (
        <div
          className="fixed inset-0 z-[130] bg-slate-900/50 backdrop-blur-[1px] flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setPickerRowItem(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl w-full sm:max-w-lg max-h-[86vh] flex flex-col overflow-hidden"
          >
            {/* هيدر المنتقي */}
            <div className="px-4 py-3 bg-slate-50 border-b border-slate-100 flex items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-black text-slate-900">
                  {pickerRowItem.__extra ? 'إضافة منتج جديد للطلبية' : 'اختيار المنتج البديل من المخزون'}
                </h4>
                <p className="text-[11px] font-bold text-slate-500">
                  {pickerRowItem.__extra
                    ? 'يُحجز من المخزون عند التأكيد ويُضاف سعره للإجمالي'
                    : `بدلاً عن: ${pickerRowItem.product_name}`}
                </p>
              </div>
              <button type="button" onClick={() => setPickerRowItem(null)} className="p-1.5 rounded-lg hover:bg-slate-200/70 text-slate-500">
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* شريط البحث بالاسم أو الكود فقط — التفاصيل مخفية افتراضياً وتُفتح بالضغط على المنتج */}
            <div className="p-3 border-b border-slate-100 bg-white">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  autoFocus
                  data-testid="picker-search"
                  placeholder="ابحث بكود المنتج أو اسمه..."
                  className="w-full h-10 pr-9 pl-3 rounded-xl bg-slate-50 border border-slate-200 text-xs font-bold outline-none focus:ring-2 focus:ring-[#800000]/20"
                />
              </div>
            </div>

            {/* قائمة المنتجات (مخفية التفاصيل افتراضياً — تفتح عند الضغط على المنتج) */}
            <div className="p-3 overflow-y-auto space-y-2">
              {productsCatalog.length === 0 ? (
                <div className="py-10 text-center text-xs font-bold text-slate-400 space-y-2">
                  <div>تعذّر تحميل منتجات المخزون</div>
                  <button
                    type="button"
                    onClick={ensureProductsLoaded}
                    className="px-3 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                  >
                    إعادة المحاولة
                  </button>
                </div>
              ) : filteredPickerProducts.length === 0 ? (
                <div className="py-10 text-center text-xs font-bold text-slate-400">
                  لا توجد منتجات مطابقة لـ "{pickerSearch}"
                </div>
              ) : (
                filteredPickerProducts.map((prod) => {
                  // عند البحث تُفتح النتائج القليلة تلقائياً لاختيار المقاس مباشرة
                  const autoOpen = pickerSearch.trim() !== '' && filteredPickerProducts.length <= 3;
                  const isExpanded = expandedProdIds[prod.id] ?? autoOpen;
                  const totalAvail = (prod.colors || []).reduce(
                    (s, c) => s + (c.variants || []).reduce((vs, v) => vs + Number(v.quantity_available || 0), 0),
                    0
                  );

                  return (
                    <div key={prod.id} className="border border-slate-200 rounded-xl overflow-hidden bg-white">
                      <div
                        onClick={() =>
                          setExpandedProdIds((prev) => ({ ...prev, [prod.id]: !isExpanded }))
                        }
                        className="p-2.5 flex items-center justify-between gap-2 bg-slate-50/70 cursor-pointer hover:bg-slate-100/80 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          {prod.image ? (
                            <img src={resolveMediaUrl(prod.image)} alt="" className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0" />
                          ) : (
                            <div className="w-10 h-10 rounded-lg bg-white flex items-center justify-center text-slate-400 border border-slate-200 shrink-0">
                              <Package className="w-4 h-4" />
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-black text-slate-900 truncate">{prod.name}</div>
                            <div className="text-[10px] font-mono font-bold text-slate-500">
                              {prod.code || `#${prod.id}`} • المتاح: {totalAvail}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono tabular-nums text-xs font-black text-emerald-600" dir="ltr">
                            {formatMoney(prod.price)} د.ل
                          </span>
                          {isExpanded ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                        </div>
                      </div>

                      {isExpanded && (
                        <div className="p-2.5 space-y-2 divide-y divide-slate-100">
                          {(prod.colors || []).map((col) => (
                            <div key={col.color_name} className="pt-2 first:pt-0 flex items-center justify-between gap-2 flex-wrap">
                              <div className="flex items-center gap-2">
                                {col.color_image && (
                                  <img
                                    src={resolveMediaUrl(col.color_image)}
                                    alt=""
                                    className="w-7 h-7 rounded-md object-cover border border-slate-200"
                                  />
                                )}
                                <span className="text-xs font-bold text-slate-700">{col.color_name}</span>
                              </div>
                              <div className="flex flex-wrap gap-1">
                                {(col.variants || []).map((v) => {
                                  const avail = Number(v.quantity_available || 0);
                                  return avail > 0 ? (
                                    <button
                                      key={v.id}
                                      type="button"
                                      onClick={() => pickReplacementVariant(prod, col, v)}
                                      className="px-2.5 py-1 rounded-lg text-[11px] font-bold border border-slate-200 bg-white hover:bg-[#800000] hover:text-white hover:border-[#800000] transition-colors"
                                    >
                                      {v.size_name} <span className="opacity-75">({avail})</span>
                                    </button>
                                  ) : (
                                    <span
                                      key={v.id}
                                      className="px-2 py-1 rounded-lg text-[10px] font-bold text-slate-400 bg-slate-50 border border-slate-100"
                                    >
                                      {v.size_name} نفد
                                    </span>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
