import React, {useCallback, useEffect, useRef, useState} from 'react';
import {
  ClipboardPaste,
  ExternalLink,
  FlipHorizontal2,
  FolderOpen,
  Image as ImageIcon,
  Maximize2,
  Minus,
  Pipette,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {clamp, rgbToHex} from '../engine/cameraMath';

interface ReferenceImageWindowProps {
  isOpen: boolean;
  vw: number;
  vh: number;
  onPickColor: (hex: string) => void;
  onNotify?: (message: string) => void;
  onClose: () => void;
}

interface DocumentPiPWindow extends Window {
  documentPictureInPicture?: {
    requestWindow: (options?: {
      width?: number;
      height?: number;
    }) => Promise<Window>;
  };
}

const MIN_WIDTH = 228;
const MAX_WIDTH = 640;
const MIN_HEIGHT = 244;
const MAX_HEIGHT = 680;
const DEFAULT_WIDTH = 286;
const DEFAULT_HEIGHT = 328;
const HEADER_HEIGHT = 34;
const FOOTER_HEIGHT = 40;
const MAX_REF_DIM = 2048;

export const ReferenceImageWindow: React.FC<ReferenceImageWindowProps> = ({
  isOpen,
  vw,
  vh,
  onPickColor,
  onNotify,
  onClose,
}) => {
  const [size, setSize] = useState<{w: number; h: number}>({
    w: DEFAULT_WIDTH,
    h: DEFAULT_HEIGHT,
  });
  const [pos, setPos] = useState<{x: number; y: number}>(() => {
    const initW = typeof window !== 'undefined' ? window.innerWidth : 1280;
    return {
      x: Math.max(16, initW - DEFAULT_WIDTH - 296),
      y: 72,
    };
  });

  const [hasImage, setHasImage] = useState(false);
  const [imageLabel, setImageLabel] = useState<string>('');
  const [imageDims, setImageDims] = useState<{w: number; h: number}>({w: 0, h: 0});
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{x: number; y: number}>({x: 0, y: 0});
  const [flipH, setFlipH] = useState<boolean>(false);
  const [eyedropperMode, setEyedropperMode] = useState<boolean>(false);
  const [lastPickedHex, setLastPickedHex] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);
  const [isPipActive, setIsPipActive] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const windowRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const sourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isHoveredRef = useRef<boolean>(false);
  const pipWindowRef = useRef<Window | null>(null);

  const dragWindowRef = useRef<{
    mode: 'move' | 'resize';
    startX: number;
    startY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  const stagePointerRef = useRef<{
    mode: 'pan' | 'eyedropper';
    pointerId: number;
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
  } | null>(null);

  const supportsDocumentPiP =
    typeof window !== 'undefined' &&
    typeof (window as DocumentPiPWindow).documentPictureInPicture
      ?.requestWindow === 'function';

  // Clamp inside viewport when viewport or window size changes
  useEffect(() => {
    if (!isOpen) return;
    setPos((prev) => ({
      x: Math.max(8, Math.min(Math.max(8, vw - size.w - 8), prev.x)),
      y: Math.max(8, Math.min(Math.max(8, vh - size.h - 8), prev.y)),
    }));
  }, [isOpen, vw, vh, size.w, size.h]);

  const stageW = Math.max(100, size.w);
  const stageH = Math.max(100, size.h - HEADER_HEIGHT - FOOTER_HEIGHT);

  const computeFitZoom = useCallback(
    (imgW: number, imgH: number) => {
      if (imgW <= 0 || imgH <= 0) return 1;
      const pad = 12;
      const availW = Math.max(40, stageW - pad * 2);
      const availH = Math.max(40, stageH - pad * 2);
      return clamp(Math.min(availW / imgW, availH / imgH), 0.08, 4);
    },
    [stageW, stageH]
  );

  const fitImageToStage = useCallback(() => {
    if (imageDims.w <= 0 || imageDims.h <= 0) return;
    setZoom(computeFitZoom(imageDims.w, imageDims.h));
    setPan({x: 0, y: 0});
  }, [computeFitZoom, imageDims.h, imageDims.w]);

  const syncPipWindow = useCallback(() => {
    const pipWin = pipWindowRef.current;
    const src = sourceCanvasRef.current;
    if (!pipWin || pipWin.closed || !src) return;
    const img = pipWin.document.getElementById('ref-pip-img') as HTMLImageElement | null;
    if (!img) return;
    img.src = src.toDataURL('image/png');
    img.style.transform = flipH ? 'scaleX(-1)' : 'none';
  }, [flipH]);

  useEffect(() => {
    syncPipWindow();
  }, [syncPipWindow, hasImage, flipH]);

  // Close PiP cleanly on unmount or when reference window closes
  useEffect(() => {
    if (!isOpen && pipWindowRef.current && !pipWindowRef.current.closed) {
      pipWindowRef.current.close();
      pipWindowRef.current = null;
      setIsPipActive(false);
    }
  }, [isOpen]);

  useEffect(() => {
    return () => {
      if (pipWindowRef.current && !pipWindowRef.current.closed) {
        pipWindowRef.current.close();
      }
    };
  }, []);

  const loadBlobImage = useCallback(
    async (blob: Blob, label: string) => {
      const url = URL.createObjectURL(blob);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('decode failed'));
          el.src = url;
        });

        const natW = Math.max(1, img.naturalWidth || img.width);
        const natH = Math.max(1, img.naturalHeight || img.height);
        const scale = Math.min(1, MAX_REF_DIM / Math.max(natW, natH));
        const w = Math.max(1, Math.round(natW * scale));
        const h = Math.max(1, Math.round(natH * scale));

        const off = document.createElement('canvas');
        off.width = w;
        off.height = h;
        const ctx = off.getContext('2d', {willReadFrequently: true});
        if (!ctx) return;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, w, h);

        sourceCanvasRef.current = off;
        setImageDims({w, h});
        setImageLabel(label);
        setHasImage(true);
        setFlipH(false);
        setPan({x: 0, y: 0});
        setZoom(computeFitZoom(w, h));
        setLastPickedHex(null);
      } catch {
        onNotify?.('参考画像を読み込めませんでした');
      } finally {
        URL.revokeObjectURL(url);
      }
    },
    [computeFitZoom, onNotify]
  );

  // Render reference image into visible stage canvas
  useEffect(() => {
    if (!isOpen) return;
    const canvas = displayCanvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(stageW * dpr));
    canvas.height = Math.max(1, Math.round(stageH * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, stageW, stageH);

    // Subtle dark-neutral checkerboard so transparent PNG references stay legible
    const cell = 12;
    for (let y = 0; y < stageH; y += cell) {
      for (let x = 0; x < stageW; x += cell) {
        ctx.fillStyle =
          ((Math.floor(x / cell) + Math.floor(y / cell)) & 1) === 0
            ? '#f4f4f5'
            : '#e4e4e7';
        ctx.fillRect(x, y, cell, cell);
      }
    }

    const src = sourceCanvasRef.current;
    if (!hasImage || !src) return;

    ctx.save();
    ctx.translate(stageW * 0.5 + pan.x, stageH * 0.5 + pan.y);
    if (flipH) ctx.scale(-1, 1);
    ctx.scale(zoom, zoom);
    ctx.imageSmoothingEnabled = zoom < 3;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, -src.width * 0.5, -src.height * 0.5);
    ctx.restore();
  }, [isOpen, hasImage, stageW, stageH, zoom, pan.x, pan.y, flipH, imageDims]);

  const sampleColorAtClientPoint = useCallback(
    (clientX: number, clientY: number) => {
      const stage = stageRef.current;
      const src = sourceCanvasRef.current;
      if (!stage || !src || !hasImage) return;

      const rect = stage.getBoundingClientRect();
      const sx = clientX - rect.left;
      const sy = clientY - rect.top;

      // Inverse of stage transform: translate(stageW/2 + pan.x, stageH/2 + pan.y) -> flipH -> scale(zoom)
      let lx = (sx - (stageW * 0.5 + pan.x)) / Math.max(0.001, zoom);
      const ly = (sy - (stageH * 0.5 + pan.y)) / Math.max(0.001, zoom);
      if (flipH) lx = -lx;

      const ix = Math.floor(lx + src.width * 0.5);
      const iy = Math.floor(ly + src.height * 0.5);
      if (ix < 0 || iy < 0 || ix >= src.width || iy >= src.height) return;

      const ctx = src.getContext('2d', {willReadFrequently: true});
      if (!ctx) return;
      const data = ctx.getImageData(ix, iy, 1, 1).data;
      if (data[3] === 0) return;
      const hex = rgbToHex(data[0], data[1], data[2]);
      setLastPickedHex(hex);
      onPickColor(hex);
    },
    [flipH, hasImage, onPickColor, pan.x, pan.y, stageH, stageW, zoom]
  );

  // Clipboard paste handler (button)
  const handlePasteButton = useCallback(async () => {
    try {
      if (
        typeof navigator !== 'undefined' &&
        navigator.clipboard &&
        typeof navigator.clipboard.read === 'function'
      ) {
        const items = await navigator.clipboard.read();
        for (const item of items) {
          const imageType = item.types.find((t) => t.startsWith('image/'));
          if (imageType) {
            const blob = await item.getType(imageType);
            await loadBlobImage(blob, 'クリップボード画像');
            return;
          }
        }
        onNotify?.('クリップボードに画像が見つかりません');
        return;
      }
      onNotify?.('参考小窓にフォーカスして Ctrl/Cmd+V で貼り付けてください');
    } catch {
      onNotify?.('クリップボード読取が許可されませんでした（小窓上で Ctrl/Cmd+V をお試しください）');
    }
  }, [loadBlobImage, onNotify]);

  // Listen for OS paste events when pointer is over or focus is inside reference window
  useEffect(() => {
    if (!isOpen) return;
    const onPaste = (e: ClipboardEvent) => {
      const activeEl = document.activeElement;
      const focusedInside =
        windowRef.current !== null &&
        activeEl !== null &&
        windowRef.current.contains(activeEl);
      if (!isHoveredRef.current && !focusedInside) return;

      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            e.stopPropagation();
            void loadBlobImage(file, file.name || 'クリップボード画像');
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste, true);
    return () => window.removeEventListener('paste', onPaste, true);
  }, [isOpen, loadBlobImage]);

  // Move / Resize floating window via pointer capture
  const handleStartWindowDrag = (
    mode: 'move' | 'resize',
    e: React.PointerEvent
  ) => {
    e.stopPropagation();
    e.preventDefault();
    dragWindowRef.current = {
      mode,
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
      origW: size.w,
      origH: size.h,
    };

    const onMove = (ev: PointerEvent) => {
      const st = dragWindowRef.current;
      if (!st) return;
      const dx = ev.clientX - st.startX;
      const dy = ev.clientY - st.startY;
      if (st.mode === 'move') {
        setPos({
          x: clamp(st.origX + dx, 8, Math.max(8, vw - st.origW - 8)),
          y: clamp(st.origY + dy, 8, Math.max(8, vh - st.origH - 8)),
        });
      } else {
        const nextW = clamp(
          st.origW + dx,
          MIN_WIDTH,
          Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, vw - st.origX - 8))
        );
        const nextH = clamp(
          st.origH + dy,
          MIN_HEIGHT,
          Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, vh - st.origY - 8))
        );
        setSize({w: nextW, h: nextH});
      }
    };

    const onUp = () => {
      dragWindowRef.current = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  };

  // Stage pointer down: pan or direct eyedropper
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!hasImage) return;
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);

    const useEyedropper = eyedropperMode || e.altKey;
    stagePointerRef.current = {
      mode: useEyedropper ? 'eyedropper' : 'pan',
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
    };
    if (useEyedropper) {
      sampleColorAtClientPoint(e.clientX, e.clientY);
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = stagePointerRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    e.stopPropagation();
    if (st.mode === 'eyedropper') {
      sampleColorAtClientPoint(e.clientX, e.clientY);
    } else {
      setPan({
        x: st.origPanX + (e.clientX - st.startX),
        y: st.origPanY + (e.clientY - st.startY),
      });
    }
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = stagePointerRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    stagePointerRef.current = null;
    try {
      (e.currentTarget as HTMLDivElement).releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!hasImage) return;
    e.stopPropagation();
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    const cx = e.clientX - rect.left - stageW * 0.5;
    const cy = e.clientY - rect.top - stageH * 0.5;

    const factor = e.deltaY < 0 ? 1.14 : 1 / 1.14;
    const nextZoom = clamp(zoom * factor, 0.1, 10);
    const ratio = nextZoom / Math.max(0.001, zoom);
    setPan({
      x: cx - (cx - pan.x) * ratio,
      y: cy - (cy - pan.y) * ratio,
    });
    setZoom(nextZoom);
  };

  const handleToggleDocumentPiP = async () => {
    if (!supportsDocumentPiP || !hasImage || !sourceCanvasRef.current) return;
    if (pipWindowRef.current && !pipWindowRef.current.closed) {
      pipWindowRef.current.close();
      pipWindowRef.current = null;
      setIsPipActive(false);
      return;
    }
    try {
      const dpip = (window as DocumentPiPWindow).documentPictureInPicture;
      if (!dpip) return;
      const pipWin = await dpip.requestWindow({
        width: Math.round(size.w),
        height: Math.round(size.h),
      });
      pipWin.document.title = imageLabel || '参考画像';
      pipWin.document.body.style.margin = '0';
      pipWin.document.body.style.background = '#18181b';
      pipWin.document.body.style.display = 'flex';
      pipWin.document.body.style.alignItems = 'center';
      pipWin.document.body.style.justifyContent = 'center';
      pipWin.document.body.style.height = '100vh';
      pipWin.document.body.style.overflow = 'hidden';

      const img = pipWin.document.createElement('img');
      img.id = 'ref-pip-img';
      img.src = sourceCanvasRef.current.toDataURL('image/png');
      img.style.maxWidth = '100%';
      img.style.maxHeight = '100%';
      img.style.objectFit = 'contain';
      img.style.transform = flipH ? 'scaleX(-1)' : 'none';
      pipWin.document.body.appendChild(img);

      pipWindowRef.current = pipWin;
      setIsPipActive(true);
      pipWin.addEventListener('pagehide', () => {
        pipWindowRef.current = null;
        setIsPipActive(false);
      });
    } catch {
      onNotify?.('この環境では別窓表示（Document PiP）が利用できません');
    }
  };

  if (!isOpen) return null;

  return (
    <div
      ref={windowRef}
      tabIndex={-1}
      onMouseEnter={() => {
        isHoveredRef.current = true;
      }}
      onMouseLeave={() => {
        isHoveredRef.current = false;
      }}
      data-ui-overlay="true"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      style={{
        left: pos.x,
        top: pos.y,
        width: size.w,
        height: size.h,
      }}
      className="fixed z-40 flex flex-col rounded-2xl bg-white/95 backdrop-blur-xl border border-zinc-200/90 shadow-2xl overflow-hidden select-none outline-none"
    >
      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) {
            void loadBlobImage(file, file.name);
          }
        }}
      />

      {/* Header (draggable) */}
      <div
        onPointerDown={(e) => handleStartWindowDrag('move', e)}
        style={{height: HEADER_HEIGHT}}
        className="flex items-center justify-between gap-1.5 px-2.5 border-b border-zinc-200/80 bg-zinc-50/90 cursor-move shrink-0"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <ImageIcon className="w-3.5 h-3.5 text-blue-600 shrink-0" />
          <span className="text-[11px] font-bold text-zinc-800 truncate">
            {hasImage && imageLabel ? imageLabel : '参考画像'}
          </span>
        </div>

        <div
          className="flex items-center gap-0.5 shrink-0"
          onPointerDown={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="ローカル画像を開く"
            aria-label="ローカル画像を開く"
            className="w-6 h-6 rounded-md flex items-center justify-center text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/70 transition-colors"
          >
            <FolderOpen className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => void handlePasteButton()}
            title="クリップボードから貼り付け"
            aria-label="クリップボードから貼り付け"
            className="w-6 h-6 rounded-md flex items-center justify-center text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/70 transition-colors"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
          </button>
          {supportsDocumentPiP && hasImage && (
            <button
              type="button"
              onClick={() => void handleToggleDocumentPiP()}
              title="別窓（Document PiP）で表示"
              aria-label="別窓で表示"
              aria-pressed={isPipActive}
              className={`w-6 h-6 rounded-md flex items-center justify-center transition-colors ${
                isPipActive
                  ? 'bg-blue-600 text-white'
                  : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/70'
              }`}
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            title="閉じる"
            aria-label="参考画像小窓を閉じる"
            className="w-6 h-6 rounded-md flex items-center justify-center text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/70 transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Interactive Image Stage */}
      <div
        ref={stageRef}
        onPointerDown={handleStagePointerDown}
        onPointerMove={handleStagePointerMove}
        onPointerUp={handleStagePointerUp}
        onPointerCancel={handleStagePointerUp}
        onWheel={handleStageWheel}
        onDragEnter={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragOver(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = 'copy';
          if (!isDragOver) setIsDragOver(true);
        }}
        onDragLeave={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          setIsDragOver(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragOver(false);
          const file = Array.from(e.dataTransfer.files).find((f) =>
            f.type.startsWith('image/')
          );
          if (file) {
            void loadBlobImage(file, file.name);
          }
        }}
        className={`relative flex-1 overflow-hidden touch-none ${
          hasImage
            ? eyedropperMode
              ? 'cursor-crosshair'
              : 'cursor-grab active:cursor-grabbing'
            : 'cursor-default'
        }`}
      >
        <canvas
          ref={displayCanvasRef}
          className="w-full h-full block"
        />

        {!hasImage && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 p-4 text-center bg-zinc-50/90">
            <div className="w-10 h-10 rounded-xl bg-zinc-200/70 text-zinc-500 flex items-center justify-center">
              <ImageIcon className="w-5 h-5" />
            </div>
            <div className="space-y-0.5">
              <p className="text-[12px] font-semibold text-zinc-700">
                参考画像を読み込み
              </p>
              <p className="text-[10px] text-zinc-500 leading-relaxed">
                ドロップ・ファイル選択・貼り付け対応
                <br />
                スポイトで直接色抽出できます
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="h-7 px-2.5 rounded-lg bg-zinc-900 text-white text-[11px] font-semibold hover:bg-zinc-800 flex items-center gap-1 transition-colors"
              >
                <FolderOpen className="w-3 h-3" />
                開く
              </button>
              <button
                type="button"
                onClick={() => void handlePasteButton()}
                className="h-7 px-2.5 rounded-lg bg-white border border-zinc-300 text-zinc-700 text-[11px] font-semibold hover:bg-zinc-100 flex items-center gap-1 transition-colors"
              >
                <ClipboardPaste className="w-3 h-3" />
                貼付
              </button>
            </div>
          </div>
        )}

        {isDragOver && (
          <div className="pointer-events-none absolute inset-1.5 rounded-xl border-2 border-dashed border-blue-500 bg-blue-500/10 flex items-center justify-center">
            <span className="px-2.5 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-semibold shadow-sm">
              ここにドロップして参考表示
            </span>
          </div>
        )}

        {hasImage && lastPickedHex && (
          <div className="pointer-events-none absolute top-2 left-2 flex items-center gap-1.5 px-2 py-1 rounded-lg bg-zinc-900/85 text-white text-[10px] font-mono shadow-sm">
            <span
              className="w-3 h-3 rounded-sm border border-white/50 shrink-0"
              style={{backgroundColor: lastPickedHex}}
            />
            <span>{lastPickedHex.toUpperCase()}</span>
          </div>
        )}
      </div>

      {/* Footer Controls */}
      <div
        style={{height: FOOTER_HEIGHT}}
        className="relative flex items-center justify-between gap-1 px-2 border-t border-zinc-200/80 bg-zinc-50/90 shrink-0 pr-5"
      >
        <div className="flex items-center gap-0.5">
          <button
            type="button"
            disabled={!hasImage}
            onClick={() => setEyedropperMode((v) => !v)}
            title="直接スポイト（Alt+クリックでも取得可）"
            aria-label="直接スポイトモード"
            aria-pressed={eyedropperMode}
            className={`h-7 px-2 rounded-lg text-[10px] font-semibold flex items-center gap-1 transition-colors disabled:opacity-35 ${
              eyedropperMode
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-zinc-700 hover:bg-zinc-200/70'
            }`}
          >
            <Pipette className="w-3.5 h-3.5" />
            <span>スポイト</span>
          </button>

          <button
            type="button"
            disabled={!hasImage}
            onClick={() => setFlipH((v) => !v)}
            title="左右反転"
            aria-label="参考画像を左右反転"
            aria-pressed={flipH}
            className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors disabled:opacity-35 ${
              flipH
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/70'
            }`}
          >
            <FlipHorizontal2 className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            disabled={!hasImage}
            onClick={() => setZoom((z) => clamp(z / 1.25, 0.1, 10))}
            title="縮小"
            aria-label="縮小"
            className="w-6 h-7 rounded-md flex items-center justify-center text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/70 disabled:opacity-35"
          >
            <Minus className="w-3 h-3" />
          </button>
          <span className="text-[10px] font-mono text-zinc-600 w-9 text-center tabular-nums">
            {hasImage ? `${Math.round(zoom * 100)}%` : '--'}
          </span>
          <button
            type="button"
            disabled={!hasImage}
            onClick={() => setZoom((z) => clamp(z * 1.25, 0.1, 10))}
            title="拡大"
            aria-label="拡大"
            className="w-6 h-7 rounded-md flex items-center justify-center text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/70 disabled:opacity-35"
          >
            <Plus className="w-3 h-3" />
          </button>
          <button
            type="button"
            disabled={!hasImage}
            onClick={fitImageToStage}
            title="枠にフィット"
            aria-label="枠にフィット"
            className="w-6 h-7 rounded-md flex items-center justify-center text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/70 disabled:opacity-35"
          >
            <Maximize2 className="w-3 h-3" />
          </button>
          {hasImage && (
            <button
              type="button"
              onClick={() => {
                sourceCanvasRef.current = null;
                setHasImage(false);
                setImageLabel('');
                setImageDims({w: 0, h: 0});
                setLastPickedHex(null);
                setEyedropperMode(false);
                if (pipWindowRef.current && !pipWindowRef.current.closed) {
                  pipWindowRef.current.close();
                  pipWindowRef.current = null;
                  setIsPipActive(false);
                }
              }}
              title="画像をクリア"
              aria-label="参考画像をクリア"
              className="w-6 h-7 rounded-md flex items-center justify-center text-zinc-500 hover:text-red-600 hover:bg-red-50 transition-colors"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          )}
        </div>

        {/* Bottom-right resize handle */}
        <div
          onPointerDown={(e) => handleStartWindowDrag('resize', e)}
          title="ドラッグでサイズ変更"
          className="absolute right-0.5 bottom-0.5 w-4 h-4 cursor-nwse-resize flex items-end justify-end p-0.5 text-zinc-400 hover:text-zinc-700"
        >
          <svg viewBox="0 0 10 10" className="w-2.5 h-2.5" aria-hidden="true">
            <path
              d="M2 9L9 2M5.5 9L9 5.5"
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
