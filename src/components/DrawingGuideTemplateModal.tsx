import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  Grid3x3,
  Layers,
  Minus,
  Move,
  Plus,
  RotateCcw,
  User,
  X,
} from 'lucide-react';
import {
  DRAWING_GRID_TEMPLATES,
  DrawingGuideMode,
  DrawingGuideOptions,
  GUIDE_COLOR_PRESETS,
  HEAD_PROPORTION_PRESETS,
  HeadProportionStyle,
  createDefaultDrawingGuideOptions,
  drawDrawingGuideToContext,
} from '../engine/drawingGuideEngine';

interface DrawingGuideTemplateModalProps {
  isOpen: boolean;
  initialMode: DrawingGuideMode;
  pageWidth: number;
  pageHeight: number;
  onClose: () => void;
  onInsert: (options: DrawingGuideOptions) => void;
}

const PROPORTION_STYLES: ReadonlyArray<{
  id: HeadProportionStyle;
  label: string;
  desc: string;
}> = [
  {id: 'circles', label: '丸重ね', desc: '正円の積み上げ（.5端数は足元カット）'},
  {id: 'scale', label: 'スケール形式', desc: '水平基準線と頭身番号目盛り'},
  {id: 'combined', label: '組み合わせ', desc: '正円＋スケール＋正中線＋体節目安'},
];

interface StepperSliderProps {
  label: string;
  valueLabel: string;
  value: number;
  min: number;
  max: number;
  step: number;
  buttonStep?: number;
  onChange: (next: number) => void;
}

const StepperSlider: React.FC<StepperSliderProps> = ({
  label,
  valueLabel,
  value,
  min,
  max,
  step,
  buttonStep = step,
  onChange,
}) => {
  const clampAndRound = (raw: number) => {
    const clamped = Math.min(max, Math.max(min, raw));
    const precision = step < 1 ? 10 : 1;
    return Math.round(clamped * precision) / precision;
  };

  const atMin = value <= min + 1e-6;
  const atMax = value >= max - 1e-6;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-zinc-700">{label}</span>
        <span className="font-mono font-semibold text-zinc-900">
          {valueLabel}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={atMin}
          onClick={() => onChange(clampAndRound(value - buttonStep))}
          aria-label={`${label}を減らす`}
          className="w-8 h-8 shrink-0 rounded-lg border border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-100 active:bg-zinc-200 disabled:opacity-40 disabled:pointer-events-none flex items-center justify-center transition-colors shadow-xs"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => onChange(clampAndRound(Number(e.target.value)))}
          className="flex-1 min-w-0 accent-zinc-900 h-2 cursor-pointer"
        />
        <button
          type="button"
          disabled={atMax}
          onClick={() => onChange(clampAndRound(value + buttonStep))}
          aria-label={`${label}を増やす`}
          className="w-8 h-8 shrink-0 rounded-lg border border-zinc-300 bg-white text-zinc-800 hover:bg-zinc-100 active:bg-zinc-200 disabled:opacity-40 disabled:pointer-events-none flex items-center justify-center transition-colors shadow-xs"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

export const DrawingGuideTemplateModal: React.FC<
  DrawingGuideTemplateModalProps
> = ({isOpen, initialMode, pageWidth, pageHeight, onClose, onInsert}) => {
  const [options, setOptions] = useState<DrawingGuideOptions>(() =>
    createDefaultDrawingGuideOptions(initialMode)
  );
  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [previewBoxWidth, setPreviewBoxWidth] = useState<number>(440);

  useEffect(() => {
    if (isOpen) {
      setOptions((prev) => ({
        ...prev,
        mode: initialMode,
      }));
    }
  }, [isOpen, initialMode]);

  // Measure actual preview box width so the 1:1 preview canvas has zero CSS aspect distortion
  useEffect(() => {
    if (!isOpen) return;
    const el = previewContainerRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.round(el.clientWidth);
      if (w >= 160) setPreviewBoxWidth(w);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [isOpen]);

  const selectedGridDef = useMemo(
    () =>
      DRAWING_GRID_TEMPLATES.find((t) => t.id === options.gridTemplate) ??
      DRAWING_GRID_TEMPLATES[0],
    [options.gridTemplate]
  );

  // Render live guide preview directly at 1:1 display size (never downscaled from high-res page pixels)
  useEffect(() => {
    if (!isOpen) return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const cssW = Math.max(240, previewBoxWidth);
    const cssH = 236;
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.fillStyle = '#F4F4F5';
    ctx.fillRect(0, 0, cssW, cssH);

    const safeW = Math.max(64, pageWidth);
    const safeH = Math.max(64, pageHeight);
    const pad = 14;
    const availW = cssW - pad * 2;
    const availH = cssH - pad * 2;
    const fitScale = Math.min(availW / safeW, availH / safeH);
    const drawW = Math.max(32, Math.round(safeW * fitScale));
    const drawH = Math.max(32, Math.round(safeH * fitScale));
    const offsetX = Math.round((cssW - drawW) * 0.5);
    const offsetY = Math.round((cssH - drawH) * 0.5);

    // Sheet drop shadow
    ctx.save();
    ctx.shadowColor = 'rgba(24, 24, 27, 0.14)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(offsetX, offsetY, drawW, drawH);
    ctx.restore();

    ctx.strokeStyle = '#D4D4D8';
    ctx.lineWidth = 1;
    ctx.strokeRect(offsetX + 0.5, offsetY + 0.5, drawW - 1, drawH - 1);

    // Draw guide directly at 1:1 preview display dimensions (drawW × drawH)
    // so fine lines, dashes, and proportion labels never blur or fade on high-DPI manuscripts.
    const previewOptions: DrawingGuideOptions = {
      ...options,
      lineWidthPx: Math.max(1, Math.min(2.8, 0.65 + options.lineWidthPx * 0.35)),
    };

    ctx.save();
    ctx.translate(offsetX, offsetY);
    ctx.globalAlpha = Math.max(0.1, Math.min(1, options.layerOpacity));

    if (options.mode === 'proportion' && options.insertMode === 'floating') {
      const boxH = Math.max(48, Math.round(drawH * 0.78));
      const boxW = Math.max(36, Math.min(drawW, Math.round(boxH * 0.56)));
      const bx = Math.round((drawW - boxW) * 0.5);
      const by = Math.round((drawH - boxH) * 0.5);
      ctx.save();
      ctx.translate(bx, by);
      drawDrawingGuideToContext(ctx, boxW, boxH, previewOptions, 1);
      ctx.strokeStyle = 'rgba(14, 165, 233, 0.78)';
      ctx.lineWidth = 1.25;
      ctx.setLineDash([4, 3]);
      ctx.strokeRect(0.5, 0.5, Math.max(1, boxW - 1), Math.max(1, boxH - 1));
      ctx.restore();
    } else {
      drawDrawingGuideToContext(ctx, drawW, drawH, previewOptions, 1);
    }

    ctx.restore();
    ctx.restore();
  }, [isOpen, pageWidth, pageHeight, options, previewBoxWidth]);

  if (!isOpen) return null;

  const handleConfirm = () => {
    onInsert(options);
    onClose();
  };

  const handleReset = () => {
    setOptions(createDefaultDrawingGuideOptions(options.mode));
  };

  const summaryLabel =
    options.mode === 'proportion'
      ? `${options.headCount} 頭身 · ${
          PROPORTION_STYLES.find((s) => s.id === options.proportionStyle)
            ?.label ?? ''
        }`
      : `${selectedGridDef.name} (${selectedGridDef.category})`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/35 backdrop-blur-[2px] p-4"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="w-full max-w-lg max-h-[92vh] flex flex-col rounded-2xl bg-white border border-zinc-200 shadow-2xl overflow-hidden text-zinc-900">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-200 bg-zinc-50/80 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            {options.mode === 'proportion' ? (
              <User className="w-4 h-4 text-sky-600 shrink-0" />
            ) : (
              <Grid3x3 className="w-4 h-4 text-sky-600 shrink-0" />
            )}
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-zinc-900 truncate">
                描画補助テンプレート
              </h2>
              <p className="text-[11px] text-zinc-500 truncate">
                {Math.round(pageWidth)} × {Math.round(pageHeight)} px ·{' '}
                {summaryLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/70 transition-colors"
            title="閉じる"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* High-contrast Mode Switcher */}
        <div className="px-4 pt-3 pb-2 bg-white border-b border-zinc-100 shrink-0">
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-100 border border-zinc-200">
            <button
              type="button"
              onClick={() => setOptions((prev) => ({...prev, mode: 'grid'}))}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                options.mode === 'grid'
                  ? 'bg-zinc-900 text-white shadow-sm'
                  : 'bg-transparent text-zinc-700 hover:bg-white/70 hover:text-zinc-950'
              }`}
            >
              <Grid3x3 className="w-3.5 h-3.5" />
              <span>補助グリッド</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setOptions((prev) => ({...prev, mode: 'proportion'}))
              }
              className={`flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-semibold transition-colors ${
                options.mode === 'proportion'
                  ? 'bg-zinc-900 text-white shadow-sm'
                  : 'bg-transparent text-zinc-700 hover:bg-white/70 hover:text-zinc-950'
              }`}
            >
              <User className="w-3.5 h-3.5" />
              <span>頭身テンプレート</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
          {/* Live 1:1 Canvas Preview */}
          <div
            ref={previewContainerRef}
            className="rounded-xl border border-zinc-200 bg-zinc-100 overflow-hidden flex flex-col items-center"
          >
            <canvas
              ref={previewCanvasRef}
              className="w-full h-[236px] block"
            />
          </div>

          {options.mode === 'grid' ? (
            <>
              {/* Grid Template Selector */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-zinc-800">
                    グリッド種類（平面・空間）
                  </span>
                  <span className="text-[11px] text-zinc-500 truncate">
                    {selectedGridDef.desc}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                  {DRAWING_GRID_TEMPLATES.map((tpl) => {
                    const active = options.gridTemplate === tpl.id;
                    return (
                      <button
                        key={tpl.id}
                        type="button"
                        onClick={() =>
                          setOptions((prev) => ({
                            ...prev,
                            gridTemplate: tpl.id,
                            divisions:
                              tpl.id === 'isometric'
                                ? Math.max(4, prev.divisions)
                                : prev.divisions,
                          }))
                        }
                        className={`px-2.5 py-2 rounded-xl border text-left transition-all ${
                          active
                            ? 'bg-zinc-900 border-zinc-900 text-white shadow-sm'
                            : 'bg-white border-zinc-200 text-zinc-800 hover:border-zinc-400 hover:bg-zinc-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-semibold truncate">
                            {tpl.shortName}
                          </span>
                          <span
                            className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                              active
                                ? 'bg-white/20 text-white'
                                : tpl.category === '空間'
                                ? 'bg-sky-50 text-sky-700'
                                : 'bg-zinc-100 text-zinc-600'
                            }`}
                          >
                            {tpl.category}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Grid Contextual Controls */}
              <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 space-y-3">
                {(options.gridTemplate === 'square-grid' ||
                  options.gridTemplate === 'isometric') && (
                  <div className="space-y-2.5">
                    <StepperSlider
                      label="グリッド分割数（短辺基準）"
                      valueLabel={`${options.divisions} 分割`}
                      value={options.divisions}
                      min={options.gridTemplate === 'isometric' ? 4 : 2}
                      max={32}
                      step={1}
                      buttonStep={1}
                      onChange={(next) =>
                        setOptions((prev) => ({...prev, divisions: next}))
                      }
                    />
                    {options.gridTemplate === 'square-grid' && (
                      <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={options.emphasizeEvery5}
                          onChange={(e) =>
                            setOptions((prev) => ({
                              ...prev,
                              emphasizeEvery5: e.target.checked,
                            }))
                          }
                          className="rounded border-zinc-300 accent-zinc-900"
                        />
                        <span>5マスごとに強調線（太線）を引く</span>
                      </label>
                    )}
                  </div>
                )}

                {options.gridTemplate === 'composition' && (
                  <p className="text-xs text-zinc-600 leading-relaxed">
                    三分割法（実線＋交点ドット）、黄金比 1:1.618（点線）、対角線（破線）、中央十字をページ全体に一括配置します。
                  </p>
                )}

                {(options.gridTemplate === 'persp-1pt' ||
                  options.gridTemplate === 'persp-2pt') && (
                  <div className="space-y-3">
                    <StepperSlider
                      label="アイレベル（地平線の高さ）"
                      valueLabel={`${Math.round(options.eyeLevelRatio * 100)}%`}
                      value={Math.round(options.eyeLevelRatio * 100)}
                      min={10}
                      max={90}
                      step={1}
                      buttonStep={5}
                      onChange={(next) =>
                        setOptions((prev) => ({
                          ...prev,
                          eyeLevelRatio: next / 100,
                        }))
                      }
                    />

                    {options.gridTemplate === 'persp-1pt' ? (
                      <StepperSlider
                        label="消失点（VP）の横位置"
                        valueLabel={`${Math.round(options.vp1XRatio * 100)}%`}
                        value={Math.round(options.vp1XRatio * 100)}
                        min={5}
                        max={95}
                        step={1}
                        buttonStep={5}
                        onChange={(next) =>
                          setOptions((prev) => ({
                            ...prev,
                            vp1XRatio: next / 100,
                          }))
                        }
                      />
                    ) : (
                      <StepperSlider
                        label="左右VPの広がり（50%超で画面外）"
                        valueLabel={`${Math.round(options.vp2Spread * 100)}%`}
                        value={Math.round(options.vp2Spread * 100)}
                        min={15}
                        max={140}
                        step={1}
                        buttonStep={5}
                        onChange={(next) =>
                          setOptions((prev) => ({
                            ...prev,
                            vp2Spread: next / 100,
                          }))
                        }
                      />
                    )}

                    <StepperSlider
                      label="パース放射線本数"
                      valueLabel={`${options.rayCount} 本`}
                      value={options.rayCount}
                      min={8}
                      max={options.gridTemplate === 'persp-2pt' ? 40 : 48}
                      step={2}
                      buttonStep={2}
                      onChange={(next) =>
                        setOptions((prev) => ({...prev, rayCount: next}))
                      }
                    />

                    <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={options.showDepthLines}
                        onChange={(e) =>
                          setOptions((prev) => ({
                            ...prev,
                            showDepthLines: e.target.checked,
                          }))
                        }
                        className="rounded border-zinc-300 accent-zinc-900"
                      />
                      <span>
                        {options.gridTemplate === 'persp-1pt'
                          ? '奥行き水平ガイド線を表示'
                          : '垂直補助線を表示'}
                      </span>
                    </label>
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              {/* Head-to-Body Proportion Controls */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-800">
                    頭身数（2.0〜9.0 頭身 / 0.5 刻み）
                  </span>
                  <span className="px-2 py-0.5 rounded-md bg-zinc-900 text-white text-xs font-mono font-semibold">
                    {options.headCount.toFixed(
                      options.headCount % 1 === 0 ? 0 : 1
                    )}{' '}
                    頭身
                  </span>
                </div>

                {/* Quick Presets */}
                <div className="grid grid-cols-6 gap-1.5">
                  {HEAD_PROPORTION_PRESETS.map((preset) => {
                    const active = Math.abs(options.headCount - preset) < 0.01;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() =>
                          setOptions((prev) => ({...prev, headCount: preset}))
                        }
                        className={`py-1.5 rounded-lg text-xs font-semibold font-mono border transition-colors ${
                          active
                            ? 'bg-zinc-900 border-zinc-900 text-white'
                            : 'bg-white border-zinc-200 text-zinc-700 hover:border-zinc-400 hover:bg-zinc-50'
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>

                <StepperSlider
                  label="頭身微調整"
                  valueLabel={`${options.headCount.toFixed(
                    options.headCount % 1 === 0 ? 0 : 1
                  )} 頭身`}
                  value={options.headCount}
                  min={2.0}
                  max={9.0}
                  step={0.5}
                  buttonStep={0.5}
                  onChange={(next) =>
                    setOptions((prev) => ({...prev, headCount: next}))
                  }
                />
              </div>

              {/* Proportion Visual Style */}
              <div className="space-y-2">
                <span className="text-xs font-semibold text-zinc-800">
                  表示形式
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {PROPORTION_STYLES.map((st) => {
                    const active = options.proportionStyle === st.id;
                    return (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() =>
                          setOptions((prev) => ({
                            ...prev,
                            proportionStyle: st.id,
                          }))
                        }
                        className={`px-2 py-2 rounded-xl border text-left transition-colors ${
                          active
                            ? 'bg-zinc-900 border-zinc-900 text-white'
                            : 'bg-white border-zinc-200 text-zinc-800 hover:border-zinc-400 hover:bg-zinc-50'
                        }`}
                      >
                        <div className="text-xs font-semibold">{st.label}</div>
                        <div
                          className={`text-[10px] leading-tight mt-0.5 ${
                            active ? 'text-zinc-300' : 'text-zinc-500'
                          }`}
                        >
                          {st.desc}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {options.proportionStyle === 'combined' && (
                  <label className="flex items-center gap-2 pt-1 text-xs text-zinc-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={options.showAnatomyLandmarks}
                      disabled={options.headCount < 3}
                      onChange={(e) =>
                        setOptions((prev) => ({
                          ...prev,
                          showAnatomyLandmarks: e.target.checked,
                        }))
                      }
                      className="rounded border-zinc-300 accent-zinc-900"
                    />
                    <span>
                      肩・腰・股・膝の目安線を表示
                      {options.headCount < 3 && '（3頭身以上で利用可）'}
                    </span>
                  </label>
                )}
              </div>
            </>
          )}

          {/* Shared Visual Appearance */}
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-zinc-700 shrink-0">
                ガイド色
              </span>
              <div className="flex items-center gap-1.5">
                {GUIDE_COLOR_PRESETS.map((c) => {
                  const active =
                    options.color.toLowerCase() === c.hex.toLowerCase();
                  return (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() =>
                        setOptions((prev) => ({...prev, color: c.hex}))
                      }
                      title={c.name}
                      className={`w-6 h-6 rounded-full border-2 transition-transform ${
                        active
                          ? 'border-zinc-900 scale-110 ring-2 ring-zinc-900/20'
                          : 'border-white shadow-sm hover:scale-105'
                      }`}
                      style={{backgroundColor: c.hex}}
                    />
                  );
                })}
              </div>
            </div>

            <div className="space-y-2.5">
              <StepperSlider
                label="線幅"
                valueLabel={`${options.lineWidthPx} px`}
                value={options.lineWidthPx}
                min={1}
                max={6}
                step={0.5}
                buttonStep={0.5}
                onChange={(next) =>
                  setOptions((prev) => ({...prev, lineWidthPx: next}))
                }
              />
              <StepperSlider
                label="不透明度"
                valueLabel={`${Math.round(options.layerOpacity * 100)}%`}
                value={Math.round(options.layerOpacity * 100)}
                min={15}
                max={100}
                step={5}
                buttonStep={5}
                onChange={(next) =>
                  setOptions((prev) => ({...prev, layerOpacity: next / 100}))
                }
              />
            </div>
          </div>

          {/* Insertion Mode Selector */}
          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-zinc-800">
              挿入方法
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  setOptions((prev) => ({...prev, insertMode: 'layer'}))
                }
                className={`p-2.5 rounded-xl border text-left transition-colors ${
                  options.insertMode === 'layer'
                    ? 'bg-sky-50 border-sky-500 text-sky-950'
                    : 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Layers className="w-3.5 h-3.5 shrink-0" />
                  <span>新規ガイドレイヤーへ即挿入</span>
                </div>
                <p className="text-[10px] text-zinc-500 mt-0.5 leading-snug">
                  ページ全体に即時配置（不透明度{' '}
                  {Math.round(options.layerOpacity * 100)}%・1手Undo）
                </p>
              </button>
              <button
                type="button"
                onClick={() =>
                  setOptions((prev) => ({...prev, insertMode: 'floating'}))
                }
                className={`p-2.5 rounded-xl border text-left transition-colors ${
                  options.insertMode === 'floating'
                    ? 'bg-sky-50 border-sky-500 text-sky-950'
                    : 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Move className="w-3.5 h-3.5 shrink-0" />
                  <span>フローティング仮配置</span>
                </div>
                <p className="text-[10px] text-zinc-500 mt-0.5 leading-snug">
                  移動・拡縮・回転で好きな位置に合わせてから確定
                </p>
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-zinc-200 bg-zinc-50/80 shrink-0">
          <button
            type="button"
            onClick={handleReset}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/70 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>初期化</span>
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/70 transition-colors"
            >
              キャンセル
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              className="px-4 py-1.5 rounded-lg text-xs font-semibold bg-zinc-900 text-white hover:bg-zinc-800 shadow-sm transition-colors"
            >
              {options.insertMode === 'floating'
                ? '仮配置を開始'
                : 'ガイドレイヤーを挿入'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
