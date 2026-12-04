import React, { useState, useEffect, useCallback, Suspense, lazy } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, Save, Copy, Check, ExternalLink, SlidersHorizontal, Loader2 } from 'lucide-react';
import { toast } from 'react-hot-toast';
import { saasApi } from '../api/saasApi';
import { DEFAULT_STORE_CONFIG, SAMPLE_PRODUCTS, mergeStoreConfig } from './MatjariLanding/data/builderDefaults';
import { loadBuilderFonts } from '../utils/loadBuilderFonts';
import { applyStorefrontPwaHead } from '../utils/storefrontPwa';

const StorePreviewCanvas = lazy(() => import('./MatjariLanding/components/StorePreviewCanvas'));
const BottomCustomizerSheet = lazy(() => import('./MatjariLanding/components/BottomCustomizerSheet'));

function buildMergedConfig(profile = {}, cfg = {}) {
  const baseTheme =
    (cfg?.store_theme && typeof cfg.store_theme === 'object' ? cfg.store_theme : null) ||
    (cfg?.theme_json && typeof cfg.theme_json === 'object' ? cfg.theme_json : null) ||
    {};

  return mergeStoreConfig({
    ...DEFAULT_STORE_CONFIG,
    ...baseTheme,
    storeName: profile?.store_name || cfg?.store_name || baseTheme.storeName || 'بيلاجو',
    storeTagline: profile?.store_tagline || cfg?.store_tagline || baseTheme.storeTagline || '',
    storeCategory: cfg?.store_category || profile?.store_category || baseTheme.storeCategory || 'ملابس وأزياء',
    logoUrl: profile?.logo_url || cfg?.logo_url || baseTheme.logoUrl || null,
    primaryColor: cfg?.primary_color || profile?.primary_color || baseTheme.primaryColor || '#800000',
    fontFamily: cfg?.font_family || baseTheme.fontFamily || 'Tajawal',
    deliveryFee:
      cfg?.delivery_fee !== undefined && cfg?.delivery_fee !== null
        ? Number(cfg.delivery_fee)
        : Number(baseTheme.deliveryFee ?? 10),
    showFilters: cfg?.show_filters !== undefined ? Boolean(cfg.show_filters) : baseTheme.showFilters !== false,
    showPrices: profile?.show_prices_in_catalog !== false,
    phones: Array.isArray(profile?.phones) && profile.phones.length ? profile.phones : baseTheme.phones || [],
    branches: Array.isArray(profile?.branches) && profile.branches.length ? profile.branches : baseTheme.branches || [],
    socials: Array.isArray(profile?.socials) && profile.socials.length ? profile.socials : baseTheme.socials || [],
    whatsappNumber: profile?.whatsapp_number || cfg?.whatsapp_number || baseTheme.whatsappNumber || '',
    workingHours: profile?.working_hours || cfg?.working_hours || baseTheme.workingHours || '',
    invoicePolicy: profile?.invoice_policy || cfg?.invoice_policy || baseTheme.invoicePolicy || '',
    orderSuccessMessage: profile?.order_success_message || cfg?.order_success_message || baseTheme.orderSuccessMessage || '',
  });
}

export default function StorefrontPage({ mode = 'shop' }) {
  const navigate = useNavigate();
  const { storeSlug } = useParams();
  const isBuilder = mode === 'builder';
  const effectiveSlug = (storeSlug || 'bellagio').trim() || 'bellagio';

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [config, setConfig] = useState(() => mergeStoreConfig({ ...DEFAULT_STORE_CONFIG, storeName: 'بيلاجو', primaryColor: '#800000' }));
  const [products, setProducts] = useState([]);
  const [catalogs, setCatalogs] = useState([]);
  const [storeMeta, setStoreMeta] = useState(null);

  const [customizerOpen, setCustomizerOpen] = useState(true);
  const [saving, setSaving] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const publicData = await saasApi.getPublicStorefront(effectiveSlug, { fresh: true });
      const profile = publicData?.store || {};
      const sfCfg = publicData?.storefront_config || {};

      let merged = buildMergedConfig(profile, sfCfg);
      if (isBuilder) {
        try {
          const myCfg = await saasApi.getMyStorefrontConfig();
          merged = buildMergedConfig(profile, myCfg);
        } catch {
          // fallback to public config
        }
      }

      setStoreMeta(profile);
      setConfig(merged);
      setCatalogs(Array.isArray(publicData?.catalogs) ? publicData.catalogs : []);
      const realProducts = Array.isArray(publicData?.products) ? publicData.products : [];
      setProducts(realProducts.length > 0 ? realProducts : (isBuilder ? SAMPLE_PRODUCTS : []));

      if (merged.fontFamily) {
        loadBuilderFonts([merged.fontFamily]);
      }

      if (!isBuilder) {
        applyStorefrontPwaHead({
          storeName: merged.storeName || 'بيلاجو',
          storeSlug: profile?.store_slug || effectiveSlug,
          logoUrl: merged.logoUrl || null,
          primaryColor: merged.primaryColor || '#800000',
        });
      }
    } catch (err) {
      const msg = err?.response?.data?.detail || 'تعذر تحميل المتجر الإلكتروني حالياً.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [effectiveSlug, isBuilder]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const updateConfig = useCallback((section, patch) => {
    setConfig((prev) => {
      if (typeof section === 'string' && patch && typeof patch === 'object' && prev[section] && typeof prev[section] === 'object' && !Array.isArray(prev[section])) {
        return { ...prev, [section]: { ...prev[section], ...patch } };
      }
      if (typeof section === 'string') {
        return { ...prev, [section]: patch };
      }
      if (section && typeof section === 'object') {
        return { ...prev, ...section };
      }
      return prev;
    });
  }, []);

  const handleSaveBuilder = async () => {
    setSaving(true);
    try {
      await saasApi.updateMyStorefrontConfig({
        store_theme: config,
        primary_color: config.primaryColor,
        font_family: config.fontFamily,
        delivery_fee: config.deliveryFee,
        show_filters: config.showFilters,
        is_customization_completed: true,
      });
      toast.success('تم حفظ ونشر تصميم متجر بيلاجو بنجاح');
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'تعذر حفظ التصميم');
    } finally {
      setSaving(false);
    }
  };

  const publicShopUrl = `${window.location.origin}/shop/${storeMeta?.store_slug || effectiveSlug}`;

  const handleCopyShopLink = async () => {
    try {
      await navigator.clipboard.writeText(publicShopUrl);
      setCopiedLink(true);
      toast.success('تم نسخ رابط المتجر الإلكتروني');
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      toast.error('تعذر نسخ الرابط');
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 gap-3" dir="rtl">
        <Loader2 className="w-9 h-9 text-[#800000] animate-spin" />
        <p className="text-sm font-bold text-slate-600">جاري تحميل متجر بيلاجو...</p>
      </div>
    );
  }

  if (error && !isBuilder) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 p-6 text-center gap-4" dir="rtl">
        <div className="w-16 h-16 rounded-2xl bg-red-50 text-[#800000] flex items-center justify-center font-black text-2xl">
          !
        </div>
        <h1 className="text-lg font-black text-slate-900">{error}</h1>
        <button
          onClick={loadData}
          className="px-5 py-2.5 rounded-xl bg-[#800000] text-white text-sm font-bold hover:opacity-95"
        >
          إعادة المحاولة
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-100" dir="rtl">
      {isBuilder && (
        <div className="sticky top-0 z-50 bg-white/95 backdrop-blur-md border-b border-slate-200 px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2 shadow-sm">
          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate('/online-store')}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors"
            >
              <ArrowRight className="w-4 h-4" />
              <span>رجوع</span>
            </button>
            <button
              onClick={() => setCustomizerOpen((v) => !v)}
              className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition-colors ${
                customizerOpen ? 'bg-[#800000]/10 text-[#800000]' : 'bg-slate-100 text-slate-700'
              }`}
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span className="hidden sm:inline">أدوات التصميم</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleCopyShopLink}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold"
              title="نسخ رابط المتجر"
            >
              {copiedLink ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
              <span className="hidden sm:inline">نسخ الرابط</span>
            </button>
            <a
              href={publicShopUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-bold"
            >
              <ExternalLink className="w-4 h-4" />
              <span className="hidden md:inline">معاينة</span>
            </a>
            <button
              onClick={handleSaveBuilder}
              disabled={saving}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#800000] hover:bg-[#6a0000] text-white text-xs font-black shadow-sm disabled:opacity-60"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              <span>{saving ? 'جاري الحفظ...' : 'حفظ ونشر'}</span>
            </button>
          </div>
        </div>
      )}

      <Suspense
        fallback={
          <div className="min-h-[60vh] flex items-center justify-center">
            <Loader2 className="w-8 h-8 text-[#800000] animate-spin" />
          </div>
        }
      >
        <StorePreviewCanvas
          config={config}
          products={products}
          catalogs={catalogs}
          isLiveShop={!isBuilder}
          storeIdentifier={storeMeta?.store_slug || effectiveSlug}
          storeSlug={storeMeta?.store_slug || effectiveSlug}
          storeInfo={storeMeta}
          onOrderSuccess={loadData}
        />

        {isBuilder && customizerOpen && (
          <BottomCustomizerSheet
            isOpen={customizerOpen}
            onClose={() => setCustomizerOpen(false)}
            config={config}
            setConfig={setConfig}
            updateConfig={updateConfig}
            onSave={handleSaveBuilder}
            saving={saving}
          />
        )}
      </Suspense>
    </div>
  );
}
