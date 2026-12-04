import { useState, useEffect, useRef, useMemo, useCallback, Suspense, lazy } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Rocket, SlidersHorizontal, X, Copy, ExternalLink, Loader2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { saasApi } from '../api/saasApi';
import { DEFAULT_STORE_CONFIG, SAMPLE_PRODUCTS, mergeStoreConfig } from './MatjariLanding/data/builderDefaults';
import { buildFreshStoreConfig } from './MatjariLanding/utils/registrationValidation';
import { loadBuilderFonts } from '../utils/loadBuilderFonts';
import { applyStorefrontPwaHead } from '../utils/storefrontPwa';

const StorePreviewCanvas = lazy(() => import('./MatjariLanding/components/StorePreviewCanvas'));
const BottomCustomizerSheet = lazy(() => import('./MatjariLanding/components/BottomCustomizerSheet'));

const DEFAULT_SLUG = 'bellagio';
const BRAND_COLOR = '#800000';
const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/**
 * تحويل بيانات المتجر القادمة من الخادم إلى إعدادات واجهة المتجر الكاملة (initial / hero / products ...).
 * - التصميم المحفوظ (store_theme) هو مصدر الشكل.
 * - اسم المتجر وشعاره ووصفه ولونه مصدرها بيانات المتجر الرسمية (تتزامن تلقائياً عند الحفظ).
 * - التصاميم القديمة المحفوظة بالصيغة المسطحة (storeName / primaryColor في المستوى الأعلى) تُبنى من جديد.
 */
function buildConfigFromServer(profile = {}, theme = null) {
  const hasNestedTheme =
    theme && typeof theme === 'object' && theme.initial && typeof theme.initial === 'object' && !('storeName' in theme);

  const cfg = hasNestedTheme
    ? mergeStoreConfig(theme)
    : buildFreshStoreConfig({
        storeName: profile?.store_name || 'بيلاجو',
        category: profile?.store_category || '',
        primaryColor: profile?.primary_color || BRAND_COLOR,
        logoUrl: profile?.logo_url || '',
        tagline: profile?.store_tagline || '',
        phone: profile?.phone_primary || '',
      });

  if (profile?.store_name) cfg.initial.storeName = profile.store_name;
  if (typeof profile?.store_tagline === 'string' && profile.store_tagline.trim()) {
    cfg.initial.tagline = profile.store_tagline;
  }
  if (profile && 'logo_url' in profile) cfg.initial.logoUrl = profile.logo_url || '';
  if (HEX_RE.test(String(profile?.primary_color || '')) && !hasNestedTheme) {
    cfg.initial.primaryColor = profile.primary_color;
  }
  return cfg;
}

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
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

const Spinner = () => (
  <div className="h-full min-h-[60vh] flex items-center justify-center bg-white">
    <Loader2 className="w-7 h-7 text-[#800000] animate-spin" />
  </div>
);

export default function StorefrontPage({ mode = 'shop' }) {
  const navigate = useNavigate();
  const { storeSlug } = useParams();
  const isBuilder = mode === 'builder';
  const slug = (storeSlug || DEFAULT_SLUG).trim() || DEFAULT_SLUG;

  const [storeConfig, setStoreConfig] = useState(() => mergeStoreConfig(DEFAULT_STORE_CONFIG));
  // يُحدَّث يدوياً مع كل setStoreConfig حتى يقرأ الحفظ التلقائي أحدث نسخة دائماً
  const storeConfigRef = useRef(storeConfig);
  const [liveProducts, setLiveProducts] = useState(null);
  const [storeMeta, setStoreMeta] = useState(null);
  const [activeSlug, setActiveSlug] = useState(slug);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  // حالة المُصمم
  const [customizerOpen, setCustomizerOpen] = useState(false);
  const [activeSection, setActiveSection] = useState('initial');
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [saveStatus, setSaveStatus] = useState('idle'); // idle | saving | saved | error
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [launchModalOpen, setLaunchModalOpen] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState('');

  const isDirtyRef = useRef(false);
  const loadedRef = useRef(false);
  const configVersionRef = useRef(0);
  const autoSaveTimerRef = useRef(null);
  const saveChainRef = useRef(Promise.resolve());

  // ===================== تحميل البيانات =====================
  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    loadedRef.current = false;
    isDirtyRef.current = false;
    try {
      if (isBuilder) {
        const my = await saasApi.getMyStorefrontConfig();
        const profile = {
          store_name: my?.store_name,
          store_tagline: my?.store_tagline,
          store_category: my?.store_category,
          primary_color: my?.primary_color,
          logo_url: my?.logo_url,
          phone_primary: my?.phone_primary,
        };
        const cfg = buildConfigFromServer(profile, my?.store_theme);
        storeConfigRef.current = cfg;
        setStoreConfig(cfg);
        setStoreMeta({
          store_slug: my?.store_slug || DEFAULT_SLUG,
          store_name: cfg.initial.storeName,
          logo_url: cfg.initial.logoUrl,
          invoice_policy: my?.invoice_policy || null,
          phone_primary: my?.phone_primary || null,
        });
        setActiveSlug(my?.store_slug || DEFAULT_SLUG);
        setLiveProducts(Array.isArray(my?.products) ? my.products : []);
        loadBuilderFonts([cfg.initial.fontFamily]);
      } else {
        const data = await saasApi.getPublicStorefront(slug, { fresh: true });
        const store = data?.store || {};
        const cfg = buildConfigFromServer(store, store.store_theme);
        storeConfigRef.current = cfg;
        setStoreConfig(cfg);
        const resolvedSlug = store.store_slug || slug;
        setActiveSlug(resolvedSlug);
        setStoreMeta({
          id: store.id || null,
          store_slug: resolvedSlug,
          store_name: cfg.initial.storeName,
          logo_url: cfg.initial.logoUrl,
          primary_color: cfg.initial.primaryColor,
          invoice_policy: store.invoice_policy || null,
          phone_primary: store.phone_primary || null,
        });
        setLiveProducts(Array.isArray(data?.products) ? data.products : []);
        loadBuilderFonts([cfg.initial.fontFamily]);
        try {
          const handoff = new URLSearchParams(window.location.search).get('handoff') || '';
          applyStorefrontPwaHead({
            storeIdentifier: resolvedSlug,
            storeName: cfg.initial.storeName,
            themeColor: cfg.initial.primaryColor || BRAND_COLOR,
            bgColor: cfg.initial.storeBgColor || '#FFFFFF',
            logoUrl: cfg.initial.logoUrl || '',
            handoffToken: handoff,
          });
        } catch {
          // هوية PWA اختيارية
        }
      }
      loadedRef.current = true;
    } catch (err) {
      setLoadError(err?.response?.data?.detail || 'تعذر تحميل المتجر الإلكتروني حالياً.');
    } finally {
      setLoading(false);
    }
  }, [isBuilder, slug]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // ===================== الحفظ (تلقائي + يدوي، متسلسل) =====================
  const persistStoreConfig = useCallback((snapshot = null, { markCompleted = false } = {}) => {
    if (autoSaveTimerRef.current) {
      clearTimeout(autoSaveTimerRef.current);
      autoSaveTimerRef.current = null;
    }
    const runSave = async () => {
      const cfgToSave = snapshot || storeConfigRef.current;
      const versionAtStart = configVersionRef.current;
      setIsSavingConfig(true);
      setSaveStatus('saving');
      try {
        const payload = { store_theme: cfgToSave };
        if (markCompleted) payload.is_customization_completed = true;
        const res = await saasApi.updateMyStorefrontConfig(payload);
        if (configVersionRef.current === versionAtStart) {
          isDirtyRef.current = false;
          // استبدال أي صور مؤقتة (Base64) بروابطها المحفوظة على الخادم
          if (res?.store_theme?.initial) {
            const serverCfg = mergeStoreConfig(res.store_theme);
            setStoreConfig((prev) => {
              const next = {
                ...prev,
                initial: { ...prev.initial, logoUrl: serverCfg.initial.logoUrl },
                hero: { ...prev.hero, images: serverCfg.hero.images, bgImage: serverCfg.hero.bgImage },
              };
              storeConfigRef.current = next;
              return next;
            });
          }
        }
        if (res?.store_slug) setActiveSlug(res.store_slug);
        setSaveStatus('saved');
        return { ok: true, res };
      } catch (error) {
        isDirtyRef.current = true;
        setSaveStatus('error');
        return { ok: false, error };
      } finally {
        setIsSavingConfig(false);
      }
    };
    const next = saveChainRef.current.then(runSave, runSave);
    saveChainRef.current = next.then(() => undefined, () => undefined);
    return next;
  }, []);

  useEffect(() => {
    if (!isBuilder || !loadedRef.current || !isDirtyRef.current || isUploadingImage) return undefined;
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(async () => {
      autoSaveTimerRef.current = null;
      if (!isDirtyRef.current) return;
      const result = await persistStoreConfig(storeConfigRef.current);
      if (!result.ok) {
        toast.error(result.error?.response?.data?.detail || 'تعذر الحفظ التلقائي، يمكنك إعادة المحاولة.');
      }
    }, 900);
    return () => {
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current);
        autoSaveTimerRef.current = null;
      }
    };
  }, [storeConfig, isBuilder, isUploadingImage, persistStoreConfig]);

  const markDirty = () => {
    isDirtyRef.current = true;
    configVersionRef.current += 1;
    setSaveStatus('idle');
  };

  const updateConfig = (sectionKey, patch) => {
    markDirty();
    setStoreConfig((prev) => {
      const next = { ...prev, [sectionKey]: { ...prev[sectionKey], ...patch } };
      storeConfigRef.current = next;
      return next;
    });
  };

  const handleResetSection = (sectionId) => {
    const fresh = mergeStoreConfig(DEFAULT_STORE_CONFIG);
    markDirty();
    setStoreConfig((prev) => {
      let section = fresh[sectionId];
      if (sectionId === 'initial') {
        section = {
          ...fresh.initial,
          storeName: prev.initial?.storeName || fresh.initial.storeName,
          logoUrl: prev.initial?.logoUrl || '',
          category: prev.initial?.category || '',
          tagline: prev.initial?.tagline || fresh.initial.tagline,
        };
      } else if (sectionId === 'footer') {
        section = {
          ...fresh.footer,
          workingHours: prev.footer?.workingHours || '',
          phones: prev.footer?.phones || [],
          branches: prev.footer?.branches || [],
          socials: prev.footer?.socials || fresh.footer.socials,
        };
      } else if (sectionId === 'checkout') {
        section = { ...fresh.checkout, successMessage: prev.checkout?.successMessage || '' };
      }
      const next = {
        ...prev,
        [sectionId]: section,
        ...(sectionId === 'checkout' ? { cart: { ...prev.cart, deliveryFee: fresh.checkout.insideCityFee } } : {}),
      };
      storeConfigRef.current = next;
      return next;
    });
  };

  const handleResetAll = () => {
    markDirty();
    setStoreConfig((prev) => {
      const fresh = buildFreshStoreConfig({
        storeName: prev.initial?.storeName,
        category: prev.initial?.category,
        logoUrl: prev.initial?.logoUrl,
        tagline: prev.initial?.tagline,
        phone: prev.footer?.phones?.[0]?.number || storeMeta?.phone_primary || '',
      });
      fresh.footer.workingHours = prev.footer?.workingHours || '';
      fresh.footer.phones = prev.footer?.phones?.length ? prev.footer.phones : fresh.footer.phones;
      fresh.footer.branches = prev.footer?.branches || [];
      fresh.footer.socials = prev.footer?.socials || fresh.footer.socials;
      fresh.checkout.successMessage = prev.checkout?.successMessage || '';
      storeConfigRef.current = fresh;
      return fresh;
    });
  };

  const handleRetrySave = async () => {
    const result = await persistStoreConfig(storeConfigRef.current);
    if (result.ok) toast.success('تم حفظ التعديلات بنجاح');
    else toast.error(result.error?.response?.data?.detail || 'تعذر الحفظ، تحقق من الاتصال.');
  };

  const handleUploadStorefrontImage = async (file, kind = 'hero') => {
    const res = await saasApi.uploadStorefrontImage(file, kind);
    return res?.url || res?.image_url || '';
  };

  const builderCatalogNames = useMemo(() => {
    const src = Array.isArray(liveProducts) && liveProducts.length > 0 ? liveProducts : SAMPLE_PRODUCTS;
    const seen = new Set();
    const out = [];
    src.forEach((item) => {
      const cat = (item?.category || '').trim();
      if (cat && !seen.has(cat)) {
        seen.add(cat);
        out.push(cat);
      }
    });
    return out;
  }, [liveProducts]);

  const handleSelectSectionFromCanvas = (sectionId) => {
    setActiveSection(sectionId);
    setCustomizerOpen(true);
  };

  const handleLaunchStore = async () => {
    if (isUploadingImage) {
      toast.error('يرجى الانتظار حتى يكتمل رفع الصورة أولاً.');
      return;
    }
    const result = await persistStoreConfig(storeConfigRef.current, { markCompleted: true });
    if (!result.ok) {
      toast.error(result.error?.response?.data?.detail || 'تعذر حفظ تصميم المتجر، يرجى المحاولة مرة أخرى.');
      return;
    }
    setCustomizerOpen(false);
    toast.success('تم حفظ ونشر تصميم المتجر');
    setLaunchModalOpen(true);
  };

  const handleBackToApp = async () => {
    if (isUploadingImage) {
      toast.error('يرجى الانتظار لحظة حتى يكتمل رفع الصورة...');
      return;
    }
    if (isDirtyRef.current) {
      const result = await persistStoreConfig(storeConfigRef.current);
      if (!result.ok) {
        toast.error(result.error?.response?.data?.detail || 'تعذر حفظ آخر التعديلات قبل الخروج.');
        return;
      }
    }
    navigate('/online-store');
  };

  // ===================== الطلبات من المتجر =====================
  const handlePlaceRealOrder = async (orderPayload) => {
    const result = await saasApi.createPublicStorefrontOrder(activeSlug, orderPayload);

    // خصم الكميات محلياً فوراً، ثم مزامنة صامتة مع المخزن
    const items = Array.isArray(orderPayload?.items) ? orderPayload.items : [];
    if (items.length) {
      const byVariant = new Map();
      const byProduct = new Map();
      items.forEach((it) => {
        const q = Math.max(1, Number(it?.quantity || 1));
        if (it?.variant_id) byVariant.set(String(it.variant_id), (byVariant.get(String(it.variant_id)) || 0) + q);
        if (it?.product_id) byProduct.set(String(it.product_id), (byProduct.get(String(it.product_id)) || 0) + q);
      });
      setLiveProducts((prev) =>
        Array.isArray(prev)
          ? prev.map((prod) => {
              const pDelta = byProduct.get(String(prod.id)) || 0;
              const colors = Array.isArray(prod.colors)
                ? prod.colors.map((c) => ({
                    ...c,
                    variants: Array.isArray(c.variants)
                      ? c.variants.map((v) => {
                          const d = byVariant.get(String(v.id)) || 0;
                          return d ? { ...v, quantity_available: Math.max(0, Number(v.quantity_available || 0) - d) } : v;
                        })
                      : c.variants,
                  }))
                : prod.colors;
              return { ...prod, stockCount: Math.max(0, Number(prod.stockCount || 0) - pDelta), colors };
            })
          : prev
      );
    }
    saasApi
      .getPublicStorefront(activeSlug, { fresh: true })
      .then((updated) => {
        if (Array.isArray(updated?.products)) setLiveProducts(updated.products);
      })
      .catch(() => {});
    return result;
  };

  const handleFetchOrderStatuses = (ordersList) => saasApi.getPublicStorefrontOrderStatuses(activeSlug, ordersList);
  const handleSubmitReturnExchange = (orderId, body) => saasApi.createPublicReturnExchange(activeSlug, orderId, body);
  const handleCreatePwaHandoff = (payload) => saasApi.createStorefrontPwaHandoff(activeSlug, payload);
  const handleLoadPwaHandoff = (token) => saasApi.getStorefrontPwaHandoff(activeSlug, token);

  const publicStoreUrl = `${window.location.origin}/shop/${activeSlug || DEFAULT_SLUG}`;

  useEffect(() => {
    if (!launchModalOpen) return undefined;
    let active = true;
    import('qrcode')
      .then(({ default: QRCode }) =>
        QRCode.toDataURL(publicStoreUrl, { width: 240, margin: 2, color: { dark: '#0F172A', light: '#FFFFFF' } })
      )
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [launchModalOpen, publicStoreUrl]);

  const handleCopyLink = async () => {
    if (await copyText(publicStoreUrl)) toast.success('تم نسخ رابط المتجر');
    else toast.error('تعذر النسخ التلقائي، انسخ الرابط يدوياً');
  };

  // ===================== العرض =====================
  if (loadError && !loading) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center bg-slate-50 p-6 text-center gap-4" dir="rtl">
        <div className="w-16 h-16 rounded-2xl bg-red-50 text-[#800000] flex items-center justify-center font-black text-2xl">!</div>
        <h1 className="text-lg font-black text-slate-900">{loadError}</h1>
        <button
          type="button"
          onClick={loadData}
          className="px-5 py-2.5 rounded-xl bg-[#800000] text-white text-sm font-bold hover:opacity-95"
        >
          إعادة المحاولة
        </button>
      </div>
    );
  }

  if (!isBuilder) {
    return (
      <div className="min-h-[100dvh] w-full bg-slate-100 flex justify-center" dir="rtl">
        <div
          data-testid="shop-viewport"
          className="w-full max-w-[430px] md:max-w-none h-[100dvh] bg-white flex flex-col shadow-xl md:shadow-none relative overflow-hidden"
        >
          <div className="flex-1 min-h-0 relative overflow-hidden">
            {loading ? (
              <Spinner />
            ) : (
              <Suspense fallback={<Spinner />}>
                <StorePreviewCanvas
                  config={storeConfig}
                  updateConfig={null}
                  mode="live"
                  liveProducts={liveProducts}
                  storeIdentifier={activeSlug}
                  onPlaceOrder={handlePlaceRealOrder}
                  onFetchOrderStatuses={handleFetchOrderStatuses}
                  onSubmitReturnExchange={handleSubmitReturnExchange}
                  onCreatePwaHandoff={handleCreatePwaHandoff}
                  onLoadPwaHandoff={handleLoadPwaHandoff}
                  storeMeta={storeMeta}
                />
              </Suspense>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-[100dvh] w-full bg-slate-100 flex justify-center overflow-hidden" dir="rtl">
      <div className="w-full max-w-[430px] h-[100dvh] bg-white flex flex-col overflow-hidden shadow-xl relative">
        <div className="shrink-0 h-14 px-3 bg-white/95 backdrop-blur-md border-b border-slate-200 flex items-center justify-between z-30">
          <button
            type="button"
            onClick={handleBackToApp}
            disabled={isSavingConfig || isUploadingImage}
            className="w-10 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-60 text-[#0F172A] flex items-center justify-center"
            title="العودة لإعدادات المتجر"
            aria-label="العودة لإعدادات المتجر"
          >
            <ArrowRight className="w-5 h-5" />
          </button>
          <div className="flex flex-col items-center min-w-0 px-2">
            <span className="text-xs font-black text-slate-800 truncate max-w-[160px]">
              {storeConfig.initial?.storeName || 'متجر بيلاجو'}
            </span>
            <span data-testid="builder-save-status" className="text-[10px] font-bold text-slate-400">
              {isUploadingImage
                ? 'جاري رفع الصورة...'
                : saveStatus === 'saving'
                ? 'جاري الحفظ...'
                : saveStatus === 'saved'
                ? 'تم الحفظ'
                : saveStatus === 'error'
                ? 'لم يُحفظ — أعد المحاولة'
                : ''}
            </span>
          </div>
          <button
            type="button"
            data-testid="launch-store-btn"
            onClick={handleLaunchStore}
            disabled={isSavingConfig || isUploadingImage || loading}
            className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-black flex items-center gap-1.5 shadow-sm"
          >
            <Rocket className="w-4 h-4 shrink-0" />
            <span>{isSavingConfig ? 'جاري الحفظ...' : 'حفظ ونشر'}</span>
          </button>
        </div>

        <div className="flex-1 min-h-0 w-full relative overflow-hidden">
          {loading ? (
            <Spinner />
          ) : (
            <Suspense fallback={<Spinner />}>
              <StorePreviewCanvas
                config={storeConfig}
                updateConfig={updateConfig}
                mode="builder"
                activeSection={customizerOpen ? activeSection : null}
                onSelectSection={handleSelectSectionFromCanvas}
                liveProducts={liveProducts}
                storeIdentifier={activeSlug}
                storeMeta={storeMeta}
              />
            </Suspense>
          )}

          {!loading && !customizerOpen && (
            <div className="absolute inset-x-3 bottom-4 z-40">
              <div className="w-full p-2 rounded-2xl bg-white/85 backdrop-blur-md border border-slate-200/80 shadow-xl flex items-center">
                <button
                  type="button"
                  data-testid="open-customizer-btn"
                  onClick={() => setCustomizerOpen(true)}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#800000] hover:bg-[#660000] text-white text-xs font-black flex items-center justify-center gap-2 shadow-sm"
                >
                  <SlidersHorizontal className="w-4 h-4 shrink-0" />
                  <span>تعديل المتجر</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {customizerOpen && (
          <Suspense fallback={null}>
            <BottomCustomizerSheet
              config={storeConfig}
              updateConfig={updateConfig}
              activeSection={activeSection}
              setActiveSection={setActiveSection}
              onClose={() => setCustomizerOpen(false)}
              onFinishStore={handleLaunchStore}
              onUploadImage={handleUploadStorefrontImage}
              onUploadingChange={setIsUploadingImage}
              isSaving={isSavingConfig}
              saveStatus={saveStatus}
              onRetrySave={handleRetrySave}
              onResetSection={handleResetSection}
              onResetAll={handleResetAll}
              catalogNames={builderCatalogNames}
            />
          </Suspense>
        )}

        {launchModalOpen && (
          <div
            className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4"
            onClick={() => setLaunchModalOpen(false)}
          >
            <div
              className="w-full max-w-sm bg-white rounded-3xl p-6 shadow-2xl text-right space-y-4"
              onClick={(e) => e.stopPropagation()}
              data-testid="launch-modal"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-black text-slate-900">متجرك منشور الآن 🎉</h3>
                  <p className="text-xs font-bold text-slate-500 mt-1">شارك الرابط أو رمز QR مع زبائنك</p>
                </div>
                <button
                  type="button"
                  onClick={() => setLaunchModalOpen(false)}
                  className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-400"
                  aria-label="إغلاق"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {qrDataUrl && (
                <img src={qrDataUrl} alt="رمز QR للمتجر" className="w-40 h-40 mx-auto rounded-xl border border-slate-100" />
              )}
              <div className="flex items-center gap-2 p-2 rounded-xl bg-slate-50 border border-slate-200" dir="ltr">
                <span className="flex-1 text-[11px] font-mono text-slate-700 truncate">{publicStoreUrl}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="h-11 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-black flex items-center justify-center gap-1.5"
                >
                  <Copy className="w-4 h-4" /> نسخ الرابط
                </button>
                <a
                  href={publicStoreUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="h-11 rounded-xl bg-[#800000] hover:bg-[#660000] text-white text-xs font-black flex items-center justify-center gap-1.5"
                >
                  <ExternalLink className="w-4 h-4" /> فتح المتجر
                </a>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
