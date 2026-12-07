import React, { useState, useRef, useEffect, useMemo } from 'react';
import { mapsUrl, getCurrentLocation } from '../../../utils/customerLocation';
import {
  Search, ShoppingCart, Menu, X, Plus, Minus, ChevronLeft, ChevronRight, ChevronDown,
  Share2, Check, Phone, MapPin, Trash2, Loader2, Package, ArrowRight, ArrowLeft,
  Home, Grid2x2, MessageCircle, Truck, ShieldCheck, Clock, ExternalLink, Store, Sparkles, HelpCircle,
  Heart, ClipboardList, RefreshCw, Download, Bell, BellRing, Smartphone, Copy, PlusSquare, CheckCircle2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import {
  SAMPLE_PRODUCTS,
  DEFAULT_HERO_IMAGE,
  LIBYA_CITIES,
  DEFAULT_TRUST_BADGES,
  normalizeLibyanWhatsapp,
  getAutoContrastText,
} from '../data/builderDefaults';
import { mediaUrl, onImageError } from '../../../utils/media';
import { API_BASE_URL } from '../../../config/api';
import { StoreEdgeDivider } from './StoreEdgeDivider';
import { FieldError, StoreErrorToast } from './CheckoutFeedback';
import { validateCheckout, classifyOrderError, phoneFieldId } from '../../../utils/checkoutValidation';
import {
  detectStorefrontInstallEnv,
  applyStorefrontPwaHead,
  enableStorefrontCustomerPush,
  syncExistingStorefrontCustomerPush,
  buildMagicTrackingUrl,
  buildWhatsappSaveTrackingUrl,
  getOrCreateStorefrontSyncToken,
  rememberStorefrontSyncToken,
  recoverStorefrontSyncToken,
} from '../../../utils/storefrontPwa';

export { LIBYA_CITIES };

const FALLBACK_IMG = DEFAULT_HERO_IMAGE;

// قائمة درب السبيل ثابتة تقريباً: نجلبها مرة واحدة لكل فتح للصفحة
let cachedDarbDestinations = null;
async function fetchDarbDestinations(slug) {
  if (cachedDarbDestinations) return cachedDarbDestinations;
  const resp = await fetch(`${API_BASE_URL}/saas/storefront/public/${encodeURIComponent(slug || 'store')}/delivery-destinations`);
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  const data = await resp.json();
  const cities = Array.isArray(data?.cities) ? data.cities.filter((c) => Array.isArray(c?.areas) && c.areas.length) : [];
  if (!cities.length) throw new Error('empty');
  cachedDarbDestinations = { status: 'ready', cities, female_fee: Number(data.female_fee ?? 10) };
  return cachedDarbDestinations;
}

const resolveImg = (src) => {
  if (!src) return FALLBACK_IMG;
  if (/^(https?:|data:|blob:)/.test(src)) return src;
  if (src.startsWith('/store-defaults/')) return src;
  return mediaUrl(src) || FALLBACK_IMG;
};

const resolveCardThumbImg = (src) => {
  if (!src) return FALLBACK_IMG;
  if (/^(https?:|data:|blob:)/.test(src) || src.startsWith('/store-defaults/')) return src;
  const clean = String(src).trim();
  if (clean.startsWith('/static/uploads/')) {
    return `${API_BASE_URL}/saas/storefront/thumb?src=${encodeURIComponent(clean)}&w=420`;
  }
  return mediaUrl(clean) || FALLBACK_IMG;
};

const DEVICE_SUPPORTS_HOVER =
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(hover: hover) and (pointer: fine)').matches;

async function copyToClipboardFallback(text) {
  if (navigator?.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {}
  }
  try {
    const el = document.createElement('textarea');
    el.value = text;
    el.style.position = 'fixed';
    el.style.left = '-9999px';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch (e) {
    return false;
  }
}

/** أيقونة واتساب الرسمية الحقيقية */
export function WhatsAppOfficialIcon({ className = 'w-6 h-6', color = 'currentColor' }) {
  return (
    <svg
      data-testid="official-whatsapp-icon"
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946.003-6.556 5.338-11.891 11.893-11.891 3.181.001 6.167 1.24 8.413 3.488 2.245 2.248 3.481 5.236 3.48 8.414-.003 6.557-5.338 11.892-11.893 11.892-1.99-.001-3.951-.5-5.688-1.448l-6.305 1.654zm6.597-3.807c1.676.995 3.276 1.591 5.392 1.592 5.448 0 9.886-4.434 9.889-9.885.002-5.462-4.415-9.89-9.881-9.892-5.452 0-9.887 4.434-9.889 9.884-.001 2.225.651 3.891 1.746 5.634l-.999 3.648 3.742-.981zm11.387-5.464c-.074-.124-.272-.198-.57-.347-.297-.149-1.758-.868-2.031-.967-.272-.099-.47-.149-.669.149-.198.297-.768.967-.941 1.165-.173.198-.347.223-.644.074-.297-.149-1.255-.462-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.297-.347.446-.521.151-.172.2-.296.3-.495.099-.198.05-.372-.025-.521-.075-.148-.669-1.611-.916-2.206-.242-.579-.487-.501-.669-.51l-.57-.01c-.198 0-.52.074-.792.372s-1.04 1.016-1.04 2.479 1.065 2.876 1.213 3.074c.149.198 2.095 3.2 5.076 4.487.709.306 1.263.489 1.694.626.712.226 1.36.194 1.872.118.571-.085 1.758-.719 2.006-1.413.248-.695.248-1.29.173-1.414z"
        fill={color}
      />
    </svg>
  );
}

/** أيقونات السوشيال ميديا الحقيقية */
function AuthenticSocialIcon({ id, className = 'w-4 h-4' }) {
  if (id === 'soc-fb') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="currentColor">
        <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" fill="#1877F2" />
      </svg>
    );
  }
  if (id === 'soc-ig') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="none">
        <defs>
          <radialGradient id="igGradStore" r="150%" cx="30%" cy="107%">
            <stop stopColor="#fdf497" offset="0%" />
            <stop stopColor="#fdf497" offset="5%" />
            <stop stopColor="#fd5949" offset="45%" />
            <stop stopColor="#d6249f" offset="60%" />
            <stop stopColor="#285AEB" offset="90%" />
          </radialGradient>
        </defs>
        <rect x="2" y="2" width="20" height="20" rx="5" ry="5" fill="url(#igGradStore)" />
        <rect x="5.5" y="5.5" width="13" height="13" rx="3.5" ry="3.5" stroke="#fff" strokeWidth="1.6" fill="none" />
        <circle cx="12" cy="12" r="3.2" stroke="#fff" strokeWidth="1.6" fill="none" />
        <circle cx="16.5" cy="7.5" r="0.9" fill="#fff" />
      </svg>
    );
  }
  if (id === 'soc-wa') {
    return <WhatsAppOfficialIcon className={className} color="#25D366" />;
  }
  if (id === 'soc-snap') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="currentColor">
        <path d="M12.01 2c-3.79 0-6.19 2.81-6.19 5.86 0 .97.31 2.37.7 3.32.12.3.16.53.05.77-.14.3-.5.48-.82.6-.47.18-.94.34-1.41.52-.35.14-.62.36-.62.77 0 .44.34.72.73.84.99.3 2.04.25 3.03.49.33.08.57.25.66.58.19.71.69 1.49 1.44 1.86.6.3 1.29.41 1.95.53.37.07.72.22 1.07.36-.45.54-.92 1.06-1.47 1.5-.32.26-.41.6-.22.95.23.41.67.57 1.09.43.91-.3 1.84-.52 2.78-.63.26-.03.52-.03.78 0 .94.11 1.87.33 2.78.63.42.14.86-.02 1.09-.43.19-.35.1-.69-.22-.95-.55-.44-1.02-.96-1.47-1.5.35-.14.7-.29 1.07-.36.66-.12 1.35-.23 1.95-.53.75-.37 1.25-1.15 1.44-1.86.09-.33.33-.5.66-.58.99-.24 2.04-.19 3.03-.49.39-.12.73-.4.73-.84 0-.41-.27-.63-.62-.77-.47-.18-.94-.34-1.41-.52-.32-.12-.68-.3-.82-.6-.11-.24-.07-.47.05-.77.39-.95.7-2.35.7-3.32C18.2 4.81 15.8 2 12.01 2z" fill="#FFFC00" stroke="#000" strokeWidth="0.8" />
      </svg>
    );
  }
  if (id === 'soc-tt') {
    return (
      <svg className={className} viewBox="0 0 24 24" fill="currentColor">
        <path d="M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-1.01-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.24 1.07-.14 1.61.24 1.17 1.17 2.12 2.34 2.37.74.16 1.52.06 2.21-.26.85-.38 1.49-1.13 1.73-2.03.12-.51.14-1.04.14-1.57.02-4.87.01-9.74.02-14.61z" fill="#000000" />
      </svg>
    );
  }
  return <MessageCircle className={className} />;
}

function resolveSocialUrl(id, handle) {
  if (!handle) return '#';
  const clean = handle.trim();
  if (clean.startsWith('http://') || clean.startsWith('https://')) return clean;
  const noAt = clean.replace(/^@/, '');
  if (id === 'soc-wa') {
    const num = normalizeLibyanWhatsapp(clean);
    return num ? `https://wa.me/${num}` : '#';
  }
  if (id === 'soc-ig') return `https://instagram.com/${noAt}`;
  if (id === 'soc-fb') return `https://facebook.com/${noAt}`;
  if (id === 'soc-snap') return `https://snapchat.com/add/${noAt}`;
  if (id === 'soc-tt') return `https://tiktok.com/@${noAt}`;
  return '#';
}

const fmt = (n) => `${Number(n || 0).toLocaleString('en-US')} د.ل`;
// منتج بدون سعر معلن (السعر 0) يظهر للزبون كـ «السعر عند الطلب» بدل «0 د.ل»
const PRICE_ON_REQUEST_LABEL = 'السعر عند الطلب';
const fmtProductPrice = (n) => (Number(n) > 0 ? fmt(n) : PRICE_ON_REQUEST_LABEL);

// حساب ما إذا كان اللون داكناً لتحديد تباين البطاقات في التذييل
function isDarkColor(hex) {
  if (!hex || typeof hex !== 'string') return true;
  let c = hex.replace('#', '').trim();
  if (c.length === 3) c = c.split('').map((ch) => ch + ch).join('');
  if (c.length !== 6) return true;
  const r = parseInt(c.substr(0, 2), 16);
  const g = parseInt(c.substr(2, 2), 16);
  const b = parseInt(c.substr(4, 2), 16);
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq < 140;
}

function hexToRgba(hex, alpha = 0.88) {
  if (!hex || typeof hex !== 'string') return `rgba(246, 241, 234, ${alpha})`;
  let c = hex.replace('#', '').trim();
  if (c.length === 3) c = c.split('').map((ch) => ch + ch).join('');
  if (c.length !== 6) return hex;
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return hex;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/** شعار المتجر */
export function StoreLogo({ config, size = 34, onDark = false }) {
  const { logoUrl, storeName, primaryColor } = config.initial;
  const ringCls = onDark
    ? 'border-white/40 ring-1 ring-white/20 shadow-sm'
    : 'border-black/10 ring-1 ring-black/5 shadow-2xs';
  if (logoUrl) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`rounded-full bg-white p-0.5 border ${ringCls} shrink-0 flex items-center justify-center overflow-hidden transition-all duration-300`}
      >
        <img
          src={resolveImg(logoUrl)}
          alt={storeName}
          className="w-full h-full rounded-full object-cover"
        />
      </div>
    );
  }
  const letter = (storeName || 'م').trim().charAt(0) || 'م';
  return (
    <div
      style={{ width: size, height: size, backgroundColor: primaryColor, fontSize: size * 0.44 }}
      className={`rounded-full text-white font-black flex items-center justify-center shrink-0 border ${ringCls} transition-all duration-300`}
    >
      {letter}
    </div>
  );
}

/** نطاق التخزين المحلي الخاص بكل متجر على جهاز الزبون. */
function toStorageScope(raw) {
  return String(raw || 'default').trim().toLowerCase().replace(/[^a-z0-9\u0600-\u06FF_-]+/gi, '_') || 'default';
}

export default function StorePreviewCanvas({
  config,
  updateConfig,
  mode = 'builder',
  activeSection = null,
  onSelectSection = null,
  liveProducts = null,
  storeIdentifier = '',
  onPlaceOrder = null,
  onFetchOrderStatuses = null,
  onSubmitReturnExchange = null,
  onCreatePwaHandoff = null,
  onLoadPwaHandoff = null,
  isOnboardingStory = false,
  onStoryOrderCompleted = null,
  storeMeta = null,
}) {
  const isLive = mode === 'live';
  const isBuilder = mode === 'builder';
  // أصناف الآيباد والكمبيوتر (md/lg/xl) تُضاف للمتجر الحي فقط؛ تصميم الهاتف والمُنشئ كما هما
  const wide = (classes) => (isLive ? classes : '');
  const pageCls = wide('md:w-full md:max-w-[1200px] md:mx-auto');
  const barPadWide = wide('md:px-[max(1.5rem,calc((100%-1200px)/2+1.5rem))] md:h-[calc(64px+var(--sf-top,0px))]');
  const barPadMedium = wide('md:px-[max(1rem,calc((100%-1040px)/2+1rem))] md:h-[calc(64px+var(--sf-top,0px))]');
  const barPadNarrow = wide('md:px-[max(1.5rem,calc((100%-760px)/2))] md:h-[calc(64px+var(--sf-top,0px))]');
  const productGridCls = wide('md:grid-cols-3 md:gap-4 lg:grid-cols-4 xl:grid-cols-5');
  const isInstalledShopApp = isLive && detectStorefrontInstallEnv().isStandalone;
  const primary = config.initial.primaryColor;
  const unifiedTextColor = config.initial.textColor || '#0F172A';
  const btnTextColor = config.initial.btnTextColor || getAutoContrastText(primary);
  const btnBorderColor = config.initial.btnBorderColor || primary;
  const btnBorderWidth = config.initial.btnBorderWidth !== undefined ? config.initial.btnBorderWidth : 0;
  const fontFamily = `"${config.initial.fontFamily}", "Tajawal", sans-serif`;

  const products = useMemo(() => {
    if (Array.isArray(liveProducts) && liveProducts.length > 0) return liveProducts;
    if (isLive) return [];
    return SAMPLE_PRODUCTS;
  }, [liveProducts, isLive]);

  const scrollRef = useRef(null);
  const heroRef = useRef(null);
  const productsRef = useRef(null);
  const footerRef = useRef(null);
  const heroTouchStartX = useRef(null);
  const handledDeepLinkRef = useRef(false);

  // home | collection | product | cart | checkout | success | favorites | orders
  // التطبيق المثبّت يبدأ من «طلباتي» في كل فتح مباشرة بدون وميض للرئيسية
  const [view, setView] = useState(() => (isInstalledShopApp && !isOnboardingStory ? 'orders' : 'home'));
  const [selectedProductId, setSelectedProductId] = useState(null);
  const [activeCatalog, setActiveCatalog] = useState('all');
  const [activeCollection, setActiveCollection] = useState(null);
  const [collectionSort, setCollectionSort] = useState('latest'); // 'latest' | 'price_asc' | 'price_desc'
  const [fulfillmentMethod, setFulfillmentMethod] = useState('delivery'); // 'delivery' | 'pickup'
  const [policyExpanded, setPolicyExpanded] = useState(false);
  const [policiesModalOpen, setPoliciesModalOpen] = useState(false);
  const [faqsExpanded, setFaqsExpanded] = useState(false);
  const [returnExchangeModal, setReturnExchangeModal] = useState(null);
  const [exchangeBrowseCtx, setExchangeBrowseCtx] = useState(null);

  const storePoliciesList = useMemo(() => {
    const raw = String(storeMeta?.invoice_policy || '').trim();
    if (!raw) return [];
    return raw
      .split(/\r?\n/)
      .map((line) => line.replace(/^[•\-*\u2022]+\s*/, '').trim())
      .filter(Boolean)
      .slice(0, 5);
  }, [storeMeta?.invoice_policy]);
  const [isScrolled, setIsScrolled] = useState(false);
  const [heroIdx, setHeroIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [heroImgMeta, setHeroImgMeta] = useState({});
  const [cart, setCart] = useState([]);
  const [cartBarDismissed, setCartBarDismissed] = useState(false);
  const [lastAddedToast, setLastAddedToast] = useState(null);
  const lastAddedTimerRef = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [imgIdx, setImgIdx] = useState({});
  const [submitting, setSubmitting] = useState(false);
  // مفتاح محاولة الطلب: يبقى نفسه عند إعادة إرسال نفس الطلب، ويتجدد إذا تغيّر محتواه
  const orderAttemptRef = useRef({ signature: '', id: '' });
  const [orderResult, setOrderResult] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});
  const [generalError, setGeneralError] = useState('');
  const [errorFocus, setErrorFocus] = useState(null);
  const checkoutFormRef = useRef(null);
  const [customer, setCustomer] = useState({
    name: '', phones: [''], city: config.checkout?.homeCity || 'طرابلس', area: '', notes: '',
    addressDetails: '', gender: 'رجالي',
  });

  // نطاق التخزين المحلي الخاص بهذا المتجر على جهاز الزبون فقط (لا يُحفظ في قاعدة البيانات)
  const storageScope = useMemo(
    () => toStorageScope(storeIdentifier || storeMeta?.store_slug || storeMeta?.id || config?.initial?.storeName),
    [storeIdentifier, storeMeta?.store_slug, storeMeta?.id, config?.initial?.storeName]
  );

  const wishlistStorageKey = `matjari_wishlist_v1_${storageScope}`;
  const ordersStorageKey = `matjari_my_orders_v1_${storageScope}`;
  const profileStorageKey = `matjari_customer_profile_v1_${storageScope}`;
  const resolvedStoreSlug = String(storeIdentifier || storeMeta?.store_slug || storeMeta?.id || '1').trim();

  // حالة تطبيق الـ PWA للمتجر + حزمة النقل التلقائي + إشعارات الزبون
  const [installEnv, setInstallEnv] = useState(() => detectStorefrontInstallEnv());
  const [deferredInstallEvent, setDeferredInstallEvent] = useState(null);
  const [shopPwaInstalled, setShopPwaInstalled] = useState(() => detectStorefrontInstallEnv().isStandalone);
  const [installingPwa, setInstallingPwa] = useState(false);
  const [pwaHandoffToken, setPwaHandoffToken] = useState('');
  const [handoffSyncedNotice, setHandoffSyncedNotice] = useState(false);
  // موقع التسليم اختياري ويخص هذا الطلب فقط (لا يُحفظ في ملف الزبون على الجهاز)
  const [customerLocation, setCustomerLocation] = useState(null);
  // مدن ومناطق درب السبيل وأسعارها: { status: 'idle'|'loading'|'ready'|'error', cities, female_fee }
  const [darbDestinations, setDarbDestinations] = useState(() => cachedDarbDestinations || { status: 'idle', cities: [] });
  const [locationBusy, setLocationBusy] = useState(false);
  const [locationError, setLocationError] = useState('');
  const [customerPushBusy, setCustomerPushBusy] = useState(false);
  const [customerPushEnabled, setCustomerPushEnabled] = useState(false);
  const [customerPushError, setCustomerPushError] = useState('');
  const handledUrlTransferRef = useRef(false);
  const [syncReady, setSyncReady] = useState(false);
  const lastSyncSignatureRef = useRef('');

  // المفضلات — محفوظة محلياً على جهاز الزبون فقط (localStorage) بدون قاعدة بيانات
  const [wishlistIds, setWishlistIds] = useState(() => {
    try {
      const raw = localStorage.getItem(`matjari_wishlist_v1_${String(storeIdentifier || storeMeta?.store_slug || storeMeta?.id || config?.initial?.storeName || 'default').trim().toLowerCase().replace(/[^a-z0-9\u0600-\u06FF_-]+/gi, '_') || 'default'}`);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.map((id) => String(id)) : [];
    } catch {
      return [];
    }
  });

  // طلبات الزبون — محفوظة تلقائياً على جهاز الزبون عند إتمام الطلب (بدون بحث برقم الهاتف)
  const [savedOrders, setSavedOrders] = useState(() => {
    try {
      const raw = localStorage.getItem(`matjari_my_orders_v1_${String(storeIdentifier || storeMeta?.store_slug || storeMeta?.id || config?.initial?.storeName || 'default').trim().toLowerCase().replace(/[^a-z0-9\u0600-\u06FF_-]+/gi, '_') || 'default'}`);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [ordersRefreshing, setOrdersRefreshing] = useState(false);
  const [ordersFilter, setOrdersFilter] = useState('all'); // 'all' | 'active' | 'completed'
  const [expandedOrderIds, setExpandedOrderIds] = useState({});
  // شريط الرسالة الثانية التلقائي لكود المنتج في المخزن أو كود الطلبية بعد فتح واتساب
  const [waCodeFollowup, setWaCodeFollowup] = useState(null);

  const toggleOrderDetails = (orderId) => {
    const key = String(orderId);
    setExpandedOrderIds((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const prepareWhatsappCodeFollowup = ({ phone, code, label }) => {
    const cleanPhone = String(phone || '').replace(/\D/g, '');
    const cleanCode = String(code || '').trim();
    if (!cleanPhone || !cleanCode) return;
    setWaCodeFollowup({
      phone: cleanPhone,
      code: cleanCode,
      label: label || 'الكود المرجعي',
      secondMsgUrl: `https://wa.me/${cleanPhone}?text=${encodeURIComponent(cleanCode)}`,
    });
  };

  // إعادة قراءة المفضلات والطلبات وبيانات الزبون المحفوظة عند تغير المتجر النشط
  useEffect(() => {
    try {
      const rawW = localStorage.getItem(wishlistStorageKey);
      const parsedW = rawW ? JSON.parse(rawW) : [];
      setWishlistIds(Array.isArray(parsedW) ? parsedW.map((id) => String(id)) : []);
    } catch {
      setWishlistIds([]);
    }
    try {
      const rawO = localStorage.getItem(ordersStorageKey);
      const parsedO = rawO ? JSON.parse(rawO) : [];
      setSavedOrders(Array.isArray(parsedO) ? parsedO : []);
    } catch {
      setSavedOrders([]);
    }
    try {
      const rawP = localStorage.getItem(profileStorageKey);
      const parsedP = rawP ? JSON.parse(rawP) : null;
      if (parsedP && typeof parsedP === 'object') {
        const savedPhones = Array.isArray(parsedP.phones) && parsedP.phones.length > 0 ? parsedP.phones : [''];
        setCustomer((prev) => ({
          ...prev,
          name: parsedP.name || prev.name || '',
          phones: savedPhones,
          city: parsedP.city || prev.city || config.checkout?.homeCity || 'طرابلس',
          area: parsedP.area || prev.area || '',
          addressDetails: parsedP.addressDetails || prev.addressDetails || '',
          gender: parsedP.gender === 'نسائي' ? 'نسائي' : 'رجالي',
        }));
      }
    } catch {}
  }, [wishlistStorageKey, ordersStorageKey, profileStorageKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // مستمعات تثبيت تطبيق المتجر (PWA) على أندرويد وسطح المكتب
  useEffect(() => {
    if (!isLive || typeof window === 'undefined') return undefined;
    const env = detectStorefrontInstallEnv();
    setInstallEnv(env);
    setShopPwaInstalled(env.isStandalone);
    setCustomerPushEnabled(env.pushPermission === 'granted');

    const onBeforeInstall = (e) => {
      e.preventDefault();
      setDeferredInstallEvent(e);
    };
    const onAppInstalled = () => {
      setShopPwaInstalled(true);
      setDeferredInstallEvent(null);
      toast.success('تم تثبيت تطبيق المتجر ونقل طلباتك وبياناتك تلقائياً 🎉');
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onAppInstalled);

    // تحديث تلقائي لقسم طلباتي فور وصول إشعار Web Push بتغيير حالة الطلب والتطبيق مفتوح
    const onSwMessage = (ev) => {
      if (
        ev?.data?.type === 'MATJARI_PUSH_RECEIVED' &&
        ev?.data?.notification?.scope === 'customer_order'
      ) {
        refreshSavedOrderStatuses();
      }
    };
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onAppInstalled);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      }
    };
  }, [isLive]); // eslint-disable-line react-hooks/exhaustive-deps

  // الاستيراد التلقائي للطلبات وبيانات الزبون عند فتح التطبيق المثبّت (?handoff=...)
  // أو فتح رابط التتبع المباشر من واتساب (?track=1043&t=...) أو فتح الإشعار (?view=orders&order=1043)
  useEffect(() => {
    if (!isLive || handledUrlTransferRef.current || typeof window === 'undefined') return;
    let params;
    try {
      params = new URLSearchParams(window.location.search);
    } catch {
      return;
    }

    const handoffParam = (params.get('handoff') || '').trim();
    const trackOrderId = (params.get('track') || '').trim();
    const trackToken = (params.get('t') || '').trim();
    const viewParam = (params.get('view') || '').trim();
    const focusOrderId = (params.get('order') || trackOrderId || '').trim();

    const isStandaloneApp = detectStorefrontInstallEnv().isStandalone;
    const hasLocalData = () => {
      try {
        return Boolean(localStorage.getItem(ordersStorageKey) || localStorage.getItem(profileStorageKey));
      } catch {
        return false;
      }
    };
    const needsRecovery = !handoffParam && isStandaloneApp && !hasLocalData();

    if (!handoffParam && !needsRecovery && !(trackOrderId && trackToken) && viewParam !== 'orders') {
      setSyncReady(true);
      return;
    }

    handledUrlTransferRef.current = true;

    const cleanTransferParamsFromUrl = () => {
      try {
        const u = new URL(window.location.href);
        ['handoff', 'track', 't'].forEach((k) => u.searchParams.delete(k));
        const qs = u.searchParams.toString();
        window.history.replaceState(null, '', qs ? `${u.pathname}?${qs}` : u.pathname);
      } catch {}
    };

    const mergeIncomingOrders = (incomingList) => {
      if (!Array.isArray(incomingList) || incomingList.length === 0) return savedOrders;
      let existing = [];
      try {
        const raw = localStorage.getItem(ordersStorageKey);
        existing = raw ? JSON.parse(raw) : [];
        if (!Array.isArray(existing)) existing = [];
      } catch {
        existing = [];
      }
      const byId = new Map();
      existing.forEach((o) => {
        if (o?.order_id) byId.set(String(o.order_id), o);
      });
      incomingList.forEach((inc) => {
        if (!inc?.order_id) return;
        const key = String(inc.order_id);
        const prev = byId.get(key);
        byId.set(key, prev ? { ...inc, ...prev, tracking_token: prev.tracking_token || inc.tracking_token } : inc);
      });
      const merged = Array.from(byId.values())
        .sort((a, b) => Number(b.order_id || 0) - Number(a.order_id || 0))
        .slice(0, 25);
      setSavedOrders(merged);
      try {
        localStorage.setItem(ordersStorageKey, JSON.stringify(merged));
      } catch {}
      return merged;
    };

    (async () => {
      const incomingToken =
        handoffParam || (needsRecovery ? await recoverStorefrontSyncToken(storageScope) : '');
      if (incomingToken && typeof onLoadPwaHandoff === 'function') {
        const importedKey = `matjari_sync_imported_v1_${storageScope}`;
        let isFirstImport = true;
        try {
          const ownToken = localStorage.getItem(`matjari_sync_token_v1_${storageScope}`);
          isFirstImport =
            !hasLocalData() ||
            (localStorage.getItem(importedKey) !== incomingToken && ownToken !== incomingToken);
        } catch {}
        // التطبيق المثبّت يتبنّى نفس الرمز ليبقى متزامناً مع المتصفح
        if (isStandaloneApp) rememberStorefrontSyncToken(storageScope, incomingToken);
        try {
          const bundle = await onLoadPwaHandoff(incomingToken);
          const bundleHasProfile = Boolean(bundle?.customer?.name || bundle?.customer?.phones?.length);
          let hasLocalProfile = false;
          try {
            hasLocalProfile = Boolean(localStorage.getItem(profileStorageKey));
          } catch {}
          if (bundleHasProfile && (isFirstImport || !hasLocalProfile)) {
            const c = bundle.customer;
            const restoredPhones =
              Array.isArray(c.phones) && c.phones.filter(Boolean).length > 0 ? c.phones.filter(Boolean) : [''];
            const nextProfile = {
              name: c.name || '',
              phones: restoredPhones,
              city: c.city || config.checkout?.homeCity || 'طرابلس',
              area: c.area || '',
            };
            try {
              localStorage.setItem(profileStorageKey, JSON.stringify(nextProfile));
            } catch {}
            setCustomer((prev) => ({
              ...prev,
              ...nextProfile,
            }));
          }

          // المفضلة تُنقل في أول استيراد فقط حتى لا يعود منتج حذفه الزبون لاحقاً
          if (isFirstImport && Array.isArray(bundle?.wishlist) && bundle.wishlist.length > 0) {
            setWishlistIds((prev) => {
              const mergedW = Array.from(new Set([...bundle.wishlist.map(String), ...prev.map(String)]));
              try {
                localStorage.setItem(wishlistStorageKey, JSON.stringify(mergedW));
              } catch {}
              return mergedW;
            });
          }

          const mergedOrders = mergeIncomingOrders(bundle?.orders || []);
          try {
            localStorage.setItem(importedKey, incomingToken);
          } catch {}
          cleanTransferParamsFromUrl();
          setSyncReady(true);
          // الانتقال إلى «طلباتي» في أول فتح فقط، وبعدها يفتح التطبيق على الرئيسية بكل المنتجات
          if (isFirstImport) setHandoffSyncedNotice(true);
          if (viewParam === 'orders' || (isFirstImport && mergedOrders.length > 0)) {
            const targetId = focusOrderId || String(mergedOrders[0]?.order_id || '');
            if (targetId) setExpandedOrderIds({ [targetId]: true });
            setView('orders');
          }
          if (mergedOrders.length > 0) {
            await refreshSavedOrderStatuses(mergedOrders);
            syncExistingStorefrontCustomerPush({
              storeIdentifier: resolvedStoreSlug,
              orders: mergedOrders,
            });
          }
          return;
        } catch {
          // نتابع للتحقق من باقي المعاملات إن فشل جلب الرمز
        }
      }
      setSyncReady(true);

      if (trackOrderId && trackToken) {
        const numericId = Number(trackOrderId);
        if (numericId > 0) {
          const stub = {
            order_id: numericId,
            tracking_token: trackToken,
            created_at: new Date().toISOString(),
            status: 'pending',
            status_label: 'جاري تحميل حالة الطلب...',
            status_sublabel: 'يتم الآن جلب آخر تحديث من المتجر',
            stage: 1,
            is_completed: false,
            is_cancelled: false,
            items: [],
          };
          const mergedOrders = mergeIncomingOrders([stub]);
          setExpandedOrderIds({ [String(numericId)]: true });
          setView('orders');
          await refreshSavedOrderStatuses(mergedOrders);
          syncExistingStorefrontCustomerPush({
            storeIdentifier: resolvedStoreSlug,
            orders: mergedOrders,
          });
          cleanTransferParamsFromUrl();
          return;
        }
      }

      if (viewParam === 'orders') {
        if (focusOrderId) {
          setExpandedOrderIds({ [focusOrderId]: true });
        }
        setView('orders');
        refreshSavedOrderStatuses();
      }
    })();
  }, [isLive, resolvedStoreSlug, ordersStorageKey, profileStorageKey, wishlistStorageKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // حفظ بيانات الزبون فور كتابتها لتظهر جاهزة في كل طلب قادم
  useEffect(() => {
    if (!isLive || isOnboardingStory) return;
    const hasInput =
      customer.name.trim() || customer.area.trim() || customer.phones.some((p) => p.trim());
    if (!hasInput) return;
    try {
      localStorage.setItem(
        profileStorageKey,
        JSON.stringify({
          name: customer.name,
          phones: customer.phones,
          city: customer.city,
          area: customer.area,
          addressDetails: customer.addressDetails,
          gender: customer.gender,
        })
      );
    } catch {}
  }, [customer]); // eslint-disable-line react-hooks/exhaustive-deps

  const applyDeviceSyncHead = (token, syncBrowserUrl) => {
    applyStorefrontPwaHead({
      storeIdentifier: resolvedStoreSlug,
      storeName: config?.initial?.storeName || storeMeta?.store_name || 'متجري',
      themeColor: primary,
      bgColor: config?.initial?.storeBgColor || '#FFFFFF',
      logoUrl: config?.initial?.logoUrl || storeMeta?.logo_url || '',
      handoffToken: token,
      syncBrowserUrl,
    });
  };

  // مزامنة مستمرة (طلبات + بيانات + مفضلة) على رمز ثابت مضمّن في رابط التطبيق المثبّت،
  // فيصل كل شيء تلقائياً مهما كان وقت إضافة المتجر للشاشة الرئيسية
  useEffect(() => {
    if (!isLive || !syncReady || isOnboardingStory || typeof onCreatePwaHandoff !== 'function') {
      return undefined;
    }
    const token = getOrCreateStorefrontSyncToken(storageScope);
    if (!token) return undefined;
    const env = detectStorefrontInstallEnv();
    const iosBrowser = env.isIOS && !env.isStandalone;

    let profile = null;
    try {
      profile = JSON.parse(localStorage.getItem(profileStorageKey) || 'null');
    } catch {}
    const hasData = Boolean(profile) || savedOrders.length > 0 || wishlistIds.length > 0;
    const pushedKey = `matjari_sync_pushed_v1_${storageScope}`;
    let pushedBefore = false;
    try {
      pushedBefore = localStorage.getItem(pushedKey) === token;
    } catch {}

    applyDeviceSyncHead(token, iosBrowser && (hasData || pushedBefore));
    if (!hasData && !pushedBefore) return undefined;

    const payload = {
      handoff_token: token,
      customer: profile
        ? {
            name: profile.name || '',
            phones: (profile.phones || []).filter((p) => String(p).trim()),
            city: profile.city || '',
            area: profile.area || '',
          }
        : null,
      orders: savedOrders.filter((o) => o?.order_id && o?.tracking_token),
      wishlist: wishlistIds,
    };
    const signature = JSON.stringify(payload);
    if (signature === lastSyncSignatureRef.current) return undefined;

    const timer = setTimeout(() => {
      Promise.resolve(onCreatePwaHandoff(payload))
        .then((res) => {
          if (!res?.handoff_token) return;
          lastSyncSignatureRef.current = signature;
          setPwaHandoffToken(res.handoff_token);
          try {
            localStorage.setItem(pushedKey, res.handoff_token);
          } catch {}
        })
        .catch(() => {});
    }, 700);
    return () => clearTimeout(timer);
  }, [isLive, syncReady, savedOrders, wishlistIds, customer, resolvedStoreSlug, primary]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleInstallStorefrontApp = async () => {
    if (!deferredInstallEvent) return;
    setInstallingPwa(true);
    try {
      deferredInstallEvent.prompt();
      const choice = await deferredInstallEvent.userChoice;
      if (choice?.outcome === 'accepted') {
        setShopPwaInstalled(true);
        setDeferredInstallEvent(null);
        toast.success('تم تثبيت تطبيق المتجر بنجاح! طلباتك وبياناتك جاهزة داخله 🎉');
      }
    } catch {
      toast.error('تعذر بدء التثبيت التلقائي، يمكنك إضافته من قائمة المتصفح.');
    } finally {
      setInstallingPwa(false);
    }
  };

  const handleEnableCustomerPush = async () => {
    setCustomerPushError('');
    setCustomerPushBusy(true);
    try {
      await enableStorefrontCustomerPush({
        storeIdentifier: resolvedStoreSlug,
        orders: savedOrders,
      });
      setCustomerPushEnabled(true);
      setInstallEnv(detectStorefrontInstallEnv());
      toast.success('تم تفعيل إشعارات حالة طلباتك بنجاح 🔔');
    } catch (err) {
      const msg = err?.response?.data?.detail || err?.message || 'تعذر تفعيل الإشعارات حالياً.';
      setCustomerPushError(msg);
      toast.error(msg);
    } finally {
      setCustomerPushBusy(false);
    }
  };

  const isWishlisted = (productId) => wishlistIds.includes(String(productId));

  const toggleWishlist = (productId, e) => {
    if (e) e.stopPropagation();
    const key = String(productId);
    setWishlistIds((prev) => {
      const exists = prev.includes(key);
      const next = exists ? prev.filter((id) => id !== key) : [key, ...prev];
      try {
        localStorage.setItem(wishlistStorageKey, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const wishlistProducts = useMemo(
    () => products.filter((p) => wishlistIds.includes(String(p.id))),
    [products, wishlistIds]
  );

  const persistLocalOrder = (orderRes, orderSnapshot) => {
    const resolvedId = orderRes?.order_id || orderRes?.id;
    if (!resolvedId) return savedOrders;
    const record = {
      order_id: resolvedId,
      tracking_token: orderRes?.tracking_token || '',
      created_at: new Date().toISOString(),
      status: 'pending',
      status_label: 'تم استلام الطلب',
      status_sublabel: 'طلبك قيد المراجعة والتأكيد من المتجر',
      stage: 1,
      is_completed: false,
      is_cancelled: false,
      total_price: Number(orderRes?.total_price ?? orderSnapshot.total ?? 0),
      delivery_fee: Number(orderRes?.delivery_fee ?? orderSnapshot.deliveryFee ?? 0),
      fulfillment: orderSnapshot.fulfillment,
      destination:
        orderSnapshot.fulfillment === 'pickup'
          ? 'استلام من الفرع (مجاني)'
          : [orderSnapshot.city, orderSnapshot.area].filter(Boolean).join(' - '),
      items: orderSnapshot.items || [],
    };
    let nextSnapshot = [record];
    setSavedOrders((prev) => {
      const filtered = prev.filter((o) => String(o.order_id) !== String(resolvedId));
      const next = [record, ...filtered].slice(0, 20);
      nextSnapshot = next;
      try {
        localStorage.setItem(ordersStorageKey, JSON.stringify(next));
      } catch {}
      return next;
    });
    const baseList = Array.isArray(savedOrders) ? savedOrders : [];
    const filteredSync = baseList.filter((o) => String(o.order_id) !== String(resolvedId));
    return [record, ...filteredSync].slice(0, 20);
  };

  const refreshSavedOrderStatuses = async (currentList = savedOrders) => {
    if (!isLive || typeof onFetchOrderStatuses !== 'function') return;
    const trackable = (currentList || [])
      .filter((o) => o?.order_id && o?.tracking_token)
      .map((o) => ({ order_id: Number(o.order_id), tracking_token: o.tracking_token }));
    if (trackable.length === 0) return;

    setOrdersRefreshing(true);
    try {
      const data = await onFetchOrderStatuses(trackable);
      const liveList = Array.isArray(data?.orders) ? data.orders : [];
      if (liveList.length > 0) {
        const mapById = new Map(liveList.map((item) => [String(item.order_id), item]));
        setSavedOrders((prev) => {
          const next = prev.map((ord) => {
            const live = mapById.get(String(ord.order_id));
            if (!live) return ord;
            return {
              ...ord,
              status: live.status || ord.status,
              delivery_status: live.delivery_status ?? ord.delivery_status ?? null,
              status_label: live.status_label || ord.status_label,
              status_sublabel: live.status_sublabel || ord.status_sublabel,
              stage: live.stage ?? ord.stage,
              is_completed: Boolean(live.is_completed),
              is_cancelled: Boolean(live.is_cancelled),
              is_partial_delivery: Boolean(live.is_partial_delivery),
              delivery_driver: live.is_completed || live.is_cancelled ? null : (live.delivery_driver ?? ord.delivery_driver ?? null),
              tracking_number: live.tracking_number ?? ord.tracking_number,
              order_kind: live.order_kind || ord.order_kind || 'normal',
              parent_order_id: live.parent_order_id ?? ord.parent_order_id ?? null,
              delivery_fee: live.delivery_fee ?? ord.delivery_fee ?? 0,
              total_price: live.total_price ?? ord.total_price,
              items: Array.isArray(live.items) && live.items.length > 0 ? live.items : ord.items,
            };
          });
          try {
            localStorage.setItem(ordersStorageKey, JSON.stringify(next));
          } catch {}
          return next;
        });
      }
    } catch {
      // نبقي على آخر حالة محفوظة محلياً عند انقطاع الشبكة
    } finally {
      setOrdersRefreshing(false);
    }
  };

  useEffect(() => {
    if (view === 'orders') {
      refreshSavedOrderStatuses();
    }
  }, [view]); // eslint-disable-line react-hooks/exhaustive-deps

  // تتبع التمرير لتفعيل حركة الهيدر الشفاف -> الزجاجي بسلاسة
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return undefined;
    const onScroll = () => {
      const scrolled = el.scrollTop > 28;
      setIsScrolled((prev) => (prev === scrolled ? prev : scrolled));
    };
    onScroll();
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, []);

  // قائمة صور الواجهة الرئيسية (تعدد الصور مع التبديل التلقائي كل 4 ثوانٍ)
  const heroSlides = useMemo(() => {
    const imgs = Array.isArray(config.hero?.images) ? config.hero.images.filter(Boolean) : [];
    if (imgs.length > 0) return imgs;
    return [config.hero?.bgImage || DEFAULT_HERO_IMAGE];
  }, [config.hero?.images, config.hero?.bgImage]);

  useEffect(() => {
    if (heroIdx >= heroSlides.length) setHeroIdx(0);
  }, [heroSlides.length, heroIdx]);

  useEffect(() => {
    if (
      view !== 'home' ||
      query.trim() ||
      heroSlides.length <= 1 ||
      config.hero?.autoPlay === false ||
      heroPaused
    ) {
      return undefined;
    }
    const delay = Math.max(1500, Number(config.hero?.autoPlayInterval) || 4000);
    const timer = setInterval(() => {
      setHeroIdx((prev) => (prev + 1) % heroSlides.length);
    }, delay);
    return () => clearInterval(timer);
  }, [view, query, heroSlides.length, config.hero?.autoPlay, config.hero?.autoPlayInterval, heroPaused]);

  // تحديث عنوان الصفحة ديناميكياً ليعكس اسم المنتج أو المتجر عند التصفح والمشاركة
  useEffect(() => {
    if (!isLive || typeof document === 'undefined') return;
    if (view === 'product') {
      const activeP = products.find((pr) => String(pr.id) === String(selectedProductId));
      if (activeP?.name) {
        document.title = activeP.name;
        return;
      }
    }
    if (config?.initial?.storeName) {
      document.title = config.initial.storeName;
    }
  }, [isLive, view, selectedProductId, products, config?.initial?.storeName]);

  // فتح المنتج مباشرة عند الدخول عبر رابط المشاركة المباشر (?product=123) مرة واحدة فقط عند التحميل
  useEffect(() => {
    if (handledDeepLinkRef.current) return;
    try {
      const sp = new URLSearchParams(window.location.search);
      const prodParam = sp.get('product') || sp.get('p');
      if (prodParam && products.length > 0) {
        const found = products.find((pr) => String(pr.id) === String(prodParam));
        if (found) {
          handledDeepLinkRef.current = true;
          setSelectedProductId(found.id);
          setView('product');
        }
      }
    } catch (e) {}
  }, [products]);

  // مزامنة العرض في المصمم عند الضغط على الأقسام
  useEffect(() => {
    if (!isBuilder) return;
    if (activeSection === 'cart') {
      setView('cart');
      setCart((prev) =>
        prev.length > 0
          ? prev
          : SAMPLE_PRODUCTS.slice(0, 3).map((p, i) => ({
              key: `demo-${p.id}`,
              productId: p.id,
              variantId: null,
              name: p.name,
              image: p.images[0],
              price: p.price,
              colorName: p.colors[0]?.name,
              sizeName: p.sizes[0],
              qty: i === 0 ? 2 : 1,
              max: p.stockCount,
            }))
      );
    } else if (activeSection === 'checkout') {
      setView('checkout');
    } else if (activeSection === 'productDetails') {
      setSelectedProductId((id) => id || products[0]?.id);
      setView('product');
    } else {
      setView('home');
    }
  }, [activeSection, isBuilder]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const c = scrollRef.current;
    if (!c) return;
    if (view !== 'home') {
      if (typeof c.scrollTo === 'function') c.scrollTo({ top: 0 });
      setIsScrolled(false);
      return;
    }
    const go = (el) => el && typeof c.scrollTo === 'function' && c.scrollTo({ top: Math.max(0, el.offsetTop - 4), behavior: 'smooth' });
    if (activeSection === 'hero') go(heroRef.current);
    else if (activeSection === 'products') go(productsRef.current);
    else if (activeSection === 'footer') go(footerRef.current);
    else if (activeSection === 'header' || activeSection === 'initial') c.scrollTo({ top: 0, behavior: 'smooth' });
  }, [activeSection, view]);

  const CK = config.checkout || {};
  const homeCity = CK.homeCity || 'طرابلس';
  const insideCityFee = Number(CK.insideCityFee ?? config.cart?.deliveryFee ?? 10);
  const outsideCityFee = Number(CK.outsideCityFee ?? insideCityFee);
  const freeDeliveryThreshold = Math.max(0, Number(CK.freeDeliveryThreshold || 0));
  const effectiveFulfillment = CK.allowStorePickup && fulfillmentMethod === 'pickup' ? 'pickup' : 'delivery';
  const darbPricing = CK.deliveryPricing !== 'manual';

  const loadDarbDestinations = () => {
    setDarbDestinations((prev) => ({ ...prev, status: 'loading' }));
    fetchDarbDestinations(resolvedStoreSlug)
      .then((data) => setDarbDestinations(data))
      .catch(() => setDarbDestinations({ status: 'error', cities: [] }));
  };

  useEffect(() => {
    if (darbPricing && darbDestinations.status === 'idle') loadDarbDestinations();
  }, [darbPricing]); // eslint-disable-line react-hooks/exhaustive-deps

  // المدينة/المنطقة المحفوظة من طلب سابق يجب أن تكون ضمن قائمة درب السبيل، وإلا نصفّرها
  useEffect(() => {
    if (!darbPricing || darbDestinations.status !== 'ready') return;
    const cities = darbDestinations.cities;
    setCustomer((prev) => {
      const cityObj = cities.find((c) => c.city === prev.city) || cities.find((c) => c.city === homeCity) || cities[0];
      if (!cityObj) return prev;
      const areaOk = cityObj.areas.some((a) => a.name === prev.area);
      if (cityObj.city === prev.city && (areaOk || !prev.area)) return prev;
      return { ...prev, city: cityObj.city, area: areaOk ? prev.area : '' };
    });
  }, [darbPricing, darbDestinations]); // eslint-disable-line react-hooks/exhaustive-deps

  const cartCount = cart.reduce((s, i) => s + i.qty, 0);
  const subtotal = cart.reduce((s, i) => s + i.qty * Number(i.price || 0), 0);
  const qualifiesForFreeDelivery =
    effectiveFulfillment === 'delivery' && freeDeliveryThreshold > 0 && subtotal >= freeDeliveryThreshold;
  // أسعار درب السبيل (الافتراضي): نقل بين الفروع + توصيل للباب + إضافة التوصيل النسائي
  const darbCity = darbPricing ? (darbDestinations?.cities || []).find((c) => c.city === customer.city) : null;
  const darbArea = darbCity ? darbCity.areas.find((a) => a.name === customer.area) : null;
  const darbFemaleFee = customer.gender === 'نسائي' ? Number(darbDestinations?.female_fee ?? 10) : 0;
  const darbQuote = darbArea ? darbArea.fee + darbFemaleFee : null;
  const rawCityDeliveryFee = darbPricing
    ? (darbQuote ?? 0)
    : (customer.city === homeCity ? insideCityFee : outsideCityFee);
  const deliveryFeePending =
    darbPricing && effectiveFulfillment === 'delivery' && cart.length > 0 && !qualifiesForFreeDelivery && darbQuote == null;
  const deliveryFee =
    cart.length === 0 || effectiveFulfillment === 'pickup' || qualifiesForFreeDelivery
      ? 0
      : Math.max(0, rawCityDeliveryFee);
  const total = subtotal + deliveryFee;

  // رقم واتساب المتجر: من خانة «رقم الواتساب» فقط — لا يؤخذ من أرقام التواصل
  const storeWhatsappNumber = useMemo(() => {
    const waSocial = (config.footer?.socials || []).find((s) => s.id === 'soc-wa' && s.enabled && s.handle);
    return waSocial?.handle ? normalizeLibyanWhatsapp(waSocial.handle) : '';
  }, [config.footer?.socials]);

  const defaultVariantInfo = (p) => {
    for (const c of p.colors || []) {
      const v = (c.variants || []).find((x) => x.id === p.default_variant_id);
      if (v) return { variantId: v.id, colorName: c.name, sizeName: v.size_name, max: v.quantity_available };
    }
    return {
      variantId: p.default_variant_id || null,
      colorName: p.colors?.[0]?.name,
      sizeName: p.sizes?.[0],
      max: p.stockCount > 0 ? p.stockCount : 99,
    };
  };

  useEffect(() => {
    return () => {
      if (lastAddedTimerRef.current) clearTimeout(lastAddedTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (cart.length === 0) {
      setCartBarDismissed(false);
      setLastAddedToast(null);
    }
  }, [cart.length]);

  const addToCart = (p, info = null, qty = 1) => {
    const vi = info || defaultVariantInfo(p);
    const key = `${p.id}-${vi.variantId || vi.colorName + vi.sizeName}`;
    setCart((prev) => {
      const ex = prev.find((i) => i.key === key);
      if (ex) {
        return prev.map((i) => (i.key === key ? { ...i, qty: Math.min(i.max, i.qty + qty) } : i));
      }
      return [
        ...prev,
        {
          key,
          productId: p.id,
          variantId: vi.variantId,
          name: p.name,
          image: vi.image || (p.images || [])[0],
          price: p.price,
          colorName: vi.colorName,
          sizeName: vi.sizeName,
          qty: Math.min(Math.max(1, vi.max || 1), qty),
          max: Math.max(1, vi.max || 1),
        },
      ];
    });
    // الدمج الذكي: إظهار شريط السلة السفلي مع تأكيد فوري للإضافة (يبقى ظاهراً حتى يفتحه الزبون أو يغلقه)
    setCartBarDismissed(false);
    setLastAddedToast({ name: p.name, qty });
    if (lastAddedTimerRef.current) clearTimeout(lastAddedTimerRef.current);
    lastAddedTimerRef.current = setTimeout(() => {
      setLastAddedToast(null);
    }, 3600);
  };

  const changeQty = (key, delta) =>
    setCart((prev) =>
      prev
        .map((i) => (i.key === key ? { ...i, qty: Math.max(0, Math.min(i.max, i.qty + delta)) } : i))
        .filter((i) => i.qty > 0)
    );

  const productQtyInCart = (pid) => cart.filter((i) => i.productId === pid).reduce((s, i) => s + i.qty, 0);
  const firstKeyOf = (pid) => cart.find((i) => i.productId === pid)?.key;

  const openProduct = (p) => {
    setSelectedProductId(p.id);
    setView('product');
    setMenuOpen(false);
  };

  const openCollection = (col) => {
    setActiveCollection(col);
    setCollectionSort('latest');
    setView('collection');
    setMenuOpen(false);
  };

  const goHome = (target = null) => {
    setView('home');
    setMenuOpen(false);
    if (target) {
      setTimeout(() => {
        const el = target === 'products' ? productsRef.current : footerRef.current;
        if (el && scrollRef.current) scrollRef.current.scrollTo({ top: el.offsetTop - 4, behavior: 'smooth' });
      }, 60);
    }
  };

  // أسماء الكتالوجات الحقيقية فقط (بدون فلاتر تخفيضات أو أسعار أسفل الصورة الرئيسية)
  const catalogNames = useMemo(() => {
    const seen = new Set();
    const names = [];
    for (const p of products) {
      const name = (p.category || '').trim();
      if (name && !seen.has(name)) {
        seen.add(name);
        names.push(name);
      }
    }
    return names;
  }, [products]);

  useEffect(() => {
    if (activeCatalog !== 'all' && !catalogNames.includes(activeCatalog)) {
      setActiveCatalog('all');
    }
  }, [catalogNames, activeCatalog]);

  // منتجات المختارات (الأكثر مبيعاً + قارب على النفاد + العروض)
  const featuredProducts = useMemo(() => {
    const rank = (p) => {
      let s = Number(p.sales_count || p.sold_count || 0) * 12;
      if (p.is_featured) s += 80;
      const stock = Number(p.stockCount ?? 999);
      if (stock > 0 && stock <= 6) s += 55 - stock * 5;
      if (
        (p.compare_at_price && Number(p.compare_at_price) > Number(p.price)) ||
        (p.oldPrice && Number(p.oldPrice) > Number(p.price))
      ) {
        s += 45;
      }
      return s;
    };
    return [...products].sort((a, b) => rank(b) - rank(a));
  }, [products]);

  // تجميع المنتجات حسب الكتالوج
  const catalogGroups = useMemo(() => {
    const map = new Map();
    for (const p of products) {
      const cat = (p.category || 'منتجات المتجر').trim();
      if (!map.has(cat)) map.set(cat, []);
      map.get(cat).push(p);
    }
    return Array.from(map.entries()).map(([name, items]) => ({ name, items }));
  }, [products]);

  const filteredProducts = useMemo(() => {
    let list = query.trim()
      ? products.filter((p) =>
          `${p.name} ${p.category || ''} ${p.code || ''}`.toLowerCase().includes(query.trim().toLowerCase())
        )
      : [...products];
    if (activeCatalog !== 'all') {
      list = list.filter((p) => (p.category || '').trim() === activeCatalog);
    }
    return list;
  }, [products, query, activeCatalog]);

  const collectionItems = useMemo(() => {
    if (!activeCollection) return [];
    let list = products;
    if (activeCollection.type === 'featured') list = featuredProducts;
    else if (activeCollection.type === 'catalog') {
      list = products.filter((p) => (p.category || 'منتجات المتجر').trim() === activeCollection.catalogName);
    }
    if (collectionSort === 'price_asc') {
      return [...list].sort((a, b) => Number(a.price || 0) - Number(b.price || 0));
    }
    if (collectionSort === 'price_desc') {
      return [...list].sort((a, b) => Number(b.price || 0) - Number(a.price || 0));
    }
    return list;
  }, [activeCollection, featuredProducts, products, collectionSort]);

  const shareCustomerLocation = async () => {
    setLocationError('');
    setLocationBusy(true);
    try {
      setCustomerLocation(await getCurrentLocation());
    } catch (err) {
      setLocationError(err.message);
    } finally {
      setLocationBusy(false);
    }
  };

  // بعد ظهور الأخطاء: نرفع الزبون لأول حقل فيه خطأ ونضع المؤشر داخله
  useEffect(() => {
    if (!errorFocus) return;
    const input = checkoutFormRef.current?.querySelector(`[data-field="${errorFocus.field}"]`);
    if (!input) return;
    const scroller = scrollRef.current;
    const wrapper = input.closest('[data-field-wrap]') || input;
    input.focus({ preventScroll: true });
    if (scroller && typeof scroller.scrollTo === 'function') {
      const offset = wrapper.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
      scroller.scrollTo({ top: Math.max(0, scroller.scrollTop + offset - 80), behavior: 'smooth' });
    }
  }, [errorFocus]);

  useEffect(() => {
    if (view === 'checkout') return;
    setFieldErrors({});
    setGeneralError('');
    setErrorFocus(null);
  }, [view]);

  const clearFieldError = (field) =>
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });

  const showFieldErrors = (errors) => {
    setFieldErrors(Object.fromEntries(errors.map((item) => [item.field, item.message])));
    setErrorFocus({ field: errors[0].field });
  };

  const submitOrder = async (e) => {
    e.preventDefault();
    setGeneralError('');
    const errors = validateCheckout(customer, { isPickup: effectiveFulfillment === 'pickup', darbPricing });
    if (errors.length) return showFieldErrors(errors);
    setFieldErrors({});
    if (cart.length === 0) return setGeneralError('السلة فارغة، أضف منتجاً قبل تأكيد الطلب');
    const phones = customer.phones.map((p) => p.trim()).filter(Boolean);

    const orderSnapshot = {
      items: cart.map((i) => ({ name: i.name, qty: i.qty, price: i.price, colorName: i.colorName, sizeName: i.sizeName })),
      total,
      deliveryFee,
      fulfillment: effectiveFulfillment,
      city: customer.city,
      area: customer.area.trim(),
      gender: customer.gender,
      customerName: customer.name.trim(),
    };

    if (!isLive || !onPlaceOrder) {
      const demoRes = { order_id: '1043', tracking_token: '' };
      setOrderResult({ ...demoRes, snapshot: orderSnapshot });
      persistLocalOrder(demoRes, orderSnapshot);
      setView('success');
      return;
    }
    const signature = JSON.stringify([
      cart.map((i) => [i.productId, i.variantId, i.qty]),
      phones,
      effectiveFulfillment,
      customer.city,
      customer.area.trim(),
      customer.addressDetails.trim(),
      customer.gender,
    ]);
    if (orderAttemptRef.current.signature !== signature) {
      // randomUUID غير متاح على اتصال HTTP العادي، فنبني مفتاحاً بديلاً
      orderAttemptRef.current = {
        signature,
        id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`,
      };
    }
    setSubmitting(true);
    try {
      const res = await onPlaceOrder({
        client_request_id: orderAttemptRef.current.id,
        customer_name: customer.name.trim(),
        customer_phone: phones[0],
        customer_phones: phones,
        customer_city: effectiveFulfillment === 'pickup' ? homeCity : customer.city,
        customer_area: effectiveFulfillment === 'pickup' ? 'استلام من الفرع' : customer.area.trim(),
        customer_address: effectiveFulfillment === 'pickup' ? 'استلام من الفرع' : customer.area.trim(),
        address_details: effectiveFulfillment === 'pickup' ? '' : customer.addressDetails.trim(),
        delivery_gender: customer.gender,
        notes: customer.notes.trim(),
        delivery_fee: deliveryFee,
        fulfillment_method: effectiveFulfillment,
        ...(effectiveFulfillment === 'delivery' && customerLocation
          ? { customer_latitude: customerLocation.lat, customer_longitude: customerLocation.lng }
          : {}),
        items: cart.map((i) => ({ product_id: i.productId, variant_id: i.variantId, quantity: i.qty })),
      });
      const nextOrders = persistLocalOrder(res, orderSnapshot);
      const savedProfile = {
        name: customer.name.trim(),
        phones,
        // الاستلام من الفرع لا يمحو عنوان الزبون المحفوظ
        city: customer.city,
        area: customer.area.trim(),
        addressDetails: customer.addressDetails.trim(),
        gender: customer.gender,
      };
      try {
        localStorage.setItem(profileStorageKey, JSON.stringify(savedProfile));
      } catch {}

      orderAttemptRef.current = { signature: '', id: '' };
      setOrderResult({ ...res, snapshot: orderSnapshot });
      setCart([]);
      setCustomerLocation(null);
      // نبقي بيانات الزبون محفوظة جاهزة للطلب القادم ونفرّغ الملاحظات فقط
      setCustomer({
        name: savedProfile.name,
        phones: savedProfile.phones.length ? savedProfile.phones : [''],
        city: savedProfile.city,
        area: savedProfile.area,
        addressDetails: savedProfile.addressDetails,
        gender: savedProfile.gender,
        notes: '',
      });
      setView('success');

      // تجهيز حزمة النقل التلقائي (PWA Handoff) في الخلفية بدون تأخير شاشة التأكيد
      if (typeof onCreatePwaHandoff === 'function') {
        const deviceToken = getOrCreateStorefrontSyncToken(storageScope);
        onCreatePwaHandoff({
          ...(deviceToken ? { handoff_token: deviceToken } : {}),
          customer: savedProfile,
          orders: nextOrders,
          wishlist: wishlistIds,
        })
          .then((handoffRes) => {
            const hTok = handoffRes?.handoff_token || '';
            if (!hTok) return;
            setPwaHandoffToken(hTok);
            rememberStorefrontSyncToken(storageScope, hTok);
            applyDeviceSyncHead(hTok, true);
          })
          .catch(() => {});
      }

      // إذا كان الزبون قد وافق على الإشعارات مسبقاً، نربط طلبه الجديد تلقائياً بصمت
      syncExistingStorefrontCustomerPush({
        storeIdentifier: resolvedStoreSlug,
        orders: nextOrders,
      });
    } catch (err) {
      const failure = classifyOrderError(err);
      const fieldIsVisible = failure.field && !(failure.field === 'area' && effectiveFulfillment === 'pickup');
      if (fieldIsVisible) showFieldErrors([failure]);
      else setGeneralError(failure.message);
    } finally {
      setSubmitting(false);
    }
  };

  const canCustomizeSections = Boolean(isBuilder && onSelectSection);
  const sectionInteractiveCls = canCustomizeSections ? 'cursor-pointer' : '';

  const sectionRing = (id) =>
    canCustomizeSections && activeSection === id ? 'outline outline-2 outline-offset-[-2px] outline-[#800000]' : '';

  // عند الضغط على أي قسم في المتجر يتم فتح شاشة التخصيص متعه تلقائي (فقط في وضع التخصيص)
  const handleSectionClick = (id) => (e) => {
    if (canCustomizeSections) {
      e.stopPropagation();
      onSelectSection(id);
    }
  };

  // زر موحد بالهوية
  const unifiedBtnStyle = {
    backgroundColor: primary,
    color: btnTextColor,
    border: btnBorderWidth > 0 ? `${btnBorderWidth}px solid ${btnBorderColor}` : 'none',
  };

  // أسطح البطاقات والأزرار الأيقونية تتكيّف تلقائياً مع لون خلفية المتجر (فاتح دافئ أو داكن)
  const storeBgIsDark = isDarkColor(config.initial.storeBgColor);
  const cardSurfaceBg = storeBgIsDark ? 'rgba(255, 255, 255, 0.055)' : '#FFFDF9';
  const cardBorderClr = storeBgIsDark ? 'rgba(255, 255, 255, 0.11)' : 'rgba(36, 25, 20, 0.08)';
  const cardShadow = storeBgIsDark
    ? '0 10px 24px -16px rgba(0, 0, 0, 0.55)'
    : '0 10px 24px -16px rgba(56, 36, 24, 0.14)';
  const imgBackdropBg = storeBgIsDark ? 'rgba(255, 255, 255, 0.05)' : '#EFE7DC';
  const frostedHeaderBg = hexToRgba(config.initial.storeBgColor, storeBgIsDark ? 0.84 : 0.88);

  // ================================================================ الهيدر
  const H = config.header;
  const HR = config.hero;
  const announcementEnabled = Boolean(H.announcementBar?.enabled && H.announcementBar?.text?.trim());
  const isOverlayHeader =
    view === 'home' &&
    !query.trim() &&
    H.template !== 3 &&
    HR.template === 1 &&
    H.transparentOnHero !== false &&
    H.template !== 4;
  const headerOnHero = isOverlayHeader && !isScrolled && !searchOpen;
  const headerCompact = isScrolled && !searchOpen;
  const isFloatingPill = H.template === 4 && !searchOpen;

  const headerIconMode = H.iconStyle === 'circle' ? 'circle' : 'plain';
  const headerInkColor = headerOnHero ? '#FFFDF9' : unifiedTextColor;
  const headerIconStyle =
    headerIconMode === 'circle'
      ? headerOnHero
        ? {
            color: '#FFFDF9',
            backgroundColor: 'rgba(18, 12, 9, 0.24)',
            border: '1px solid rgba(255, 255, 255, 0.22)',
          }
        : {
            color: unifiedTextColor,
            backgroundColor: storeBgIsDark ? 'rgba(255, 255, 255, 0.08)' : 'rgba(36, 25, 20, 0.045)',
            border: `1px solid ${cardBorderClr}`,
          }
      : {
          color: headerInkColor,
          backgroundColor: 'transparent',
          border: 'none',
          filter: headerOnHero ? 'drop-shadow(0 1px 4px rgba(0,0,0,0.42))' : 'none',
        };
  const headerIconSvgCls = `${headerIconMode === 'circle' ? 'w-[15px] h-[15px]' : 'w-[19px] h-[19px]'} ${wide('md:w-[21px] md:h-[21px]')}`;
  const headerIconStroke = headerIconMode === 'circle' ? 1.85 : 1.75;

  const IconBtn = ({ onClick, children, label }) => (
    <button
      type="button"
      aria-label={label}
      data-icon-style={headerIconMode}
      onClick={(e) => {
        e.stopPropagation();
        onClick(e);
      }}
      className={
        headerIconMode === 'circle'
          ? `w-8 h-8 rounded-full flex items-center justify-center relative active:scale-95 transition-all duration-300 backdrop-blur-md cursor-pointer ${wide('md:w-10 md:h-10')}`
          : `w-8 h-8 flex items-center justify-center relative hover:opacity-70 active:scale-90 transition-all duration-200 cursor-pointer ${wide('md:w-10 md:h-10')}`
      }
      style={headerIconStyle}
    >
      {children}
    </button>
  );

  const CartIcon = () =>
    H.showCart ? (
      <IconBtn label="السلة" onClick={() => setView('cart')}>
        <ShoppingCart className={headerIconSvgCls} strokeWidth={headerIconStroke} />
        {cartCount > 0 && (
          <span
            className={`absolute min-w-[16px] h-[16px] px-1 rounded-full text-[9.5px] font-bold flex items-center justify-center shadow-xs ${
              headerIconMode === 'circle' ? '-top-1 -left-1' : 'top-0 left-0'
            }`}
            style={{ backgroundColor: primary, color: btnTextColor }}
          >
            {cartCount}
          </span>
        )}
      </IconBtn>
    ) : null;

  const MenuIcon = () =>
    H.showMenu ? (
      <IconBtn label="القائمة" onClick={() => setMenuOpen(true)}>
        <Menu className={headerIconSvgCls} strokeWidth={headerIconStroke} />
      </IconBtn>
    ) : null;

  const SearchIcon = () =>
    H.showSearch && H.template !== 3 ? (
      <IconBtn
        label="بحث"
        onClick={() => {
          setSearchOpen((s) => !s);
          setView('home');
        }}
      >
        <Search className={headerIconSvgCls} strokeWidth={headerIconStroke} />
      </IconBtn>
    ) : null;

  const Brand = ({ center = false }) => {
    const showName = H.showStoreName !== false || !H.showLogo;
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          goHome();
        }}
        className={`flex items-center gap-2 min-w-0 max-w-full cursor-pointer transition-all duration-300 ${
          center ? 'justify-center text-center' : 'text-right'
        }`}
      >
        {H.showLogo && (
          <StoreLogo
            config={config}
            size={headerCompact ? 26 : showName ? 30 : 34}
            onDark={headerOnHero}
          />
        )}
        {showName && (
          <span
            className={`block font-bold leading-tight truncate tracking-tight transition-all duration-300 ${
              center
                ? headerCompact
                  ? 'text-[14px]'
                  : 'text-[15.5px]'
                : headerCompact
                ? 'text-[13.5px] max-w-[140px]'
                : 'text-[14.5px] max-w-[155px]'
            } ${wide('md:text-[19px] md:max-w-[320px]')}`}
            style={{
              color: headerInkColor,
              textShadow: headerOnHero ? '0 1px 8px rgba(0,0,0,0.28)' : 'none',
            }}
          >
            {config.initial.storeName}
          </span>
        )}
      </button>
    );
  };

  const renderAnnouncementBar = () =>
    announcementEnabled ? (
      <div
        data-testid="announcement-bar"
        onClick={handleSectionClick('header')}
        className={`w-full px-3 py-1.5 text-center text-[11px] font-bold tracking-tight flex items-center justify-center gap-1.5 ${sectionInteractiveCls}`}
        style={{
          backgroundColor: H.announcementBar.bgColor || primary,
          color: H.announcementBar.textColor || getAutoContrastText(H.announcementBar.bgColor || primary),
        }}
      >
        <span className="truncate">{H.announcementBar.text}</span>
      </div>
    ) : null;

  const renderHeader = () => {
    const positionCls = isOverlayHeader ? 'absolute top-0 inset-x-0 z-30' : 'sticky top-0 z-30';
    const innerHeight =
      H.template === 2
        ? headerCompact
          ? 'h-[48px]'
          : 'h-[54px]'
        : headerCompact
        ? 'h-[46px]'
        : 'h-[52px]';
    const rowCls = wide('md:h-[72px] md:w-full md:max-w-[1200px] md:mx-auto md:px-3');
    const desktopNav = (showFrom) => isLive && (
      <nav data-testid="desktop-nav" className={`hidden ${showFrom} items-center gap-1 mr-5 shrink-0`}>
        {[
          { id: 'home', label: 'الرئيسية', on: () => goHome() },
          { id: 'products', label: 'المنتجات', on: () => goHome('products') },
          { id: 'orders', label: 'طلباتي', on: () => setView('orders') },
          { id: 'favorites', label: 'مفضلاتي', on: () => setView('favorites') },
        ].map((link) => (
          <button
            key={link.id}
            type="button"
            data-testid={`desktop-nav-${link.id}`}
            onClick={(e) => {
              e.stopPropagation();
              link.on();
            }}
            className="h-9 px-3.5 rounded-full text-[13.5px] font-bold opacity-85 hover:opacity-100 hover:bg-black/[0.06] transition cursor-pointer"
            style={{ color: headerInkColor }}
          >
            {link.label}
          </button>
        ))}
      </nav>
    );

    const barStyle = headerOnHero
      ? {
          background:
            'linear-gradient(180deg, rgba(16,11,8,0.46) 0%, rgba(16,11,8,0.16) 72%, rgba(16,11,8,0) 100%)',
          borderColor: 'transparent',
        }
      : {
          backgroundColor: frostedHeaderBg,
          borderColor: cardBorderClr,
          boxShadow: isFloatingPill
            ? '0 10px 28px -10px rgba(24, 16, 12, 0.24)'
            : isScrolled
            ? '0 6px 20px -14px rgba(24, 16, 12, 0.18)'
            : 'none',
        };

    return (
      <header
        data-header-mode={headerOnHero ? 'transparent' : isFloatingPill ? 'floating' : 'solid'}
        data-header-template={String(H.template)}
        data-header-icon-style={headerIconMode}
        onClick={handleSectionClick('header')}
        className={`${positionCls} pt-[var(--sf-top,0px)] transition-all duration-300 ease-out ${sectionInteractiveCls} ${sectionRing('header')}`}
        style={isInstalledShopApp && !headerOnHero && !isFloatingPill ? { backgroundColor: frostedHeaderBg } : undefined}
      >
        {renderAnnouncementBar()}
        <div className={isFloatingPill ? `px-3 pt-2 pb-1 ${pageCls}` : ''}>
          <div
            className={`transition-all duration-300 ease-out ${
              isFloatingPill
                ? 'rounded-full border backdrop-blur-xl px-2.5'
                : headerOnHero
                ? 'px-3'
                : 'border-b backdrop-blur-xl px-3'
            }`}
            style={barStyle}
          >
          {H.template === 2 ? (
            <div
              data-testid="header-centered-layout"
              className={`${innerHeight} grid grid-cols-[minmax(68px,1fr)_minmax(0,auto)_minmax(68px,1fr)] items-center gap-1 transition-all duration-300 ${rowCls}`}
            >
              <div className="flex items-center justify-start gap-1">
                <MenuIcon />
                <SearchIcon />
                {desktopNav('xl:flex')}
              </div>
              <div className="flex justify-center min-w-0 px-1">
                <Brand center />
              </div>
              <div className="flex items-center justify-end">
                <CartIcon />
              </div>
            </div>
          ) : (
            <div className={`${innerHeight} flex items-center justify-between gap-2 transition-all duration-300 ${rowCls}`}>
              <div className="flex items-center gap-1.5 min-w-0">
                <MenuIcon />
                <Brand />
                {desktopNav('lg:flex')}
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <SearchIcon />
                <CartIcon />
              </div>
            </div>
          )}

          {((H.template === 3 && H.showSearch) || searchOpen) && (
            <div className={`pb-2.5 pt-0.5 ${wide('md:w-full md:max-w-[640px] md:mx-auto')}`}>
              <div
                className="flex items-center gap-2 rounded-full px-3.5 h-9 shadow-2xs"
                style={{ backgroundColor: cardSurfaceBg, border: `1px solid ${cardBorderClr}` }}
              >
                <Search className="w-3.5 h-3.5 opacity-50" style={{ color: unifiedTextColor }} />
                <input
                  value={query}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    if (view !== 'home') setView('home');
                  }}
                  placeholder="ابحث عن منتج..."
                  className="flex-1 bg-transparent outline-none text-[12.5px]"
                  style={{ color: unifiedTextColor }}
                />
                {query && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setQuery('');
                    }}
                  >
                    <X className="w-3.5 h-3.5 opacity-50" style={{ color: unifiedTextColor }} />
                  </button>
                )}
              </div>
            </div>
          )}
          </div>
        </div>
      </header>
    );
  };

  // ================================================================ الواجهة الرئيسية (متعددة الصور + تبديل تلقائي 4 ثوانٍ)
  const alignCls = { right: 'items-start text-right', center: 'items-center text-center', left: 'items-end text-left' }[
    HR.contentAlign || 'right'
  ];
  const posCls = { top: 'justify-start', center: 'justify-center', bottom: 'justify-end' }[HR.contentPosition || 'bottom'];
  const btnSize = { sm: 'h-8 px-4 text-[11.5px]', md: 'h-9 px-5 text-[12.5px]', lg: 'h-11 px-6 text-[13.5px]' }[
    HR.buttonSize || 'md'
  ];

  const stepHero = (delta) => (e) => {
    if (e) e.stopPropagation();
    if (heroSlides.length <= 1) return;
    setHeroIdx((prev) => (prev + delta + heroSlides.length) % heroSlides.length);
  };

  const onHeroTouchStart = (e) => {
    setHeroPaused(true);
    heroTouchStartX.current = e.touches?.[0]?.clientX ?? null;
  };

  const onHeroTouchEnd = (e) => {
    setHeroPaused(false);
    const startX = heroTouchStartX.current;
    const endX = e.changedTouches?.[0]?.clientX ?? null;
    heroTouchStartX.current = null;
    if (startX === null || endX === null || heroSlides.length <= 1) return;
    const dx = endX - startX;
    if (Math.abs(dx) > 36) {
      setHeroIdx((prev) => (prev + (dx > 0 ? -1 : 1) + heroSlides.length) % heroSlides.length);
    }
  };

  const renderHeroMedia = (withBottomScrim = true) => {
    const baseScale = (HR.imageScale || 100) / 100;
    const hasMulti = heroSlides.length > 1;
    return (
      <>
        {heroSlides.map((src, i) => {
          const active = i === heroIdx % heroSlides.length;
          const resolvedSrc = resolveImg(src);
          const meta = heroImgMeta[resolvedSrc];
          const needsSharpDesktopFit = Boolean(
            isLive &&
              meta &&
              meta.w > 0 &&
              meta.h > 0 &&
              (meta.w / meta.h < 1.25 || meta.w < 1200)
          );
          const desktopScale = active && baseScale === 1 ? undefined : `scale(${active ? baseScale : baseScale * 1.04})`;
          return (
            <React.Fragment key={`${src}-${i}`}>
              {needsSharpDesktopFit && (
                <img
                  src={resolvedSrc}
                  alt=""
                  draggable={false}
                  aria-hidden="true"
                  data-testid="hero-desktop-ambient-bg"
                  className={`hidden ${wide('md:block')} absolute inset-0 w-full h-full object-cover scale-110 blur-2xl brightness-75 select-none pointer-events-none transition-opacity duration-700 ease-out ${
                    active ? 'opacity-90' : 'opacity-0'
                  }`}
                  style={{
                    objectPosition: `${HR.imagePosX}% ${HR.imagePosY}%`,
                  }}
                />
              )}
              <img
                src={resolvedSrc}
                alt=""
                draggable={false}
                aria-hidden={!active}
                data-testid={active ? 'hero-active-image' : undefined}
                data-desktop-fit={needsSharpDesktopFit ? 'contain' : 'cover'}
                ref={(el) => {
                  if (el?.complete && el.naturalWidth > 0 && el.naturalHeight > 0) {
                    const nw = el.naturalWidth;
                    const nh = el.naturalHeight;
                    setHeroImgMeta((prev) =>
                      prev[resolvedSrc]?.w === nw && prev[resolvedSrc]?.h === nh
                        ? prev
                        : { ...prev, [resolvedSrc]: { w: nw, h: nh } }
                    );
                  }
                }}
                onLoad={(e) => {
                  const nw = e.currentTarget?.naturalWidth || 0;
                  const nh = e.currentTarget?.naturalHeight || 0;
                  if (nw > 0 && nh > 0) {
                    setHeroImgMeta((prev) =>
                      prev[resolvedSrc]?.w === nw && prev[resolvedSrc]?.h === nh
                        ? prev
                        : { ...prev, [resolvedSrc]: { w: nw, h: nh } }
                    );
                  }
                }}
                className={`absolute inset-0 w-full h-full object-cover ${
                  needsSharpDesktopFit ? wide('md:object-contain') : ''
                } select-none transition-all duration-700 ease-out ${
                  active ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
                style={{
                  objectPosition: `${HR.imagePosX}% ${HR.imagePosY}%`,
                  transform: desktopScale,
                  filter: HR.blur ? `blur(${HR.blur}px)` : undefined,
                }}
              />
            </React.Fragment>
          );
        })}

        <div
          className="absolute inset-0 pointer-events-none"
          style={{ backgroundColor: HR.overlayColor, opacity: (HR.overlayOpacity || 0) / 100 }}
        />

        {withBottomScrim && (
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(18,12,9,0.22) 0%, rgba(18,12,9,0.03) 36%, rgba(18,12,9,0.68) 100%)',
            }}
          />
        )}

        {/* أسهم التمرير البسيطة والناعمة عند تمرير الماوس */}
        {hasMulti && HR.showArrows !== false && (
          <>
            <button
              type="button"
              aria-label="الصورة السابقة"
              onClick={stepHero(-1)}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-full bg-black/28 hover:bg-black/48 backdrop-blur-md text-white/95 border border-white/20 flex items-center justify-center transition-all duration-300 opacity-0 group-hover/hero:opacity-100 focus:opacity-100 active:scale-90 cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="الصورة التالية"
              onClick={stepHero(1)}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 z-20 w-7 h-7 rounded-full bg-black/28 hover:bg-black/48 backdrop-blur-md text-white/95 border border-white/20 flex items-center justify-center transition-all duration-300 opacity-0 group-hover/hero:opacity-100 focus:opacity-100 active:scale-90 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          </>
        )}

        {/* مؤشرات التقدم أسفل الصورة الرئيسية */}
        {hasMulti && (
          <div className="absolute bottom-9 inset-x-5 z-20 flex items-center justify-center gap-1.5">
            {heroSlides.map((_, i) => {
              const active = i === heroIdx % heroSlides.length;
              return (
                <button
                  key={i}
                  type="button"
                  aria-label={`شريحة ${i + 1}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    setHeroIdx(i);
                  }}
                  className="h-[3px] flex-1 max-w-[34px] rounded-full bg-white/30 overflow-hidden cursor-pointer"
                >
                  <span
                    className={`block h-full rounded-full bg-white transition-all duration-500 ${
                      active ? 'w-full opacity-100' : 'w-0 opacity-0'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        )}
      </>
    );
  };

  const handleHeroButtonClick = (b) => (e) => {
    e.stopPropagation();
    const action = b?.actionType || 'products';
    if (action === 'catalog' && b.actionCatalog) {
      setActiveCatalog(b.actionCatalog);
      goHome('products');
      return;
    }
    if (action === 'whatsapp' && storeWhatsappNumber) {
      window.open(`https://wa.me/${storeWhatsappNumber}`, '_blank', 'noopener,noreferrer');
      return;
    }
    if (action === 'footer') {
      goHome('footer');
      return;
    }
    goHome('products');
  };

  const heroContent = (onImage) => {
    // منع اختفاء النص الأبيض فوق البطاقة الفاتحة في قالب «نص أسفل الصورة» (قالب 3)
    const rawTitleColor = HR.title.color;
    const rawSubColor = HR.subtitle.color;
    const resolvedTitleColor = onImage
      ? rawTitleColor || '#FFFDF9'
      : rawTitleColor && !(!storeBgIsDark && !isDarkColor(rawTitleColor))
      ? rawTitleColor
      : unifiedTextColor;
    const resolvedSubColor = onImage
      ? rawSubColor || '#F3E9DF'
      : rawSubColor && !(!storeBgIsDark && !isDarkColor(rawSubColor))
      ? rawSubColor
      : unifiedTextColor;

    return (
      <div className={`flex flex-col gap-1.5 ${alignCls}`}>
        {HR.title.text && (
          <h2
            data-testid="hero-title"
            className={`font-black leading-snug inline-block tracking-tight ${wide('md:text-[38px]! lg:text-[50px]! md:max-w-[680px]')}`}
            style={{
              color: resolvedTitleColor,
              fontSize: HR.title.size || 23,
            }}
          >
            {HR.title.text}
          </h2>
        )}
        {HR.subtitle.text && (
          <p
            data-testid="hero-subtitle"
            className={`leading-relaxed font-medium opacity-90 max-w-[290px] ${wide('md:text-[17px]! md:max-w-[520px]')}`}
            style={{ color: resolvedSubColor, fontSize: HR.subtitle.size || 13 }}
          >
            {HR.subtitle.text}
          </p>
        )}
        {HR.buttons.length > 0 && (
          <div className={`flex flex-wrap gap-2 mt-2 ${HR.contentAlign === 'center' ? 'justify-center' : ''}`}>
            {HR.buttons.map((b) => {
              const isTrans = Boolean(b.isTransparent);
              const bBg = isTrans
                ? onImage
                  ? 'rgba(255,255,255,0.14)'
                  : 'transparent'
                : b.customColor
                ? b.bgColor
                : primary;
              const bText = isTrans
                ? onImage
                  ? '#FFFDF9'
                  : primary
                : b.customColor
                ? b.textColor || getAutoContrastText(b.bgColor)
                : btnTextColor;
              const bBorder = isTrans
                ? onImage
                  ? 'rgba(255,255,255,0.75)'
                  : primary
                : b.customColor
                ? b.borderColor || b.bgColor
                : btnBorderColor;
              const bWidth = isTrans ? Math.max(1, Number(b.borderWidth || 1)) : Number(b.borderWidth ?? btnBorderWidth ?? 0);
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={handleHeroButtonClick(b)}
                  className={`${btnSize} rounded-full font-bold transition active:scale-95 shadow-md backdrop-blur-xs cursor-pointer ${wide('md:h-12 md:px-8 md:text-[14.5px]')}`}
                  style={{
                    backgroundColor: bBg,
                    color: bText,
                    border: bWidth > 0 ? `${bWidth}px solid ${bBorder}` : 'none',
                  }}
                >
                  {b.text}
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  const renderHero = () => {
    const fixedHeight = Number(HR.height) || 380;
    const contentTopPad = isOverlayHeader && HR.contentPosition === 'top' ? (announcementEnabled ? 'pt-24' : 'pt-16') : 'pt-6';
    const hasCurvedBottom = (HR.bottomEdgeTemplate || 'smooth-arc') !== 'clean-straight';
    const contentBottomPad = hasCurvedBottom
      ? heroSlides.length > 1
        ? 'pb-14'
        : 'pb-12'
      : heroSlides.length > 1
      ? 'pb-9'
      : 'pb-6';
    const cardFillForTemplate3 = storeBgIsDark ? config.initial.storeBgColor : '#FFFDF9';
    return (
      <section
        ref={heroRef}
        onClick={handleSectionClick('hero')}
        onMouseEnter={() => setHeroPaused(true)}
        onMouseLeave={() => setHeroPaused(false)}
        onTouchStart={onHeroTouchStart}
        onTouchEnd={onHeroTouchEnd}
        className={`${sectionInteractiveCls} ${sectionRing('hero')}`}
      >
        {HR.template === 2 ? (
          <div className={`px-3 pt-2.5 pb-1 ${pageCls} ${wide('md:px-6 md:pt-5')}`}>
            <div
              className={`group/hero relative overflow-hidden rounded-t-[26px] ${wide('md:h-[440px]! lg:h-[520px]!')}`}
              style={{
                height: fixedHeight,
                borderRadius: hasCurvedBottom ? '26px 26px 0 0' : '26px',
              }}
            >
              {renderHeroMedia(true)}
              <div className={`relative h-full flex flex-col px-5 pt-5 ${contentBottomPad} ${posCls} z-10 ${wide('md:px-12 md:pt-12 md:pb-16')}`}>
                {heroContent(true)}
              </div>
              <StoreEdgeDivider
                position="hero-bottom"
                templateId={HR.bottomEdgeTemplate}
                fillColor={config.initial.storeBgColor}
              />
            </div>
          </div>
        ) : HR.template === 3 ? (
          <div className={`px-3 pt-2.5 pb-1 ${pageCls} ${wide('md:px-6 md:pt-5')}`}>
            <div
              className="rounded-[26px] overflow-hidden"
              style={{ backgroundColor: cardSurfaceBg, border: `1px solid ${cardBorderClr}`, boxShadow: cardShadow }}
            >
              <div
                className={`group/hero relative overflow-hidden w-full ${wide('md:h-[360px]! lg:h-[440px]!')}`}
                style={{ height: Math.round(fixedHeight * 0.65) }}
              >
                {renderHeroMedia(false)}
                <StoreEdgeDivider
                  position="hero-bottom"
                  templateId={HR.bottomEdgeTemplate}
                  fillColor={cardFillForTemplate3}
                />
              </div>
              <div className={`px-5 py-4 ${wide('md:px-10 md:py-8')}`}>{heroContent(false)}</div>
            </div>
          </div>
        ) : (
          <div className={isOverlayHeader ? 'px-0 pt-0 pb-0' : `px-3 pt-2.5 pb-0 ${pageCls} ${wide('md:px-6 md:pt-5')}`}>
            <div
              className={`group/hero relative overflow-hidden w-full ${
                isOverlayHeader ? '' : hasCurvedBottom ? 'rounded-t-[26px]' : 'rounded-[26px]'
              } ${wide('md:h-[clamp(420px,48vh,560px)]! lg:h-[clamp(460px,72vh,640px)]!')}`}
              style={{ height: fixedHeight }}
            >
              {renderHeroMedia(true)}
              <div className={`relative h-full flex flex-col px-5 ${contentTopPad} ${contentBottomPad} ${posCls} z-10 ${pageCls} ${wide('md:px-12 md:pt-28 md:pb-20')}`}>
                {heroContent(true)}
              </div>
              <StoreEdgeDivider
                position="hero-bottom"
                templateId={HR.bottomEdgeTemplate}
                fillColor={config.initial.storeBgColor}
              />
            </div>
          </div>
        )}
      </section>
    );
  };

  // ================================================================ المنتجات (نظيفة تماماً + تبديل سلس للصورة الثانية + أقسام الكتالوجات)
  const P = config.products;

  const ProductImage = ({ p, className }) => {
    const imgs = (p.images || []).length ? p.images : [FALLBACK_IMG];
    const multi = P.imageMode === 'multi' && imgs.length > 1;
    const hoverSwap = DEVICE_SUPPORTS_HOVER && !multi && P.hoverSecondImage !== false && imgs.length > 1;
    const idx = multi ? (imgIdx[p.id] || 0) % imgs.length : 0;
    const cycle = (dir) => (e) => {
      e.stopPropagation();
      setImgIdx((m) => ({ ...m, [p.id]: ((m[p.id] || 0) + dir + imgs.length) % imgs.length }));
    };
    return (
      <div
        className={`relative overflow-hidden ${className}`}
        style={{ backgroundColor: imgBackdropBg }}
      >
        <img
          src={resolveCardThumbImg(imgs[idx])}
          alt={p.name}
          className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover/card:scale-[1.03]"
          loading="lazy"
          decoding="async"
        />
        {/* تبديل سلس وهادئ للصورة الثانية عند تمرير الماوس على الديسكتوب فقط (بدون تحميل مزدوج على الهاتف) */}
        {hoverSwap && (
          <img
            src={resolveCardThumbImg(imgs[1])}
            alt=""
            aria-hidden="true"
            className="absolute inset-0 w-full h-full object-cover opacity-0 scale-[1.04] transition-all duration-500 ease-out group-hover/card:opacity-100 group-hover/card:scale-100 pointer-events-none"
            loading="lazy"
            decoding="async"
          />
        )}
        {/* أيقونة المفضلة (قلب أنيق وبسيط بدون دائرة أو ظل، حفظ محلي على جهاز الزبون فقط) */}
        {mode !== 'mock' && (
          <button
            type="button"
            data-testid={`wishlist-btn-${p.id}`}
            data-wishlisted={isWishlisted(p.id) ? 'true' : 'false'}
            aria-label={isWishlisted(p.id) ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
            onClick={(e) => toggleWishlist(p.id, e)}
            className="no-tap-target absolute top-2 left-2 z-10 p-1 flex items-center justify-center transition-transform duration-200 hover:scale-110 active:scale-90 focus:outline-none cursor-pointer"
            style={{
              backgroundColor: 'transparent',
              color: isWishlisted(p.id) ? '#E11D48' : '#FFFFFF',
            }}
          >
            <Heart
              className="w-[18px] h-[18px] transition-all duration-200"
              fill={isWishlisted(p.id) ? '#E11D48' : 'none'}
              strokeWidth={1.9}
            />
          </button>
        )}
        {exchangeBrowseCtx && (() => {
          const isOut = isLive && p.stockCount != null && Number(p.stockCount) <= 0;
          const walletDelta = Math.round((Number(exchangeBrowseCtx.origPrice || 0) - Number(p.price ?? p.selling_price ?? 0)) * 100) / 100;
          const badgeCls = isOut
            ? 'bg-slate-700/90 text-white'
            : walletDelta > 0
            ? 'bg-emerald-600 text-white'
            : walletDelta < 0
            ? 'bg-rose-600 text-white'
            : 'bg-slate-800/90 text-white';
          const badgeText = isOut
            ? 'نفذت الكمية'
            : walletDelta > 0
            ? `+${walletDelta} د.ل`
            : walletDelta < 0
            ? `-${Math.abs(walletDelta)} د.ل`
            : 'نفس السعر';
          return (
            <span
              data-testid={`exchange-price-delta-${p.id}`}
              dir="ltr"
              className={`absolute top-2 right-2 z-20 px-2 py-0.5 rounded-full text-[10.5px] font-mono font-extrabold shadow-sm leading-tight ${badgeCls}`}
            >
              {badgeText}
            </span>
          );
        })()}
        {multi && (
          <>
            <button
              type="button"
              onClick={cycle(1)}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-white/85 backdrop-blur-xs shadow-xs flex items-center justify-center"
            >
              <ChevronRight className="w-3.5 h-3.5 text-slate-700" />
            </button>
            <button
              type="button"
              onClick={cycle(-1)}
              className="absolute left-1.5 top-1/2 -translate-y-1/2 w-6 h-6 rounded-full bg-white/85 backdrop-blur-xs shadow-xs flex items-center justify-center"
            >
              <ChevronLeft className="w-3.5 h-3.5 text-slate-700" />
            </button>
            <div className="absolute bottom-2 inset-x-0 flex justify-center gap-1">
              {imgs.map((_, i) => (
                <span key={i} className={`h-1.5 rounded-full transition-all ${i === idx ? 'w-3.5 bg-white' : 'w-1.5 bg-white/60'}`} />
              ))}
            </div>
          </>
        )}
      </div>
    );
  };

  const ProductAction = ({ p, full = true }) => {
    const out = isLive && Number(p.stockCount) <= 0;
    if (P.buttonType === 'none' || !P.buttonType) {
      if (out) {
        return (
          <p className="mt-1 text-[10.5px] font-semibold opacity-55" style={{ color: unifiedTextColor }}>
            نفذت الكمية
          </p>
        );
      }
      return null;
    }
    if (out) {
      return (
        <div
          className="mt-2 h-8 rounded-full bg-black/[0.06] opacity-60 text-[11.5px] font-bold flex items-center justify-center"
          style={{ color: unifiedTextColor }}
        >
          نفذت الكمية
        </div>
      );
    }
    if (exchangeBrowseCtx) {
      return (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openProduct(p);
          }}
          className={`mt-2 h-8 rounded-full text-[11.5px] font-bold transition active:scale-[0.98] cursor-pointer ${full ? 'w-full' : 'px-4'}`}
          style={{
            borderColor: btnBorderColor,
            color: primary,
            border: btnBorderWidth > 0 ? `${btnBorderWidth}px solid ${btnBorderColor}` : `1.5px solid ${primary}`,
          }}
        >
          معاينة واختيار
        </button>
      );
    }
    if (P.buttonType === 'details') {
      return (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            openProduct(p);
          }}
          className={`mt-2 h-8 rounded-full text-[11.5px] font-bold transition active:scale-[0.98] cursor-pointer ${full ? 'w-full' : 'px-4'}`}
          style={{
            borderColor: btnBorderColor,
            color: primary,
            border: btnBorderWidth > 0 ? `${btnBorderWidth}px solid ${btnBorderColor}` : `1.5px solid ${primary}`,
          }}
        >
          عرض التفاصيل
        </button>
      );
    }
    const q = productQtyInCart(p.id);
    if (q > 0) {
      const key = firstKeyOf(p.id);
      return (
        <div
          onClick={(e) => e.stopPropagation()}
          className={`mt-2 h-8 rounded-full flex items-center justify-between px-1 shadow-xs ${full ? 'w-full' : 'w-28'}`}
          style={unifiedBtnStyle}
        >
          <button
            type="button"
            onClick={() => addToCart(p)}
            className="w-6 h-6 rounded-full bg-white/20 flex items-center justify-center cursor-pointer"
            style={{ color: btnTextColor }}
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
          <span className="text-[12.5px] font-bold" style={{ color: btnTextColor }}>{q}</span>
          <button
            type="button"
            onClick={() => changeQty(key, -1)}
            className="w-6 h-6 rounded-full bg-white/20 flex items-center justify-center cursor-pointer"
            style={{ color: btnTextColor }}
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
        </div>
      );
    }
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          addToCart(p);
        }}
        className={`mt-2 h-8 rounded-full text-[11.5px] font-bold flex items-center justify-center gap-1 transition active:scale-[0.98] shadow-xs cursor-pointer ${full ? 'w-full' : 'px-4'} ${wide('md:h-10 md:text-[13px]')}`}
        style={unifiedBtnStyle}
      >
        <Plus className="w-3.5 h-3.5" />
        أضف للسلة
      </button>
    );
  };

  const ProductMeta = ({ p }) => {
    // إظهار نقاط الألوان الحقيقية فقط (عدم عرض دوائر متطابقة وهمية)
    const rawSwatches = (p.colors || []).filter((c) => c?.hex && c.name !== 'افتراضي').slice(0, 4);
    const uniqueHexCount = new Set(rawSwatches.map((c) => String(c.hex).toLowerCase())).size;
    const swatches = rawSwatches.length > 1 && uniqueHexCount === 1 ? [] : rawSwatches;
    const oldPrice = Number(p.compare_at_price || p.oldPrice || 0);
    const hasDiscount = oldPrice > Number(p.price || 0);
    return (
      <div className="space-y-1">
        {swatches.length > 0 && (
          <div className="flex items-center gap-1 pt-0.5">
            {swatches.map((c, idx) => (
              <span
                key={c.id || c.name || idx}
                title={c.name}
                className="w-2.5 h-2.5 rounded-full border border-black/15"
                style={{ backgroundColor: c.hex }}
              />
            ))}
          </div>
        )}
        <p className={`text-[12.5px] font-bold leading-snug line-clamp-2 ${wide('md:text-[14.5px]')}`} style={{ color: unifiedTextColor }}>
          {p.name}
        </p>
        <div className="flex items-center justify-between gap-1.5">
          {P.showPrice && (
            <div className="flex items-baseline gap-1.5 flex-wrap">
              <span className={`text-[13.5px] font-black tabular-nums ${wide('md:text-[16px]')}`} style={{ color: primary }}>
                {fmtProductPrice(p.price)}
              </span>
              {hasDiscount && (
                <span className="text-[10.5px] line-through opacity-45 tabular-nums" style={{ color: unifiedTextColor }}>
                  {fmt(oldPrice)}
                </span>
              )}
            </div>
          )}
          {P.showStock && (
            <span className="text-[10px] font-semibold opacity-55" style={{ color: unifiedTextColor }}>
              متوفر {p.stockCount ?? 0}
            </span>
          )}
        </div>
      </div>
    );
  };

  const cardAspectCls = P.imageAspect === 'square' ? 'aspect-square' : 'aspect-[3/3.65]';

  const EditorialCard = ({ p, className = '' }) => (
    <article
      data-testid={`product-card-${p.id}`}
      onClick={(e) => {
        e.stopPropagation();
        openProduct(p);
      }}
      className={`group/card flex flex-col rounded-[18px] p-1.5 transition-all duration-300 cursor-pointer active:scale-[0.99] ${className}`}
      style={{
        border: `1px solid ${cardBorderClr}`,
        backgroundColor: cardSurfaceBg,
        boxShadow: cardShadow,
      }}
    >
      <ProductImage p={p} className={`w-full ${cardAspectCls} rounded-[13px]`} />
      <div className="pt-2.5 px-1 pb-1 flex-1 flex flex-col justify-between">
        <ProductMeta p={p} />
        <ProductAction p={p} />
      </div>
    </article>
  );

  const renderFlatList = (items) => {
    if (P.template === 2) {
      return (
        <div className={`space-y-2.5 ${wide('md:grid md:grid-cols-2 md:gap-4 md:space-y-0 lg:grid-cols-3')}`}>
          {items.map((p) => (
            <article
              key={p.id}
              data-testid={`product-card-${p.id}`}
              onClick={(e) => {
                e.stopPropagation();
                openProduct(p);
              }}
              className="group/card flex gap-3 p-2 rounded-[18px] transition-all cursor-pointer"
              style={{
                border: `1px solid ${cardBorderClr}`,
                backgroundColor: cardSurfaceBg,
                boxShadow: cardShadow,
              }}
            >
              <ProductImage p={p} className="w-24 h-28 rounded-[13px] shrink-0" />
              <div className="flex-1 min-w-0 flex flex-col justify-between py-0.5">
                <ProductMeta p={p} />
                <ProductAction p={p} full={false} />
              </div>
            </article>
          ))}
        </div>
      );
    }
    if (P.template === 3) {
      return (
        <div className={`space-y-3.5 ${wide('md:grid md:grid-cols-2 md:gap-4 md:space-y-0 lg:grid-cols-3')}`}>
          {items.map((p) => (
            <article
              key={p.id}
              data-testid={`product-card-${p.id}`}
              onClick={(e) => {
                e.stopPropagation();
                openProduct(p);
              }}
              className="group/card rounded-[22px] p-2 transition-all cursor-pointer"
              style={{
                border: `1px solid ${cardBorderClr}`,
                backgroundColor: cardSurfaceBg,
                boxShadow: cardShadow,
              }}
            >
              <ProductImage p={p} className="w-full aspect-[4/3.2] rounded-[16px]" />
              <div className="px-1.5 pt-3 pb-1">
                <ProductMeta p={p} />
                <ProductAction p={p} />
              </div>
            </article>
          ))}
        </div>
      );
    }
    return (
      <div className={`grid grid-cols-2 gap-2.5 ${productGridCls}`}>
        {items.map((p) => (
          <EditorialCard key={p.id} p={p} />
        ))}
      </div>
    );
  };

  const renderSectionRow = (items) => {
    const rowStyle = P.rowStyle || 'carousel';
    if (rowStyle === 'grid2') {
      return (
        <div className={`grid grid-cols-2 gap-2.5 ${productGridCls}`}>
          {items.map((p) => (
            <EditorialCard key={p.id} p={p} />
          ))}
        </div>
      );
    }
    return (
      <div className={`flex gap-2.5 overflow-x-auto no-scrollbar snap-x snap-mandatory pb-1 -mx-3 px-3 ${wide('md:grid md:overflow-visible md:mx-0 md:px-0')} ${productGridCls}`}>
        {items.map((p) => (
          <EditorialCard key={p.id} p={p} className={`w-[46.5%] shrink-0 snap-start ${wide('md:w-auto')}`} />
        ))}
      </div>
    );
  };

  const HOME_PRODUCTS_LIMIT = 4;

  const renderProducts = () => {
    const browseStyle = P.browseStyle || 'sections';
    const isSearching = Boolean(query.trim());
    const isSectionedHome = browseStyle !== 'all' && !isSearching && activeCatalog === 'all';
    const isFlatHomeLimited = !isSectionedHome && !isSearching && activeCatalog === 'all';
    const visibleFlatProducts = isFlatHomeLimited
      ? filteredProducts.slice(0, HOME_PRODUCTS_LIMIT)
      : filteredProducts;
    const hasMoreFlatProducts = isFlatHomeLimited && filteredProducts.length > HOME_PRODUCTS_LIMIT;
    const openAllProductsCollection = () =>
      openCollection({
        type: 'all',
        title:
          P.sectionTitle && P.sectionTitle !== 'أحدث المختارات'
            ? P.sectionTitle
            : 'كل المنتجات',
        subtitle: `${filteredProducts.length} منتج`,
      });

    return (
      <section
        ref={productsRef}
        onClick={handleSectionClick('products')}
        className={`px-3 pt-3.5 pb-6 space-y-5 ${sectionInteractiveCls} ${sectionRing('products')} ${pageCls} ${wide('md:px-6 md:pt-8 md:pb-14 md:space-y-8')}`}
        style={{ backgroundColor: config.initial.storeBgColor }}
      >
        {/* شريط أسماء الكتالوجات فقط أسفل الصورة الرئيسية (بدون فلاتر تخفيضات أو أسعار) */}
        {P.showCatalogBar !== false && catalogNames.length > 0 && !isSearching && (
          <div
            data-testid="catalog-bar"
            className="flex items-center gap-1.5 overflow-x-auto pb-0.5 pt-0.5 no-scrollbar select-none"
            dir="rtl"
          >
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setActiveCatalog('all');
              }}
              className="h-8 px-4 rounded-full text-[11.5px] font-bold shrink-0 transition-all border cursor-pointer"
              style={
                activeCatalog === 'all'
                  ? { backgroundColor: primary, color: btnTextColor, borderColor: btnBorderColor }
                  : { backgroundColor: cardSurfaceBg, color: unifiedTextColor, borderColor: cardBorderClr }
              }
            >
              الكل
            </button>
            {catalogNames.map((cat) => {
              const isAct = activeCatalog === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveCatalog(cat);
                  }}
                  className="h-8 px-4 rounded-full text-[11.5px] font-bold shrink-0 transition-all border cursor-pointer"
                  style={
                    isAct
                      ? { backgroundColor: primary, color: btnTextColor, borderColor: btnBorderColor }
                      : { backgroundColor: cardSurfaceBg, color: unifiedTextColor, borderColor: cardBorderClr }
                  }
                >
                  {cat}
                </button>
              );
            })}
          </div>
        )}

        {filteredProducts.length === 0 ? (
          <div className="py-12 flex flex-col items-center gap-2 opacity-60" style={{ color: unifiedTextColor }}>
            <Package className="w-10 h-10" />
            <p className="text-[13px]">{isSearching ? 'لا توجد نتائج مطابقة' : 'لا توجد منتجات معروضة حالياً'}</p>
          </div>
        ) : isSectionedHome ? (
          <div className="space-y-6">
            {/* أقسام الكتالوجات مع عرض أول 4 منتجات فقط وزر عرض الكل لكل كتالوج */}
            {catalogGroups.map((group) => {
              const previewItems = group.items.slice(0, HOME_PRODUCTS_LIMIT);
              const hasMoreItems = group.items.length > HOME_PRODUCTS_LIMIT;
              const openGroupCollection = (e) => {
                e.stopPropagation();
                openCollection({
                  type: 'catalog',
                  title: group.name,
                  subtitle: `${group.items.length} منتج`,
                  catalogName: group.name,
                });
              };
              return (
                <div key={group.name}>
                  <div className="flex items-center justify-between mb-2.5 px-0.5">
                    <div className="flex items-baseline gap-1.5 min-w-0">
                      <h3 className={`text-[15px] font-extrabold tracking-tight truncate ${wide('md:text-[21px]')}`} style={{ color: unifiedTextColor }}>
                        {group.name}
                      </h3>
                      <span className="text-[10.5px] font-semibold opacity-45 tabular-nums" style={{ color: unifiedTextColor }}>
                        ({group.items.length})
                      </span>
                    </div>
                    <button
                      type="button"
                      data-testid={`see-more-catalog-${group.name}`}
                      onClick={openGroupCollection}
                      className="inline-flex items-center gap-1 text-[11.5px] font-bold transition-opacity hover:opacity-75 cursor-pointer shrink-0"
                      style={{ color: primary }}
                    >
                      <span>عرض الكل</span>
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {renderSectionRow(previewItems)}
                </div>
              );
            })}
          </div>
        ) : (
          <div>
            {(isSearching || activeCatalog !== 'all' || P.sectionTitle || hasMoreFlatProducts) && (
              <div className="flex items-center justify-between mb-3 px-0.5">
                <h3 className="text-[15.5px] font-extrabold" style={{ color: unifiedTextColor }}>
                  {isSearching
                    ? `نتائج البحث عن "${query}"`
                    : activeCatalog !== 'all'
                    ? activeCatalog
                    : P.sectionTitle && P.sectionTitle !== 'أحدث المختارات'
                    ? P.sectionTitle
                    : 'المنتجات'}
                </h3>
                {activeCatalog !== 'all' && !isSearching ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveCatalog('all');
                    }}
                    className="text-[11.5px] font-bold cursor-pointer"
                    style={{ color: primary }}
                  >
                    عرض كل الأقسام
                  </button>
                ) : hasMoreFlatProducts ? (
                  <button
                    type="button"
                    data-testid="see-more-all-products"
                    onClick={(e) => {
                      e.stopPropagation();
                      openAllProductsCollection();
                    }}
                    className="inline-flex items-center gap-1 text-[11.5px] font-bold transition-opacity hover:opacity-75 cursor-pointer shrink-0"
                    style={{ color: primary }}
                  >
                    <span>عرض الكل</span>
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <span className="text-[11px] font-semibold opacity-55" style={{ color: unifiedTextColor }}>
                    {filteredProducts.length} منتج
                  </span>
                )}
              </div>
            )}
            {renderFlatList(visibleFlatProducts)}
          </div>
        )}
      </section>
    );
  };

  // ================================================================ واجهة عرض الكل (See More Collection View)
  const renderCollection = () => (
    <div
      data-testid="collection-view"
      className="min-h-full flex flex-col"
      style={{ backgroundColor: config.initial.storeBgColor, color: unifiedTextColor }}
    >
      <div
        className={`sticky top-0 z-20 px-3 h-[calc(54px+var(--sf-top,0px))] pt-[var(--sf-top,0px)] border-b backdrop-blur-xl flex items-center justify-between gap-2 ${barPadWide}`}
        style={{ backgroundColor: frostedHeaderBg, borderColor: cardBorderClr }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            aria-label="رجوع"
            onClick={() => goHome()}
            className={
              headerIconMode === 'circle'
                ? 'w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition active:scale-95 cursor-pointer'
                : 'w-8 h-8 flex items-center justify-center shrink-0 hover:opacity-70 transition active:scale-90 cursor-pointer'
            }
            style={
              headerIconMode === 'circle'
                ? {
                    backgroundColor: storeBgIsDark ? 'rgba(255,255,255,0.08)' : 'rgba(36,25,20,0.05)',
                    border: `1px solid ${cardBorderClr}`,
                  }
                : { color: unifiedTextColor }
            }
          >
            <ArrowRight className={headerIconMode === 'circle' ? 'w-4 h-4' : 'w-[19px] h-[19px]'} />
          </button>
          <div className="min-w-0">
            <h2 className="text-[14.5px] font-extrabold truncate leading-tight">
              {activeCollection?.title || 'المنتجات'}
            </h2>
            <p className="text-[10.5px] opacity-55 truncate">
              {collectionItems.length} منتج
            </p>
          </div>
        </div>
        <CartIcon />
      </div>

      <div className={`flex-1 px-3 py-4 space-y-3.5 ${pageCls} ${wide('md:px-6 md:py-6')}`}>
        {collectionItems.length > 1 && (
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar" data-testid="collection-sort-bar">
            {[
              { id: 'latest', label: 'الأحدث' },
              { id: 'price_asc', label: 'الأقل سعراً' },
              { id: 'price_desc', label: 'الأعلى سعراً' },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setCollectionSort(s.id)}
                className="h-7 px-3 rounded-full text-[11px] font-bold shrink-0 border transition cursor-pointer"
                style={
                  collectionSort === s.id
                    ? { backgroundColor: primary, color: btnTextColor, borderColor: primary }
                    : { backgroundColor: cardSurfaceBg, color: unifiedTextColor, borderColor: cardBorderClr }
                }
              >
                {s.label}
              </button>
            ))}
          </div>
        )}
        {collectionItems.length === 0 ? (
          <div className="py-16 flex flex-col items-center gap-2 opacity-55">
            <Package className="w-10 h-10" />
            <p className="text-[13px]">لا توجد منتجات في هذا القسم حالياً</p>
          </div>
        ) : (
          <div className={`grid grid-cols-2 gap-2.5 ${productGridCls}`}>
            {collectionItems.map((p) => (
              <EditorialCard key={p.id} p={p} />
            ))}
          </div>
        )}
      </div>

      {activeCollection?.type !== 'catalog' && renderFooter()}
    </div>
  );

  // ================================================================ التذييل الأنيق الاحترافي
  const F = config.footer;
  const fAlign = { right: 'text-right items-start', center: 'text-center items-center' }[F.align === 'center' ? 'center' : 'right'];
  const socials = (F.socials || []).filter((s) => s.enabled && s.handle && s.handle.trim());
  const trustBadgesList =
    Array.isArray(F.trustBadges) && F.trustBadges.length > 0 ? F.trustBadges : DEFAULT_TRUST_BADGES;
  const footerIsDark = isDarkColor(F.bgColor);
  const footerTextColor = footerIsDark ? '#FFFDF9' : '#1E1612';
  const cardBgColor = footerIsDark ? 'rgba(255, 255, 255, 0.055)' : 'rgba(36, 25, 20, 0.04)';
  const cardBorderColor = footerIsDark ? 'rgba(255, 255, 255, 0.11)' : 'rgba(36, 25, 20, 0.09)';
  const dividerColor = footerIsDark ? 'rgba(255, 255, 255, 0.09)' : 'rgba(36, 25, 20, 0.08)';

  const renderFooter = () => (
    <footer
      ref={footerRef}
      onClick={handleSectionClick('footer')}
      className={`mt-2 overflow-hidden ${sectionInteractiveCls} ${sectionRing('footer')}`}
      style={{ color: footerTextColor }}
    >
      <StoreEdgeDivider
        position="footer-top"
        templateId={F.topEdgeTemplate}
        fillColor={F.bgColor}
      />
      <div
        className={`px-5 pt-5 pb-6 flex flex-col gap-5 ${fAlign} ${wide('md:px-[max(2rem,calc((100%-1200px)/2+1.5rem))] md:pt-10 md:pb-10 md:gap-6')}`}
        style={{ backgroundColor: F.bgColor }}
      >
        {/* شريط الثقة والضمان الفاخر (قابل للتخصيص) */}
        {F.showTrustBadges !== false && trustBadgesList.some((b) => b.title?.trim()) && (
          <div className={`w-full grid grid-cols-2 gap-2 ${wide('md:max-w-[640px] md:gap-3')}`}>
            {trustBadgesList.slice(0, 2).map((item, idx) => {
              const BadgeIcon = idx === 0 ? Truck : ShieldCheck;
              return (
                <div
                  key={item.id || idx}
                  className="rounded-2xl px-3 py-2.5 border flex items-center gap-2.5 text-right"
                  style={{ backgroundColor: cardBgColor, borderColor: cardBorderColor }}
                >
                  <div
                    className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 border"
                    style={{
                      backgroundColor: footerIsDark ? 'rgba(255,255,255,0.08)' : 'rgba(36,25,20,0.05)',
                      borderColor: cardBorderColor,
                    }}
                  >
                    <BadgeIcon className="w-3.5 h-3.5 opacity-90" strokeWidth={1.8} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-bold leading-tight truncate">{item.title}</p>
                    {item.sub && <p className="text-[9.5px] opacity-60 leading-tight mt-0.5 truncate">{item.sub}</p>}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* هوية المتجر */}
        <div className={`flex items-center gap-3 ${F.align === 'center' ? 'flex-col' : ''}`}>
          <StoreLogo config={config} size={38} onDark={footerIsDark} />
          <div>
            <p className="font-extrabold text-[15.5px] tracking-tight leading-snug">{config.initial.storeName}</p>
            {F.template !== 3 && config.initial.tagline && (
              <p className="text-[11.5px] opacity-65 mt-0.5 leading-relaxed">{config.initial.tagline}</p>
            )}
          </div>
        </div>

        {/* ساعات العمل إن وُجدت */}
        {F.workingHours && F.workingHours.trim() && (
          <div
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full border text-[11.5px] ${
              F.align === 'center' ? 'justify-center' : ''
            }`}
            style={{ backgroundColor: cardBgColor, borderColor: cardBorderColor }}
          >
            <Clock className="w-3.5 h-3.5 opacity-75 shrink-0" />
            <span>{F.workingHours}</span>
          </div>
        )}

        {/* تفاصيل التواصل والفروع حسب القالب */}
        {F.template === 3 ? (
          <div className={`flex flex-wrap gap-2 text-[12px] ${F.align === 'center' ? 'justify-center' : ''}`}>
            {F.phones.filter((ph) => ph.number?.trim()).map((ph) => (
              <a
                key={ph.id}
                href={`tel:${ph.number}`}
                onClick={(e) => e.stopPropagation()}
                className="h-8 px-3 rounded-full border flex items-center gap-1.5 opacity-90 hover:opacity-100 transition"
                style={{ backgroundColor: cardBgColor, borderColor: cardBorderColor }}
                dir="ltr"
              >
                <Phone className="w-3 h-3 opacity-75" />
                <span className="font-semibold text-[11.5px]">{ph.number}</span>
              </a>
            ))}
          </div>
        ) : (
          <div className="w-full space-y-3">
            {F.phones.some((ph) => ph.number?.trim()) && (
              <div
                className={F.template === 2 ? 'rounded-2xl p-3.5 border' : 'pt-3 border-t'}
                style={
                  F.template === 2
                    ? { backgroundColor: cardBgColor, borderColor: cardBorderColor }
                    : { borderColor: dividerColor }
                }
              >
                <p className="text-[10.5px] font-bold opacity-50 mb-2 tracking-wide">خدمة الزبائن والتواصل</p>
                <div className="space-y-2">
                  {F.phones.filter((ph) => ph.number?.trim()).map((ph) => (
                    <a
                      key={ph.id}
                      href={`tel:${ph.number}`}
                      onClick={(e) => e.stopPropagation()}
                      className={`flex items-center gap-2 text-[12.5px] hover:opacity-80 transition ${
                        F.align === 'center' ? 'justify-center' : ''
                      }`}
                    >
                      <span
                        className="w-6 h-6 rounded-full flex items-center justify-center shrink-0"
                        style={{ backgroundColor: cardBgColor }}
                      >
                        <Phone className="w-3 h-3 opacity-80" />
                      </span>
                      <span dir="ltr" className="font-semibold tracking-wide">{ph.number}</span>
                      {ph.label && <span className="text-[11px] opacity-55">· {ph.label}</span>}
                    </a>
                  ))}
                </div>
              </div>
            )}
            {F.branches.some((b) => b.name?.trim() || b.address?.trim()) && (
              <div
                className={F.template === 2 ? 'rounded-2xl p-3.5 border' : 'pt-3 border-t'}
                style={
                  F.template === 2
                    ? { backgroundColor: cardBgColor, borderColor: cardBorderColor }
                    : { borderColor: dividerColor }
                }
              >
                <p className="text-[10.5px] font-bold opacity-50 mb-2 tracking-wide">الفروع والعناوين</p>
                <div className="space-y-2.5">
                  {F.branches.filter((b) => b.name?.trim() || b.address?.trim()).map((b) => (
                    <div
                      key={b.id}
                      className={`flex items-start gap-2 text-[12.5px] ${
                        F.align === 'center' ? 'justify-center' : ''
                      }`}
                    >
                      <span
                        className="w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5"
                        style={{ backgroundColor: cardBgColor }}
                      >
                        <MapPin className="w-3 h-3 opacity-80" />
                      </span>
                      <div className="leading-relaxed">
                        <span>
                          <span className="font-semibold">{b.name}</span>
                          {b.address && <span className="opacity-65"> — {b.address}</span>}
                        </span>
                        {b.mapUrl && b.mapUrl.trim() && (
                          <a
                            href={b.mapUrl.trim().startsWith('http') ? b.mapUrl.trim() : `https://${b.mapUrl.trim()}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold underline opacity-85 hover:opacity-100 block"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>الموقع على الخريطة</span>
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* روابط السوشيال ميديا */}
        {socials.length > 0 && (
          <div className={`flex flex-wrap gap-2 ${F.align === 'center' ? 'justify-center' : ''}`}>
            {socials.map((s) => (
              <a
                key={s.id}
                href={resolveSocialUrl(s.id, s.handle)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="px-3 h-8 rounded-full text-[11.5px] font-semibold flex items-center gap-1.5 border transition-all active:scale-95 hover:opacity-90 cursor-pointer"
                style={{ backgroundColor: cardBgColor, borderColor: cardBorderColor, color: footerTextColor }}
              >
                <AuthenticSocialIcon id={s.id} className="w-3.5 h-3.5 shrink-0" />
                <span>{s.label}</span>
                <span dir="ltr" className="text-[10.5px] opacity-70">{s.handle}</span>
              </a>
            ))}
          </div>
        )}

        {/* الشروط والسياسات العامة للمتجر */}
        {storePoliciesList.length > 0 && (
          <div className={`w-full flex ${F.align === 'center' ? 'justify-center' : 'justify-start'}`}>
            <button
              type="button"
              data-testid="footer-policies-btn"
              onClick={(e) => {
                e.stopPropagation();
                setPoliciesModalOpen(true);
              }}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-full text-[12px] font-bold border transition-all active:scale-95 hover:opacity-90 cursor-pointer"
              style={{
                backgroundColor: cardBgColor,
                borderColor: cardBorderColor,
                color: footerTextColor,
              }}
            >
              <ShieldCheck className="w-3.5 h-3.5 shrink-0 opacity-85" />
              <span>الشروط والسياسات</span>
            </button>
          </div>
        )}

        {/* سطر الحقوق */}
        <div
          className={`w-full pt-3.5 border-t flex items-center justify-between gap-2 text-[10.5px] opacity-50 ${
            F.align === 'center' ? 'flex-col justify-center' : ''
          }`}
          style={{ borderColor: dividerColor }}
        >
          <span>© {new Date().getFullYear()} {config.initial.storeName}</span>
          <span>جميع الحقوق محفوظة</span>
        </div>
      </div>
    </footer>
  );

  // ================================================================ تفاصيل المنتج
  const PD = config.productDetails;
  const selectedProduct = products.find((p) => p.id === selectedProductId) || products[0];
  const [detailColorIdx, setDetailColorIdx] = useState(0);
  const [detailSize, setDetailSize] = useState(null);
  const [detailQty, setDetailQty] = useState(1);
  const [detailImg, setDetailImg] = useState(0);
  const [addedFlash, setAddedFlash] = useState(false);

  useEffect(() => {
    setDetailColorIdx(0);
    setDetailSize(null);
    setDetailQty(1);
    setDetailImg(0);
    setPolicyExpanded(false);
    setFaqsExpanded(false);
  }, [selectedProductId]);

  const collectProductImages = (p) => {
    if (!p) return [FALLBACK_IMG];
    const seen = new Set();
    const list = [];
    const push = (url) => {
      if (!url || typeof url !== 'string') return;
      const clean = url.trim();
      if (!clean) return;
      const norm = resolveImg(clean);
      if (!seen.has(norm)) {
        seen.add(norm);
        list.push(clean);
      }
    };
    if (Array.isArray(p.images)) p.images.forEach(push);
    if (p.main_image) push(p.main_image);
    if (Array.isArray(p.colors)) {
      p.colors.forEach((c) => {
        if (c?.color_image) push(c.color_image);
        if (c?.image_url) push(c.image_url);
        if (Array.isArray(c?.variants)) {
          c.variants.forEach((v) => {
            if (v?.image_url) push(v.image_url);
          });
        }
      });
    }
    if (Array.isArray(p.options)) {
      p.options.forEach((opt) => {
        if (Array.isArray(opt?.values)) {
          opt.values.forEach((val) => {
            if (val?.image_url) push(val.image_url);
          });
        }
      });
    }
    return list.length > 0 ? list : [FALLBACK_IMG];
  };

  const renderProductDetails = () => {
    const p = selectedProduct;
    if (!p) return <div className="p-10 text-center text-[13px] opacity-60">المنتج غير متوفر</div>;
    const imgs = collectProductImages(p);
    const activeImgIdx = detailImg < imgs.length ? detailImg : 0;
    const colors = p.colors || [];
    const color = colors[detailColorIdx] || colors[0];
    const variants = color?.variants || [];
    const sizes = variants.length ? variants.map((v) => v.size_name) : p.sizes || [];
    const size = detailSize || sizes[0];
    const variant = variants.find((v) => v.size_name === size);
    const max = variant ? variant.quantity_available : p.stockCount > 0 ? p.stockCount : 99;
    const outOfStock = isLive && max <= 0;

    const switchToImageUrl = (targetUrl) => {
      if (!targetUrl || typeof targetUrl !== 'string') return;
      const targetNorm = resolveImg(targetUrl.trim());
      const foundIdx = imgs.findIndex(
        (im) => im === targetUrl || resolveImg(im) === targetNorm
      );
      if (foundIdx >= 0) {
        setDetailImg(foundIdx);
      }
    };

    const productFaqs = Array.isArray(p.faqs)
      ? p.faqs.filter(
          (item) =>
            item &&
            typeof item.question === 'string' &&
            item.question.trim() &&
            typeof item.answer === 'string' &&
            item.answer.trim()
        )
      : [];

    const share = async () => {
      try {
        const shareUrl = new URL(window.location.href);
        shareUrl.searchParams.set('product', p.id);
        const finalUrl = shareUrl.toString();

        if (navigator.share) {
          await navigator.share({
            title: p.name,
            text: 'منصة متجري',
            url: finalUrl,
          });
          toast.success('تمت المشاركة بنجاح');
        } else {
          await copyToClipboardFallback(finalUrl);
          toast.success('تم نسخ رابط المنتج بنجاح! شاركه مع أصدقائك');
        }
      } catch (e) {
        if (e.name !== 'AbortError') {
          try {
            const shareUrl = new URL(window.location.href);
            shareUrl.searchParams.set('product', p.id);
            await copyToClipboardFallback(shareUrl.toString());
            toast.success('تم نسخ رابط المنتج بنجاح! شاركه مع أصدقائك');
          } catch (err) {}
        }
      }
    };

    const add = () => {
      if (outOfStock) return;
      const resolvedVid = variant?.id || (variants.length ? null : p.default_variant_id) || null;
      if (exchangeBrowseCtx && returnExchangeModal) {
        const targetKey = exchangeBrowseCtx.itemKey;
        setReturnExchangeModal((prev) =>
          prev
            ? {
                ...prev,
                error: '',
                itemPlans: {
                  ...prev.itemPlans,
                  [targetKey]: {
                    ...prev.itemPlans[targetKey],
                    action: 'exchange',
                    targetProductId: Number(p.id),
                    selectedColor: color?.name || '',
                    targetVariantId: resolvedVid ? Number(resolvedVid) : prev.itemPlans[targetKey]?.targetVariantId,
                  },
                },
              }
            : prev
        );
        setExchangeBrowseCtx(null);
        setView('orders');
        return;
      }
      addToCart(
        p,
        {
          variantId: resolvedVid,
          colorName: color?.name,
          sizeName: size,
          image: variant?.image_url || color?.color_image || imgs[activeImgIdx] || imgs[0],
          max: Math.max(1, max),
        },
        detailQty
      );
      setAddedFlash(true);
      setTimeout(() => setAddedFlash(false), 1400);
      if (isOnboardingStory) {
        setTimeout(() => setView('checkout'), 350);
      }
    };

    const thumbnailCircles = imgs.length > 1 && (
      <div
        data-testid="product-image-circles"
        className="flex items-center gap-2.5 overflow-x-auto no-scrollbar py-1"
        dir="rtl"
      >
        {imgs.map((im, i) => {
          const isCurrent = i === activeImgIdx;
          return (
            <button
              key={`${im}-${i}`}
              type="button"
              data-testid={`product-thumb-circle-${i}`}
              aria-label={`صورة المنتج ${i + 1}`}
              aria-pressed={isCurrent}
              onClick={(e) => {
                e.stopPropagation();
                setDetailImg(i);
              }}
              className={`relative w-12 h-12 rounded-full overflow-hidden shrink-0 border-2 p-[2px] transition-all cursor-pointer ${
                isCurrent
                  ? 'scale-105 shadow-md opacity-100'
                  : 'opacity-70 hover:opacity-100'
              }`}
              style={{
                borderColor: isCurrent ? primary : cardBorderClr,
                backgroundColor: cardSurfaceBg,
              }}
            >
              <img
                src={resolveImg(im)}
                alt={`${p.name} - ${i + 1}`}
                onError={onImageError}
                className="w-full h-full rounded-full object-cover block"
              />
            </button>
          );
        })}
      </div>
    );

    const gallery = (
      <div className={PD.template === 3 ? 'p-3' : ''}>
        <div
          className={`relative overflow-hidden bg-slate-100 ${
            PD.template === 3
              ? 'aspect-square rounded-3xl'
              : PD.template === 2
              ? 'aspect-[4/5]'
              : 'aspect-square'
          }`}
        >
          <img
            data-testid="product-detail-main-image"
            src={resolveImg(imgs[activeImgIdx])}
            alt={p.name}
            onError={onImageError}
            className="w-full h-full object-cover transition-all duration-200"
          />
        </div>

        {/* دوائر صور المنتج تظهر مباشرة تحت الصورة في القالب 1 و 3 */}
        {PD.template !== 2 && thumbnailCircles && (
          <div className="px-3 pt-2.5 pb-1">{thumbnailCircles}</div>
        )}
      </div>
    );

    const stockMode = PD.stockDisplay || (PD.showStock === false ? 'hidden' : 'status');
    const stockBadgeText =
      max <= 0
        ? 'نفذت الكمية'
        : stockMode === 'exact'
        ? `متوفر ${max} قطعة`
        : max <= 5
        ? `كمية محدودة • بقي ${max}`
        : 'متوفر الآن';

    const returnPolicyText =
      (storeMeta?.invoice_policy && storeMeta.invoice_policy.trim()) ||
      'البضاعة المباعة تُستبدل خلال 3 أيام من الاستلام بشرط سلامة القطعة وبقائها بحالتها الأصلية.';

    const similarProducts = products
      .filter((item) => item.id !== p.id)
      .sort((a, b) => {
        const aSame = a.category === p.category ? 1 : 0;
        const bSame = b.category === p.category ? 1 : 0;
        return bSame - aSame;
      })
      .slice(0, 6);

    const openWhatsappOrder = () => {
      if (!storeWhatsappNumber) {
        toast.error('لم يُضف رقم واتساب للمتجر بعد (من البيانات الأساسية للمتجر)');
        return;
      }
      const warehouseProductCode = String(variant?.variant_sku || p.code || p.sku || p.id || '').trim();
      const detailsParts = [
        `السلام عليكم، أستفسر عن المنتج التالي من متجر ${config.initial.storeName}:`,
        `• المنتج: ${p.name}`,
        color?.name && color.name !== 'افتراضي' ? `• اللون: ${color.name}` : null,
        size && !['قياسي', 'Standard'].includes(size) ? `• المقاس: ${size}` : null,
        `• الكمية: ${detailQty}`,
        `• السعر: ${Number(p.price) > 0 ? fmt(Number(p.price) * detailQty) : PRICE_ON_REQUEST_LABEL}`,
        warehouseProductCode ? `• كود المنتج: ${warehouseProductCode}` : null,
      ].filter(Boolean);
      const url = `https://wa.me/${storeWhatsappNumber}?text=${encodeURIComponent(detailsParts.join('\n'))}`;
      window.open(url, '_blank', 'noopener,noreferrer');
      if (warehouseProductCode) {
        prepareWhatsappCodeFollowup({
          phone: storeWhatsappNumber,
          code: warehouseProductCode,
          label: 'كود المنتج في المخزن',
        });
      }
    };

    return (
      <div onClick={handleSectionClick('productDetails')} className={`min-h-full ${sectionInteractiveCls} ${sectionRing('productDetails')}`} style={{ backgroundColor: config.initial.storeBgColor, color: unifiedTextColor }}>
        <div className={`flex items-center justify-between px-2 h-[calc(3rem+var(--sf-top,0px))] pt-[var(--sf-top,0px)] ${barPadMedium}`}>
          <button
            type="button"
            aria-label="رجوع"
            onClick={() => goHome()}
            className={
              headerIconMode === 'circle'
                ? 'w-9 h-9 rounded-full flex items-center justify-center cursor-pointer'
                : 'w-9 h-9 flex items-center justify-center hover:opacity-70 active:scale-90 transition cursor-pointer'
            }
            style={
              headerIconMode === 'circle'
                ? { backgroundColor: storeBgIsDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.04)' }
                : undefined
            }
          >
            <ArrowRight className="w-5 h-5" />
          </button>
          <div className="flex items-center gap-1.5">
            {mode !== 'mock' && (
              <button
                type="button"
                data-testid={`detail-wishlist-btn-${p.id}`}
                data-wishlisted={isWishlisted(p.id) ? 'true' : 'false'}
                aria-label={isWishlisted(p.id) ? 'إزالة من المفضلة' : 'إضافة إلى المفضلة'}
                onClick={(e) => toggleWishlist(p.id, e)}
                className="no-tap-target w-8 h-8 flex items-center justify-center hover:scale-110 active:scale-90 transition-transform duration-200 focus:outline-none cursor-pointer"
                style={{
                  backgroundColor: 'transparent',
                  color: isWishlisted(p.id) ? '#E11D48' : undefined,
                }}
              >
                <Heart
                  className="w-[19px] h-[19px] transition-all duration-200"
                  fill={isWishlisted(p.id) ? '#E11D48' : 'none'}
                  strokeWidth={1.9}
                />
              </button>
            )}
            {PD.showShare && (
              <button
                type="button"
                aria-label="مشاركة"
                onClick={share}
                className={
                  headerIconMode === 'circle'
                    ? 'w-9 h-9 rounded-full flex items-center justify-center cursor-pointer'
                    : 'w-9 h-9 flex items-center justify-center hover:opacity-70 active:scale-90 transition cursor-pointer'
                }
                style={
                  headerIconMode === 'circle'
                    ? { backgroundColor: storeBgIsDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.04)' }
                    : undefined
                }
              >
                <Share2 className="w-[18px] h-[18px]" />
              </button>
            )}
          </div>
        </div>
        <div className={wide('md:grid md:grid-cols-2 md:items-start md:gap-x-8 md:w-full md:max-w-[1040px] md:mx-auto md:px-4 md:py-6')}>
        <div data-testid="product-detail-gallery-wrap" className={wide('md:overflow-hidden md:rounded-3xl')}>{gallery}</div>
        <div className={`px-4 pt-4 pb-8 space-y-4 ${PD.template === 2 ? `relative -mt-6 rounded-t-3xl ${wide('md:mt-0')}` : ''} ${wide('md:pt-0')}`} style={PD.template === 2 ? { backgroundColor: config.initial.storeBgColor } : {}}>
          {PD.template === 2 && thumbnailCircles && (
            <div className="-mt-1 pb-0.5">{thumbnailCircles}</div>
          )}
          <div>
            {p.category && <p className="text-[12px] opacity-55 mb-1">{p.category}</p>}
            <h1 className="text-[19px] font-bold leading-snug">{p.name}</h1>
            <div className="flex items-center gap-3 mt-2 flex-wrap">
              <span className="text-[20px] font-bold" style={{ color: primary }}>{fmtProductPrice(p.price)}</span>
              {stockMode !== 'hidden' && (
                <span
                  data-testid="product-stock-badge"
                  className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${
                    max > 0
                      ? storeBgIsDark
                        ? 'bg-emerald-500/15 text-emerald-300'
                        : 'bg-emerald-50 text-emerald-700'
                      : storeBgIsDark
                      ? 'bg-rose-500/15 text-rose-300'
                      : 'bg-rose-50 text-rose-600'
                  }`}
                >
                  {stockBadgeText}
                </span>
              )}
            </div>
          </div>

          {p.description && p.description !== p.name && <p className="text-[13px] leading-relaxed opacity-75">{p.description}</p>}

          {colors.length > 0 && colors[0].name !== 'افتراضي' && (
            <div>
              <p className="text-[13px] font-bold mb-2">اللون: <span className="font-normal opacity-70">{color?.name}</span></p>
              <div className="flex flex-wrap gap-2">
                {colors.map((c, i) => {
                  const colorImg = c.color_image || c.image_url || c.variants?.find((v) => v.image_url)?.image_url;
                  return (
                    <button
                      key={c.id || i}
                      type="button"
                      data-testid={`product-color-btn-${i}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setDetailColorIdx(i);
                        setDetailSize(null);
                        if (colorImg) switchToImageUrl(colorImg);
                      }}
                      className="h-9 px-3 rounded-full text-[12px] font-semibold border transition cursor-pointer inline-flex items-center gap-1.5"
                      style={
                        i === detailColorIdx
                          ? { borderColor: primary, color: primary, backgroundColor: `${primary}14` }
                          : { borderColor: cardBorderClr }
                      }
                    >
                      {colorImg ? (
                        <img
                          src={resolveImg(colorImg)}
                          alt={c.name}
                          onError={onImageError}
                          className="w-5 h-5 rounded-full object-cover border border-black/15 shrink-0"
                        />
                      ) : c.hex ? (
                        <span
                          className="w-2.5 h-2.5 rounded-full border border-black/15 shrink-0"
                          style={{ backgroundColor: c.hex }}
                        />
                      ) : null}
                      <span>{c.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {sizes.length > 0 && !(sizes.length === 1 && ['قياسي', 'Standard'].includes(sizes[0])) && (
            <div>
              <p className="text-[13px] font-bold mb-2">المقاس / الخيار</p>
              <div className="flex flex-wrap gap-2">
                {sizes.map((s) => {
                  const v = variants.find((x) => x.size_name === s);
                  const disabled = isLive && v && v.quantity_available <= 0;
                  return (
                    <button
                      key={s}
                      type="button"
                      disabled={disabled}
                      onClick={(e) => {
                        e.stopPropagation();
                        setDetailSize(s);
                        setDetailQty(1);
                        const nextImg = v?.image_url || color?.color_image || color?.image_url;
                        if (nextImg) switchToImageUrl(nextImg);
                      }}
                      className={`min-w-11 h-10 px-3 rounded-xl text-[13px] font-semibold border transition cursor-pointer ${disabled ? 'opacity-30 line-through' : ''}`}
                      style={
                        s === size
                          ? { borderColor: btnBorderColor, color: btnTextColor, backgroundColor: primary }
                          : { borderColor: cardBorderClr }
                      }
                    >
                      {s}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex items-center gap-3 pt-1">
            <div className="flex items-center h-12 rounded-full border px-1" style={{ borderColor: cardBorderClr }}>
              <button type="button" onClick={(e) => { e.stopPropagation(); setDetailQty((q) => Math.min(Math.max(1, max), q + 1)); }} className="w-10 h-10 flex items-center justify-center cursor-pointer">
                <Plus className="w-4 h-4" />
              </button>
              <span className="w-6 text-center font-bold">{detailQty}</span>
              <button type="button" onClick={(e) => { e.stopPropagation(); setDetailQty((q) => Math.max(1, q - 1)); }} className="w-10 h-10 flex items-center justify-center cursor-pointer">
                <Minus className="w-4 h-4" />
              </button>
            </div>
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); add(); }}
              disabled={outOfStock}
              className="flex-1 h-12 rounded-full font-bold text-[14px] flex items-center justify-center gap-2 disabled:opacity-40 transition active:scale-[0.98] cursor-pointer"
              style={unifiedBtnStyle}
            >
              {exchangeBrowseCtx ? (
                outOfStock ? (
                  'نفذت الكمية'
                ) : (() => {
                  const walletDelta = Math.round((Number(exchangeBrowseCtx.origPrice || 0) - Number(p.price ?? p.selling_price ?? 0)) * 100) / 100;
                  const diffLabel =
                    walletDelta > 0
                      ? ` (يُرد لك +${walletDelta} د.ل)`
                      : walletDelta < 0
                      ? ` (تدفع فرق -${Math.abs(walletDelta)} د.ل)`
                      : ' (نفس السعر)';
                  return (
                    <span data-testid="confirm-exchange-product-btn" className="inline-flex items-center gap-1.5">
                      <Check className="w-4 h-4" />
                      <span>اعتماد هذا المنتج كبديل{diffLabel}</span>
                    </span>
                  );
                })()
              ) : addedFlash ? (
                <><Check className="w-4 h-4" /> تمت الإضافة</>
              ) : outOfStock ? (
                'نفذت الكمية'
              ) : (
                <><ShoppingCart className="w-4 h-4" /> أضف إلى السلة</>
              )}
            </button>
          </div>

          {PD.showWhatsappOrder && (
            <button
              type="button"
              data-testid="whatsapp-order-btn"
              onClick={(e) => { e.stopPropagation(); openWhatsappOrder(); }}
              className="w-full h-11 rounded-full font-bold text-[13px] flex items-center justify-center gap-2 border transition active:scale-[0.98] cursor-pointer"
              style={{
                borderColor: '#25D366',
                color: storeBgIsDark ? '#4ADE80' : '#15803D',
                backgroundColor: storeBgIsDark ? 'rgba(37, 211, 102, 0.12)' : 'rgba(37, 211, 102, 0.08)',
              }}
            >
              <AuthenticSocialIcon id="soc-wa" className="w-4 h-4" />
              <span>اطلب مباشرة عبر واتساب</span>
            </button>
          )}

          {/* سياسة الاستبدال والاسترجاع */}
          {PD.showReturnPolicy !== false && (
            <div
              data-testid="return-policy-card"
              className="rounded-2xl border overflow-hidden"
              style={{ borderColor: cardBorderClr, backgroundColor: cardSurfaceBg }}
            >
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); setPolicyExpanded((v) => !v); }}
                className="w-full px-3.5 py-3 flex items-center justify-between text-right cursor-pointer"
              >
                <span className="inline-flex items-center gap-2 text-[12.5px] font-bold">
                  <ShieldCheck className="w-4 h-4 opacity-75" style={{ color: primary }} />
                  <span>سياسة الاستبدال والاسترجاع</span>
                </span>
                <ChevronDown className={`w-4 h-4 opacity-50 transition-transform ${policyExpanded ? 'rotate-180' : ''}`} />
              </button>
              {policyExpanded && (
                storePoliciesList.length > 1 ? (
                  <ul
                    className="px-3.5 pb-3 pt-2.5 border-t space-y-1.5 text-[12px] leading-relaxed opacity-80"
                    style={{ borderColor: cardBorderClr }}
                  >
                    {storePoliciesList.map((policy, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span
                          className="w-1.5 h-1.5 rounded-full shrink-0 mt-1.5"
                          style={{ backgroundColor: primary }}
                        />
                        <span>{policy}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="px-3.5 pb-3 text-[12px] leading-relaxed opacity-75 border-t pt-2.5" style={{ borderColor: cardBorderClr }}>
                    {returnPolicyText}
                  </p>
                )
              )}
            </div>
          )}

          {/* أبرز الأسئلة حول المنتج (بنفس أسلوب السياسات المرتب والواضح) */}
          {productFaqs.length > 0 && (
            <div
              data-testid="product-faqs-card"
              className="rounded-2xl border overflow-hidden"
              style={{ borderColor: cardBorderClr, backgroundColor: cardSurfaceBg }}
            >
              <button
                type="button"
                data-testid="product-faqs-toggle"
                onClick={(e) => { e.stopPropagation(); setFaqsExpanded((v) => !v); }}
                className="w-full px-3.5 py-3 flex items-center justify-between text-right cursor-pointer"
              >
                <span className="inline-flex items-center gap-2 text-[12.5px] font-bold">
                  <HelpCircle className="w-4 h-4 opacity-75" style={{ color: primary }} />
                  <span>أبرز الأسئلة</span>
                  <span
                    className="text-[10.5px] font-bold px-2 py-0.5 rounded-full tabular-nums"
                    style={{ backgroundColor: `${primary}14`, color: primary }}
                  >
                    {productFaqs.length}
                  </span>
                </span>
                <ChevronDown className={`w-4 h-4 opacity-50 transition-transform ${faqsExpanded ? 'rotate-180' : ''}`} />
              </button>
              {faqsExpanded && (
                <div
                  className="px-3.5 pb-3.5 pt-2.5 border-t divide-y"
                  style={{ borderColor: cardBorderClr }}
                >
                  {productFaqs.map((faq, idx) => (
                    <div
                      key={faq.id || idx}
                      className={idx === 0 ? 'pb-2.5 last:pb-0' : 'py-2.5 last:pb-0'}
                      style={{ borderColor: cardBorderClr }}
                    >
                      <p className="text-[12.5px] font-bold leading-snug flex items-start gap-2">
                        <span
                          className="w-5 h-5 rounded-full text-[10.5px] font-black flex items-center justify-center shrink-0 mt-0.5 tabular-nums"
                          style={{ backgroundColor: `${primary}16`, color: primary }}
                        >
                          {idx + 1}
                        </span>
                        <span>{faq.question}</span>
                      </p>
                      <p className="text-[12px] leading-relaxed opacity-75 mt-1 pr-7 whitespace-pre-line">
                        {faq.answer}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

        </div>
        </div>
        {/* منتجات مشابهة (مستقلة أسفل شبكة التفاصيل لمنع أي تداخل عند التمرير على الشاشات الكبيرة) */}
        {PD.showSimilarProducts !== false && similarProducts.length > 0 && (
          <div data-testid="similar-products-section" className={`px-4 -mt-4 pb-8 space-y-2.5 ${wide('md:w-full md:max-w-[1040px] md:mx-auto md:mt-0 md:px-4 md:pt-2 md:pb-10')}`}>
            <h3 className="text-[14px] font-extrabold">قد يعجبك أيضاً</h3>
            <div className={`flex gap-2.5 overflow-x-auto no-scrollbar snap-x snap-mandatory -mx-4 px-4 pb-1 ${wide('md:grid md:grid-cols-3 md:gap-4 md:overflow-visible md:mx-0 md:px-0 lg:grid-cols-4')}`}>
              {similarProducts.map((sp) => (
                <EditorialCard key={sp.id} p={sp} className={`w-[46%] shrink-0 snap-start ${wide('md:w-auto')}`} />
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  // ================================================================ السلة (رؤية المنتجات)
  const renderCart = () => (
    <div onClick={handleSectionClick('cart')} className={`min-h-full flex flex-col ${sectionInteractiveCls} ${sectionRing('cart')}`} style={{ backgroundColor: config.initial.storeBgColor, color: unifiedTextColor }}>
      <div className={`flex items-center gap-2 px-2 h-[calc(3rem+var(--sf-top,0px))] pt-[var(--sf-top,0px)] border-b ${barPadMedium}`} style={{ borderColor: cardBorderClr }}>
        <button type="button" onClick={() => goHome()} className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer">
          <ArrowRight className="w-5 h-5" />
        </button>
        <h2 className="font-bold text-[16px]">سلة المشتريات</h2>
        {cartCount > 0 && <span className="text-[12px] opacity-50">({cartCount})</span>}
      </div>

      {cart.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 py-20 opacity-70">
          <ShoppingCart className="w-12 h-12 opacity-40" />
          <p className="text-[14px]">سلتك فارغة</p>
          <button type="button" onClick={() => goHome('products')} className="h-10 px-5 rounded-full text-[13px] font-bold cursor-pointer" style={unifiedBtnStyle}>
            تصفح المنتجات
          </button>
        </div>
      ) : (
        <div className={`flex-1 flex flex-col ${wide('md:flex-row md:items-start md:gap-6 md:w-full md:max-w-[1040px] md:mx-auto md:p-6')}`}>
          <div className={`flex-1 p-3 space-y-2.5 ${wide('md:min-w-0 md:p-0')}`}>
            {freeDeliveryThreshold > 0 && (
              <div
                className="rounded-2xl px-3 py-2.5 border text-[11.5px] font-bold flex items-center gap-2"
                style={{
                  borderColor: qualifiesForFreeDelivery ? '#10B981' : cardBorderClr,
                  backgroundColor: qualifiesForFreeDelivery
                    ? storeBgIsDark
                      ? 'rgba(16,185,129,0.14)'
                      : 'rgba(16,185,129,0.08)'
                    : cardSurfaceBg,
                }}
              >
                <Truck className="w-4 h-4 shrink-0" style={{ color: qualifiesForFreeDelivery ? '#10B981' : primary }} />
                <span>
                  {qualifiesForFreeDelivery
                    ? 'تهانينا! حصلت على توصيل مجاني لطلبك'
                    : `أضف بقيمة ${fmt(Math.max(0, freeDeliveryThreshold - subtotal))} للحصول على توصيل مجاني`}
                </span>
              </div>
            )}
            {cart.map((i) => (
              <div
                key={i.key}
                className="flex gap-3 p-2.5 rounded-2xl border backdrop-blur-md shadow-2xs transition-all"
                style={{
                  borderColor: `${primary}30`,
                  backgroundColor: storeBgIsDark
                    ? 'rgba(255, 255, 255, 0.08)'
                    : 'rgba(255, 255, 255, 0.45)',
                }}
              >
                <img src={resolveImg(i.image)} alt="" className="w-20 h-20 rounded-xl object-cover shrink-0" />
                <div className="flex-1 min-w-0 flex flex-col justify-between">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[13px] font-bold truncate">{i.name}</p>
                      <p className="text-[11px] opacity-55">
                        {[i.colorName !== 'افتراضي' && i.colorName, !['قياسي', 'Standard'].includes(i.sizeName) && i.sizeName].filter(Boolean).join(' • ')}
                      </p>
                    </div>
                    <button type="button" onClick={() => changeQty(i.key, -i.qty)} className="opacity-40 hover:opacity-80 cursor-pointer">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[14px] font-bold" style={{ color: primary }}>{fmt(i.price * i.qty)}</span>
                    <div className="flex items-center h-8 rounded-full border" style={{ borderColor: cardBorderClr }}>
                      <button type="button" onClick={() => changeQty(i.key, 1)} className="w-8 h-8 flex items-center justify-center cursor-pointer"><Plus className="w-3.5 h-3.5" /></button>
                      <span className="w-5 text-center text-[13px] font-bold">{i.qty}</span>
                      <button type="button" onClick={() => changeQty(i.key, -1)} className="w-8 h-8 flex items-center justify-center cursor-pointer"><Minus className="w-3.5 h-3.5" /></button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className={`sticky bottom-0 p-4 border-t space-y-2.5 ${wide('md:top-6 md:bottom-auto md:w-[380px] md:shrink-0 md:border md:rounded-3xl')}`} style={{ backgroundColor: config.initial.storeBgColor, borderColor: cardBorderClr }}>
            <div className="flex justify-between items-center text-[14px] font-black">
              <span>إجمالي المنتجات ({cartCount})</span>
              <span style={{ color: primary }}>{fmt(subtotal)}</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setView('checkout');
                if (isBuilder && onSelectSection) onSelectSection('checkout');
              }}
              className="w-full h-12 rounded-full font-bold text-[14px] mt-1 active:scale-[0.98] transition cursor-pointer"
              style={unifiedBtnStyle}
            >
              متابعة إلى بيانات التوصيل
            </button>
          </div>
        </div>
      )}
    </div>
  );

  // ================================================================ بيانات العميل والتوصيل
  const inputCls = 'w-full h-11 rounded-xl border bg-white px-3 text-[14px] outline-none focus:border-slate-500';
  const fieldProps = (field) => ({
    'data-field': field,
    'aria-invalid': fieldErrors[field] ? 'true' : undefined,
    'aria-describedby': fieldErrors[field] ? `checkout-error-${field}` : undefined,
    style: {
      color: '#0F172A',
      borderColor: fieldErrors[field] ? '#F43F5E' : cardBorderClr,
      boxShadow: fieldErrors[field] ? '0 0 0 3px rgba(244, 63, 94, 0.14)' : undefined,
    },
  });
  const hasRequiredDeliveryInfo =
    effectiveFulfillment === 'pickup' ||
    Boolean(
      customer.city && customer.area && customer.area.trim().length > 0 &&
      (!darbPricing || (darbArea && customer.addressDetails.trim().length >= 3))
    );

  const renderCheckout = () => (
    <form ref={checkoutFormRef} noValidate onSubmit={submitOrder} onClick={handleSectionClick('checkout')} className={`min-h-full flex flex-col ${sectionInteractiveCls} ${sectionRing('checkout')}`} style={{ backgroundColor: config.initial.storeBgColor, color: unifiedTextColor }}>
      <div className={`flex items-center gap-2 px-2 h-[calc(3rem+var(--sf-top,0px))] pt-[var(--sf-top,0px)] border-b ${barPadMedium}`} style={{ borderColor: cardBorderClr }}>
        <button type="button" onClick={() => setView('cart')} className="w-9 h-9 rounded-full flex items-center justify-center cursor-pointer">
          <ArrowRight className="w-5 h-5" />
        </button>
        <h2 className="font-bold text-[16px]">بيانات التوصيل والطلب</h2>
      </div>
      <div className={`flex-1 flex flex-col ${wide('md:flex-row md:items-start md:gap-6 md:w-full md:max-w-[1040px] md:mx-auto md:p-6')}`}>
      <div className={`flex-1 p-4 space-y-3.5 ${wide('md:min-w-0 md:p-0')}`}>
        {isOnboardingStory && (
          <button
            type="button"
            onClick={() =>
              setCustomer({
                name: 'أحمد محمد',
                phones: ['0912345678'],
                city: homeCity,
                area: 'حي الأندلس',
                addressDetails: 'قرب جامع الأندلس',
                gender: 'رجالي',
                notes: '',
              })
            }
            className="w-full py-2.5 px-3.5 rounded-xl bg-[#800000]/10 hover:bg-[#800000]/15 border border-[#800000]/30 text-[#800000] text-xs font-black flex items-center justify-center gap-2 transition cursor-pointer"
          >
            <span>مستعجل؟ عبّي بيانات تجريبية بضغطة.</span>
          </button>
        )}

        {/* خيار التوصيل أو الاستلام من الفرع */}
        {CK.allowStorePickup && (
          <div
            data-testid="fulfillment-toggle"
            className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl border"
            style={{ backgroundColor: cardSurfaceBg, borderColor: cardBorderClr }}
          >
            {[
              { id: 'delivery', label: 'توصيل للعنوان', icon: Truck },
              { id: 'pickup', label: 'استلام من الفرع (مجاني)', icon: Store },
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={(e) => { e.stopPropagation(); setFulfillmentMethod(m.id); }}
                className="h-9 px-2 rounded-xl text-[11.5px] font-bold flex items-center justify-center gap-1.5 transition cursor-pointer"
                style={
                  effectiveFulfillment === m.id
                    ? { backgroundColor: primary, color: btnTextColor }
                    : { color: unifiedTextColor, opacity: 0.7 }
                }
              >
                <m.icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{m.label}</span>
              </button>
            ))}
          </div>
        )}

        <div data-field-wrap>
          <label className="block text-[12px] font-bold mb-1.5 opacity-75">الاسم الكامل</label>
          <input className={inputCls} {...fieldProps('name')} autoComplete="name" value={customer.name} onChange={(e) => { clearFieldError('name'); setCustomer({ ...customer, name: e.target.value }); }} placeholder="الاسم" />
          <FieldError id="name" message={fieldErrors.name} />
        </div>
        <div>
          <label className="block text-[12px] font-bold mb-1.5 opacity-75">رقم الهاتف</label>
          <div className="space-y-2">
            {customer.phones.map((ph, idx) => (
              <div key={idx} data-field-wrap>
              <div className="flex gap-2">
                <input
                  className={inputCls}
                  {...fieldProps(phoneFieldId(idx))}
                  dir="ltr"
                  type="tel"
                  inputMode="tel"
                  value={ph}
                  onChange={(e) => {
                    const phones = [...customer.phones];
                    phones[idx] = e.target.value.replace(/[^\d+]/g, '');
                    clearFieldError(phoneFieldId(idx));
                    setCustomer({ ...customer, phones });
                  }}
                  placeholder="09XXXXXXXX"
                />
                {idx > 0 && (
                  <button type="button" onClick={() => { setFieldErrors({}); setCustomer({ ...customer, phones: customer.phones.filter((_, i) => i !== idx) }); }} className="w-11 h-11 rounded-xl border flex items-center justify-center shrink-0 cursor-pointer" style={{ borderColor: cardBorderClr }}>
                    <X className="w-4 h-4 opacity-60" />
                  </button>
                )}
              </div>
              <FieldError id={phoneFieldId(idx)} message={fieldErrors[phoneFieldId(idx)]} />
              </div>
            ))}
          </div>
          {CK.allowMultiplePhones !== false && customer.phones.length < 3 && (
            <button type="button" onClick={() => setCustomer({ ...customer, phones: [...customer.phones, ''] })} className="mt-2 text-[12px] font-bold flex items-center gap-1 cursor-pointer" style={{ color: primary }}>
              <Plus className="w-3.5 h-3.5" /> إضافة رقم آخر
            </button>
          )}
        </div>
        {effectiveFulfillment === 'delivery' && darbPricing && (
          <div data-testid="darb-destination" className="space-y-3.5">
            {darbDestinations.status === 'error' ? (
              <div className="rounded-xl border p-3 text-[12px] font-bold flex items-center justify-between gap-2" style={{ borderColor: '#F43F5E' }}>
                <span className="text-rose-500">تعذر تحميل مناطق التوصيل</span>
                <button type="button" onClick={loadDarbDestinations} className="underline cursor-pointer" style={{ color: primary }}>
                  إعادة المحاولة
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[12px] font-bold mb-1.5 opacity-75">المدينة</label>
                  <select
                    data-testid="darb-city-select"
                    className={inputCls}
                    style={{ color: '#0F172A', borderColor: cardBorderClr }}
                    value={customer.city}
                    disabled={darbDestinations.status !== 'ready'}
                    onChange={(e) => { clearFieldError('area'); setCustomer({ ...customer, city: e.target.value, area: '' }); }}
                  >
                    {darbDestinations.status !== 'ready' && <option value={customer.city}>جاري التحميل...</option>}
                    {darbDestinations.cities.map((c) => (<option key={c.city} value={c.city}>{c.city}</option>))}
                  </select>
                </div>
                <div data-field-wrap>
                  <label className="block text-[12px] font-bold mb-1.5 opacity-75">المنطقة</label>
                  <select
                    data-testid="darb-area-select"
                    className={inputCls}
                    {...fieldProps('area')}
                    style={{ ...fieldProps('area').style, color: '#0F172A' }}
                    value={darbArea ? customer.area : ''}
                    disabled={!darbCity}
                    onChange={(e) => { clearFieldError('area'); setCustomer({ ...customer, area: e.target.value }); }}
                  >
                    <option value="">اختر المنطقة</option>
                    {(darbCity?.areas || []).map((a) => (
                      <option key={a.name} value={a.name}>{a.name} — {a.fee} د.ل</option>
                    ))}
                  </select>
                  <FieldError id="area" message={fieldErrors.area} />
                </div>
              </div>
            )}
            <div>
              <label className="block text-[12px] font-bold mb-1.5 opacity-75">نوع التوصيل</label>
              <div
                data-testid="delivery-gender-toggle"
                className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl border"
                style={{ backgroundColor: cardSurfaceBg, borderColor: cardBorderClr }}
              >
                {[
                  { id: 'رجالي', label: 'مندوب رجالي', extra: 0 },
                  { id: 'نسائي', label: 'مندوبة نسائية', extra: Number(darbDestinations?.female_fee ?? 10) },
                ].map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    data-testid={`gender-${g.id === 'نسائي' ? 'female' : 'male'}`}
                    onClick={(e) => { e.stopPropagation(); setCustomer({ ...customer, gender: g.id }); }}
                    className="h-9 px-2 rounded-xl text-[11.5px] font-bold flex items-center justify-center gap-1 transition cursor-pointer"
                    style={
                      customer.gender === g.id
                        ? { backgroundColor: primary, color: btnTextColor }
                        : { color: unifiedTextColor, opacity: 0.7 }
                    }
                  >
                    <span className="truncate">{g.label}</span>
                    {g.extra > 0 && <span className="text-[10.5px] opacity-80 shrink-0">(+{g.extra} د.ل)</span>}
                  </button>
                ))}
              </div>
            </div>
            <div data-field-wrap>
              <label className="block text-[12px] font-bold mb-1.5 opacity-75">العنوان بالتفصيل / أقرب نقطة دالة</label>
              <input
                data-testid="address-details-input"
                className={inputCls}
                {...fieldProps('addressDetails')}
                value={customer.addressDetails}
                onChange={(e) => { clearFieldError('addressDetails'); setCustomer({ ...customer, addressDetails: e.target.value }); }}
                placeholder="مثال: قرب جامع ...، عمارة ...، الدور ..."
              />
              <FieldError id="addressDetails" message={fieldErrors.addressDetails} />
            </div>
          </div>
        )}
        {effectiveFulfillment === 'delivery' && !darbPricing && (
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[12px] font-bold mb-1.5 opacity-75">المدينة</label>
              <select className={inputCls} style={{ color: '#0F172A', borderColor: cardBorderClr }} value={customer.city} onChange={(e) => setCustomer({ ...customer, city: e.target.value })}>
                {LIBYA_CITIES.map((c) => (<option key={c} value={c}>{c}</option>))}
              </select>
            </div>
            <div data-field-wrap>
              <label className="block text-[12px] font-bold mb-1.5 opacity-75">المنطقة</label>
              <input className={inputCls} {...fieldProps('area')} value={customer.area} onChange={(e) => { clearFieldError('area'); setCustomer({ ...customer, area: e.target.value }); }} placeholder="المنطقة / الحي" />
              <FieldError id="area" message={fieldErrors.area} />
            </div>
          </div>
        )}
        {effectiveFulfillment === 'delivery' && (
          <div
            data-testid="share-location-box"
            className="rounded-xl border p-3 space-y-2"
            style={{ backgroundColor: cardSurfaceBg, borderColor: cardBorderClr }}
          >
            {customerLocation ? (
              <div data-testid="location-shared" className="flex items-center justify-between gap-2 text-[12px] font-bold">
                <span className="flex items-center gap-1.5 min-w-0">
                  <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-500" />
                  <span>تم إرفاق موقعك</span>
                </span>
                <span className="flex items-center gap-3 shrink-0">
                  <a href={mapsUrl(customerLocation)} target="_blank" rel="noopener noreferrer" className="underline" style={{ color: primary }}>
                    معاينة
                  </a>
                  <button type="button" data-testid="remove-location-btn" onClick={() => setCustomerLocation(null)} className="opacity-60 cursor-pointer">
                    إزالة
                  </button>
                </span>
              </div>
            ) : (
              <button
                type="button"
                data-testid="share-location-btn"
                onClick={shareCustomerLocation}
                disabled={locationBusy}
                className="w-full h-10 rounded-xl border text-[12.5px] font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-60"
                style={{ borderColor: primary, color: unifiedTextColor }}
              >
                <MapPin className="w-4 h-4" />
                <span>{locationBusy ? 'جاري تحديد موقعك...' : 'مشاركة موقعي الحالي (اختياري)'}</span>
              </button>
            )}
            <p className="text-[11px] opacity-60 leading-relaxed">
              شاركه فقط إذا كنت الآن في مكان التسليم. يظهر لإدارة المتجر وسائق التوصيل.
            </p>
            {locationError && <p data-testid="location-error" className="text-[11.5px] text-rose-500 font-bold">{locationError}</p>}
          </div>
        )}
        {CK.showNotes !== false && (
          <div>
            <label className="block text-[12px] font-bold mb-1.5 opacity-75">ملاحظة (اختياري)</label>
            <textarea className={`${inputCls} h-20 py-2.5 resize-none`} style={{ color: '#0F172A', borderColor: cardBorderClr }} value={customer.notes} onChange={(e) => setCustomer({ ...customer, notes: e.target.value })} placeholder="أي تفاصيل إضافية للتوصيل" />
          </div>
        )}
      </div>
      <div className={`sticky bottom-0 p-4 border-t space-y-2.5 ${wide('md:top-6 md:bottom-auto md:w-[380px] md:shrink-0 md:border md:rounded-3xl')}`} style={{ backgroundColor: config.initial.storeBgColor, borderColor: cardBorderClr }}>
        <div
          className="space-y-1.5 p-3 rounded-2xl border backdrop-blur-md shadow-2xs"
          style={{
            borderColor: `${primary}35`,
            backgroundColor: storeBgIsDark
              ? 'rgba(255, 255, 255, 0.08)'
              : 'rgba(255, 255, 255, 0.55)',
          }}
        >
          <div className="flex justify-between text-[13px] opacity-80">
            <span>إجمالي المنتجات ({cartCount})</span>
            <span>{fmt(subtotal)}</span>
          </div>
          <div className="flex justify-between text-[13px] opacity-80">
            <span>
              {effectiveFulfillment === 'pickup'
                ? 'استلام من الفرع'
                : darbPricing && darbArea
                ? `التوصيل (${customer.city} - ${customer.area}${customer.gender === 'نسائي' ? ' · نسائي' : ''})`
                : `سعر التوصيل (${customer.city})`}
            </span>
            {deliveryFeePending ? (
              <span data-testid="delivery-fee-pending" className="text-[12px] opacity-70">اختر المنطقة</span>
            ) : (
              <span data-testid="delivery-fee-value" className={deliveryFee === 0 ? 'text-emerald-600 font-bold' : ''}>
                {deliveryFee === 0 ? 'مجاني' : fmt(deliveryFee)}
              </span>
            )}
          </div>
          {qualifiesForFreeDelivery && (
            <p className="text-[11px] font-bold text-emerald-600 flex items-center gap-1">
              <Sparkles className="w-3 h-3" />
              <span>تم تطبيق التوصيل المجاني لطلبك</span>
            </p>
          )}
          <div className="border-t my-1 pt-1.5 flex justify-between text-[15px] font-black" style={{ borderColor: cardBorderClr }}>
            <span>الإجمالي الكلي</span>
            <span style={{ color: primary }}>{fmt(total)}</span>
          </div>
        </div>

        {!hasRequiredDeliveryInfo && !fieldErrors.area && (
          <p
            className="text-center text-[11.5px] font-bold px-3 py-1.5 rounded-xl border"
            style={{
              backgroundColor: storeBgIsDark ? 'rgba(245, 158, 11, 0.14)' : 'rgba(245, 158, 11, 0.1)',
              borderColor: 'rgba(245, 158, 11, 0.35)',
              color: storeBgIsDark ? '#FCD34D' : '#92400E',
            }}
          >
            {!darbPricing
              ? 'يرجى كتابة المنطقة / الحي لإتمام الطلب'
              : !darbArea
              ? 'اختر المنطقة لحساب سعر التوصيل'
              : 'اكتب العنوان بالتفصيل أو أقرب نقطة دالة لإتمام الطلب'}
          </p>
        )}

        {storePoliciesList.length > 0 && (
          <p
            data-testid="checkout-policies-notice"
            className="text-center text-[11.5px] leading-relaxed opacity-80 px-1"
          >
            بإتمام الطلب فأنت توافق على{' '}
            <button
              type="button"
              data-testid="checkout-policies-btn"
              onClick={(e) => {
                e.stopPropagation();
                setPoliciesModalOpen(true);
              }}
              className="font-extrabold underline underline-offset-4 hover:opacity-100 cursor-pointer"
              style={{ color: primary }}
            >
              الشروط والسياسات
            </button>
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full h-12 rounded-full font-bold text-[14px] mt-1 flex items-center justify-center gap-2 disabled:opacity-40 transition cursor-pointer"
          style={unifiedBtnStyle}
        >
          {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
          تأكيد الطلب
        </button>
      </div>
      </div>
    </form>
  );

  const renderSuccess = () => {
    const snap = orderResult?.snapshot;
    const resolvedOrderId = orderResult?.order_id || orderResult?.id || '';
    const resolvedTrackingToken = orderResult?.tracking_token || '';
    const storeDisplayName = config?.initial?.storeName || storeMeta?.store_name || 'المتجر';
    const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    const magicTrackingUrl = buildMagicTrackingUrl({
      storeIdentifier: resolvedStoreSlug,
      orderId: resolvedOrderId,
      trackingToken: resolvedTrackingToken,
      origin: currentOrigin,
    });
    const waSaveTrackingUrl = buildWhatsappSaveTrackingUrl({
      storeName: storeDisplayName,
      orderId: resolvedOrderId,
      trackingUrl: magicTrackingUrl,
      storeWhatsappNumber,
      totalLabel: snap ? fmt(snap.total) : '',
    });
    const syncedStoreLinkForBrowser = pwaHandoffToken
      ? `${currentOrigin}/shop/${encodeURIComponent(resolvedStoreSlug)}?handoff=${encodeURIComponent(pwaHandoffToken)}`
      : magicTrackingUrl;
    const isAlreadyInstalledApp = shopPwaInstalled || installEnv.isStandalone;
    const canAskPushDirectly =
      isLive &&
      installEnv.pushSupported &&
      !customerPushEnabled &&
      !(installEnv.isIOS && !isAlreadyInstalledApp);

    return (
      <div
        data-testid="order-confirmation-screen"
        className="min-h-full flex flex-col items-center justify-center text-center px-5 pb-8 pt-[calc(2rem+var(--sf-top,0px))]"
        style={{ backgroundColor: config.initial.storeBgColor, color: unifiedTextColor }}
      >
        <div className={`w-full max-w-[360px] flex flex-col items-center gap-4 ${wide('md:max-w-[460px]')}`}>
          {/* شارة التأكيد */}
          <div className="relative flex items-center justify-center">
            <span
              className="absolute inset-0 rounded-full opacity-20 animate-ping"
              style={{ backgroundColor: primary }}
            />
            <div
              className="relative w-20 h-20 rounded-full flex items-center justify-center shadow-lg"
              style={{ backgroundColor: primary, color: btnTextColor }}
            >
              <Check className="w-10 h-10 stroke-[2.5]" />
            </div>
            <div
              className="absolute -top-1 -left-1 w-7 h-7 rounded-full flex items-center justify-center shadow-sm"
              style={{ backgroundColor: cardSurfaceBg, border: `1px solid ${cardBorderClr}`, color: primary }}
            >
              <Sparkles className="w-3.5 h-3.5" />
            </div>
          </div>

          <div className="space-y-2">
            <span
              className="inline-flex items-center gap-1 text-[12px] font-extrabold px-3.5 py-1 rounded-full"
              style={{ backgroundColor: hexToRgba(primary, 0.12), color: primary }}
            >
              <span>تم تأكيد طلبك بنجاح</span>
            </span>
            <p
              data-testid="order-confirmation-message"
              className="text-[13px] opacity-75 leading-relaxed max-w-[290px] mx-auto whitespace-pre-line"
            >
              {(CK.successMessage || '').trim() ||
                'شكراً لتسوقك معنا! استلمنا طلبك بنجاح وسنتواصل معك قريباً لتأكيد التوصيل.'}
            </p>
          </div>

          {resolvedOrderId && (
            <div
              className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full text-[12.5px] font-bold"
              style={{ backgroundColor: cardSurfaceBg, border: `1px solid ${cardBorderClr}` }}
            >
              <span className="opacity-65">رقم الطلب:</span>
              <span className="font-mono font-extrabold" dir="ltr" style={{ color: primary }}>
                #{resolvedOrderId}
              </span>
            </div>
          )}

          {/* بطاقة ملخص الطلب المؤكد */}
          {snap && (
            <div
              className="w-full rounded-2xl p-4 text-right space-y-2.5 shadow-xs"
              style={{ backgroundColor: cardSurfaceBg, border: `1px solid ${cardBorderClr}` }}
            >
              <div className="flex items-center justify-between text-[12px] font-bold pb-2 border-b" style={{ borderColor: cardBorderClr }}>
                <span>ملخص طلبك</span>
                <span className="opacity-60">{snap.items?.reduce((s, it) => s + Number(it.qty || 1), 0) || 0} قطعة</span>
              </div>

              {Array.isArray(snap.items) && snap.items.length > 0 && (
                <div className="space-y-1.5">
                  {snap.items.slice(0, 4).map((item, idx) => (
                    <div key={idx} className="flex items-center justify-between gap-2 text-[12px]">
                      <span className="truncate opacity-85">
                        {item.name}
                        {(item.colorName || item.sizeName) && (
                          <span className="opacity-60 text-[11px]">
                            {' '}({[item.colorName, item.sizeName].filter(Boolean).join(' / ')})
                          </span>
                        )}
                      </span>
                      <span className="font-mono font-bold shrink-0 opacity-75" dir="ltr">
                        ×{item.qty}
                      </span>
                    </div>
                  ))}
                  {snap.items.length > 4 && (
                    <p className="text-[11px] opacity-55">+{snap.items.length - 4} أصناف أخرى</p>
                  )}
                </div>
              )}

              <div className="pt-2 border-t space-y-1 text-[12px]" style={{ borderColor: cardBorderClr }}>
                <div className="flex items-center justify-between opacity-75">
                  <span>{snap.fulfillment === 'pickup' ? 'طريقة الاستلام' : 'وجهة التوصيل'}</span>
                  <span className="font-semibold truncate max-w-[180px]">
                    {snap.fulfillment === 'pickup'
                      ? 'استلام من الفرع (مجاني)'
                      : [snap.city, snap.area].filter(Boolean).join(' - ')}
                  </span>
                </div>
                <div className="flex items-center justify-between opacity-75">
                  <span>التوصيل</span>
                  <span className="font-semibold">
                    {Number(snap.deliveryFee || 0) === 0 ? 'مجاني' : fmt(snap.deliveryFee)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[13.5px] font-extrabold pt-1">
                  <span>الإجمالي النهائي</span>
                  <span style={{ color: primary }}>{fmt(snap.total)}</span>
                </div>
              </div>
            </div>
          )}

          {/* الخيار الأساسي (الأفضل): تثبيت تطبيق المتجر بنقل تلقائي للطلبات والبيانات + تفعيل إشعارات الزبون */}
          {isLive && !isOnboardingStory && (
            <div
              data-testid="storefront-pwa-install-card"
              className="w-full rounded-2xl p-4 text-right space-y-3 shadow-xs"
              style={{
                backgroundColor: cardSurfaceBg,
                border: `1.5px solid ${hexToRgba(primary, 0.32)}`,
              }}
            >
              <div className="flex items-start gap-2.5">
                <div
                  className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 shadow-2xs"
                  style={{ backgroundColor: hexToRgba(primary, 0.12), color: primary }}
                >
                  <Smartphone className="w-5 h-5" />
                </div>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <h3 className="text-[13px] font-extrabold leading-tight">
                      {isAlreadyInstalledApp
                        ? `تطبيق ${storeDisplayName} مثبّت وجاهز`
                        : `ثبّت تطبيق ${storeDisplayName} على هاتفك`}
                    </h3>
                    {!isAlreadyInstalledApp && (
                      <span
                        className="text-[9.5px] font-extrabold px-2 py-0.5 rounded-full"
                        style={{ backgroundColor: hexToRgba(primary, 0.14), color: primary }}
                      >
                        الأسهل والأسرع
                      </span>
                    )}
                  </div>
                  <p className="text-[11.5px] opacity-75 leading-relaxed">
                    {isAlreadyInstalledApp
                      ? 'طلباتك وبياناتك محفوظة تلقائياً في التطبيق. فعّل الإشعارات ليصلك كل تحديث لحظياً.'
                      : 'تنتقل طلباتك وبياناتك تلقائياً للتطبيق لتتابع طلبيتك بضغطة واحدة وتصلك إشعارات كل تحديث.'}
                  </p>
                </div>
              </div>

              {/* 1. زر التثبيت المباشر على Android / Desktop عند توفر beforeinstallprompt */}
              {!isAlreadyInstalledApp && deferredInstallEvent && (
                <button
                  type="button"
                  data-testid="install-storefront-app-btn"
                  onClick={handleInstallStorefrontApp}
                  disabled={installingPwa}
                  className="w-full h-11 px-4 rounded-xl font-extrabold text-[12.5px] flex items-center justify-center gap-2 shadow-sm cursor-pointer transition active:scale-[0.98] disabled:opacity-60"
                  style={unifiedBtnStyle}
                >
                  {installingPwa ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
                  <span>تثبيت تطبيق {storeDisplayName} الآن</span>
                </button>
              )}

              {/* 2. إرشادات الآيفون Safari المرئية المختصرة (خطوتان) */}
              {!isAlreadyInstalledApp && !deferredInstallEvent && installEnv.kind === 'ios-safari' && (
                <div
                  data-testid="ios-safari-install-steps"
                  className="rounded-xl p-3 space-y-2 text-[11.5px]"
                  style={{
                    backgroundColor: storeBgIsDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.035)',
                    border: `1px solid ${cardBorderClr}`,
                  }}
                >
                  <div className="flex items-center gap-2 font-bold">
                    <span
                      className="w-5 h-5 rounded-full text-[10.5px] font-extrabold flex items-center justify-center shrink-0"
                      style={{ backgroundColor: primary, color: btnTextColor }}
                    >
                      1
                    </span>
                    <span>
                      اضغط زر <strong>المشاركة (Share ⬆️)</strong> أسفل Safari
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-bold">
                    <span
                      className="w-5 h-5 rounded-full text-[10.5px] font-extrabold flex items-center justify-center shrink-0"
                      style={{ backgroundColor: primary, color: btnTextColor }}
                    >
                      2
                    </span>
                    <span className="inline-flex items-center gap-1 flex-wrap">
                      اختر <strong>إضافة إلى الشاشة الرئيسية</strong>
                      <PlusSquare className="w-3.5 h-3.5 inline opacity-75" />
                    </span>
                  </div>
                  <p className="text-[10.5px] opacity-65 pt-0.5">
                    فور فتح الأيقونة ستنتقل طلباتك وبياناتك تلقائياً وتظهر لك موافقة الإشعارات.
                  </p>
                </div>
              )}

              {/* 3. عند الفتح من داخل متصفح فيسبوك/إنستغرام/تيك توك أو متصفح غير Safari على iOS */}
              {!isAlreadyInstalledApp &&
                !deferredInstallEvent &&
                (installEnv.kind === 'in-app-browser' || installEnv.kind === 'ios-wrong-browser') && (
                  <div
                    data-testid="inapp-browser-install-hint"
                    className="rounded-xl p-3 space-y-2 text-[11.5px]"
                    style={{
                      backgroundColor: storeBgIsDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.035)',
                      border: `1px solid ${cardBorderClr}`,
                    }}
                  >
                    <p className="opacity-80 leading-relaxed">
                      لإضافة أيقونة المتجر لشاشة هاتفك، افتح الرابط في{' '}
                      <strong>{installEnv.isIOS ? 'Safari' : 'Chrome'}</strong> من قائمة (•••) بالأعلى، أو انسخ رابطك المحفوظ بطلباتك:
                    </p>
                    <button
                      type="button"
                      data-testid="copy-handoff-link-btn"
                      onClick={async () => {
                        const ok = await copyToClipboardFallback(syncedStoreLinkForBrowser);
                        if (ok) toast.success('تم نسخ رابط المتجر المحفوظ بطلباتك وبياناتك ✅');
                      }}
                      className="w-full h-9 px-3 rounded-lg text-[11.5px] font-bold flex items-center justify-center gap-1.5 border cursor-pointer"
                      style={{ borderColor: cardBorderClr, color: unifiedTextColor }}
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>نسخ رابط المتجر المحفوظ بطلباتك</span>
                    </button>
                  </div>
                )}

              {/* 4. بديل Android/Desktop إذا لم يظهر prompt تلقائياً بعد */}
              {!isAlreadyInstalledApp &&
                !deferredInstallEvent &&
                installEnv.kind !== 'ios-safari' &&
                installEnv.kind !== 'in-app-browser' &&
                installEnv.kind !== 'ios-wrong-browser' && (
                  <p className="text-[11px] opacity-70 leading-relaxed rounded-xl px-3 py-2" style={{ backgroundColor: storeBgIsDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.03)' }}>
                    من قائمة المتصفح بالأعلى (⋮) اختر <strong>«تثبيت التطبيق»</strong> أو <strong>«إضافة للشاشة الرئيسية»</strong> وستنتقل طلباتك وبياناتك تلقائياً.
                  </p>
                )}

              {/* 5. زر الموافقة على إشعارات حالة طلب الزبون */}
              {customerPushEnabled ? (
                <div
                  data-testid="customer-push-enabled-badge"
                  className="flex items-center gap-2 rounded-xl px-3 py-2 text-[11.5px] font-bold"
                  style={{
                    backgroundColor: storeBgIsDark ? 'rgba(16, 185, 129, 0.14)' : '#ECFDF5',
                    color: storeBgIsDark ? '#6EE7B7' : '#047857',
                  }}
                >
                  <BellRing className="w-4 h-4 shrink-0" />
                  <span>إشعارات حالة طلباتك مفعّلة بنجاح ✅</span>
                </div>
              ) : canAskPushDirectly ? (
                <button
                  type="button"
                  data-testid="customer-push-enable-btn"
                  onClick={handleEnableCustomerPush}
                  disabled={customerPushBusy}
                  className="w-full h-10 px-4 rounded-xl font-bold text-[12px] flex items-center justify-center gap-2 border cursor-pointer transition active:scale-[0.98] disabled:opacity-50"
                  style={{
                    borderColor: hexToRgba(primary, 0.45),
                    color: primary,
                    backgroundColor: hexToRgba(primary, 0.08),
                  }}
                >
                  {customerPushBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Bell className="w-3.5 h-3.5" />}
                  <span>الموافقة على إشعارات تحديث حالة طلبي</span>
                </button>
              ) : null}

              {customerPushError && (
                <p className="text-[11px] text-rose-600 font-medium">{customerPushError}</p>
              )}
            </div>
          )}

          {/* الخيار الثانوي: لمن لا يريد تحميل التطبيق — حفظ رابط المتابعة المباشر في واتساب */}
          {isLive && !isOnboardingStory && resolvedOrderId && (
            <div
              data-testid="whatsapp-tracking-secondary-card"
              className="w-full rounded-2xl p-3.5 text-right space-y-2.5"
              style={{
                backgroundColor: storeBgIsDark ? 'rgba(255,255,255,0.03)' : 'rgba(15,23,42,0.025)',
                border: `1px dashed ${cardBorderClr}`,
              }}
            >
              <div className="space-y-0.5">
                <p className="text-[12px] font-extrabold opacity-90">
                  لا تريد تحميل التطبيق؟
                </p>
                <p className="text-[11px] opacity-65 leading-relaxed">
                  احفظ رابط متابعة طلبيتك في واتساب لتفتحه في أي وقت بضغطة واحدة بدون تحميل.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <a
                  data-testid="save-tracking-whatsapp-btn"
                  href={waSaveTrackingUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 h-10 px-3 rounded-xl font-bold text-[12px] flex items-center justify-center gap-1.5 border cursor-pointer transition active:scale-[0.98]"
                  style={{
                    borderColor: '#25D366',
                    color: storeBgIsDark ? '#4ADE80' : '#15803D',
                    backgroundColor: storeBgIsDark ? 'rgba(37, 211, 102, 0.12)' : 'rgba(37, 211, 102, 0.08)',
                  }}
                >
                  <AuthenticSocialIcon id="soc-wa" className="w-4 h-4 shrink-0" />
                  <span>حفظ الرابط في واتساب</span>
                </a>
                <button
                  type="button"
                  data-testid="copy-tracking-link-btn"
                  onClick={async () => {
                    const ok = await copyToClipboardFallback(magicTrackingUrl);
                    if (ok) toast.success('تم نسخ رابط متابعة الطلب ✅');
                  }}
                  className="h-10 px-3 rounded-xl font-bold text-[11.5px] flex items-center justify-center gap-1 border cursor-pointer shrink-0 transition active:scale-[0.98]"
                  style={{
                    backgroundColor: cardSurfaceBg,
                    color: unifiedTextColor,
                    borderColor: cardBorderClr,
                  }}
                >
                  <Copy className="w-3.5 h-3.5 opacity-75" />
                  <span>نسخ</span>
                </button>
              </div>
            </div>
          )}

          {/* أزرار الإجراء */}
          <div className="flex flex-col gap-2.5 w-full mt-1">
            {isOnboardingStory && typeof onStoryOrderCompleted === 'function' && (
              <button
                type="button"
                data-testid="story-continue-to-sales-btn"
                onClick={() => onStoryOrderCompleted(orderResult)}
                className="h-12 px-6 rounded-full font-bold text-[13.5px] flex items-center justify-center gap-2 shadow-md cursor-pointer transition active:scale-[0.98]"
                style={unifiedBtnStyle}
              >
                <span>متابعة الطلب في لوحة المبيعات</span>
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              data-testid="view-my-orders-btn"
              onClick={() => setView('orders')}
              className="h-11 px-5 rounded-full font-bold text-[13px] flex items-center justify-center gap-2 border cursor-pointer transition active:scale-[0.98]"
              style={{
                backgroundColor: cardSurfaceBg,
                color: unifiedTextColor,
                borderColor: cardBorderClr,
              }}
            >
              <ClipboardList className="w-4 h-4 opacity-75" />
              <span>متابعة حالة طلبي</span>
            </button>

            <button
              type="button"
              onClick={() => goHome()}
              className="h-11 px-6 rounded-full font-bold text-[13px] cursor-pointer transition active:scale-[0.98]"
              style={
                isOnboardingStory && typeof onStoryOrderCompleted === 'function'
                  ? { backgroundColor: cardSurfaceBg, color: unifiedTextColor, border: `1px solid ${cardBorderClr}` }
                  : unifiedBtnStyle
              }
            >
              متابعة التسوق
            </button>
          </div>
        </div>
      </div>
    );
  };

  // ================================================================ شاشة مفضلاتي (محفوظة محلياً على جهاز الزبون فقط)
  const renderFavorites = () => (
    <div
      data-testid="favorites-view"
      className="min-h-full flex flex-col"
      style={{ backgroundColor: config.initial.storeBgColor, color: unifiedTextColor }}
    >
      <div
        className={`sticky top-0 z-20 px-3 h-[calc(54px+var(--sf-top,0px))] pt-[var(--sf-top,0px)] border-b backdrop-blur-xl flex items-center justify-between gap-2 ${barPadWide}`}
        style={{ backgroundColor: frostedHeaderBg, borderColor: cardBorderClr }}
      >
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            aria-label="رجوع"
            onClick={() => goHome()}
            className={
              headerIconMode === 'circle'
                ? 'w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition active:scale-95 cursor-pointer'
                : 'w-8 h-8 flex items-center justify-center shrink-0 hover:opacity-70 transition active:scale-90 cursor-pointer'
            }
            style={
              headerIconMode === 'circle'
                ? {
                    backgroundColor: storeBgIsDark ? 'rgba(255,255,255,0.08)' : 'rgba(36,25,20,0.05)',
                    border: `1px solid ${cardBorderClr}`,
                  }
                : { color: unifiedTextColor }
            }
          >
            <ArrowRight className={headerIconMode === 'circle' ? 'w-4 h-4' : 'w-[19px] h-[19px]'} />
          </button>
          <div className="min-w-0">
            <h2 className="text-[14.5px] font-extrabold truncate leading-tight">مفضلاتي</h2>
            <p className="text-[10.5px] opacity-55 truncate">{wishlistProducts.length} منتج</p>
          </div>
        </div>
        <CartIcon />
      </div>

      <div className={`flex-1 px-3 py-4 ${pageCls} ${wide('md:px-6 md:py-6')}`}>
        {wishlistProducts.length === 0 ? (
          <div className="py-16 flex flex-col items-center text-center gap-3">
            <div
              className="w-16 h-16 rounded-full flex items-center justify-center"
              style={{ backgroundColor: cardSurfaceBg, border: `1px solid ${cardBorderClr}` }}
            >
              <Heart className="w-7 h-7 opacity-40" />
            </div>
            <div className="space-y-1">
              <p className="text-[14px] font-bold">قائمة مفضلاتك فارغة حالياً</p>
              <p className="text-[12px] opacity-60 max-w-[240px]">
                اضغط على أيقونة القلب على أي منتج لحفظه هنا والرجوع إليه لاحقاً.
              </p>
            </div>
            <button
              type="button"
              onClick={() => goHome('products')}
              className="mt-1 h-10 px-6 rounded-full text-[13px] font-bold cursor-pointer"
              style={unifiedBtnStyle}
            >
              تصفح المنتجات
            </button>
          </div>
        ) : (
          <div className={`grid grid-cols-2 gap-2.5 ${productGridCls}`}>
            {wishlistProducts.map((p) => (
              <EditorialCard key={p.id} p={p} />
            ))}
          </div>
        )}
      </div>
    </div>
  );

  // ================================================================ شاشة طلباتي (فلترة نشطة/مكتملة + بطاقات مختصرة + تفاصيل بمراحلها الـ 4)
  const renderMyOrders = () => {
    const formatOrderDate = (iso) => {
      if (!iso) return '';
      try {
        return new Date(iso).toLocaleDateString('ar-LY', {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
        });
      } catch {
        return '';
      }
    };

    const classifyOrderFlags = (ord) => {
      const isCancelled = Boolean(
        ord.is_cancelled || ord.status === 'cancelled' || ord.delivery_status === 'cancelled'
      );
      const isDelivered = Boolean(
        ord.status === 'delivered' ||
        ord.status === 'completed' ||
        ord.delivery_status === 'delivered' ||
        ord.delivery_status === 'partial_delivery'
      );
      const isFinished = isDelivered || isCancelled;
      return { isCancelled, isDelivered, isFinished };
    };

    const getOrderStatusBadgeStyle = (ord) => {
      const { isCancelled, isDelivered } = classifyOrderFlags(ord);
      if (isCancelled) {
        return storeBgIsDark
          ? { backgroundColor: 'rgba(244, 63, 94, 0.16)', color: '#FDA4AF', borderColor: 'rgba(244, 63, 94, 0.35)' }
          : { backgroundColor: '#FFF1F2', color: '#BE123C', borderColor: '#FECDD3' };
      }
      if (isDelivered) {
        return storeBgIsDark
          ? { backgroundColor: 'rgba(16, 185, 129, 0.16)', color: '#6EE7B7', borderColor: 'rgba(16, 185, 129, 0.35)' }
          : { backgroundColor: '#ECFDF5', color: '#047857', borderColor: '#A7F3D0' };
      }
      if (ord.status === 'shipped' || ord.delivery_status === 'picked_up' || ord.delivery_status === 'assigned') {
        return storeBgIsDark
          ? { backgroundColor: 'rgba(99, 102, 241, 0.18)', color: '#A5B4FC', borderColor: 'rgba(99, 102, 241, 0.38)' }
          : { backgroundColor: '#EEF2FF', color: '#4338CA', borderColor: '#C7D2FE' };
      }
      return storeBgIsDark
        ? { backgroundColor: 'rgba(245, 158, 11, 0.16)', color: '#FCD34D', borderColor: 'rgba(245, 158, 11, 0.35)' }
        : { backgroundColor: '#FFFBEB', color: '#B45309', borderColor: '#FDE68A' };
    };

    const getProductVariantChoices = (productObj) => {
      if (!productObj) return [];
      const out = [];
      const seen = new Set();
      const basePrice = Number(productObj.price ?? productObj.selling_price ?? 0);
      const baseImg = (Array.isArray(productObj.images) && productObj.images[0]) || productObj.image || productObj.main_image || '';

      const pushChoice = (ch) => {
        if (!Number.isFinite(ch.variant_id) || ch.variant_id <= 0 || seen.has(ch.variant_id)) return;
        seen.add(ch.variant_id);
        out.push(ch);
      };

      // 1. البنية الحية الأساسية للمتجر: colors[].variants[] (أو colors[].sizes[])
      if (Array.isArray(productObj.colors) && productObj.colors.length > 0) {
        productObj.colors.forEach((c) => {
          const varList = Array.isArray(c.variants) && c.variants.length > 0
            ? c.variants
            : (Array.isArray(c.sizes) ? c.sizes : []);
          const resolvedColorImg =
            c.color_image ||
            c.image_url ||
            c.image ||
            varList.find((x) => x?.image_url || x?.color_image)?.image_url ||
            varList.find((x) => x?.color_image)?.color_image ||
            baseImg;
          varList.forEach((v) => {
            const vid = Number(v.id ?? v.variant_id);
            const rawStock = v.quantity_available ?? v.stock ?? v.available_quantity;
            pushChoice({
              variant_id: vid,
              product_id: Number(productObj.id),
              product_name: productObj.name || 'منتج',
              colorName: c.name || c.color_name || '',
              colorHex: c.hex || c.color_hex || '',
              sizeName: v.size_name || v.sizeName || v.name || '',
              optionSummary: v.option_summary || '',
              price: Number(v.price ?? basePrice),
              image: v.image_url || v.color_image || resolvedColorImg,
              stock: rawStock != null ? Number(rawStock) : 99,
            });
          });
        });
      }

      // 2. المنتجات ذات المتغيرات المباشرة أو الخيارات المتعددة: product.variants[]
      if (Array.isArray(productObj.variants) && productObj.variants.length > 0) {
        productObj.variants.forEach((v) => {
          const vid = Number(v.id ?? v.variant_id);
          const rawStock = v.quantity_available ?? v.stock ?? v.available_quantity;
          pushChoice({
            variant_id: vid,
            product_id: Number(productObj.id),
            product_name: productObj.name || 'منتج',
            colorName: v.color_name || v.colorName || v.color?.color_name || '',
            colorHex: v.color_hex || v.hex || '',
            sizeName: v.size_name || v.sizeName || v.size?.name || '',
            optionSummary: v.option_summary || '',
            price: Number(v.price ?? basePrice),
            image: v.color_image || v.image || baseImg,
            stock: rawStock != null ? Number(rawStock) : 99,
          });
        });
      }

      // 3. المنتجات البسيطة بدون ألوان/مقاسات (default_variant_id)
      if (out.length === 0 && productObj.default_variant_id) {
        const vid = Number(productObj.default_variant_id);
        pushChoice({
          variant_id: vid,
          product_id: Number(productObj.id),
          product_name: productObj.name || 'منتج',
          colorName: '',
          colorHex: '',
          sizeName: '',
          optionSummary: '',
          price: basePrice,
          image: baseImg,
          stock: productObj.stockCount != null ? Number(productObj.stockCount) : 99,
        });
      }

      return out;
    };

    const allReplacementProducts = (products || []).map((p) => ({
      id: Number(p.id),
      name: p.name || 'منتج',
      price: Number(p.price ?? p.selling_price ?? 0),
      image: (Array.isArray(p.images) && p.images[0]) || p.image || p.main_image || '',
      choices: getProductVariantChoices(p),
    })).filter((p) => p.choices.length > 0);

    const openReturnExchangeModal = (ord) => {
      const itemsArr = Array.isArray(ord.items) ? ord.items : [];
      const itemPlans = {};
      itemsArr.forEach((it, idx) => {
        const key = String(it.id ?? `${it.variant_id || idx}-${idx}`);
        const sameProd =
          allReplacementProducts.find((p) => Number(p.id) === Number(it.product_id)) ||
          allReplacementProducts.find((p) => p.choices.some((c) => Number(c.variant_id) === Number(it.variant_id))) ||
          allReplacementProducts.find((p) => it.name && p.name === it.name);
        const initialProd = sameProd || allReplacementProducts[0];
        const choices = initialProd?.choices || [];
        const inStock = choices.filter((c) => c.stock > 0);
        const pool = inStock.length > 0 ? inStock : choices;
        const altChoice = pool.find((c) => Number(c.variant_id) !== Number(it.variant_id)) || pool[0];
        itemPlans[key] = {
          action: idx === 0 ? 'exchange' : 'keep', // 'keep' | 'exchange' | 'return'
          origProductId: sameProd ? sameProd.id : (it.product_id ? Number(it.product_id) : null),
          targetProductId: initialProd ? initialProd.id : null,
          selectedColor: altChoice?.colorName || '',
          targetVariantId: altChoice ? altChoice.variant_id : null,
        };
      });
      setReturnExchangeModal({
        order: ord,
        itemPlans,
        browsingItemKey: null,
        browseSearch: '',
        notes: '',
        submitting: false,
        error: '',
      });
    };

    const handleSubmitReturnExchange = async () => {
      if (!returnExchangeModal?.order) return;
      const ord = returnExchangeModal.order;
      const itemsArr = Array.isArray(ord.items) ? ord.items : [];
      const return_items = [];
      const exchange_items = [];
      let exCount = 0;
      let rtCount = 0;

      itemsArr.forEach((it, idx) => {
        const key = String(it.id ?? `${it.variant_id || idx}-${idx}`);
        const plan = returnExchangeModal.itemPlans?.[key];
        if (!plan || plan.action === 'keep') return;
        const maxQty = it.delivered_quantity != null ? Number(it.delivered_quantity) : Number(it.qty || 1);
        const qty = Math.max(1, maxQty);
        if (it.id) {
          return_items.push({ order_item_id: Number(it.id), quantity: qty });
        }
        if (plan.action === 'return') {
          rtCount += 1;
        } else if (plan.action === 'exchange') {
          exCount += 1;
          if (plan.targetVariantId) {
            exchange_items.push({ variant_id: Number(plan.targetVariantId), quantity: qty });
          }
        }
      });

      if (exCount === 0 && rtCount === 0) {
        setReturnExchangeModal((prev) => prev ? { ...prev, error: 'اختر قطعة واحدة على الأقل للاستبدال أو الإرجاع' } : prev);
        return;
      }
      if (exCount > 0 && exchange_items.length === 0) {
        setReturnExchangeModal((prev) => prev ? { ...prev, error: 'يرجى اختيار القطعة البديلة (اللون أو المقاس)' } : prev);
        return;
      }

      const request_mode = exCount > 0 && rtCount > 0 ? 'mixed' : exCount > 0 ? 'exchange' : 'return';
      const reqBody = {
        tracking_token: ord.tracking_token || '',
        return_items,
        exchange_items,
        request_mode,
        notes: (returnExchangeModal.notes || '').trim() || undefined,
      };

      setReturnExchangeModal((prev) => prev ? { ...prev, submitting: true, error: '' } : prev);
      try {
        let data;
        if (typeof onSubmitReturnExchange === 'function') {
          data = await onSubmitReturnExchange(ord.order_id, reqBody);
        } else {
          const slug = encodeURIComponent(storeIdentifier || config.initial.storeSlug || '');
          const resp = await fetch(`/api/saas/storefront/public/${slug}/orders/${ord.order_id}/return-exchange`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(reqBody),
          });
          data = await resp.json().catch(() => ({}));
          if (!resp.ok) {
            throw new Error(data?.detail || 'تعذر إرسال الطلب، حاول مرة أخرى');
          }
        }

        const newRec = {
          order_id: data.order_id,
          tracking_token: data.tracking_token,
          order_kind: data.order_kind || request_mode,
          parent_order_id: data.parent_order_id || ord.order_id,
          status: data.status || 'pending',
          status_label: data.label || (request_mode === 'return' ? 'طلب استرجاع قيد المراجعة' : 'طلب استبدال قيد المراجعة'),
          stage: data.stage || 1,
          delivery_fee: data.delivery_fee ?? ord.delivery_fee ?? 0,
          total_price: data.total_price ?? 0,
          destination: ord.destination || 'توصيل',
          items: Array.isArray(data.items) ? data.items : [],
          created_at: data.created_at || new Date().toISOString(),
        };

        setSavedOrders((prev) => {
          const next = [newRec, ...prev.filter((x) => String(x.order_id) !== String(newRec.order_id))].slice(0, 20);
          try {
            localStorage.setItem(ordersStorageKey, JSON.stringify(next));
          } catch {}
          return next;
        });
        setReturnExchangeModal(null);
        setOrdersFilter('active');
      } catch (err) {
        setReturnExchangeModal((prev) =>
          prev ? { ...prev, submitting: false, error: err?.message || 'تعذر إرسال الطلب' } : prev
        );
      }
    };

    const activeOrdersCount = savedOrders.filter((o) => !classifyOrderFlags(o).isFinished).length;
    const completedOrdersCount = savedOrders.filter((o) => classifyOrderFlags(o).isFinished).length;

    const visibleOrders = savedOrders.filter((o) => {
      if (ordersFilter === 'active') return !classifyOrderFlags(o).isFinished;
      if (ordersFilter === 'completed') return classifyOrderFlags(o).isFinished;
      return true;
    });

    const orderFilterTabs = [
      { key: 'all', label: 'الكل', count: savedOrders.length },
      { key: 'active', label: 'نشطة', count: activeOrdersCount },
      { key: 'completed', label: 'مكتملة', count: completedOrdersCount },
    ];

    return (
      <div
        data-testid="my-orders-view"
        className="min-h-full flex flex-col"
        style={{ backgroundColor: config.initial.storeBgColor, color: unifiedTextColor }}
      >
        <div
          className={`sticky top-0 z-20 px-3 h-[calc(54px+var(--sf-top,0px))] pt-[var(--sf-top,0px)] border-b backdrop-blur-xl flex items-center justify-between gap-2 ${barPadNarrow}`}
          style={{ backgroundColor: frostedHeaderBg, borderColor: cardBorderClr }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              aria-label="رجوع"
              onClick={() => goHome()}
              className={
                headerIconMode === 'circle'
                  ? 'w-8 h-8 rounded-full flex items-center justify-center shrink-0 transition active:scale-95 cursor-pointer'
                  : 'w-8 h-8 flex items-center justify-center shrink-0 hover:opacity-70 transition active:scale-90 cursor-pointer'
              }
              style={
                headerIconMode === 'circle'
                  ? {
                      backgroundColor: storeBgIsDark ? 'rgba(255,255,255,0.08)' : 'rgba(36,25,20,0.05)',
                      border: `1px solid ${cardBorderClr}`,
                    }
                  : { color: unifiedTextColor }
              }
            >
              <ArrowRight className={headerIconMode === 'circle' ? 'w-4 h-4' : 'w-[19px] h-[19px]'} />
            </button>
            <div className="min-w-0">
              <h2 className="text-[14.5px] font-extrabold truncate leading-tight">طلباتي</h2>
              <p className="text-[10.5px] opacity-55 truncate">{savedOrders.length} طلب</p>
            </div>
          </div>

          {savedOrders.length > 0 && isLive && typeof onFetchOrderStatuses === 'function' && (
            <button
              type="button"
              data-testid="refresh-my-orders-btn"
              aria-label="تحديث حالة الطلبات"
              onClick={() => refreshSavedOrderStatuses()}
              disabled={ordersRefreshing}
              className="h-8 px-2.5 rounded-full text-[11px] font-bold flex items-center gap-1.5 border transition active:scale-95 cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: cardSurfaceBg, borderColor: cardBorderClr, color: unifiedTextColor }}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${ordersRefreshing ? 'animate-spin' : ''}`} />
              <span>تحديث</span>
            </button>
          )}
        </div>

        <div className={`flex-1 px-3 py-3.5 space-y-3 ${wide('md:w-full md:max-w-[760px] md:mx-auto md:px-0 md:py-6')}`}>
          {/* تنبيه تأكيد نقل الطلبات والبيانات تلقائياً عند فتح التطبيق المثبّت */}
          {handoffSyncedNotice && (
            <div
              data-testid="handoff-synced-banner"
              className="rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2 text-[11.5px] font-bold"
              style={{
                backgroundColor: storeBgIsDark ? 'rgba(16, 185, 129, 0.14)' : '#ECFDF5',
                color: storeBgIsDark ? '#6EE7B7' : '#047857',
                border: `1px solid ${storeBgIsDark ? 'rgba(16, 185, 129, 0.35)' : '#A7F3D0'}`,
              }}
            >
              <span>تم نقل طلباتك وبياناتك تلقائياً إلى التطبيق ✅</span>
              <button
                type="button"
                aria-label="إغلاق"
                onClick={() => setHandoffSyncedNotice(false)}
                className="opacity-70 hover:opacity-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* بطاقة تفعيل إشعارات الزبون داخل قسم طلباتي (خصوصاً فور فتح تطبيق الآيفون المثبّت) */}
          {isLive &&
            savedOrders.length > 0 &&
            installEnv.pushSupported &&
            !customerPushEnabled &&
            !(installEnv.isIOS && !(shopPwaInstalled || installEnv.isStandalone)) && (
              <div
                data-testid="orders-push-consent-banner"
                className="rounded-2xl p-3 flex items-center justify-between gap-2.5"
                style={{
                  backgroundColor: cardSurfaceBg,
                  border: `1px solid ${hexToRgba(primary, 0.3)}`,
                }}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <div
                    className="w-8 h-8 rounded-xl flex items-center justify-center shrink-0"
                    style={{ backgroundColor: hexToRgba(primary, 0.12), color: primary }}
                  >
                    <Bell className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11.5px] font-extrabold leading-tight">تنبيهات فورية لحالة طلباتك</p>
                    <p className="text-[10.5px] opacity-65 truncate">اعرف فور تجهيز الطلب أو خروجه مع المندوب</p>
                  </div>
                </div>
                <button
                  type="button"
                  data-testid="orders-push-enable-btn"
                  onClick={handleEnableCustomerPush}
                  disabled={customerPushBusy}
                  className="h-8 px-3 rounded-xl text-[11px] font-extrabold shrink-0 cursor-pointer disabled:opacity-50"
                  style={unifiedBtnStyle}
                >
                  {customerPushBusy ? '...' : 'تفعيل'}
                </button>
              </div>
            )}

          {/* شريط الفلترة الأنيق: الكل / نشطة / مكتملة */}
          {savedOrders.length > 0 && (
            <div
              data-testid="my-orders-filter-bar"
              className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl border"
              style={{
                backgroundColor: storeBgIsDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.035)',
                borderColor: cardBorderClr,
              }}
            >
              {orderFilterTabs.map((tab) => {
                const isSelected = ordersFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    data-testid={`my-orders-filter-${tab.key}`}
                    onClick={() => setOrdersFilter(tab.key)}
                    className="h-8 rounded-xl text-[11.5px] font-extrabold flex items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-[0.98]"
                    style={
                      isSelected
                        ? { backgroundColor: primary, color: btnTextColor }
                        : { backgroundColor: 'transparent', color: unifiedTextColor, opacity: 0.72 }
                    }
                  >
                    <span>{tab.label}</span>
                    <span
                      className="text-[10px] font-mono font-black px-1.5 py-0.5 rounded-full leading-none"
                      style={
                        isSelected
                          ? { backgroundColor: 'rgba(255,255,255,0.22)', color: btnTextColor }
                          : { backgroundColor: storeBgIsDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.07)' }
                      }
                    >
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {savedOrders.length === 0 ? (
            <div className="py-16 flex flex-col items-center text-center gap-3">
              <div
                className="w-16 h-16 rounded-full flex items-center justify-center"
                style={{ backgroundColor: cardSurfaceBg, border: `1px solid ${cardBorderClr}` }}
              >
                <ClipboardList className="w-7 h-7 opacity-40" />
              </div>
              <div className="space-y-1">
                <p className="text-[14px] font-bold">لا توجد طلبات مسجلة بعد</p>
                <p className="text-[12px] opacity-60 max-w-[250px]">
                  بمجرد إتمام أي طلب من هذا المتجر سيظهر هنا تلقائياً لمتابعة حالته أولاً بأول.
                </p>
              </div>
              <button
                type="button"
                onClick={() => goHome('products')}
                className="mt-1 h-10 px-6 rounded-full text-[13px] font-bold cursor-pointer"
                style={unifiedBtnStyle}
              >
                ابدأ التسوق
              </button>
            </div>
          ) : visibleOrders.length === 0 ? (
            <div
              data-testid="my-orders-empty-filter"
              className="py-12 px-4 rounded-2xl border text-center space-y-1.5"
              style={{ backgroundColor: cardSurfaceBg, borderColor: cardBorderClr }}
            >
              <p className="text-[13px] font-extrabold">
                {ordersFilter === 'active'
                  ? 'لا توجد طلبات نشطة حالياً'
                  : 'لا توجد طلبات مكتملة بعد'}
              </p>
              <p className="text-[11.5px] opacity-60">
                {ordersFilter === 'active'
                  ? 'جميع طلباتك السابقة في قسم المكتملة.'
                  : 'بمجرد استلام طلباتك أو إغلاقها ستظهر هنا.'}
              </p>
            </div>
          ) : (
            visibleOrders.map((ord) => {
              const stage = Number(ord.stage ?? 1);
              const { isCancelled, isDelivered } = classifyOrderFlags(ord);
              const isPartialDelivery = Boolean(
                ord.is_partial_delivery ||
                ord.delivery_status === 'partial_delivery' ||
                (Array.isArray(ord.items) && ord.items.some((it) => Number(it.returned_quantity || 0) > 0))
              );
              const isExpanded = Boolean(expandedOrderIds[String(ord.order_id)]);
              const itemsCount = Array.isArray(ord.items)
                ? ord.items.reduce((acc, it) => acc + Number(it.qty || 1), 0)
                : 0;

              const deliveryStageSub =
                ord.delivery_status === 'picked_up'
                  ? 'موظف التوصيل في الطريق إليك الآن'
                  : ord.delivery_status === 'on_hold'
                  ? 'تم تأجيل التسليم مؤقتاً — يمكنك التواصل مع السائق'
                  : ord.delivery_status === 'assigned'
                  ? 'بانتظار تأكيد استلام موظف التوصيل من المخزن'
                  : 'تم تسليم الطلبية لجهة التوصيل';

              const timelineSteps = [
                {
                  key: 1,
                  label: 'تم تأكيد الطلب',
                  sub: 'تم استلام طلبك بنجاح في المتجر',
                  done: !isCancelled && stage >= 1,
                  current: !isCancelled && stage === 1,
                },
                {
                  key: 2,
                  label: 'يتم التجهيز',
                  sub: ord.status === 'prepared' ? 'اكتمل تجهيز وتغليف منتجاتك' : 'فريق المخزن يقوم بتجهيز طلبك',
                  done: !isCancelled && stage >= 2,
                  current: !isCancelled && stage === 2,
                },
                {
                  key: 3,
                  label: 'تم إسنادها للتوصيل',
                  sub: deliveryStageSub,
                  done: !isCancelled && stage >= 3,
                  current: !isCancelled && stage >= 3 && !isDelivered,
                },
                isCancelled
                  ? {
                      key: 4,
                      label: 'تم إلغاء الطلب',
                      sub: 'تم إلغاء هذه الطلبية',
                      done: true,
                      current: true,
                      isCancelNode: true,
                    }
                  : {
                      key: 4,
                      label: isPartialDelivery ? 'تم التوصيل (تسليم جزئي)' : 'تم التوصيل',
                      sub: isPartialDelivery
                        ? 'تم تسليم المنتجات المختارة وإرجاع الباقي'
                        : 'اكتمل تسليم طلبك بنجاح',
                      done: isDelivered,
                      current: isDelivered,
                    },
              ];

              const driver = !isDelivered && !isCancelled && ord.delivery_driver && ord.delivery_driver.name ? ord.delivery_driver : null;
              const driverPhone = driver?.phone || '';
              const driverWaDigits = driverPhone ? normalizeLibyanWhatsapp(driverPhone) : '';
              const driverWaUrl = driverWaDigits
                ? `https://wa.me/${driverWaDigits}?text=${encodeURIComponent(
                    `مرحباً ${driver.name}، أتواصل معك بخصوص طلبي رقم #${ord.order_id} من ${config.initial.storeName}`
                  )}`
                : '';
              const inquiryWaUrl = storeWhatsappNumber
                ? `https://wa.me/${storeWhatsappNumber}?text=${encodeURIComponent(
                    `مرحباً ${config.initial.storeName}، أستفسر عن حالة طلبي رقم #${ord.order_id}`
                  )}`
                : '';

              return (
                <div
                  key={ord.order_id}
                  data-testid={`my-order-card-${ord.order_id}`}
                  className="rounded-2xl overflow-hidden transition-all shadow-xs"
                  style={{ backgroundColor: cardSurfaceBg, border: `1px solid ${cardBorderClr}` }}
                >
                  {/* العرض المختصر النظيف للطلبية — في المكتملة يظهر زر «استرجاع / استبدال» بدل السعر وأيقونة التفاصيل */}
                  <div
                    role="button"
                    tabIndex={0}
                    data-testid={`toggle-order-details-${ord.order_id}`}
                    aria-label={isExpanded ? 'إخفاء تفاصيل الطلبية' : 'عرض تفاصيل الطلبية'}
                    aria-expanded={isExpanded}
                    onClick={() => toggleOrderDetails(ord.order_id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        toggleOrderDetails(ord.order_id);
                      }
                    }}
                    className="w-full p-3.5 text-right flex items-center justify-between gap-2.5 cursor-pointer transition-colors hover:opacity-95"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[13.5px] font-extrabold font-mono" dir="ltr">
                          #{ord.order_id}
                        </span>
                        {ord.order_kind && ord.order_kind !== 'normal' && (
                          <span
                            className="text-[10px] font-extrabold px-2 py-0.5 rounded-full border leading-tight"
                            style={
                              ord.order_kind === 'return'
                                ? { backgroundColor: '#FFF1F2', color: '#BE123C', borderColor: '#FECDD3' }
                                : { backgroundColor: '#F0F9FF', color: '#0369A1', borderColor: '#BAE6FD' }
                            }
                          >
                            {ord.order_kind === 'mixed' ? 'استبدال وإرجاع' : ord.order_kind === 'exchange' ? 'استبدال' : 'استرجاع'}
                          </span>
                        )}
                        <span
                          data-testid={`my-order-status-${ord.order_id}`}
                          className="text-[10.5px] font-bold px-2.5 py-0.5 rounded-full border leading-tight"
                          style={getOrderStatusBadgeStyle(ord)}
                        >
                          {ord.status_label || 'تم استلام الطلب'}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 text-[11px] opacity-60 font-medium">
                        {ord.created_at && <span>{formatOrderDate(ord.created_at)}</span>}
                        {itemsCount > 0 && (
                          <>
                            <span>•</span>
                            <span>{itemsCount} {itemsCount === 1 ? 'قطعة' : 'قطع'}</span>
                          </>
                        )}
                      </div>
                    </div>

                    {isDelivered && (ord.order_kind || 'normal') === 'normal' ? (
                      <button
                        type="button"
                        data-testid={`open-return-exchange-${ord.order_id}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          openReturnExchangeModal(ord);
                        }}
                        className="px-3 h-8 rounded-xl text-[11px] font-extrabold border transition active:scale-95 shrink-0 cursor-pointer"
                        style={{
                          color: primary,
                          borderColor: `${primary}45`,
                          backgroundColor: `${primary}12`,
                        }}
                      >
                        استرجاع / استبدال
                      </button>
                    ) : (
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[12.5px] font-extrabold font-mono" dir="ltr" style={{ color: primary }}>
                          {fmt(ord.total_price)}
                        </span>
                        <span
                          className="w-7 h-7 rounded-full flex items-center justify-center border transition-transform"
                          style={{
                            borderColor: cardBorderClr,
                            backgroundColor: storeBgIsDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.03)',
                          }}
                        >
                          <ChevronDown
                            className={`w-4 h-4 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`}
                          />
                        </span>
                      </div>
                    )}
                  </div>

                  {/* تفاصيل الطلبية عند الفتح (المراحل الـ 4 + السائق + المنتجات + التواصل) */}
                  {isExpanded && (
                    <div
                      data-testid={`my-order-details-${ord.order_id}`}
                      className="px-3.5 pb-3.5 pt-3 border-t space-y-3 animate-in fade-in duration-150"
                      style={{ borderColor: cardBorderClr }}
                    >
                      {/* المراحل الـ 4 بتسلسل بصري نظيف */}
                      <div
                        data-testid={`my-order-timeline-${ord.order_id}`}
                        className="rounded-xl p-3 border space-y-2.5"
                        style={{
                          backgroundColor: storeBgIsDark ? 'rgba(255,255,255,0.03)' : 'rgba(15,23,42,0.02)',
                          borderColor: cardBorderClr,
                        }}
                      >
                        {timelineSteps.map((st, idx) => {
                          const isLast = idx === timelineSteps.length - 1;
                          const nodeColor = st.isCancelNode
                            ? '#E11D48'
                            : st.done
                            ? (isDelivered ? '#10B981' : primary)
                            : cardBorderClr;
                          return (
                            <div key={st.key} className="flex items-start gap-2.5 relative">
                              <div className="flex flex-col items-center shrink-0">
                                <div
                                  className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black transition-all"
                                  style={
                                    st.done
                                      ? { backgroundColor: nodeColor, color: '#FFFFFF' }
                                      : {
                                          backgroundColor: 'transparent',
                                          border: `1.5px solid ${cardBorderClr}`,
                                          color: unifiedTextColor,
                                          opacity: 0.45,
                                        }
                                  }
                                >
                                  {st.isCancelNode ? (
                                    <X className="w-3 h-3" />
                                  ) : st.done ? (
                                    <Check className="w-3 h-3" />
                                  ) : (
                                    idx + 1
                                  )}
                                </div>
                                {!isLast && (
                                  <div
                                    className="w-[1.5px] h-5 my-0.5 rounded-full"
                                    style={{
                                      backgroundColor:
                                        !isCancelled && timelineSteps[idx + 1]?.done ? nodeColor : cardBorderClr,
                                      opacity: !isCancelled && timelineSteps[idx + 1]?.done ? 0.8 : 0.45,
                                    }}
                                  />
                                )}
                              </div>
                              <div className="min-w-0 pt-0.5 pb-0.5">
                                <p
                                  className="text-[11.5px] font-extrabold leading-tight"
                                  style={{
                                    color: st.isCancelNode
                                      ? '#E11D48'
                                      : st.done
                                      ? unifiedTextColor
                                      : unifiedTextColor,
                                    opacity: st.done ? 1 : 0.42,
                                  }}
                                >
                                  {st.label}
                                </p>
                                {(st.current || st.done) && (
                                  <p className="text-[10.5px] opacity-60 mt-0.5 leading-snug">
                                    {st.sub}
                                  </p>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* بطاقة موظف التوصيل الخاص مع إمكانية الاتصال أو واتساب (مع الكود) أو رسالة */}
                      {!isCancelled && driver && (
                        <div
                          data-testid={`my-order-driver-card-${ord.order_id}`}
                          className="rounded-xl p-2.5 space-y-2 border"
                          style={{
                            backgroundColor: storeBgIsDark ? 'rgba(255,255,255,0.04)' : 'rgba(15,23,42,0.03)',
                            borderColor: cardBorderClr,
                          }}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2 min-w-0">
                              <div
                                className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
                                style={{ backgroundColor: `${primary}18`, color: primary }}
                              >
                                <Truck className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <p className="text-[10px] opacity-60 font-bold leading-tight">موظف التوصيل الخاص</p>
                                <p className="text-[12px] font-extrabold truncate">{driver.name}</p>
                              </div>
                            </div>
                            {driverPhone && (
                              <span className="text-[11px] font-mono font-bold opacity-80 shrink-0" dir="ltr">
                                {driverPhone}
                              </span>
                            )}
                          </div>

                          {driverPhone && (
                            <div className="grid grid-cols-3 gap-1.5">
                              <a
                                href={`tel:${driverPhone}`}
                                data-testid={`my-order-driver-call-${ord.order_id}`}
                                className="h-8 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 border transition active:scale-95"
                                style={{
                                  backgroundColor: primary,
                                  borderColor: primary,
                                  color: '#FFFFFF',
                                }}
                              >
                                <Phone className="w-3 h-3" />
                                <span>اتصال</span>
                              </a>
                              {driverWaUrl && (
                                <a
                                  href={driverWaUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  data-testid={`my-order-driver-wa-${ord.order_id}`}
                                  onClick={() =>
                                    prepareWhatsappCodeFollowup({
                                      phone: driverWaDigits,
                                      code: String(ord.order_id),
                                      label: 'كود الطلبية للتوصيل',
                                    })
                                  }
                                  className="h-8 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 border transition active:scale-95"
                                  style={{
                                    borderColor: '#25D366',
                                    color: storeBgIsDark ? '#4ADE80' : '#15803D',
                                    backgroundColor: storeBgIsDark ? 'rgba(37, 211, 102, 0.14)' : 'rgba(37, 211, 102, 0.08)',
                                  }}
                                >
                                  <AuthenticSocialIcon id="soc-wa" className="w-3 h-3" />
                                  <span>واتساب</span>
                                </a>
                              )}
                              <a
                                href={`sms:${driverPhone}`}
                                data-testid={`my-order-driver-sms-${ord.order_id}`}
                                className="h-8 rounded-lg text-[11px] font-bold flex items-center justify-center gap-1 border transition active:scale-95"
                                style={{
                                  borderColor: cardBorderClr,
                                  color: unifiedTextColor,
                                  backgroundColor: storeBgIsDark ? 'rgba(255,255,255,0.06)' : '#FFFFFF',
                                }}
                              >
                                <MessageCircle className="w-3 h-3" />
                                <span>رسالة</span>
                              </a>
                            </div>
                          )}
                        </div>
                      )}

                      {/* تنبيه توضيحي عند التسليم الجزئي */}
                      {isPartialDelivery && !isCancelled && (
                        <div
                          data-testid={`my-order-partial-banner-${ord.order_id}`}
                          className="text-[11px] font-bold px-2.5 py-2 rounded-xl border"
                          style={
                            storeBgIsDark
                              ? { backgroundColor: 'rgba(20, 184, 166, 0.14)', color: '#5EEAD4', borderColor: 'rgba(20, 184, 166, 0.35)' }
                              : { backgroundColor: '#F0FDFA', color: '#0F766E', borderColor: '#99F6E4' }
                          }
                        >
                          تم التوصيل بنجاح (تسليم جزئي) — موضح أدناه المنتجات التي تم استلامها والمنتجات المرتجعة مع الإجمالي المحدّث.
                        </div>
                      )}

                      {ord.tracking_number && (
                        <div
                          className="flex items-center justify-between text-[11px] px-2.5 py-1.5 rounded-xl"
                          style={{ backgroundColor: storeBgIsDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.03)' }}
                        >
                          <span className="opacity-65">رقم التتبع:</span>
                          <span className="font-mono font-bold" dir="ltr">{ord.tracking_number}</span>
                        </div>
                      )}

                      {/* قائمة منتجات الطلبية كاملة */}
                      {Array.isArray(ord.items) && ord.items.length > 0 && (
                        <div className="pt-2 border-t space-y-1.5" style={{ borderColor: cardBorderClr }}>
                          <p className="text-[10.5px] font-bold opacity-55">المنتجات</p>
                          {ord.items.map((it, idx) => {
                            const dQty = it.delivered_quantity;
                            const rQty = Number(it.returned_quantity || 0);
                            const hasItemPartialInfo = isPartialDelivery && dQty != null;
                            const fullyReturned = hasItemPartialInfo && Number(dQty) === 0;
                            return (
                              <div key={idx} className="flex items-center justify-between gap-2 text-[11.5px]">
                                <span className={`truncate ${fullyReturned ? 'line-through opacity-50' : 'opacity-85'}`}>
                                  {it.name}
                                  {(it.colorName || it.sizeName) && (
                                    <span className="opacity-55 text-[10.5px]">
                                      {' '}({[it.colorName, it.sizeName].filter(Boolean).join(' / ')})
                                    </span>
                                  )}
                                </span>
                                <div className="flex items-center gap-1 shrink-0">
                                  {hasItemPartialInfo ? (
                                    <>
                                      {Number(dQty) > 0 && (
                                        <span
                                          className="text-[10px] font-bold px-1.5 py-0.5 rounded-md"
                                          style={
                                            storeBgIsDark
                                              ? { backgroundColor: 'rgba(16, 185, 129, 0.18)', color: '#6EE7B7' }
                                              : { backgroundColor: '#ECFDF5', color: '#047857' }
                                          }
                                        >
                                          تم استلام {dQty}
                                        </span>
                                      )}
                                      {rQty > 0 && (
                                        <span
                                          className="text-[10px] font-bold px-1.5 py-0.5 rounded-md"
                                          style={
                                            storeBgIsDark
                                              ? { backgroundColor: 'rgba(244, 63, 94, 0.18)', color: '#FDA4AF' }
                                              : { backgroundColor: '#FFF1F2', color: '#BE123C' }
                                          }
                                        >
                                          مرتجع {rQty}
                                        </span>
                                      )}
                                    </>
                                  ) : (
                                    <span className="font-mono font-bold opacity-70" dir="ltr">×{it.qty}</span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      <div
                        className="pt-2 border-t flex items-center justify-between gap-2 text-[12px]"
                        style={{ borderColor: cardBorderClr }}
                      >
                        <span className="opacity-65 truncate">{ord.destination || 'توصيل'}</span>
                        <span className="font-extrabold shrink-0" style={{ color: primary }}>
                          {fmt(ord.total_price)}
                        </span>
                      </div>

                      {inquiryWaUrl && (
                        <a
                          href={inquiryWaUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          data-testid={`my-order-inquiry-wa-${ord.order_id}`}
                          onClick={() =>
                            prepareWhatsappCodeFollowup({
                              phone: storeWhatsappNumber,
                              code: String(ord.order_id),
                              label: 'كود الطلبية',
                            })
                          }
                          className="w-full h-9 rounded-xl text-[11.5px] font-bold flex items-center justify-center gap-1.5 border cursor-pointer"
                          style={{
                            borderColor: '#25D366',
                            color: storeBgIsDark ? '#4ADE80' : '#15803D',
                            backgroundColor: storeBgIsDark ? 'rgba(37, 211, 102, 0.12)' : 'rgba(37, 211, 102, 0.07)',
                          }}
                        >
                          <AuthenticSocialIcon id="soc-wa" className="w-3.5 h-3.5" />
                          <span>استفسار عبر واتساب</span>
                        </a>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* ===== نافذة طلب الاسترجاع / الاستبدال (بأقل خطوات + دعم الجمع بينهما + فرق السعر والتوصيل) ===== */}
        {returnExchangeModal?.order && (() => {
          const modalOrd = returnExchangeModal.order;
          const modalItems = Array.isArray(modalOrd.items) ? modalOrd.items : [];
          const deliveryFeeVal = Number(modalOrd.delivery_fee || config?.shipping?.defaultFee || 0);

          let returnedTotal = 0;
          let replacementTotal = 0;
          let exCount = 0;
          let rtCount = 0;

          modalItems.forEach((it, idx) => {
            const key = String(it.id ?? `${it.variant_id || idx}-${idx}`);
            const plan = returnExchangeModal.itemPlans?.[key];
            if (!plan || plan.action === 'keep') return;
            const qty = Math.max(1, it.delivered_quantity != null ? Number(it.delivered_quantity) : Number(it.qty || 1));
            const oldPrice = Number(it.unit_price ?? it.price ?? 0);
            returnedTotal += oldPrice * qty;
            if (plan.action === 'return') {
              rtCount += 1;
            } else if (plan.action === 'exchange') {
              exCount += 1;
              const chosenProd = allReplacementProducts.find((p) =>
                p.choices.some((c) => Number(c.variant_id) === Number(plan.targetVariantId))
              );
              const chosenVar = chosenProd?.choices?.find((c) => Number(c.variant_id) === Number(plan.targetVariantId));
              const newPrice = chosenVar ? Number(chosenVar.price) : oldPrice;
              replacementTotal += newPrice * qty;
            }
          });

          const hasAny = exCount > 0 || rtCount > 0;
          const netAmount = hasAny ? (replacementTotal - returnedTotal + deliveryFeeVal) : 0;

          const updatePlan = (key, patch) => {
            setReturnExchangeModal((prev) =>
              prev
                ? {
                    ...prev,
                    error: '',
                    itemPlans: {
                      ...prev.itemPlans,
                      [key]: { ...prev.itemPlans[key], ...patch },
                    },
                  }
                : prev
            );
          };

          const selectTargetProduct = (key, prodObj) => {
            if (!prodObj) return;
            const choices = prodObj.choices || [];
            const inStock = choices.filter((c) => c.stock > 0);
            const pool = inStock.length > 0 ? inStock : choices;
            const firstChoice = pool[0];
            setReturnExchangeModal((prev) =>
              prev
                ? {
                    ...prev,
                    browsingItemKey: null,
                    browseSearch: '',
                    error: '',
                    itemPlans: {
                      ...prev.itemPlans,
                      [key]: {
                        ...prev.itemPlans[key],
                        targetProductId: prodObj.id,
                        selectedColor: firstChoice?.colorName || '',
                        targetVariantId: firstChoice ? firstChoice.variant_id : null,
                      },
                    },
                  }
                : prev
            );
          };

          const browsingKey = returnExchangeModal.browsingItemKey;
          const browsingItem = browsingKey
            ? modalItems.find((it, idx) => String(it.id ?? `${it.variant_id || idx}-${idx}`) === browsingKey)
            : null;
          const browsingOrigPrice = browsingItem ? Number(browsingItem.unit_price ?? browsingItem.price ?? 0) : 0;
          const browseQuery = (returnExchangeModal.browseSearch || '').trim().toLowerCase();
          const filteredCatalog = allReplacementProducts.filter(
            (p) => !browseQuery || (p.name || '').toLowerCase().includes(browseQuery)
          );

          return (
            <div
              data-testid="storefront-return-exchange-sheet"
              className="fixed inset-0 z-[130] bg-black/55 backdrop-blur-[2px] flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150"
              onClick={() => !returnExchangeModal.submitting && setReturnExchangeModal(null)}
            >
              <div
                dir="rtl"
                className="w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-2xl border overflow-hidden flex flex-col max-h-[90vh] animate-in slide-in-from-bottom-4 duration-200"
                style={{ backgroundColor: cardSurfaceBg, borderColor: cardBorderClr, color: unifiedTextColor }}
                onClick={(e) => e.stopPropagation()}
              >
                {browsingKey && browsingItem ? (
                  /* ===== وضع اختيار بديل من المتجر (شبكة منتجات المتجر بالصور وشارات فرق السعر) ===== */
                  <div data-testid="re-store-browser" className="flex flex-col max-h-[90vh]">
                    <div
                      className="px-4 py-3 flex items-center justify-between gap-2 text-white shrink-0"
                      style={{ backgroundColor: primary }}
                    >
                      <div className="min-w-0">
                        <p className="text-[11px] font-bold opacity-85 truncate">
                          اختيار بديل لـ {browsingItem.name || 'المنتج'} ({fmt(browsingOrigPrice)})
                        </p>
                        <p className="text-xs font-extrabold truncate">اضغط على أي منتج لاختياره كبديل</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setReturnExchangeModal((prev) => prev ? { ...prev, browsingItemKey: null, browseSearch: '' } : prev)}
                        className="px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-[11px] font-bold shrink-0 cursor-pointer"
                      >
                        رجوع
                      </button>
                    </div>

                    <div className="p-3 border-b shrink-0" style={{ borderColor: cardBorderClr }}>
                      <input
                        type="text"
                        value={returnExchangeModal.browseSearch || ''}
                        onChange={(e) =>
                          setReturnExchangeModal((prev) => prev ? { ...prev, browseSearch: e.target.value } : prev)
                        }
                        placeholder="ابحث باسم المنتج في المتجر..."
                        className="w-full px-3 py-2 rounded-xl border text-xs outline-none"
                        style={{
                          borderColor: cardBorderClr,
                          backgroundColor: storeBgIsDark ? 'rgba(255,255,255,0.06)' : '#F8FAFC',
                          color: unifiedTextColor,
                        }}
                      />
                    </div>

                    <div className="p-3 overflow-y-auto grid grid-cols-2 gap-2.5 content-start flex-1">
                      {filteredCatalog.length === 0 ? (
                        <p className="col-span-2 text-center text-xs opacity-60 py-8">لا توجد منتجات مطابقة للبحث</p>
                      ) : (
                        filteredCatalog.map((p) => {
                          const diff = Number(p.price) - browsingOrigPrice;
                          const isCurrent = Number(returnExchangeModal.itemPlans?.[browsingKey]?.targetProductId) === Number(p.id);
                          return (
                            <button
                              key={p.id}
                              type="button"
                              data-testid={`re-pick-product-${p.id}`}
                              onClick={() => selectTargetProduct(browsingKey, p)}
                              className="rounded-2xl border overflow-hidden text-right transition active:scale-[0.98] cursor-pointer flex flex-col"
                              style={{
                                borderColor: isCurrent ? primary : cardBorderClr,
                                backgroundColor: storeBgIsDark ? 'rgba(255,255,255,0.04)' : '#FFFFFF',
                              }}
                            >
                              <div className="relative aspect-square w-full bg-slate-100/80 flex items-center justify-center overflow-hidden">
                                {p.image ? (
                                  <img src={mediaUrl(p.image)} alt={p.name} className="w-full h-full object-cover" />
                                ) : (
                                  <Package className="w-8 h-8 opacity-30" />
                                )}
                                <span
                                  className="absolute top-1.5 left-1.5 text-[10px] font-mono font-extrabold px-2 py-0.5 rounded-full text-white shadow-xs"
                                  style={{
                                    backgroundColor: diff > 0 ? '#059669' : diff < 0 ? '#D97706' : '#334155',
                                  }}
                                  dir="ltr"
                                >
                                  {diff > 0 ? `+${diff}` : diff < 0 ? `${diff}` : 'نفس السعر'}
                                </span>
                              </div>
                              <div className="p-2.5 space-y-0.5">
                                <p className="text-[11.5px] font-extrabold truncate">{p.name}</p>
                                <p className="text-[11px] font-mono font-bold" style={{ color: primary }} dir="ltr">
                                  {fmt(p.price)}
                                </p>
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                ) : (
                  /* ===== الشاشة الرئيسية للاسترجاع والاستبدال (ألوان ومقاسات مباشرة + زر اختيار بديل من المتجر) ===== */
                  <>
                    <div className="px-4 py-3 border-b flex items-center justify-between gap-2 shrink-0" style={{ borderColor: cardBorderClr }}>
                      <div>
                        <h3 className="text-[13.5px] font-extrabold">
                          استرجاع / استبدال — <span className="font-mono" dir="ltr">#{modalOrd.order_id}</span>
                        </h3>
                        <p className="text-[11px] opacity-60 mt-0.5">
                          غيّر اللون أو المقاس مباشرة أو اختر منتجاً بديلاً من المتجر
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => !returnExchangeModal.submitting && setReturnExchangeModal(null)}
                        className="w-7 h-7 rounded-full flex items-center justify-center opacity-60 hover:opacity-100 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="p-3.5 overflow-y-auto space-y-3">
                      {modalItems.map((it, idx) => {
                        const key = String(it.id ?? `${it.variant_id || idx}-${idx}`);
                        const plan = returnExchangeModal.itemPlans?.[key] || { action: 'keep' };
                        const activeProd =
                          allReplacementProducts.find((p) => Number(p.id) === Number(plan.targetProductId)) ||
                          allReplacementProducts.find((p) => Number(p.id) === Number(it.product_id)) ||
                          allReplacementProducts[0];
                        const origProd = allReplacementProducts.find((p) => Number(p.id) === Number(plan.origProductId || it.product_id));
                        const isDifferentProduct = Boolean(
                          activeProd && plan.origProductId && Number(activeProd.id) !== Number(plan.origProductId)
                        );
                        const choices = activeProd?.choices || [];

                        // تجميع الألوان الفريدة للمنتج النشط
                        const uniqueColors = [];
                        const seenColorNames = new Set();
                        choices.forEach((ch) => {
                          if (!ch.colorName || seenColorNames.has(ch.colorName)) return;
                          seenColorNames.add(ch.colorName);
                          uniqueColors.push({ name: ch.colorName, hex: ch.colorHex, image: ch.image });
                        });

                        const currentColorName = plan.selectedColor || uniqueColors[0]?.name || '';
                        const sizeChoices = uniqueColors.length > 0
                          ? choices.filter((ch) => ch.colorName === currentColorName && ch.sizeName)
                          : choices.filter((ch) => ch.sizeName || ch.optionSummary);

                        const handleColorPick = (cName) => {
                          const matching = choices.filter((ch) => ch.colorName === cName);
                          const firstAvail = matching.find((ch) => ch.stock > 0) || matching[0];
                          updatePlan(key, {
                            selectedColor: cName,
                            targetVariantId: firstAvail ? firstAvail.variant_id : plan.targetVariantId,
                          });
                        };

                        return (
                          <div
                            key={key}
                            className="rounded-xl border p-3 space-y-2.5"
                            style={{
                              borderColor: plan.action !== 'keep' ? primary : cardBorderClr,
                              backgroundColor: storeBgIsDark ? 'rgba(255,255,255,0.03)' : '#FFFFFF',
                            }}
                          >
                            <div className="flex items-center gap-2.5">
                              {it.image && (
                                <img
                                  src={mediaUrl(it.image)}
                                  alt={it.name || 'منتج'}
                                  className="w-10 h-10 rounded-lg object-cover border shrink-0"
                                  style={{ borderColor: cardBorderClr }}
                                />
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="text-xs font-extrabold truncate">{it.name || 'منتج'}</p>
                                <p className="text-[11px] opacity-60">
                                  {[it.colorName, it.sizeName ? `مقاس ${it.sizeName}` : null].filter(Boolean).join(' • ') || '—'}
                                  {' • '}
                                  <span className="font-mono font-bold" dir="ltr">{fmt(it.unit_price ?? it.price ?? 0)}</span>
                                </p>
                              </div>
                            </div>

                            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100/80 text-[11px] font-bold">
                              {[
                                { k: 'keep', l: 'إبقاء' },
                                { k: 'exchange', l: 'استبدال' },
                                { k: 'return', l: 'إرجاع' },
                              ].map((opt) => (
                                <button
                                  key={opt.k}
                                  type="button"
                                  data-testid={`re-item-${key}-${opt.k}`}
                                  onClick={() => updatePlan(key, { action: opt.k })}
                                  className="py-1.5 rounded-lg transition cursor-pointer"
                                  style={
                                    plan.action === opt.k
                                      ? {
                                          backgroundColor: opt.k === 'return' ? '#DC2626' : opt.k === 'exchange' ? primary : '#FFFFFF',
                                          color: opt.k === 'keep' ? '#0F172A' : '#FFFFFF',
                                        }
                                      : { color: '#64748B' }
                                  }
                                >
                                  {opt.l}
                                </button>
                              ))}
                            </div>

                            {plan.action === 'exchange' && (
                              <div className="space-y-2.5 pt-1">
                                {isDifferentProduct && activeProd && (
                                  <div
                                    className="rounded-xl border p-2 flex items-center justify-between gap-2"
                                    style={{ backgroundColor: '#F0F9FF', borderColor: '#BAE6FD', color: '#0C4A6E' }}
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      {activeProd.image && (
                                        <img src={mediaUrl(activeProd.image)} alt={activeProd.name} className="w-8 h-8 rounded-lg object-cover shrink-0" />
                                      )}
                                      <div className="min-w-0">
                                        <p className="text-[11px] font-extrabold truncate">البديل: {activeProd.name}</p>
                                        <p className="text-[10px] font-mono font-bold" dir="ltr">{fmt(activeProd.price)}</p>
                                      </div>
                                    </div>
                                    {origProd && (
                                      <button
                                        type="button"
                                        onClick={() => selectTargetProduct(key, origProd)}
                                        className="text-[10.5px] font-bold underline shrink-0 cursor-pointer"
                                      >
                                        نفس المنتج
                                      </button>
                                    )}
                                  </div>
                                )}

                                {/* صور الألوان الحقيقية مباشرة */}
                                {uniqueColors.length > 0 && (
                                  <div className="space-y-1.5">
                                    <p className="text-[11px] font-bold opacity-65">
                                      اللون: <span className="opacity-100">{currentColorName}</span>
                                    </p>
                                    <div className="flex flex-wrap gap-2">
                                      {uniqueColors.map((c) => {
                                        const isSel = currentColorName === c.name;
                                        return (
                                          <button
                                            key={c.name}
                                            type="button"
                                            data-testid={`re-color-${key}-${c.name}`}
                                            onClick={() => handleColorPick(c.name)}
                                            className="flex flex-col items-center gap-1 cursor-pointer transition"
                                          >
                                            <div
                                              className="relative w-12 h-12 rounded-xl overflow-hidden border-2 flex items-center justify-center shrink-0"
                                              style={{
                                                borderColor: isSel ? primary : cardBorderClr,
                                                backgroundColor: c.hex || (storeBgIsDark ? 'rgba(255,255,255,0.06)' : '#F1F5F9'),
                                              }}
                                            >
                                              {c.image ? (
                                                <img
                                                  src={mediaUrl(c.image)}
                                                  alt={c.name}
                                                  className="w-full h-full object-cover"
                                                />
                                              ) : c.hex ? (
                                                <span className="w-6 h-6 rounded-full border border-white/60 shadow-xs" style={{ backgroundColor: c.hex }} />
                                              ) : (
                                                <span className="text-[10px] font-bold opacity-70">{c.name.slice(0, 2)}</span>
                                              )}
                                              {isSel && (
                                                <span
                                                  className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full text-white flex items-center justify-center shadow-xs"
                                                  style={{ backgroundColor: primary }}
                                                >
                                                  <Check className="w-2.5 h-2.5" />
                                                </span>
                                              )}
                                            </div>
                                            <span
                                              className="text-[10px] font-bold max-w-[54px] truncate"
                                              style={{ color: isSel ? primary : unifiedTextColor, opacity: isSel ? 1 : 0.7 }}
                                            >
                                              {c.name}
                                            </span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}

                                {/* المقاسات / الخيارات المتوفرة مباشرة */}
                                {sizeChoices.length > 0 && (
                                  <div className="space-y-1.5">
                                    <p className="text-[11px] font-bold opacity-65">المقاس:</p>
                                    <div className="flex flex-wrap gap-1.5">
                                      {sizeChoices.map((ch) => {
                                        const out = ch.stock <= 0;
                                        const isSel = Number(plan.targetVariantId) === Number(ch.variant_id);
                                        return (
                                          <button
                                            key={ch.variant_id}
                                            type="button"
                                            data-testid={`re-variant-${key}-${ch.variant_id}`}
                                            disabled={out}
                                            onClick={() => updatePlan(key, { targetVariantId: ch.variant_id })}
                                            className={`min-w-[40px] h-8 px-2.5 rounded-lg text-[11px] font-mono font-bold border transition ${
                                              out ? 'opacity-35 line-through cursor-not-allowed' : 'cursor-pointer'
                                            }`}
                                            style={
                                              isSel && !out
                                                ? { backgroundColor: primary, color: '#FFFFFF', borderColor: primary }
                                                : { borderColor: cardBorderClr }
                                            }
                                          >
                                            {ch.sizeName || ch.optionSummary || `#${ch.variant_id}`}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  </div>
                                )}

                                {/* زر واحد على طول السطر يفتح الواجهة الرئيسية للمتجر (4 منتجات لكل كاتالوج) في وضع الاستبدال */}
                                {allReplacementProducts.length > 0 && (
                                  <button
                                    type="button"
                                    data-testid={`re-browse-store-${key}`}
                                    onClick={() => {
                                      setExchangeBrowseCtx({
                                        itemKey: key,
                                        origItemName: it.name || 'المنتج',
                                        origPrice: Number(it.unit_price ?? it.price ?? 0),
                                      });
                                      setQuery('');
                                      setView('home');
                                    }}
                                    className="w-full h-9 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 transition active:scale-[0.98] cursor-pointer"
                                    style={{
                                      color: primary,
                                      borderColor: `${primary}35`,
                                      backgroundColor: `${primary}0D`,
                                    }}
                                  >
                                    <span>{isDifferentProduct ? 'تغيير المنتج البديل من المتجر' : 'اختيار بديل من المتجر'}</span>
                                    <span>‹</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}

                  {/* ملاحظة سعر التوصيل الواضحة */}
                  <div
                    data-testid="re-delivery-fee-notice"
                    className="rounded-xl border px-3 py-2 text-[11px] font-semibold"
                    style={{ backgroundColor: '#FFFBEB', borderColor: '#FDE68A', color: '#92400E' }}
                  >
                    ملاحظة: يُحسب سعر التوصيل مرة أخرى ({fmt(deliveryFeeVal)}) على طلبات الاستبدال أو الإرجاع.
                  </div>

                  {/* ملخص فرق السعر المباشر */}
                  <div
                    data-testid="re-price-summary"
                    className="rounded-xl border p-3 space-y-1 text-xs"
                    style={{
                      borderColor: !hasAny ? cardBorderClr : netAmount > 0 ? '#A7F3D0' : '#FECDD3',
                      backgroundColor: !hasAny ? 'transparent' : netAmount > 0 ? '#ECFDF5' : '#FFF1F2',
                      color: !hasAny ? unifiedTextColor : netAmount > 0 ? '#065F46' : '#9F1239',
                    }}
                  >
                    {hasAny && (
                      <>
                        <div className="flex justify-between text-[11px]">
                          <span>قيمة القطع المرتجعة:</span>
                          <span className="font-mono font-bold" dir="ltr">-{fmt(returnedTotal)}</span>
                        </div>
                        {replacementTotal > 0 && (
                          <div className="flex justify-between text-[11px]">
                            <span>قيمة القطع البديلة:</span>
                            <span className="font-mono font-bold" dir="ltr">+{fmt(replacementTotal)}</span>
                          </div>
                        )}
                        <div className="flex justify-between text-[11px]">
                          <span>سعر التوصيل:</span>
                          <span className="font-mono font-bold" dir="ltr">+{fmt(deliveryFeeVal)}</span>
                        </div>
                      </>
                    )}
                    <div className="flex items-center justify-between font-extrabold pt-1">
                      <span>
                        {!hasAny
                          ? 'اختر قطعة للاستبدال أو الإرجاع'
                          : netAmount > 0
                          ? 'المبلغ المطلوب دفعه للسائق:'
                          : netAmount < 0
                          ? 'المبلغ المسترد لك من السائق:'
                          : 'استبدال متساوي:'}
                      </span>
                      <span className="font-mono text-sm" dir="ltr">
                        {!hasAny ? '—' : `${netAmount > 0 ? '+' : netAmount < 0 ? '-' : ''}${fmt(Math.abs(netAmount))}`}
                      </span>
                    </div>
                  </div>

                  {returnExchangeModal.error && (
                    <p className="text-[11px] font-bold text-red-600 text-center">{returnExchangeModal.error}</p>
                  )}

                  <button
                    type="button"
                    data-testid="re-submit-btn"
                    disabled={!hasAny || returnExchangeModal.submitting}
                    onClick={handleSubmitReturnExchange}
                    className="w-full h-10 rounded-xl text-white text-xs font-extrabold transition active:scale-[0.98] disabled:opacity-45 cursor-pointer"
                    style={{ backgroundColor: primary }}
                  >
                    {returnExchangeModal.submitting ? 'جاري إرسال الطلب...' : 'تأكيد وإرسال الطلب'}
                  </button>
                </div>
                  </>
                )}
              </div>
            </div>
          );
        })()}
      </div>
    );
  };

  // ================================================================ نافذة الشروط والسياسات العامة للمتجر
  const renderPoliciesModal = () =>
    policiesModalOpen && storePoliciesList.length > 0 && (
      <div
        data-testid="store-policies-modal"
        className="absolute inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4 animate-in fade-in duration-150"
        onClick={(e) => {
          e.stopPropagation();
          setPoliciesModalOpen(false);
        }}
      >
        <div
          dir="rtl"
          className="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl shadow-2xl border overflow-hidden flex flex-col max-h-[82%] animate-in slide-in-from-bottom-4 sm:zoom-in-95 duration-200"
          style={{
            backgroundColor: config.initial.storeBgColor,
            borderColor: cardBorderClr,
            color: unifiedTextColor,
          }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="sm:hidden flex justify-center pt-2.5 pb-0.5 shrink-0">
            <span className="w-10 h-1.5 rounded-full bg-current opacity-15" />
          </div>

          <div
            className="flex items-center justify-between gap-3 px-5 py-4 border-b shrink-0"
            style={{ borderColor: cardBorderClr }}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                style={{ backgroundColor: `${primary}16`, color: primary }}
              >
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div className="min-w-0 text-right">
                <h3 className="text-[15px] font-black leading-tight">الشروط والسياسات</h3>
                <p className="text-[11px] opacity-60 truncate mt-0.5">{config.initial.storeName}</p>
              </div>
            </div>

            <button
              type="button"
              aria-label="إغلاق الشروط والسياسات"
              data-testid="close-policies-modal-btn"
              onClick={() => setPoliciesModalOpen(false)}
              className="w-8 h-8 rounded-full flex items-center justify-center bg-black/[0.05] hover:bg-black/[0.1] transition cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 overflow-y-auto no-scrollbar space-y-2.5">
            {storePoliciesList.map((policy, idx) => (
              <div
                key={idx}
                className="flex items-start gap-3 p-3 rounded-2xl border text-right"
                style={{ borderColor: cardBorderClr, backgroundColor: cardSurfaceBg }}
              >
                <span
                  className="w-6 h-6 rounded-lg text-[11px] font-black flex items-center justify-center shrink-0 mt-0.5"
                  style={{ backgroundColor: `${primary}18`, color: primary }}
                >
                  {idx + 1}
                </span>
                <p className="text-[13px] leading-relaxed font-medium opacity-90 flex-1">
                  {policy}
                </p>
              </div>
            ))}
          </div>

          <div className="p-4 pt-2 border-t shrink-0" style={{ borderColor: cardBorderClr }}>
            <button
              type="button"
              onClick={() => setPoliciesModalOpen(false)}
              className="w-full h-11 rounded-full font-bold text-[13.5px] transition active:scale-[0.98] cursor-pointer"
              style={unifiedBtnStyle}
            >
              حسناً، فهمت
            </button>
          </div>
        </div>
      </div>
    );

  // ================================================================ القائمة الجانبية
  const renderMenu = () =>
    menuOpen && (
      <div className="absolute inset-0 z-50 flex" onClick={() => setMenuOpen(false)}>
        <div
          className="w-[78%] max-w-[300px] h-full shadow-2xl flex flex-col overflow-y-auto no-scrollbar"
          style={{ backgroundColor: config.initial.storeBgColor, color: unifiedTextColor }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between p-4 pt-[calc(1rem+var(--sf-top,0px))] border-b" style={{ borderColor: cardBorderClr }}>
            <div className="flex items-center gap-2.5 min-w-0">
              <StoreLogo config={config} size={34} />
              <span className="font-bold truncate">{config.initial.storeName}</span>
            </div>
            <button type="button" onClick={() => setMenuOpen(false)} className="w-8 h-8 rounded-full flex items-center justify-center bg-black/[0.04] cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
          <nav className="p-2 space-y-0.5">
            {[
              { icon: Home, label: 'الرئيسية', on: () => goHome() },
              { icon: Grid2x2, label: 'المنتجات', on: () => goHome('products') },
              {
                icon: Heart,
                label: 'مفضلاتي',
                badge: wishlistProducts.length,
                testId: 'menu-favorites-btn',
                on: () => { setMenuOpen(false); setView('favorites'); },
              },
              {
                icon: ClipboardList,
                label: 'طلباتي',
                badge: savedOrders.length,
                testId: 'menu-my-orders-btn',
                on: () => { setMenuOpen(false); setView('orders'); },
              },
              { icon: ShoppingCart, label: 'السلة', badge: cartCount, on: () => { setMenuOpen(false); setView('cart'); } },
              ...(storePoliciesList.length > 0
                ? [
                    {
                      icon: ShieldCheck,
                      label: 'الشروط والسياسات',
                      testId: 'menu-policies-btn',
                      on: () => {
                        setMenuOpen(false);
                        setPoliciesModalOpen(true);
                      },
                    },
                  ]
                : []),
              { icon: Phone, label: 'تواصل معنا', on: () => goHome('footer') },
            ].map((it) => (
              <button
                key={it.label}
                type="button"
                data-testid={it.testId}
                onClick={it.on}
                className="w-full h-11 px-3 rounded-xl flex items-center gap-3 text-[13.5px] font-semibold hover:bg-black/[0.04] cursor-pointer"
              >
                <it.icon className="w-4 h-4 opacity-60" />
                <span className="flex-1 text-right">{it.label}</span>
                {it.badge > 0 && (
                  <span className="min-w-5 h-5 px-1.5 rounded-full text-[11px] flex items-center justify-center" style={{ backgroundColor: primary, color: btnTextColor }}>{it.badge}</span>
                )}
              </button>
            ))}
          </nav>

          {catalogNames.length > 0 && (
            <div className="px-4 pt-3 pb-4 border-t mt-1" style={{ borderColor: cardBorderClr }}>
              <p className="text-[11px] font-bold opacity-50 mb-2">الكتالوجات</p>
              <div className="space-y-1">
                {catalogNames.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => openCollection({ type: 'catalog', title: cat, catalogName: cat })}
                    className="w-full h-9 px-2.5 rounded-lg flex items-center justify-between text-[13px] hover:bg-black/[0.04] cursor-pointer"
                  >
                    <span className="truncate">{cat}</span>
                    <ArrowLeft className="w-3.5 h-3.5 opacity-40" />
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="flex-1 bg-black/40 backdrop-blur-[1px]" />
      </div>
    );

  // ================================================================ العرض
  const showMainHeader =
    view !== 'checkout' &&
    view !== 'cart' &&
    view !== 'collection' &&
    view !== 'success' &&
    view !== 'favorites' &&
    view !== 'orders';
  const showSmartCartBar =
    cartCount > 0 &&
    !cartBarDismissed &&
    !menuOpen &&
    mode !== 'mock' &&
    view !== 'cart' &&
    view !== 'checkout' &&
    view !== 'success' &&
    view !== 'orders';

  return (
    <div
      dir="rtl"
      data-installed-app={isInstalledShopApp ? 'true' : undefined}
      className={`relative w-full h-full overflow-hidden ${mode === 'mock' ? 'pointer-events-none' : ''}`}
      style={{
        fontFamily,
        backgroundColor: config.initial.storeBgColor,
        color: unifiedTextColor,
        // مسافة علوية داخل التطبيق المثبّت (نتوء الآيفون + هامش مريح)
        ...(isInstalledShopApp ? { '--sf-top': 'calc(env(safe-area-inset-top, 0px) + 12px)' } : {}),
      }}
    >
      {showMainHeader && isOverlayHeader && !exchangeBrowseCtx && renderHeader()}
      <div
        ref={scrollRef}
        className={`w-full h-full overflow-y-auto overflow-x-hidden overscroll-contain no-scrollbar ${
          showSmartCartBar ? 'pb-24' : ''
        }`}
      >
        {exchangeBrowseCtx && ['home', 'collection', 'product'].includes(view) && (
          <div
            data-testid="exchange-browse-banner"
            dir="rtl"
            className="sticky top-0 z-40 px-4 pt-[calc(18px+var(--sf-top,0px))] pb-3.5 text-white shadow-md space-y-1.5"
            style={{ backgroundColor: primary }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="px-2 py-0.5 rounded-full bg-white/20 text-[10.5px] font-extrabold shrink-0">
                  وضع الاستبدال
                </span>
                <span className="text-xs font-extrabold truncate">
                  بديل لـ {exchangeBrowseCtx.origItemName} ({fmt(exchangeBrowseCtx.origPrice)})
                </span>
              </div>
              <button
                type="button"
                data-testid="exchange-browse-back-btn"
                onClick={() => {
                  setExchangeBrowseCtx(null);
                  setView('orders');
                }}
                className="px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-[11px] font-bold shrink-0 cursor-pointer"
              >
                رجوع للطلب
              </button>
            </div>
            <p className="text-[11px] opacity-90 leading-relaxed">
              {view === 'product'
                ? 'اختر اللون والمقاس ثم اضغط «اعتماد هذا المنتج كبديل» بالأسفل.'
                : 'الأخضر (+) يُرد لك • الأحمر (−) تدفع الفرق — اضغط على أي منتج لمعاينته واختياره.'}
            </p>
          </div>
        )}
        {showMainHeader && !isOverlayHeader && !exchangeBrowseCtx && renderHeader()}
        {view === 'home' && (
          <>
            {!query && !exchangeBrowseCtx && renderHero()}
            {renderProducts()}
            {!exchangeBrowseCtx && activeCatalog === 'all' && renderFooter()}
          </>
        )}
        {view === 'collection' && renderCollection()}
        {view === 'favorites' && renderFavorites()}
        {view === 'orders' && renderMyOrders()}
        {view === 'product' && renderProductDetails()}
        {view === 'cart' && renderCart()}
        {view === 'checkout' && renderCheckout()}
        {view === 'success' && renderSuccess()}
      </div>
      {isOnboardingStory && view !== 'success' && (
        <div
          dir="rtl"
          className="absolute top-2 inset-x-3 z-40 bg-[#0F172A]/95 text-white px-4 py-2.5 rounded-2xl shadow-xl border border-[#800000] flex items-center justify-between gap-2 animate-in fade-in duration-200"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-2 h-2 rounded-full bg-[#800000] animate-ping shrink-0" />
            <span className="text-xs font-bold leading-snug">
              {view === 'home'
                ? 'اضغط على المنتج اللي ضفته.'
                : view === 'product'
                ? 'اختار الكمية والمقاس أو اللون لو موجود.'
                : 'تمام. عبي بيانات الطلب واضغط إتمام الطلب.'}
            </span>
          </div>
          {view === 'home' && products.length > 0 && (
            <button
              type="button"
              onClick={() => openProduct(products[0])}
              className="px-2.5 py-1 rounded-lg bg-[#800000] text-white text-[11px] font-bold shrink-0 cursor-pointer"
            >
              افتح المنتج
            </button>
          )}
        </div>
      )}
      {/* زر واتساب عائم اختياري (يرتفع تلقائياً فوق شريط السلة السفلي عند ظهوره) */}
      {F.floatingWhatsapp && storeWhatsappNumber && !menuOpen && view !== 'checkout' && view !== 'cart' && view !== 'success' && (() => {
        const activeProductForWa =
          view === 'product'
            ? products.find((item) => String(item.id) === String(selectedProductId)) || null
            : null;
        const activeWarehouseCode = activeProductForWa
          ? String(activeProductForWa.code || activeProductForWa.sku || activeProductForWa.id || '').trim()
          : '';
        const floatingHref = activeProductForWa
          ? `https://wa.me/${storeWhatsappNumber}?text=${encodeURIComponent(
              `السلام عليكم ${config.initial.storeName}، أستفسر عن المنتج: ${activeProductForWa.name}` +
                (activeWarehouseCode ? `\nكود المنتج: ${activeWarehouseCode}` : '')
            )}`
          : `https://wa.me/${storeWhatsappNumber}`;
        return (
          <a
            data-testid="floating-whatsapp-btn"
            href={floatingHref}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="تواصل عبر واتساب"
            onClick={(e) => {
              e.stopPropagation();
              if (activeWarehouseCode) {
                prepareWhatsappCodeFollowup({
                  phone: storeWhatsappNumber,
                  code: activeWarehouseCode,
                  label: 'كود المنتج في المخزن',
                });
              }
            }}
            className={`absolute left-3.5 ${
              showSmartCartBar || waCodeFollowup ? 'bottom-[82px]' : 'bottom-4'
            } ${wide('md:left-6 md:bottom-6 md:w-14 md:h-14')} z-30 w-12 h-12 rounded-full bg-[#25D366] text-white shadow-lg shadow-emerald-950/25 flex items-center justify-center hover:scale-105 active:scale-95 transition-all duration-200 cursor-pointer`}
          >
            <WhatsAppOfficialIcon className="w-6 h-6" color="#FFFFFF" />
          </a>
        );
      })()}

      {/* شريط إرسال الكود كرسالة ثانية مستقلة على واتساب (كود المنتج في المخزن أو كود الطلبية) */}
      {waCodeFollowup && (
        <div
          data-testid="wa-code-followup-bar"
          onClick={(e) => e.stopPropagation()}
          className={`absolute inset-x-3 ${
            showSmartCartBar ? 'bottom-[78px]' : 'bottom-3'
          } ${wide('md:left-auto md:right-6 md:w-[440px]')} z-40 rounded-2xl border backdrop-blur-xl px-3.5 py-2.5 shadow-[0_14px_34px_-10px_rgba(18,12,9,0.28)] flex items-center justify-between gap-2 animate-in slide-in-from-bottom-3 fade-in duration-200`}
          style={{
            backgroundColor: storeBgIsDark ? 'rgba(20, 26, 23, 0.96)' : 'rgba(255, 255, 255, 0.98)',
            borderColor: '#25D366',
            color: unifiedTextColor,
          }}
        >
          <div className="min-w-0 flex-1 text-right">
            <p className="text-[10.5px] font-bold opacity-70 leading-tight truncate">
              الرسالة الثانية • {waCodeFollowup.label}
            </p>
            <p className="text-[13px] font-mono font-black tracking-wide truncate mt-0.5" dir="ltr">
              {waCodeFollowup.code}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <a
              href={waCodeFollowup.secondMsgUrl}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="wa-send-second-msg-btn"
              onClick={() => setWaCodeFollowup(null)}
              className="h-8 px-2.5 rounded-xl bg-[#25D366] hover:bg-[#1EB958] text-white text-[11px] font-extrabold inline-flex items-center gap-1 shadow-xs active:scale-95 transition cursor-pointer"
            >
              <AuthenticSocialIcon id="soc-wa" className="w-3.5 h-3.5" />
              <span>إرسال الكود</span>
            </a>
            <button
              type="button"
              data-testid="wa-copy-code-btn"
              onClick={async () => {
                const ok = await copyToClipboardFallback(waCodeFollowup.code);
                if (ok) toast.success(`تم نسخ الكود: ${waCodeFollowup.code}`);
              }}
              className="h-8 px-2 rounded-xl border text-[11px] font-bold transition active:scale-95 cursor-pointer"
              style={{ borderColor: cardBorderClr, color: unifiedTextColor }}
            >
              نسخ
            </button>
            <button
              type="button"
              aria-label="إغلاق"
              onClick={() => setWaCodeFollowup(null)}
              className="w-7 h-7 rounded-lg flex items-center justify-center opacity-55 hover:opacity-100 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* شريط السلة الذكي السفلي (الدمج الذكي: تأكيد الإضافة + بقاء الشريط طالما السلة غير فارغة مع إمكانية الإغلاق أو الفتح) */}
      {showSmartCartBar && (
        <div
          data-testid="smart-cart-bar"
          onClick={(e) => e.stopPropagation()}
          className={`absolute inset-x-3 bottom-3 ${wide('md:left-auto md:right-6 md:w-[440px]')} z-35 rounded-2xl border backdrop-blur-xl px-3 py-2.5 shadow-[0_14px_34px_-10px_rgba(18,12,9,0.28)] flex items-center justify-between gap-2.5 animate-in slide-in-from-bottom-3 fade-in duration-200`}
          style={{
            backgroundColor: storeBgIsDark ? 'rgba(24, 24, 27, 0.94)' : 'rgba(255, 253, 249, 0.96)',
            borderColor: lastAddedToast ? `${primary}55` : cardBorderClr,
            color: unifiedTextColor,
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0 flex-1">
            <div
              className="relative w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
              style={{
                backgroundColor: lastAddedToast ? 'rgba(16, 185, 129, 0.14)' : `${primary}14`,
                color: lastAddedToast ? '#059669' : primary,
              }}
            >
              {lastAddedToast ? (
                <Check className="w-4 h-4" strokeWidth={2.75} />
              ) : (
                <ShoppingCart className="w-4 h-4" strokeWidth={2.2} />
              )}
              <span
                className="absolute -top-1.5 -left-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-black flex items-center justify-center shadow-xs tabular-nums"
                style={{ backgroundColor: primary, color: btnTextColor }}
              >
                {cartCount}
              </span>
            </div>

            <div className="min-w-0 flex-1 text-right">
              {lastAddedToast ? (
                <>
                  <p className="text-[11.5px] font-extrabold leading-tight truncate text-emerald-600">
                    تمت إضافة «{lastAddedToast.name}»
                  </p>
                  <p className="text-[11px] font-bold opacity-75 mt-0.5 tabular-nums">
                    {cartCount} {cartCount === 1 ? 'منتج' : 'منتجات'} •{' '}
                    <span style={{ color: primary }}>{fmt(subtotal)}</span>
                  </p>
                </>
              ) : (
                <>
                  <p className="text-[11.5px] font-bold opacity-70 leading-tight">
                    سلة المشتريات ({cartCount})
                  </p>
                  <p className="text-[13px] font-black leading-tight mt-0.5 tabular-nums" style={{ color: primary }}>
                    {fmt(subtotal)}
                  </p>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="smart-cart-bar-open"
              onClick={() => setView('cart')}
              className="h-9 px-3.5 rounded-xl text-[12px] font-bold inline-flex items-center gap-1.5 shadow-xs active:scale-95 transition cursor-pointer"
              style={unifiedBtnStyle}
            >
              <span>عرض السلة</span>
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              data-testid="smart-cart-bar-close"
              aria-label="إغلاق شريط السلة"
              onClick={() => setCartBarDismissed(true)}
              className="w-8 h-8 rounded-xl flex items-center justify-center opacity-55 hover:opacity-100 hover:bg-black/[0.06] transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
      {renderMenu()}
      {renderPoliciesModal()}
      <StoreErrorToast message={generalError} onClose={() => setGeneralError('')} />
    </div>
  );
}
