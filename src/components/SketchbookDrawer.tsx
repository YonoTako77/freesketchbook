import React, {useEffect, useRef, useState} from 'react';
import {
  BookOpen,
  Check,
  ChevronDown,
  Download,
  FileArchive,
  FolderOpen,
  FolderSync,
  HardDrive,
  Layers,
  Pencil,
  Plus,
  Printer,
  Scaling,
  Trash2,
  Unplug,
  Upload,
  X,
} from 'lucide-react';
import {
  DEFAULT_SCREEN_DPI,
  MangaBindingDirection,
  MangaTomboSettings,
  SketchbookRecord,
  SketchbookSizePresetId,
  SketchbookStorageStatus,
  clampDpi,
  computeScaledDevicePageSize,
  createDefaultMangaTomboSettings,
  resolveBookDpi,
} from '../types/sketchbook';
import {
  CanvasSizeDraft,
  CanvasSizeResolutionForm,
  createInitialCanvasSizeDraft,
} from './CanvasSizeResolutionForm';

interface SketchbookDrawerProps {
  isOpen: boolean;
  books: readonly SketchbookRecord[];
  activeBookId: string;
  viewportWidth?: number;
  viewportHeight?: number;
  storageStatus: SketchbookStorageStatus;
  storageBusyMessage: string | null;
  onClose: () => void;
  onSelectBook: (bookId: string) => void;
  onCreateBook: (params: {
    title: string;
    pageWidth: number;
    pageHeight: number;
    sizePreset: SketchbookSizePresetId;
    dpi: number;
    resolutionScale: number;
    bindingDirection: MangaBindingDirection;
    defaultSpread: boolean;
    defaultTombo?: MangaTomboSettings;
  }) => void;
  onRequestResizeBook: (bookId: string) => void;
  onRenameBook: (bookId: string, title: string) => void;
  onDeleteBook: (bookId: string) => void;
  onConnectOsFolder: () => void;
  onReconnectOsFolder: () => void;
  onDisconnectOsFolder: () => void;
  onExportBookArchive: (bookId?: string) => void;
  onImportBookArchive: (file: File) => void;
  onExportCurrentPagePsd?: () => void;
  onImportPsdFile?: (file: File) => void;
  onPrintBookPdf: () => void;
  onOpenSettingsMigration?: () => void;
}

export const SketchbookDrawer: React.FC<SketchbookDrawerProps> = ({
  isOpen,
  books,
  activeBookId,
  viewportWidth,
  viewportHeight,
  storageStatus,
  storageBusyMessage,
  onClose,
  onSelectBook,
  onCreateBook,
  onRequestResizeBook,
  onRenameBook,
  onDeleteBook,
  onConnectOsFolder,
  onReconnectOsFolder,
  onDisconnectOsFolder,
  onExportBookArchive,
  onImportBookArchive,
  onExportCurrentPagePsd,
  onImportPsdFile,
  onPrintBookPdf,
  onOpenSettingsMigration,
}) => {
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [sizeDraft, setSizeDraft] = useState<CanvasSizeDraft>(() =>
    createInitialCanvasSizeDraft({viewportWidth, viewportHeight})
  );
  const [newBindingDirection, setNewBindingDirection] =
    useState<MangaBindingDirection>('rtl');
  const [newDefaultSpread, setNewDefaultSpread] = useState(false);
  const [newEnableTombo, setNewEnableTombo] = useState(false);

  // Separated selection state: single click selects, double-click/Enter/button opens
  const [selectedBookId, setSelectedBookId] = useState<string>(activeBookId);
  const [editingBookId, setEditingBookId] = useState<string | null>(null);
  const [draftTitle, setDraftTitle] = useState('');
  const [confirmDeleteBookId, setConfirmDeleteBookId] = useState<string | null>(
    null
  );
  const [openTransferMenu, setOpenTransferMenu] = useState<
    'import' | 'export' | null
  >(null);
  const [contextMenu, setContextMenu] = useState<{
    bookId: string;
    x: number;
    y: number;
  } | null>(null);

  const archiveInputRef = useRef<HTMLInputElement | null>(null);
  const psdInputRef = useRef<HTMLInputElement | null>(null);

  // Reset transient menus & sync selectedBookId when drawer opens
  useEffect(() => {
    if (isOpen) {
      setSelectedBookId(activeBookId || books[0]?.id || '');
      setConfirmDeleteBookId(null);
      setEditingBookId(null);
      setOpenTransferMenu(null);
      setContextMenu(null);
    }
  }, [isOpen, activeBookId]);

  // Keep selectedBookId pointing to an existing book if list changes (e.g. after deleting a non-active book)
  useEffect(() => {
    if (!isOpen) return;
    if (books.length === 0) return;
    if (!books.some((b) => b.id === selectedBookId)) {
      setSelectedBookId(
        books.some((b) => b.id === activeBookId) ? activeBookId : books[0].id
      );
    }
  }, [isOpen, books, selectedBookId, activeBookId]);

  // Keep live device dimensions synchronized with viewport changes while preserving multiplier
  useEffect(() => {
    if (!isOpen) return;
    setSizeDraft((prev) => {
      if (prev.sizePreset !== 'device') return prev;
      const scaled = computeScaledDevicePageSize(
        viewportWidth,
        viewportHeight,
        prev.resolutionScale
      );
      if (
        prev.width === scaled.width &&
        prev.height === scaled.height &&
        prev.baseWidth === scaled.baseWidth &&
        prev.baseHeight === scaled.baseHeight
      ) {
        return prev;
      }
      return {
        ...prev,
        width: scaled.width,
        height: scaled.height,
        dpi: clampDpi(Math.round(DEFAULT_SCREEN_DPI * scaled.effectiveScale)),
        wasClamped: scaled.wasClamped,
        baseWidth: scaled.baseWidth,
        baseHeight: scaled.baseHeight,
      };
    });
  }, [isOpen, viewportWidth, viewportHeight]);

  // Keyboard navigation in drawer: Enter opens selected book, ArrowUp/Down moves selection, Esc closes menus/drawer
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT')
      ) {
        return;
      }
      if (e.key === 'Escape') {
        if (contextMenu) {
          setContextMenu(null);
          return;
        }
        if (openTransferMenu) {
          setOpenTransferMenu(null);
          return;
        }
        if (confirmDeleteBookId) {
          setConfirmDeleteBookId(null);
          return;
        }
        onClose();
        return;
      }
      if (showCreateForm || editingBookId) return;

      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (books.length === 0) return;
        const idx = books.findIndex((b) => b.id === selectedBookId);
        const nextIdx =
          e.key === 'ArrowDown'
            ? (idx + 1 + books.length) % books.length
            : (idx - 1 + books.length) % books.length;
        setSelectedBookId(books[nextIdx].id);
        setConfirmDeleteBookId(null);
      } else if (e.key === 'Enter' && selectedBookId) {
        e.preventDefault();
        onSelectBook(selectedBookId);
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isOpen,
    books,
    selectedBookId,
    showCreateForm,
    editingBookId,
    contextMenu,
    openTransferMenu,
    confirmDeleteBookId,
    onSelectBook,
    onClose,
  ]);

  if (!isOpen) return null;

  const selectedBook =
    books.find((b) => b.id === selectedBookId) ?? books[0] ?? null;

  const openBookAndClose = (bookId: string) => {
    onSelectBook(bookId);
    onClose();
  };

  const handleSubmitCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const fallbackTitle = `スケッチブック ${books.length + 1}`;
    onCreateBook({
      title: newTitle.trim() || fallbackTitle,
      pageWidth: sizeDraft.width,
      pageHeight: sizeDraft.height,
      sizePreset: sizeDraft.sizePreset,
      dpi: sizeDraft.dpi,
      resolutionScale: sizeDraft.resolutionScale,
      bindingDirection: newBindingDirection,
      defaultSpread: newDefaultSpread,
      defaultTombo: newEnableTombo
        ? createDefaultMangaTomboSettings({enabled: true})
        : undefined,
    });
    setNewTitle('');
    setNewBindingDirection('rtl');
    setNewDefaultSpread(false);
    setNewEnableTombo(false);
    setShowCreateForm(false);
    onClose();
  };

  const commitRename = () => {
    if (!editingBookId) return;
    const trimmed = draftTitle.trim();
    if (trimmed) {
      onRenameBook(editingBookId, trimmed.slice(0, 40));
    }
    setEditingBookId(null);
  };

  const startRenameBook = (book: SketchbookRecord) => {
    setSelectedBookId(book.id);
    setConfirmDeleteBookId(null);
    setEditingBookId(book.id);
    setDraftTitle(book.title);
  };

  const handleConfirmDelete = (bookId: string) => {
    const idx = books.findIndex((b) => b.id === bookId);
    const remaining = books.filter((b) => b.id !== bookId);
    if (remaining.length > 0) {
      const nextSelected = remaining[Math.min(idx, remaining.length - 1)];
      setSelectedBookId(nextSelected.id);
    }
    setConfirmDeleteBookId(null);
    onDeleteBook(bookId);
  };

  const contextBook = contextMenu
    ? books.find((b) => b.id === contextMenu.bookId) ?? null
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-start bg-zinc-950/30 backdrop-blur-[2px]"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="スケッチブック一覧"
        onPointerDown={(e) => {
          e.stopPropagation();
          if (contextMenu) setContextMenu(null);
          if (
            openTransferMenu &&
            !(e.target as HTMLElement).closest('[data-transfer-menu]')
          ) {
            setOpenTransferMenu(null);
          }
        }}
        className="w-[min(376px,92vw)] h-full bg-white border-r border-zinc-200 shadow-2xl shadow-zinc-950/15 flex flex-col text-zinc-900 relative"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-3.5 border-b border-zinc-200/80 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <BookOpen className="w-4 h-4 text-zinc-700 shrink-0" />
            <h2 className="text-sm font-semibold tracking-tight text-zinc-900 truncate">
              ShiroBook 冊子一覧
            </h2>
            <span className="font-mono text-xs tabular-nums text-zinc-400">
              ({books.length})
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="冊子一覧を閉じる"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* OS Local Storage & Unified Import/Export Section */}
          <section className="rounded-xl border border-zinc-200/90 bg-zinc-50/75 p-3 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-zinc-500">
                  <HardDrive className="w-3.5 h-3.5 shrink-0" />
                  <span>保存先ストレージ</span>
                </div>
                <p className="text-xs font-semibold text-zinc-900 mt-0.5 truncate">
                  {storageStatus.label}
                </p>
              </div>
              {storageStatus.kind === 'fs-access' && (
                <button
                  type="button"
                  onClick={onDisconnectOsFolder}
                  title="OSフォルダ直結を解除してOPFS保存に戻す"
                  className="min-h-[32px] px-2 flex items-center gap-1 rounded-lg text-[11px] font-medium text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/60 transition-colors shrink-0"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  <span>解除</span>
                </button>
              )}
            </div>

            {storageBusyMessage && (
              <p className="text-[11px] font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-lg px-2.5 py-1.5">
                {storageBusyMessage}
              </p>
            )}

            {/* PC Direct OS Folder Controls */}
            {storageStatus.supportsOsFolderPicker && (
              <div className="flex flex-col gap-1.5">
                {storageStatus.needsPermissionReconnect && (
                  <button
                    type="button"
                    onClick={onReconnectOsFolder}
                    className="w-full min-h-[40px] px-3 flex items-center justify-center gap-1.5 rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-zinc-800 transition-colors"
                  >
                    <FolderSync className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      OSフォルダ「{storageStatus.savedDirectoryName}」を再接続
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onConnectOsFolder}
                  className="w-full min-h-[40px] px-3 flex items-center justify-center gap-1.5 rounded-xl border border-zinc-300 bg-white text-zinc-800 text-xs font-medium hover:bg-zinc-100 transition-colors"
                >
                  <FolderOpen className="w-4 h-4 shrink-0" />
                  <span>
                    {storageStatus.kind === 'fs-access'
                      ? '別のOSフォルダへ変更'
                      : 'OSローカルフォルダを直結保存先に指定'}
                  </span>
                </button>
              </div>
            )}

            {!storageStatus.supportsOsFolderPicker && (
              <p className="text-[11px] text-zinc-500 leading-relaxed">
                端末の高速ファイル領域（OPFS）へ自動保存されます。大容量保管や外部ソフト連携には下のインポート／エクスポートをご利用ください。
              </p>
            )}

            {/* Unified Import (.shirobook / .psd), Export (.shirobook / .psd), & PDF Print */}
            <div
              className="grid grid-cols-3 gap-1.5 pt-1.5 border-t border-zinc-200/70 relative"
              data-transfer-menu
            >
              {/* Export Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() =>
                    setOpenTransferMenu((prev) =>
                      prev === 'export' ? null : 'export'
                    )
                  }
                  aria-expanded={openTransferMenu === 'export'}
                  title=".shirobook 冊子出力 / .psd 多階層出力"
                  className={`w-full min-h-[38px] px-1.5 flex items-center justify-center gap-1 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap ${
                    openTransferMenu === 'export'
                      ? 'border-zinc-900 bg-zinc-900 text-white'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900'
                  }`}
                >
                  <Download className="w-3.5 h-3.5 shrink-0" />
                  <span>出力</span>
                  <ChevronDown className="w-3 h-3 opacity-70 shrink-0" />
                </button>
                {openTransferMenu === 'export' && (
                  <div className="absolute left-0 top-full mt-1.5 z-30 w-60 rounded-xl border border-zinc-200 bg-white shadow-xl p-1.5 space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenTransferMenu(null);
                        onExportBookArchive(selectedBook?.id);
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-zinc-100 transition-colors flex items-start gap-2"
                    >
                      <FileArchive className="w-4 h-4 text-zinc-600 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-zinc-900">
                          冊子アーカイブ (.shirobook)
                        </div>
                        <div className="text-[10px] text-zinc-500 truncate">
                          {selectedBook
                            ? `「${selectedBook.title}」全ページを保存`
                            : '現在の冊子を丸ごと保存'}
                        </div>
                      </div>
                    </button>
                    {onExportCurrentPagePsd && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenTransferMenu(null);
                          onExportCurrentPagePsd();
                        }}
                        className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-blue-50 transition-colors flex items-start gap-2"
                      >
                        <Layers className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-900">
                            Photoshop / クリスタ PSD (.psd)
                          </div>
                          <div className="text-[10px] text-zinc-500">
                            単一/全ページ一括・見開き自動分割・トンボ層対応
                          </div>
                        </div>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Import Dropdown */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() =>
                    setOpenTransferMenu((prev) =>
                      prev === 'import' ? null : 'import'
                    )
                  }
                  aria-expanded={openTransferMenu === 'import'}
                  title=".shirobook 冊子読込 / .psd 多階層読込"
                  className={`w-full min-h-[38px] px-1.5 flex items-center justify-center gap-1 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap ${
                    openTransferMenu === 'import'
                      ? 'border-zinc-900 bg-zinc-900 text-white'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900'
                  }`}
                >
                  <Upload className="w-3.5 h-3.5 shrink-0" />
                  <span>読込</span>
                  <ChevronDown className="w-3 h-3 opacity-70 shrink-0" />
                </button>
                {openTransferMenu === 'import' && (
                  <div className="absolute left-1/2 -translate-x-1/2 top-full mt-1.5 z-30 w-60 rounded-xl border border-zinc-200 bg-white shadow-xl p-1.5 space-y-1">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenTransferMenu(null);
                        archiveInputRef.current?.click();
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-zinc-100 transition-colors flex items-start gap-2"
                    >
                      <FileArchive className="w-4 h-4 text-zinc-600 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-zinc-900">
                          冊子アーカイブ (.shirobook)
                        </div>
                        <div className="text-[10px] text-zinc-500">
                          バックアップした冊子をそのまま復元
                        </div>
                      </div>
                    </button>
                    {onImportPsdFile && (
                      <button
                        type="button"
                        onClick={() => {
                          setOpenTransferMenu(null);
                          psdInputRef.current?.click();
                        }}
                        className="w-full text-left px-2.5 py-2 rounded-lg hover:bg-blue-50 transition-colors flex items-start gap-2"
                      >
                        <Layers className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-zinc-900">
                            Photoshop PSD (.psd)
                          </div>
                          <div className="text-[10px] text-zinc-500">
                            レイヤー・フォルダ階層を保持して新規冊子作成
                          </div>
                        </div>
                      </button>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={onPrintBookPdf}
                title="現在の冊子の全ページを印刷またはPDF保存"
                className="min-h-[38px] px-1.5 flex items-center justify-center gap-1 rounded-lg border border-zinc-200 bg-white text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900 transition-colors whitespace-nowrap"
              >
                <Printer className="w-3.5 h-3.5 shrink-0" />
                <span>印刷/PDF</span>
              </button>

              <input
                ref={archiveInputRef}
                type="file"
                accept=".shirobook,application/octet-stream"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file) onImportBookArchive(file);
                }}
              />
              <input
                ref={psdInputRef}
                type="file"
                accept=".psd,image/vnd.adobe.photoshop,application/octet-stream"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  if (file && onImportPsdFile) {
                    onImportPsdFile(file);
                  }
                }}
              />
            </div>
          </section>

          {/* New Sketchbook Creation */}
          <section>
            {!showCreateForm ? (
              <button
                type="button"
                onClick={() => setShowCreateForm(true)}
                className="w-full min-h-[44px] px-3.5 flex items-center justify-center gap-2 rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-zinc-800 active:scale-[0.99] transition-all"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>新しいスケッチブックを作成</span>
              </button>
            ) : (
              <form
                onSubmit={handleSubmitCreate}
                className="rounded-xl border border-zinc-200 bg-white p-3.5 space-y-3 shadow-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-900">
                    新規スケッチブック
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowCreateForm(false)}
                    className="text-xs text-zinc-400 hover:text-zinc-700"
                  >
                    閉じる
                  </button>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                    タイトル
                  </label>
                  <input
                    type="text"
                    value={newTitle}
                    onChange={(e) => setNewTitle(e.target.value)}
                    placeholder={`スケッチブック ${books.length + 1}`}
                    maxLength={40}
                    className="w-full min-h-[38px] rounded-lg border border-zinc-200 px-2.5 text-xs text-zinc-900 focus:outline-none focus:ring-2 focus:ring-zinc-900"
                  />
                </div>

                <CanvasSizeResolutionForm
                  draft={sizeDraft}
                  viewportWidth={viewportWidth}
                  viewportHeight={viewportHeight}
                  compact
                  onChange={setSizeDraft}
                  onPresetPicked={(preset) => {
                    if (typeof preset.suggestTombo === 'boolean') {
                      setNewEnableTombo(preset.suggestTombo);
                    } else if (preset.category !== 'manga') {
                      setNewEnableTombo(false);
                    }
                  }}
                />

                {/* Manga Manuscript Defaults */}
                <div className="pt-2 border-t border-zinc-100 space-y-2">
                  <span className="block text-[11px] font-medium text-zinc-500">
                    マンガ原稿オプション
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <div>
                      <span className="block text-[10px] text-zinc-500 mb-1">
                        綴じ方向
                      </span>
                      <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded-lg bg-zinc-100">
                        <button
                          type="button"
                          onClick={() => setNewBindingDirection('rtl')}
                          className={`min-h-[30px] rounded-md text-[11px] font-medium transition-colors ${
                            newBindingDirection === 'rtl'
                              ? 'bg-zinc-900 text-white'
                              : 'text-zinc-600 hover:text-zinc-900'
                          }`}
                        >
                          右綴じ
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewBindingDirection('ltr')}
                          className={`min-h-[30px] rounded-md text-[11px] font-medium transition-colors ${
                            newBindingDirection === 'ltr'
                              ? 'bg-zinc-900 text-white'
                              : 'text-zinc-600 hover:text-zinc-900'
                          }`}
                        >
                          左綴じ
                        </button>
                      </div>
                    </div>
                    <div>
                      <span className="block text-[10px] text-zinc-500 mb-1">
                        既定ページ形式
                      </span>
                      <div className="grid grid-cols-2 gap-0.5 p-0.5 rounded-lg bg-zinc-100">
                        <button
                          type="button"
                          onClick={() => setNewDefaultSpread(false)}
                          className={`min-h-[30px] rounded-md text-[11px] font-medium transition-colors ${
                            !newDefaultSpread
                              ? 'bg-zinc-900 text-white'
                              : 'text-zinc-600 hover:text-zinc-900'
                          }`}
                        >
                          単一
                        </button>
                        <button
                          type="button"
                          onClick={() => setNewDefaultSpread(true)}
                          className={`min-h-[30px] rounded-md text-[11px] font-medium transition-colors ${
                            newDefaultSpread
                              ? 'bg-zinc-900 text-white'
                              : 'text-zinc-600 hover:text-zinc-900'
                          }`}
                        >
                          見開き
                        </button>
                      </div>
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs text-zinc-700 cursor-pointer pt-0.5">
                    <input
                      type="checkbox"
                      checked={newEnableTombo}
                      onChange={(e) => setNewEnableTombo(e.target.checked)}
                      className="rounded border-zinc-300 text-sky-600 focus:ring-sky-500"
                    />
                    <span>日本式トンボ枠を初期挿入する</span>
                  </label>
                </div>

                <button
                  type="submit"
                  className="w-full min-h-[44px] rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-zinc-800 transition-colors"
                >
                  このサイズ・解像度で作成
                </button>
              </form>
            )}
          </section>

          {/* Books List (Selection / Open Separated) */}
          <section className="space-y-2.5">
            <div className="flex items-center justify-between px-0.5">
              <h3 className="text-[11px] font-semibold text-zinc-500">
                保存済みの冊子
              </h3>
              <span className="text-[10px] text-zinc-400">
                クリックで選択 · ダブルクリックで開く
              </span>
            </div>

            {/* Selected Book Action Bar: [開く] [名前変更] [削除] + Resize */}
            {selectedBook && (
              <div className="flex items-center gap-1.5 p-1.5 rounded-xl bg-zinc-100/90 border border-zinc-200/80">
                <button
                  type="button"
                  onClick={() => openBookAndClose(selectedBook.id)}
                  className="flex-1 min-h-[34px] px-2.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 transition-colors flex items-center justify-center gap-1.5"
                >
                  <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {selectedBook.id === activeBookId ? '表示中' : '開く'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => startRenameBook(selectedBook)}
                  title="選択中の冊子名を変更"
                  className="min-h-[34px] px-2.5 rounded-lg bg-white border border-zinc-200 text-zinc-700 text-xs font-medium hover:bg-zinc-50 hover:text-zinc-900 transition-colors flex items-center justify-center gap-1"
                >
                  <Pencil className="w-3.5 h-3.5 shrink-0" />
                  <span>名前変更</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRequestResizeBook(selectedBook.id);
                  }}
                  title="選択中の冊子のサイズ・解像度を変更"
                  aria-label="サイズ・解像度を変更"
                  className="w-[34px] h-[34px] rounded-lg bg-white border border-zinc-200 text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900 transition-colors flex items-center justify-center shrink-0"
                >
                  <Scaling className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setConfirmDeleteBookId((prev) =>
                      prev === selectedBook.id ? null : selectedBook.id
                    )
                  }
                  title="選択中の冊子を削除"
                  className="min-h-[34px] px-2.5 rounded-lg bg-white border border-zinc-200 text-red-600 text-xs font-medium hover:bg-red-50 hover:border-red-200 transition-colors flex items-center justify-center gap-1"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>削除</span>
                </button>
              </div>
            )}

            <div className="space-y-1.5">
              {books.map((book) => {
                const isActive = book.id === activeBookId;
                const isSelected = book.id === selectedBookId;
                const isEditing = editingBookId === book.id;
                const isConfirmDelete = confirmDeleteBookId === book.id;

                return (
                  <div
                    key={book.id}
                    className={`rounded-xl border transition-all overflow-hidden ${
                      isSelected
                        ? 'border-blue-500 bg-blue-50/70 ring-1 ring-blue-400/40 text-zinc-900'
                        : isActive
                          ? 'border-zinc-300 bg-zinc-50/90 hover:border-zinc-400 text-zinc-900'
                          : 'border-zinc-200 bg-white hover:border-zinc-300 text-zinc-900'
                    }`}
                  >
                    <div
                      onClick={() => {
                        if (isEditing) return;
                        setSelectedBookId(book.id);
                        if (confirmDeleteBookId && confirmDeleteBookId !== book.id) {
                          setConfirmDeleteBookId(null);
                        }
                      }}
                      onDoubleClick={() => {
                        if (isEditing || isConfirmDelete) return;
                        openBookAndClose(book.id);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setSelectedBookId(book.id);
                        const menuW = 168;
                        const menuH = 156;
                        const x = Math.min(
                          e.clientX,
                          Math.max(8, window.innerWidth - menuW - 8)
                        );
                        const y = Math.min(
                          e.clientY,
                          Math.max(8, window.innerHeight - menuH - 8)
                        );
                        setContextMenu({bookId: book.id, x, y});
                      }}
                      className="flex items-center gap-3 p-2.5 cursor-pointer select-none"
                    >
                      {/* Cover Thumbnail */}
                      <div className="w-11 h-14 rounded-lg bg-zinc-100 border border-zinc-200/80 overflow-hidden flex items-center justify-center shrink-0">
                        {book.coverThumbnailUrl ? (
                          <img
                            src={book.coverThumbnailUrl}
                            alt=""
                            className="w-full h-full object-contain bg-white"
                          />
                        ) : (
                          <BookOpen className="w-4 h-4 text-zinc-300" />
                        )}
                      </div>

                      {/* Metadata */}
                      <div className="flex-1 min-w-0">
                        {isEditing ? (
                          <div
                            className="flex items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="text"
                              value={draftTitle}
                              onChange={(e) => setDraftTitle(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') commitRename();
                                if (e.key === 'Escape') setEditingBookId(null);
                              }}
                              onBlur={commitRename}
                              autoFocus
                              maxLength={40}
                              className="w-full rounded-md bg-white px-2 py-1 text-xs text-zinc-900 border border-zinc-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                            />
                            <button
                              type="button"
                              onMouseDown={(e) => e.preventDefault()}
                              onClick={commitRename}
                              aria-label="冊子名を確定"
                              className="p-1.5 rounded-md bg-blue-600 text-white"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center gap-1.5 min-w-0">
                              {isActive && (
                                <span
                                  className="text-emerald-600 font-bold text-xs leading-none shrink-0"
                                  title="現在開いている冊子"
                                >
                                  ●
                                </span>
                              )}
                              <span className="text-xs font-semibold truncate">
                                {book.title}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 mt-1 font-mono text-[10px] tabular-nums text-zinc-500">
                              <span>{book.pageIds.length}P</span>
                              <span aria-hidden="true">·</span>
                              <span>
                                {book.pageWidth}×{book.pageHeight}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{resolveBookDpi(book)}dpi</span>
                              {isActive && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-sans font-semibold text-emerald-700">
                                    開いています
                                  </span>
                                </>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    </div>

                    {isConfirmDelete && (
                      <div className="flex items-center justify-between gap-2 px-3 py-2 bg-red-50 border-t border-red-200 text-red-700">
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold">
                            全 {book.pageIds.length} ページを削除しますか？
                          </div>
                          {!isActive && (
                            <div className="text-[10px] text-red-600/80">
                              開いているキャンバスには影響しません
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteBookId(null)}
                            className="px-2 py-1 text-[11px] font-medium text-zinc-700 rounded hover:bg-white"
                          >
                            戻る
                          </button>
                          <button
                            type="button"
                            onClick={() => handleConfirmDelete(book.id)}
                            className="px-2.5 py-1 text-[11px] font-semibold text-white bg-red-600 rounded hover:bg-red-700"
                          >
                            削除
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Footer Settings & Brush Migration */}
        {onOpenSettingsMigration && (
          <div className="p-3 border-t border-zinc-200/80 bg-zinc-50/70 shrink-0">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSettingsMigration();
              }}
              className="w-full min-h-[40px] px-3 flex items-center justify-center gap-2 rounded-xl border border-zinc-200 bg-white text-xs font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900 transition-colors"
            >
              <FileArchive className="w-4 h-4 shrink-0 text-zinc-500" />
              <span>設定・ブラシ移行（.shiroboard / .shirobrush）</span>
            </button>
          </div>
        )}

        {/* Right-click Context Menu for Book Items */}
        {contextMenu && contextBook && (
          <div
            style={{left: `${contextMenu.x}px`, top: `${contextMenu.y}px`}}
            onPointerDown={(e) => e.stopPropagation()}
            className="fixed z-60 w-44 rounded-xl border border-zinc-200 bg-white shadow-2xl p-1 text-xs text-zinc-800"
          >
            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                openBookAndClose(contextBook.id);
              }}
              className="w-full px-2.5 py-2 rounded-lg text-left hover:bg-blue-50 hover:text-blue-700 font-medium flex items-center gap-2"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              <span>開く</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                startRenameBook(contextBook);
              }}
              className="w-full px-2.5 py-2 rounded-lg text-left hover:bg-zinc-100 flex items-center gap-2"
            >
              <Pencil className="w-3.5 h-3.5 text-zinc-500" />
              <span>名前変更</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                onClose();
                onRequestResizeBook(contextBook.id);
              }}
              className="w-full px-2.5 py-2 rounded-lg text-left hover:bg-zinc-100 flex items-center gap-2"
            >
              <Scaling className="w-3.5 h-3.5 text-zinc-500" />
              <span>サイズ変更</span>
            </button>
            <div className="my-1 border-t border-zinc-100" />
            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                setSelectedBookId(contextBook.id);
                setConfirmDeleteBookId(contextBook.id);
              }}
              className="w-full px-2.5 py-2 rounded-lg text-left text-red-600 hover:bg-red-50 flex items-center gap-2"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>削除</span>
            </button>
          </div>
        )}
      </aside>
    </div>
  );
};
