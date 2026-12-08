import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Check,
  Eye,
  GripHorizontal,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react';
import {DockPosition} from '../types/board';
import {
  FilterAdjustmentTab,
  GaussianBlurParams,
  HslAdjustmentParams,
  LayerAdjustmentKind,
  LayerAdjustmentSpec,
  LevelsParams,
  LineExtractParams,
  MAX_LEVEL_GAMMA,
  MAX_TONE_CURVE_POINTS,
  MIN_LEVEL_GAMMA,
  TONE_CURVE_PRESETS,
  ToneCurveChannel,
  ToneCurveParams,
  ToneCurvePoint,
  buildToneCurveLut,
  computeAutoLevelsFromHistogramBins,
  createDefaultGaussianBlurParams,
  createDefaultHslParams,
  createDefaultLevelsParams,
  createDefaultLineExtractParams,
  createDefaultToneCurveParams,
  createLineTightenLevelsParams,
  gammaToHandleRel,
  handleRelToGamma,
} from '../engine/layerAdjustmentEngine';

interface LayerAdjustmentPanelProps {
  kind: LayerAdjustmentKind;
  layerName: string;
  histogram: readonly number[];
  rawHistogramBins?: readonly number[];
  hasSelection: boolean;
  dockPosition: DockPosition;
  onUpdatePreview: (spec: LayerAdjustmentSpec) => void;
  onToggleCompareOriginal: (compareOriginal: boolean) => void;
  onApply: () => void;
  onCancel: () => void;
}

const CHANNEL_META: ReadonlyArray<{
  id: ToneCurveChannel;
  label: string;
  stroke: string;
}> = [
  {id: 'rgb', label: 'RGB', stroke: '#18181b'},
  {id: 'r', label: 'R', stroke: '#dc2626'},
  {id: 'g', label: 'G', stroke: '#16a34a'},
  {id: 'b', label: 'B', stroke: '#2563eb'},
];

const BLUR_QUICK_PRESETS = [1, 3, 8, 16] as const;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

interface ToneCurveEditorProps {
  params: ToneCurveParams;
  channel: ToneCurveChannel;
  histogram: readonly number[];
  onChangeChannel: (ch: ToneCurveChannel) => void;
  onChange: (next: ToneCurveParams) => void;
}

const DRAG_OUTSIDE_DELETE_MARGIN_PX = 24;

const ToneCurveEditor: React.FC<ToneCurveEditorProps> = ({
  params,
  channel,
  histogram,
  onChangeChannel,
  onChange,
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragIndexRef = useRef<number | null>(null);
  const dragOutsideRef = useRef(false);
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [isPendingOutsideDelete, setIsPendingOutsideDelete] = useState(false);

  const width = 284;
  const height = 168;
  const pad = 10;
  const plotW = width - pad * 2;
  const plotH = height - pad * 2;

  const points = params.curves[channel];
  const activeStroke =
    CHANNEL_META.find((c) => c.id === channel)?.stroke ?? '#18181b';

  const updateChannelPoints = useCallback(
    (nextPoints: ToneCurvePoint[]) => {
      onChange({
        curves: {
          ...params.curves,
          [channel]: nextPoints,
        },
      });
    },
    [channel, onChange, params.curves]
  );

  const handleRemovePoint = useCallback(
    (idx: number) => {
      if (idx <= 0 || idx >= points.length - 1) return;
      const next = points.filter((_, i) => i !== idx);
      updateChannelPoints(next);
      setActiveIndex(null);
      setIsPendingOutsideDelete(false);
    },
    [points, updateChannelPoints]
  );

  // Support Delete / Backspace to delete the currently selected interior point
  useEffect(() => {
    if (
      activeIndex === null ||
      activeIndex <= 0 ||
      activeIndex >= points.length - 1
    ) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      handleRemovePoint(activeIndex);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [activeIndex, points.length, handleRemovePoint]);

  const effectivePointsForPreview = useMemo(() => {
    if (
      isPendingOutsideDelete &&
      activeIndex !== null &&
      activeIndex > 0 &&
      activeIndex < points.length - 1
    ) {
      return points.filter((_, i) => i !== activeIndex);
    }
    return points;
  }, [activeIndex, isPendingOutsideDelete, points]);

  const curvePath = useMemo(() => {
    const lut = buildToneCurveLut(effectivePointsForPreview);
    const cmds: string[] = [];
    for (let i = 0; i < 256; i += 2) {
      const x = pad + (i / 255) * plotW;
      const y = pad + (1 - lut[i] / 255) * plotH;
      cmds.push(`${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
    }
    const lastX = pad + plotW;
    const lastY = pad + (1 - lut[255] / 255) * plotH;
    cmds.push(`L${lastX.toFixed(1)},${lastY.toFixed(1)}`);
    return cmds.join(' ');
  }, [effectivePointsForPreview, plotW, plotH]);

  const histogramPath = useMemo(() => {
    if (histogram.length === 0) return '';
    const cmds: string[] = [`M${pad},${pad + plotH}`];
    for (let i = 0; i < 256; i += 2) {
      const hVal = Math.max(histogram[i] ?? 0, histogram[i + 1] ?? 0);
      const x = pad + (i / 255) * plotW;
      const y = pad + plotH - clamp(hVal, 0, 1) * (plotH * 0.88);
      cmds.push(`L${x.toFixed(1)},${y.toFixed(1)}`);
    }
    cmds.push(`L${pad + plotW},${pad + plotH} Z`);
    return cmds.join(' ');
  }, [histogram, plotW, plotH]);

  const toNormCoords = (
    clientX: number,
    clientY: number
  ): {x: number; y: number; outsideDelete: boolean} => {
    const svg = svgRef.current;
    if (!svg) return {x: 0.5, y: 0.5, outsideDelete: false};
    const rect = svg.getBoundingClientRect();
    const dxOutside =
      clientX < rect.left
        ? rect.left - clientX
        : clientX > rect.right
          ? clientX - rect.right
          : 0;
    const dyOutside =
      clientY < rect.top
        ? rect.top - clientY
        : clientY > rect.bottom
          ? clientY - rect.bottom
          : 0;
    const outsideDelete =
      Math.max(dxOutside, dyOutside) > DRAG_OUTSIDE_DELETE_MARGIN_PX;

    const px = ((clientX - rect.left) / Math.max(1, rect.width)) * width;
    const py = ((clientY - rect.top) / Math.max(1, rect.height)) * height;
    return {
      x: clamp((px - pad) / plotW, 0, 1),
      y: clamp(1 - (py - pad) / plotH, 0, 1),
      outsideDelete,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button === 2) return;
    e.preventDefault();
    e.stopPropagation();
    const norm = toNormCoords(e.clientX, e.clientY);

    // Hit-test existing control points first
    let hitIdx = -1;
    let bestDist = 0.075;
    for (let i = 0; i < points.length; i++) {
      const d = Math.hypot(points[i].x - norm.x, points[i].y - norm.y);
      if (d < bestDist) {
        bestDist = d;
        hitIdx = i;
      }
    }

    dragOutsideRef.current = false;
    setIsPendingOutsideDelete(false);

    if (hitIdx >= 0) {
      dragIndexRef.current = hitIdx;
      setActiveIndex(hitIdx);
    } else if (points.length < MAX_TONE_CURVE_POINTS) {
      const clampedX = clamp(norm.x, 0.02, 0.98);
      const next = [...points, {x: clampedX, y: norm.y}].sort(
        (a, b) => a.x - b.x
      );
      const newIdx = next.findIndex(
        (p) => Math.abs(p.x - clampedX) < 1e-6 && Math.abs(p.y - norm.y) < 1e-6
      );
      updateChannelPoints(next);
      dragIndexRef.current = newIdx >= 0 ? newIdx : null;
      setActiveIndex(newIdx >= 0 ? newIdx : null);
    }

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
    }
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const idx = dragIndexRef.current;
    if (idx === null || idx < 0 || idx >= points.length) return;
    e.preventDefault();
    const norm = toNormCoords(e.clientX, e.clientY);
    const isInterior = idx > 0 && idx < points.length - 1;

    if (isInterior && norm.outsideDelete) {
      if (!dragOutsideRef.current) {
        dragOutsideRef.current = true;
        setIsPendingOutsideDelete(true);
      }
      return;
    }

    if (dragOutsideRef.current) {
      dragOutsideRef.current = false;
      setIsPendingOutsideDelete(false);
    }

    const next = points.map((p) => ({...p}));
    if (idx === 0) {
      // Left endpoint pinned to x = 0, y moves freely
      next[0] = {x: 0, y: norm.y};
    } else if (idx === next.length - 1) {
      // Right endpoint pinned to x = 1, y moves freely
      next[idx] = {x: 1, y: norm.y};
    } else {
      const minX = next[idx - 1].x + 0.02;
      const maxX = next[idx + 1].x - 0.02;
      next[idx] = {
        x: clamp(norm.x, minX, maxX),
        y: norm.y,
      };
    }
    updateChannelPoints(next);
  };

  const handlePointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    const idx = dragIndexRef.current;
    if (idx === null) return;
    const shouldDelete =
      dragOutsideRef.current && idx > 0 && idx < points.length - 1;
    dragIndexRef.current = null;
    dragOutsideRef.current = false;
    setIsPendingOutsideDelete(false);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
    if (shouldDelete) {
      handleRemovePoint(idx);
    }
  };

  const selectedPoint =
    activeIndex !== null && activeIndex >= 0 && activeIndex < points.length
      ? points[activeIndex]
      : null;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="grid grid-cols-4 gap-1 p-0.5 rounded-lg bg-zinc-100 flex-1">
          {CHANNEL_META.map((ch) => {
            const active = channel === ch.id;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => {
                  onChangeChannel(ch.id);
                  setActiveIndex(null);
                  setIsPendingOutsideDelete(false);
                }}
                className={`min-h-[26px] rounded-md text-[11px] font-semibold transition-colors ${
                  active
                    ? 'bg-white text-zinc-900 shadow-xs'
                    : 'text-zinc-500 hover:text-zinc-800'
                }`}
              >
                {ch.label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => {
            updateChannelPoints([
              {x: 0, y: 0},
              {x: 1, y: 1},
            ]);
            setActiveIndex(null);
            setIsPendingOutsideDelete(false);
          }}
          title="このチャンネルを直線に戻す"
          className="px-2 min-h-[26px] rounded-lg border border-zinc-200 text-[10px] font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 transition-colors shrink-0"
        >
          リセット
        </button>
      </div>

      {/* Quick tone curve presets (Linear / S-Curve / Brighter / Darker / Matte) */}
      <div className="grid grid-cols-5 gap-1">
        {TONE_CURVE_PRESETS.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => {
              updateChannelPoints(preset.points.map((p) => ({...p})));
              setActiveIndex(null);
              setIsPendingOutsideDelete(false);
            }}
            className="min-h-[24px] px-1 rounded-md border border-zinc-200 bg-white text-[10px] font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 transition-colors truncate"
          >
            {preset.label}
          </button>
        ))}
      </div>

      <div
        className={`rounded-xl border overflow-hidden transition-colors ${
          isPendingOutsideDelete
            ? 'border-red-300 bg-red-50/40'
            : 'border-zinc-200 bg-zinc-50'
        }`}
      >
        <svg
          ref={svgRef}
          viewBox={`0 0 ${width} ${height}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onContextMenu={(e) => e.preventDefault()}
          className="w-full h-auto block touch-none select-none cursor-crosshair"
          aria-label="トーンカーブグラフ"
        >
          {/* Background plot */}
          <rect
            x={pad}
            y={pad}
            width={plotW}
            height={plotH}
            fill="#ffffff"
            stroke="#e4e4e7"
            strokeWidth={1}
          />
          {/* Live luminance histogram */}
          {histogramPath && (
            <path d={histogramPath} fill="rgba(113, 113, 122, 0.14)" />
          )}
          {/* Quarter grid lines */}
          {[0.25, 0.5, 0.75].map((f) => (
            <g key={f}>
              <line
                x1={pad + f * plotW}
                y1={pad}
                x2={pad + f * plotW}
                y2={pad + plotH}
                stroke="#f4f4f5"
                strokeWidth={1}
              />
              <line
                x1={pad}
                y1={pad + f * plotH}
                x2={pad + plotW}
                y2={pad + f * plotH}
                stroke="#f4f4f5"
                strokeWidth={1}
              />
            </g>
          ))}
          {/* Identity diagonal reference */}
          <line
            x1={pad}
            y1={pad + plotH}
            x2={pad + plotW}
            y2={pad}
            stroke="#d4d4d8"
            strokeWidth={1}
            strokeDasharray="3 3"
          />
          {/* Evaluated spline curve */}
          <path
            d={curvePath}
            fill="none"
            stroke={activeStroke}
            strokeWidth={2}
            strokeLinecap="round"
          />
          {/* Control points */}
          {points.map((pt, idx) => {
            const cx = pad + pt.x * plotW;
            const cy = pad + (1 - pt.y) * plotH;
            const isSelected = activeIndex === idx;
            const isDeleting = isSelected && isPendingOutsideDelete;
            return (
              <circle
                key={`${idx}-${pt.x.toFixed(3)}`}
                cx={cx}
                cy={cy}
                r={isSelected ? 5.5 : 4.5}
                fill={
                  isDeleting
                    ? '#fee2e2'
                    : isSelected
                      ? activeStroke
                      : '#ffffff'
                }
                stroke={isDeleting ? '#dc2626' : activeStroke}
                strokeWidth={2}
                strokeDasharray={isDeleting ? '2 2' : undefined}
                opacity={isDeleting ? 0.65 : 1}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  handleRemovePoint(idx);
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  handleRemovePoint(idx);
                }}
              />
            );
          })}
        </svg>
      </div>

      {/* Selected point Input -> Output readout (0..255) & point count */}
      <div className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-zinc-50 border border-zinc-200/80 text-[10.5px]">
        {isPendingOutsideDelete ? (
          <span className="font-semibold text-red-600">
            指を離すとこの中間点を削除します
          </span>
        ) : selectedPoint ? (
          <span className="font-mono tabular-nums text-zinc-700">
            入力{' '}
            <strong className="text-zinc-900">
              {Math.round(selectedPoint.x * 255)}
            </strong>{' '}
            → 出力{' '}
            <strong className="text-zinc-900">
              {Math.round(selectedPoint.y * 255)}
            </strong>
          </span>
        ) : (
          <span className="text-zinc-500">
            点を選択すると 入力→出力 を表示
          </span>
        )}
        <span className="font-mono tabular-nums text-[10px] text-zinc-500 shrink-0">
          {points.length}/{MAX_TONE_CURVE_POINTS}点
        </span>
      </div>

      <p className="text-[10px] text-zinc-500 leading-snug">
        クリックで追加（最大16点）・中間点は枠外ドラッグ / Delete / 右クリックで削除
      </p>
    </div>
  );
};

interface LevelsEditorProps {
  levels: LevelsParams;
  histogram: readonly number[];
  rawHistogramBins?: readonly number[];
  onChange: (next: LevelsParams) => void;
}

type InputHandleId = 'black' | 'gamma' | 'white';
type OutputHandleId = 'outBlack' | 'outWhite';

const LevelsEditor: React.FC<LevelsEditorProps> = ({
  levels,
  histogram,
  rawHistogramBins,
  onChange,
}) => {
  const inputSvgRef = useRef<SVGSVGElement | null>(null);
  const outputSvgRef = useRef<SVGSVGElement | null>(null);
  const activeInputHandleRef = useRef<InputHandleId | null>(null);
  const activeOutputHandleRef = useRef<OutputHandleId | null>(null);
  const [draggingInput, setDraggingInput] = useState<InputHandleId | null>(null);
  const [draggingOutput, setDraggingOutput] = useState<OutputHandleId | null>(
    null
  );

  const width = 284;
  const histH = 74;
  const padX = 8;
  const trackW = width - padX * 2;

  const valToX = useCallback(
    (v: number) => padX + (clamp(v, 0, 255) / 255) * trackW,
    [trackW]
  );

  const clientXToVal = (
    svg: SVGSVGElement | null,
    clientX: number
  ): number => {
    if (!svg) return 0;
    const rect = svg.getBoundingClientRect();
    const px = ((clientX - rect.left) / Math.max(1, rect.width)) * width;
    return clamp(((px - padX) / trackW) * 255, 0, 255);
  };

  const gammaRel = gammaToHandleRel(levels.gamma);
  const gammaVal =
    levels.inputBlack + (levels.inputWhite - levels.inputBlack) * gammaRel;

  const inBlackX = valToX(levels.inputBlack);
  const gammaX = valToX(gammaVal);
  const inWhiteX = valToX(levels.inputWhite);
  const outBlackX = valToX(levels.outputBlack);
  const outWhiteX = valToX(levels.outputWhite);

  const histogramPath = useMemo(() => {
    if (histogram.length === 0) return '';
    const cmds: string[] = [`M${padX},${histH}`];
    for (let i = 0; i < 256; i += 2) {
      const val = Math.max(histogram[i] ?? 0, histogram[i + 1] ?? 0);
      const x = padX + (i / 255) * trackW;
      const y = histH - clamp(val, 0, 1) * (histH * 0.9);
      cmds.push(`L${x.toFixed(1)},${y.toFixed(1)}`);
    }
    cmds.push(`L${padX + trackW},${histH} Z`);
    return cmds.join(' ');
  }, [histogram, trackW]);

  const applyInputDrag = (handle: InputHandleId, rawVal: number) => {
    if (handle === 'black') {
      const nextBlack = Math.round(clamp(rawVal, 0, levels.inputWhite - 2));
      onChange({...levels, inputBlack: nextBlack});
    } else if (handle === 'white') {
      const nextWhite = Math.round(clamp(rawVal, levels.inputBlack + 2, 255));
      onChange({...levels, inputWhite: nextWhite});
    } else {
      const span = Math.max(2, levels.inputWhite - levels.inputBlack);
      const rel = clamp((rawVal - levels.inputBlack) / span, 0.001, 0.999);
      const nextGamma = handleRelToGamma(rel);
      onChange({...levels, gamma: nextGamma});
    }
  };

  const handleInputTrackPointerDown = (
    e: React.PointerEvent<SVGSVGElement>
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const rawVal = clientXToVal(inputSvgRef.current, e.clientX);
    const candidates: Array<{id: InputHandleId; dist: number}> = [
      {id: 'black', dist: Math.abs(rawVal - levels.inputBlack)},
      {id: 'gamma', dist: Math.abs(rawVal - gammaVal)},
      {id: 'white', dist: Math.abs(rawVal - levels.inputWhite)},
    ];
    candidates.sort((a, b) => a.dist - b.dist);
    const chosen = candidates[0].id;
    activeInputHandleRef.current = chosen;
    setDraggingInput(chosen);
    applyInputDrag(chosen, rawVal);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const handleInputTrackPointerMove = (
    e: React.PointerEvent<SVGSVGElement>
  ) => {
    const handle = activeInputHandleRef.current;
    if (!handle) return;
    e.preventDefault();
    const rawVal = clientXToVal(inputSvgRef.current, e.clientX);
    applyInputDrag(handle, rawVal);
  };

  const handleInputTrackPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!activeInputHandleRef.current) return;
    activeInputHandleRef.current = null;
    setDraggingInput(null);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const applyOutputDrag = (handle: OutputHandleId, rawVal: number) => {
    const v = Math.round(clamp(rawVal, 0, 255));
    if (handle === 'outBlack') {
      onChange({...levels, outputBlack: v});
    } else {
      onChange({...levels, outputWhite: v});
    }
  };

  const handleOutputTrackPointerDown = (
    e: React.PointerEvent<SVGSVGElement>
  ) => {
    e.preventDefault();
    e.stopPropagation();
    const rawVal = clientXToVal(outputSvgRef.current, e.clientX);
    const distB = Math.abs(rawVal - levels.outputBlack);
    const distW = Math.abs(rawVal - levels.outputWhite);
    const chosen: OutputHandleId = distB <= distW ? 'outBlack' : 'outWhite';
    activeOutputHandleRef.current = chosen;
    setDraggingOutput(chosen);
    applyOutputDrag(chosen, rawVal);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const handleOutputTrackPointerMove = (
    e: React.PointerEvent<SVGSVGElement>
  ) => {
    const handle = activeOutputHandleRef.current;
    if (!handle) return;
    e.preventDefault();
    const rawVal = clientXToVal(outputSvgRef.current, e.clientX);
    applyOutputDrag(handle, rawVal);
  };

  const handleOutputTrackPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!activeOutputHandleRef.current) return;
    activeOutputHandleRef.current = null;
    setDraggingOutput(null);
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const handleAutoLevels = () => {
    const sourceBins =
      rawHistogramBins && rawHistogramBins.length === 256
        ? rawHistogramBins
        : histogram.map((v) => Math.round(v * 1000));
    onChange(computeAutoLevelsFromHistogramBins(sourceBins, 0.005));
  };

  return (
    <div className="space-y-2.5">
      {/* One-Click Actions: Auto (0.5% clip) / White-clip Line Tighten / Reset Levels */}
      <div className="grid grid-cols-3 gap-1">
        <button
          type="button"
          onClick={handleAutoLevels}
          title="輝度分布の上下0.5%をクリップして自動コントラスト補正"
          className="min-h-[26px] px-1.5 rounded-lg border border-zinc-300 bg-white text-[10.5px] font-semibold text-zinc-800 hover:bg-zinc-100 transition-colors truncate"
        >
          自動補正
        </button>
        <button
          type="button"
          onClick={() => onChange(createLineTightenLevelsParams())}
          title="紙の白飛ばしと鉛筆・線画の黒締めを一括適用"
          className="min-h-[26px] px-1.5 rounded-lg border border-zinc-300 bg-white text-[10.5px] font-semibold text-zinc-800 hover:bg-zinc-100 transition-colors truncate"
        >
          白飛ばし・線締め
        </button>
        <button
          type="button"
          onClick={() => onChange(createDefaultLevelsParams())}
          className="min-h-[26px] px-1.5 rounded-lg border border-zinc-200 bg-zinc-50 text-[10.5px] font-medium text-zinc-700 hover:bg-zinc-100 transition-colors truncate"
        >
          レベル戻す
        </button>
      </div>

      {/* 256-bin Histogram + Interactive 3-Handle Input Slider */}
      <div className="rounded-xl border border-zinc-200 bg-white overflow-hidden">
        <svg
          ref={inputSvgRef}
          viewBox={`0 0 ${width} ${histH + 22}`}
          onPointerDown={handleInputTrackPointerDown}
          onPointerMove={handleInputTrackPointerMove}
          onPointerUp={handleInputTrackPointerUp}
          onPointerCancel={handleInputTrackPointerUp}
          className="w-full h-auto block touch-none select-none cursor-ew-resize"
          aria-label="輝度ヒストグラムと入力レベルハンドル"
        >
          {/* Plot background & quarter guides */}
          <rect x={padX} y={0} width={trackW} height={histH} fill="#fafafa" />
          {[0.25, 0.5, 0.75].map((f) => (
            <line
              key={f}
              x1={padX + f * trackW}
              y1={0}
              x2={padX + f * trackW}
              y2={histH}
              stroke="#e4e4e7"
              strokeWidth={1}
            />
          ))}

          {/* 256-bin luminance histogram */}
          {histogramPath && (
            <path d={histogramPath} fill="#27272a" opacity={0.34} />
          )}

          {/* Shaded clipped regions */}
          <rect
            x={padX}
            y={0}
            width={Math.max(0, inBlackX - padX)}
            height={histH}
            fill="rgba(24, 24, 27, 0.14)"
          />
          <rect
            x={inWhiteX}
            y={0}
            width={Math.max(0, padX + trackW - inWhiteX)}
            height={histH}
            fill="rgba(24, 24, 27, 0.14)"
          />

          {/* Vertical marker lines */}
          <line
            x1={inBlackX}
            y1={0}
            x2={inBlackX}
            y2={histH}
            stroke="#18181b"
            strokeWidth={1.25}
          />
          <line
            x1={gammaX}
            y1={0}
            x2={gammaX}
            y2={histH}
            stroke="#71717a"
            strokeWidth={1}
            strokeDasharray="2 2"
          />
          <line
            x1={inWhiteX}
            y1={0}
            x2={inWhiteX}
            y2={histH}
            stroke="#2563eb"
            strokeWidth={1.25}
          />

          {/* Track baseline */}
          <line
            x1={padX}
            y1={histH + 1}
            x2={padX + trackW}
            y2={histH + 1}
            stroke="#d4d4d8"
            strokeWidth={1.5}
          />

          {/* Input Black Triangle Handle */}
          <polygon
            points={`${inBlackX},${histH + 2} ${inBlackX - 6.5},${histH + 16} ${inBlackX + 6.5},${histH + 16}`}
            fill="#18181b"
            stroke={draggingInput === 'black' ? '#2563eb' : '#18181b'}
            strokeWidth={draggingInput === 'black' ? 2 : 1.2}
          />
          {/* Midtone Gamma Triangle Handle */}
          <polygon
            points={`${gammaX},${histH + 2} ${gammaX - 6},${histH + 16} ${gammaX + 6},${histH + 16}`}
            fill="#71717a"
            stroke={draggingInput === 'gamma' ? '#2563eb' : '#27272a'}
            strokeWidth={draggingInput === 'gamma' ? 2 : 1.2}
          />
          {/* Input White Triangle Handle */}
          <polygon
            points={`${inWhiteX},${histH + 2} ${inWhiteX - 6.5},${histH + 16} ${inWhiteX + 6.5},${histH + 16}`}
            fill="#ffffff"
            stroke={draggingInput === 'white' ? '#2563eb' : '#18181b'}
            strokeWidth={draggingInput === 'white' ? 2 : 1.5}
          />
        </svg>
      </div>

      {/* Input Numeric Spinboxes (Bidirectional Sync) */}
      <div className="grid grid-cols-3 gap-1.5">
        <label className="space-y-0.5">
          <span className="block text-[10px] font-medium text-zinc-500">
            入力黒
          </span>
          <input
            type="number"
            min={0}
            max={Math.max(0, levels.inputWhite - 2)}
            step={1}
            value={levels.inputBlack}
            onChange={(e) => {
              const raw = Number(e.target.value);
              if (!Number.isFinite(raw)) return;
              onChange({
                ...levels,
                inputBlack: Math.round(clamp(raw, 0, levels.inputWhite - 2)),
              });
            }}
            className="w-full h-7 px-2 rounded-lg border border-zinc-200 bg-white text-[11px] font-mono tabular-nums text-zinc-900 focus:outline-none focus:border-zinc-900"
          />
        </label>

        <label className="space-y-0.5">
          <span className="block text-[10px] font-medium text-zinc-500">
            ガンマ
          </span>
          <input
            type="number"
            min={MIN_LEVEL_GAMMA}
            max={MAX_LEVEL_GAMMA}
            step={0.05}
            value={Number(levels.gamma.toFixed(2))}
            onChange={(e) => {
              const raw = Number(e.target.value);
              if (!Number.isFinite(raw)) return;
              onChange({
                ...levels,
                gamma:
                  Math.round(clamp(raw, MIN_LEVEL_GAMMA, MAX_LEVEL_GAMMA) * 100) /
                  100,
              });
            }}
            className="w-full h-7 px-2 rounded-lg border border-zinc-200 bg-white text-[11px] font-mono tabular-nums text-zinc-900 focus:outline-none focus:border-zinc-900"
          />
        </label>

        <label className="space-y-0.5">
          <span className="block text-[10px] font-medium text-zinc-500">
            入力白
          </span>
          <input
            type="number"
            min={Math.min(255, levels.inputBlack + 2)}
            max={255}
            step={1}
            value={levels.inputWhite}
            onChange={(e) => {
              const raw = Number(e.target.value);
              if (!Number.isFinite(raw)) return;
              onChange({
                ...levels,
                inputWhite: Math.round(clamp(raw, levels.inputBlack + 2, 255)),
              });
            }}
            className="w-full h-7 px-2 rounded-lg border border-zinc-200 bg-white text-[11px] font-mono tabular-nums text-zinc-900 focus:outline-none focus:border-zinc-900"
          />
        </label>
      </div>

      {/* Output Gradient Bar + 2 Draggable Output Handles */}
      <div className="pt-1.5 border-t border-zinc-100 space-y-1.5">
        <div className="flex items-center justify-between text-[10px] font-medium text-zinc-500">
          <span>出力レベル</span>
          <span className="font-mono tabular-nums text-zinc-700">
            {levels.outputBlack} → {levels.outputWhite}
          </span>
        </div>

        <svg
          ref={outputSvgRef}
          viewBox={`0 0 ${width} 30`}
          onPointerDown={handleOutputTrackPointerDown}
          onPointerMove={handleOutputTrackPointerMove}
          onPointerUp={handleOutputTrackPointerUp}
          onPointerCancel={handleOutputTrackPointerUp}
          className="w-full h-auto block touch-none select-none cursor-ew-resize"
          aria-label="出力レベルハンドル"
        >
          <defs>
            <linearGradient id="levels-out-grad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#09090b" />
              <stop offset="100%" stopColor="#ffffff" />
            </linearGradient>
          </defs>
          <rect
            x={padX}
            y={2}
            width={trackW}
            height={11}
            rx={3}
            fill="url(#levels-out-grad)"
            stroke="#d4d4d8"
            strokeWidth={1}
          />
          <polygon
            points={`${outBlackX},14 ${outBlackX - 6},27 ${outBlackX + 6},27`}
            fill="#18181b"
            stroke={draggingOutput === 'outBlack' ? '#2563eb' : '#18181b'}
            strokeWidth={draggingOutput === 'outBlack' ? 2 : 1.2}
          />
          <polygon
            points={`${outWhiteX},14 ${outWhiteX - 6},27 ${outWhiteX + 6},27`}
            fill="#ffffff"
            stroke={draggingOutput === 'outWhite' ? '#2563eb' : '#18181b'}
            strokeWidth={draggingOutput === 'outWhite' ? 2 : 1.5}
          />
        </svg>

        <div className="grid grid-cols-2 gap-2">
          <label className="flex items-center gap-1.5">
            <span className="text-[10px] font-medium text-zinc-500 shrink-0">
              出力黒
            </span>
            <input
              type="number"
              min={0}
              max={255}
              step={1}
              value={levels.outputBlack}
              onChange={(e) => {
                const raw = Number(e.target.value);
                if (!Number.isFinite(raw)) return;
                onChange({...levels, outputBlack: Math.round(clamp(raw, 0, 255))});
              }}
              className="w-full h-7 px-2 rounded-lg border border-zinc-200 bg-white text-[11px] font-mono tabular-nums text-zinc-900 focus:outline-none focus:border-zinc-900"
            />
          </label>
          <label className="flex items-center gap-1.5">
            <span className="text-[10px] font-medium text-zinc-500 shrink-0">
              出力白
            </span>
            <input
              type="number"
              min={0}
              max={255}
              step={1}
              value={levels.outputWhite}
              onChange={(e) => {
                const raw = Number(e.target.value);
                if (!Number.isFinite(raw)) return;
                onChange({...levels, outputWhite: Math.round(clamp(raw, 0, 255))});
              }}
              className="w-full h-7 px-2 rounded-lg border border-zinc-200 bg-white text-[11px] font-mono tabular-nums text-zinc-900 focus:outline-none focus:border-zinc-900"
            />
          </label>
        </div>
      </div>
    </div>
  );
};

export const LayerAdjustmentPanel: React.FC<LayerAdjustmentPanelProps> = ({
  kind,
  layerName,
  histogram,
  rawHistogramBins,
  hasSelection,
  dockPosition,
  onUpdatePreview,
  onToggleCompareOriginal,
  onApply,
  onCancel,
}) => {
  const [activeKind, setActiveKind] = useState<LayerAdjustmentKind>(kind);
  const [toneSubTab, setToneSubTab] = useState<'levels' | 'tone-curve'>(
    'levels'
  );
  const [filterTab, setFilterTab] =
    useState<FilterAdjustmentTab>('gaussian-blur');
  const [compareOriginal, setCompareOriginal] = useState(false);

  // Per-adjustment parameter state (HSL + Levels + ToneCurve compose simultaneously via LUT)
  const [hsl, setHsl] = useState<HslAdjustmentParams>(createDefaultHslParams);
  const [toneCurve, setToneCurve] = useState<ToneCurveParams>(
    createDefaultToneCurveParams
  );
  const [curveChannel, setCurveChannel] = useState<ToneCurveChannel>('rgb');
  const [levels, setLevels] = useState<LevelsParams>(createDefaultLevelsParams);
  const [blur, setBlur] = useState<GaussianBlurParams>(
    createDefaultGaussianBlurParams
  );
  const [lineExtract, setLineExtract] = useState<LineExtractParams>(
    createDefaultLineExtractParams
  );

  // Floating draggable panel position (default offset cleanly away from the dock)
  const [pos, setPos] = useState<{x: number; y: number}>(() => {
    if (typeof window === 'undefined') return {x: 88, y: 72};
    const panelW = 328;
    const vw = window.innerWidth;
    if (dockPosition === 'left') {
      return {x: Math.max(16, vw - panelW - 20), y: 68};
    }
    if (dockPosition === 'right') {
      return {x: 20, y: 68};
    }
    if (dockPosition === 'top') {
      return {x: Math.max(16, vw - panelW - 20), y: 84};
    }
    return {x: Math.max(16, vw - panelW - 20), y: 64};
  });
  const dragRef = useRef<{
    pointerId: number;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
  } | null>(null);

  // Sync external kind change if panel is re-triggered
  useEffect(() => {
    setActiveKind(kind);
  }, [kind]);

  const currentSpec: LayerAdjustmentSpec = useMemo(() => {
    if (activeKind === 'color') {
      return {
        type: 'color-combined',
        params: {hsl, levels, toneCurve},
      };
    }
    if (filterTab === 'gaussian-blur') {
      return {type: 'gaussian-blur', params: blur};
    }
    return {type: 'line-extract', params: lineExtract};
  }, [activeKind, filterTab, hsl, toneCurve, levels, blur, lineExtract]);

  // Immediate preview on open / tab switch, 60ms debounced preview on continuous slider/curve drag
  const lastTabKeyRef = useRef<string>('');
  const tabKey = `${activeKind}:${activeKind === 'color' ? 'color-combined' : filterTab}`;

  useEffect(() => {
    const isTabSwitch = lastTabKeyRef.current !== tabKey;
    lastTabKeyRef.current = tabKey;

    if (isTabSwitch) {
      onUpdatePreview(currentSpec);
      return;
    }

    const timerId = window.setTimeout(() => {
      onUpdatePreview(currentSpec);
    }, 60);
    return () => window.clearTimeout(timerId);
  }, [currentSpec, onUpdatePreview, tabKey]);

  const handleToggleCompare = useCallback(
    (checked: boolean) => {
      setCompareOriginal(checked);
      onToggleCompareOriginal(checked);
    },
    [onToggleCompareOriginal]
  );

  const handleResetCurrentTab = useCallback(() => {
    if (activeKind === 'color') {
      setHsl(createDefaultHslParams());
      setLevels(createDefaultLevelsParams());
      setToneCurve(createDefaultToneCurveParams());
    } else if (filterTab === 'gaussian-blur') {
      setBlur(createDefaultGaussianBlurParams());
    } else {
      setLineExtract(createDefaultLineExtractParams());
    }
    if (compareOriginal) {
      handleToggleCompare(false);
    }
  }, [activeKind, filterTab, compareOriginal, handleToggleCompare]);

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    dragRef.current = {
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: pos.x,
      startY: pos.y,
    };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  const handleHeaderPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const nextX = clamp(d.startX + (e.clientX - d.startClientX), 8, Math.max(8, vw - 336));
    const nextY = clamp(d.startY + (e.clientY - d.startClientY), 8, Math.max(8, vh - 120));
    setPos({x: nextX, y: nextY});
  };

  const handleHeaderPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    }
  };

  const hasHslChange =
    hsl.hue !== 0 || hsl.saturation !== 0 || hsl.lightness !== 0;

  return (
    <div
      data-ui-overlay="true"
      style={{left: pos.x, top: pos.y}}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      className="fixed z-40 w-[324px] max-w-[calc(100vw-16px)] max-h-[calc(100vh-24px)] flex flex-col rounded-2xl border border-zinc-200/90 bg-white/95 backdrop-blur-md shadow-2xl shadow-zinc-900/20 text-zinc-900 select-none"
      role="dialog"
      aria-label={activeKind === 'color' ? '色調補正' : '仕上げフィルタ'}
    >
      {/* Draggable Header */}
      <div
        onPointerDown={handleHeaderPointerDown}
        onPointerMove={handleHeaderPointerMove}
        onPointerUp={handleHeaderPointerUp}
        onPointerCancel={handleHeaderPointerUp}
        className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-zinc-100 cursor-grab active:cursor-grabbing shrink-0"
      >
        <div className="flex items-center gap-2 min-w-0">
          <GripHorizontal className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          {activeKind === 'color' ? (
            <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-700 shrink-0" />
          ) : (
            <Sparkles className="w-3.5 h-3.5 text-zinc-700 shrink-0" />
          )}
          <div className="min-w-0">
            <div className="text-xs font-semibold text-zinc-900 leading-tight truncate">
              {activeKind === 'color' ? '色調補正' : '仕上げフィルタ'}
            </div>
            <div className="text-[10px] text-zinc-500 truncate flex items-center gap-1">
              <span>{layerName}</span>
              {hasSelection && (
                <span className="text-blue-600 font-medium">・選択範囲内</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() =>
              setActiveKind((prev) => (prev === 'color' ? 'filter' : 'color'))
            }
            title={
              activeKind === 'color'
                ? '仕上げフィルタへ切替'
                : '色調補正へ切替'
            }
            className="px-2 min-h-[26px] rounded-lg border border-zinc-200 bg-zinc-50 text-[10px] font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 transition-colors"
          >
            {activeKind === 'color' ? 'フィルタ' : '色調補正'}
          </button>
          <button
            type="button"
            onClick={onCancel}
            aria-label="キャンセルして閉じる"
            className="w-7 h-7 flex items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Filter Sub-Tabs (Only in Filter mode; Color mode integrates HSV + Levels/ToneCurve segment) */}
      {activeKind === 'filter' && (
        <div className="px-3.5 pt-2.5 shrink-0">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-zinc-100">
            {(
              [
                {id: 'gaussian-blur', label: 'ガウスぼかし'},
                {id: 'line-extract', label: '線画抽出'},
              ] as const
            ).map((tab) => {
              const active = filterTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`min-h-[30px] rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-zinc-900 text-white shadow-xs'
                      : 'bg-white text-zinc-800 hover:bg-zinc-50 border border-zinc-200/80'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Scrollable Parameter Body */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3.5 py-3 space-y-3">
        {activeKind === 'color' && (
          <div className="space-y-3">
            {/* Compact Always-Available HSV / HSL Sliders */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold text-zinc-600">
                  色相・彩度・明度
                </span>
                {hasHslChange && (
                  <button
                    type="button"
                    onClick={() => setHsl(createDefaultHslParams())}
                    className="text-[10px] font-medium text-zinc-500 hover:text-zinc-900"
                  >
                    HSV戻す
                  </button>
                )}
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px] mb-0.5">
                  <span className="text-zinc-600 font-medium">色相</span>
                  <span className="font-mono tabular-nums text-zinc-900">
                    {hsl.hue > 0 ? `+${hsl.hue}°` : `${hsl.hue}°`}
                  </span>
                </div>
                <input
                  type="range"
                  min={-180}
                  max={180}
                  step={1}
                  value={hsl.hue}
                  onChange={(e) =>
                    setHsl((p) => ({...p, hue: Number(e.target.value)}))
                  }
                  className="studio-slider w-full"
                  aria-label="色相"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px] mb-0.5">
                  <span className="text-zinc-600 font-medium">彩度</span>
                  <span className="font-mono tabular-nums text-zinc-900">
                    {hsl.saturation > 0
                      ? `+${hsl.saturation}%`
                      : `${hsl.saturation}%`}
                  </span>
                </div>
                <input
                  type="range"
                  min={-100}
                  max={100}
                  step={1}
                  value={hsl.saturation}
                  onChange={(e) =>
                    setHsl((p) => ({...p, saturation: Number(e.target.value)}))
                  }
                  className="studio-slider w-full"
                  aria-label="彩度"
                />
              </div>

              <div>
                <div className="flex items-center justify-between text-[11px] mb-0.5">
                  <span className="text-zinc-600 font-medium">明度</span>
                  <span className="font-mono tabular-nums text-zinc-900">
                    {hsl.lightness > 0
                      ? `+${hsl.lightness}%`
                      : `${hsl.lightness}%`}
                  </span>
                </div>
                <input
                  type="range"
                  min={-100}
                  max={100}
                  step={1}
                  value={hsl.lightness}
                  onChange={(e) =>
                    setHsl((p) => ({...p, lightness: Number(e.target.value)}))
                  }
                  className="studio-slider w-full"
                  aria-label="明度"
                />
              </div>
            </div>

            {/* High-Contrast Segmented Switcher: レベル補正 / トーンカーブ */}
            <div className="pt-2.5 border-t border-zinc-100 space-y-2.5">
              <div
                role="tablist"
                aria-label="階調補正モード切替"
                className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-200/80 border border-zinc-200"
              >
                {(
                  [
                    {id: 'levels', label: 'レベル補正'},
                    {id: 'tone-curve', label: 'トーンカーブ'},
                  ] as const
                ).map((tab) => {
                  const active = toneSubTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setToneSubTab(tab.id)}
                      className={`min-h-[30px] rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap border ${
                        active
                          ? 'bg-zinc-900 text-white border-zinc-900 shadow-xs'
                          : 'bg-white text-zinc-800 border-zinc-300/80 hover:bg-zinc-50 hover:text-zinc-950'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>

              {toneSubTab === 'levels' ? (
                <LevelsEditor
                  levels={levels}
                  histogram={histogram}
                  rawHistogramBins={rawHistogramBins}
                  onChange={setLevels}
                />
              ) : (
                <ToneCurveEditor
                  params={toneCurve}
                  channel={curveChannel}
                  histogram={histogram}
                  onChangeChannel={setCurveChannel}
                  onChange={setToneCurve}
                />
              )}
            </div>
          </div>
        )}

        {activeKind === 'filter' && filterTab === 'gaussian-blur' && (
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-zinc-600 font-medium">ぼかし半径</span>
                <span className="font-mono tabular-nums text-zinc-900">
                  {blur.radius.toFixed(1)}px
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={30}
                step={0.5}
                value={blur.radius}
                onChange={(e) => setBlur({radius: Number(e.target.value)})}
                className="studio-slider w-full"
                aria-label="ガウスぼかし半径"
              />
              <div className="grid grid-cols-4 gap-1 mt-2">
                {BLUR_QUICK_PRESETS.map((r) => {
                  const active = Math.abs(blur.radius - r) < 0.05;
                  return (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setBlur({radius: r})}
                      className={`min-h-[28px] rounded-lg text-[11px] font-mono border transition-colors ${
                        active
                          ? 'bg-zinc-900 text-white border-zinc-900'
                          : 'bg-zinc-50 text-zinc-600 border-zinc-200 hover:bg-zinc-100'
                      }`}
                    >
                      {r}px
                    </button>
                  );
                })}
              </div>
            </div>
            <p className="text-[10px] text-zinc-500 leading-relaxed">
              透過背景でも縁が黒ずまない乗算済みアルファ分離ガウスぼかしを実キャンバスへ直接プレビューします。
            </p>
          </div>
        )}

        {activeKind === 'filter' && filterTab === 'line-extract' && (
          <div className="space-y-3">
            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-zinc-600 font-medium">
                  白紙カット（しきい値）
                </span>
                <span className="font-mono tabular-nums text-zinc-900">
                  {lineExtract.threshold}
                </span>
              </div>
              <input
                type="range"
                min={40}
                max={250}
                step={1}
                value={lineExtract.threshold}
                onChange={(e) =>
                  setLineExtract((p) => ({
                    ...p,
                    threshold: Number(e.target.value),
                  }))
                }
                className="studio-slider w-full"
                aria-label="白紙カットしきい値"
              />
            </div>

            <div>
              <div className="flex items-center justify-between text-xs mb-1">
                <span className="text-zinc-600 font-medium">
                  線の濃さ（コントラスト）
                </span>
                <span className="font-mono tabular-nums text-zinc-900">
                  {lineExtract.contrast.toFixed(1)}x
                </span>
              </div>
              <input
                type="range"
                min={0.5}
                max={4.0}
                step={0.1}
                value={lineExtract.contrast}
                onChange={(e) =>
                  setLineExtract((p) => ({
                    ...p,
                    contrast: Number(e.target.value),
                  }))
                }
                className="studio-slider w-full"
                aria-label="線の濃さコントラスト"
              />
            </div>

            <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl border border-zinc-200/80 bg-zinc-50/70 cursor-pointer">
              <span className="text-xs text-zinc-700 font-medium">
                元の線の色を残す
              </span>
              <input
                type="checkbox"
                checked={lineExtract.preserveColor}
                onChange={(e) =>
                  setLineExtract((p) => ({
                    ...p,
                    preserveColor: e.target.checked,
                  }))
                }
                className="w-4 h-4 accent-zinc-900 rounded cursor-pointer"
              />
            </label>

            <p className="text-[10px] text-zinc-500 leading-relaxed">
              スキャン・写真取り込み画像の白い紙を透過化し、主線だけをクリーンに抽出します。
            </p>
          </div>
        )}

        {/* Compare Before/After Toggle */}
        <div className="pt-2 border-t border-zinc-100">
          <label className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-zinc-50 border border-zinc-200/80 cursor-pointer hover:bg-zinc-100/70 transition-colors">
            <span className="flex items-center gap-1.5 text-xs font-medium text-zinc-700">
              <Eye className="w-3.5 h-3.5 text-zinc-500" />
              <span>元の状態と比較</span>
            </span>
            <input
              type="checkbox"
              checked={compareOriginal}
              onChange={(e) => handleToggleCompare(e.target.checked)}
              className="w-4 h-4 accent-zinc-900 rounded cursor-pointer"
            />
          </label>
          <p className="mt-1.5 text-[10px] text-zinc-400">
            プレビュー中もズーム・パンで細部を確認できます（描画は一時ロック）
          </p>
        </div>
      </div>

      {/* Footer Actions */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-t border-zinc-100 bg-zinc-50/60 rounded-b-2xl shrink-0">
        <button
          type="button"
          onClick={handleResetCurrentTab}
          className="min-h-[34px] px-2.5 flex items-center gap-1 rounded-xl border border-zinc-200 bg-white text-xs font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 transition-colors"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>リセット</span>
        </button>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[34px] px-3 rounded-xl border border-zinc-200 bg-white text-xs font-medium text-zinc-700 hover:bg-zinc-100 transition-colors"
          >
            キャンセル
          </button>
          <button
            type="button"
            onClick={onApply}
            className="min-h-[34px] px-3.5 flex items-center gap-1 rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-zinc-800 transition-colors shadow-xs"
          >
            <Check className="w-3.5 h-3.5" />
            <span>適用</span>
          </button>
        </div>
      </div>
    </div>
  );
};
