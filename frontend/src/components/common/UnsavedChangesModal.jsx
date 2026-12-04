import React, { useEffect } from 'react';
import { AlertTriangle, RefreshCw, Save, Trash2, X } from 'lucide-react';

const UnsavedChangesModal = ({
  open,
  saving = false,
  title = 'لديك تعديلات غير محفوظة',
  description = 'لم تقم بحفظ التعديلات التي أجريتها بعد. هل تريد حفظها أم تجاهلها قبل المغادرة؟',
  saveLabel = 'حفظ التعديلات',
  discardLabel = 'تجاهل التعديلات',
  stayLabel = 'البقاء والمتابعة',
  onSave,
  onDiscard,
  onCancel,
}) => {
  useEffect(() => {
    if (!open) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' && !saving) {
        e.preventDefault();
        onCancel?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, saving, onCancel]);

  if (!open) return null;

  return (
    <div
      data-testid="unsaved-changes-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="unsaved-changes-modal-title"
      className="fixed inset-0 z-[300] flex items-center justify-center p-4"
      dir="rtl"
    >
      <div
        data-testid="unsaved-modal-backdrop"
        className="absolute inset-0 bg-slate-900/55 backdrop-blur-[2px] animate-in fade-in duration-150"
        onClick={() => !saving && onCancel?.()}
      />

      <div className="relative bg-white rounded-3xl p-5 sm:p-6 shadow-2xl max-w-sm w-full border border-slate-100 space-y-4 animate-in zoom-in-95 fade-in duration-150">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-600 border border-amber-200/80 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3
                id="unsaved-changes-modal-title"
                className="text-base font-black text-slate-900 leading-snug"
              >
                {title}
              </h3>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                {description}
              </p>
            </div>
          </div>

          <button
            type="button"
            data-testid="unsaved-modal-close-btn"
            aria-label="إغلاق"
            disabled={saving}
            onClick={() => onCancel?.()}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer disabled:opacity-40 shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex flex-col gap-2 pt-1">
          <button
            type="button"
            data-testid="unsaved-modal-save-btn"
            disabled={saving}
            onClick={() => onSave?.()}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-[#800000] hover:bg-[#660000] text-white text-xs sm:text-sm font-black shadow-sm transition cursor-pointer disabled:opacity-50"
          >
            {saving ? (
              <RefreshCw className="w-4 h-4 animate-spin" />
            ) : (
              <Save className="w-4 h-4" />
            )}
            <span>{saving ? 'جاري حفظ التعديلات...' : saveLabel}</span>
          </button>

          <button
            type="button"
            data-testid="unsaved-modal-discard-btn"
            disabled={saving}
            onClick={() => onDiscard?.()}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200/70 text-xs sm:text-sm font-bold transition cursor-pointer disabled:opacity-50"
          >
            <Trash2 className="w-4 h-4" />
            <span>{discardLabel}</span>
          </button>

          <button
            type="button"
            data-testid="unsaved-modal-stay-btn"
            disabled={saving}
            onClick={() => onCancel?.()}
            className="w-full py-2 px-4 rounded-xl text-slate-500 hover:text-slate-800 hover:bg-slate-50 text-xs font-bold transition cursor-pointer disabled:opacity-40"
          >
            {stayLabel}
          </button>
        </div>
      </div>
    </div>
  );
};

export default UnsavedChangesModal;
