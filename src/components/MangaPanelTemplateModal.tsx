import React, {useEffect, useMemo, useRef, useState} from 'react';
import {LayoutGrid, Plus, X} from 'lucide-react';
import {
  MangaBindingDirection,
  MangaTomboSettings,
} from '../types/sketchbook';
import {
  MANGA_PANEL_TEMPLATES,
  MangaPanelFrameBasis,
  MangaPanelInsertOptions,
  MangaSpreadPanelTarget,
  computeMangaPanelRects,
  createDefaultMangaPanelOptions,
  drawMangaTombo,
} from '../engine/mangaEngine';

interface MangaPanelTemplateModalProps {
  isOpen: boolean;
  pageWidth: number;
  pageHeight: number;
  dpi: number;
  isSpread: boolean;
  bindingDirection: MangaBindingDirection;
  tombo: MangaTomboSettings;
  onClose: () => void;
  onInsert: (options: MangaPanelInsertOptions) => void;
}

export const MangaPanelTemplateModal: React.FC<MangaPanelTemplateModalProps> = ({
  isOpen,
  pageWidth,
  pageHeight,
  dpi,
  isSpread,
  bindingDirection,
  tombo,
  onClose,
  onInsert,
}) => {
  const [options, setOptions] = useState<MangaPanelInsertOptions>(() =>
    createDefaultMangaPanelOptions(bindingDirection)
  );
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setOptions((prev) => {
        const selectedTpl = MANGA_PANEL_TEMPLATES.find(
          (t) => t.id === prev.templateId
        );
        const safeTemplateId =
          selectedTpl?.spreadOnly && !isSpread ? 'grid-2x3' : prev.templateId;
        return {
          ...prev,
          templateId: safeTemplateId,
          mirrorForBinding: bindingDirection === 'ltr',
        };
      });
    }
  }, [isOpen, isSpread, bindingDirection]);

  const selectedTemplate = useMemo(
    () =>
      MANGA_PANEL_TEMPLATES.find((t) => t.id === options.templateId) ??
      MANGA_PANEL_TEMPLATES[0],
    [options.templateId]
  );

  const rects = useMemo(
    () =>
      computeMangaPanelRects({
        pageWidth,
        pageHeight,
        dpi,
        isSpread,
        tombo,
        options,
      }),
    [pageWidth, pageHeight, dpi, isSpread, tombo, options]
  );

  // Render live canvas preview
  useEffect(() => {
    if (!isOpen) return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = 380;
    const cssH = 220;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);

    ctx.save();
    ctx.scale(dpr, dpr);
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

    // White sheet with shadow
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

    ctx.save();
    ctx.translate(offsetX, offsetY);
    ctx.scale(scale, scale);

    // Subtle tombo guide (always show faint reference frame in modal so placement is clear)
    drawMangaTombo(ctx, {
      pageWidth,
      pageHeight,
      dpi,
      isSpread,
      tombo: {...tombo, enabled: true},
      zoom: scale,
      color: tombo.enabled
        ? 'rgba(14, 165, 233, 0.55)'
        : 'rgba(161, 161, 170, 0.4)',
    });

    // Draw panel borders
    const strokeW = Math.max(options.lineWidthPx, 1.35 / scale);
    ctx.strokeStyle = '#18181B';
    ctx.fillStyle = 'rgba(24, 24, 27, 0.035)';
    ctx.lineWidth = strokeW;
    ctx.lineJoin = 'miter';
    for (const r of rects) {
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeRect(r.x, r.y, r.w, r.h);
    }

    ctx.restore();

    // Spread page labels
    if (isSpread) {
      ctx.fillStyle = 'rgba(24, 24, 27, 0.5)';
      ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('左ページ', offsetX + drawW * 0.25, offsetY + drawH - 5);
      ctx.fillText('右ページ', offsetX + drawW * 0.75, offsetY + drawH - 5);
    }

    ctx.restore();
  }, [isOpen, pageWidth, pageHeight, dpi, isSpread, tombo, rects, options.lineWidthPx]);

  if (!isOpen) return null;

  const showSpreadSingleTarget = isSpread && !selectedTemplate.spreadOnly;

  const handleConfirm = () => {
    onInsert(options);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/35 backdrop-blur-[2px] p-4"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="w-full max-w-lg max-h-[92vh] flex flex-col rounded-2xl bg-white border border-zinc-200 shadow-2xl overflow-hidden text-zinc-900">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-100 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-zinc-100 border border-zinc-200 text-zinc-800 flex items-center justify-center">
              <LayoutGrid className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold tracking-tight text-zinc-900">
                コマ割りテンプレートを挿入
              </h2>
              <p className="text-[11px] text-zinc-500">
                新規「コマ枠」レイヤーを作成し、1ステップでアンドゥ可能に挿入します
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
          <div className="space-y-1.5">
            <div className="rounded-xl border border-zinc-200 overflow-hidden bg-zinc-100 flex items-center justify-center">
              <canvas
                ref={previewCanvasRef}
                className="w-full h-[220px] block"
                style={{maxWidth: 380}}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-zinc-500">
              <span className="font-medium text-zinc-700">
                {selectedTemplate.name}
              </span>
              <span className="font-mono tabular-nums">
                {rects.length} コマ · 線幅 {options.lineWidthPx}px
              </span>
            </div>
          </div>

          {/* 12 Template Grid */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-zinc-600">
              テンプレート選択（12種）
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
              {MANGA_PANEL_TEMPLATES.map((tpl) => {
                const disabled = Boolean(tpl.spreadOnly && !isSpread);
                const active = options.templateId === tpl.id;
                return (
                  <button
                    key={tpl.id}
                    type="button"
                    disabled={disabled}
                    onClick={() =>
                      setOptions((prev) => ({...prev, templateId: tpl.id}))
                    }
                    title={
                      disabled
                        ? '見開きページ専用のテンプレートです'
                        : tpl.desc
                    }
                    className={`min-h-[44px] px-2 py-1.5 rounded-xl border text-left transition-colors flex flex-col justify-between ${
                      active
                        ? 'bg-zinc-900 text-white border-zinc-900'
                        : disabled
                          ? 'bg-zinc-50 text-zinc-300 border-zinc-200/70 cursor-not-allowed'
                          : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                    }`}
                  >
                    <span
                      className={`text-[9px] font-medium leading-none ${
                        active
                          ? 'text-zinc-300'
                          : disabled
                            ? 'text-zinc-300'
                            : 'text-zinc-400'
                      }`}
                    >
                      {tpl.category}
                    </span>
                    <span className="text-[11px] font-semibold leading-tight mt-1 truncate">
                      {tpl.shortName}
                    </span>
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-zinc-500 leading-relaxed">
              {selectedTemplate.desc}
            </p>
          </div>

          {/* Spread Single-Page Targeting (when isSpread && single-page template) */}
          {showSpreadSingleTarget && (
            <div className="rounded-xl bg-sky-50/70 border border-sky-200/80 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-sky-900">
                  見開きページ内の挿入先（ノド跨ぎ防止）
                </span>
                <span className="text-[10px] text-sky-700">
                  単ページ系テンプレート
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    {id: 'right', label: '右ページのみ'},
                    {id: 'left', label: '左ページのみ'},
                    {id: 'both', label: '左右両ページ'},
                  ] as const
                ).map((t) => {
                  const active = options.spreadTarget === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() =>
                        setOptions((prev) => ({
                          ...prev,
                          spreadTarget: t.id as MangaSpreadPanelTarget,
                        }))
                      }
                      className={`min-h-[34px] px-2 rounded-lg border text-[11px] font-semibold transition-colors ${
                        active
                          ? 'bg-sky-600 text-white border-sky-600'
                          : 'bg-white text-sky-900 border-sky-200 hover:bg-sky-50'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-[10px] text-sky-800/80">
                中央ノド線（幅 50%）を跨がず、各ページの枠内に正確に配置されます。
              </p>
            </div>
          )}

          {/* Parameters */}
          <div className="grid grid-cols-3 gap-2.5 pt-1 border-t border-zinc-100">
            <label className="space-y-1">
              <span className="block text-[10px] font-medium text-zinc-500">
                枠線幅 (px)
              </span>
              <input
                type="number"
                min={1}
                max={20}
                step={1}
                value={options.lineWidthPx}
                onChange={(e) =>
                  setOptions((prev) => ({
                    ...prev,
                    lineWidthPx: Math.max(
                      1,
                      Math.min(20, Number(e.target.value) || 4)
                    ),
                  }))
                }
                className="w-full h-9 px-2.5 rounded-xl border border-zinc-200 bg-white text-xs font-mono tabular-nums focus:outline-none focus:border-zinc-900"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[10px] font-medium text-zinc-500">
                左右コマ間 (mm)
              </span>
              <input
                type="number"
                min={0}
                max={20}
                step={0.5}
                value={options.gutterXMm}
                onChange={(e) =>
                  setOptions((prev) => ({
                    ...prev,
                    gutterXMm: Math.max(
                      0,
                      Math.min(20, Number(e.target.value) || 0)
                    ),
                  }))
                }
                className="w-full h-9 px-2.5 rounded-xl border border-zinc-200 bg-white text-xs font-mono tabular-nums focus:outline-none focus:border-zinc-900"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[10px] font-medium text-zinc-500">
                上下コマ間 (mm)
              </span>
              <input
                type="number"
                min={0}
                max={30}
                step={0.5}
                value={options.gutterYMm}
                onChange={(e) =>
                  setOptions((prev) => ({
                    ...prev,
                    gutterYMm: Math.max(
                      0,
                      Math.min(30, Number(e.target.value) || 0)
                    ),
                  }))
                }
                className="w-full h-9 px-2.5 rounded-xl border border-zinc-200 bg-white text-xs font-mono tabular-nums focus:outline-none focus:border-zinc-900"
              />
            </label>
          </div>

          {/* Frame basis & toggles */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-zinc-600">
                配置基準枠
              </span>
              <div className="flex items-center gap-1 p-0.5 rounded-xl bg-zinc-100">
                {(
                  [
                    {id: 'inner', label: '基本枠基準'},
                    {id: 'finish', label: '仕上がり枠基準'},
                  ] as const
                ).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() =>
                      setOptions((prev) => ({
                        ...prev,
                        frameBasis: b.id as MangaPanelFrameBasis,
                      }))
                    }
                    className={`min-h-[30px] px-3 rounded-lg text-[11px] font-medium transition-colors ${
                      options.frameBasis === b.id
                        ? 'bg-zinc-900 text-white'
                        : 'text-zinc-600 hover:text-zinc-900'
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              {selectedTemplate.supportsTitleBox && (
                <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={options.includeYonkomaTitle}
                    onChange={(e) =>
                      setOptions((prev) => ({
                        ...prev,
                        includeYonkomaTitle: e.target.checked,
                      }))
                    }
                    className="rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
                  />
                  <span>タイトル枠を含める</span>
                </label>
              )}

              <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={options.mirrorForBinding}
                  onChange={(e) =>
                    setOptions((prev) => ({
                      ...prev,
                      mirrorForBinding: e.target.checked,
                    }))
                  }
                  className="rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
                />
                <span>
                  左右反転（現在:{' '}
                  {bindingDirection === 'rtl' ? '右綴じ' : '左綴じ'}）
                </span>
              </label>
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
              onClick={handleConfirm}
              className="flex-[1.8] min-h-[42px] rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-zinc-800 flex items-center justify-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              <span>「コマ枠」レイヤーを作成して挿入</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
