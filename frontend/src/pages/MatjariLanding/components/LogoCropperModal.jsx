import { useState, useRef, useEffect, useCallback } from 'react';
import { X, ZoomIn, ZoomOut, Move, RotateCcw, Maximize2, Minimize2, Check, ImagePlus } from 'lucide-react';
import {
  LOGO_STAGE_SIZE,
  LOGO_CROP_SIZE,
  LOGO_OUTPUT_SIZE,
  computeLogoLayout,
  exportCroppedLogoDataUrl,
} from '../utils/logoCropUtils';

function LogoCropperDialog({
  imageSrc,
  initialState = { zoom: 1, offsetX: 0, offsetY: 0 },
  onCancel,
  onApply,
  onChangeImage,
}) {
  const [imgSize, setImgSize] = useState({ width: 0, height: 0 });
  const [cropState, setCropState] = useState(() => ({
    zoom: initialState?.zoom || 1,
    offsetX: initialState?.offsetX || 0,
    offsetY: initialState?.offsetY || 0,
  }));
  const [isDragging, setIsDragging] = useState(false);

  const imgRef = useRef(null);
  const pointersRef = useRef(new Map());
  const dragStartRef = useRef(null);
  const pinchStartRef = useRef(null);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onCancel?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  const layout = computeLogoLayout({
    naturalWidth: imgSize.width || 400,
    naturalHeight: imgSize.height || 400,
    cropSize: LOGO_CROP_SIZE,
    stageSize: LOGO_STAGE_SIZE,
    zoom: cropState.zoom,
    offsetX: cropState.offsetX,
    offsetY: cropState.offsetY,
  });

  const updateCropState = useCallback(
    (updater) => {
      setCropState((prev) => {
        const draft = typeof updater === 'function' ? updater(prev) : updater;
        const next = computeLogoLayout({
          naturalWidth: imgSize.width || 400,
          naturalHeight: imgSize.height || 400,
          cropSize: LOGO_CROP_SIZE,
          stageSize: LOGO_STAGE_SIZE,
          zoom: draft.zoom,
          offsetX: draft.offsetX,
          offsetY: draft.offsetY,
        });
        return {
          zoom: Number(next.zoom.toFixed(2)),
          offsetX: Math.round(next.offsetX),
          offsetY: Math.round(next.offsetY),
        };
      });
    },
    [imgSize.width, imgSize.height]
  );

  const handlePointerDown = (e) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 1) {
      setIsDragging(true);
      dragStartRef.current = {
        clientX: e.clientX,
        clientY: e.clientY,
        offsetX: layout.offsetX,
        offsetY: layout.offsetY,
      };
      pinchStartRef.current = null;
    } else if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      pinchStartRef.current = {
        dist: Math.max(10, dist),
        zoom: layout.zoom,
        offsetX: layout.offsetX,
        offsetY: layout.offsetY,
      };
      dragStartRef.current = null;
    }
  };

  const handlePointerMove = (e) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const scaleFactor = dist / pinchStartRef.current.dist;
      updateCropState({
        zoom: pinchStartRef.current.zoom * scaleFactor,
        offsetX: pinchStartRef.current.offsetX,
        offsetY: pinchStartRef.current.offsetY,
      });
      return;
    }

    if (pointersRef.current.size === 1 && dragStartRef.current) {
      const dx = e.clientX - dragStartRef.current.clientX;
      const dy = e.clientY - dragStartRef.current.clientY;
      updateCropState((prev) => ({
        zoom: prev.zoom,
        offsetX: dragStartRef.current.offsetX + dx,
        offsetY: dragStartRef.current.offsetY + dy,
      }));
    }
  };

  const handlePointerUp = (e) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) {
      pinchStartRef.current = null;
    }
    if (pointersRef.current.size === 1) {
      const [remaining] = Array.from(pointersRef.current.values());
      dragStartRef.current = {
        clientX: remaining.x,
        clientY: remaining.y,
        offsetX: layout.offsetX,
        offsetY: layout.offsetY,
      };
    } else {
      dragStartRef.current = null;
      setIsDragging(false);
    }
  };

  const handleWheel = (e) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.12 : -0.12;
    updateCropState((prev) => ({ ...prev, zoom: prev.zoom + delta }));
  };

  const handleZoomStep = (delta) => {
    updateCropState((prev) => ({ ...prev, zoom: prev.zoom + delta }));
  };

  const handleConfirm = () => {
    const cropped = exportCroppedLogoDataUrl(imgRef.current, {
      cropSize: LOGO_CROP_SIZE,
      outputSize: LOGO_OUTPUT_SIZE,
      zoom: layout.zoom,
      offsetX: layout.offsetX,
      offsetY: layout.offsetY,
    });
    onApply?.(cropped || imageSrc, {
      zoom: layout.zoom,
      offsetX: layout.offsetX,
      offsetY: layout.offsetY,
    });
  };

  const zoomPercent = Math.round(layout.zoom * 100);

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-900/70 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-150"
      dir="rtl"
      onClick={() => onCancel?.()}
      role="dialog"
      aria-modal="true"
      aria-label="ضبط شعار المتجر"
    >
      <div
        className="w-full max-w-sm bg-white rounded-3xl p-5 shadow-2xl border border-slate-200 space-y-4 text-right"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2">
          <div>
            <h4 className="text-base font-black text-[#0F172A]">ضبط شعار المتجر</h4>
            <p className="text-[11px] font-semibold text-slate-500">
              كبّر أو صغّر وحرّك الصورة لإبراز الشعار داخل الإطار
            </p>
          </div>
          <button
            type="button"
            onClick={() => onCancel?.()}
            className="w-8 h-8 rounded-full hover:bg-slate-100 flex items-center justify-center text-slate-400 cursor-pointer"
            aria-label="إغلاق محرر الشعار"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* منطقة المعاينة التفاعلية والتحريك */}
        <div className="flex flex-col items-center gap-2">
          <div
            dir="ltr"
            data-testid="logo-cropper-stage"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
            style={{ width: LOGO_STAGE_SIZE, height: LOGO_STAGE_SIZE }}
            className={`relative rounded-2xl overflow-hidden border border-slate-200 bg-[radial-gradient(#e2e8f0_1px,transparent_1px)] [background-size:12px_12px] bg-white touch-none select-none ${
              isDragging ? 'cursor-grabbing' : 'cursor-grab'
            }`}
          >
            <img
              ref={imgRef}
              src={imageSrc}
              alt="معاينة شعار المتجر"
              draggable={false}
              onLoad={(e) => {
                const el = e.currentTarget;
                if (el.naturalWidth && el.naturalHeight) {
                  setImgSize({ width: el.naturalWidth, height: el.naturalHeight });
                }
              }}
              style={{
                position: 'absolute',
                left: `${layout.stageLeft}px`,
                top: `${layout.stageTop}px`,
                width: `${layout.drawW}px`,
                height: `${layout.drawH}px`,
                maxWidth: 'none',
                maxHeight: 'none',
                pointerEvents: 'none',
                userSelect: 'none',
              }}
            />

            {/* قناع إطار الشعار الدائري */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div
                style={{ width: LOGO_CROP_SIZE, height: LOGO_CROP_SIZE }}
                className="rounded-full border-2 border-white shadow-[0_0_0_9999px_rgba(15,23,42,0.52)] ring-1 ring-[#800000]/40"
              />
            </div>
          </div>

          <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
            <Move className="w-3.5 h-3.5 text-[#800000]" />
            <span>اسحب الصورة لتحريكها داخل الدائرة</span>
          </div>
        </div>

        {/* شريط التكبير والتصغير */}
        <div className="space-y-2 bg-slate-50 rounded-2xl p-3 border border-slate-200/80">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-700">التكبير والتصغير</span>
            <span className="font-black text-[#800000] tabular-nums" dir="ltr" data-testid="logo-zoom-value">
              {zoomPercent}%
            </span>
          </div>

          <div className="flex items-center gap-2" dir="ltr">
            <button
              type="button"
              onClick={() => handleZoomStep(-0.15)}
              disabled={layout.zoom <= layout.minZoom}
              className="w-9 h-9 rounded-xl bg-white border border-slate-200 hover:border-[#800000]/50 disabled:opacity-40 flex items-center justify-center text-slate-700 cursor-pointer shrink-0 transition"
              aria-label="تصغير الشعار"
            >
              <ZoomOut className="w-4 h-4" />
            </button>

            <input
              type="range"
              aria-label="مستوى تكبير الشعار"
              min={layout.minZoom}
              max={layout.maxZoom}
              step={0.02}
              value={layout.zoom}
              onChange={(e) =>
                updateCropState((prev) => ({ ...prev, zoom: Number(e.target.value) }))
              }
              className="flex-1 accent-[#800000] cursor-pointer"
            />

            <button
              type="button"
              onClick={() => handleZoomStep(0.15)}
              disabled={layout.zoom >= layout.maxZoom}
              className="w-9 h-9 rounded-xl bg-white border border-slate-200 hover:border-[#800000]/50 disabled:opacity-40 flex items-center justify-center text-slate-700 cursor-pointer shrink-0 transition"
              aria-label="تكبير الشعار"
            >
              <ZoomIn className="w-4 h-4" />
            </button>
          </div>

          {/* أزرار المساواة السريعة داخل الإطار */}
          <div className="grid grid-cols-3 gap-1.5 pt-1">
            <button
              type="button"
              onClick={() => updateCropState({ zoom: layout.fitZoom, offsetX: 0, offsetY: 0 })}
              className="h-8 px-2 rounded-lg bg-white border border-slate-200 hover:border-[#800000]/50 text-[11px] font-bold text-slate-700 flex items-center justify-center gap-1 cursor-pointer transition"
            >
              <Minimize2 className="w-3 h-3 text-[#800000]" />
              <span>احتواء كامل</span>
            </button>
            <button
              type="button"
              onClick={() => updateCropState({ zoom: 1, offsetX: 0, offsetY: 0 })}
              className="h-8 px-2 rounded-lg bg-white border border-slate-200 hover:border-[#800000]/50 text-[11px] font-bold text-slate-700 flex items-center justify-center gap-1 cursor-pointer transition"
            >
              <Maximize2 className="w-3 h-3 text-[#800000]" />
              <span>ملء الإطار</span>
            </button>
            <button
              type="button"
              onClick={() => updateCropState((prev) => ({ ...prev, offsetX: 0, offsetY: 0 }))}
              className="h-8 px-2 rounded-lg bg-white border border-slate-200 hover:border-[#800000]/50 text-[11px] font-bold text-slate-700 flex items-center justify-center gap-1 cursor-pointer transition"
            >
              <RotateCcw className="w-3 h-3 text-[#800000]" />
              <span>توسيط</span>
            </button>
          </div>
        </div>

        {/* زر تغيير الصورة من داخل واجهة تعديل الإطار */}
        {typeof onChangeImage === 'function' && (
          <label
            data-testid="cropper-change-image-btn"
            className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-white border border-dashed border-slate-300 hover:border-[#800000]/60 hover:bg-[#800000]/[0.03] text-slate-700 hover:text-[#800000] text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer"
          >
            <ImagePlus className="w-4 h-4 text-[#800000] shrink-0" />
            <span>تغيير الصورة</span>
            <input
              type="file"
              accept="image/*"
              className="hidden"
              data-testid="cropper-change-image-input"
              onChange={onChangeImage}
            />
          </label>
        )}

        {/* أزرار الحفظ والإلغاء */}
        <div className="flex items-center gap-2 pt-1">
          <button
            type="button"
            onClick={handleConfirm}
            className="flex-1 min-h-[44px] rounded-xl bg-[#800000] hover:bg-[#660000] text-white text-xs font-black flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer"
          >
            <Check className="w-4 h-4" />
            <span>اعتماد الشعار</span>
          </button>
          <button
            type="button"
            onClick={() => onCancel?.()}
            className="h-11 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition cursor-pointer"
          >
            إلغاء
          </button>
        </div>
      </div>
    </div>
  );
}

export default function LogoCropperModal({
  open,
  imageSrc,
  initialState,
  onCancel,
  onApply,
  onChangeImage,
}) {
  if (!open || !imageSrc) return null;
  const resetKey = `${imageSrc.length}:${imageSrc.slice(0, 32)}:${imageSrc.slice(-32)}:${initialState?.zoom ?? 1}:${initialState?.offsetX ?? 0}:${initialState?.offsetY ?? 0}`;
  return (
    <LogoCropperDialog
      key={resetKey}
      imageSrc={imageSrc}
      initialState={initialState}
      onCancel={onCancel}
      onApply={onApply}
      onChangeImage={onChangeImage}
    />
  );
}
