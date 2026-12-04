import React, { useState } from 'react';
import { ChevronDown, Check, Sparkles } from 'lucide-react';
import {
  HERO_BOTTOM_EDGE_TEMPLATES,
  FOOTER_TOP_EDGE_TEMPLATES,
  resolveHeroEdgeTemplate,
  resolveFooterEdgeTemplate,
} from '../data/storeEdgeTemplates';

/**
 * فاصل حافة SVG سلس وعالي الدقة (بدون أي خطوط متعرجة أو فجوات 1px)
 * - position="hero-bottom": يُوضع أسفل صورة الواجهة الرئيسية ويُملأ بلون خلفية المتجر
 * - position="footer-top": يُوضع أعلى التذييل ويُملأ بلون خلفية التذييل
 */
export function StoreEdgeDivider({
  position = 'hero-bottom',
  templateId,
  fillColor,
  className = '',
}) {
  const isHero = position === 'hero-bottom';
  const tpl = isHero
    ? resolveHeroEdgeTemplate(templateId)
    : resolveFooterEdgeTemplate(templateId);

  if (tpl.type === 'straight') {
    if (isHero) return null;
    return (
      <div
        data-testid={`${position}-edge-divider`}
        data-edge-template={tpl.id}
        aria-hidden="true"
        className={`w-full pointer-events-none select-none ${className}`}
        style={{
          height: 6,
          background: `linear-gradient(180deg, transparent 0%, ${fillColor} 100%)`,
          opacity: 0.14,
        }}
      />
    );
  }

  if (tpl.type === 'fade') {
    return (
      <div
        data-testid={`${position}-edge-divider`}
        data-edge-template={tpl.id}
        aria-hidden="true"
        className={`w-full pointer-events-none select-none ${
          isHero ? 'absolute inset-x-0 -bottom-[1px] z-15' : 'relative -mb-[1px]'
        } ${className}`}
        style={{
          height: tpl.height || 56,
          background: `linear-gradient(180deg, transparent 0%, ${fillColor} 100%)`,
        }}
      />
    );
  }

  return (
    <div
      data-testid={`${position}-edge-divider`}
      data-edge-template={tpl.id}
      aria-hidden="true"
      className={`w-full overflow-hidden leading-none pointer-events-none select-none ${
        isHero ? 'absolute inset-x-0 -bottom-[1px] z-15' : 'relative -mb-[1px]'
      } ${className}`}
      style={{ height: tpl.height || 38 }}
    >
      <svg
        viewBox="0 0 1440 120"
        preserveAspectRatio="none"
        shapeRendering="geometricPrecision"
        className="block w-full h-full"
      >
        {(tpl.layers || []).map((layer, idx) => (
          <path
            key={idx}
            d={layer.d}
            fill={fillColor}
            fillOpacity={layer.opacity ?? 1}
          />
        ))}
      </svg>
    </div>
  );
}

/**
 * معاينة مصغّرة داخل بطاقة الاختيار في لوحة التخصيص
 */
function EdgeMiniPreview({ tpl, mode, topColor, bottomColor }) {
  const isHero = mode === 'hero';
  const fill = isHero ? bottomColor : bottomColor;

  return (
    <div
      className="relative w-full h-11 rounded-lg overflow-hidden border border-black/5"
      style={{
        background: isHero
          ? `linear-gradient(135deg, ${topColor} 0%, #5c3a2e 55%, #2a1d17 100%)`
          : topColor,
      }}
    >
      {tpl.type === 'fade' ? (
        <div
          className="absolute inset-x-0 bottom-0 h-7"
          style={{
            background: `linear-gradient(180deg, transparent 0%, ${fill} 100%)`,
          }}
        />
      ) : tpl.type === 'straight' ? (
        <div
          className="absolute inset-x-0 bottom-0 h-3"
          style={{ backgroundColor: fill }}
        />
      ) : (
        <>
          <svg
            viewBox="0 0 1440 120"
            preserveAspectRatio="none"
            shapeRendering="geometricPrecision"
            className="absolute inset-x-0 bottom-0 w-full h-6 block"
          >
            {(tpl.layers || []).map((layer, idx) => (
              <path
                key={idx}
                d={layer.d}
                fill={fill}
                fillOpacity={layer.opacity ?? 1}
              />
            ))}
          </svg>
        </>
      )}
    </div>
  );
}

/**
 * منتقي قوالب الحواف الـ 20 في لوحة التخصيص (BottomCustomizerSheet)
 */
export function EdgeTemplatePicker({
  mode = 'hero', // 'hero' | 'footer'
  value,
  onChange,
  storeBgColor = '#F6F1EA',
  footerBgColor = '#241914',
  primaryColor = '#800000',
}) {
  const [open, setOpen] = useState(false);
  const templates = mode === 'hero' ? HERO_BOTTOM_EDGE_TEMPLATES : FOOTER_TOP_EDGE_TEMPLATES;
  const activeTpl =
    mode === 'hero' ? resolveHeroEdgeTemplate(value) : resolveFooterEdgeTemplate(value);

  const title =
    mode === 'hero'
      ? `شكل الحافة السفلية للصورة (${templates.length} قوالب)`
      : `شكل الحافة العلوية للتذييل (${templates.length} قوالب)`;

  const topColor = mode === 'hero' ? primaryColor : storeBgColor;
  const bottomColor = mode === 'hero' ? storeBgColor : footerBgColor;

  return (
    <div
      data-testid={`edge-picker-${mode}`}
      className="rounded-xl border border-slate-200 bg-white overflow-hidden"
    >
      <button
        type="button"
        data-testid={`edge-picker-toggle-${mode}`}
        onClick={() => setOpen((v) => !v)}
        className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-right hover:bg-slate-50 transition cursor-pointer"
      >
        <div className="min-w-0">
          <span className="text-[12.5px] font-bold text-slate-800 flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-[#800000] shrink-0" />
            <span>{title}</span>
          </span>
          <span className="text-[11px] text-slate-500 block mt-0.5 truncate">
            المختار: #{activeTpl.num} {activeTpl.name} ({activeTpl.style})
          </span>
        </div>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div className="p-3 border-t border-slate-100 bg-slate-50/70 space-y-2.5">
          <p className="text-[11px] text-slate-500 leading-relaxed">
            اختر الشكل المناسب ليظهر مباشرةً في معاينة متجرك بحواف ناعمة وسلسة:
          </p>
          <div className="grid grid-cols-2 gap-2 max-h-72 overflow-y-auto no-scrollbar p-0.5">
            {templates.map((tpl) => {
              const selected = activeTpl.id === tpl.id;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  data-testid={`edge-opt-${mode}-${tpl.id}`}
                  onClick={() => onChange(tpl.id)}
                  className={`p-2 rounded-xl border text-right transition cursor-pointer flex flex-col gap-1.5 ${
                    selected
                      ? 'border-[#800000] bg-white ring-1 ring-[#800000] shadow-xs'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <EdgeMiniPreview
                    tpl={tpl}
                    mode={mode}
                    topColor={topColor}
                    bottomColor={bottomColor}
                  />
                  <div className="flex items-center justify-between gap-1 px-0.5">
                    <div className="min-w-0">
                      <span className="text-[11px] font-bold text-slate-800 block truncate">
                        {tpl.num}. {tpl.name}
                      </span>
                      <span className="text-[9.5px] text-slate-400 block truncate">
                        {tpl.style}
                      </span>
                    </div>
                    {selected && (
                      <span className="w-4 h-4 rounded-full bg-[#800000] text-white flex items-center justify-center shrink-0">
                        <Check className="w-2.5 h-2.5" />
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

export default StoreEdgeDivider;
