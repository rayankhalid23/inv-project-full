let builderFontsLoaded = false;

/**
 * تحميل خطوط مصمم المتجر الإضافية عند الحاجة فقط (Builder / Shop)
 * حتى لا تثقل تحميل صفحة الهبوط الرئيسية على الشبكات الضعيفة.
 */
export function loadBuilderFonts() {
  if (builderFontsLoaded || typeof document === 'undefined') return;
  builderFontsLoaded = true;

  const existing = document.getElementById('matjari-builder-fonts');
  if (existing) return;

  const link = document.createElement('link');
  link.id = 'matjari-builder-fonts';
  link.rel = 'stylesheet';
  link.href =
    'https://fonts.googleapis.com/css2?family=Alexandria:wght@400;600;700;900&family=Almarai:wght@400;700;800&family=Amiri:wght@400;700&family=Changa:wght@400;600;700;800&family=El+Messiri:wght@400;600;700&family=Inter:wght@400;600;700;900&family=Montserrat:wght@400;600;700;900&family=Noto+Kufi+Arabic:wght@400;600;700;900&family=Playfair+Display:wght@500;700;900&family=Plus+Jakarta+Sans:wght@400;600;700;800&family=Poppins:wght@400;600;700;900&family=Readex+Pro:wght@400;600;700&family=Rubik:wght@400;600;700;900&family=Space+Grotesk:wght@400;600;700&family=Vazirmatn:wght@400;600;700;900&display=swap';
  document.head.appendChild(link);
}
