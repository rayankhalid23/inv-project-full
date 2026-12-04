// ============================================================================
// قوالب الحواف السلسة والمختارة بعناية للمتجر الإلكتروني
// 10 قوالب للحافة السفلية لصورة الواجهة الرئيسية (Hero Bottom Edge)
// 8 قوالب للحافة العلوية للتذييل (Footer Top Edge)
// جميع المنحنيات مصممة بمسارات SVG دقيقة (Cubic/Quadratic Bezier) لحواف ناعمة تماماً
// ============================================================================

export const DEFAULT_HERO_EDGE_ID = 'smooth-arc';
export const DEFAULT_FOOTER_EDGE_ID = 'smooth-hill';

/**
 * 10 قوالب ناعمة ومختارة للحافة السفلية لصورة الواجهة الرئيسية
 * (تُملأ بلون خلفية المتجر لتمنح اندماجاً سلساً تماماً مع القسم التالي)
 */
export const HERO_BOTTOM_EDGE_TEMPLATES = [
  {
    id: 'smooth-arc',
    num: 1,
    name: 'قوس ناعم متوازن',
    style: 'كلاسيكي راقٍ',
    height: 36,
    layers: [
      { d: 'M0,16 Q720,124 1440,16 L1440,120 L0,120 Z', opacity: 1 },
    ],
  },
  {
    id: 'silk-wave',
    num: 2,
    name: 'موجة حريرية هادئة',
    style: 'انسيابي ناعم',
    height: 44,
    layers: [
      { d: 'M0,68 C360,128 1080,4 1440,64 L1440,120 L0,120 Z', opacity: 1 },
    ],
  },
  {
    id: 'deep-bowl',
    num: 3,
    name: 'قوس صاعد فخم',
    style: 'بوتيك فاخر',
    height: 40,
    layers: [
      { d: 'M0,104 Q720,-8 1440,104 L1440,120 L0,120 Z', opacity: 1 },
    ],
  },
  {
    id: 'editorial-dome',
    num: 4,
    name: 'قبة المجلات الفاخرة',
    style: 'أزياء وتحريري',
    height: 42,
    layers: [
      { d: 'M0,24 C240,118 1200,118 1440,24 L1440,120 L0,120 Z', opacity: 1 },
    ],
  },
  {
    id: 'ribbon-flow',
    num: 5,
    name: 'انسياب الشريط الثلاثي',
    style: 'إبداعي متناغم',
    height: 44,
    layers: [
      { d: 'M0,56 C240,116 480,16 720,66 C960,116 1200,16 1440,56 L1440,120 L0,120 Z', opacity: 1 },
    ],
  },
  {
    id: 'organic-horizon',
    num: 6,
    name: 'أفق الكثبان الطبيعي',
    style: 'عضوي دافئ',
    height: 46,
    layers: [
      { d: 'M0,88 C320,10 640,116 1020,46 C1220,12 1350,40 1440,62 L1440,120 L0,120 Z', opacity: 1 },
    ],
  },
  {
    id: 'minimal-round',
    num: 7,
    name: 'زوايا ناعمة فائقة',
    style: 'نظيف ومصقول',
    height: 34,
    layers: [
      { d: 'M0,0 C0,78 52,110 156,110 L1284,110 C1388,110 1440,78 1440,0 L1440,120 L0,120 Z', opacity: 1 },
    ],
  },
  {
    id: 'asym-sweep',
    num: 8,
    name: 'انسياب جانبي فاخر',
    style: 'انسياب طويل',
    height: 44,
    layers: [
      { d: 'M0,18 C280,104 820,118 1440,72 L1440,120 L0,120 Z', opacity: 1 },
    ],
  },
  {
    id: 'zen-ripple',
    num: 9,
    name: 'تموّج زِن هادئ',
    style: 'بسيط وهادئ',
    height: 30,
    layers: [
      {
        d: 'M0,66 Q180,32 360,66 T720,66 T1080,66 T1440,66 L1440,120 L0,120 Z',
        opacity: 1,
      },
    ],
  },
  {
    id: 'clean-straight',
    num: 10,
    name: 'خط مستقيم نقي',
    style: 'مينيمال صرف',
    height: 16,
    type: 'straight',
    layers: [],
  },
];

/**
 * 8 قوالب ناعمة ومختارة للحافة العلوية للتذييل (Footer Top Edge)
 * (تُملأ بلون خلفية التذييل لتندمج بسلاسة كاملة فوق خلفية المتجر)
 */
export const FOOTER_TOP_EDGE_TEMPLATES = [
  {
    id: 'smooth-hill',
    num: 1,
    name: 'قوس صاعد ناعم',
    style: 'كلاسيكي راقٍ',
    height: 36,
    layers: [
      { d: 'M0,96 Q720,-6 1440,96 L1440,120 L0,120 Z', opacity: 1 },
    ],
  },
  {
    id: 'silk-wave',
    num: 2,
    name: 'موجة حريرية راقية',
    style: 'انسيابي ناعم',
    height: 44,
    layers: [
      { d: 'M0,64 C360,4 1080,128 1440,60 L1440,120 L0,120 Z', opacity: 1 },
    ],
  },
  {
    id: 'soft-fade',
    num: 3,
    name: 'تدرج ذوباني ناعم',
    style: 'ذوبان سينمائي',
    height: 54,
    type: 'fade',
    layers: [],
  },
  {
    id: 'royal-crest',
    num: 4,
    name: 'تاج معماري ناعم',
    style: 'فخامة متوازنة',
    height: 42,
    layers: [
      { d: 'M0,98 C300,12 1140,12 1440,98 L1440,120 L0,120 Z', opacity: 1 },
    ],
  },
  {
    id: 'double-arc',
    num: 5,
    name: 'قوس مزدوج متداخل',
    style: 'عمق بصري',
    height: 46,
    layers: [
      { d: 'M0,66 Q720,-8 1440,66 L1440,120 L0,120 Z', opacity: 0.34 },
      { d: 'M0,96 Q720,16 1440,96 L1440,120 L0,120 Z', opacity: 1 },
    ],
  },
  {
    id: 'ultra-round',
    num: 6,
    name: 'استدارة فاخرة سلسة',
    style: 'نظيف ومصقول',
    height: 32,
    layers: [
      { d: 'M0,120 C0,42 52,12 160,12 L1280,12 C1388,12 1440,42 1440,120 Z', opacity: 1 },
    ],
  },
  {
    id: 'ribbon-crest',
    num: 7,
    name: 'شريط انسيابي متموج',
    style: 'إبداعي متناغم',
    height: 42,
    layers: [
      { d: 'M0,64 C240,12 480,114 720,60 C960,8 1200,114 1440,64 L1440,120 L0,120 Z', opacity: 1 },
    ],
  },
  {
    id: 'minimal-hairline',
    num: 8,
    name: 'مستقيم نقي مع تظليل',
    style: 'مينيمال صرف',
    height: 12,
    type: 'straight',
    layers: [],
  },
];

export function resolveHeroEdgeTemplate(id) {
  return (
    HERO_BOTTOM_EDGE_TEMPLATES.find((t) => t.id === id) ||
    HERO_BOTTOM_EDGE_TEMPLATES[0]
  );
}

export function resolveFooterEdgeTemplate(id) {
  return (
    FOOTER_TOP_EDGE_TEMPLATES.find((t) => t.id === id) ||
    FOOTER_TOP_EDGE_TEMPLATES[0]
  );
}
