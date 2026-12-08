import React, {useEffect, useState} from 'react';
import {Download, FileCode2, FolderArchive, Layers, X} from 'lucide-react';
import {
  SketchbookPageRecord,
  SketchbookRecord,
  normalizeMangaBindingDirection,
  resolveBookDpi,
} from '../types/sketchbook';

export interface PsdExportModalOptions {
  scope: 'current' | 'all';
  splitSpreads: boolean;
  includeTomboLayer: boolean;
  onProgress: (current: number, total: number) => void;
}

interface PsdExportModalProps {
  isOpen: boolean;
  book: SketchbookRecord;
  activePageIndex: number;
  activePage: SketchbookPageRecord | null;
  spreadPageCount: number;
  anyTomboEnabled: boolean;
  activeTomboEnabled: boolean;
  onClose: () => void;
  onExport: (options: PsdExportModalOptions) => Promise<void>;
}

export const PsdExportModal: React.FC<PsdExportModalProps> = ({
  isOpen,
  book,
  activePageIndex,
  activePage,
  spreadPageCount,
  anyTomboEnabled,
  activeTomboEnabled,
  onClose,
  onExport,
}) => {
  const [scope, setScope] = useState<'current' | 'all'>('current');
  const [splitSpreads, setSplitSpreads] = useState(true);
  const [includeTomboLayer, setIncludeTomboLayer] = useState(true);
  const [progress, setProgress] = useState<{
    current: number;
    total: number;
  } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setScope('current');
      setSplitSpreads(true);
      setIncludeTomboLayer(true);
      setProgress(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const isExporting = progress !== null;
  const binding = normalizeMangaBindingDirection(book.bindingDirection);
  const dpi = resolveBookDpi(book);
  const totalBookPages = book.pageIds.length;
  const activeIsSpread = Boolean(activePage?.isSpread);

  const relevantHasSpreads =
    scope === 'current' ? activeIsSpread : spreadPageCount > 0;
  const relevantHasTombo =
    scope === 'current' ? activeTomboEnabled : anyTomboEnabled;

  const estimatedFileCount =
    scope === 'current'
      ? activeIsSpread && splitSpreads
        ? 2
        : 1
      : splitSpreads
        ? totalBookPages + spreadPageCount
        : totalBookPages;

  const outputsZip = scope === 'all' || estimatedFileCount > 1;

  const handleStartExport = async () => {
    if (isExporting) return;
    setProgress({current: 0, total: Math.max(1, estimatedFileCount)});
    try {
      await onExport({
        scope,
        splitSpreads,
        includeTomboLayer,
        onProgress: (current, total) => setProgress({current, total}),
      });
      onClose();
    } finally {
      setProgress(null);
    }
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
            <div className="w-8 h-8 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center">
              <FileCode2 className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold tracking-tight text-zinc-900">
                PSD 書き出し（クリスタ移行用）
              </h2>
              <p className="text-[11px] text-zinc-500">
                {book.title} · {dpi} dpi ·{' '}
                {binding === 'rtl' ? '右綴じ' : '左綴じ'}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isExporting}
            onClick={onClose}
            aria-label="閉じる"
            className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {/* Scope Selector */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-semibold text-zinc-600">
              書き出し範囲
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isExporting}
                onClick={() => setScope('current')}
                className={`min-h-[48px] px-3 py-2 rounded-xl border text-left transition-colors ${
                  scope === 'current'
                    ? 'bg-zinc-900 text-white border-zinc-900'
                    : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                }`}
              >
                <div className="text-xs font-semibold">現在のページのみ</div>
                <div
                  className={`text-[10px] mt-0.5 ${
                    scope === 'current' ? 'text-zinc-300' : 'text-zinc-500'
                  }`}
                >
                  P.{activePageIndex + 1}
                  {activeIsSpread ? '（見開き）' : '（単ページ）'}
                </div>
              </button>

              <button
                type="button"
                disabled={isExporting}
                onClick={() => setScope('all')}
                className={`min-h-[48px] px-3 py-2 rounded-xl border text-left transition-colors ${
                  scope === 'all'
                    ? 'bg-zinc-900 text-white border-zinc-900'
                    : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                }`}
              >
                <div className="text-xs font-semibold">全ページ連番 ZIP</div>
                <div
                  className={`text-[10px] mt-0.5 ${
                    scope === 'all' ? 'text-zinc-300' : 'text-zinc-500'
                  }`}
                >
                  全 {totalBookPages} ページ
                  {spreadPageCount > 0 ? `（見開き ${spreadPageCount}）` : ''}
                </div>
              </button>
            </div>
          </div>

          {/* Manga PSD Options */}
          <div className="space-y-2.5 rounded-xl bg-zinc-50 border border-zinc-200/80 p-3.5">
            <label
              className={`flex items-start gap-2.5 text-xs ${
                relevantHasSpreads
                  ? 'text-zinc-800 cursor-pointer'
                  : 'text-zinc-400 cursor-default'
              }`}
            >
              <input
                type="checkbox"
                disabled={isExporting || !relevantHasSpreads}
                checked={splitSpreads}
                onChange={(e) => setSplitSpreads(e.target.checked)}
                className="mt-0.5 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
              />
              <div>
                <div className="font-semibold">
                  見開きページを単ページ 2 枚へ自動分割
                </div>
                <div className="text-[11px] text-zinc-500 mt-0.5 leading-relaxed">
                  {binding === 'rtl'
                    ? '右綴じ順（右ページ → 左ページ）の連番 PSD として分割書き出しします。'
                    : '左綴じ順（左ページ → 右ページ）の連番 PSD として分割書き出しします。'}
                </div>
              </div>
            </label>

            <div className="border-t border-zinc-200/70 pt-2.5">
              <label
                className={`flex items-start gap-2.5 text-xs ${
                  relevantHasTombo
                    ? 'text-zinc-800 cursor-pointer'
                    : 'text-zinc-400 cursor-default'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={isExporting || !relevantHasTombo}
                  checked={includeTomboLayer}
                  onChange={(e) => setIncludeTomboLayer(e.target.checked)}
                  className="mt-0.5 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
                />
                <div>
                  <div className="font-semibold">
                    最上位「トンボガイド」レイヤーを自動追加
                  </div>
                  <div className="text-[11px] text-zinc-500 mt-0.5 leading-relaxed">
                    トンボが有効なページに、クリスタ側で ON/OFF できるガイド用レイヤーを含めます。
                  </div>
                </div>
              </label>
            </div>
          </div>

          {/* Compatibility & Output Summary */}
          <div className="rounded-xl border border-zinc-200 px-3.5 py-2.5 space-y-1.5 text-[11px] text-zinc-600">
            <div className="flex items-center justify-between font-medium text-zinc-800">
              <span className="inline-flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-zinc-500" />
                出力形式
              </span>
              <span className="font-mono tabular-nums">
                {outputsZip
                  ? `ZIP (${estimatedFileCount} ファイル · 001.psd〜)`
                  : '単体 PSD (.psd)'}
              </span>
            </div>
            <p className="text-[10px] text-zinc-500 leading-relaxed">
              多階層フォルダ・ブレンドモード・クリッピング・透明ピクセル保護・解像度（{dpi} DPI / 0x03ED）を維持したまま CLIP STUDIO PAINT 等へ取り込めます。
            </p>
          </div>

          {/* Progress bar */}
          {isExporting && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-medium text-zinc-700">
                <span>PSD を生成しています...</span>
                <span className="font-mono tabular-nums">
                  {progress.current} / {progress.total}
                </span>
              </div>
              <div className="w-full h-1.5 bg-zinc-200 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-600 transition-all duration-150"
                  style={{
                    width: `${Math.round(
                      (progress.current / Math.max(1, progress.total)) * 100
                    )}%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Action */}
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              disabled={isExporting}
              onClick={onClose}
              className="flex-1 min-h-[44px] rounded-xl border border-zinc-200 bg-white text-xs font-semibold text-zinc-700 hover:bg-zinc-50 disabled:opacity-40"
            >
              キャンセル
            </button>
            <button
              type="button"
              disabled={isExporting}
              onClick={() => void handleStartExport()}
              className="flex-[1.7] min-h-[44px] rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 active:scale-[0.99] transition flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {outputsZip ? (
                <FolderArchive className="w-4 h-4" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>
                {isExporting
                  ? '書き出し中...'
                  : outputsZip
                    ? `連番 PSD (ZIP) を書き出す`
                    : 'PSD を書き出す'}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
