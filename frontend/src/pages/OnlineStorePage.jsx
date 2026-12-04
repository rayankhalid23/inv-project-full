import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Store as StoreIcon,
  Palette,
  SlidersHorizontal,
  ChevronLeft,
  ChevronRight,
  Save,
  RefreshCw,
  Image as ImageIcon,
  Crop,
  Plus,
  Trash2,
  Phone,
  MessageCircle,
  MapPin,
  Share2,
  FileText,
  Eye,
  Sparkles,
  Copy,
  Check,
  ExternalLink,
  Clock,
} from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { useAuth } from '../context/AuthContext';
import { saasApi } from '../api/saasApi';
import { mediaUrl, onImageError } from '../utils/media';
import LogoCropperModal from './MatjariLanding/components/LogoCropperModal';
import UnsavedChangesModal from '../components/common/UnsavedChangesModal';
import { useUnsavedChangesGuard } from '../context/UnsavedChangesContext';

const SOCIAL_PLATFORMS = [
  { id: 'soc-fb', label: 'فيسبوك', placeholder: '@page أو رابط فيسبوك' },
  { id: 'soc-ig', label: 'إنستغرام', placeholder: '@username' },
  { id: 'soc-snap', label: 'سناب شات', placeholder: '@username' },
  { id: 'soc-tt', label: 'تيك توك', placeholder: '@username' },
];

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.readAsDataURL(file);
  });
}

function dataUrlToFile(dataUrl, filename = 'store-logo.png') {
  try {
    const [header, b64] = dataUrl.split(',');
    const mime = (header.match(/data:([^;]+);/) || [])[1] || 'image/png';
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) arr[i] = bin.charCodeAt(i);
    return new File([arr], filename, { type: mime });
  } catch {
    return null;
  }
}

const parsePolicyPoints = (text) => {
  if (!text) return [];
  return String(text)
    .split('\n')
    .map((line) => line.trim().replace(/^[•\-*]\s*/, ''))
    .filter((line) => line.length > 0)
    .slice(0, 5);
};

const formatPolicyPoints = (points) =>
  points
    .slice(0, 5)
    .map((p) => String(p || '').trim())
    .filter(Boolean)
    .map((p) => `• ${p}`)
    .join('\n');

const normalizePhonesDraft = (st) => {
  const fromArr = Array.isArray(st?.phones)
    ? st.phones
        .filter((p) => p && String(p.number || '').trim())
        .map((p, idx) => ({
          id: p.id || `ph-${idx + 1}`,
          number: String(p.number || '').trim(),
          label: String(p.label || '').trim(),
        }))
    : [];
  if (fromArr.length > 0) return fromArr;
  const fallback = [];
  if (String(st?.phone_primary || '').trim()) {
    fallback.push({ id: 'ph-1', number: String(st.phone_primary).trim(), label: '' });
  }
  if (String(st?.phone_secondary || '').trim()) {
    fallback.push({ id: 'ph-2', number: String(st.phone_secondary).trim(), label: '' });
  }
  return fallback.length > 0 ? fallback : [{ id: 'ph-1', number: '', label: '' }];
};

const normalizeBranchesDraft = (st) => {
  const fromArr = Array.isArray(st?.branches)
    ? st.branches
        .filter((b) => b && (String(b.name || '').trim() || String(b.address || '').trim()))
        .map((b, idx) => ({
          id: b.id || `br-${idx + 1}`,
          name: String(b.name || '').trim(),
          address: String(b.address || '').trim(),
          mapUrl: String(b.mapUrl || '').trim(),
        }))
    : [];
  if (fromArr.length > 0) return fromArr;
  const lines = String(st?.address || '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, 5);
  if (lines.length > 0) {
    return lines.map((line, idx) => ({ id: `br-${idx + 1}`, name: '', address: line, mapUrl: '' }));
  }
  return [{ id: 'br-1', name: '', address: '', mapUrl: '' }];
};

const normalizeSocialsDraft = (st) => {
  const src = Array.isArray(st?.socials) ? st.socials : [];
  const map = new Map(src.filter((s) => s && s.id).map((s) => [s.id, s]));
  return SOCIAL_PLATFORMS.map((pl) => {
    const existing = map.get(pl.id);
    const handle = String(existing?.handle || '').trim();
    return {
      id: pl.id,
      label: pl.label,
      handle,
      enabled: Boolean(existing?.enabled && handle),
    };
  });
};

const extractWhatsapp = (st) => {
  if (st?.whatsapp_number !== undefined && st?.whatsapp_number !== null) {
    return String(st.whatsapp_number).trim();
  }
  const src = Array.isArray(st?.socials) ? st.socials : [];
  const wa = src.find((s) => s?.id === 'soc-wa');
  return wa && wa.handle ? String(wa.handle).trim() : '';
};

const serializeDraftForCompare = (draft) =>
  JSON.stringify({
    store_name: String(draft.store_name || ''),
    store_tagline: String(draft.store_tagline || ''),
    whatsapp_number: String(draft.whatsapp_number || ''),
    working_hours: String(draft.working_hours || ''),
    order_success_message: String(draft.order_success_message || ''),
    show_prices_in_catalog: Boolean(draft.show_prices_in_catalog),
    clear_logo: Boolean(draft.clear_logo),
    policies: formatPolicyPoints(draft.policies || []),
    phones: (draft.phones || [])
      .map((p) => ({
        number: String(p.number || '').trim(),
        label: String(p.label || '').trim(),
      }))
      .filter((p) => p.number || p.label),
    branches: (draft.branches || [])
      .map((b) => ({
        name: String(b.name || '').trim(),
        address: String(b.address || '').trim(),
        mapUrl: String(b.mapUrl || '').trim(),
      }))
      .filter((b) => b.name || b.address || b.mapUrl),
    socials: (draft.socials || []).map((s) => ({
      id: s.id,
      handle: String(s.handle || '').trim(),
      enabled: Boolean(s.enabled && String(s.handle || '').trim()),
    })),
  });

const OnlineStorePage = () => {
  const { user, updateUserData } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const isBasicsView =
    location.pathname.endsWith('/basics') ||
    new URLSearchParams(location.search).get('view') === 'basics';

  const buildEmptyDraft = useCallback(
    () => ({
      store_name: user?.store_name || 'متجري',
      store_tagline: '',
      logo_url: user?.store_logo || null,
      whatsapp_number: '',
      working_hours: '',
      order_success_message: '',
      show_prices_in_catalog: true,
      clear_logo: false,
      policies: [],
      phones: [{ id: 'ph-1', number: '', label: '' }],
      branches: [{ id: 'br-1', name: '', address: '', mapUrl: '' }],
      socials: SOCIAL_PLATFORMS.map((p) => ({
        id: p.id,
        label: p.label,
        handle: '',
        enabled: false,
      })),
    }),
    [user?.store_name, user?.store_logo]
  );

  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [logoUploading, setLogoUploading] = useState(false);
  const [logoCropOpen, setLogoCropOpen] = useState(false);
  const [rawLogoSrc, setRawLogoSrc] = useState('');
  const [logoCropState, setLogoCropState] = useState({ zoom: 1, offsetX: 0, offsetY: 0 });
  const [copiedLink, setCopiedLink] = useState(false);
  const [storeSlug, setStoreSlug] = useState(
    (user?.store_slug || '').trim() || (user?.store_id ? String(user.store_id) : '')
  );

  const [draft, setDraft] = useState(buildEmptyDraft);
  const [savedSnapshot, setSavedSnapshot] = useState(buildEmptyDraft);

  const loadStoreBasics = useCallback(async () => {
    try {
      setLoading(true);
      const res = await saasApi.getStoreSettings();
      const st = res?.store;
      if (st) {
        const next = {
          store_name: st.store_name || 'متجري',
          store_tagline: st.store_tagline || '',
          logo_url: st.logo_url || null,
          whatsapp_number: extractWhatsapp(st),
          working_hours: st.working_hours || '',
          order_success_message: st.order_success_message || '',
          show_prices_in_catalog: st.show_prices_in_catalog !== false,
          clear_logo: false,
          policies: parsePolicyPoints(st.invoice_policy),
          phones: normalizePhonesDraft(st),
          branches: normalizeBranchesDraft(st),
          socials: normalizeSocialsDraft(st),
        };
        setDraft(next);
        setSavedSnapshot(next);
        if (st.store_slug) setStoreSlug(st.store_slug);
      }
    } catch (err) {
      console.error('Error loading store basics:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadStoreBasics();
  }, [loadStoreBasics]);

  const isDirty = useMemo(
    () => isBasicsView && serializeDraftForCompare(draft) !== serializeDraftForCompare(savedSnapshot),
    [isBasicsView, draft, savedSnapshot]
  );

  const handleDiscard = ({ silent = false } = {}) => {
    setDraft(savedSnapshot);
    if (!silent) {
      toast('تم تجاهل التعديلات غير المحفوظة');
    }
  };

  const handleSave = async () => {
    if (!String(draft.store_name || '').trim()) {
      toast.error('يرجى إدخال اسم المتجر');
      return false;
    }

    const cleanPhones = (draft.phones || [])
      .map((p, idx) => ({
        id: p.id || `ph-${idx + 1}`,
        number: String(p.number || '').trim(),
        label: String(p.label || '').trim(),
      }))
      .filter((p) => p.number);

    const cleanBranches = (draft.branches || [])
      .map((b, idx) => ({
        id: b.id || `br-${idx + 1}`,
        name: String(b.name || '').trim(),
        address: String(b.address || '').trim(),
        mapUrl: String(b.mapUrl || '').trim(),
      }))
      .filter((b) => b.name || b.address);

    const cleanWhatsapp = String(draft.whatsapp_number || '').trim();
    const cleanSocials = [
      ...(draft.socials || []).map((s) => ({
        id: s.id,
        label: s.label,
        handle: String(s.handle || '').trim(),
        enabled: Boolean(s.enabled && String(s.handle || '').trim()),
      })),
      {
        id: 'soc-wa',
        label: 'واتساب',
        handle: cleanWhatsapp,
        enabled: Boolean(cleanWhatsapp),
      },
    ];

    const formattedPolicies = formatPolicyPoints(draft.policies || []);
    const joinedAddress = cleanBranches
      .map((b) => [b.name, b.address].filter(Boolean).join(' - '))
      .join('\n');

    const payload = {
      store_name: String(draft.store_name).trim(),
      store_tagline: String(draft.store_tagline || '').trim(),
      phone_primary: cleanPhones[0]?.number || '',
      phone_secondary: cleanPhones[1]?.number || '',
      address: joinedAddress,
      invoice_policy: formattedPolicies,
      show_prices_in_catalog: Boolean(draft.show_prices_in_catalog),
      clear_logo: Boolean(draft.clear_logo),
      whatsapp_number: cleanWhatsapp,
      phones: cleanPhones,
      branches: cleanBranches,
      socials: cleanSocials,
      order_success_message: String(draft.order_success_message || '').trim(),
      working_hours: String(draft.working_hours || '').trim(),
    };

    setSaving(true);
    const tid = toast.loading('جاري حفظ البيانات الأساسية للمتجر...');
    try {
      const res = await saasApi.updateStoreSettings(payload);
      const nextLogo =
        res?.logo_url !== undefined ? res.logo_url : draft.clear_logo ? null : draft.logo_url;
      const nextSaved = {
        store_name: payload.store_name,
        store_tagline: payload.store_tagline,
        logo_url: nextLogo,
        whatsapp_number: cleanWhatsapp,
        working_hours: payload.working_hours,
        order_success_message: payload.order_success_message,
        show_prices_in_catalog: payload.show_prices_in_catalog,
        clear_logo: false,
        policies: parsePolicyPoints(formattedPolicies),
        phones: cleanPhones.length > 0 ? cleanPhones : [{ id: 'ph-1', number: '', label: '' }],
        branches:
          cleanBranches.length > 0
            ? cleanBranches
            : [{ id: 'br-1', name: '', address: '', mapUrl: '' }],
        socials: SOCIAL_PLATFORMS.map((pl) => {
          const matched = cleanSocials.find((s) => s.id === pl.id);
          return {
            id: pl.id,
            label: pl.label,
            handle: matched?.handle || '',
            enabled: Boolean(matched?.enabled),
          };
        }),
      };
      setDraft(nextSaved);
      setSavedSnapshot(nextSaved);
      updateUserData({
        ...user,
        store_name: nextSaved.store_name,
        store_logo: nextSaved.logo_url,
      });
      toast.success(res?.message || 'تم حفظ البيانات الأساسية للمتجر بنجاح', { id: tid });
      return true;
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'تعذر حفظ البيانات الأساسية للمتجر', { id: tid });
      return false;
    } finally {
      setSaving(false);
    }
  };

  const { modalProps: unsavedModalProps } = useUnsavedChangesGuard({
    when: isDirty,
    onSave: handleSave,
    onDiscard: () => handleDiscard({ silent: false }),
  });

  // --- رفع وقص وإزالة الشعار ---
  const uploadLogoFile = async (file) => {
    setLogoUploading(true);
    const tid = toast.loading('جاري رفع شعار المتجر...');
    try {
      const res = await saasApi.uploadStoreLogo(file);
      setDraft((prev) => ({ ...prev, logo_url: res.logo_url, clear_logo: false }));
      setSavedSnapshot((prev) => ({ ...prev, logo_url: res.logo_url, clear_logo: false }));
      updateUserData({ ...user, store_logo: res.logo_url });
      toast.success(res?.message || 'تم رفع الشعار بنجاح!', { id: tid });
    } catch (err) {
      toast.error(err?.response?.data?.detail || 'فشل رفع الشعار', { id: tid });
    } finally {
      setLogoUploading(false);
    }
  };

  const handleLogoFileSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type || !file.type.startsWith('image/')) {
      toast.error('يرجى اختيار ملف صورة صالح (PNG أو JPG أو WebP).');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error('حجم الصورة كبير جداً، يرجى اختيار صورة أقل من 10 ميجابايت.');
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      if (!dataUrl) {
        await uploadLogoFile(file);
        return;
      }
      setRawLogoSrc(dataUrl);
      setLogoCropState({ zoom: 1, offsetX: 0, offsetY: 0 });
      setLogoCropOpen(true);
    } catch {
      await uploadLogoFile(file);
    }
  };

  const handleCropperChangeImage = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type || !file.type.startsWith('image/')) {
      toast.error('يرجى اختيار ملف صورة صالح.');
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      if (dataUrl) {
        setRawLogoSrc(dataUrl);
        setLogoCropState({ zoom: 1, offsetX: 0, offsetY: 0 });
      }
    } catch {
      toast.error('تعذر قراءة الصورة المختارة.');
    }
  };

  const handleLogoCropApply = async (croppedDataUrl, nextState) => {
    setLogoCropState(nextState || { zoom: 1, offsetX: 0, offsetY: 0 });
    setLogoCropOpen(false);
    const file = dataUrlToFile(croppedDataUrl, 'store-logo.png');
    if (!file) {
      toast.error('تعذر تجهيز الشعار المقصوص');
      return;
    }
    await uploadLogoFile(file);
  };

  const handleRemoveLogo = () => {
    setDraft((prev) => ({ ...prev, logo_url: null, clear_logo: true }));
  };

  const handlePreviewSamplePdf = async () => {
    window.open(storefrontUrl || '/shop/bellagio', '_blank', 'noopener,noreferrer');
  };

  const storefrontUrl = storeSlug
    ? `${typeof window !== 'undefined' && window.location?.origin ? window.location.origin : ''}/shop/${storeSlug}`
    : '';

  const handleCopyStoreLink = async () => {
    if (!storefrontUrl) {
      toast.error('رابط المتجر غير متوفر حالياً');
      return;
    }
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(storefrontUrl);
      }
      setCopiedLink(true);
      toast.success('تم نسخ رابط المتجر الإلكتروني');
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      toast.error('تعذر نسخ رابط المتجر');
    }
  };

  const resolvedLogoSrc = draft.logo_url ? mediaUrl(draft.logo_url) : null;
  const storeInitial = (draft.store_name || user?.store_name || 'م').trim().charAt(0).toUpperCase();

  // =========================================================================
  // 1. بوابة المتجر الإلكتروني: خياران واضحان (البيانات الأساسية | شكل المتجر)
  // =========================================================================
  if (!isBasicsView) {
    return (
      <div
        data-testid="online-store-hub"
        className="h-full overflow-y-auto px-3 sm:px-5 md:px-6 lg:px-8 py-5 sm:py-7"
        dir="rtl"
      >
        <div className="max-w-4xl mx-auto space-y-6 pb-8 animate-in fade-in duration-300">
          {/* رأس المتجر مع رابط المعاينة والنسخ */}
          <div className="bg-white rounded-3xl border border-slate-200/80 p-5 sm:p-6 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5 min-w-0">
              {resolvedLogoSrc ? (
                <img
                  src={resolvedLogoSrc}
                  alt={draft.store_name}
                  onError={onImageError}
                  className="w-14 h-14 rounded-2xl object-cover border border-slate-200 bg-white shrink-0"
                />
              ) : (
                <div className="w-14 h-14 rounded-2xl bg-[#800000] text-white flex items-center justify-center font-black text-xl shrink-0">
                  {storeInitial}
                </div>
              )}
              <div className="min-w-0">
                <h1 className="text-lg sm:text-xl font-black text-slate-900 truncate">
                  المتجر الإلكتروني
                </h1>
                <p className="text-xs sm:text-sm font-bold text-slate-500 truncate mt-0.5">
                  {draft.store_name} — اختر ما تريد تعديله في متجرك
                </p>
              </div>
            </div>

            {storefrontUrl && (
              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <button
                  type="button"
                  data-testid="store-hub-copy-link-btn"
                  onClick={handleCopyStoreLink}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? 'تم النسخ' : 'نسخ رابط المتجر'}</span>
                </button>
                <button
                  type="button"
                  data-testid="store-hub-open-shop-btn"
                  onClick={() => navigate(`/shop/${storeSlug}`)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#800000]/10 hover:bg-[#800000] text-[#800000] hover:text-white text-xs font-black transition cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>فتح المتجر</span>
                </button>
              </div>
            )}
          </div>

          {/* الخياران الرئيسيان */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* الخيار 1: تعديل البيانات الأساسية */}
            <button
              type="button"
              data-testid="store-hub-basics-card"
              onClick={() => navigate('/online-store/basics')}
              className="group text-right bg-white rounded-3xl border border-slate-200/80 hover:border-[#800000]/50 p-6 shadow-2xs hover:shadow-md transition-all cursor-pointer flex flex-col justify-between gap-5"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="w-12 h-12 rounded-2xl bg-[#800000]/10 text-[#800000] group-hover:bg-[#800000] group-hover:text-white flex items-center justify-center transition-colors">
                    <SlidersHorizontal className="w-6 h-6" />
                  </div>
                  <ChevronLeft className="w-5 h-5 text-slate-300 group-hover:text-[#800000] group-hover:-translate-x-1 transition-all" />
                </div>

                <div className="space-y-1.5">
                  <h2 className="text-base sm:text-lg font-black text-slate-900">
                    تعديل البيانات الأساسية
                  </h2>
                  <p className="text-xs sm:text-[13px] text-slate-500 leading-relaxed">
                    إدارة هوية ومعلومات متجرك من مكان واحد موحّد للفواتير والمتجر الإلكتروني:
                  </p>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {[
                    'اسم المتجر والشعار',
                    'السياسات',
                    'أرقام الهواتف',
                    'رقم الواتساب',
                    'الأماكن والفروع',
                    'السوشيال ميديا',
                    'رسالة إتمام الطلب',
                  ].map((tag) => (
                    <span
                      key={tag}
                      className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200/70 text-[11px] font-bold text-slate-600"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs font-black text-[#800000]">
                <span>فتح البيانات الأساسية</span>
                <ChevronLeft className="w-4 h-4" />
              </div>
            </button>

            {/* الخيار 2: تعديل شكل المتجر */}
            <button
              type="button"
              data-testid="store-hub-appearance-card"
              onClick={() => navigate('/store-builder')}
              className="group text-right bg-white rounded-3xl border border-slate-200/80 hover:border-[#800000]/50 p-6 shadow-2xs hover:shadow-md transition-all cursor-pointer flex flex-col justify-between gap-5"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="w-12 h-12 rounded-2xl bg-slate-900/8 text-slate-800 group-hover:bg-[#800000] group-hover:text-white flex items-center justify-center transition-colors">
                    <Palette className="w-6 h-6" />
                  </div>
                  <ChevronLeft className="w-5 h-5 text-slate-300 group-hover:text-[#800000] group-hover:-translate-x-1 transition-all" />
                </div>

                <div className="space-y-1.5">
                  <h2 className="text-base sm:text-lg font-black text-slate-900">
                    تعديل شكل المتجر
                  </h2>
                  <p className="text-xs sm:text-[13px] text-slate-500 leading-relaxed">
                    خصّص التصميم والمظهر العام لمتجرك الإلكتروني بمعاينة حيّة ومباشرة للزبون:
                  </p>
                </div>

                <div className="flex flex-wrap gap-1.5">
                  {[
                    'الألوان والخطوط',
                    'قوالب الهيدر',
                    'الواجهة الرئيسية',
                    'عرض المنتجات',
                    'تفاصيل المنتج',
                    'قالب التذييل',
                  ].map((tag) => (
                    <span
                      key={tag}
                      className="px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200/70 text-[11px] font-bold text-slate-600"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-xs font-black text-slate-900 group-hover:text-[#800000] transition-colors">
                <span>فتح محرر المظهر</span>
                <ChevronLeft className="w-4 h-4" />
              </div>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 2. واجهة تعديل البيانات الأساسية للمتجر
  // =========================================================================
  return (
    <div
      data-testid="store-basics-page"
      className="h-full flex flex-col min-h-0 overflow-hidden"
      dir="rtl"
    >
      <div
        data-testid="store-basics-scroll-body"
        className="flex-1 min-h-0 overflow-y-auto px-3 sm:px-5 md:px-6 lg:px-8 py-4 sm:py-6"
      >
        <div className="max-w-4xl mx-auto space-y-5 pb-6 animate-in fade-in duration-300">
          {/* شريط العنوان والرجوع */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white px-4 py-3.5 rounded-2xl border border-slate-200/80 shadow-2xs">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                data-testid="store-basics-back-btn"
                onClick={() => navigate('/online-store')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-black transition cursor-pointer shrink-0"
              >
                <ChevronRight className="w-4 h-4" />
                <span>المتجر الإلكتروني</span>
              </button>
              <div className="min-w-0">
                <h1 className="text-sm sm:text-base font-black text-slate-900 truncate">
                  البيانات الأساسية للمتجر
                </h1>
                <p className="text-[11px] text-slate-500 hidden sm:block">
                  تظهر موحّدة في متجرك الإلكتروني، رأس التطبيق، والفواتير.
                </p>
              </div>
            </div>

            <button
              type="button"
              data-testid="store-basics-go-appearance-btn"
              onClick={() => navigate('/store-builder')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer shrink-0"
            >
              <Palette className="w-3.5 h-3.5 text-[#800000]" />
              <span>تعديل شكل المتجر</span>
            </button>
          </div>

          {loading && (
            <div className="text-center py-4 text-xs font-bold text-slate-400">
              جاري تحميل بيانات المتجر...
            </div>
          )}

          {/* 1. اسم المتجر والشعار */}
          <section
            id="store-basic-identity"
            className="bg-white rounded-3xl border border-slate-200/80 shadow-2xs p-5 sm:p-6 space-y-5"
          >
            <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
              <div className="w-9 h-9 rounded-xl bg-[#800000]/10 text-[#800000] flex items-center justify-center shrink-0">
                <StoreIcon className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-black text-slate-900">اسم المتجر والشعار</h2>
                <p className="text-xs text-slate-500">
                  الهوية الرسمية لمتجرك في الواجهة الإلكترونية والفواتير.
                </p>
              </div>
            </div>

            {/* الشعار */}
            <div className="flex flex-col sm:flex-row items-center gap-4 p-4 rounded-2xl bg-slate-50/90 border border-slate-200/70">
              <label
                className={`relative group cursor-pointer w-20 h-20 rounded-2xl bg-white flex items-center justify-center overflow-hidden shrink-0 shadow-2xs transition-all ${
                  resolvedLogoSrc
                    ? 'border border-slate-200 hover:border-slate-300'
                    : 'border-2 border-dashed border-slate-300 hover:border-[#800000]'
                }`}
              >
                <input
                  type="file"
                  accept="image/*"
                  data-testid="store-basics-logo-upload-input"
                  className="hidden"
                  onChange={handleLogoFileSelected}
                  disabled={logoUploading}
                />
                {logoUploading ? (
                  <RefreshCw className="w-7 h-7 text-[#800000] animate-spin" />
                ) : resolvedLogoSrc ? (
                  <>
                    <img
                      src={resolvedLogoSrc}
                      alt="شعار المتجر"
                      onError={onImageError}
                      className="w-full h-full object-contain p-1.5"
                    />
                    <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity text-white text-xs font-bold">
                      تغيير
                    </div>
                  </>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-1 text-slate-400 group-hover:text-[#800000] transition-colors p-2 text-center">
                    <ImageIcon className="w-7 h-7 stroke-[1.5]" />
                    <span className="text-[10px] font-bold">اختر شعار</span>
                  </div>
                )}
              </label>

              <div className="flex-1 text-center sm:text-right space-y-1.5">
                <h3 className="text-sm font-black text-slate-800">شعار المتجر (Logo)</h3>
                <p className="text-xs text-slate-500">
                  انقر على مربع الصورة لرفع وقصّ شعار متجرك — يُستخدم موحداً في المتجر الإلكتروني والفواتير.
                </p>
                {resolvedLogoSrc && (
                  <div className="flex items-center justify-center sm:justify-start gap-3 pt-0.5">
                    <button
                      type="button"
                      data-testid="store-basics-crop-logo-btn"
                      onClick={() => {
                        setRawLogoSrc(resolvedLogoSrc);
                        setLogoCropState({ zoom: 1, offsetX: 0, offsetY: 0 });
                        setLogoCropOpen(true);
                      }}
                      className="inline-flex items-center gap-1 text-xs font-bold text-slate-700 hover:text-[#800000] cursor-pointer"
                    >
                      <Crop className="w-3.5 h-3.5" />
                      <span>ضبط وقصّ الإطار</span>
                    </button>
                    <span className="text-slate-300">|</span>
                    <button
                      type="button"
                      data-testid="store-basics-remove-logo-btn"
                      onClick={handleRemoveLogo}
                      className="text-xs font-bold text-red-600 hover:text-red-700 underline cursor-pointer"
                    >
                      إزالة الشعار
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">اسم المتجر *</label>
                <input
                  type="text"
                  data-testid="store-basics-name-input"
                  value={draft.store_name}
                  onChange={(e) => setDraft((prev) => ({ ...prev, store_name: e.target.value }))}
                  placeholder="مثال: أزياء الأندلس الفاخرة"
                  className="w-full border border-slate-200 rounded-xl p-3 text-sm bg-slate-50 focus:bg-white focus:border-[#800000] outline-none transition"
                />
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700">
                  وصف قصير للمتجر (اختياري)
                </label>
                <input
                  type="text"
                  data-testid="store-basics-tagline-input"
                  value={draft.store_tagline}
                  onChange={(e) => setDraft((prev) => ({ ...prev, store_tagline: e.target.value }))}
                  placeholder="مثال: للملابس الجاهزة والأحذية الفاخرة"
                  className="w-full border border-slate-200 rounded-xl p-3 text-sm bg-slate-50 focus:bg-white focus:border-[#800000] outline-none transition"
                />
              </div>
            </div>
          </section>

          {/* 2. رقم الواتساب المستعمل + أرقام الهواتف */}
          <section
            id="store-basic-contacts"
            className="bg-white rounded-3xl border border-slate-200/80 shadow-2xs p-5 sm:p-6 space-y-5"
          >
            <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                <Phone className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-black text-slate-900">
                  رقم الواتساب وأرقام الهواتف
                </h2>
                <p className="text-xs text-slate-500">
                  تظهر في المتجر الإلكتروني، زر الطلب عبر واتساب، والفواتير.
                </p>
              </div>
            </div>

            {/* رقم الواتساب المستعمل */}
            <div className="p-4 rounded-2xl bg-emerald-50/50 border border-emerald-200/70 space-y-2">
              <label className="flex items-center gap-1.5 text-xs font-black text-emerald-900">
                <MessageCircle className="w-4 h-4 text-emerald-600" />
                <span>رقم الواتساب المستعمل للمتجر</span>
              </label>
              <input
                type="tel"
                dir="ltr"
                data-testid="store-basics-whatsapp-input"
                value={draft.whatsapp_number}
                onChange={(e) => setDraft((prev) => ({ ...prev, whatsapp_number: e.target.value }))}
                placeholder="091XXXXXXX"
                className="w-full border border-emerald-200 rounded-xl p-3 text-sm text-right bg-white focus:border-emerald-600 outline-none transition"
              />
              <p className="text-[11px] text-emerald-800/80">
                يُعتمد لزر الطلب عبر واتساب، والزر العائم، وأيقونة واتساب في التذييل.
              </p>
            </div>

            {/* أرقام الهواتف */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">أرقام الهواتف للتواصل</span>
                {(draft.phones || []).length < 5 && (
                  <button
                    type="button"
                    data-testid="store-basics-add-phone-btn"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        phones: [
                          ...(prev.phones || []),
                          { id: `ph-${Date.now()}`, number: '', label: '' },
                        ],
                      }))
                    }
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#800000]/10 text-[#800000] hover:bg-[#800000] hover:text-white text-xs font-bold transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة رقم</span>
                  </button>
                )}
              </div>

              {(draft.phones || []).map((ph, idx) => (
                <div key={ph.id} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="tel"
                    dir="ltr"
                    data-testid={`store-basics-phone-number-${idx}`}
                    value={ph.number}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        phones: prev.phones.map((item) =>
                          item.id === ph.id ? { ...item, number: e.target.value } : item
                        ),
                      }))
                    }
                    placeholder={idx === 0 ? 'رقم الهاتف الأساسي (091XXXXXXX)' : 'رقم إضافي (092XXXXXXX)'}
                    className="flex-1 border border-slate-200 rounded-xl px-3.5 py-2.5 text-sm text-right bg-slate-50 focus:bg-white focus:border-[#800000] outline-none transition"
                  />
                  <div className="flex items-center gap-2 sm:w-56">
                    <input
                      type="text"
                      value={ph.label}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          phones: prev.phones.map((item) =>
                            item.id === ph.id ? { ...item, label: e.target.value } : item
                          ),
                        }))
                      }
                      placeholder="توضيح (مثال: المبيعات)"
                      className="flex-1 border border-slate-200 rounded-xl px-3 py-2.5 text-xs sm:text-sm bg-slate-50 focus:bg-white focus:border-[#800000] outline-none transition"
                    />
                    {(draft.phones || []).length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            phones: prev.phones.filter((item) => item.id !== ph.id),
                          }))
                        }
                        title="حذف الرقم"
                        className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* 3. الأماكن والفروع وساعات العمل */}
          <section
            id="store-basic-locations"
            className="bg-white rounded-3xl border border-slate-200/80 shadow-2xs p-5 sm:p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center shrink-0">
                  <MapPin className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-black text-slate-900">الأماكن والفروع</h2>
                  <p className="text-xs text-slate-500">
                    موقع متجرك الرئيسي أو عناوين فروعك مع رابط الخريطة (اختياري).
                  </p>
                </div>
              </div>
              {(draft.branches || []).length < 5 && (
                <button
                  type="button"
                  data-testid="store-basics-add-branch-btn"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      branches: [
                        ...(prev.branches || []),
                        { id: `br-${Date.now()}`, name: '', address: '', mapUrl: '' },
                      ],
                    }))
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#800000]/10 text-[#800000] hover:bg-[#800000] hover:text-white text-xs font-bold transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>إضافة مكان</span>
                </button>
              )}
            </div>

            <div className="space-y-3">
              {(draft.branches || []).map((br, idx) => (
                <div
                  key={br.id}
                  className="p-3.5 rounded-2xl bg-slate-50/80 border border-slate-200/70 space-y-2.5"
                >
                  <div className="flex items-center gap-2">
                    <span className="w-7 h-7 rounded-xl bg-white text-slate-700 flex items-center justify-center text-xs font-black shrink-0 border border-slate-200">
                      {idx + 1}
                    </span>
                    <input
                      type="text"
                      value={br.name}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          branches: prev.branches.map((b) =>
                            b.id === br.id ? { ...b, name: e.target.value } : b
                          ),
                        }))
                      }
                      placeholder="اسم المكان / الفرع (مثال: الفرع الرئيسي)"
                      className="w-1/3 min-w-[110px] border border-slate-200 rounded-xl px-3 py-2.5 text-xs sm:text-sm bg-white focus:border-[#800000] outline-none transition"
                    />
                    <input
                      type="text"
                      data-testid={`store-basics-branch-address-${idx}`}
                      value={br.address}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          branches: prev.branches.map((b) =>
                            b.id === br.id ? { ...b, address: e.target.value } : b
                          ),
                        }))
                      }
                      placeholder="العنوان (مثال: طرابلس - حي الأندلس، شارع قرقارش)"
                      className="flex-1 border border-slate-200 rounded-xl px-3 py-2.5 text-xs sm:text-sm bg-white focus:border-[#800000] outline-none transition"
                    />
                    {(draft.branches || []).length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            branches: prev.branches.filter((b) => b.id !== br.id),
                          }))
                        }
                        title="حذف المكان"
                        className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition cursor-pointer shrink-0"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2 pr-9">
                    <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <input
                      type="url"
                      dir="ltr"
                      value={br.mapUrl || ''}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          branches: prev.branches.map((b) =>
                            b.id === br.id ? { ...b, mapUrl: e.target.value } : b
                          ),
                        }))
                      }
                      placeholder="https://maps.google.com/... (رابط الموقع على الخريطة - اختياري)"
                      className="flex-1 border border-slate-200 rounded-xl px-3 py-2 text-xs bg-white focus:border-[#800000] outline-none transition"
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* ساعات العمل */}
            <div className="pt-3 border-t border-slate-100 space-y-1.5">
              <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                <Clock className="w-3.5 h-3.5 text-slate-400" />
                <span>ساعات العمل (اختياري)</span>
              </label>
              <input
                type="text"
                data-testid="store-basics-working-hours-input"
                value={draft.working_hours}
                onChange={(e) => setDraft((prev) => ({ ...prev, working_hours: e.target.value }))}
                placeholder="مثال: يومياً من 10 صباحاً حتى 10 مساءً"
                className="w-full border border-slate-200 rounded-xl p-3 text-sm bg-slate-50 focus:bg-white focus:border-[#800000] outline-none transition"
              />
            </div>
          </section>

          {/* 4. مواقع التواصل الاجتماعي */}
          <section
            id="store-basic-socials"
            className="bg-white rounded-3xl border border-slate-200/80 shadow-2xs p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
              <div className="w-9 h-9 rounded-xl bg-slate-100 text-[#800000] flex items-center justify-center shrink-0">
                <Share2 className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-black text-slate-900">مواقع التواصل الاجتماعي</h2>
                <p className="text-xs text-slate-500">
                  أضف حسابات متجرك لتظهر كأيقونات تواصل مباشر في متجرك الإلكتروني.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {(draft.socials || []).map((soc) => {
                const meta = SOCIAL_PLATFORMS.find((p) => p.id === soc.id);
                return (
                  <div
                    key={soc.id}
                    className="flex items-center gap-2 p-2 rounded-2xl border border-slate-200/80 bg-slate-50/60"
                  >
                    <button
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          socials: prev.socials.map((s) =>
                            s.id === soc.id ? { ...s, enabled: !s.enabled } : s
                          ),
                        }))
                      }
                      className={`w-20 h-9 rounded-xl text-xs font-bold border shrink-0 transition cursor-pointer ${
                        soc.enabled
                          ? 'bg-[#800000] text-white border-[#800000]'
                          : 'bg-white text-slate-500 border-slate-200'
                      }`}
                    >
                      {soc.label}
                    </button>
                    <input
                      type="text"
                      dir="ltr"
                      data-testid={`store-basics-social-${soc.id}`}
                      value={soc.handle}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraft((prev) => ({
                          ...prev,
                          socials: prev.socials.map((s) =>
                            s.id === soc.id
                              ? { ...s, handle: val, enabled: Boolean(val.trim()) }
                              : s
                          ),
                        }));
                      }}
                      placeholder={meta?.placeholder || '@username'}
                      className="flex-1 min-w-0 h-9 px-3 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm outline-none focus:border-[#800000] transition"
                    />
                  </div>
                );
              })}
            </div>
          </section>

          {/* 5. السياسات وكتالوج PDF */}
          <section
            id="store-basic-policies"
            className="bg-white rounded-3xl border border-slate-200/80 shadow-2xs p-5 sm:p-6 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-slate-100 text-[#800000] flex items-center justify-center shrink-0">
                  <FileText className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-black text-slate-900">
                    الشروط والسياسات ({(draft.policies || []).length}/5)
                  </h2>
                  <p className="text-xs text-slate-500">
                    تظهر في صفحة المنتج بالمتجر الإلكتروني وأسفل كل فاتورة مبيعات (الحد الأقصى 5 شروط).
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={handlePreviewSamplePdf}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>معاينة فاتورة PDF</span>
                </button>

                {(draft.policies || []).length < 5 ? (
                  <button
                    type="button"
                    data-testid="store-basics-add-policy-btn"
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, policies: [...(prev.policies || []), ''] }))
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-[#800000]/10 text-[#800000] hover:bg-[#800000] hover:text-white text-xs font-bold transition cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة شرط</span>
                  </button>
                ) : (
                  <span className="text-[11px] font-bold text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1.5 rounded-xl">
                    الحد الأقصى (5/5)
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-2.5">
              {(draft.policies || []).map((point, idx) => (
                <div key={idx} className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center text-xs font-black shrink-0 border border-slate-200">
                    {idx + 1}
                  </span>
                  <input
                    type="text"
                    data-testid={`store-basics-policy-${idx}`}
                    value={point}
                    onChange={(e) => {
                      const next = [...(draft.policies || [])];
                      next[idx] = e.target.value;
                      setDraft((prev) => ({ ...prev, policies: next }));
                    }}
                    placeholder={`الشرط رقم ${idx + 1}: مثال (البضاعة المباعة تستبدل خلال 3 أيام)`}
                    className="flex-1 border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm bg-slate-50 focus:bg-white focus:border-[#800000] outline-none transition font-medium"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setDraft((prev) => ({
                        ...prev,
                        policies: prev.policies.filter((_, i) => i !== idx),
                      }))
                    }
                    className="p-2 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition cursor-pointer"
                    title="حذف هذا الشرط"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}

              {(draft.policies || []).length === 0 && (
                <button
                  type="button"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      policies: [
                        'البضاعة المباعة تُستبدل خلال 3 أيام من تاريخ الاستلام',
                        'يشترط وجود ملصق الباركود بحالته الأصلية وسلامة القطعة',
                        'يجب إبراز أصل الفاتورة أو رقم الطلب عند الاسترجاع أو الاستبدال',
                      ],
                    }))
                  }
                  className="w-full border-2 border-dashed border-slate-200 rounded-2xl p-4 text-xs font-bold text-slate-500 hover:border-[#800000] hover:text-[#800000] hover:bg-slate-50 transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>لا توجد شروط مضافة — انقر لإضافة شروط افتراضية جاهزة</span>
                </button>
              )}
            </div>

            <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-3">
              <div>
                <p className="text-xs sm:text-sm font-bold text-slate-900">
                  إظهار الأسعار في كتالوج المقاسات PDF
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  عرض سعر كل منتج عند تصدير الكتالوج للزبائن.
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(draft.show_prices_in_catalog)}
                onClick={() =>
                  setDraft((prev) => ({
                    ...prev,
                    show_prices_in_catalog: !prev.show_prices_in_catalog,
                  }))
                }
                className={`relative w-12 h-7 rounded-full transition-colors cursor-pointer shrink-0 ${
                  draft.show_prices_in_catalog ? 'bg-[#800000]' : 'bg-slate-300'
                }`}
              >
                <span
                  className={`absolute top-1 right-1 w-5 h-5 rounded-full bg-white shadow-xs transition-transform ${
                    draft.show_prices_in_catalog ? 'translate-x-0' : '-translate-x-5'
                  }`}
                />
              </button>
            </div>
          </section>

          {/* 6. رسالة إتمام الطلب الاختيارية */}
          <section
            id="store-basic-order-message"
            className="bg-white rounded-3xl border border-slate-200/80 shadow-2xs p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
              <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-base font-black text-slate-900">
                  رسالة إتمام الطلب <span className="text-xs font-bold text-slate-400">(اختيارية)</span>
                </h2>
                <p className="text-xs text-slate-500">
                  رسالة تهنئة خاصة من متجرك تظهر للعميل فور إتمامه للطلب. اتركها فارغة لاستخدام الرسالة الافتراضية.
                </p>
              </div>
            </div>

            <textarea
              rows={3}
              maxLength={400}
              data-testid="order-success-message-input"
              value={draft.order_success_message}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, order_success_message: e.target.value }))
              }
              placeholder="مثال: شكراً لاختيارك متجرنا! طلبك قيد التجهيز بكل حب وسنتواصل معك قريباً لتأكيد التوصيل."
              className="w-full border border-slate-200 rounded-2xl p-3.5 text-sm bg-slate-50 focus:bg-white focus:border-[#800000] outline-none resize-none transition leading-relaxed"
            />
          </section>
        </div>
      </div>

      {/* شريط الحفظ السفلي الثابت خارج منطقة التمرير */}
      {isDirty && (
        <div
          data-testid="store-basics-unsaved-bar"
          className="shrink-0 border-t border-slate-200 bg-white/95 backdrop-blur-md shadow-[0_-6px_20px_rgba(15,23,42,0.06)] px-4 sm:px-6 py-3 z-20"
        >
          <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs font-black text-slate-800 flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#800000] shrink-0" />
              لديك تعديلات غير محفوظة في البيانات الأساسية للمتجر
            </span>
            <div className="flex items-center gap-2 mr-auto">
              <button
                type="button"
                onClick={() => handleDiscard()}
                disabled={saving}
                className="px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
              >
                تجاهل
              </button>
              <button
                type="button"
                data-testid="store-basics-save-btn"
                onClick={handleSave}
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#800000] hover:bg-[#660000] text-white text-xs font-black shadow-sm transition cursor-pointer disabled:opacity-50"
              >
                {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                <span>{saving ? 'جاري الحفظ...' : 'حفظ التغييرات'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      <LogoCropperModal
        open={logoCropOpen}
        imageSrc={rawLogoSrc}
        initialState={logoCropState}
        onCancel={() => setLogoCropOpen(false)}
        onChangeImage={handleCropperChangeImage}
        onApply={handleLogoCropApply}
      />

      <UnsavedChangesModal {...unsavedModalProps} />
    </div>
  );
};

export default OnlineStorePage;
