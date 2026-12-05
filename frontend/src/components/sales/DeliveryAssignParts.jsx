import React from 'react';
import { Loader2, Zap } from 'lucide-react';
import DestinationPicker from './DestinationPicker';

const initials = (name = '') =>
  name.trim().split(/\s+/).slice(0, 2).map(w => w[0]).join(' ');

/**
 * قائمة سائقين مضغوطة: سطر لكل سائق (الأحرف الأولى + الاسم + عدد الطلبيات النشطة).
 * excludeId: لإخفاء السائق الحالي عند تغيير السائق.
 */
export function DriverPickList({ drivers = [], selectedId, onSelect, excludeId = null }) {
  const list = drivers.filter(d => String(d.id) !== String(excludeId ?? ''));

  if (list.length === 0) {
    return (
      <p className="text-[11px] text-amber-700 bg-amber-50 rounded-lg px-2 py-1.5">
        لا يوجد موظفو توصيل آخرون — أضف موظفاً برتبة «موظف توصيل» من صفحة الموظفين.
      </p>
    );
  }

  return (
    <div className="space-y-1" role="radiogroup" aria-label="اختر السائق" data-testid="driver-pick-list">
      <p className="text-[11px] text-slate-400">اختر السائق</p>
      <div className="max-h-44 overflow-y-auto space-y-1 pl-0.5">
        {list.map(d => {
          const active = String(d.id) === String(selectedId);
          return (
            <button
              key={d.id}
              type="button"
              role="radio"
              aria-checked={active}
              onClick={() => onSelect(d)}
              className={`w-full flex items-center gap-2 px-2 py-1.5 rounded-lg border text-right transition-colors ${
                active
                  ? 'border-[#800000]/60 bg-[#800000]/5'
                  : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <span className={`h-6 w-6 shrink-0 rounded-full text-[10px] flex items-center justify-center ${
                active ? 'bg-[#800000] text-white' : 'bg-slate-100 text-slate-500'
              }`}>
                {initials(d.name)}
              </span>
              <span className="flex-1 min-w-0 text-xs text-slate-800 truncate">{d.name}</span>
              <span className="text-[10px] text-slate-400 shrink-0">{d.active_orders_count ?? 0} نشطة</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** نموذج درب السبيل المضغوط: الوجهة + نوع المندوب + زر الإرسال. */
export function DarbShipmentForm({
  citiesAreas, city, area, onDestinationChange, loading,
  gender, onGenderChange, onSubmit, submitting, submitLabel = 'إرسال لدرب السبيل', footnote = null,
}) {
  return (
    <div className="space-y-2.5">
      <DestinationPicker
        citiesAreas={citiesAreas}
        city={city}
        area={area}
        onChange={onDestinationChange}
        loading={loading}
        accent="amber"
        label="منطقة الشحن لدى درب السبيل"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-slate-400">نوع المندوب</span>
        <div className="grid grid-cols-2 gap-1 w-40">
          {['رجالي', 'نسائي'].map(g => (
            <button
              key={g}
              type="button"
              onClick={() => onGenderChange(g)}
              className={`py-1 rounded-lg border text-[11px] transition-colors ${
                gender === g
                  ? 'border-amber-400 bg-amber-50 text-amber-800 font-bold'
                  : 'border-slate-200 text-slate-500 hover:bg-slate-50'
              }`}
            >
              {g}
            </button>
          ))}
        </div>
      </div>
      <button
        type="button"
        onClick={onSubmit}
        disabled={submitting}
        className="w-full bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold py-2 rounded-lg flex items-center justify-center gap-1.5 transition-colors"
      >
        {submitting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
        <span>{submitting ? 'جاري الإرسال...' : submitLabel}</span>
      </button>
      {footnote && <p className="text-[10.5px] text-slate-400 leading-relaxed">{footnote}</p>}
    </div>
  );
}
