export const LOGO_STAGE_SIZE = 224;
export const LOGO_CROP_SIZE = 196;
export const LOGO_OUTPUT_SIZE = 400;
export const LOGO_MAX_ZOOM = 3.5;

/**
 * حساب أبعاد وموضع الشعار بدقة مطابقة بين شاشة المعاينة وملف التصدير (Canvas)
 */
export function computeLogoLayout({
  naturalWidth,
  naturalHeight,
  cropSize = LOGO_CROP_SIZE,
  stageSize = LOGO_STAGE_SIZE,
  zoom = 1,
  offsetX = 0,
  offsetY = 0,
}) {
  const nw = Math.max(1, Number(naturalWidth) || 1);
  const nh = Math.max(1, Number(naturalHeight) || 1);
  const baseScale = cropSize / Math.min(nw, nh);
  const fitZoom = Math.max(
    0.2,
    Math.min(1, Number((((cropSize * 0.88) / Math.max(nw, nh)) / baseScale).toFixed(2)))
  );
  const minZoom = Math.min(0.5, fitZoom);
  const clampedZoom = Math.min(LOGO_MAX_ZOOM, Math.max(minZoom, Number(zoom) || 1));

  const drawW = nw * baseScale * clampedZoom;
  const drawH = nh * baseScale * clampedZoom;

  const maxOffsetX = Math.max(cropSize * 0.45, drawW / 2);
  const maxOffsetY = Math.max(cropSize * 0.45, drawH / 2);
  const clampedOffsetX = Math.min(maxOffsetX, Math.max(-maxOffsetX, Number(offsetX) || 0));
  const clampedOffsetY = Math.min(maxOffsetY, Math.max(-maxOffsetY, Number(offsetY) || 0));

  const cropLeft = (cropSize - drawW) / 2 + clampedOffsetX;
  const cropTop = (cropSize - drawH) / 2 + clampedOffsetY;
  const pad = (stageSize - cropSize) / 2;

  return {
    baseScale,
    fitZoom,
    minZoom,
    maxZoom: LOGO_MAX_ZOOM,
    zoom: clampedZoom,
    offsetX: clampedOffsetX,
    offsetY: clampedOffsetY,
    drawW,
    drawH,
    cropLeft,
    cropTop,
    stageLeft: pad + cropLeft,
    stageTop: pad + cropTop,
  };
}

/**
 * تصدير الجزء الظاهر داخل الإطار كصورة عالية الدقة
 */
export function exportCroppedLogoDataUrl(
  img,
  {
    cropSize = LOGO_CROP_SIZE,
    outputSize = LOGO_OUTPUT_SIZE,
    zoom = 1,
    offsetX = 0,
    offsetY = 0,
    backgroundColor = null,
    quality = 0.88,
  } = {}
) {
  if (!img || !img.naturalWidth || !img.naturalHeight) return '';

  const layout = computeLogoLayout({
    naturalWidth: img.naturalWidth,
    naturalHeight: img.naturalHeight,
    cropSize,
    zoom,
    offsetX,
    offsetY,
  });

  const canvas = document.createElement('canvas');
  canvas.width = outputSize;
  canvas.height = outputSize;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const ratio = outputSize / cropSize;
  ctx.clearRect(0, 0, outputSize, outputSize);
  if (backgroundColor) {
    ctx.fillStyle = backgroundColor;
    ctx.fillRect(0, 0, outputSize, outputSize);
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    img,
    layout.cropLeft * ratio,
    layout.cropTop * ratio,
    layout.drawW * ratio,
    layout.drawH * ratio
  );

  // تفضيل WebP المضغوط مع الحفاظ على الشفافية عند عدم وجود خلفية صلبة
  try {
    const webpUrl = canvas.toDataURL('image/webp', quality);
    if (webpUrl && webpUrl.startsWith('data:image/webp')) {
      return webpUrl;
    }
  } catch {
    // fallback to PNG below
  }
  return canvas.toDataURL('image/png');
}

/**
 * قراءة ملف صورة كـ Data URL لعرضه وتعديله في نافذة القص والتكبير
 */
export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (!file) {
      resolve('');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error || new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

/**
 * تحويل Data URL إلى كائن File صالح للرفع عبر FormData والتخزين أوفلاين
 */
export function dataUrlToFile(dataUrl, baseName = 'cropped-image') {
  if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) {
    return null;
  }
  const [header, base64Data] = dataUrl.split(',');
  if (!base64Data) return null;
  const mimeMatch = header.match(/data:([^;]+);base64/i);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const ext = mime === 'image/webp' ? 'webp' : mime === 'image/jpeg' ? 'jpg' : 'png';
  const binary = atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  const safeBase = String(baseName || 'cropped-image').replace(/\.[^/.]+$/, '');
  return new File([bytes], `${safeBase}.${ext}`, { type: mime, lastModified: Date.now() });
}
