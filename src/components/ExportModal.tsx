import React, {useEffect, useState} from 'react';
import {Crop, Download, FolderArchive, Monitor, X} from 'lucide-react';
import {
  BOARD_DPI_PRESETS,
  BoardGridSettings,
  CameraState,
  CropRectScreen,
  ExportFormat,
  ExportScope,
  LayerConfig,
  clampBoardDpi,
} from '../types/board';
import {pixelsToMm} from '../types/sketchbook';
import {InfiniteCanvasEngine, TomboOverlayConfig} from '../engine/InfiniteCanvasEngine';

const EXPORT_SCALE_OPTIONS = [1, 1.5, 2, 3] as const;

export interface SequentialExportOptions {
  format: ExportFormat;
  jpegQuality: number; // 0.5..1.0
  includeBackground: boolean;
  includeGrid: boolean;
  includeTombo: boolean;
  onProgress: (current: number, total: number) => void;
}

interface ExportModalProps {
  isOpen: boolean;
  boardTitle: string;
  backgroundColor: string;
  grid: BoardGridSettings;
  scope: ExportScope;
  cropRect: CropRectScreen | null;
  vw: number;
  vh: number;
  camera: CameraState;
  layers: LayerConfig[];
  engine: InfiniteCanvasEngine;
  isBoundedPage?: boolean;
  pageDpi?: number;
  totalPages?: number;
  defaultExportScale?: number;
  tomboOverlay?: TomboOverlayConfig;
  onChangeScope: (scope: ExportScope) => void;
  onStartCropSelection: () => void;
  onExportAllPagesSequential?: (options: SequentialExportOptions) => Promise<void>;
  onClose: () => void;
  onExportComplete: (message: string) => void;
}

function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  boardTitle,
  backgroundColor,
  grid,
  scope,
  cropRect,
  vw,
  vh,
  camera,
  layers,
  engine,
  isBoundedPage = true,
  pageDpi,
  totalPages = 1,
  defaultExportScale = 2,
  tomboOverlay,
  onChangeScope,
  onStartCropSelection,
  onExportAllPagesSequential,
  onClose,
  onExportComplete,
}) => {
  const [format, setFormat] = useState<ExportFormat>('png');
  const [jpegQualityPercent, setJpegQualityPercent] = useState<number>(92);
  const [includeBackground, setIncludeBackground] = useState(true);
  const [includeGrid, setIncludeGrid] = useState(false);
  const [includeTombo, setIncludeTombo] = useState<boolean>(
    Boolean(tomboOverlay?.tombo.enabled && tomboOverlay?.tombo.showOnExport)
  );
  const [exportScale, setExportScale] = useState<number>(defaultExportScale);
  const [exportDpi, setExportDpi] = useState<number>(
    clampBoardDpi(pageDpi ?? 144)
  );
  const [preview, setPreview] = useState<{
    url: string;
    width: number;
    height: number;
    blob: Blob;
    wasDownscaled?: boolean;
  } | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);

  const showCustomResolutionControls = !isBoundedPage || scope === 'selection';
  const effectiveDpi = showCustomResolutionControls
    ? exportDpi
    : clampBoardDpi(pageDpi ?? 300);
  const jpegQuality = Math.max(0.5, Math.min(1, jpegQualityPercent / 100));

  // Sync defaults each time the modal opens
  useEffect(() => {
    if (isOpen) {
      setIncludeGrid(false);
      setIncludeTombo(
        Boolean(tomboOverlay?.tombo.enabled && tomboOverlay?.tombo.showOnExport)
      );
      setExportScale(defaultExportScale);
      setExportDpi(clampBoardDpi(pageDpi ?? 144));
      setBatchProgress(null);
    }
  }, [isOpen, defaultExportScale, pageDpi, tomboOverlay]);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setIsGenerating(true);

    const effectiveIncludeTombo = Boolean(
      tomboOverlay?.tombo.enabled && includeTombo
    );

    const timer = window.setTimeout(() => {
      if (cancelled) return;
      const exportPromise =
        isBoundedPage && scope === 'viewport'
          ? engine.exportFullPageImage({
              layers,
              format,
              includeBackground: format === 'jpeg' ? true : includeBackground,
              backgroundColor,
              grid,
              includeGrid: grid.visible && includeGrid,
              tomboOverlay,
              includeTombo: effectiveIncludeTombo,
              dpi: pageDpi,
              jpegQuality,
            })
          : engine.exportImage({
              cropRect: scope === 'selection' ? cropRect : null,
              vw,
              vh,
              camera,
              layers,
              format,
              includeBackground: format === 'jpeg' ? true : includeBackground,
              backgroundColor,
              grid,
              includeGrid: grid.visible && includeGrid,
              tomboOverlay,
              includeTombo: effectiveIncludeTombo,
              exportScale,
              maxDim: 6144,
              dpi: exportDpi,
              jpegQuality,
            });

      void exportPromise
        .then((res) => {
          if (!cancelled) {
            setPreview({
              url: res.previewUrl,
              width: res.width,
              height: res.height,
              blob: res.blob,
              wasDownscaled:
                'wasDownscaled' in res ? Boolean(res.wasDownscaled) : false,
            });
            setIsGenerating(false);
          }
        })
        .catch(() => {
          if (!cancelled) {
            setIsGenerating(false);
          }
        });
    }, format === 'jpeg' ? 80 : 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    isOpen,
    isBoundedPage,
    pageDpi,
    exportScale,
    exportDpi,
    jpegQuality,
    scope,
    cropRect,
    vw,
    vh,
    camera,
    layers,
    format,
    includeBackground,
    includeGrid,
    includeTombo,
    tomboOverlay,
    backgroundColor,
    grid,
    engine,
  ]);

  if (!isOpen) return null;

  const isBatchExporting = batchProgress !== null;

  const handleDownload = () => {
    if (!preview || isBatchExporting) return;
    const ext = format === 'jpeg' ? 'jpg' : 'png';
    const safeName =
      boardTitle.replace(/[\\/:*?"<>|]/g, '_').trim() || 'shirobook';
    const suffix =
      scope === 'selection'
        ? '_selection'
        : isBoundedPage
          ? '_page'
          : '_view';
    const url = URL.createObjectURL(preview.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safeName}${suffix}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onExportComplete(
      `${scope === 'selection' ? '選択範囲' : isBoundedPage ? 'ページ全体' : '表示範囲'}を${ext.toUpperCase()}で保存しました`
    );
    onClose();
  };

  const handleBatchExport = async () => {
    if (!onExportAllPagesSequential || isBatchExporting) return;
    setBatchProgress({current: 0, total: Math.max(1, totalPages)});
    try {
      await onExportAllPagesSequential({
        format,
        jpegQuality,
        includeBackground: format === 'jpeg' ? true : includeBackground,
        includeGrid: grid.visible && includeGrid,
        includeTombo,
        onProgress: (current, total) => {
          setBatchProgress({current, total});
        },
      });
      onClose();
    } finally {
      setBatchProgress(null);
    }
  };

  const extLabel = format === 'jpeg' ? 'jpg' : 'png';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/35 backdrop-blur-[2px] p-4"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div className="w-full max-w-md max-h-[92vh] flex flex-col rounded-2xl bg-white border border-zinc-200 shadow-2xl overflow-hidden text-zinc-900">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-100 shrink-0">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-zinc-900">
              画像を保存
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              現在のページ・選択範囲、または全ページ連番ZIPで書き出します
            </p>
          </div>
          <button
            type="button"
            disabled={isBatchExporting}
            onClick={onClose}
            aria-label="保存モーダルを閉じる"
            className="min-w-[38px] min-h-[38px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Scope Selector */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={isBatchExporting}
              onClick={() => onChangeScope('viewport')}
              className={`min-h-[44px] flex items-center justify-center gap-2 rounded-xl border px-3 text-xs font-medium transition-colors ${
                scope === 'viewport'
                  ? 'bg-zinc-900 text-white border-zinc-900'
                  : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
              }`}
            >
              <Monitor className="w-4 h-4 shrink-0" />
              <span>{isBoundedPage ? '用紙全体（原寸）' : '端末の表示範囲'}</span>
            </button>

            <button
              type="button"
              disabled={isBatchExporting}
              onClick={() => {
                onChangeScope('selection');
                onStartCropSelection();
              }}
              className={`min-h-[44px] flex items-center justify-center gap-2 rounded-xl border px-3 text-xs font-medium transition-colors ${
                scope === 'selection'
                  ? 'bg-zinc-900 text-white border-zinc-900'
                  : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
              }`}
            >
              <Crop className="w-4 h-4 shrink-0" />
              <span>選択範囲を指定</span>
            </button>
          </div>

          {scope === 'selection' && (
            <div className="flex items-center justify-between text-xs bg-zinc-50 rounded-xl px-3 py-2 border border-zinc-200/80">
              <span className="text-zinc-600">
                現在の切り出し範囲でプレビュー中
              </span>
              <button
                type="button"
                disabled={isBatchExporting}
                onClick={onStartCropSelection}
                className="font-semibold text-blue-600 hover:text-blue-700 whitespace-nowrap"
              >
                範囲を再調整
              </button>
            </div>
          )}

          {/* Live Rendered Preview */}
          <div className="rounded-xl border border-zinc-200 overflow-hidden checkerboard-bg h-44 flex items-center justify-center relative">
            {isGenerating || !preview ? (
              <span className="text-xs text-zinc-500">プレビュー生成中...</span>
            ) : (
              <img
                src={preview.url}
                alt="書き出しプレビュー"
                className="max-w-full max-h-full object-contain"
              />
            )}
          </div>

          {/* Output Scale & DPI Controls (Selection Crop) */}
          {showCustomResolutionControls && (
            <div className="space-y-2.5 pt-1 border-t border-zinc-100">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-zinc-500">
                  書き出し解像度倍率
                </span>
                <div className="flex items-center gap-1 p-0.5 rounded-xl bg-zinc-100">
                  {EXPORT_SCALE_OPTIONS.map((opt) => {
                    const active = Math.abs(exportScale - opt) < 0.03;
                    return (
                      <button
                        key={opt}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setExportScale(opt)}
                        className={`min-h-[30px] px-2.5 rounded-lg font-mono text-[11px] font-semibold tabular-nums transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-zinc-900 text-white shadow-xs'
                            : 'text-zinc-600 hover:text-zinc-900 hover:bg-white/80'
                        }`}
                      >
                        {opt}x
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-zinc-500 whitespace-nowrap">
                  PNG解像度 (DPI)
                </span>
                <div className="flex items-center gap-1 p-0.5 rounded-xl bg-zinc-100">
                  {BOARD_DPI_PRESETS.map((d) => {
                    const active = exportDpi === d;
                    return (
                      <button
                        key={d}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setExportDpi(d)}
                        className={`min-h-[30px] px-2 rounded-lg font-mono text-[11px] font-semibold tabular-nums transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-zinc-900 text-white shadow-xs'
                            : 'text-zinc-600 hover:text-zinc-900 hover:bg-white/80'
                        }`}
                      >
                        {d}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Output Info + Format Controls */}
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 rounded-xl bg-zinc-100">
                {(['png', 'jpeg'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    disabled={isBatchExporting}
                    onClick={() => setFormat(fmt)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-mono font-medium uppercase transition-colors ${
                      format === fmt
                        ? 'bg-white text-zinc-900 shadow-xs'
                        : 'text-zinc-600 hover:text-zinc-900'
                    }`}
                  >
                    {fmt}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                {format === 'png' && (
                  <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={includeBackground}
                      onChange={(e) => setIncludeBackground(e.target.checked)}
                      className="rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
                    />
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-3 h-3 rounded-full border border-zinc-300 inline-block"
                        style={{backgroundColor}}
                      />
                      <span>背景カラーを含める</span>
                    </span>
                  </label>
                )}

                {grid.visible && (
                  <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={includeGrid}
                      onChange={(e) => setIncludeGrid(e.target.checked)}
                      className="rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
                    />
                    <span className="inline-flex items-center gap-1.5">
                      <span
                        className="w-3 h-3 rounded-full border border-zinc-300 inline-block"
                        style={{
                          backgroundColor: grid.color,
                          opacity: grid.opacity,
                        }}
                      />
                      <span>罫線を含める</span>
                    </span>
                  </label>
                )}

                {tomboOverlay?.tombo.enabled && (
                  <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={includeTombo}
                      onChange={(e) => setIncludeTombo(e.target.checked)}
                      className="rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
                    />
                    <span className="inline-flex items-center gap-1.5">
                      <span className="w-3 h-3 rounded-full border border-sky-400 bg-sky-400/30 inline-block" />
                      <span>トンボ枠を含める</span>
                    </span>
                  </label>
                )}
              </div>
            </div>

            {/* JPEG Quality Slider */}
            {format === 'jpeg' && (
              <div className="rounded-xl bg-zinc-50 border border-zinc-200/80 px-3 py-2.5 space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-medium text-zinc-600">JPEG 品質</span>
                  <span className="font-mono font-semibold text-zinc-800 tabular-nums">
                    {jpegQualityPercent}%
                    {preview ? ` · 約 ${formatByteSize(preview.blob.size)}` : ''}
                  </span>
                </div>
                <input
                  type="range"
                  min={50}
                  max={100}
                  step={1}
                  disabled={isBatchExporting}
                  value={jpegQualityPercent}
                  onChange={(e) =>
                    setJpegQualityPercent(Number(e.target.value))
                  }
                  className="w-full h-1.5 accent-blue-600 cursor-pointer"
                />
                <div className="flex items-center justify-between text-[10px] text-zinc-400">
                  <span>軽量 (50%)</span>
                  <span>標準 (85%)</span>
                  <span>高画質 (100%)</span>
                </div>
              </div>
            )}

            {preview && (
              <div className="w-full flex flex-wrap items-center justify-between gap-1 text-[11px] font-mono tabular-nums text-zinc-500 pt-1 border-t border-zinc-100">
                <span className="font-semibold text-zinc-800">
                  {preview.width} × {preview.height} px · {effectiveDpi} dpi
                </span>
                <span>
                  印刷目安 {pixelsToMm(preview.width, effectiveDpi)} ×{' '}
                  {pixelsToMm(preview.height, effectiveDpi)} mm
                  {format === 'png'
                    ? ` · ${formatByteSize(preview.blob.size)}`
                    : ''}
                </span>
              </div>
            )}
          </div>

          {preview?.wasDownscaled && (
            <p className="text-[11px] text-amber-700 leading-relaxed">
              上限サイズ（最大 6144px）またはブラウザの上限に合わせて安全な解像度へ自動調整しました。
            </p>
          )}

          {/* Save Actions */}
          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={!preview || isGenerating || isBatchExporting}
              onClick={handleDownload}
              className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 active:scale-[0.99] transition disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>
                {scope === 'selection'
                  ? '選択範囲を保存'
                  : 'このページを画像保存'}
              </span>
            </button>

            {isBoundedPage &&
              scope === 'viewport' &&
              onExportAllPagesSequential && (
                <div className="space-y-1.5">
                  <button
                    type="button"
                    disabled={isBatchExporting}
                    onClick={() => void handleBatchExport()}
                    className="w-full min-h-[42px] px-3 flex items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-zinc-50 text-zinc-800 text-xs font-semibold hover:bg-zinc-100 active:scale-[0.99] transition disabled:opacity-60"
                  >
                    <FolderArchive className="w-4 h-4 shrink-0 text-zinc-600" />
                    <span>
                      {isBatchExporting
                        ? `連番ZIP書き出し中 (${batchProgress.current} / ${batchProgress.total} ページ)...`
                        : `全 ${totalPages} ページを連番ZIPで一括書き出し (001.${extLabel}〜)`}
                    </span>
                  </button>
                  {isBatchExporting && (
                    <div className="w-full h-1.5 bg-zinc-200 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-blue-600 transition-all duration-150"
                        style={{
                          width: `${Math.round(
                            (batchProgress.current /
                              Math.max(1, batchProgress.total)) *
                              100
                          )}%`,
                        }}
                      />
                    </div>
                  )}
                </div>
              )}
          </div>
        </div>
      </div>
    </div>
  );
};
