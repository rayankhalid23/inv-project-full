// ============================================================================
// بيانات وإعدادات مصمم المتجر الإلكتروني "متجري" (Matjari Store Builder Defaults)
// ============================================================================

import {
  DEFAULT_HERO_EDGE_ID,
  DEFAULT_FOOTER_EDGE_ID,
} from './storeEdgeTemplates';

export const LIBYA_CITIES = [
  'طرابلس', 'بنغازي', 'مصراتة', 'الزاوية', 'زليتن', 'الخمس', 'سبها', 'البيضاء',
  'طبرق', 'درنة', 'سرت', 'غريان', 'صبراتة', 'أجدابيا', 'ترهونة',
];

export const FONT_CATALOG = [
  // الخطوط العربية
  { id: 'Tajawal', name: 'تجوال', lang: 'ar' },
  { id: 'Cairo', name: 'القاهرة', lang: 'ar' },
  { id: 'Almarai', name: 'المراعي', lang: 'ar' },
  { id: 'Readex Pro', name: 'ريدكس برو', lang: 'ar' },
  { id: 'Changa', name: 'تشانجا', lang: 'ar' },
  { id: 'IBM Plex Sans Arabic', name: 'آي بي إم بليكس', lang: 'ar' },
  { id: 'Alexandria', name: 'الإسكندرية', lang: 'ar' },
  { id: 'Noto Kufi Arabic', name: 'نوتو كوفي', lang: 'ar' },
  { id: 'El Messiri', name: 'المسيري', lang: 'ar' },
  { id: 'Amiri', name: 'أميري', lang: 'ar' },
  { id: 'Rubik', name: 'روبيك', lang: 'ar' },
  { id: 'Vazirmatn', name: 'وزير متن', lang: 'ar' },
  // الخطوط الإنجليزية
  { id: 'Plus Jakarta Sans', name: 'Plus Jakarta Sans', lang: 'en' },
  { id: 'Poppins', name: 'Poppins', lang: 'en' },
  { id: 'Montserrat', name: 'Montserrat', lang: 'en' },
  { id: 'Inter', name: 'Inter', lang: 'en' },
  { id: 'Playfair Display', name: 'Playfair Display', lang: 'en' },
  { id: 'Space Grotesk', name: 'Space Grotesk', lang: 'en' },
];

// مجموعة ألوان موحدة تظهر عند الضغط على أي حقل لون
export const COLOR_PRESETS = [
  '#FFFFFF', '#FFFDF9', '#F6F1EA', '#FAF7F2', '#F8FAFC', '#F1F5F9',
  '#E2E8F0', '#94A3B8', '#475569', '#241914', '#1E293B', '#0F172A',
  '#000000', '#800000', '#8C2332', '#A30000', '#B45309', '#D97706',
  '#059669', '#0D9488', '#2563EB', '#1E3A8A', '#7C3AED', '#DB2777',
];

// باقات لونية جاهزة احترافية بضغطة زر واحدة
export const THEME_PALETTES = [
  {
    id: 'warm-luxury',
    name: 'دافئ فاخر',
    storeBgColor: '#F6F1EA',
    textColor: '#241914',
    primaryColor: '#800000',
    btnTextColor: '#FFFDF9',
    footerBgColor: '#241914',
  },
  {
    id: 'pure-minimal',
    name: 'أبيض نقي',
    storeBgColor: '#FFFFFF',
    textColor: '#0F172A',
    primaryColor: '#0F172A',
    btnTextColor: '#FFFFFF',
    footerBgColor: '#0F172A',
  },
  {
    id: 'royal-noir',
    name: 'أسود ملكي',
    storeBgColor: '#111113',
    textColor: '#F8F5F0',
    primaryColor: '#C8A26A',
    btnTextColor: '#18120C',
    footerBgColor: '#09090B',
  },
  {
    id: 'calm-olive',
    name: 'زيتوني هادئ',
    storeBgColor: '#F4F6F2',
    textColor: '#1C261F',
    primaryColor: '#3B5947',
    btnTextColor: '#FFFDF9',
    footerBgColor: '#1C261F',
  },
  {
    id: 'soft-rose',
    name: 'وردي ناعم',
    storeBgColor: '#FDF8F7',
    textColor: '#2E1E22',
    primaryColor: '#9D3B56',
    btnTextColor: '#FFFDF9',
    footerBgColor: '#2E1E22',
  },
];

/** حساب لون النص المتباين تلقائياً (أبيض فوق الألوان الداكنة وداكن فوق الفاتحة) */
export function getAutoContrastText(hex) {
  if (!hex || typeof hex !== 'string') return '#FFFDF9';
  let c = hex.replace('#', '').trim();
  if (c.length === 3) c = c.split('').map((ch) => ch + ch).join('');
  if (c.length !== 6) return '#FFFDF9';
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  if ([r, g, b].some(Number.isNaN)) return '#FFFDF9';
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 155 ? '#1E1612' : '#FFFDF9';
}

/** تطبيع رقم واتساب (خصوصاً الأرقام الليبية 09XXXXXXXX -> 2189XXXXXXXX) */
export function normalizeLibyanWhatsapp(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let digits = raw.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('09') && digits.length === 10) {
    return `218${digits.slice(1)}`;
  }
  if (digits.startsWith('9') && digits.length === 9) {
    return `218${digits}`;
  }
  return digits;
}

// صورة الواجهة الرئيسية الافتراضية (تصوير استوديوي فاخر دافئ محفوظ محلياً لسرعة التحميل والعمل أوفلاين)
export const DEFAULT_HERO_IMAGE = '/store-defaults/hero-warm-oasis.webp';

// منتجات افتراضية احترافية بتصوير استوديوي متناسق تظهر أثناء المعاينة (قبل إضافة منتجات التاجر الحقيقية)
export const SAMPLE_PRODUCTS = [
  {
    id: 101,
    name: 'حقيبة جلد كونياك',
    category: 'حقائب',
    price: 275,
    stockCount: 8,
    description: 'حقيبة جلد طبيعي مصممة بعناية مع قفل معدني مطفي وتفاصيل خياطة فاخرة تناسب الإطلالات اليومية والمناسبات.',
    colors: [
      { name: 'كونياك', hex: '#8C4A27', color_image: '/store-defaults/prod-bag.webp', variants: [] },
      { name: 'برغندي', hex: '#7A1128', color_image: '/store-defaults/hero-warm-oasis.webp', variants: [] },
    ],
    sizes: ['قياسي'],
    images: [
      '/store-defaults/prod-bag.webp',
      '/store-defaults/hero-warm-oasis.webp',
    ],
  },
  {
    id: 102,
    name: 'بليزر كتان رملي',
    category: 'ملابس',
    price: 235,
    stockCount: 11,
    description: 'بليزر من الكتان الطبيعي الخفيف بقصة أنيقة ومريحة تمنح إطلالة راقية طوال اليوم.',
    colors: [
      { name: 'رملي دافئ', hex: '#D5C3AD', variants: [] },
      { name: 'كاكاو', hex: '#3A2D25', variants: [] },
    ],
    sizes: ['S', 'M', 'L', 'XL'],
    images: [
      '/store-defaults/prod-blazer.webp',
      '/store-defaults/prod-bag.webp',
    ],
  },
  {
    id: 103,
    name: 'عطر عود دافئ',
    category: 'عطور',
    price: 190,
    stockCount: 4,
    description: 'توليفة عطرية دافئة من العود الشرقي والعنبر الفاخر بثبات عالٍ وزجاجة أنيقة.',
    colors: [
      { name: 'عنبر دافئ', hex: '#542D14', variants: [] },
    ],
    sizes: ['50ml', '100ml'],
    images: [
      '/store-defaults/prod-perfume.webp',
      '/store-defaults/prod-watch.webp',
    ],
  },
  {
    id: 104,
    name: 'حذاء جلد ناعم',
    category: 'أحذية',
    price: 220,
    stockCount: 5,
    description: 'حذاء من الجلد الإيطالي الفاخر بنعل مريح وتصميم نظيف يجمع بين البساطة والفخامة.',
    colors: [
      { name: 'عاجي', hex: '#F2EEE8', variants: [] },
      { name: 'رملي', hex: '#C8B8A6', variants: [] },
    ],
    sizes: ['39', '40', '41', '42', '43'],
    images: [
      '/store-defaults/prod-sneaker.webp',
      '/store-defaults/prod-watch.webp',
    ],
  },
];

export const DEFAULT_TRUST_BADGES = [
  { id: 'tb-1', title: 'توصيل لجميع المدن', sub: 'شحن سريع وآمن لبابك' },
  { id: 'tb-2', title: 'الدفع عند الاستلام', sub: 'تسوق بكل راحة وثقة' },
];

export const DEFAULT_STORE_CONFIG = {
  // 1. الهوية الأساسية (أساس دافئ فاخر متوافق بالكامل مع جميع خيارات التخصيص)
  initial: {
    storeName: 'متجر الأناقة',
    tagline: 'تشكيلات راقية بذوق عصري',
    logoUrl: '',
    fontFamily: 'El Messiri',
    storeBgColor: '#F6F1EA',
    textColor: '#241914',
    primaryColor: '#800000',
    btnTextColor: '#FFFDF9',
    btnBorderColor: '#800000',
    btnBorderWidth: 0,
  },

  // 2. الهيدر
  header: {
    template: 2, // 2: اسم المتجر بالوسط (الافتراضي) | 1: كلاسيكي يمين | 3: مع شريط بحث | 4: كبسولة عائمة
    iconStyle: 'plain', // 'plain' (أيقونات نظيفة بدون دوائر) | 'circle' (داخل دوائر)
    transparentOnHero: true, // شفاف فوق الصورة الرئيسية ويتحول لزجاجي أنيق عند التمرير
    showLogo: true,
    showStoreName: true,
    showSearch: true,
    showCart: true,
    showMenu: true,
    announcementBar: {
      enabled: false,
      text: 'توصيل سريع لجميع المدن • الدفع عند الاستلام',
      bgColor: '#800000',
      textColor: '#FFFDF9',
    },
  },

  // 3. الواجهة الرئيسية
  hero: {
    template: 1, // 1: ممتد لأعلى الشاشة | 2: بطاقة مؤطرة | 3: نص أسفل الصورة
    bottomEdgeTemplate: DEFAULT_HERO_EDGE_ID, // 10 قوالب ناعمة للحافة السفلية للصورة
    bgImage: DEFAULT_HERO_IMAGE,
    images: [DEFAULT_HERO_IMAGE], // دعم عدة صور رئيسية (حتى 5 صور)
    autoPlay: true, // تبديل تلقائي كل 4 ثوانٍ
    autoPlayInterval: 4000,
    showArrows: true, // أسهم ناعمة على جانبي الصورة عند التمرير بالماوس
    imageScale: 100,
    imagePosX: 50,
    imagePosY: 55,
    overlayColor: '#241914',
    overlayOpacity: 28,
    height: 380, // متوازن ذهبي للهاتف (320 مدمج | 380 متوازن | 460 سينمائي)
    contentAlign: 'right', // right | center | left
    contentPosition: 'bottom', // top | center | bottom
    title: {
      text: 'دفء التفاصيل ولمسة الفخامة',
      size: 23,
      color: '', // تلقائي حسب القالب (أبيض فوق الصورة، ولون النص الموحد أسفلها)
    },
    subtitle: {
      text: 'قطع مختارة بعناية وتوصيل سريع لجميع المدن',
      size: 13,
      color: '', // تلقائي حسب القالب
    },
    buttonSize: 'md', // sm | md | lg
    buttons: [
      {
        id: 'btn-1',
        text: 'ابدأ التسوق',
        customColor: false,
        isTransparent: false,
        bgColor: '#800000',
        textColor: '#FFFDF9',
        borderColor: '#800000',
        borderWidth: 0,
        actionType: 'products', // 'products' | 'catalog' | 'whatsapp' | 'footer'
        actionCatalog: '',
      },
    ],
  },

  // 4. المنتجات
  products: {
    browseStyle: 'sections', // 'sections' (أقسام الكتالوجات + عرض الكل) | 'all' (كل المنتجات معاً)
    rowStyle: 'carousel', // 'carousel' (سحب أفقي) | 'grid2' (شبكة منتجين)
    template: 1, // 1: شبكة عمودين | 2: قائمة أفقية | 3: بطاقات كبيرة
    imageAspect: 'portrait', // 'portrait' (3:4 للأزياء) | 'square' (1:1 عام)
    sectionTitle: 'المنتجات',
    showCatalogBar: true, // شريط أسماء الكتالوجات فقط أسفل الصورة الرئيسية
    showFeaturedSection: false, // تم إلغاء قسم المختارات لتجنب تكرار المنتجات أمام الكتالوجات
    hoverSecondImage: true, // تبديل سلس للصورة الثانية عند تمرير الماوس على الحاسوب
    showTitle: true,
    showPrice: true,
    showStock: false,
    buttonType: 'none', // none (نظيف) | cart | details
  },

  // 5. تفاصيل المنتج
  productDetails: {
    template: 1, // 1: صورة كاملة | 2: بطاقة عائمة | 3: معرض مصغر
    showStock: true,
    stockDisplay: 'status', // 'status' (متوفر / كمية محدودة) | 'exact' (الرقم الحقيقي) | 'hidden'
    showVariants: true,
    showShare: true,
    showSimilarProducts: true,
    showReturnPolicy: true,
    showWhatsappOrder: false,
  },

  // 6. السلة (للتوافق الخلفي مع deliveryFee)
  cart: {
    deliveryFee: 10,
  },

  // 7. بيانات العميل والتوصيل
  checkout: {
    deliveryPricing: 'darb', // 'darb': أسعار درب السبيل حسب المدينة والمنطقة | 'manual': داخل/خارج المدينة
    homeCity: 'طرابلس',
    insideCityFee: 10,
    outsideCityFee: 25,
    freeDeliveryThreshold: 0, // 0 = غير مفعل
    allowStorePickup: false,
    allowMultiplePhones: true,
    showNotes: true,
    successMessage: '',
  },

  // 8. التذييل
  footer: {
    template: 1, // 1: فاخر كامل | 2: بطاقات أنيقة | 3: مختصر عصري
    topEdgeTemplate: DEFAULT_FOOTER_EDGE_ID, // 8 قوالب ناعمة للحافة العلوية للتذييل
    bgColor: '#241914',
    align: 'right', // right | center
    showTrustBadges: true,
    trustBadges: DEFAULT_TRUST_BADGES.map((b) => ({ ...b })),
    workingHours: '',
    floatingWhatsapp: false,
    phones: [],
    branches: [],
    socials: [
      { id: 'soc-fb', label: 'فيسبوك', handle: '', enabled: false },
      { id: 'soc-ig', label: 'إنستغرام', handle: '', enabled: false },
      { id: 'soc-wa', label: 'واتساب', handle: '', enabled: false },
      { id: 'soc-snap', label: 'سناب شات', handle: '', enabled: false },
      { id: 'soc-tt', label: 'تيك توك', handle: '', enabled: false },
    ],
  },
};

export const STEP_LIST = [
  { id: 'initial', label: 'الألوان والخطوط', shortLabel: 'الألوان' },
  { id: 'header', label: 'الهيدر', shortLabel: 'الهيدر' },
  { id: 'hero', label: 'الواجهة الرئيسية', shortLabel: 'الواجهة' },
  { id: 'products', label: 'واجهة المنتجات', shortLabel: 'المنتجات' },
  { id: 'productDetails', label: 'تفاصيل المنتج', shortLabel: 'التفاصيل' },
  { id: 'checkout', label: 'التوصيل والطلب', shortLabel: 'التوصيل' },
  { id: 'footer', label: 'التذييل', shortLabel: 'التذييل' },
];

// دمج أي إعدادات محفوظة سابقاً مع الافتراضية بأمان (دون مشاركة مراجع قابلة للتعديل)
export function mergeStoreConfig(saved) {
  const d = DEFAULT_STORE_CONFIG;
  const src = saved && typeof saved === 'object' ? saved : {};
  const pick = (k) => ({ ...d[k], ...(src[k] && typeof src[k] === 'object' ? src[k] : {}) });

  const initial = pick('initial');
  if (!src.initial?.btnTextColor) {
    initial.btnTextColor = getAutoContrastText(initial.primaryColor);
  }

  const header = pick('header');
  header.iconStyle = src.header?.iconStyle === 'circle' ? 'circle' : d.header.iconStyle;
  header.showStoreName =
    src.header?.showStoreName !== undefined ? Boolean(src.header.showStoreName) : d.header.showStoreName;
  header.transparentOnHero =
    src.header?.transparentOnHero !== undefined
      ? Boolean(src.header.transparentOnHero)
      : d.header.transparentOnHero;
  header.announcementBar = {
    ...d.header.announcementBar,
    ...(src.header?.announcementBar && typeof src.header.announcementBar === 'object'
      ? src.header.announcementBar
      : {}),
  };
  header.announcementBar.enabled = Boolean(header.announcementBar.enabled);

  const hero = pick('hero');
  hero.title = { ...d.hero.title, ...(src.hero?.title || {}) };
  hero.subtitle = { ...d.hero.subtitle, ...(src.hero?.subtitle || {}) };
  // تنظيف اللون الأبيض الافتراضي القديم ليصبح تلقائياً حسب القالب (يحل مشكلة اختفاء النص في قالب 3)
  if (src.hero?.title?.color === '#FFFDF9' && src.hero?.template === 3) {
    hero.title.color = '';
  }
  if (src.hero?.subtitle?.color === '#F3E9DF' && src.hero?.template === 3) {
    hero.subtitle.color = '';
  }
  hero.imagePosX = src.hero?.imagePosX !== undefined ? src.hero.imagePosX : d.hero.imagePosX;
  hero.imagePosY = src.hero?.imagePosY !== undefined ? src.hero.imagePosY : d.hero.imagePosY;
  hero.imageScale = src.hero?.imageScale !== undefined ? src.hero.imageScale : d.hero.imageScale;
  hero.height = src.hero?.height !== undefined ? Number(src.hero.height) : d.hero.height;
  hero.autoPlay = src.hero?.autoPlay !== undefined ? Boolean(src.hero.autoPlay) : d.hero.autoPlay;
  hero.autoPlayInterval = Number(src.hero?.autoPlayInterval || d.hero.autoPlayInterval || 4000);
  hero.showArrows = src.hero?.showArrows !== undefined ? Boolean(src.hero.showArrows) : d.hero.showArrows;
  hero.bottomEdgeTemplate = src.hero?.bottomEdgeTemplate || d.hero.bottomEdgeTemplate;

  // السماح بحفظ مصفوفة أزرار فارغة عند حذف الزر (بدل إعادة إظهاره قسراً!)
  const rawButtons = Array.isArray(src.hero?.buttons) ? src.hero.buttons : d.hero.buttons;
  hero.buttons = rawButtons.map((b, i) => ({
    id: b.id || `btn-${i}`,
    text: b.text || 'ابدأ التسوق',
    customColor: Boolean(b.customColor),
    isTransparent: Boolean(b.isTransparent),
    bgColor: b.bgColor || initial.primaryColor || d.initial.primaryColor,
    textColor: b.textColor || initial.btnTextColor || d.initial.btnTextColor,
    borderColor: b.borderColor || initial.btnBorderColor || d.initial.btnBorderColor,
    borderWidth: b.borderWidth !== undefined ? b.borderWidth : 0,
    actionType: b.actionType || 'products',
    actionCatalog: b.actionCatalog || '',
  }));

  const rawHeroImages = Array.isArray(src.hero?.images) ? src.hero.images.filter(Boolean) : [];
  if (rawHeroImages.length > 0) {
    hero.images = rawHeroImages;
    hero.bgImage = rawHeroImages[0];
  } else {
    hero.bgImage = hero.bgImage || DEFAULT_HERO_IMAGE;
    hero.images = [hero.bgImage];
  }

  const products = pick('products');
  products.browseStyle = src.products?.browseStyle || d.products.browseStyle;
  products.rowStyle = src.products?.rowStyle || d.products.rowStyle;
  products.imageAspect = src.products?.imageAspect === 'square' ? 'square' : 'portrait';
  products.showCatalogBar =
    src.products?.showCatalogBar !== undefined
      ? Boolean(src.products.showCatalogBar)
      : d.products.showCatalogBar;
  products.showFeaturedSection =
    src.products?.showFeaturedSection !== undefined
      ? Boolean(src.products.showFeaturedSection)
      : d.products.showFeaturedSection;
  products.hoverSecondImage =
    src.products?.hoverSecondImage !== undefined
      ? Boolean(src.products.hoverSecondImage)
      : d.products.hoverSecondImage;
  products.buttonType = src.products?.buttonType || d.products.buttonType;

  const productDetails = pick('productDetails');
  if (src.productDetails?.stockDisplay) {
    productDetails.stockDisplay = src.productDetails.stockDisplay;
  } else if (src.productDetails?.showStock === false) {
    productDetails.stockDisplay = 'hidden';
  } else {
    productDetails.stockDisplay = d.productDetails.stockDisplay;
  }
  productDetails.showStock = productDetails.stockDisplay !== 'hidden';
  productDetails.showSimilarProducts =
    src.productDetails?.showSimilarProducts !== undefined
      ? Boolean(src.productDetails.showSimilarProducts)
      : d.productDetails.showSimilarProducts;
  productDetails.showReturnPolicy =
    src.productDetails?.showReturnPolicy !== undefined
      ? Boolean(src.productDetails.showReturnPolicy)
      : d.productDetails.showReturnPolicy;
  productDetails.showWhatsappOrder =
    src.productDetails?.showWhatsappOrder !== undefined
      ? Boolean(src.productDetails.showWhatsappOrder)
      : d.productDetails.showWhatsappOrder;

  const cart = pick('cart');
  const checkout = pick('checkout');
  // توافق خلفي تام مع المتاجر القديمة التي حفظت cart.deliveryFee فقط
  const legacyFee = src.cart?.deliveryFee !== undefined ? Number(src.cart.deliveryFee) : null;
  checkout.deliveryPricing = src.checkout?.deliveryPricing === 'manual' ? 'manual' : 'darb';
  checkout.homeCity = src.checkout?.homeCity || d.checkout.homeCity;
  checkout.insideCityFee =
    src.checkout?.insideCityFee !== undefined
      ? Number(src.checkout.insideCityFee)
      : legacyFee !== null
      ? legacyFee
      : d.checkout.insideCityFee;
  checkout.outsideCityFee =
    src.checkout?.outsideCityFee !== undefined
      ? Number(src.checkout.outsideCityFee)
      : legacyFee !== null
      ? legacyFee
      : d.checkout.outsideCityFee;
  checkout.freeDeliveryThreshold =
    src.checkout?.freeDeliveryThreshold !== undefined
      ? Math.max(0, Number(src.checkout.freeDeliveryThreshold) || 0)
      : d.checkout.freeDeliveryThreshold;
  checkout.allowStorePickup = Boolean(src.checkout?.allowStorePickup);
  checkout.successMessage =
    src.checkout?.successMessage !== undefined ? String(src.checkout.successMessage) : d.checkout.successMessage;
  cart.deliveryFee = checkout.insideCityFee;

  const footer = pick('footer');
  footer.topEdgeTemplate = src.footer?.topEdgeTemplate || d.footer.topEdgeTemplate;
  footer.align = src.footer?.align === 'center' ? 'center' : 'right';
  footer.showTrustBadges =
    src.footer?.showTrustBadges !== undefined
      ? Boolean(src.footer.showTrustBadges)
      : d.footer.showTrustBadges;
  footer.trustBadges =
    Array.isArray(src.footer?.trustBadges) && src.footer.trustBadges.length > 0
      ? src.footer.trustBadges.map((tb, idx) => ({
          id: tb.id || `tb-${idx + 1}`,
          title: tb.title || '',
          sub: tb.sub || '',
        }))
      : DEFAULT_TRUST_BADGES.map((b) => ({ ...b }));
  footer.workingHours = typeof src.footer?.workingHours === 'string' ? src.footer.workingHours : '';
  footer.floatingWhatsapp = Boolean(src.footer?.floatingWhatsapp);

  const rawPhones = Array.isArray(src.footer?.phones) ? src.footer.phones : d.footer.phones;
  footer.phones = rawPhones.map((item) => ({ ...item }));

  const rawBranches = Array.isArray(src.footer?.branches) ? src.footer.branches : d.footer.branches;
  footer.branches = rawBranches.map((item) => ({
    id: item.id || `br-${Math.random().toString(36).slice(2, 7)}`,
    name: item.name || '',
    address: item.address || '',
    mapUrl: item.mapUrl || '',
  }));

  if (!Array.isArray(src.footer?.socials)) {
    footer.socials = d.footer.socials.map((s) => ({ ...s }));
  } else {
    footer.socials = src.footer.socials.map((s) => ({ ...s }));
    d.footer.socials.forEach((defSoc) => {
      if (!footer.socials.some((s) => s.id === defSoc.id)) {
        footer.socials.push({ ...defSoc });
      }
    });
  }

  return {
    initial,
    header,
    hero,
    products,
    productDetails,
    cart,
    checkout,
    footer,
  };
}
