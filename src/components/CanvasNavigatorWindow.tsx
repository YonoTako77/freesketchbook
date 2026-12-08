import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Compass,
  Contrast,
  FlipHorizontal2,
  Maximize2,
  Scan,
  X,
} from 'lucide-react';
import {BoardGridSettings, CameraState, LayerConfig} from '../types/board';
import {InfiniteCanvasEngine} from '../engine/InfiniteCanvasEngine';
import {getScreenRectWorldCorners} from '../engine/cameraMath';

interface CanvasNavigatorWindowProps {
  isOpen: boolean;
  engine: InfiniteCanvasEngine | null;
  layers: LayerConfig[];
  backgroundColor: string;
  grid: BoardGridSettings;
  pageWidth: number;
  pageHeight: number;
  vw: number;
  vh: number;
  camera: CameraState;
  /** Incremented whenever strokes, layer edits, or page switches finish */
  refreshVersion: number;
  onPanCameraToWorld: (worldX: number, worldY: number) => void;
  onFitView: () => void;
  onClose: () => void;
}

const MIN_WIDTH = 204;
const MAX_WIDTH = 500;
const MIN_HEIGHT = 216;
const MAX_HEIGHT = 520;
const DEFAULT_WIDTH = 256;
const DEFAULT_HEIGHT = 268;
const HEADER_HEIGHT = 34;
const FOOTER_HEIGHT = 36;
const STAGE_PAD = 10;

export const CanvasNavigatorWindow: React.FC<CanvasNavigatorWindowProps> = ({
  isOpen,
  engine,
  layers,
  backgroundColor,
  grid,
  pageWidth,
  pageHeight,
  vw,
  vh,
  camera,
  refreshVersion,
  onPanCameraToWorld,
  onFitView,
  onClose,
}) => {
  const [size, setSize] = useState<{w: number; h: number}>({
    w: DEFAULT_WIDTH,
    h: DEFAULT_HEIGHT,
  });
  const [pos, setPos] = useState<{x: number; y: number}>(() => {
    const initW = typeof window !== 'undefined' ? window.innerWidth : 1280;
    return {
      x: Math.max(16, initW - DEFAULT_WIDTH - 24),
      y: 72,
    };
  });

  const [previewFlipH, setPreviewFlipH] = useState(false);
  const [previewGrayscale, setPreviewGrayscale] = useState(false);
  const [showViewportFrame, setShowViewportFrame] = useState(true);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const isPanningRef = useRef(false);

  const dragStateRef = useRef<{
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  // Keep window inside viewport when viewport resizes
  useEffect(() => {
    if (!isOpen) return;
    setPos((prev) => ({
      x: Math.max(8, Math.min(Math.max(8, vw - size.w - 8), prev.x)),
      y: Math.max(8, Math.min(Math.max(8, vh - size.h - 8), prev.y)),
    }));
  }, [isOpen, vw, vh, size.w, size.h]);

  // Compute exact aspect-fitted rectangle of the page inside the stage area
  const stageW = Math.max(80, size.w - STAGE_PAD * 2);
  const stageH = Math.max(80, size.h - HEADER_HEIGHT - FOOTER_HEIGHT - STAGE_PAD * 2);

  const fitRect = useMemo(() => {
    const safePW = Math.max(1, pageWidth);
    const safePH = Math.max(1, pageHeight);
    const scale = Math.min(stageW / safePW, stageH / safePH);
    const drawW = Math.max(24, safePW * scale);
    const drawH = Math.max(24, safePH * scale);
    const offsetX = (stageW - drawW) / 2;
    const offsetY = (stageH - drawH) / 2;
    return {drawW, drawH, offsetX, offsetY, scale};
  }, [pageWidth, pageHeight, stageW, stageH]);

  // Debounced thumbnail refresh
  useEffect(() => {
    if (!isOpen || !engine) return;
    let cancelled = false;

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const targetCanvas = previewCanvasRef.current;
      if (!targetCanvas) return;

      const maxDim = Math.min(
        560,
        Math.max(256, Math.round(Math.max(fitRect.drawW, fitRect.drawH) * 2))
      );
      const rendered = engine.renderFullPageCompositeCanvas({
        layers,
        includeBackground: true,
        backgroundColor,
        grid,
        includeGrid: true,
        maxDim,
      });
      if (!rendered) return;

      if (
        targetCanvas.width !== rendered.width ||
        targetCanvas.height !== rendered.height
      ) {
        targetCanvas.width = rendered.width;
        targetCanvas.height = rendered.height;
      }
      const ctx = targetCanvas.getContext('2d');
      if (ctx) {
        ctx.clearRect(0, 0, targetCanvas.width, targetCanvas.height);
        ctx.drawImage(rendered, 0, 0);
      }
      rendered.width = 0;
      rendered.height = 0;
    }, 90);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    isOpen,
    engine,
    layers,
    backgroundColor,
    grid,
    pageWidth,
    pageHeight,
    refreshVersion,
    fitRect.drawW,
    fitRect.drawH,
  ]);

  // Dragging & resizing the floating window
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      const ds = dragStateRef.current;
      if (!ds) return;
      const dx = e.clientX - ds.startX;
      const dy = e.clientY - ds.startY;
      if (ds.mode === 'move') {
        const nextX = Math.max(8, Math.min(Math.max(8, vw - ds.origW - 8), ds.origX + dx));
        const nextY = Math.max(8, Math.min(Math.max(8, vh - ds.origH - 8), ds.origY + dy));
        setPos({x: nextX, y: nextY});
      } else {
        const maxW = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, vw - ds.origX - 8));
        const maxH = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, vh - ds.origY - 8));
        setSize({
          w: Math.max(MIN_WIDTH, Math.min(maxW, Math.round(ds.origW + dx))),
          h: Math.max(MIN_HEIGHT, Math.min(maxH, Math.round(ds.origH + dy))),
        });
      }
    };

    const handlePointerUp = () => {
      dragStateRef.current = null;
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
    };
  }, [vw, vh]);

  const startHeaderDrag = useCallback(
    (e: React.PointerEvent) => {
      if ((e.target as HTMLElement).closest('button')) return;
      e.preventDefault();
      e.stopPropagation();
      dragStateRef.current = {
        mode: 'move',
        startX: e.clientX,
        startY: e.clientY,
        origX: pos.x,
        origY: pos.y,
        origW: size.w,
        origH: size.h,
      };
    },
    [pos.x, pos.y, size.w, size.h]
  );

  const startResizeDrag = useCallback(
    (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      dragStateRef.current = {
        mode: 'resize',
        startX: e.clientX,
        startY: e.clientY,
        origX: pos.x,
        origY: pos.y,
        origW: size.w,
        origH: size.h,
      };
    },
    [pos.x, pos.y, size.w, size.h]
  );

  // Convert a pointer event inside the stage to page world coords and pan camera
  const panFromPointerEvent = useCallback(
    (clientX: number, clientY: number) => {
      const el = stageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const localX = clientX - rect.left - fitRect.offsetX;
      const localY = clientY - rect.top - fitRect.offsetY;
      let normX = localX / Math.max(1, fitRect.drawW);
      const normY = localY / Math.max(1, fitRect.drawH);
      if (previewFlipH) {
        normX = 1 - normX;
      }
      const clampedX = Math.max(-0.2, Math.min(1.2, normX));
      const clampedY = Math.max(-0.2, Math.min(1.2, normY));
      onPanCameraToWorld(clampedX * pageWidth, clampedY * pageHeight);
    },
    [
      fitRect.drawW,
      fitRect.drawH,
      fitRect.offsetX,
      fitRect.offsetY,
      previewFlipH,
      pageWidth,
      pageHeight,
      onPanCameraToWorld,
    ]
  );

  const handleStagePointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      isPanningRef.current = true;
      e.currentTarget.setPointerCapture(e.pointerId);
      panFromPointerEvent(e.clientX, e.clientY);
    },
    [panFromPointerEvent]
  );

  const handleStagePointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isPanningRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      panFromPointerEvent(e.clientX, e.clientY);
    },
    [panFromPointerEvent]
  );

  const handleStagePointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!isPanningRef.current) return;
      e.stopPropagation();
      isPanningRef.current = false;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    },
    []
  );

  // Viewport quadrilateral in stage coordinates
  const viewportQuadPoints = useMemo(() => {
    if (!showViewportFrame || pageWidth <= 0 || pageHeight <= 0) return '';
    const corners = getScreenRectWorldCorners(0, 0, vw, vh, vw, vh, camera);
    return corners
      .map((pt) => {
        const nx = pt.x / pageWidth;
        const ny = pt.y / pageHeight;
        const sx =
          fitRect.offsetX + (previewFlipH ? 1 - nx : nx) * fitRect.drawW;
        const sy = fitRect.offsetY + ny * fitRect.drawH;
        return `${sx.toFixed(1)},${sy.toFixed(1)}`;
      })
      .join(' ');
  }, [
    showViewportFrame,
    pageWidth,
    pageHeight,
    vw,
    vh,
    camera,
    fitRect,
    previewFlipH,
  ]);

  if (!isOpen) return null;

  const zoomPercent = Math.round(camera.zoom * 100);

  return (
    <div
      style={{
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        width: `${size.w}px`,
        height: `${size.h}px`,
      }}
      data-ui-overlay="true"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      className="fixed z-40 flex flex-col bg-white/95 backdrop-blur-xl rounded-2xl border border-zinc-200/90 shadow-2xl shadow-black/15 select-none overflow-hidden"
    >
      {/* Draggable Header */}
      <div
        onPointerDown={startHeaderDrag}
        className="h-[34px] shrink-0 px-2.5 flex items-center justify-between border-b border-zinc-100 bg-zinc-50/90 cursor-grab active:cursor-grabbing"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <Compass className="w-3.5 h-3.5 text-blue-600 shrink-0" />
          <span className="text-[11px] font-bold text-zinc-700 truncate">
            ナビゲーター
          </span>
          {(previewFlipH || previewGrayscale) && (
            <span className="text-[9px] font-semibold text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded">
              {[previewFlipH ? '反転' : '', previewGrayscale ? 'モノクロ' : '']
                .filter(Boolean)
                .join('・')}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[10px] font-mono text-zinc-400 tabular-nums mr-0.5">
            {zoomPercent}%
          </span>
          <button
            type="button"
            onClick={onFitView}
            title="ページ全体をフィット表示"
            className="w-6 h-6 rounded-md text-zinc-500 hover:bg-zinc-200/70 hover:text-zinc-800 flex items-center justify-center transition-colors"
          >
            <Maximize2 className="w-3 h-3" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="ナビゲーターを閉じる"
            className="w-6 h-6 rounded-md text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700 flex items-center justify-center transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Interactive Sub-View Stage */}
      <div className="flex-1 min-h-0 p-[10px] bg-zinc-100/90 flex items-center justify-center">
        <div
          ref={stageRef}
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={handleStagePointerUp}
          style={{width: `${stageW}px`, height: `${stageH}px`}}
          className="relative overflow-hidden rounded-lg cursor-crosshair touch-none"
          title="クリックまたはドラッグで表示位置を移動"
        >
          {/* Page Thumbnail Frame */}
          <div
            style={{
              left: `${fitRect.offsetX}px`,
              top: `${fitRect.offsetY}px`,
              width: `${fitRect.drawW}px`,
              height: `${fitRect.drawH}px`,
            }}
            className="absolute shadow-md ring-1 ring-zinc-300/90 bg-white overflow-hidden"
          >
            <canvas
              ref={previewCanvasRef}
              className="w-full h-full block transition-transform duration-150"
              style={{
                transform: previewFlipH ? 'scaleX(-1)' : undefined,
                filter: previewGrayscale ? 'grayscale(100%)' : undefined,
              }}
            />
          </div>

          {/* Viewport Frame Overlay */}
          {showViewportFrame && viewportQuadPoints && (
            <svg
              width={stageW}
              height={stageH}
              className="absolute inset-0 pointer-events-none overflow-hidden"
            >
              <polygon
                points={viewportQuadPoints}
                fill="rgba(37, 99, 235, 0.08)"
                stroke="#2563EB"
                strokeWidth={1.6}
                strokeLinejoin="round"
              />
            </svg>
          )}
        </div>
      </div>

      {/* Compact Control Footer + Resize Handle */}
      <div className="h-[36px] shrink-0 px-2 flex items-center justify-between gap-1 border-t border-zinc-100 bg-white">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setPreviewFlipH((v) => !v)}
            title="サブビューのみ左右反転（デッサン確認用）"
            className={`h-6 px-2 rounded-md text-[10px] font-semibold flex items-center gap-1 transition-colors ${
              previewFlipH
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
            }`}
          >
            <FlipHorizontal2 className="w-3 h-3" />
            反転
          </button>
          <button
            type="button"
            onClick={() => setPreviewGrayscale((v) => !v)}
            title="グレースケール表示（明暗バランス確認用）"
            className={`h-6 px-2 rounded-md text-[10px] font-semibold flex items-center gap-1 transition-colors ${
              previewGrayscale
                ? 'bg-zinc-900 text-white shadow-xs'
                : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
            }`}
          >
            <Contrast className="w-3 h-3" />
            明暗
          </button>
          <button
            type="button"
            onClick={() => setShowViewportFrame((v) => !v)}
            title="表示範囲枠のON/OFF"
            className={`h-6 px-2 rounded-md text-[10px] font-semibold flex items-center gap-1 transition-colors ${
              showViewportFrame
                ? 'bg-blue-50 text-blue-700 border border-blue-200'
                : 'bg-zinc-100 text-zinc-500 hover:bg-zinc-200'
            }`}
          >
            <Scan className="w-3 h-3" />
            枠
          </button>
        </div>

        {/* Bottom-right diagonal resize grip */}
        <div
          onPointerDown={startResizeDrag}
          title="ドラッグしてサイズ変更"
          className="w-5 h-5 flex items-end justify-end cursor-nwse-resize text-zinc-300 hover:text-zinc-500 transition-colors touch-none"
        >
          <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
            <path
              d="M10 1L1 10M10 5L5 10M10 8.5L8.5 10"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </svg>
        </div>
      </div>
    </div>
  );
};
