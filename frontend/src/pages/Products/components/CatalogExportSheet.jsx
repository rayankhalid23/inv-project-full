import React, { useState } from 'react';
import { Image as ImageIcon, Link2, Download, X, Loader2, Check, ChevronLeft, AlertCircle, Copy, Share2 } from 'lucide-react';
import { catalogApi } from '../../../api/catalogApi';
import { describeApiError } from '../../../utils/netErrors';

const SHARE_BATCH_SIZE = 10;

async function copyText(text) {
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
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '0';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return Boolean(ok);
  } catch {
    return false;
  }
}

async function fetchImageFiles(urls, startIdx = 0) {
  const files = [];
  for (let i = 0; i < urls.length; i++) {
    const resp = await fetch(urls[i]);
    if (!resp.ok) throw new Error('تعذر تحميل صورة الصفحة');
    const blob = await resp.blob();
    const pageNo = String(startIdx + i + 1).padStart(2, '0');
    files.push(new File([blob], `BELLAGIO_${pageNo}.jpg`, { type: 'image/jpeg' }));
  }
  return files;
}

function downloadFiles(files) {
  files.forEach((file) => {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  });
}

export default function CatalogExportSheet({ isOpen, onClose, filters = {}, onSuccess }) {
  const [compact, setCompact] = useState(false);
  const [busyAction, setBusyAction] = useState(null); // 'images' | 'link' | 'pdf' | 'batch-N'
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedUrl, setCopiedUrl] = useState('');
  const [copiedOk, setCopiedOk] = useState(false);
  const [imagePages, setImagePages] = useState([]);
  const [sentBatches, setSentBatches] = useState({});

  if (!isOpen) return null;

  const resetResults = () => {
    setErrorMsg('');
    setCopiedUrl('');
    setCopiedOk(false);
    setImagePages([]);
    setSentBatches({});
  };

  const handleModeChange = (nextCompact) => {
    if (busyAction) return;
    setCompact(nextCompact);
    resetResults();
  };

  const shareBatch = async (urls, batchIndex) => {
    const startIdx = batchIndex * SHARE_BATCH_SIZE;
    setBusyAction(`batch-${batchIndex}`);
    setErrorMsg('');
    try {
      const files = await fetchImageFiles(urls, startIdx);
      if (navigator.share && navigator.canShare && navigator.canShare({ files })) {
        await navigator.share({ files, title: 'كتالوج بيلاجو' });
        setSentBatches((prev) => ({ ...prev, [batchIndex]: true }));
        onSuccess?.('تمت المشاركة بنجاح');
      } else {
        downloadFiles(files);
        setSentBatches((prev) => ({ ...prev, [batchIndex]: true }));
        onSuccess?.(`تم حفظ ${files.length} صور على الجهاز`);
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setErrorMsg(describeApiError(err, 'تعذرت مشاركة الصور'));
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleShareImages = async () => {
    if (busyAction) return;
    setBusyAction('images');
    setErrorMsg('');
    setCopiedUrl('');
    try {
      const res = await catalogApi.exportProductsImages({ ...filters, compact });
      const pages = Array.isArray(res?.pages) ? res.pages : [];
      if (!pages.length) {
        setErrorMsg('لا توجد صور متاحة للمشاركة');
        return;
      }
      if (pages.length <= SHARE_BATCH_SIZE) {
        const files = await fetchImageFiles(pages, 0);
        if (navigator.share && navigator.canShare && navigator.canShare({ files })) {
          await navigator.share({ files, title: 'كتالوج بيلاجو' });
          onSuccess?.('تمت المشاركة بنجاح');
          onClose();
        } else {
          downloadFiles(files);
          onSuccess?.(`تم حفظ ${files.length} صور على الجهاز`);
          onClose();
        }
      } else {
        // أكثر من 10 صور — نعرض دفعات بحد 10 صور (حد Meta / إنستغرام / واتساب)
        setImagePages(pages);
        setSentBatches({});
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        setErrorMsg(describeApiError(err, 'تعذر تجهيز صور الكتالوج'));
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleCopyPdfLink = async () => {
    if (busyAction) return;
    setBusyAction('link');
    setErrorMsg('');
    setImagePages([]);
    setCopiedOk(false);
    try {
      const res = await catalogApi.exportProductsPdfLink({ ...filters, compact });
      const fullUrl = res?.url?.startsWith('http')
        ? res.url
        : `${window.location.origin}${res?.url || ''}`;
      setCopiedUrl(fullUrl);
      const ok = await copyText(fullUrl);
      setCopiedOk(ok);
      if (ok) {
        onSuccess?.('تم نسخ رابط الكتالوج');
      }
    } catch (err) {
      setErrorMsg(describeApiError(err, 'تعذر إنشاء رابط PDF'));
    } finally {
      setBusyAction(null);
    }
  };

  const handleManualCopy = async () => {
    if (!copiedUrl) return;
    const ok = await copyText(copiedUrl);
    setCopiedOk(ok);
    if (ok) {
      onSuccess?.('تم نسخ رابط الكتالوج');
    } else {
      setErrorMsg('تعذر النسخ التلقائي — انسخ الرابط يدوياً');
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

  const batches = [];
  for (let i = 0; i < imagePages.length; i += SHARE_BATCH_SIZE) {
    batches.push(imagePages.slice(i, i + SHARE_BATCH_SIZE));
  }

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

        {/* شريط الرابط الجاهز مع زر نسخ فوري (يعمل 100% على هواتف آيفون وأندرويد) */}
        {copiedUrl && (
          <div className="mx-4 mt-3 p-3 rounded-xl bg-emerald-50 border border-emerald-100 space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs font-bold text-emerald-800">
              <span className="flex items-center gap-1.5">
                {copiedOk ? <Check size={14} /> : <Link2 size={14} />}
                {copiedOk ? 'تم نسخ الرابط' : 'الرابط جاهز — اضغط نسخ'}
              </span>
              <a
                href={copiedUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-black text-emerald-900"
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
                className="flex-1 min-w-0 px-2.5 py-1.5 text-[11px] font-mono bg-white border border-emerald-200 rounded-lg text-slate-700 outline-none"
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
                  className="p-1.5 rounded-lg bg-white border border-emerald-200 text-emerald-800 shrink-0 active:scale-95 transition-transform cursor-pointer"
                >
                  <Share2 size={14} />
                </button>
              )}
            </div>
          </div>
        )}

        {/* الصفوف الثلاثة النظيفة (الخيار الثالث) */}
        <div className="divide-y divide-slate-100">
          <button
            type="button"
            onClick={handleShareImages}
            disabled={Boolean(busyAction)}
            className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-slate-50 active:bg-slate-100 transition-colors cursor-pointer disabled:opacity-60"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#800000] text-white flex items-center justify-center shrink-0">
                {busyAction === 'images' ? <Loader2 size={16} className="animate-spin" /> : <ImageIcon size={16} />}
              </div>
              <span className="font-bold text-sm text-slate-800">مشاركة كصور</span>
            </div>
            <ChevronLeft size={16} className="text-slate-400" />
          </button>

          <button
            type="button"
            onClick={handleCopyPdfLink}
            disabled={Boolean(busyAction)}
            className="w-full px-4 py-3.5 flex items-center justify-between hover:bg-slate-50 active:bg-slate-100 transition-colors cursor-pointer disabled:opacity-60"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-[#80000012] text-[#800000] flex items-center justify-center shrink-0">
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
              <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center shrink-0">
                {busyAction === 'pdf' ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
              </div>
              <span className="font-semibold text-sm text-slate-500">تنزيل PDF</span>
            </div>
            <ChevronLeft size={16} className="text-slate-400" />
          </button>
        </div>

        {/* دفعات الصور التلقائية إذا تجاوزت 10 صور */}
        {batches.length > 1 && (
          <div className="px-4 py-3 bg-slate-50 border-t border-slate-100 space-y-2">
            <div className="text-xs font-bold text-slate-600">
              {imagePages.length} صورة — اختر الدفعة للمشاركة:
            </div>
            <div className="grid grid-cols-2 gap-2">
              {batches.map((batchUrls, idx) => {
                const from = idx * SHARE_BATCH_SIZE + 1;
                const to = from + batchUrls.length - 1;
                const isDone = Boolean(sentBatches[idx]);
                const isBusy = busyAction === `batch-${idx}`;
                return (
                  <button
                    key={idx}
                    type="button"
                    disabled={Boolean(busyAction)}
                    onClick={() => shareBatch(batchUrls, idx)}
                    className={`py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      isDone
                        ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                        : 'bg-[#800000] text-white hover:bg-[#660000]'
                    }`}
                  >
                    {isBusy ? (
                      <Loader2 size={13} className="animate-spin" />
                    ) : isDone ? (
                      <Check size={13} />
                    ) : null}
                    <span>{`صور ${from}–${to}`}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
