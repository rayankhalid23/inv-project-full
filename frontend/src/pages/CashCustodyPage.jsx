import React, { useState, useEffect, useCallback } from 'react';
import { toast } from 'react-hot-toast';
import {
  Wallet, CheckCircle2, RefreshCw, Loader2, User,
  ArrowDownLeft, ArrowUpRight, Truck, Check
} from 'lucide-react';
import { orderApi } from '../api/orderApi';

function formatMoney(v) {
  return Number(v || 0).toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
}

export default function CashCustodyPage() {
  const [statusFilter, setStatusFilter] = useState('unsettled');
  const [data, setData] = useState({ summary: {}, drivers: [] });
  const [loading, setLoading] = useState(true);
  const [settlingDriverId, setSettlingDriverId] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await orderApi.getCashCustody({ status_filter: statusFilter });
      setData(res || { summary: {}, drivers: [] });
    } catch (err) {
      toast.error(typeof err === 'string' ? err : 'تعذّر جلب بيانات عهدة النقد');
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSettleDriver = async (driver) => {
    setSettlingDriverId(driver.driver_id);
    try {
      const res = await orderApi.settleCashCustody({ driver_id: driver.driver_id });
      toast.success(res.message || 'تمت تسوية العهدة بنجاح');
      await loadData();
    } catch (err) {
      toast.error(typeof err === 'string' ? err : 'فشل تسوية العهدة');
    } finally {
      setSettlingDriverId(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto pb-10 font-arabic" dir="rtl">
      {/* الهيدر */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 mb-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#800000] to-[#5a0000] text-white flex items-center justify-center shadow-sm">
            <Wallet className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-black text-slate-900">عهدة النقد (موظفو التوصيل)</h1>
            <p className="text-xs font-bold text-slate-500">متابعة وتصفية المبالغ المحصّلة والردود النقدية لكل سائق</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="bg-slate-100 p-1 rounded-xl flex items-center gap-1">
            {[
              { id: 'unsettled', label: 'غير مسوّاة' },
              { id: 'settled', label: 'مسوّاة' },
              { id: 'all', label: 'الكل' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setStatusFilter(t.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${
                  statusFilter === t.id ? 'bg-[#800000] text-white shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={loadData}
            className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600"
            title="تحديث"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-[#800000]' : ''}`} />
          </button>
        </div>
      </div>

      {/* بطاقات الملخص */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <span className="text-xs font-bold text-slate-500">إجمالي العهدة المعلقة</span>
          <div className="text-2xl font-black font-mono tabular-nums text-emerald-600 mt-1" dir="ltr">
            {formatMoney(data.summary?.total_unsettled)} د.ل
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <span className="text-xs font-bold text-slate-500">إجمالي المبالغ المسوّاة</span>
          <div className="text-2xl font-black font-mono tabular-nums text-slate-800 mt-1" dir="ltr">
            {formatMoney(data.summary?.total_settled)} د.ل
          </div>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <span className="text-xs font-bold text-slate-500">عدد السائقين</span>
          <div className="text-2xl font-black font-mono tabular-nums text-[#800000] mt-1">
            {data.summary?.drivers_count || 0}
          </div>
        </div>
      </div>

      {/* قائمة السائقين */}
      {loading ? (
        <div className="bg-white rounded-2xl border border-slate-200 py-16 flex items-center justify-center">
          <Loader2 className="w-7 h-7 animate-spin text-[#800000]" />
        </div>
      ) : (data.drivers || []).length === 0 ? (
        <div className="bg-white rounded-2xl border border-slate-200 py-14 text-center">
          <Truck className="w-10 h-10 text-slate-300 mx-auto mb-2" />
          <p className="text-sm font-black text-slate-700">لا توجد عهد نقدية في هذه القائمة</p>
        </div>
      ) : (
        <div className="space-y-4">
          {data.drivers.map((drv) => (
            <div key={drv.driver_id} className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
              <div className="p-4 bg-slate-50/80 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-full bg-[#800000]/10 text-[#800000] flex items-center justify-center font-black">
                    <User className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-slate-900">{drv.driver_name}</h3>
                    <p className="text-xs text-slate-500 font-mono" dir="ltr">{drv.driver_phone}</p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <div className="text-left">
                    <span className="text-[11px] font-bold text-slate-500 block">صافي غير مسوّى</span>
                    <span
                      className={`text-base font-black font-mono tabular-nums ${
                        drv.unsettled_total < 0 ? 'text-rose-600' : 'text-emerald-600'
                      }`}
                      dir="ltr"
                    >
                      {formatMoney(drv.unsettled_total)} د.ل
                    </span>
                  </div>

                  {drv.unsettled_count > 0 && (
                    <button
                      type="button"
                      disabled={settlingDriverId === drv.driver_id}
                      onClick={() => handleSettleDriver(drv)}
                      className="h-10 px-4 rounded-xl bg-[#800000] hover:bg-[#660000] text-white text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {settlingDriverId === drv.driver_id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      <span>تسوية العهدة ({drv.unsettled_count})</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="divide-y divide-slate-100">
                {drv.payments.map((p) => {
                  const isRefund = p.method === 'cash_refund' || p.amount < 0;
                  return (
                    <div key={p.id} className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          isRefund ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-600'
                        }`}>
                          {isRefund ? <ArrowUpRight className="w-4 h-4" /> : <ArrowDownLeft className="w-4 h-4" />}
                        </div>
                        <div className="min-w-0">
                          <div className="font-black text-slate-800 truncate">
                            طلب #{p.order_id} — {p.customer_name}
                          </div>
                          <div className="text-[11px] text-slate-500 font-bold">
                            {isRefund ? 'رد نقدي للزبون (يُخصم من العهدة)' : 'تحصيل نقدي'}
                            {p.settled_at ? ` • مسوّى بواسطة ${p.settled_by_name || 'الإدارة'}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`font-mono tabular-nums font-black text-sm ${
                            isRefund ? 'text-rose-600' : 'text-emerald-600'
                          }`}
                          dir="ltr"
                        >
                          {p.amount > 0 ? `+${formatMoney(p.amount)}` : formatMoney(p.amount)} د.ل
                        </span>
                        {p.settled_at && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold flex items-center gap-0.5">
                            <Check className="w-3 h-3" /> مسوّى
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
