import React, { useState, useEffect, useRef } from 'react';
import { Link2, Download, X, Loader2, Check, ChevronLeft, AlertCircle, Copy, Share2 } from 'lucide-react';
import { catalogApi } from '../../../api/catalogApi';
import { describeApiError } from '../../../utils/netErrors';

/**
 * نسخ نص للحافظة بطريقة متوافقة مع iOS Safari (PWA) وأندرويد والكمبيوتر.
 */
async function copyText(text) {
  if (!text) return false;
  if (navigator?.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fallback below
    }
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('aria-hidden', 'true');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '0';
    ta.style.width = '1px';
    ta.style.height = '1px';
    ta.style.padding = '0';
    ta.style.border = 'none';
    ta.style.outline = 'none';
    ta.style.boxShadow = 'none';
    ta.style.background = 'transparent';
    ta.style.fontSize = '16px'; // يمنع تكبير الشاشة تلقائياً على iOS
    ta.contentEditable = 'true';
    ta.readOnly = false;
    document.body.appendChild(ta);

    ta.focus();
    const range = document.createRange();
    range.selectNodeContents(ta);
    const selection = window.getSelection();
    if (selection) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
    ta.setSelectionRange(0, text.length);

    const ok = document.execCommand('copy');
    if (selection) {
      selection.removeAllRanges();
    }
    document.body.removeChild(ta);
    return Boolean(ok);
  } catch {
    return false;
  }
}

export default function CatalogExportSheet({ isOpen, onClose, filters = {}, onSuccess }) {
  const [compact, setCompact] = useState(false);
  const [busyAction, setBusyAction] = useState(null); // 'link' | 'pdf'
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedUrl, setCopiedUrl] = useState('');
  const [copiedOk, setCopiedOk] = useState(false);
  const requestSeqRef = useRef(0);

  // تصفير أي رابط سابق أو خطأ فور فتح النافذة أو تغيّر الفلاتر
  useEffect(() => {
    if (isOpen) {
      requestSeqRef.current += 1;
      setErrorMsg('');
      setCopiedUrl('');
      setCopiedOk(false);
      setBusyAction(null);
    }
  }, [isOpen, filters]);

  if (!isOpen) return null;

  const handleModeChange = (nextCompact) => {
    if (busyAction) return;
    setCompact(nextCompact);
    setErrorMsg('');
    setCopiedUrl('');
    setCopiedOk(false);
  };

  const handleCopyPdfLink = async () => {
    if (busyAction) return;
    const mySeq = ++requestSeqRef.current;
    setBusyAction('link');
    setErrorMsg('');
    setCopiedUrl('');
    setCopiedOk(false);

    // نبدأ طلب توليد الرابط كـ Promise لنمرّره مباشرة لـ ClipboardItem داخل نقرة المستخدم
    // حتى لا تنتهي صلاحية النقرة (User Gesture) على iOS Safari أثناء انتظار الخادم.
    const urlPromise = catalogApi
      .exportProductsPdfLink({ ...filters, compact })
      .then((res) => {
        const raw = res?.url || '';
        return raw.startsWith('http') ? raw : `${window.location.origin}${raw}`;
      });

    // 1) محاولة النسخ المتزامن عبر ClipboardItem + Promise (مدعوم في iOS Safari 13.1+ وChrome/Edge)
    let clipboardPromise = null;
    if (
      typeof navigator !== 'undefined' &&
      navigator?.clipboard?.write &&
      typeof ClipboardItem !== 'undefined'
    ) {
      try {
        const item = new ClipboardItem({
          'text/plain': urlPromise.then((u) => new Blob([u], { type: 'text/plain' })),
        });
        clipboardPromise = navigator.clipboard
          .write([item])
          .then(() => true)
          .catch(() => false);
      } catch {
        clipboardPromise = null;
      }
    }

    try {
      const fullUrl = await urlPromise;
      if (mySeq !== requestSeqRef.current) return;
      setCopiedUrl(fullUrl);

      let ok = false;
      if (clipboardPromise) {
        ok = await clipboardPromise;
      }
      if (!ok) {
        ok = await copyText(fullUrl);
      }

      if (mySeq !== requestSeqRef.current) return;
      setCopiedOk(ok);
      if (ok) {
        onSuccess?.('تم نسخ رابط الكتالوج الجديد');
      }
    } catch (err) {
      if (mySeq !== requestSeqRef.current) return;
      setErrorMsg(describeApiError(err, 'تعذر إنشاء رابط PDF'));
    } finally {
      if (mySeq === requestSeqRef.current) {
        setBusyAction(null);
      }
    }
  };

  const handleManualCopy = async () => {
    if (!copiedUrl) return;
    const ok = await copyText(copiedUrl);
    setCopiedOk(ok);
    if (ok) {
      setErrorMsg('');
      onSuccess?.('تم نسخ رابط الكتالوج الجديد');
    } else {
      setErrorMsg('تعذر النسخ التلقائي — اضغط مطوّلاً على الرابط أعلاه وانسخه');
    }
  };

  const handleSharePdfLink = async () => {
    if (!copiedUrl) return;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'كتالوج بيلاجو', url: copiedUrl });
        onSuccess?.('تمت مشاركة الرابط');
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    await handleManualCopy();
  };

  const handleDownloadPdf = async () => {
    if (busyAction) return;
    setBusyAction('pdf');
    setErrorMsg('');
    try {
      await catalogApi.exportProductsPdf({ ...filters, compact });
      onSuccess?.('تم تنزيل ملف PDF بنجاح');
      onClose();
    } catch (err) {
      setErrorMsg(describeApiError(err, 'تعذر تنزيل ملف PDF'));
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
      onClick={() => !busyAction && onClose()}
    >
      <div
        dir="rtl"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[360px] rounded-2xl bg-white border border-slate-100 shadow-2xl overflow-hidden animate-in zoom-in-95 duration-200"
      >
        {/* الترويسة: العنوان + تبديل عادي / خفيف + إغلاق */}
        <div className="px-4 py-3.5 flex items-center justify-between gap-2 border-b border-slate-100">
          <span className="font-black text-sm text-slate-800">تصدير الكتالوج</span>
          <div className="flex items-center gap-2">
            <div className="inline-flex p-0.5 rounded-lg bg-slate-100 text-xs font-bold">
              <button
                type="button"
                onClick={() => handleModeChange(false)}
                disabled={Boolean(busyAction)}
                className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                  !compact ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500'
                }`}
              >
                عادي
              </button>
              <button
                type="button"
                onClick={() => handleModeChange(true)}
                disabled={Boolean(busyAction)}
                className={`px-2.5 py-1 rounded-md transition-all cursor-pointer ${
                  compact ? 'bg-white text-[#800000] shadow-sm' : 'text-slate-500'
                }`}
              >
                خفيف
              </button>
            </div>
            <button
              type="button"
              onClick={() => !busyAction && onClose()}
              aria-label="إغلاق"
              className="p-1.5 rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition-colors cursor-pointer"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        {/* رسالة الخطأ إن وجدت */}
        {errorMsg && (
          <div className="mx-4 mt-3 p-3 rounded-xl bg-red-50 border border-red-100 text-red-700 text-xs font-bold flex items-start gap-2">
            <AlertCircle size={15} className="shrink-0 mt-0.5" />
            <span className="whitespace-pre-line leading-relaxed max-h-36 overflow-y-auto">{errorMsg}</span>
          </div>
        )}

        {/* شريط الرابط الجاهز مع تمييز واضح بين النسخ الناجح وضرورة الضغط على زر نسخ */}
        {copiedUrl && (
          <div
            className={`mx-4 mt-3 p-3 rounded-xl border space-y-2 ${
              copiedOk
                ? 'bg-emerald-50 border-emerald-200'
                : 'bg-amber-50 border-amber-300'
            }`}
          >
            <div
              className={`flex items-center justify-between gap-2 text-xs font-bold ${
                copiedOk ? 'text-emerald-800' : 'text-amber-900'
              }`}
            >
              <span className="flex items-center gap-1.5">
                {copiedOk ? <Check size={14} /> : <AlertCircle size={14} />}
                {copiedOk
                  ? 'تم نسخ الرابط الجديد بنجاح'
                  : 'الرابط الجديد جاهز — اضغط زر (نسخ) الآن'}
              </span>
              <a
                href={copiedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`underline font-black ${
                  copiedOk ? 'text-emerald-900' : 'text-amber-950'
                }`}
              >
                فتح
              </a>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                readOnly
                dir="ltr"
                value={copiedUrl}
                onFocus={(e) => e.target.select()}
                className={`flex-1 min-w-0 px-2.5 py-1.5 text-[11px] font-mono bg-white border rounded-lg text-slate-700 outline-none ${
                  copiedOk ? 'border-emerald-200' : 'border-amber-300'
                }`}
              />
              <button
                type="button"
                onClick={handleManualCopy}
                className="px-3 py-1.5 rounded-lg bg-[#800000] text-white text-xs font-bold flex items-center gap-1 shrink-0 active:scale-95 transition-transform cursor-pointer"
              >
                <Copy size={12} />
                <span>نسخ</span>
              </button>
              {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
                <button
                  type="button"
                  onClick={handleSharePdfLink}
                  aria-label="مشاركة الرابط"
                  className="p-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 shrink-0 active:scale-95 transition-transform cursor-pointer"
                >
                  <Share2 size={14} />
                </button>
              )}
            </div>
          </div>
        )}

        {/* خياران نظيفان فقط: نسخ رابط PDF + تنزيل PDF */}
        <div className="divide-y divide-slate-100">
          <button
            type="button"
            onClick={handleCopyPdfLink}
            disabled={Boolean(busyAction)}
            className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-slate-50 active:bg-slate-100 transition-colors cursor-pointer disabled:opacity-60"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#800000] text-white flex items-center justify-center shrink-0">
                {busyAction === 'link' ? <Loader2 size={16} className="animate-spin" /> : <Link2 size={16} />}
              </div>
              <span className="font-bold text-sm text-slate-800">نسخ رابط PDF</span>
            </div>
            <ChevronLeft size={16} className="text-slate-400" />
          </button>

          <button
            type="button"
            onClick={handleDownloadPdf}
            disabled={Boolean(busyAction)}
            className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-slate-50 active:bg-slate-100 transition-colors cursor-pointer disabled:opacity-60"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                {busyAction === 'pdf' ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
              </div>
              <span className="font-semibold text-sm text-slate-600">تنزيل PDF</span>
            </div>
            <ChevronLeft size={16} className="text-slate-400" />
          </button>
        </div>
      </div>
    </div>
  );
}
