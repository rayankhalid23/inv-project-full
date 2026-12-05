import React, { useState, useRef, useEffect } from 'react';
import {
  X, ChevronDown, Upload, Plus, Check, ArrowRight, ArrowLeft,
  Palette, RotateCcw, Loader2, AlertCircle, Maximize2, Minimize2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  FONT_CATALOG,
  COLOR_PRESETS,
  THEME_PALETTES,
  DEFAULT_HERO_IMAGE,
  DEFAULT_TRUST_BADGES,
  STEP_LIST,
  LIBYA_CITIES,
  getAutoContrastText,
} from '../data/builderDefaults';
import { EdgeTemplatePicker } from './StoreEdgeDivider';
import { compressImageFile } from '../../../utils/imageCompressor';
import { mediaUrl } from '../../../utils/media';

function resolvePreviewImg(src) {
  if (!src) return DEFAULT_HERO_IMAGE;
  if (/^(https?:|data:|blob:)/.test(src)) return src;
  if (src.startsWith('/store-defaults/')) return src;
  return mediaUrl(src) || DEFAULT_HERO_IMAGE;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.readAsDataURL(file);
  });
}

/**
 * حقل اختيار اللون
 */
function ColorField({ label, value, onChange }) {
  const [open, setOpen] = useState(false);

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full h-11 px-3.5 flex items-center justify-between text-right hover:bg-slate-50 transition cursor-pointer"
      >
        <span className="text-[13px] font-semibold text-slate-700">{label}</span>
        <span className="flex items-center gap-2">
          <span
            className="w-6 h-6 rounded-full border border-slate-300 shadow-2xs"
            style={{ backgroundColor: value }}
          />
          <ChevronDown
            className={`w-4 h-4 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </span>
      </button>

      {open && (
        <div className="p-3 border-t border-slate-100 bg-slate-50/60 space-y-2.5">
          <div className="flex flex-wrap gap-2">
            {COLOR_PRESETS.map((hex) => {
              const selected = (value || '').toLowerCase() === hex.toLowerCase();
              return (
                <button
                  key={hex}
                  type="button"
                  onClick={() => onChange(hex)}
                  className={`w-7 h-7 rounded-full border flex items-center justify-center transition cursor-pointer ${
                    selected ? 'ring-2 ring-slate-900 scale-105 border-white' : 'border-slate-300'
                  }`}
                  style={{ backgroundColor: hex }}
                >
                  {selected && (
                    <Check
                      className={`w-3.5 h-3.5 ${
                        ['#ffffff', '#fffdf9', '#f6f1ea', '#f8fafc', '#f1f5f9', '#faf7f2', '#e2e8f0'].includes(
                          hex.toLowerCase()
                        )
                          ? 'text-slate-900'
                          : 'text-white'
                      }`}
                    />
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-1 border-t border-slate-200/70">
            <span className="text-[11px] text-slate-500" dir="ltr">
              {value}
            </span>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-[12px] font-semibold text-slate-700 cursor-pointer hover:bg-slate-100">
              <Palette className="w-3.5 h-3.5 text-slate-600" />
              <span>لوحة الألوان</span>
              <input
                type="color"
                value={value || '#ffffff'}
                onChange={(e) => onChange(e.target.value)}
                className="sr-only"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * حقل اختيار الخط: المستخدم يجرب الخطوط بحرية ويغلق القائمة متى شاء
 */
function FontField({ value, onChange }) {
  const [open, setOpen] = useState(false);
  const [langFilter, setLangFilter] = useState('ar');
  const currentFont = FONT_CATALOG.find((f) => f.id === value) || FONT_CATALOG[0];
  const filteredFonts = FONT_CATALOG.filter((f) => f.lang === langFilter);

  return (
    <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full h-11 px-3.5 flex items-center justify-between text-right hover:bg-slate-50 transition cursor-pointer"
      >
        <span className="text-[13px] font-semibold text-slate-700">الخط المعتمد</span>
        <span className="flex items-center gap-2">
          <span
            className="text-[13px] font-bold text-slate-900"
            style={{ fontFamily: `"${currentFont.id}", sans-serif` }}
          >
            {currentFont.name}
          </span>
          <ChevronDown
            className={`w-4 h-4 text-slate-400 transition-transform ${open ? 'rotate-180' : ''}`}
          />
        </span>
      </button>

      {open && (
        <div className="p-3 border-t border-slate-100 bg-slate-50/60 space-y-2.5">
          <div className="flex items-center justify-between">
            <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-200/70 flex-1 ml-2">
              <button
                type="button"
                onClick={() => setLangFilter('ar')}
                className={`py-1 rounded-md text-[12px] font-semibold transition cursor-pointer ${
                  langFilter === 'ar' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                خطوط عربية
              </button>
              <button
                type="button"
                onClick={() => setLangFilter('en')}
                className={`py-1 rounded-md text-[12px] font-semibold transition cursor-pointer ${
                  langFilter === 'en' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                }`}
              >
                خطوط إنجليزية
              </button>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="h-8 px-3 rounded-lg bg-slate-900 text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>تم</span>
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto no-scrollbar p-0.5">
            {filteredFonts.map((font) => {
              const selected = value === font.id;
              return (
                <button
                  key={font.id}
                  type="button"
                  onClick={() => onChange(font.id)}
                  style={{ fontFamily: `"${font.id}", sans-serif` }}
                  className={`h-10 px-3 rounded-lg border text-right flex items-center justify-between transition cursor-pointer ${
                    selected
                      ? 'border-[#800000] bg-[#800000] text-white font-bold shadow-xs'
                      : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                  }`}
                >
                  <span className="text-[13px] truncate">{font.name}</span>
                  {selected && <Check className="w-3.5 h-3.5 shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function TemplatePicker({ value, onChange, options, cols = 3, label = 'القالب' }) {
  return (
    <div>
      <label className="block text-[12px] font-semibold text-slate-600 mb-1.5">{label}</label>
      <div className={`grid gap-2 ${cols === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
        {options.map((opt) => {
          const active = value === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              className={`py-2.5 px-2 rounded-xl border text-center transition cursor-pointer ${
                active
                  ? 'border-slate-900 bg-slate-900 text-white font-bold'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50 font-medium'
              }`}
            >
              <span className="text-[12px] block">{opt.label}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function ToggleRow({ label, checked, onChange }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="w-full min-h-10 px-3 py-1.5 rounded-xl border border-slate-200 bg-white flex items-center justify-between gap-2 text-right cursor-pointer"
    >
      <span className="text-[12px] font-semibold text-slate-700 leading-snug">{label}</span>
      <span
        className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
          checked ? 'bg-slate-900 justify-start' : 'bg-slate-200 justify-end'
        }`}
      >
        <span className="w-4 h-4 rounded-full bg-white shadow-2xs" />
      </span>
    </button>
  );
}

export default function BottomCustomizerSheet({
  config,
  updateConfig,
  activeSection,
  setActiveSection,
  onClose,
  onFinishStore,
  onUploadImage = null,
  onUploadingChange = null,
  isSaving = false,
  saveStatus = 'idle', // 'idle' | 'saving' | 'saved' | 'error'
  onRetrySave = null,
  onResetSection = null,
  onResetAll = null,
  catalogNames = [],
}) {
  const scrollBodyRef = useRef(null);
  const [expanded, setExpanded] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [uploadingHero, setUploadingHero] = useState(false);

  const effectiveSaveStatus = isSaving ? 'saving' : saveStatus;

  const stepIndex = Math.max(
    0,
    STEP_LIST.findIndex((s) => s.id === activeSection)
  );
  const currentStep = STEP_LIST[stepIndex] || STEP_LIST[0];

  useEffect(() => {
    setConfirmResetOpen(false);
    if (typeof scrollBodyRef.current?.scrollTo === 'function') {
      scrollBodyRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [activeSection]);

  const uploadOrDataUrl = async (file, kind, maxDim = 1400, quality = 0.86) => {
    const compressed = await compressImageFile(file, maxDim, maxDim, quality);
    if (typeof onUploadImage === 'function') {
      const uploadedUrl = await onUploadImage(compressed, kind);
      if (uploadedUrl) return uploadedUrl;
    }
    const dataUrl = await readFileAsDataUrl(compressed);
    if (dataUrl && dataUrl.length > 6.5 * 1024 * 1024) {
      throw new Error('حجم الصورة بعد الضغط لا يزال كبيراً، جرب صورة أصغر.');
    }
    return dataUrl;
  };

  const handleHeroFileSelected = async (e, cb) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type || !file.type.startsWith('image/')) {
      toast.error('يرجى اختيار ملف صورة صالح (PNG أو JPG أو WebP).');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      toast.error('حجم الصورة كبير جداً (الحد الأقصى 12 ميجابايت).');
      return;
    }
    setUploadingHero(true);
    onUploadingChange?.(true);
    try {
      const finalUrl = await uploadOrDataUrl(file, 'hero', 2048, 0.92);
      if (!finalUrl) {
        toast.error('تعذر معالجة الصورة المختارة.');
        return;
      }
      cb(finalUrl);
    } catch (err) {
      toast.error(err?.response?.data?.detail || err?.message || 'تعذر رفع الصورة، حاول مجدداً.');
    } finally {
      setUploadingHero(false);
      onUploadingChange?.(false);
    }
  };

  const applyPalette = (pal) => {
    updateConfig('initial', {
      storeBgColor: pal.storeBgColor,
      textColor: pal.textColor,
      primaryColor: pal.primaryColor,
      btnTextColor: pal.btnTextColor,
      btnBorderColor: pal.primaryColor,
    });
    updateConfig('footer', { bgColor: pal.footerBgColor });
    updateConfig('header', {
      announcementBar: {
        ...(config.header.announcementBar || {}),
        bgColor: pal.primaryColor,
        textColor: pal.btnTextColor,
      },
    });
  };

  const goPrev = () => {
    if (stepIndex > 0) setActiveSection(STEP_LIST[stepIndex - 1].id);
  };

  const goNext = () => {
    if (stepIndex < STEP_LIST.length - 1) {
      setActiveSection(STEP_LIST[stepIndex + 1].id);
    } else if (onFinishStore) {
      onFinishStore();
    }
  };

  const fieldInputCls =
    'w-full h-10 rounded-xl border border-slate-200 bg-white px-3 text-[13px] text-slate-900 outline-none focus:border-slate-400';

  const heroBtn = (config.hero.buttons || [])[0] || null;
  const trustBadges =
    Array.isArray(config.footer.trustBadges) && config.footer.trustBadges.length > 0
      ? config.footer.trustBadges
      : DEFAULT_TRUST_BADGES;

  return (
    <div
      dir="rtl"
      data-testid="bottom-customizer-sheet"
      className={`w-full ${
        expanded ? 'h-[66dvh]' : 'h-[48dvh]'
      } bg-white border-t border-slate-200 shadow-[0_-8px_30px_rgba(15,23,42,0.08)] flex flex-col z-40 select-none transition-[height] duration-200`}
    >
      {/* الهيدر العلوي مع مؤشر الحفظ واستعادة الافتراضي */}
      <div className="h-11 px-3 border-b border-slate-100 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-semibold text-slate-400 shrink-0 tabular-nums">
            {stepIndex + 1}/{STEP_LIST.length}
          </span>
          <h3 className="text-[13.5px] font-bold text-slate-900 truncate">{currentStep.label}</h3>
          {effectiveSaveStatus === 'saving' && (
            <span
              data-testid="save-status-badge"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold shrink-0"
            >
              <Loader2 className="w-3 h-3 animate-spin" />
              <span>جاري الحفظ</span>
            </span>
          )}
          {effectiveSaveStatus === 'saved' && (
            <span
              data-testid="save-status-badge"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold shrink-0"
            >
              <Check className="w-3 h-3" />
              <span>تم الحفظ</span>
            </span>
          )}
          {effectiveSaveStatus === 'error' && (
            <button
              type="button"
              data-testid="save-status-retry"
              onClick={() => onRetrySave?.()}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-50 text-rose-600 text-[10px] font-bold shrink-0 cursor-pointer hover:bg-rose-100"
            >
              <AlertCircle className="w-3 h-3" />
              <span>إعادة الحفظ</span>
            </button>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {(onResetSection || onResetAll) && (
            <button
              type="button"
              onClick={() => setConfirmResetOpen((v) => !v)}
              aria-label="استعادة الإعدادات الافتراضية"
              title="استعادة الافتراضي"
              className={`w-8 h-8 rounded-full flex items-center justify-center transition cursor-pointer ${
                confirmResetOpen ? 'bg-amber-100 text-amber-800' : 'text-slate-500 hover:bg-slate-100'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-label={expanded ? 'تصغير لوحة التخصيص' : 'توسيع لوحة التخصيص'}
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 transition cursor-pointer"
          >
            {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق التخصيص"
            className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:bg-slate-100 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* شريط التبويبات السريع للتنقل الفوري بين الأقسام */}
      <div
        data-testid="customizer-step-tabs"
        className="px-3 py-1.5 border-b border-slate-100 bg-slate-50/70 flex items-center gap-1.5 overflow-x-auto no-scrollbar shrink-0"
      >
        {STEP_LIST.map((step) => {
          const isActive = step.id === activeSection;
          return (
            <button
              key={step.id}
              type="button"
              data-testid={`customizer-tab-${step.id}`}
              onClick={() => setActiveSection(step.id)}
              className={`h-7 px-3 rounded-full text-[11.5px] font-bold shrink-0 transition cursor-pointer ${
                isActive
                  ? 'bg-slate-900 text-white shadow-2xs'
                  : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
              }`}
            >
              {step.shortLabel || step.label}
            </button>
          );
        })}
      </div>

      {/* شريط تأكيد استعادة الافتراضي */}
      {confirmResetOpen && (
        <div
          data-testid="reset-confirm-bar"
          className="px-3 py-2 bg-amber-50 border-b border-amber-200 flex items-center justify-between gap-2 shrink-0"
        >
          <span className="text-[11px] font-bold text-amber-900">استعادة الإعدادات الافتراضية؟</span>
          <div className="flex items-center gap-1.5 shrink-0">
            {onResetSection && (
              <button
                type="button"
                data-testid="reset-current-section-btn"
                onClick={() => {
                  onResetSection(activeSection);
                  setConfirmResetOpen(false);
                  toast.success(`تمت استعادة افتراضي قسم «${currentStep.label}»`);
                }}
                className="h-7 px-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold cursor-pointer"
              >
                هذا القسم
              </button>
            )}
            {onResetAll && (
              <button
                type="button"
                data-testid="reset-all-btn"
                onClick={() => {
                  onResetAll();
                  setConfirmResetOpen(false);
                  toast.success('تمت استعادة التصميم الافتراضي للمتجر بالكامل');
                }}
                className="h-7 px-2.5 rounded-lg bg-white border border-amber-300 text-amber-900 text-[11px] font-bold cursor-pointer hover:bg-amber-100"
              >
                المتجر بالكامل
              </button>
            )}
          </div>
        </div>
      )}

      {/* محتوى القسم */}
      <div
        ref={scrollBodyRef}
        className="flex-1 overflow-y-auto no-scrollbar px-4 py-3.5 space-y-3 overscroll-contain"
      >
        {/* ==================== 1. الألوان والخطوط ==================== */}
        {activeSection === 'initial' && (
          <>
            {/* باقات ألوان جاهزة بضغطة زر */}
            <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
              <span className="text-[12px] font-bold text-slate-700 block">
                باقات ألوان جاهزة (اختيار سريع متناسق)
              </span>
              <div className="grid grid-cols-5 gap-1.5">
                {THEME_PALETTES.map((pal) => {
                  const isActive =
                    (config.initial.storeBgColor || '').toLowerCase() === pal.storeBgColor.toLowerCase() &&
                    (config.initial.primaryColor || '').toLowerCase() === pal.primaryColor.toLowerCase();
                  return (
                    <button
                      key={pal.id}
                      type="button"
                      data-testid={`palette-${pal.id}`}
                      onClick={() => applyPalette(pal)}
                      className={`p-1.5 rounded-xl border text-center transition cursor-pointer flex flex-col items-center gap-1 ${
                        isActive
                          ? 'border-slate-900 bg-slate-50 ring-1 ring-slate-900'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <span className="flex items-center -space-x-1 space-x-reverse">
                        <span
                          className="w-4 h-4 rounded-full border border-black/15"
                          style={{ backgroundColor: pal.storeBgColor }}
                        />
                        <span
                          className="w-4 h-4 rounded-full border border-white"
                          style={{ backgroundColor: pal.primaryColor }}
                        />
                      </span>
                      <span className="text-[9.5px] font-bold text-slate-700 truncate w-full">
                        {pal.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <FontField
              value={config.initial.fontFamily}
              onChange={(fontFamily) => updateConfig('initial', { fontFamily })}
            />

            <ColorField
              label="اللون الرئيسي للهوية (الأزرار والأسعار)"
              value={config.initial.primaryColor}
              onChange={(color) => {
                updateConfig('initial', {
                  primaryColor: color,
                  btnTextColor: getAutoContrastText(color),
                  btnBorderColor: color,
                });
              }}
            />

            <ColorField
              label="لون خلفية المتجر"
              value={config.initial.storeBgColor}
              onChange={(color) => updateConfig('initial', { storeBgColor: color })}
            />

            <ColorField
              label="لون النصوص"
              value={config.initial.textColor}
              onChange={(color) => updateConfig('initial', { textColor: color })}
            />
          </>
        )}

        {/* ==================== 2. الهيدر ==================== */}
        {activeSection === 'header' && (
          <>
            <TemplatePicker
              value={config.header.template}
              onChange={(template) => updateConfig('header', { template })}
              cols={2}
              options={[
                { id: 2, label: 'اسم المتجر بالوسط' },
                { id: 1, label: 'كلاسيكي (يمين)' },
                { id: 4, label: 'كبسولة عائمة' },
                { id: 3, label: 'مع شريط بحث' },
              ]}
            />

            <div className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-2">
              <span className="text-[12px] font-semibold text-slate-700 block">
                شكل أيقونات الهيدر
              </span>
              <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl">
                {[
                  { id: 'plain', label: 'بدون دوائر (نظيف)' },
                  { id: 'circle', label: 'داخل دوائر' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateConfig('header', { iconStyle: opt.id })}
                    className={`py-1.5 px-2 rounded-lg text-[11.5px] font-semibold transition cursor-pointer ${
                      (config.header.iconStyle || 'plain') === opt.id
                        ? 'bg-white text-slate-900 shadow-2xs font-bold'
                        : 'text-slate-500'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {config.header.template !== 3 && config.header.template !== 4 && (
              <ToggleRow
                label="هيدر شفاف فوق الصورة الرئيسية (يتحول لخلفية زجاجية عند التمرير)"
                checked={config.header.transparentOnHero !== false}
                onChange={(transparentOnHero) => updateConfig('header', { transparentOnHero })}
              />
            )}

            <div className="grid grid-cols-2 gap-2">
              <ToggleRow
                label="إظهار الشعار"
                checked={config.header.showLogo}
                onChange={(showLogo) => updateConfig('header', { showLogo })}
              />
              <ToggleRow
                label="إظهار اسم المتجر"
                checked={config.header.showStoreName !== false}
                onChange={(showStoreName) => updateConfig('header', { showStoreName })}
              />
            </div>

            <ToggleRow
              label="إظهار أيقونة البحث"
              checked={config.header.showSearch}
              onChange={(showSearch) => updateConfig('header', { showSearch })}
            />

            {/* الشريط الإعلاني العلوي */}
            <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
              <ToggleRow
                label="شريط إعلاني علوي (عروض / توصيل مجاني)"
                checked={Boolean(config.header.announcementBar?.enabled)}
                onChange={(enabled) =>
                  updateConfig('header', {
                    announcementBar: {
                      ...(config.header.announcementBar || {}),
                      enabled,
                    },
                  })
                }
              />
              {config.header.announcementBar?.enabled && (
                <div className="space-y-2 pt-1">
                  <input
                    type="text"
                    data-testid="announcement-bar-input"
                    value={config.header.announcementBar?.text || ''}
                    onChange={(e) =>
                      updateConfig('header', {
                        announcementBar: {
                          ...(config.header.announcementBar || {}),
                          text: e.target.value,
                        },
                      })
                    }
                    placeholder="مثال: توصيل مجاني للطلبات فوق 250 د.ل"
                    className={fieldInputCls}
                  />
                  <ColorField
                    label="لون خلفية الشريط الإعلاني"
                    value={config.header.announcementBar?.bgColor || config.initial.primaryColor}
                    onChange={(bgColor) =>
                      updateConfig('header', {
                        announcementBar: {
                          ...(config.header.announcementBar || {}),
                          bgColor,
                          textColor: getAutoContrastText(bgColor),
                        },
                      })
                    }
                  />
                </div>
              )}
            </div>
          </>
        )}

        {/* ==================== 3. الواجهة الرئيسية ==================== */}
        {activeSection === 'hero' && (
          <>
            <TemplatePicker
              value={config.hero.template}
              onChange={(template) => updateConfig('hero', { template })}
              options={[
                { id: 1, label: 'ممتد للأعلى' },
                { id: 2, label: 'بطاقة مؤطرة' },
                { id: 3, label: 'نص أسفل الصورة' },
              ]}
            />

            <EdgeTemplatePicker
              mode="hero"
              value={config.hero.bottomEdgeTemplate}
              onChange={(bottomEdgeTemplate) => updateConfig('hero', { bottomEdgeTemplate })}
              storeBgColor={config.initial.storeBgColor}
              footerBgColor={config.footer.bgColor}
              primaryColor={config.initial.primaryColor}
            />

            {/* ارتفاع الصورة الرئيسية */}
            <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[12px] font-semibold text-slate-700">حجم وارتفاع الصورة الرئيسية</span>
                <span className="text-[11px] font-bold text-slate-500 tabular-nums">{config.hero.height || 380}px</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { val: 320, label: 'مدمج (320)' },
                  { val: 380, label: 'متوازن (380)' },
                  { val: 460, label: 'سينمائي (460)' },
                ].map((preset) => (
                  <button
                    key={preset.val}
                    type="button"
                    onClick={() => updateConfig('hero', { height: preset.val })}
                    className={`py-1.5 rounded-lg border text-[11px] font-semibold transition cursor-pointer ${
                      Number(config.hero.height || 380) === preset.val
                        ? 'border-slate-900 bg-slate-900 text-white font-bold'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              <input
                type="range"
                min="240"
                max="520"
                step="5"
                value={Number(config.hero.height || 380)}
                onChange={(e) => updateConfig('hero', { height: Number(e.target.value) })}
                className="w-full accent-slate-900"
              />
            </div>

            {/* صور الخلفية المتعددة (سلايدر مضغوط تلقائياً حتى 5 صور) */}
            {(() => {
              const heroImages =
                Array.isArray(config.hero.images) && config.hero.images.length > 0
                  ? config.hero.images
                  : [config.hero.bgImage || DEFAULT_HERO_IMAGE];

              const addHeroSlide = (url) => {
                const next = [...heroImages, url].slice(0, 5);
                updateConfig('hero', { images: next, bgImage: next[0] });
              };

              const replaceMainSlide = (url) => {
                const next = [url, ...heroImages.slice(1)];
                updateConfig('hero', { images: next, bgImage: next[0] });
              };

              const removeHeroSlide = (idx) => {
                const next = heroImages.filter((_, i) => i !== idx);
                const safe = next.length > 0 ? next : [DEFAULT_HERO_IMAGE];
                updateConfig('hero', { images: safe, bgImage: safe[0] });
              };

              return (
                <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div>
                      <span className="text-[13px] font-semibold text-slate-700 block">
                        صور الواجهة الرئيسية ({heroImages.length}/5)
                      </span>
                      <span className="text-[10.5px] text-slate-400">
                        تُضغط الصور تلقائياً لسرعة تحميل المتجر على الهاتف
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {heroImages.length < 5 && (
                        <label className="h-8 px-2.5 rounded-lg bg-slate-900 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer">
                          {uploadingHero ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                          <span>إضافة صورة</span>
                          <input
                            type="file"
                            accept="image/*"
                            data-testid="customizer-add-hero-image-input"
                            onChange={(e) => handleHeroFileSelected(e, addHeroSlide)}
                            className="sr-only"
                          />
                        </label>
                      )}
                      <label className="h-8 px-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[11px] font-semibold flex items-center gap-1 cursor-pointer">
                        <Upload className="w-3.5 h-3.5" />
                        <span>تغيير الأولى</span>
                        <input
                          type="file"
                          accept="image/*"
                          data-testid="customizer-replace-hero-image-input"
                          onChange={(e) => handleHeroFileSelected(e, replaceMainSlide)}
                          className="sr-only"
                        />
                      </label>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pt-1">
                    {heroImages.map((imgSrc, idx) => (
                      <div
                        key={`${idx}-${String(imgSrc).slice(-16)}`}
                        className="relative w-16 h-12 rounded-xl overflow-hidden border border-slate-200 shrink-0 bg-slate-100"
                      >
                        <img src={resolvePreviewImg(imgSrc)} alt={`صورة ${idx + 1}`} className="w-full h-full object-cover" />
                        <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/55 text-white text-[9px] font-bold">
                          {idx + 1}
                        </span>
                        {heroImages.length > 1 && (
                          <button
                            type="button"
                            onClick={() => removeHeroSlide(idx)}
                            aria-label={`حذف الصورة ${idx + 1}`}
                            className="absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-rose-600/90 text-white flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </div>
                    ))}
                    {(heroImages.length > 1 || heroImages[0] !== DEFAULT_HERO_IMAGE) && (
                      <button
                        type="button"
                        onClick={() =>
                          updateConfig('hero', {
                            bgImage: DEFAULT_HERO_IMAGE,
                            images: [DEFAULT_HERO_IMAGE],
                            imageScale: 100,
                            imagePosX: 50,
                            imagePosY: 55,
                          })
                        }
                        className="h-12 px-2.5 rounded-xl border border-dashed border-slate-300 text-[10.5px] font-semibold text-slate-500 hover:text-slate-800 shrink-0 cursor-pointer"
                      >
                        استعادة الافتراضية
                      </button>
                    )}
                  </div>

                  {heroImages.length > 1 && (
                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <ToggleRow
                        label="تمرير تلقائي (4 ثوانٍ)"
                        checked={config.hero.autoPlay !== false}
                        onChange={(autoPlay) => updateConfig('hero', { autoPlay })}
                      />
                      <ToggleRow
                        label="أسهم التمرير"
                        checked={config.hero.showArrows !== false}
                        onChange={(showArrows) => updateConfig('hero', { showArrows })}
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-500 mb-1">
                        <span>التكبير</span>
                        <span>{config.hero.imageScale}%</span>
                      </div>
                      <input
                        type="range"
                        min="100"
                        max="160"
                        value={config.hero.imageScale}
                        onChange={(e) => updateConfig('hero', { imageScale: Number(e.target.value) })}
                        className="w-full accent-slate-900"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-500 mb-1">
                        <span>تعتيم الصورة لوضوح النص</span>
                        <span>{config.hero.overlayOpacity}%</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="75"
                        value={config.hero.overlayOpacity}
                        onChange={(e) =>
                          updateConfig('hero', { overlayOpacity: Number(e.target.value) })
                        }
                        className="w-full accent-slate-900"
                      />
                    </div>
                  </div>

                  {/* محاذاة الصورة */}
                  <div className="grid grid-cols-2 gap-2.5 pt-2 border-t border-slate-100">
                    <div className="bg-slate-50 p-2 rounded-xl border border-slate-100">
                      <div className="flex justify-between text-[11px] text-slate-600 font-semibold mb-1">
                        <span>أفقياً</span>
                        <span>{config.hero.imagePosX ?? 50}%</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        value={config.hero.imagePosX ?? 50}
                        onChange={(e) => updateConfig('hero', { imagePosX: Number(e.target.value) })}
                        className="w-full accent-slate-900"
                      />
                    </div>
                    <div className="bg-slate-50 p-2 rounded-xl border border-slate-100">
                      <div className="flex justify-between text-[11px] text-slate-600 font-semibold mb-1">
                        <span>رأسياً</span>
                        <span>{config.hero.imagePosY ?? 50}%</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        value={config.hero.imagePosY ?? 50}
                        onChange={(e) => updateConfig('hero', { imagePosY: Number(e.target.value) })}
                        className="w-full accent-slate-900"
                      />
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* موقع العنوان والزر */}
            <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
              <span className="text-[12px] font-semibold text-slate-700 block">موقع العنوان والزر</span>
              <div className="grid grid-cols-2 gap-2">
                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100">
                  {[
                    { id: 'right', label: 'يمين' },
                    { id: 'center', label: 'وسط' },
                    { id: 'left', label: 'يسار' },
                  ].map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => updateConfig('hero', { contentAlign: a.id })}
                      className={`py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                        config.hero.contentAlign === a.id
                          ? 'bg-white text-slate-900 shadow-2xs font-bold'
                          : 'text-slate-500'
                      }`}
                    >
                      {a.label}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-slate-100">
                  {[
                    { id: 'top', label: 'أعلى' },
                    { id: 'center', label: 'منتصف' },
                    { id: 'bottom', label: 'أسفل' },
                  ].map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => updateConfig('hero', { contentPosition: p.id })}
                      className={`py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                        config.hero.contentPosition === p.id
                          ? 'bg-white text-slate-900 shadow-2xs font-bold'
                          : 'text-slate-500'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* النصوص */}
            <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
              <div>
                <label className="block text-[12px] font-semibold text-slate-700 mb-1">العنوان الرئيسي</label>
                <input
                  type="text"
                  value={config.hero.title.text}
                  onChange={(e) =>
                    updateConfig('hero', { title: { ...config.hero.title, text: e.target.value } })
                  }
                  placeholder="اتركه فارغاً لإخفاء العنوان"
                  className={fieldInputCls}
                />
              </div>
              <div>
                <label className="block text-[12px] font-semibold text-slate-700 mb-1">العنوان الفرعي</label>
                <input
                  type="text"
                  value={config.hero.subtitle.text}
                  onChange={(e) =>
                    updateConfig('hero', {
                      subtitle: { ...config.hero.subtitle, text: e.target.value },
                    })
                  }
                  placeholder="اتركه فارغاً لإخفاء النص الفرعي"
                  className={fieldInputCls}
                />
              </div>
            </div>

            {/* زر الواجهة الرئيسي مع تحديد الوجهة */}
            <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
              <ToggleRow
                label="إظهار زر في الواجهة الرئيسية"
                checked={Boolean(heroBtn)}
                onChange={(show) =>
                  updateConfig('hero', {
                    buttons: show
                      ? [
                          {
                            id: 'btn-1',
                            text: 'ابدأ التسوق',
                            customColor: false,
                            isTransparent: false,
                            bgColor: config.initial.primaryColor,
                            textColor: config.initial.btnTextColor || '#FFFDF9',
                            borderColor: config.initial.primaryColor,
                            borderWidth: 0,
                            actionType: 'products',
                            actionCatalog: '',
                          },
                        ]
                      : [],
                  })
                }
              />

              {heroBtn && (
                <div className="space-y-2.5 pt-1">
                  <input
                    type="text"
                    value={heroBtn.text}
                    onChange={(e) =>
                      updateConfig('hero', {
                        buttons: [{ ...heroBtn, text: e.target.value }],
                      })
                    }
                    className={fieldInputCls}
                    placeholder="نص الزر (مثال: ابدأ التسوق)"
                  />

                  <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl">
                    {[
                      { val: false, label: 'زر ممتلئ بلون الهوية' },
                      { val: true, label: 'زر شفاف بإطار' },
                    ].map((st) => (
                      <button
                        key={String(st.val)}
                        type="button"
                        onClick={() =>
                          updateConfig('hero', {
                            buttons: [{ ...heroBtn, isTransparent: st.val }],
                          })
                        }
                        className={`py-1.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                          Boolean(heroBtn.isTransparent) === st.val
                            ? 'bg-white text-slate-900 shadow-2xs font-bold'
                            : 'text-slate-500'
                        }`}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>

                  <div>
                    <label className="block text-[11.5px] font-semibold text-slate-600 mb-1">
                      عند الضغط على الزر ينتقل إلى:
                    </label>
                    <select
                      data-testid="hero-btn-action-select"
                      value={heroBtn.actionType || 'products'}
                      onChange={(e) =>
                        updateConfig('hero', {
                          buttons: [
                            {
                              ...heroBtn,
                              actionType: e.target.value,
                              actionCatalog:
                                e.target.value === 'catalog'
                                  ? heroBtn.actionCatalog || catalogNames[0] || ''
                                  : '',
                            },
                          ],
                        })
                      }
                      className={fieldInputCls}
                    >
                      <option value="products">جميع المنتجات</option>
                      {catalogNames.length > 0 && <option value="catalog">كتالوج محدد</option>}
                      <option value="whatsapp">محادثة واتساب المتجر</option>
                      <option value="footer">معلومات التواصل والفروع</option>
                    </select>
                  </div>

                  {heroBtn.actionType === 'catalog' && catalogNames.length > 0 && (
                    <select
                      value={heroBtn.actionCatalog || catalogNames[0]}
                      onChange={(e) =>
                        updateConfig('hero', {
                          buttons: [{ ...heroBtn, actionCatalog: e.target.value }],
                        })
                      }
                      className={fieldInputCls}
                    >
                      {catalogNames.map((cat) => (
                        <option key={cat} value={cat}>
                          {cat}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}
            </div>
          </>
        )}

        {/* ==================== 4. واجهة المنتجات ==================== */}
        {activeSection === 'products' && (
          <>
            <div className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-2">
              <span className="text-[12px] font-semibold text-slate-700 block">
                أسلوب عرض الصفحة الرئيسية
              </span>
              <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl">
                {[
                  { id: 'sections', label: 'أقسام الكتالوجات + عرض الكل' },
                  { id: 'all', label: 'جميع المنتجات معاً' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => updateConfig('products', { browseStyle: opt.id })}
                    className={`py-2 px-2 rounded-lg text-[11.5px] font-semibold transition cursor-pointer ${
                      (config.products.browseStyle || 'sections') === opt.id
                        ? 'bg-white text-slate-900 shadow-2xs font-bold'
                        : 'text-slate-500'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {(config.products.browseStyle || 'sections') === 'sections' ? (
              <div className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-2">
                <span className="text-[12px] font-semibold text-slate-700 block">
                  ترتيب المنتجات تحت كل كتالوج
                </span>
                <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl">
                  {[
                    { id: 'carousel', label: 'شريط سحب أفقي' },
                    { id: 'grid2', label: 'شبكة (2×2)' },
                  ].map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => updateConfig('products', { rowStyle: r.id })}
                      className={`py-1.5 px-2 rounded-lg text-[11.5px] font-semibold transition cursor-pointer ${
                        (config.products.rowStyle || 'carousel') === r.id
                          ? 'bg-white text-slate-900 shadow-2xs font-bold'
                          : 'text-slate-500'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <TemplatePicker
                value={config.products.template}
                onChange={(template) => updateConfig('products', { template })}
                options={[
                  { id: 1, label: 'شبكة عمودين' },
                  { id: 2, label: 'قائمة أفقية' },
                  { id: 3, label: 'بطاقات كبيرة' },
                ]}
              />
            )}

            {/* أبعاد صور المنتجات */}
            <div className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-2">
              <span className="text-[12px] font-semibold text-slate-700 block">
                أبعاد صور بطاقات المنتجات
              </span>
              <div className="grid grid-cols-2 gap-1.5 bg-slate-100 p-1 rounded-xl">
                {[
                  { id: 'portrait', label: 'طولي للأزياء (3:4)' },
                  { id: 'square', label: 'مربع متناسق (1:1)' },
                ].map((asp) => (
                  <button
                    key={asp.id}
                    type="button"
                    data-testid={`aspect-${asp.id}`}
                    onClick={() => updateConfig('products', { imageAspect: asp.id })}
                    className={`py-1.5 px-2 rounded-lg text-[11.5px] font-semibold transition cursor-pointer ${
                      (config.products.imageAspect || 'portrait') === asp.id
                        ? 'bg-white text-slate-900 shadow-2xs font-bold'
                        : 'text-slate-500'
                    }`}
                  >
                    {asp.label}
                  </button>
                ))}
              </div>
            </div>

            {(config.products.browseStyle || 'sections') === 'all' && (
              <div>
                <label className="block text-[12px] font-semibold text-slate-600 mb-1">
                  عنوان قسم المنتجات
                </label>
                <input
                  type="text"
                  data-testid="products-section-title-input"
                  value={config.products.sectionTitle || ''}
                  onChange={(e) => updateConfig('products', { sectionTitle: e.target.value })}
                  placeholder="مثال: منتجاتنا"
                  className={fieldInputCls}
                />
              </div>
            )}

            <ToggleRow
              label="إظهار شريط أسماء الكتالوجات أسفل الصورة الرئيسية"
              checked={config.products.showCatalogBar !== false}
              onChange={(showCatalogBar) => updateConfig('products', { showCatalogBar })}
            />

            <div className="grid grid-cols-2 gap-2">
              <ToggleRow
                label="إظهار السعر"
                checked={config.products.showPrice}
                onChange={(showPrice) => updateConfig('products', { showPrice })}
              />
              <ToggleRow
                label="إظهار الكمية"
                checked={config.products.showStock}
                onChange={(showStock) => updateConfig('products', { showStock })}
              />
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-2">
              <span className="text-[11.5px] font-semibold text-slate-600 block">
                زر أسفل بطاقة المنتج
              </span>
              <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-lg">
                {[
                  { id: 'none', label: 'نظيف بدون زر' },
                  { id: 'cart', label: 'إضافة للسلة' },
                  { id: 'details', label: 'التفاصيل' },
                ].map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => updateConfig('products', { buttonType: b.id })}
                    className={`py-1.5 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                      (config.products.buttonType || 'none') === b.id
                        ? 'bg-white text-slate-900 shadow-2xs font-bold'
                        : 'text-slate-500'
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </div>
          </>
        )}

        {/* ==================== 5. تفاصيل المنتج ==================== */}
        {activeSection === 'productDetails' && (
          <>
            <TemplatePicker
              value={config.productDetails.template}
              onChange={(template) => updateConfig('productDetails', { template })}
              options={[
                { id: 1, label: 'صورة كاملة' },
                { id: 2, label: 'بطاقة عائمة' },
                { id: 3, label: 'معرض مصغر' },
              ]}
            />

            {/* عرض حالة المخزون بذكاء */}
            <div className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-2">
              <span className="text-[12px] font-semibold text-slate-700 block">
                طريقة عرض توفر المخزون للزبون
              </span>
              <div className="grid grid-cols-3 gap-1 bg-slate-100 p-1 rounded-lg">
                {[
                  { id: 'status', label: 'ذكي (متوفر)' },
                  { id: 'exact', label: 'الرقم الدقيق' },
                  { id: 'hidden', label: 'مخفي' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`stock-display-${opt.id}`}
                    onClick={() =>
                      updateConfig('productDetails', {
                        stockDisplay: opt.id,
                        showStock: opt.id !== 'hidden',
                      })
                    }
                    className={`py-1.5 rounded-md text-[11px] font-semibold transition cursor-pointer ${
                      (config.productDetails.stockDisplay || 'status') === opt.id
                        ? 'bg-white text-slate-900 shadow-2xs font-bold'
                        : 'text-slate-500'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <ToggleRow
                label="زر المشاركة"
                checked={config.productDetails.showShare}
                onChange={(showShare) => updateConfig('productDetails', { showShare })}
              />
              <ToggleRow
                label="منتجات مشابهة"
                checked={config.productDetails.showSimilarProducts !== false}
                onChange={(showSimilarProducts) =>
                  updateConfig('productDetails', { showSimilarProducts })
                }
              />
              <ToggleRow
                label="سياسة الاستبدال"
                checked={config.productDetails.showReturnPolicy !== false}
                onChange={(showReturnPolicy) =>
                  updateConfig('productDetails', { showReturnPolicy })
                }
              />
              <ToggleRow
                label="اطلب عبر واتساب"
                checked={Boolean(config.productDetails.showWhatsappOrder)}
                onChange={(showWhatsappOrder) =>
                  updateConfig('productDetails', { showWhatsappOrder })
                }
              />
            </div>

            <p className="text-[11px] text-slate-500 bg-slate-50 p-2.5 rounded-xl border border-slate-200">
              * الألوان والمقاسات تظهر تلقائياً لأي منتج يحتوي خيارات متعددة حتى يتمكن الزبون من اختيار طلبه بدقة.
            </p>
          </>
        )}

        {/* ==================== 6. التوصيل والطلب ==================== */}
        {activeSection === 'checkout' && (
          <>
            <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2.5">
              <span className="text-[12.5px] font-bold text-slate-800 block">
                تسعير التوصيل
              </span>
              <div data-testid="delivery-pricing-mode" className="grid grid-cols-2 gap-1.5">
                {[
                  { id: 'darb', label: 'أسعار درب السبيل' },
                  { id: 'manual', label: 'أسعار يدوية' },
                ].map((m) => {
                  const active = (config.checkout?.deliveryPricing === 'manual' ? 'manual' : 'darb') === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      data-testid={`delivery-pricing-${m.id}`}
                      onClick={() => updateConfig('checkout', { deliveryPricing: m.id })}
                      className={`h-9 rounded-lg border text-[11.5px] font-bold transition ${
                        active ? 'bg-[#800000] border-[#800000] text-white' : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      {m.label}
                    </button>
                  );
                })}
              </div>
              {config.checkout?.deliveryPricing !== 'manual' ? (
                <p className="text-[11px] text-slate-500 leading-relaxed">
                  الزبون يختار المدينة والمنطقة من قائمة درب السبيل، ويُحسب السعر تلقائياً كما في فاتورة درب السبيل
                  (نقل بين الفروع + توصيل للباب)، ويختار توصيل رجالي أو نسائي (+10 د.ل).
                </p>
              ) : (
                <>
              <div>
                <label className="block text-[11.5px] font-semibold text-slate-600 mb-1">
                  المدينة الرئيسية لمتجرك
                </label>
                <select
                  data-testid="home-city-select"
                  value={config.checkout?.homeCity || 'طرابلس'}
                  onChange={(e) => updateConfig('checkout', { homeCity: e.target.value })}
                  className={fieldInputCls}
                >
                  {LIBYA_CITIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    داخل {config.checkout?.homeCity || 'طرابلس'} (د.ل)
                  </label>
                  <input
                    type="number"
                    min="0"
                    data-testid="inside-city-fee-input"
                    value={config.checkout?.insideCityFee ?? config.cart?.deliveryFee ?? 10}
                    onChange={(e) => {
                      const val = Math.max(0, Number(e.target.value || 0));
                      updateConfig('checkout', { insideCityFee: val });
                      updateConfig('cart', { deliveryFee: val });
                    }}
                    className={`${fieldInputCls} text-center font-bold`}
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                    خارج المدينة (د.ل)
                  </label>
                  <input
                    type="number"
                    min="0"
                    data-testid="outside-city-fee-input"
                    value={config.checkout?.outsideCityFee ?? 25}
                    onChange={(e) =>
                      updateConfig('checkout', { outsideCityFee: Math.max(0, Number(e.target.value || 0)) })
                    }
                    className={`${fieldInputCls} text-center font-bold`}
                  />
                </div>
              </div>
                </>
              )}
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  توصيل مجاني للطلبات فوق (د.ل) — اتركه 0 لإيقافه
                </label>
                <input
                  type="number"
                  min="0"
                  data-testid="free-delivery-threshold-input"
                  value={config.checkout?.freeDeliveryThreshold ?? 0}
                  onChange={(e) =>
                    updateConfig('checkout', {
                      freeDeliveryThreshold: Math.max(0, Number(e.target.value || 0)),
                    })
                  }
                  placeholder="مثال: 250"
                  className={`${fieldInputCls} text-center font-bold`}
                />
              </div>
            </div>

            <ToggleRow
              label="تفعيل خيار «الاستلام من الفرع (مجاني)»"
              checked={Boolean(config.checkout?.allowStorePickup)}
              onChange={(allowStorePickup) => updateConfig('checkout', { allowStorePickup })}
            />

            <div className="grid grid-cols-2 gap-2">
              <ToggleRow
                label="إضافة أكثر من هاتف"
                checked={config.checkout?.allowMultiplePhones ?? true}
                onChange={(allowMultiplePhones) =>
                  updateConfig('checkout', { allowMultiplePhones })
                }
              />
              <ToggleRow
                label="حقل الملاحظات"
                checked={config.checkout?.showNotes ?? true}
                onChange={(showNotes) => updateConfig('checkout', { showNotes })}
              />
            </div>
          </>
        )}

        {/* ==================== 7. التذييل (المظهر فقط) ==================== */}
        {activeSection === 'footer' && (
          <>
            <TemplatePicker
              value={config.footer.template}
              onChange={(template) => updateConfig('footer', { template })}
              options={[
                { id: 1, label: 'فاخر كامل' },
                { id: 2, label: 'بطاقات أنيقة' },
                { id: 3, label: 'مختصر عصري' },
              ]}
            />

            <EdgeTemplatePicker
              mode="footer"
              value={config.footer.topEdgeTemplate}
              onChange={(topEdgeTemplate) => updateConfig('footer', { topEdgeTemplate })}
              storeBgColor={config.initial.storeBgColor}
              footerBgColor={config.footer.bgColor}
              primaryColor={config.initial.primaryColor}
            />

            {/* محاذاة يمين أو وسط فقط للعربية */}
            <div className="rounded-xl border border-slate-200 bg-white p-2.5 flex items-center justify-between">
              <span className="text-[12px] font-semibold text-slate-700">محاذاة التذييل</span>
              <div className="flex bg-slate-100 p-0.5 rounded-lg">
                {[
                  { id: 'right', label: 'يمين' },
                  { id: 'center', label: 'وسط' },
                ].map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => updateConfig('footer', { align: a.id })}
                    className={`px-3 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                      (config.footer.align === 'center' ? 'center' : 'right') === a.id
                        ? 'bg-white text-slate-900 shadow-2xs font-bold'
                        : 'text-slate-500'
                    }`}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            </div>

            {/* شارات الثقة القابلة للتعديل */}
            <div className="rounded-xl border border-slate-200 bg-white p-3 space-y-2">
              <ToggleRow
                label="إظهار شريط مزايا المتجر"
                checked={config.footer.showTrustBadges !== false}
                onChange={(showTrustBadges) => updateConfig('footer', { showTrustBadges })}
              />
              {config.footer.showTrustBadges !== false && (
                <div className="space-y-2 pt-1">
                  {trustBadges.slice(0, 2).map((tb, idx) => (
                    <div key={tb.id || idx} className="grid grid-cols-2 gap-1.5">
                      <input
                        type="text"
                        value={tb.title}
                        onChange={(e) => {
                          const next = trustBadges.map((item, i) =>
                            i === idx ? { ...item, title: e.target.value } : item
                          );
                          updateConfig('footer', { trustBadges: next });
                        }}
                        placeholder={idx === 0 ? 'توصيل لجميع المدن' : 'الدفع عند الاستلام'}
                        className={fieldInputCls}
                      />
                      <input
                        type="text"
                        value={tb.sub}
                        onChange={(e) => {
                          const next = trustBadges.map((item, i) =>
                            i === idx ? { ...item, sub: e.target.value } : item
                          );
                          updateConfig('footer', { trustBadges: next });
                        }}
                        placeholder="وصف قصير"
                        className={fieldInputCls}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>

            <ToggleRow
              label="إظهار زر واتساب عائم للتواصل السريع في المتجر"
              checked={Boolean(config.footer.floatingWhatsapp)}
              onChange={(floatingWhatsapp) => updateConfig('footer', { floatingWhatsapp })}
            />

            <ColorField
              label="لون خلفية التذييل"
              value={config.footer.bgColor}
              onChange={(bgColor) => updateConfig('footer', { bgColor })}
            />
          </>
        )}
      </div>

      {/* الشريط السفلي */}
      <div className="h-14 px-4 border-t border-slate-100 bg-white flex items-center justify-between gap-3 shrink-0">
        <button
          type="button"
          onClick={goPrev}
          disabled={stepIndex === 0}
          className="h-10 px-4 rounded-xl border border-slate-200 text-[13px] font-semibold text-slate-700 flex items-center gap-1.5 disabled:opacity-35 hover:bg-slate-50 transition cursor-pointer"
        >
          <ArrowRight className="w-4 h-4" />
          <span>السابق</span>
        </button>

        <button
          type="button"
          onClick={goNext}
          className="flex-1 h-10 rounded-xl text-[13px] font-bold flex items-center justify-center gap-1.5 transition active:scale-[0.99] cursor-pointer"
          style={{
            backgroundColor: config.initial.primaryColor,
            color: config.initial.btnTextColor || getAutoContrastText(config.initial.primaryColor),
          }}
        >
          <span>{stepIndex === STEP_LIST.length - 1 ? 'إكمال التخصيص' : 'التالي'}</span>
          {stepIndex === STEP_LIST.length - 1 ? (
            <Check className="w-4 h-4" />
          ) : (
            <ArrowLeft className="w-4 h-4" />
          )}
        </button>
      </div>
    </div>
  );
}
