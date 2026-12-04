import React from 'react';
import { CheckCircle2, ArrowLeftRight, RotateCcw, Package } from 'lucide-react';
import { mediaUrl as resolveMediaUrl } from '../../utils/media';

function fmt(v) {
  return Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export default function DeliveredOrderSummary({ order }) {
  const allItems = order.items || [];
  const outboundItems = allItems.filter((it) => it.item_direction !== 'inbound_return');
  const inboundItems = allItems.filter((it) => it.item_direction === 'inbound_return');
  const childOrders = (order.child_orders || []).filter(
    (co) => co.status !== 'cancelled' && co.delivery_status !== 'cancelled'
  );

  // تصنيف كل القطع في 3 قوائم بسيطة وواضحة:
  // 1) receivedList: كل ما استلمه واحتفظ به الزبون (من الطلب الأول أو بدائل الاستبدال المستلمة)
  // 2) swappedOutList: القطع التي ردّها الزبون في عملية استبدال
  // 3) returnedList: القطع التي أرجعها الزبون كراجع (عند الباب أو بطلب استرجاع لاحق)
  const receivedList = [];
  const swappedOutList = [];
  const returnedList = [];

  // حساب الكميات التي تم استبدالها أو إرجاعها لاحقاً عبر الطلبات الفرعية غير الملغاة
  const laterSwappedByVariant = {};
  const laterReturnedByVariant = {};

  childOrders.forEach((co) => {
    const isCompleted = co.delivery_status === 'delivered' || co.delivery_status === 'partial_delivery' || co.status === 'delivered';
    const coIn = (co.items || []).filter((i) => i.item_direction === 'inbound_return');
    const coOut = (co.items || []).filter((i) => i.item_direction !== 'inbound_return');

    if (co.order_kind === 'return') {
      coIn.forEach((ci) => {
        const q = Number(ci.quantity || 0);
        laterReturnedByVariant[ci.variant_id] = (laterReturnedByVariant[ci.variant_id] || 0) + q;
        returnedList.push({
          ...ci,
          qty: q,
          tag: `طلب راجع #${co.order_id}`,
        });
      });
    } else if (co.order_kind === 'exchange' || co.order_kind === 'mixed') {
      // القطع البديلة التي استلمها الزبون تُضاف لجدول "المنتجات المستلمة"
      let totalAcceptedOutQty = 0;
      coOut.forEach((coItem) => {
        const delivQty = isCompleted
          ? (coItem.delivered_quantity > 0 || coItem.returned_quantity > 0
              ? Number(coItem.delivered_quantity || 0)
              : Number(coItem.quantity || 0))
          : 0;
        if (delivQty > 0) {
          totalAcceptedOutQty += delivQty;
          receivedList.push({
            ...coItem,
            qty: delivQty,
            tag: `بديل #${co.order_id}`,
          });
        }
      });

      // القطع القديمة: بقدر عدد البدائل تذهب لـ "تم استبدالها"، والزائد (في mixed) يذهب لـ "أرجعها"
      let remainingToPair = coOut.reduce((s, x) => s + Number(x.quantity || 0), 0);
      coIn.forEach((ci) => {
        const q = Number(ci.quantity || 0);
        const swapPart = Math.min(q, remainingToPair);
        const retPart = q - swapPart;
        remainingToPair = Math.max(0, remainingToPair - swapPart);

        if (swapPart > 0) {
          laterSwappedByVariant[ci.variant_id] = (laterSwappedByVariant[ci.variant_id] || 0) + swapPart;
          swappedOutList.push({
            ...ci,
            qty: swapPart,
            tag: `استبدال #${co.order_id}`,
          });
        }
        if (retPart > 0) {
          laterReturnedByVariant[ci.variant_id] = (laterReturnedByVariant[ci.variant_id] || 0) + retPart;
          returnedList.push({
            ...ci,
            qty: retPart,
            tag: `راجع #${co.order_id}`,
          });
        }
      });
    }
  });

  // معالجة قطع الطلب المفتوح نفسه
  outboundItems.forEach((it) => {
    const qty = Number(it.quantity || 0);
    const hasSplit = Number(it.delivered_quantity || 0) > 0 || Number(it.returned_quantity || 0) > 0;
    const deliveredAtDoor = hasSplit ? Number(it.delivered_quantity || 0) : qty;
    const returnedAtDoor = hasSplit ? Number(it.returned_quantity || 0) : 0;

    // طرح الكميات التي أُرجعت أو استُبدلت لاحقاً في طلبات فرعية حتى لا تتكرر في "المستلمة"
    const laterRemoved =
      (laterSwappedByVariant[it.variant_id] || 0) + (laterReturnedByVariant[it.variant_id] || 0);
    const keptQty = Math.max(0, deliveredAtDoor - laterRemoved);

    if (keptQty > 0) {
      receivedList.unshift({
        ...it,
        price: Number(it.price_at_order ?? it.price ?? 0),
        image: it.image_url || it.image,
        qty: keptQty,
        tag: order.order_kind === 'exchange' || order.order_kind === 'mixed' ? 'بديل' : null,
      });
    }
    if (returnedAtDoor > 0) {
      returnedList.push({
        ...it,
        price: Number(it.price_at_order ?? it.price ?? 0),
        image: it.image_url || it.image,
        qty: returnedAtDoor,
        tag: 'راجع عند التوصيل',
      });
    }
  });

  // لو الطلب المفتوح نفسه هو طلب فرعي (راجع/استبدال)
  inboundItems.forEach((it) => {
    const entry = {
      ...it,
      price: Number(it.price_at_order ?? it.price ?? 0),
      image: it.image_url || it.image,
      qty: Number(it.quantity || 0),
      tag: order.parent_order_id ? `من #${order.parent_order_id}` : null,
    };
    if (order.order_kind === 'return') returnedList.push(entry);
    else swappedOutList.push(entry);
  });

  const receivedTotal = receivedList.reduce((s, i) => s + Number(i.qty || 0) * Number(i.price || 0), 0);
  const swappedTotal = swappedOutList.reduce((s, i) => s + Number(i.qty || 0) * Number(i.price || 0), 0);
  const returnedTotal = returnedList.reduce((s, i) => s + Number(i.qty || 0) * Number(i.price || 0), 0);

  const renderSection = ({ title, icon: Icon, items, total, tone, sign = '', strike = false }) => {
    if (!items || items.length === 0) return null;
    const tones = {
      emerald: {
        border: 'border-emerald-200',
        head: 'bg-emerald-50/80 text-emerald-900 border-emerald-100',
        icon: 'text-emerald-600',
        total: 'text-emerald-700',
        tag: 'bg-emerald-100 text-emerald-800',
      },
      blue: {
        border: 'border-blue-200',
        head: 'bg-blue-50/80 text-blue-900 border-blue-100',
        icon: 'text-blue-600',
        total: 'text-blue-700',
        tag: 'bg-blue-100 text-blue-800',
      },
      red: {
        border: 'border-red-200',
        head: 'bg-red-50/80 text-red-900 border-red-100',
        icon: 'text-red-600',
        total: 'text-red-700',
        tag: 'bg-red-100 text-red-700',
      },
    }[tone];

    return (
      <div className={`rounded-xl border ${tones.border} overflow-hidden bg-white`}>
        <div className={`px-3 py-2 border-b ${tones.head} flex items-center justify-between text-xs font-black`}>
          <span className="flex items-center gap-1.5">
            <Icon className={`w-3.5 h-3.5 ${tones.icon}`} />
            {title} ({items.reduce((s, x) => s + Number(x.qty || 0), 0)})
          </span>
          <span className={`font-mono tabular-nums ${tones.total}`} dir="ltr">
            {sign}{fmt(total)} د.ل
          </span>
        </div>

        <table className="w-full text-xs border-collapse">
          <tbody className="divide-y divide-slate-100">
            {items.map((it, idx) => (
              <tr key={idx}>
                <td className="py-2 px-3">
                  <div className="flex items-center gap-2 min-w-0">
                    {it.image ? (
                      <img src={resolveMediaUrl(it.image)} alt="" className="w-8 h-8 rounded-lg object-cover border border-slate-200 shrink-0" />
                    ) : (
                      <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                        <Package className="w-3.5 h-3.5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className={`font-bold text-slate-900 truncate ${strike ? 'line-through text-slate-500' : ''}`}>
                          {it.product_name}
                        </span>
                        {it.tag && (
                          <span className={`text-[9px] font-black px-1.5 py-0.5 rounded-full ${tones.tag}`}>
                            {it.tag}
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] font-bold text-slate-500">
                        {[it.size, it.color_name].filter(Boolean).join(' . ')}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="py-2 px-2 text-center font-mono font-bold text-slate-600 shrink-0">
                  ×{it.qty}
                </td>
                <td className={`py-2 px-3 text-left font-mono font-black shrink-0 ${tones.total}`} dir="ltr">
                  {sign}{fmt(Number(it.qty || 0) * Number(it.price || 0))} د.ل
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  };

  return (
    <div className="space-y-2.5">
      {/* 1. كل المنتجات التي استلمها الزبون (الأولية + البدائل) */}
      {renderSection({
        title: 'المنتجات التي استلمها الزبون',
        icon: CheckCircle2,
        items: receivedList,
        total: receivedTotal,
        tone: 'emerald',
      })}

      {/* 2. المنتجات التي ردّها في الاستبدال */}
      {renderSection({
        title: 'المنتجات التي ردّها (استبدال)',
        icon: ArrowLeftRight,
        items: swappedOutList,
        total: swappedTotal,
        tone: 'blue',
        strike: true,
      })}

      {/* 3. المنتجات التي أرجعها (رواجع) */}
      {renderSection({
        title: 'المنتجات التي أرجعها (راجع)',
        icon: RotateCcw,
        items: returnedList,
        total: returnedTotal,
        tone: 'red',
        sign: '-',
        strike: true,
      })}

      {receivedList.length === 0 && swappedOutList.length === 0 && returnedList.length === 0 && (
        <div className="p-4 text-center text-xs font-bold text-slate-400 bg-slate-50 rounded-xl border border-slate-200">
          لا توجد منتجات مسجلة في هذا الطلب
        </div>
      )}

      {/* الفاتورة الكلية الصافية */}
      {(() => {
        const isChildOrder = ['return', 'exchange', 'mixed'].includes(order.order_kind);
        const finalNet = isChildOrder
          ? Number(order.total_price || 0)
          : receivedTotal;
        return (
          <div className={`px-3.5 py-2.5 rounded-xl border flex items-center justify-between text-xs font-black ${
            finalNet < 0
              ? 'bg-red-50/70 border-red-200 text-red-700'
              : 'bg-slate-50 border-slate-200 text-slate-800'
          }`}>
            <span>
              {isChildOrder
                ? finalNet < 0
                  ? 'صافي الفاتورة (يُردّ للزبون):'
                  : finalNet > 0
                  ? 'صافي الفاتورة (يدفع الزبون فرق):'
                  : 'صافي الفاتورة (تبديل متساوي):'
                : 'الفاتورة الكلية (صافي ما دفعه الزبون):'}
            </span>
            <span
              className={`font-mono tabular-nums text-sm ${
                finalNet < 0 ? 'text-red-600' : 'text-[#800000]'
              }`}
              dir="ltr"
            >
              {finalNet < 0 ? `-${fmt(Math.abs(finalNet))}` : fmt(finalNet)} د.ل
            </span>
          </div>
        );
      })()}
    </div>
  );
}
