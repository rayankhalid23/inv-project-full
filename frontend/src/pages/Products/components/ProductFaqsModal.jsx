import React, { useState, useEffect } from 'react';
import {
  X,
  HelpCircle,
  Plus,
  Trash2,
  Loader2,
  Check,
  AlertCircle,
  Edit2,
  ChevronUp,
  ChevronDown,
  Package,
} from 'lucide-react';
import { catalogApi } from '../../../api/catalogApi';
import { mediaUrl, onImageError } from '../../../utils/media';

const createFaqId = () => `faq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

const ProductFaqsModal = ({ open, onClose, product, onSaved }) => {
  const [faqs, setFaqs] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');
  const [editingId, setEditingId] = useState(null);

  useEffect(() => {
    if (!open || !product?.id) return;
    let active = true;
    setLoading(true);
    setError('');
    setQuestion('');
    setAnswer('');
    setEditingId(null);

    catalogApi
      .getProductFaqs(product.id)
      .then((res) => {
        if (!active) return;
        setFaqs(Array.isArray(res?.faqs) ? res.faqs : []);
      })
      .catch((err) => {
        if (!active) return;
        setError(err?.response?.data?.detail || 'تعذر تحميل أبرز الأسئلة الخاصة بالمنتج.');
        setFaqs([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, product?.id]);

  if (!open || !product) return null;

  const handleAddOrUpdateItem = (e) => {
    e.preventDefault();
    const cleanQ = question.trim();
    const cleanA = answer.trim();
    if (!cleanQ || !cleanA) {
      setError('يرجى كتابة السؤال والإجابة معاً قبل الإضافة.');
      return;
    }
    setError('');
    if (editingId) {
      setFaqs((prev) =>
        prev.map((item) =>
          item.id === editingId ? { ...item, question: cleanQ, answer: cleanA } : item
        )
      );
      setEditingId(null);
    } else {
      setFaqs((prev) => [...prev, { id: createFaqId(), question: cleanQ, answer: cleanA }]);
    }
    setQuestion('');
    setAnswer('');
  };

  const handleStartEdit = (item) => {
    setEditingId(item.id);
    setQuestion(item.question);
    setAnswer(item.answer);
    setError('');
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setQuestion('');
    setAnswer('');
    setError('');
  };

  const handleRemove = (id) => {
    setFaqs((prev) => prev.filter((item) => item.id !== id));
    if (editingId === id) {
      handleCancelEdit();
    }
  };

  const handleMove = (index, delta) => {
    setFaqs((prev) => {
      const target = index + delta;
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      const [moved] = next.splice(index, 1);
      next.splice(target, 0, moved);
      return next;
    });
  };

  const handleSave = async () => {
    // إذا كان التاجر كتب سؤالاً وجواباً في الحقول ولم يضغط "إضافة للقائمة" بعد، ندرجه تلقائياً قبل الحفظ
    let listToSave = [...faqs];
    const cleanQ = question.trim();
    const cleanA = answer.trim();
    if (cleanQ && cleanA) {
      if (editingId) {
        listToSave = listToSave.map((item) =>
          item.id === editingId ? { ...item, question: cleanQ, answer: cleanA } : item
        );
      } else {
        listToSave.push({ id: createFaqId(), question: cleanQ, answer: cleanA });
      }
      setFaqs(listToSave);
      setQuestion('');
      setAnswer('');
      setEditingId(null);
    } else if ((cleanQ && !cleanA) || (!cleanQ && cleanA)) {
      setError('يرجى إكمال كل من السؤال والإجابة أو تفريغ الحقل غير المكتمل.');
      return;
    }

    setSaving(true);
    setError('');
    try {
      const res = await catalogApi.updateProductFaqs(product.id, listToSave);
      const savedFaqs = Array.isArray(res?.faqs) ? res.faqs : listToSave;
      if (onSaved) onSaved(savedFaqs);
      onClose();
    } catch (err) {
      setError(err?.response?.data?.detail || 'تعذر حفظ أبرز الأسئلة، حاول مجدداً.');
    } finally {
      setSaving(false);
    }
  };

  const imgSrc = mediaUrl(product.main_image);

  return (
    <div
      data-testid="product-faqs-modal"
      dir="rtl"
      className="fixed inset-0 z-[10002] flex items-end sm:items-center justify-center sm:p-4 font-arabic"
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="absolute inset-0 bg-slate-900/50 backdrop-blur-xs"
        onClick={() => !saving && onClose()}
      />

      <div className="relative w-full sm:max-w-xl bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-100 flex flex-col max-h-[90dvh] overflow-hidden animate-in zoom-in-95 duration-200">
        {/* الرأس */}
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3 bg-slate-50/70 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {product.main_image ? (
              <img
                src={imgSrc}
                alt={product.name}
                onError={onImageError}
                className="w-11 h-11 rounded-xl object-cover border border-slate-200 bg-white shrink-0"
              />
            ) : (
              <div className="w-11 h-11 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                <Package size={18} />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <HelpCircle size={16} className="text-[#800000] shrink-0" />
                <h3 className="text-sm sm:text-base font-black text-slate-800 truncate">
                  أبرز الأسئلة
                </h3>
                <span className="px-2 py-0.5 rounded-full bg-[#800000]/10 text-[#800000] text-[11px] font-bold tabular-nums shrink-0">
                  {faqs.length}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 font-semibold truncate mt-0.5">
                {product.name} — تظهر للعميل في تفاصيل المنتج أسفل السياسات
              </p>
            </div>
          </div>

          <button
            type="button"
            aria-label="إغلاق"
            onClick={() => !saving && onClose()}
            className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition cursor-pointer shrink-0"
          >
            <X size={18} />
          </button>
        </div>

        {/* المحتوى */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold flex items-center gap-2">
              <AlertCircle size={15} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* نموذج إضافة / تعديل سؤال وجواب */}
          <form
            onSubmit={handleAddOrUpdateItem}
            className="rounded-2xl border border-slate-200/90 bg-slate-50/70 p-3.5 space-y-2.5"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-black text-slate-700">
                {editingId ? 'تعديل السؤال المحدد' : 'إضافة سؤال وجواب جديد'}
              </span>
              {editingId && (
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  className="text-[11px] font-bold text-slate-500 hover:text-slate-700 cursor-pointer"
                >
                  إلغاء التعديل
                </button>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                السؤال الشائع من العملاء
              </label>
              <input
                type="text"
                data-testid="faq-question-input"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="مثال: هل المقاس يجي مضبوط أم واسع؟"
                maxLength={300}
                className="w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 outline-none focus:border-[#800000]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                الإجابة الواضحة
              </label>
              <textarea
                data-testid="faq-answer-input"
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                placeholder="مثال: المقاس مضبوط تماماً، ننصح باختيار مقاسك المعتاد."
                rows={2}
                maxLength={1500}
                className="w-full rounded-xl border border-slate-200 bg-white p-3 text-xs font-semibold text-slate-800 outline-none focus:border-[#800000] resize-none leading-relaxed"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                data-testid="faq-add-item-btn"
                className="h-9 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer"
              >
                {editingId ? <Check size={14} /> : <Plus size={14} />}
                <span>{editingId ? 'تحديث السؤال' : 'إضافة للقائمة'}</span>
              </button>
            </div>
          </form>

          {/* قائمة الأسئلة المضافة */}
          {loading ? (
            <div className="py-10 flex flex-col items-center justify-center gap-2 text-slate-400">
              <Loader2 size={24} className="animate-spin text-[#800000]" />
              <span className="text-xs font-bold">جاري تحميل الأسئلة...</span>
            </div>
          ) : faqs.length === 0 ? (
            <div className="py-8 px-4 rounded-2xl border border-dashed border-slate-200 text-center space-y-1.5">
              <HelpCircle size={26} className="mx-auto text-slate-300" />
              <p className="text-xs font-bold text-slate-600">
                لا توجد أسئلة مضافة لهذا المنتج بعد
              </p>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                أضف أكثر الأسئلة التي يسألها العملاء حول الخامة أو المقاس أو طريقة الاستخدام لتظهر
                لهم تلقائياً في صفحة المنتج.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5" data-testid="faq-items-list">
              {faqs.map((item, idx) => (
                <div
                  key={item.id || idx}
                  className={`rounded-2xl border p-3.5 transition ${
                    editingId === item.id
                      ? 'border-[#800000] bg-[#800000]/[0.03]'
                      : 'border-slate-200/80 bg-white'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <span className="w-5 h-5 rounded-full bg-[#800000]/10 text-[#800000] text-[10.5px] font-black flex items-center justify-center shrink-0 mt-0.5 tabular-nums">
                        {idx + 1}
                      </span>
                      <div className="min-w-0">
                        <p className="text-xs font-black text-slate-800 leading-snug">
                          {item.question}
                        </p>
                        <p className="text-[11.5px] font-medium text-slate-600 leading-relaxed mt-1 whitespace-pre-line">
                          {item.answer}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        aria-label="تحريك لأعلى"
                        disabled={idx === 0}
                        onClick={() => handleMove(idx, -1)}
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-25 cursor-pointer"
                      >
                        <ChevronUp size={14} />
                      </button>
                      <button
                        type="button"
                        aria-label="تحريك لأسفل"
                        disabled={idx === faqs.length - 1}
                        onClick={() => handleMove(idx, 1)}
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 disabled:opacity-25 cursor-pointer"
                      >
                        <ChevronDown size={14} />
                      </button>
                      <button
                        type="button"
                        aria-label="تعديل"
                        onClick={() => handleStartEdit(item)}
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-amber-600 hover:bg-amber-50 cursor-pointer"
                      >
                        <Edit2 size={13} />
                      </button>
                      <button
                        type="button"
                        aria-label="حذف"
                        onClick={() => handleRemove(item.id)}
                        className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* التذييل */}
        <div className="px-5 py-3.5 border-t border-slate-100 bg-slate-50/70 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="h-10 px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-600 text-xs font-bold transition cursor-pointer"
          >
            إلغاء
          </button>
          <button
            type="button"
            data-testid="faq-save-btn"
            disabled={saving || loading}
            onClick={handleSave}
            className="h-10 px-5 rounded-xl bg-[#800000] hover:bg-[#660000] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm disabled:opacity-50 transition cursor-pointer"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
            <span>حفظ أبرز الأسئلة</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default ProductFaqsModal;
