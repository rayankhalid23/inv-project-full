import { DEFAULT_STORE_CONFIG, mergeStoreConfig } from '../data/builderDefaults';

export const APP_BURGUNDY = '#800000';
export const FIXED_STORE_DOMAIN_SUFFIX = '.matjari.ly';

export const RESERVED_STORE_SLUGS = new Set([
  'admin', 'api', 'app', 'www', 'shop', 'login', 'register', 'dashboard',
  'settings', 'products', 'sales', 'reports', 'employees', 'store-builder',
  'matjari', 'support', 'help', 'static', 'assets', 'promotions',
]);

const ARABIC_WORD_SLUG_MAP = {
  متجر: 'matjar',
  المتجر: 'almatjar',
  بوتيك: 'boutique',
  دار: 'dar',
  الاناقة: 'alanaqa',
  اناقة: 'anaqa',
  ازياء: 'azyaa',
  الازياء: 'alazyaa',
  ملابس: 'malabis',
  احذية: 'ahdhia',
  للاحذية: 'ahdhia',
  حقائب: 'haqaib',
  عطور: 'otour',
  العطور: 'alotour',
  ساعات: 'saat',
  مجوهرات: 'mujawharat',
  النخبة: 'alnokhba',
  الاميرة: 'alamira',
  الريان: 'alrayyan',
  الشرق: 'alsharq',
  الخليج: 'alkhaleej',
  ليبيا: 'libya',
  طرابلس: 'tripoli',
  بنغازي: 'benghazi',
  مخزن: 'makhzan',
  خطوة: 'khatwa',
  الجمال: 'aljamal',
  جمال: 'jamal',
  تجميل: 'tajmeel',
  هدايا: 'hadaya',
  اطفال: 'atfal',
  الكترونيات: 'electronics',
  هواتف: 'phones',
  رياضة: 'sport',
  مطعم: 'matam',
  كافيه: 'cafe',
  قهوة: 'qahwa',
  تمور: 'tamoor',
  بيت: 'bait',
  المنزل: 'almanzil',
  ديكور: 'decor',
  اثاث: 'athath',
};

const ARABIC_CHAR_TRANSLIT = {
  ا: 'a', أ: 'a', إ: 'i', آ: 'a', ء: '', ؤ: 'w', ئ: 'y',
  ب: 'b', ت: 't', ث: 'th', ج: 'j', ح: 'h', خ: 'kh',
  د: 'd', ذ: 'dh', ر: 'r', ز: 'z', س: 's', ش: 'sh',
  ص: 's', ض: 'd', ط: 't', ظ: 'z', ع: 'a', غ: 'gh',
  ف: 'f', ق: 'q', ك: 'k', ل: 'l', م: 'm', ن: 'n',
  ه: 'h', ة: 'a', و: 'w', ي: 'y', ى: 'a',
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
};

function normalizeArabicForSlug(word) {
  return word
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ى/g, 'ي');
}

/**
 * يولّد اسم دومين (slug) نظيفاً وتلقائياً من اسم المتجر (عربي أو إنجليزي).
 */
export function generateStoreSlugFromName(storeName) {
  const raw = typeof storeName === 'string' ? storeName.trim() : '';
  if (!raw) return '';

  const tokens = raw
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .split(/[\s_/\\.,،؛:&+|()[\]{}]+/)
    .filter(Boolean);

  const mappedTokens = tokens
    .map((token) => {
      if (/^[A-Za-z0-9-]+$/.test(token)) {
        return token.toLowerCase();
      }
      const normKey = normalizeArabicForSlug(token).replace(/ي$/, 'ي');
      if (ARABIC_WORD_SLUG_MAP[normKey]) {
        return ARABIC_WORD_SLUG_MAP[normKey];
      }
      // معالجة حرف الجر "لـ" في بداية الكلمة مثل "للأحذية"
      const withoutAlPrefix = normKey.replace(/^ال/, '');
      if (normKey.startsWith('ال') && ARABIC_WORD_SLUG_MAP[withoutAlPrefix]) {
        return `al${ARABIC_WORD_SLUG_MAP[withoutAlPrefix]}`;
      }
      let out = '';
      for (const ch of token) {
        if (/[A-Za-z0-9-]/.test(ch)) {
          out += ch.toLowerCase();
        } else if (ARABIC_CHAR_TRANSLIT[ch] !== undefined) {
          out += ARABIC_CHAR_TRANSLIT[ch];
        }
      }
      return out;
    })
    .filter(Boolean);

  let slug = mappedTokens
    .join('-')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50)
    .replace(/-+$/g, '');

  if (!slug) return '';
  if (/^\d+$/.test(slug)) {
    slug = `store-${slug}`;
  }
  if (slug.length < 3) {
    slug = `${slug}-store`;
  }
  if (RESERVED_STORE_SLUGS.has(slug)) {
    slug = `${slug}-store`;
  }
  return slug.slice(0, 50).replace(/-+$/g, '');
}

/**
 * ينظّف ما يكتبه المستخدم مباشرةً في حقل اسم الدومين.
 */
export function sanitizeStoreDomainInput(value) {
  const raw = typeof value === 'string' ? value : '';
  return raw
    .toLowerCase()
    .replace(/\.matjari\.ly$/i, '')
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .slice(0, 50);
}

/**
 * يتحقق من صلاحية اسم الدومين قبل الإرسال.
 */
export function validateStoreDomain(slug) {
  const clean = typeof slug === 'string' ? slug.trim().toLowerCase() : '';
  if (!clean) {
    return 'يرجى إدخال اسم الدومين الخاص بمتجرك.';
  }
  if (clean.length < 3) {
    return 'اسم الدومين يجب أن يتكون من 3 أحرف على الأقل.';
  }
  if (clean.length > 50) {
    return 'اسم الدومين طويل جداً (الحد الأقصى 50 حرفاً).';
  }
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(clean) || clean.includes('--')) {
    return 'اسم الدومين يقبل حروفاً إنجليزية صغيرة وأرقاماً وشرطة (-) فقط، ولا يبدأ أو ينتهي بشرطة.';
  }
  if (!/[a-z]/.test(clean)) {
    return 'اسم الدومين يجب أن يحتوي على حرف إنجليزي واحد على الأقل.';
  }
  if (RESERVED_STORE_SLUGS.has(clean)) {
    return 'اسم الدومين هذا محجوز للنظام، يرجى اختيار اسم دومين آخر.';
  }
  return '';
}

export const LEGACY_GLOBAL_STORE_KEYS = [
  'matjari_custom_store_config_v2',
  'matjari_has_completed_customization',
  'matjari_show_post_reg_aha',
];

export const getStoreConfigStorageKey = (storeId) =>
  storeId ? `matjari_store_config_v3_${storeId}` : null;

export const getCustomizationDoneKey = (storeId) =>
  storeId ? `matjari_customization_done_v2_${storeId}` : null;

export const getPostRegAhaKey = (storeId) =>
  storeId ? `matjari_post_reg_aha_v2_${storeId}` : null;

export function clearLegacyGlobalStoreKeys() {
  try {
    LEGACY_GLOBAL_STORE_KEYS.forEach((key) => localStorage.removeItem(key));
  } catch {
    // ignore storage errors
  }
}

export function validateStoreName(value) {
  const clean = typeof value === 'string' ? value.trim() : '';
  if (!clean) {
    return 'يرجى إدخال اسم المتجر.';
  }
  if (clean.length < 2) {
    return 'اسم المتجر يجب أن يتكون من حرفين على الأقل.';
  }
  if (clean.length > 100) {
    return 'اسم المتجر طويل جداً (الحد الأقصى 100 حرف).';
  }
  return '';
}

export function validateBusinessCategory(category, customCategory = '') {
  const cleanCat = typeof category === 'string' ? category.trim() : '';
  if (!cleanCat) {
    return 'يرجى اختيار نوع النشاط.';
  }
  if (cleanCat === 'أخرى') {
    const cleanCustom = typeof customCategory === 'string' ? customCategory.trim() : '';
    if (!cleanCustom) {
      return 'يرجى كتابة نوع نشاط متجرك.';
    }
    if (cleanCustom.length < 2) {
      return 'نوع النشاط يجب أن يتكون من حرفين على الأقل.';
    }
  }
  return '';
}

export function validatePhone(phone) {
  const clean = typeof phone === 'string' ? phone.trim() : '';
  if (!clean) {
    return 'يرجى إدخال رقم الهاتف.';
  }
  if (/[\u0660-\u0669\u06F0-\u06F9]/.test(clean)) {
    return 'يرجى كتابة رقم الهاتف بالأرقام الإنجليزية (0-9).';
  }
  if (!/^\d+$/.test(clean)) {
    return 'رقم الهاتف يجب أن يحتوي على أرقام فقط بدون حروف أو رموز.';
  }
  if (!clean.startsWith('09')) {
    return 'رقم الهاتف يجب أن يبدأ بـ 09.';
  }
  if (clean.length !== 10) {
    return 'رقم الهاتف يجب أن يتكون من 10 أرقام (مثال: 0912345678).';
  }
  return '';
}

export function validateRegisterPassword(password) {
  const raw = typeof password === 'string' ? password : '';
  if (!raw.trim()) {
    return 'يرجى إدخال الرقم السري.';
  }
  if (/\s/.test(raw)) {
    return 'الرقم السري لا يجب أن يحتوي على مسافات.';
  }
  if (/[\u0600-\u06FF\u0660-\u0669\u06F0-\u06F9]/.test(raw)) {
    return 'الرقم السري يجب أن يتكون من حروف إنجليزية وأرقام فقط (بدون حروف عربية).';
  }
  if (!/^[A-Za-z0-9]+$/.test(raw)) {
    return 'الرقم السري يجب أن يتكون من حروف إنجليزية وأرقام فقط بدون رموز.';
  }
  if (raw.length < 6) {
    return 'الرقم السري يجب أن يتكون من 6 خانات على الأقل.';
  }
  if (!/[A-Za-z]/.test(raw)) {
    return 'الرقم السري يجب أن يحتوي على حرف إنجليزي واحد على الأقل مع الأرقام.';
  }
  if (!/[0-9]/.test(raw)) {
    return 'الرقم السري يجب أن يحتوي على رقم واحد على الأقل مع الحروف الإنجليزية.';
  }
  return '';
}

export function validateLoginPassword(password) {
  const raw = typeof password === 'string' ? password.trim() : '';
  if (!raw) {
    return 'يرجى إدخال الرقم السري.';
  }
  return '';
}

/**
 * إنشاء إعدادات متجر افتراضية جديدة بالكامل لحساب جديد
 * دون نسخ أي تخصيصات سابقة من ذاكرة الجهاز أو من أي حساب آخر.
 */
export function buildFreshStoreConfig({
  storeName = DEFAULT_STORE_CONFIG.initial.storeName,
  category = '',
  primaryColor = APP_BURGUNDY,
  logoUrl = '',
  tagline = '',
  phone = '',
} = {}) {
  const cleanName = (storeName || '').trim() || DEFAULT_STORE_CONFIG.initial.storeName;
  const cleanCategory = (category || '').trim();
  const cleanColor =
    typeof primaryColor === 'string' && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(primaryColor.trim())
      ? primaryColor.trim()
      : APP_BURGUNDY;
  const cleanLogo = typeof logoUrl === 'string' ? logoUrl.trim() : '';
  const cleanTagline =
    (tagline || '').trim() ||
    (cleanCategory
      ? `${cleanCategory} • جودة وتوصيل سريع`
      : DEFAULT_STORE_CONFIG.initial.tagline);
  const cleanPhone = typeof phone === 'string' ? phone.trim() : '';

  return mergeStoreConfig({
    initial: {
      ...DEFAULT_STORE_CONFIG.initial,
      storeName: cleanName,
      category: cleanCategory,
      primaryColor: cleanColor,
      btnBorderColor: cleanColor,
      logoUrl: cleanLogo,
      tagline: cleanTagline,
    },
    header: {
      ...DEFAULT_STORE_CONFIG.header,
      announcementBar: {
        ...DEFAULT_STORE_CONFIG.header.announcementBar,
        bgColor: cleanColor,
      },
    },
    hero: {
      ...DEFAULT_STORE_CONFIG.hero,
      buttons: DEFAULT_STORE_CONFIG.hero.buttons.map((btn, idx) =>
        idx === 0
          ? { ...btn, bgColor: cleanColor, borderColor: cleanColor }
          : { ...btn }
      ),
    },
    products: { ...DEFAULT_STORE_CONFIG.products },
    productDetails: { ...DEFAULT_STORE_CONFIG.productDetails },
    cart: { ...DEFAULT_STORE_CONFIG.cart },
    checkout: { ...DEFAULT_STORE_CONFIG.checkout },
    footer: {
      ...DEFAULT_STORE_CONFIG.footer,
      phones: cleanPhone
        ? [{ id: 'ph-1', number: cleanPhone, label: 'خدمة الزبائن' }]
        : [],
      branches: [],
      socials: DEFAULT_STORE_CONFIG.footer.socials.map((s) => ({ ...s })),
    },
  });
}
