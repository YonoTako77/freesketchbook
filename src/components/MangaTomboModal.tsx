import React, {useEffect, useMemo, useRef, useState} from 'react';
import {BookOpen, Check, Ruler, X} from 'lucide-react';
import {
  MangaBindingDirection,
  MangaTomboSettings,
  createDefaultMangaTomboSettings,
  pixelsToMm,
} from '../types/sketchbook';
import {
  computeMangaTomboGeometry,
  drawMangaTombo,
} from '../engine/mangaEngine';

interface MangaTomboModalProps {
  isOpen: boolean;
  tombo: MangaTomboSettings;
  bindingDirection: MangaBindingDirection;
  pageWidth: number;
  pageHeight: number;
  dpi: number;
  isSpread: boolean;
  onClose: () => void;
  onSave: (
    nextTombo: MangaTomboSettings,
    nextBindingDirection: MangaBindingDirection,
    applyAsBookDefault: boolean
  ) => void;
}

export const MangaTomboModal: React.FC<MangaTomboModalProps> = ({
  isOpen,
  tombo,
  bindingDirection,
  pageWidth,
  pageHeight,
  dpi,
  isSpread,
  onClose,
  onSave,
}) => {
  const [draft, setDraft] = useState<MangaTomboSettings>(tombo);
  const [draftBinding, setDraftBinding] =
    useState<MangaBindingDirection>(bindingDirection);
  const [applyAsBookDefault, setApplyAsBookDefault] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setDraft(createDefaultMangaTomboSettings(tombo));
      setDraftBinding(bindingDirection);
      setApplyAsBookDefault(false);
    }
  }, [isOpen, tombo, bindingDirection]);

  const geom = useMemo(
    () =>
      computeMangaTomboGeometry(pageWidth, pageHeight, dpi, isSpread, {
        ...draft,
        enabled: true,
      }),
    [pageWidth, pageHeight, dpi, isSpread, draft]
  );

  // Render live tombo preview
  useEffect(() => {
    if (!isOpen) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = 360;
    const cssH = 210;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);

    // Subtle desk background
    ctx.fillStyle = '#F4F4F5';
    ctx.fillRect(0, 0, cssW, cssH);

    const pad = 16;
    const availW = cssW - pad * 2;
    const availH = cssH - pad * 2;
    const scale = Math.min(availW / pageWidth, availH / pageHeight);
    const drawW = pageWidth * scale;
    const drawH = pageHeight * scale;
    const offsetX = (cssW - drawW) * 0.5;
    const offsetY = (cssH - drawH) * 0.5;

    // Sheet shadow + white sheet
    ctx.save();
    ctx.shadowColor = 'rgba(24, 24, 27, 0.14)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(offsetX, offsetY, drawW, drawH);
    ctx.restore();

    ctx.strokeStyle = '#D4D4D8';
    ctx.lineWidth = 1;
    ctx.strokeRect(offsetX, offsetY, drawW, drawH);

    // Draw tombo in page world space
    ctx.save();
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);
    drawMangaTombo(ctx, {
      pageWidth,
      pageHeight,
      dpi,
      isSpread,
      tombo: draft,
      zoom: scale,
    });
    ctx.restore();

    // Binding direction hint label on preview
    if (isSpread) {
      ctx.fillStyle = 'rgba(24, 24, 27, 0.55)';
      ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      const leftLabel = draftBinding === 'rtl' ? 'P+1 (左)' : 'P (左)';
      const rightLabel = draftBinding === 'rtl' ? 'P (右)' : 'P+1 (右)';
      ctx.fillText(leftLabel, offsetX + drawW * 0.25, offsetY + drawH - 6);
      ctx.fillText(rightLabel, offsetX + drawW * 0.75, offsetY + drawH - 6);
    }

    ctx.restore();
  }, [isOpen, pageWidth, pageHeight, dpi, isSpread, draft, draftBinding]);

  if (!isOpen) return null;

  const updateField = <K extends keyof MangaTomboSettings>(
    key: K,
    value: MangaTomboSettings[K]
  ) => {
    setDraft((prev) => ({...prev, [key]: value}));
  };

  const handleApplyPreset = (preset: 'b5' | 'b4') => {
    if (preset === 'b5') {
      setDraft((prev) => ({
        ...prev,
        enabled: true,
        bleedMm: 3.0,
        innerMarginXMm: 20.0,
        innerMarginYMm: 20.0,
      }));
    } else {
      setDraft((prev) => ({
        ...prev,
        enabled: true,
        bleedMm: 3.0,
        innerMarginXMm: 25.0,
        innerMarginYMm: 35.0,
      }));
    }
  };

  const handleSave = () => {
    onSave(
      createDefaultMangaTomboSettings(draft),
      draftBinding,
      applyAsBookDefault
    );
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/35 backdrop-blur-[2px] p-4"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="w-full max-w-md max-h-[92vh] flex flex-col rounded-2xl bg-white border border-zinc-200 shadow-2xl overflow-hidden text-zinc-900">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-100 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-sky-50 border border-sky-200 text-sky-600 flex items-center justify-center">
              <Ruler className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold tracking-tight text-zinc-900">
                マンガ原稿トンボ設定
              </h2>
              <p className="text-[11px] text-zinc-500">
                {isSpread ? '見開きページ' : '単ページ'} · {pageWidth} ×{' '}
                {pageHeight} px ({dpi} dpi)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Live Preview */}
          <div className="space-y-2">
            <div className="rounded-xl border border-zinc-200 overflow-hidden bg-zinc-100 flex items-center justify-center">
              <canvas
                ref={canvasRef}
                className="w-full h-[210px] block"
                style={{maxWidth: 360}}
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] font-mono tabular-nums text-zinc-500">
              <span>
                仕上がり: {pixelsToMm(geom.finishRect.w, dpi)} ×{' '}
                {pixelsToMm(geom.finishRect.h, dpi)} mm
              </span>
              <span>
                基本枠:{' '}
                {pixelsToMm(
                  isSpread ? geom.rightInnerRect.w : geom.innerRect.w,
                  dpi
                )}{' '}
                ×{' '}
                {pixelsToMm(
                  isSpread ? geom.rightInnerRect.h : geom.innerRect.h,
                  dpi
                )}{' '}
                mm
                {isSpread ? ' (片面)' : ''}
              </span>
            </div>
          </div>

          {/* Master Toggle + Quick Presets */}
          <div className="flex items-center justify-between gap-2 rounded-xl bg-zinc-50 border border-zinc-200 px-3.5 py-2.5">
            <div>
              <div className="text-xs font-semibold text-zinc-900">
                このページにトンボ枠を表示
              </div>
              <div className="text-[10px] text-zinc-500">
                断ち切り・仕上がり・基本枠・コーナートンボを非破壊表示
              </div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={draft.enabled}
              onClick={() => updateField('enabled', !draft.enabled)}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                draft.enabled ? 'bg-sky-600' : 'bg-zinc-300'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                  draft.enabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-[11px] font-medium text-zinc-500 shrink-0">
              標準規格:
            </span>
            <button
              type="button"
              onClick={() => handleApplyPreset('b5')}
              className="flex-1 min-h-[30px] px-2 rounded-lg border border-zinc-200 bg-white text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
            >
              同人誌 B5 (3 / 20mm)
            </button>
            <button
              type="button"
              onClick={() => handleApplyPreset('b4')}
              className="flex-1 min-h-[30px] px-2 rounded-lg border border-zinc-200 bg-white text-[11px] font-medium text-zinc-700 hover:bg-zinc-50"
            >
              商業誌 B4 (3 / 25×35mm)
            </button>
          </div>

          {/* Numeric Dimensions */}
          <div className="grid grid-cols-3 gap-2">
            <label className="space-y-1">
              <span className="block text-[10px] font-medium text-zinc-500">
                塗り足し (mm)
              </span>
              <input
                type="number"
                min={0}
                max={20}
                step={0.5}
                value={draft.bleedMm}
                onChange={(e) =>
                  updateField('bleedMm', Math.max(0, Number(e.target.value) || 0))
                }
                className="w-full h-9 px-2.5 rounded-xl border border-zinc-200 bg-white text-xs font-mono tabular-nums text-zinc-900 focus:outline-none focus:border-zinc-900"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[10px] font-medium text-zinc-500">
                基本枠 左右 (mm)
              </span>
              <input
                type="number"
                min={0}
                max={80}
                step={1}
                value={draft.innerMarginXMm}
                onChange={(e) =>
                  updateField(
                    'innerMarginXMm',
                    Math.max(0, Number(e.target.value) || 0)
                  )
                }
                className="w-full h-9 px-2.5 rounded-xl border border-zinc-200 bg-white text-xs font-mono tabular-nums text-zinc-900 focus:outline-none focus:border-zinc-900"
              />
            </label>
            <label className="space-y-1">
              <span className="block text-[10px] font-medium text-zinc-500">
                基本枠 上下 (mm)
              </span>
              <input
                type="number"
                min={0}
                max={80}
                step={1}
                value={draft.innerMarginYMm}
                onChange={(e) =>
                  updateField(
                    'innerMarginYMm',
                    Math.max(0, Number(e.target.value) || 0)
                  )
                }
                className="w-full h-9 px-2.5 rounded-xl border border-zinc-200 bg-white text-xs font-mono tabular-nums text-zinc-900 focus:outline-none focus:border-zinc-900"
              />
            </label>
          </div>

          {/* Options */}
          <div className="space-y-2 pt-1 border-t border-zinc-100">
            <label className="flex items-center gap-2.5 text-xs text-zinc-700 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.includeCenterNodon}
                onChange={(e) =>
                  updateField('includeCenterNodon', e.target.checked)
                }
                className="rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
              />
              <span>見開きページの中央ノド線を表示する</span>
            </label>

            <label className="flex items-center gap-2.5 text-xs text-zinc-700 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.showOnExport}
                onChange={(e) => updateField('showOnExport', e.target.checked)}
                className="rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
              />
              <span>画像書き出し時にデフォルトでトンボ枠を含める</span>
            </label>

            <label className="flex items-center gap-2.5 text-xs text-zinc-700 cursor-pointer">
              <input
                type="checkbox"
                checked={applyAsBookDefault}
                onChange={(e) => setApplyAsBookDefault(e.target.checked)}
                className="rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
              />
              <span>この設定を新規ページのデフォルトにも適用する</span>
            </label>
          </div>

          {/* Book Binding Direction */}
          <div className="space-y-1.5 pt-2 border-t border-zinc-100">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-600">
              <BookOpen className="w-3.5 h-3.5 text-zinc-500" />
              <span>ブックの綴じ方向（PSD見開き分割順・コマ連動）</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  {id: 'rtl', label: '右綴じ（日本標準）'},
                  {id: 'ltr', label: '左綴じ（横書き）'},
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDraftBinding(opt.id)}
                  className={`min-h-[36px] px-3 rounded-xl border text-xs font-medium transition-colors ${
                    draftBinding === opt.id
                      ? 'bg-zinc-900 text-white border-zinc-900'
                      : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {/* Footer Actions */}
          <div className="flex items-center gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 min-h-[42px] rounded-xl border border-zinc-200 bg-white text-xs font-semibold text-zinc-700 hover:bg-zinc-50"
            >
              キャンセル
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="flex-[1.5] min-h-[42px] rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-zinc-800 flex items-center justify-center gap-1.5"
            >
              <Check className="w-4 h-4" />
              <span>設定を適用</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
