import React, {useEffect, useRef, useState} from 'react';
import {
  AlertTriangle,
  Brush,
  Check,
  Download,
  FileArchive,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import {
  BackupImportMode,
  BackupPreview,
  SettingsMigrationSelection,
  formatByteSize,
  inspectBackupArchive,
} from '../storage/backupArchive';
import {DockPosition} from '../types/board';

interface DataTransferModalProps {
  isOpen: boolean;
  initialFile: File | null;
  existingCustomBrushCount: number;
  existingCustomBrushFolderCount: number;
  isExporting: boolean;
  isExportingBrushes: boolean;
  onClose: () => void;
  onExportSettingsBackup: () => Promise<void>;
  onExportCustomBrushes: () => Promise<void>;
  onImportShirobrushFile: (file: File) => Promise<void>;
  onConfirmImport: (
    file: File,
    preview: BackupPreview,
    selection: SettingsMigrationSelection
  ) => Promise<void>;
}

function formatDateTime(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}/${m}/${day} ${hh}:${mm}`;
}

function formatDockPos(pos: DockPosition): string {
  if (pos === 'top') return '上';
  if (pos === 'bottom') return '下';
  if (pos === 'left') return '左';
  return '右';
}

function buildInitialSelection(
  preview: BackupPreview
): SettingsMigrationSelection {
  const s = preview.settings;
  return {
    importBrushes:
      preview.customBrushCount > 0 || preview.customBrushFolderCount > 0,
    brushMode: 'merge',
    shortcuts: Boolean(s),
    globalPressure: Boolean(s?.globalPressure),
    customGradients: Boolean(s?.customGradients && s.customGradients.length > 0),
    toolBrushProfiles: Boolean(s?.toolBrushProfiles),
    dockPosition: Boolean(s),
    stylusOnlyMode: Boolean(s),
    historyLimit: Boolean(s?.historyLimit !== undefined),
  };
}

export const DataTransferModal: React.FC<DataTransferModalProps> = ({
  isOpen,
  initialFile,
  existingCustomBrushCount,
  existingCustomBrushFolderCount,
  isExporting,
  isExportingBrushes,
  onClose,
  onExportSettingsBackup,
  onExportCustomBrushes,
  onImportShirobrushFile,
  onConfirmImport,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [selection, setSelection] = useState<SettingsMigrationSelection>({
    importBrushes: false,
    brushMode: 'merge',
    shortcuts: false,
    globalPressure: false,
    customGradients: false,
    toolBrushProfiles: false,
    dockPosition: false,
    stylusOnlyMode: false,
    historyLimit: false,
  });
  const [isInspecting, setIsInspecting] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);

  const isBusy =
    isInspecting || isImporting || isExporting || isExportingBrushes;

  const inspectFile = async (file: File) => {
    setErrorMessage(null);
    const lower = file.name.toLowerCase();

    // Direct .shirobrush import support
    if (lower.endsWith('.shirobrush')) {
      setIsImporting(true);
      try {
        await onImportShirobrushFile(file);
        onClose();
      } catch (err) {
        setErrorMessage(
          err instanceof Error
            ? err.message
            : '.shirobrush ファイルの読み込みに失敗しました'
        );
      } finally {
        setIsImporting(false);
      }
      return;
    }

    setIsInspecting(true);
    setPreview(null);
    setSelectedFile(file);
    try {
      const inspected = await inspectBackupArchive(file);
      setPreview(inspected);
      setSelection(buildInitialSelection(inspected));
    } catch (err) {
      setSelectedFile(null);
      setPreview(null);
      setErrorMessage(
        err instanceof Error
          ? err.message
          : 'バックアップファイルの読み込みに失敗しました'
      );
    } finally {
      setIsInspecting(false);
    }
  };

  useEffect(() => {
    if (!isOpen) {
      setSelectedFile(null);
      setPreview(null);
      setErrorMessage(null);
      setIsDragOver(false);
      setIsInspecting(false);
      setIsImporting(false);
      return;
    }
    if (initialFile) {
      void inspectFile(initialFile);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialFile]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isBusy) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isBusy, onClose]);

  if (!isOpen) return null;

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) {
      void inspectFile(file);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    if (isBusy) return;
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void inspectFile(file);
    }
  };

  const hasBrushesInArchive =
    preview !== null &&
    (preview.customBrushCount > 0 || preview.customBrushFolderCount > 0);

  const hasAnySelectedItem =
    (hasBrushesInArchive && selection.importBrushes) ||
    (Boolean(preview?.settings) &&
      (selection.shortcuts ||
        selection.globalPressure ||
        selection.customGradients ||
        selection.toolBrushProfiles ||
        selection.dockPosition ||
        selection.stylusOnlyMode ||
        selection.historyLimit));

  const handleExecuteImport = async () => {
    if (!selectedFile || !preview || isBusy || !hasAnySelectedItem) return;
    setErrorMessage(null);
    setIsImporting(true);
    try {
      await onConfirmImport(selectedFile, preview, selection);
      onClose();
    } catch (err) {
      setErrorMessage(
        err instanceof Error
          ? err.message
          : '設定・ブラシの復元中にエラーが発生しました。既存データは保護されています。'
      );
    } finally {
      setIsImporting(false);
    }
  };

  const toggleSettingField = (
    key: keyof Omit<SettingsMigrationSelection, 'brushMode'>
  ) => {
    setSelection((prev) => ({...prev, [key]: !prev[key]}));
  };

  const setBrushMode = (mode: BackupImportMode) => {
    setSelection((prev) => ({...prev, brushMode: mode}));
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/35 backdrop-blur-[2px] p-4"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <div
        className="fixed inset-0"
        onClick={() => {
          if (!isBusy) onClose();
        }}
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="data-transfer-modal-title"
        className="relative z-10 w-full max-w-lg max-h-[min(88dvh,720px)] flex flex-col rounded-2xl bg-white border border-zinc-200 shadow-2xl overflow-hidden text-zinc-900"
      >
        {/* Hidden file input (unrestricted accept ensures iOS/iPadOS Files never grays out .shiroboard / .shirobrush) */}
        <input
          ref={fileInputRef}
          type="file"
          onChange={handleFileInputChange}
          className="hidden"
          aria-hidden="true"
        />

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-zinc-100 shrink-0">
          <div>
            <h2
              id="data-transfer-modal-title"
              className="text-base font-semibold tracking-tight text-zinc-900"
            >
              設定・ブラシ移行
            </h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              旧ShiroBoardバックアップ（.shiroboard）や .shirobrush から設定・ブラシを取り込みます
            </p>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onClose}
            aria-label="設定・ブラシ移行モーダルを閉じる"
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-40 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl bg-red-50 border border-red-200 px-3.5 py-3 text-xs text-red-700"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <div className="leading-relaxed">{errorMessage}</div>
            </div>
          )}

          {isInspecting ? (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-zinc-600">
              <Loader2 className="w-6 h-6 animate-spin text-zinc-900" />
              <p className="text-sm font-medium text-zinc-800">
                バックアップファイルを検証中...
              </p>
              <p className="text-xs text-zinc-500">
                カスタムブラシと設定項目を確認しています
              </p>
            </div>
          ) : !preview ? (
            <>
              {/* File Selection & Dropzone */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-zinc-800">
                    ファイルから読み込む
                  </h3>
                  <span className="text-[11px] text-zinc-500">
                    .shiroboard / .shirobrush 対応
                  </span>
                </div>

                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    if (!isBusy) setIsDragOver(true);
                  }}
                  onDragLeave={() => setIsDragOver(false)}
                  onDrop={handleDrop}
                  className={`rounded-2xl border border-dashed px-5 py-7 text-center transition-colors ${
                    isDragOver
                      ? 'border-zinc-900 bg-zinc-100/80'
                      : 'border-zinc-300 bg-zinc-50/70'
                  }`}
                >
                  <FileArchive className="w-7 h-7 mx-auto text-zinc-500 mb-2.5" />
                  <p className="text-sm font-medium text-zinc-800">
                    .shiroboard / .shirobrush をここにドロップ
                  </p>
                  <p className="text-xs text-zinc-500 mt-1 leading-relaxed">
                    旧ShiroBoard のバックアップを読み込むと、無限ボード本体は無視してカスタムブラシと設定だけを選択的に復元できます
                  </p>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => fileInputRef.current?.click()}
                    className="mt-4 min-h-[44px] px-5 inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-zinc-800 active:scale-[0.99] transition disabled:opacity-50"
                  >
                    {isImporting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>読み込み中...</span>
                      </>
                    ) : (
                      <>
                        <Upload className="w-4 h-4" />
                        <span>ファイルを選択</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Export Section */}
              <div className="pt-4 border-t border-zinc-100 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-zinc-800">
                    この端末の設定・ブラシを書き出す
                  </h3>
                  <span className="text-[11px] text-zinc-500 font-mono tabular-nums">
                    ブラシ {existingCustomBrushCount} 本
                    {existingCustomBrushFolderCount > 0
                      ? ` · フォルダ ${existingCustomBrushFolderCount} 件`
                      : ''}
                  </span>
                </div>
                <p className="text-xs text-zinc-500 leading-relaxed">
                  別端末の ShiroBook へカスタムブラシ・ショートカット・筆圧カーブ・カスタムグラデーション等を移行できます。冊子本体の書き出しは「冊子一覧」から行えます。
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      void onExportSettingsBackup();
                    }}
                    className="min-h-[44px] px-3.5 flex items-center justify-center gap-2 rounded-xl border border-zinc-300 bg-white text-zinc-900 text-xs font-semibold hover:bg-zinc-50 active:scale-[0.99] transition disabled:opacity-50"
                  >
                    {isExporting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        <span>書き出し中...</span>
                      </>
                    ) : (
                      <>
                        <Download className="w-4 h-4 shrink-0" />
                        <span>設定＋ブラシ一括保存</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={isBusy || existingCustomBrushCount === 0}
                    onClick={() => {
                      void onExportCustomBrushes();
                    }}
                    className="min-h-[44px] px-3.5 flex items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-zinc-50 text-zinc-800 text-xs font-medium hover:bg-zinc-100 active:scale-[0.99] transition disabled:opacity-40"
                  >
                    {isExportingBrushes ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        <span>書き出し中...</span>
                      </>
                    ) : (
                      <>
                        <Brush className="w-4 h-4 shrink-0" />
                        <span>ブラシのみ (.shirobrush)</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </>
          ) : (
            <>
              {/* Verified Archive Summary */}
              <div className="rounded-xl bg-zinc-50 border border-zinc-200/80 p-4 space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-zinc-900 truncate">
                      {selectedFile?.name}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11px] text-zinc-500">
                      {preview.customBrushCount > 0 && (
                        <span className="font-mono tabular-nums font-medium text-zinc-700">
                          ブラシ {preview.customBrushCount} 本
                        </span>
                      )}
                      {preview.customBrushFolderCount > 0 && (
                        <>
                          {preview.customBrushCount > 0 && (
                            <span aria-hidden="true">·</span>
                          )}
                          <span className="font-mono tabular-nums">
                            フォルダ {preview.customBrushFolderCount} 件
                          </span>
                        </>
                      )}
                      {preview.hasSettings && (
                        <>
                          {hasBrushesInArchive && (
                            <span aria-hidden="true">·</span>
                          )}
                          <span className="font-medium text-zinc-700">
                            アプリ設定あり
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {formatByteSize(preview.fileSizeBytes)}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-zinc-400 font-mono tabular-nums">
                      書き出し日時: {formatDateTime(preview.exportedAt)}
                    </div>
                  </div>

                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => fileInputRef.current?.click()}
                    className="min-h-[36px] px-2.5 text-[11px] font-medium text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/70 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-40"
                  >
                    別ファイルを選択
                  </button>
                </div>

                {preview.ignoredBoardCount > 0 && (
                  <p className="text-[11px] text-zinc-500 pt-2 border-t border-zinc-200/70 leading-relaxed">
                    ファイル内の無限ボード {preview.ignoredBoardCount} 件は無視され、チェックしたカスタムブラシ・設定のみを取り込みます。
                  </p>
                )}
              </div>

              {/* Custom Brushes & Folders Selection */}
              {hasBrushesInArchive && (
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-zinc-800">
                    カスタムブラシ・フォルダ
                  </div>

                  <label className="min-h-[44px] flex items-start gap-2.5 rounded-xl border border-zinc-200 px-3.5 py-2.5 cursor-pointer hover:bg-zinc-50 transition-colors">
                    <input
                      type="checkbox"
                      disabled={isBusy}
                      checked={selection.importBrushes}
                      onChange={() => toggleSettingField('importBrushes')}
                      className="mt-0.5 w-4 h-4 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-zinc-900">
                        カスタムブラシ {preview.customBrushCount} 本
                        {preview.customBrushFolderCount > 0
                          ? `・フォルダ ${preview.customBrushFolderCount} 件`
                          : ''}
                        を取り込む
                      </div>
                      <p className="text-[11px] text-zinc-500 mt-0.5">
                        先端画像・紙目テクスチャ・フォルダ構成を含めて復元します
                      </p>
                    </div>
                  </label>

                  {selection.importBrushes && (
                    <div className="grid grid-cols-2 gap-2 pl-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setBrushMode('merge')}
                        className={`min-h-[48px] text-left rounded-xl border px-3 py-2 transition-colors flex items-start gap-2 ${
                          selection.brushMode === 'merge'
                            ? 'border-zinc-900 bg-zinc-50 ring-1 ring-zinc-900'
                            : 'border-zinc-200 hover:border-zinc-300 bg-white'
                        }`}
                      >
                        <span
                          className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                            selection.brushMode === 'merge'
                              ? 'border-zinc-900 bg-zinc-900 text-white'
                              : 'border-zinc-300 bg-white'
                          }`}
                        >
                          {selection.brushMode === 'merge' && (
                            <Check className="w-3 h-3" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-900">
                            追加取り込み
                          </div>
                          <div className="text-[10px] text-zinc-500 mt-0.5">
                            既存の {existingCustomBrushCount} 本を保持
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setBrushMode('replace')}
                        className={`min-h-[48px] text-left rounded-xl border px-3 py-2 transition-colors flex items-start gap-2 ${
                          selection.brushMode === 'replace'
                            ? 'border-red-600 bg-red-50/40 ring-1 ring-red-600'
                            : 'border-zinc-200 hover:border-zinc-300 bg-white'
                        }`}
                      >
                        <span
                          className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                            selection.brushMode === 'replace'
                              ? 'border-red-600 bg-red-600 text-white'
                              : 'border-zinc-300 bg-white'
                          }`}
                        >
                          {selection.brushMode === 'replace' && (
                            <Check className="w-3 h-3" />
                          )}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-900">
                            すべて置き換え
                          </div>
                          <div className="text-[10px] text-zinc-500 mt-0.5">
                            既存ブラシを上書き
                          </div>
                        </div>
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Selective App Settings Restoration */}
              {preview.settings && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-zinc-800">
                    取り込む設定項目
                  </div>
                  <div className="rounded-xl border border-zinc-200 divide-y divide-zinc-100 overflow-hidden">
                    <label className="min-h-[42px] flex items-center justify-between gap-3 px-3.5 py-2 cursor-pointer hover:bg-zinc-50 transition-colors">
                      <span className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          disabled={isBusy}
                          checked={selection.shortcuts}
                          onChange={() => toggleSettingField('shortcuts')}
                          className="w-4 h-4 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900 shrink-0"
                        />
                        <span className="text-xs font-medium text-zinc-800">
                          ショートカット設定
                        </span>
                      </span>
                    </label>

                    {preview.settings.globalPressure && (
                      <label className="min-h-[42px] flex items-center justify-between gap-3 px-3.5 py-2 cursor-pointer hover:bg-zinc-50 transition-colors">
                        <span className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            disabled={isBusy}
                            checked={selection.globalPressure}
                            onChange={() =>
                              toggleSettingField('globalPressure')
                            }
                            className="w-4 h-4 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900 shrink-0"
                          />
                          <span className="text-xs font-medium text-zinc-800">
                            筆圧カーブ・描画応答設定
                          </span>
                        </span>
                      </label>
                    )}

                    {preview.settings.customGradients &&
                      preview.settings.customGradients.length > 0 && (
                        <label className="min-h-[42px] flex items-center justify-between gap-3 px-3.5 py-2 cursor-pointer hover:bg-zinc-50 transition-colors">
                          <span className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              disabled={isBusy}
                              checked={selection.customGradients}
                              onChange={() =>
                                toggleSettingField('customGradients')
                              }
                              className="w-4 h-4 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900 shrink-0"
                            />
                            <span className="text-xs font-medium text-zinc-800">
                              カスタムグラデーション
                            </span>
                          </span>
                          <span className="text-[11px] font-mono tabular-nums text-zinc-400 shrink-0">
                            {preview.settings.customGradients.length} 件
                          </span>
                        </label>
                      )}

                    {preview.settings.toolBrushProfiles && (
                      <label className="min-h-[42px] flex items-center justify-between gap-3 px-3.5 py-2 cursor-pointer hover:bg-zinc-50 transition-colors">
                        <span className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            disabled={isBusy}
                            checked={selection.toolBrushProfiles}
                            onChange={() =>
                              toggleSettingField('toolBrushProfiles')
                            }
                            className="w-4 h-4 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900 shrink-0"
                          />
                          <span className="text-xs font-medium text-zinc-800">
                            ツールプロファイル（サイズ・補正など）
                          </span>
                        </span>
                      </label>
                    )}

                    <label className="min-h-[42px] flex items-center justify-between gap-3 px-3.5 py-2 cursor-pointer hover:bg-zinc-50 transition-colors">
                      <span className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          disabled={isBusy}
                          checked={selection.dockPosition}
                          onChange={() => toggleSettingField('dockPosition')}
                          className="w-4 h-4 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900 shrink-0"
                        />
                        <span className="text-xs font-medium text-zinc-800">
                          ドック配置
                        </span>
                      </span>
                      <span className="text-[11px] text-zinc-400 shrink-0">
                        {formatDockPos(preview.settings.dockPosition)}
                      </span>
                    </label>

                    <label className="min-h-[42px] flex items-center justify-between gap-3 px-3.5 py-2 cursor-pointer hover:bg-zinc-50 transition-colors">
                      <span className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          disabled={isBusy}
                          checked={selection.stylusOnlyMode}
                          onChange={() => toggleSettingField('stylusOnlyMode')}
                          className="w-4 h-4 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900 shrink-0"
                        />
                        <span className="text-xs font-medium text-zinc-800">
                          ペン専用モード
                        </span>
                      </span>
                      <span className="text-[11px] font-mono text-zinc-400 shrink-0">
                        {preview.settings.stylusOnlyMode ? 'ON' : 'OFF'}
                      </span>
                    </label>

                    {preview.settings.historyLimit !== undefined && (
                      <label className="min-h-[42px] flex items-center justify-between gap-3 px-3.5 py-2 cursor-pointer hover:bg-zinc-50 transition-colors">
                        <span className="flex items-center gap-2.5 min-w-0">
                          <input
                            type="checkbox"
                            disabled={isBusy}
                            checked={selection.historyLimit}
                            onChange={() => toggleSettingField('historyLimit')}
                            className="w-4 h-4 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900 shrink-0"
                          />
                          <span className="text-xs font-medium text-zinc-800">
                            Undo 履歴上限
                          </span>
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-zinc-400 shrink-0">
                          {preview.settings.historyLimit} 回
                        </span>
                      </label>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer CTA (only shown when archive is ready to import) */}
        {preview && !isInspecting && (
          <div className="px-5 py-3.5 border-t border-zinc-100 bg-white flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              disabled={isBusy}
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl border border-zinc-200 text-xs font-medium text-zinc-700 hover:bg-zinc-100 transition-colors disabled:opacity-40"
            >
              キャンセル
            </button>
            <button
              type="button"
              disabled={isBusy || !hasAnySelectedItem}
              onClick={() => {
                void handleExecuteImport();
              }}
              className={`min-h-[44px] px-5 flex items-center justify-center gap-2 rounded-xl text-xs font-semibold text-white transition active:scale-[0.99] disabled:opacity-45 ${
                hasBrushesInArchive &&
                selection.importBrushes &&
                selection.brushMode === 'replace'
                  ? 'bg-red-600 hover:bg-red-700'
                  : 'bg-zinc-900 hover:bg-zinc-800'
              }`}
            >
              {isImporting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>取り込み中...</span>
                </>
              ) : (
                <span>選択した項目を取り込む</span>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
