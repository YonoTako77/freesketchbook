import {
  BoardGridSettings,
  CameraState,
  DEFAULT_CANVAS_BG,
  LayerConfig,
  PersistedPageRulers,
  createDefaultGridSettings,
  createDefaultLayers,
  normalizeLayersList,
  normalizePersistedPageRulers,
} from './board';

export interface PageBounds {
  width: number;
  height: number;
}

export const MAX_SKETCHBOOK_LAYERS = 50;
export const MIN_PAGE_DIM = 512;
export const MAX_PAGE_DIM = 6144;
export const MIN_DPI = 72;
export const MAX_DPI = 600;
export const DEFAULT_PRINT_DPI = 300;
export const DEFAULT_SCREEN_DPI = 144;
export const DPI_PRESETS = [72, 150, 200, 300, 350, 600] as const;
export const RESOLUTION_SCALE_OPTIONS = [1, 1.5, 2, 3] as const;
export const HIGH_RES_PIXEL_THRESHOLD = 6_000_000;
export const HEAVY_RES_PIXEL_THRESHOLD = 16_000_000;
export const HIGH_RES_LAYER_ADVISORY = 30;
export const HIGH_RES_TILE_ADVISORY_TOUCH = 350;
export const HIGH_RES_TILE_ADVISORY_DESKTOP = 800;

export type MangaBindingDirection = 'rtl' | 'ltr';

export interface MangaTomboSettings {
  enabled: boolean;
  bleedMm: number;
  innerMarginXMm: number;
  innerMarginYMm: number;
  includeCenterNodon: boolean;
  showOnExport: boolean;
}

export function createDefaultMangaTomboSettings(
  overrides?: Partial<MangaTomboSettings>
): MangaTomboSettings {
  return {
    enabled: overrides?.enabled ?? false,
    bleedMm:
      typeof overrides?.bleedMm === 'number' && Number.isFinite(overrides.bleedMm)
        ? Math.max(0, Math.min(20, Math.round(overrides.bleedMm * 10) / 10))
        : 3.0,
    innerMarginXMm:
      typeof overrides?.innerMarginXMm === 'number' &&
      Number.isFinite(overrides.innerMarginXMm)
        ? Math.max(0, Math.min(80, Math.round(overrides.innerMarginXMm * 10) / 10))
        : 20.0,
    innerMarginYMm:
      typeof overrides?.innerMarginYMm === 'number' &&
      Number.isFinite(overrides.innerMarginYMm)
        ? Math.max(0, Math.min(80, Math.round(overrides.innerMarginYMm * 10) / 10))
        : 20.0,
    includeCenterNodon: overrides?.includeCenterNodon ?? true,
    showOnExport: overrides?.showOnExport ?? true,
  };
}

export function normalizeMangaBindingDirection(
  raw: unknown
): MangaBindingDirection {
  return raw === 'ltr' ? 'ltr' : 'rtl';
}

export function normalizeMangaTomboSettings(
  raw: unknown
): MangaTomboSettings | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Partial<MangaTomboSettings>;
  return createDefaultMangaTomboSettings({
    enabled: Boolean(r.enabled),
    bleedMm: typeof r.bleedMm === 'number' ? r.bleedMm : 3.0,
    innerMarginXMm: typeof r.innerMarginXMm === 'number' ? r.innerMarginXMm : 20.0,
    innerMarginYMm: typeof r.innerMarginYMm === 'number' ? r.innerMarginYMm : 20.0,
    includeCenterNodon:
      typeof r.includeCenterNodon === 'boolean' ? r.includeCenterNodon : true,
    showOnExport:
      typeof r.showOnExport === 'boolean' ? r.showOnExport : true,
  });
}

export type SketchbookSizePresetId =
  | 'device'
  | 'a4'
  | 'a4-light'
  | 'b5'
  | 'b5-light'
  | 'postcard'
  | 'wide16x9'
  | 'qhd16x9'
  | 'square'
  | 'manga-b5-300'
  | 'manga-b5-200'
  | 'manga-b4-300'
  | 'manga-b4-200'
  | 'webtoon'
  | 'custom';

export type SketchbookPresetKind = 'screen' | 'physical';

export type SketchbookResizeMode = 'resample' | 'crop-pad';

export type ResizeAnchor =
  | 'tl'
  | 'tc'
  | 'tr'
  | 'ml'
  | 'mc'
  | 'mr'
  | 'bl'
  | 'bc'
  | 'br';

export interface SketchbookSizePreset {
  id: SketchbookSizePresetId;
  label: string;
  subLabel: string;
  desc: string;
  kind: SketchbookPresetKind;
  category?: 'standard' | 'manga';
  width: number;
  height: number;
  widthMm?: number;
  heightMm?: number;
  defaultDpi: number;
  suggestTombo?: boolean;
  defaultTombo?: Partial<MangaTomboSettings>;
}

export interface ClampedDimensionsResult {
  width: number;
  height: number;
  wasClamped: boolean;
  appliedFactor: number;
}

export interface CanvasLoadEstimate {
  pixels: number;
  megapixels: number;
  tileCols: number;
  tileRows: number;
  tilesPerFullLayer: number;
  estMbPerFullLayer: number;
  level: 'light' | 'medium' | 'heavy';
  recommendedMaxLayersTouch: number;
}

export function clampDpi(dpi: number): number {
  if (!Number.isFinite(dpi)) return DEFAULT_PRINT_DPI;
  return Math.max(MIN_DPI, Math.min(MAX_DPI, Math.round(dpi)));
}

export function clampResolutionScale(scale: number): number {
  if (!Number.isFinite(scale) || scale <= 0) return 1;
  return Math.max(0.5, Math.min(4, Math.round(scale * 100) / 100));
}

export function mmToPixels(mm: number, dpi: number): number {
  const safeMm = Math.max(10, Number.isFinite(mm) ? mm : 100);
  const safeDpi = clampDpi(dpi);
  return Math.round((safeMm / 25.4) * safeDpi);
}

export function pixelsToMm(px: number, dpi: number): number {
  const safePx = Math.max(1, Number.isFinite(px) ? px : MIN_PAGE_DIM);
  const safeDpi = clampDpi(dpi);
  return Math.round(((safePx / safeDpi) * 25.4) * 10) / 10;
}

/**
 * Scales dimensions proportionally when exceeding maxDim so aspect ratio is never distorted.
 */
export function fitDimensionsWithinLimits(
  rawWidth: number,
  rawHeight: number,
  minDim = MIN_PAGE_DIM,
  maxDim = MAX_PAGE_DIM
): ClampedDimensionsResult {
  const safeW = Number.isFinite(rawWidth) && rawWidth > 0 ? rawWidth : 1920;
  const safeH = Number.isFinite(rawHeight) && rawHeight > 0 ? rawHeight : 1080;
  const longEdge = Math.max(safeW, safeH);
  const shortEdge = Math.min(safeW, safeH);

  let appliedFactor = 1;
  let wasClamped = false;

  if (longEdge > maxDim) {
    appliedFactor = maxDim / longEdge;
    wasClamped = true;
  } else if (shortEdge < minDim) {
    const upFactor = minDim / shortEdge;
    if (longEdge * upFactor <= maxDim) {
      appliedFactor = upFactor;
    }
    wasClamped = true;
  }

  const width = Math.max(
    minDim,
    Math.min(maxDim, Math.round(safeW * appliedFactor))
  );
  const height = Math.max(
    minDim,
    Math.min(maxDim, Math.round(safeH * appliedFactor))
  );

  return {
    width,
    height,
    wasClamped,
    appliedFactor,
  };
}

export function computeScaledDevicePageSize(
  viewportWidth?: number,
  viewportHeight?: number,
  resolutionScale = 1
): ClampedDimensionsResult & {effectiveScale: number; baseWidth: number; baseHeight: number} {
  const fallbackW =
    typeof window !== 'undefined' ? window.innerWidth || 1280 : 1920;
  const fallbackH =
    typeof window !== 'undefined' ? window.innerHeight || 800 : 1080;
  const vw = Math.max(
    320,
    viewportWidth && viewportWidth > 0 ? viewportWidth : fallbackW
  );
  const vh = Math.max(
    320,
    viewportHeight && viewportHeight > 0 ? viewportHeight : fallbackH
  );
  const dpr =
    typeof window !== 'undefined'
      ? Math.min(2, Math.max(1.25, window.devicePixelRatio || 1.5))
      : 1;
  let baseW = vw * dpr;
  let baseH = vh * dpr;
  const maxBaseLongEdge = 2560;
  const baseLongEdge = Math.max(baseW, baseH);
  if (baseLongEdge > maxBaseLongEdge) {
    const scale = maxBaseLongEdge / baseLongEdge;
    baseW *= scale;
    baseH *= scale;
  }
  const roundedBaseW = Math.max(MIN_PAGE_DIM, Math.round(baseW));
  const roundedBaseH = Math.max(MIN_PAGE_DIM, Math.round(baseH));

  const safeMult = clampResolutionScale(resolutionScale);
  const fitted = fitDimensionsWithinLimits(
    roundedBaseW * safeMult,
    roundedBaseH * safeMult,
    MIN_PAGE_DIM,
    MAX_PAGE_DIM
  );
  const effectiveScale =
    Math.round((fitted.width / Math.max(1, roundedBaseW)) * 100) / 100;

  return {
    ...fitted,
    effectiveScale,
    baseWidth: roundedBaseW,
    baseHeight: roundedBaseH,
  };
}

export function computeDevicePageSize(
  viewportWidth?: number,
  viewportHeight?: number,
  resolutionScale = 1
): PageBounds {
  const res = computeScaledDevicePageSize(
    viewportWidth,
    viewportHeight,
    resolutionScale
  );
  return {
    width: res.width,
    height: res.height,
  };
}

export function computePhysicalPageSize(
  widthMm: number,
  heightMm: number,
  dpi: number
): ClampedDimensionsResult & {effectiveDpi: number} {
  const safeDpi = clampDpi(dpi);
  const rawW = (widthMm / 25.4) * safeDpi;
  const rawH = (heightMm / 25.4) * safeDpi;
  const fitted = fitDimensionsWithinLimits(
    rawW,
    rawH,
    MIN_PAGE_DIM,
    MAX_PAGE_DIM
  );
  const effectiveDpi = clampDpi(
    Math.round((fitted.width / Math.max(1, widthMm)) * 25.4)
  );
  return {
    ...fitted,
    effectiveDpi,
  };
}

export function getSketchbookSizePresets(
  viewportWidth?: number,
  viewportHeight?: number
): SketchbookSizePreset[] {
  const dev = computeDevicePageSize(viewportWidth, viewportHeight, 1);
  return [
    {
      id: 'device',
      label: '端末サイズ',
      subLabel: '全面フィット',
      desc: `現在の画面に全面フィット (${dev.width}×${dev.height})`,
      kind: 'screen',
      width: dev.width,
      height: dev.height,
      defaultDpi: DEFAULT_SCREEN_DPI,
    },
    {
      id: 'a4',
      label: 'A4',
      subLabel: '210×297 mm',
      desc: '印刷・イラスト標準サイズ (210×297mm)',
      kind: 'physical',
      width: mmToPixels(210, DEFAULT_PRINT_DPI),
      height: mmToPixels(297, DEFAULT_PRINT_DPI),
      widthMm: 210,
      heightMm: 297,
      defaultDpi: DEFAULT_PRINT_DPI,
    },
    {
      id: 'b5',
      label: 'B5',
      subLabel: '182×257 mm',
      desc: 'ノート・コミック標準サイズ (182×257mm)',
      kind: 'physical',
      width: mmToPixels(182, DEFAULT_PRINT_DPI),
      height: mmToPixels(257, DEFAULT_PRINT_DPI),
      widthMm: 182,
      heightMm: 257,
      defaultDpi: DEFAULT_PRINT_DPI,
    },
    {
      id: 'postcard',
      label: 'はがき',
      subLabel: '100×148 mm',
      desc: 'ポストカード・小型イラスト向け (100×148mm)',
      kind: 'physical',
      width: mmToPixels(100, DEFAULT_PRINT_DPI),
      height: mmToPixels(148, DEFAULT_PRINT_DPI),
      widthMm: 100,
      heightMm: 148,
      defaultDpi: DEFAULT_PRINT_DPI,
    },
    {
      id: 'wide16x9',
      label: '16:9 ワイド',
      subLabel: '1920×1080 基準',
      desc: '画面共有・背景・絵コンテ向け (16:9)',
      kind: 'screen',
      width: 1920,
      height: 1080,
      defaultDpi: DEFAULT_SCREEN_DPI,
    },
    {
      id: 'square',
      label: '正方形',
      subLabel: '2048×2048 基準',
      desc: 'SNS・アイコン・クロッキー向け (1:1)',
      kind: 'screen',
      category: 'standard',
      width: 2048,
      height: 2048,
      defaultDpi: DEFAULT_SCREEN_DPI,
    },
    {
      id: 'manga-b5-300',
      label: '同人誌 B5 (300dpi)',
      subLabel: '2220×3106 · 塗足3mm',
      desc: '同人誌 B5 原稿用紙 300dpi（断ち切り込み 188×263mm）',
      kind: 'physical',
      category: 'manga',
      width: 2220,
      height: 3106,
      widthMm: 188,
      heightMm: 263,
      defaultDpi: 300,
      suggestTombo: true,
      defaultTombo: {
        enabled: true,
        bleedMm: 3.0,
        innerMarginXMm: 20.0,
        innerMarginYMm: 20.0,
        includeCenterNodon: true,
        showOnExport: true,
      },
    },
    {
      id: 'manga-b5-200',
      label: '同人誌 B5 軽量 (200dpi)',
      subLabel: '1480×2071 · ネーム向け',
      desc: '同人誌 B5 軽量原稿 200dpi（ネーム・下書き快適動作）',
      kind: 'physical',
      category: 'manga',
      width: 1480,
      height: 2071,
      widthMm: 188,
      heightMm: 263,
      defaultDpi: 200,
      suggestTombo: true,
      defaultTombo: {
        enabled: true,
        bleedMm: 3.0,
        innerMarginXMm: 20.0,
        innerMarginYMm: 20.0,
        includeCenterNodon: true,
        showOnExport: true,
      },
    },
    {
      id: 'manga-b4-300',
      label: '商業誌 B4 (300dpi)',
      subLabel: '3035×4299 · B4原稿',
      desc: '商業誌 B4 原稿用紙 300dpi（257×364mm）',
      kind: 'physical',
      category: 'manga',
      width: 3035,
      height: 4299,
      widthMm: 257,
      heightMm: 364,
      defaultDpi: 300,
      suggestTombo: true,
      defaultTombo: {
        enabled: true,
        bleedMm: 3.0,
        innerMarginXMm: 20.0,
        innerMarginYMm: 20.0,
        includeCenterNodon: true,
        showOnExport: true,
      },
    },
    {
      id: 'manga-b4-200',
      label: '商業誌 B4 軽量 (200dpi)',
      subLabel: '2024×2866 · ネーム向け',
      desc: '商業誌 B4 軽量原稿 200dpi（ネーム・下書き快適動作）',
      kind: 'physical',
      category: 'manga',
      width: 2024,
      height: 2866,
      widthMm: 257,
      heightMm: 364,
      defaultDpi: 200,
      suggestTombo: true,
      defaultTombo: {
        enabled: true,
        bleedMm: 3.0,
        innerMarginXMm: 20.0,
        innerMarginYMm: 20.0,
        includeCenterNodon: true,
        showOnExport: true,
      },
    },
    {
      id: 'webtoon',
      label: 'Webtoon 縦長',
      subLabel: '800×4800 · 144dpi',
      desc: '縦スクロールマンガ（Webtoon）標準フォーマット',
      kind: 'screen',
      category: 'manga',
      width: 800,
      height: 4800,
      defaultDpi: 144,
      suggestTombo: false,
    },
  ];
}

export function computeCanvasLoadEstimate(
  width: number,
  height: number
): CanvasLoadEstimate {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const pixels = safeW * safeH;
  const megapixels = Math.round(pixels / 100_000) / 10;
  const tileCols = Math.ceil(safeW / 512);
  const tileRows = Math.ceil(safeH / 512);
  const tilesPerFullLayer = tileCols * tileRows;
  // Each 512x512 RGBA tile occupies 1 MB of uncompressed canvas backing memory
  const estMbPerFullLayer = tilesPerFullLayer;
  const level: CanvasLoadEstimate['level'] =
    pixels >= HEAVY_RES_PIXEL_THRESHOLD
      ? 'heavy'
      : pixels >= HIGH_RES_PIXEL_THRESHOLD
        ? 'medium'
        : 'light';
  const recommendedMaxLayersTouch =
    level === 'heavy' ? 20 : level === 'medium' ? 30 : MAX_SKETCHBOOK_LAYERS;

  return {
    pixels,
    megapixels,
    tileCols,
    tileRows,
    tilesPerFullLayer,
    estMbPerFullLayer,
    level,
    recommendedMaxLayersTouch,
  };
}

export function resolveBookDpi(
  book?: Pick<SketchbookRecord, 'dpi' | 'sizePreset'> | null
): number {
  if (book && typeof book.dpi === 'number' && Number.isFinite(book.dpi)) {
    return clampDpi(book.dpi);
  }
  if (book && (book.sizePreset === 'manga-b5-200' || book.sizePreset === 'manga-b4-200')) {
    return 200;
  }
  if (
    book &&
    (book.sizePreset === 'device' ||
      book.sizePreset === 'wide16x9' ||
      book.sizePreset === 'qhd16x9' ||
      book.sizePreset === 'square' ||
      book.sizePreset === 'webtoon')
  ) {
    return DEFAULT_SCREEN_DPI;
  }
  return DEFAULT_PRINT_DPI;
}

export function resolvePageDimensions(
  book: Pick<SketchbookRecord, 'pageWidth' | 'pageHeight'>,
  page?: Pick<SketchbookPageRecord, 'isSpread'> | null
): PageBounds {
  const baseW = Math.max(1, Math.round(book.pageWidth));
  const baseH = Math.max(1, Math.round(book.pageHeight));
  return {
    width: page?.isSpread ? Math.min(MAX_PAGE_DIM, baseW * 2) : baseW,
    height: baseH,
  };
}

export function resolvePageTombo(
  book?: Pick<SketchbookRecord, 'defaultTombo'> | null,
  page?: Pick<SketchbookPageRecord, 'tombo'> | null
): MangaTomboSettings {
  if (page?.tombo) {
    return createDefaultMangaTomboSettings(page.tombo);
  }
  if (book?.defaultTombo) {
    return createDefaultMangaTomboSettings(book.defaultTombo);
  }
  return createDefaultMangaTomboSettings();
}

export interface SketchbookPageRecord {
  id: string;
  bookId: string;
  layers: LayerConfig[];
  backgroundColor: string;
  grid?: BoardGridSettings;
  pageRulers?: PersistedPageRulers;
  isSpread?: boolean;
  tombo?: MangaTomboSettings;
  timelapseEnabled?: boolean;
  thumbnailDataUrl?: string;
  createdAt: number;
  updatedAt: number;
}

export interface SketchbookRecord {
  id: string;
  title: string;
  pageWidth: number;
  pageHeight: number;
  sizePreset: SketchbookSizePresetId;
  dpi?: number;
  resolutionScale?: number;
  bindingDirection?: MangaBindingDirection;
  defaultSpread?: boolean;
  defaultTombo?: MangaTomboSettings;
  defaultBackgroundColor: string;
  defaultGrid: BoardGridSettings;
  pageIds: string[];
  lastOpenedPageId: string;
  coverThumbnailUrl?: string;
  createdAt: number;
  updatedAt: number;
}

export interface SketchbookWorkspaceMeta {
  version: 1;
  activeBookId: string | null;
  bookIds: string[];
  updatedAt: number;
}

export type SketchbookStorageKind = 'fs-access' | 'opfs' | 'indexeddb';

export interface SketchbookStorageStatus {
  kind: SketchbookStorageKind;
  label: string;
  directoryName: string | null;
  supportsOsFolderPicker: boolean;
  needsPermissionReconnect: boolean;
  savedDirectoryName: string | null;
  isPersistentStorageGranted: boolean | null;
}

export function generateSketchbookId(): string {
  return `book-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function generatePageId(): string {
  return `page-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function clampPageDimension(val: number): number {
  if (!Number.isFinite(val)) return 1920;
  return Math.max(MIN_PAGE_DIM, Math.min(MAX_PAGE_DIM, Math.round(val)));
}

export function createNewSketchbookPage(
  book: Pick<
    SketchbookRecord,
    'id' | 'defaultBackgroundColor' | 'defaultGrid' | 'defaultSpread' | 'defaultTombo'
  >,
  overrides?: {isSpread?: boolean; tombo?: MangaTomboSettings}
): SketchbookPageRecord {
  const now = Date.now();
  const isSpread = overrides?.isSpread ?? Boolean(book.defaultSpread);
  const tombo = overrides?.tombo
    ? createDefaultMangaTomboSettings(overrides.tombo)
    : book.defaultTombo
      ? createDefaultMangaTomboSettings(book.defaultTombo)
      : undefined;
  return {
    id: generatePageId(),
    bookId: book.id,
    layers: createDefaultLayers(),
    backgroundColor: book.defaultBackgroundColor || DEFAULT_CANVAS_BG,
    grid: {
      ...createDefaultGridSettings(),
      ...(book.defaultGrid ?? {}),
    },
    ...(isSpread ? {isSpread: true} : {}),
    ...(tombo ? {tombo} : {}),
    createdAt: now,
    updatedAt: now,
  };
}

export function createNewSketchbook(params: {
  title: string;
  pageWidth: number;
  pageHeight: number;
  sizePreset: SketchbookSizePresetId;
  dpi?: number;
  resolutionScale?: number;
  bindingDirection?: MangaBindingDirection;
  defaultSpread?: boolean;
  defaultTombo?: MangaTomboSettings;
  defaultBackgroundColor?: string;
  defaultGrid?: BoardGridSettings;
}): {book: SketchbookRecord; firstPage: SketchbookPageRecord} {
  const now = Date.now();
  const bookId = generateSketchbookId();
  const defaultBackgroundColor =
    params.defaultBackgroundColor || DEFAULT_CANVAS_BG;
  const defaultGrid = params.defaultGrid ?? createDefaultGridSettings();
  const bindingDirection = normalizeMangaBindingDirection(
    params.bindingDirection
  );
  const defaultSpread = Boolean(params.defaultSpread);
  const defaultTombo = params.defaultTombo
    ? createDefaultMangaTomboSettings(params.defaultTombo)
    : undefined;

  const firstPage = createNewSketchbookPage({
    id: bookId,
    defaultBackgroundColor,
    defaultGrid,
    defaultSpread,
    defaultTombo,
  });

  const fitted = fitDimensionsWithinLimits(
    params.pageWidth,
    params.pageHeight,
    MIN_PAGE_DIM,
    MAX_PAGE_DIM
  );

  const book: SketchbookRecord = {
    id: bookId,
    title: params.title.trim() || 'スケッチブック 1',
    pageWidth: fitted.width,
    pageHeight: fitted.height,
    sizePreset: params.sizePreset,
    dpi:
      params.dpi !== undefined
        ? clampDpi(params.dpi)
        : params.sizePreset === 'manga-b5-200' ||
            params.sizePreset === 'manga-b4-200'
          ? 200
          : params.sizePreset === 'device' ||
              params.sizePreset === 'wide16x9' ||
              params.sizePreset === 'square' ||
              params.sizePreset === 'webtoon'
            ? DEFAULT_SCREEN_DPI
            : DEFAULT_PRINT_DPI,
    resolutionScale:
      params.resolutionScale !== undefined
        ? clampResolutionScale(params.resolutionScale)
        : 1,
    bindingDirection,
    ...(defaultSpread ? {defaultSpread: true} : {}),
    ...(defaultTombo ? {defaultTombo} : {}),
    defaultBackgroundColor,
    defaultGrid,
    pageIds: [firstPage.id],
    lastOpenedPageId: firstPage.id,
    createdAt: now,
    updatedAt: now,
  };

  return {book, firstPage};
}

export function normalizeSketchbookPage(
  raw: SketchbookPageRecord,
  fallbackBookId: string
): SketchbookPageRecord {
  const now = Date.now();
  const normalizedLayers = normalizeLayersList(raw.layers).slice(
    0,
    MAX_SKETCHBOOK_LAYERS
  );
  const normalizedTombo = normalizeMangaTomboSettings(raw.tombo);
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : generatePageId(),
    bookId:
      typeof raw.bookId === 'string' && raw.bookId
        ? raw.bookId
        : fallbackBookId,
    layers:
      normalizedLayers.length > 0 ? normalizedLayers : createDefaultLayers(),
    backgroundColor:
      typeof raw.backgroundColor === 'string' && raw.backgroundColor.trim()
        ? raw.backgroundColor
        : DEFAULT_CANVAS_BG,
    grid: raw.grid
      ? {...createDefaultGridSettings(), ...raw.grid}
      : createDefaultGridSettings(),
    ...(raw.pageRulers
      ? {pageRulers: normalizePersistedPageRulers(raw.pageRulers)}
      : {}),
    ...(raw.isSpread ? {isSpread: true} : {}),
    ...(normalizedTombo ? {tombo: normalizedTombo} : {}),
    ...(raw.timelapseEnabled ? {timelapseEnabled: true} : {}),
    thumbnailDataUrl:
      typeof raw.thumbnailDataUrl === 'string'
        ? raw.thumbnailDataUrl
        : undefined,
    createdAt: Number.isFinite(raw.createdAt) ? raw.createdAt : now,
    updatedAt: Number.isFinite(raw.updatedAt) ? raw.updatedAt : now,
  };
}

export function computeFitPageCamera(
  pageW: number,
  pageH: number,
  vw: number,
  vh: number,
  paddingPx = 64,
  options?: {fullBleed?: boolean}
): CameraState {
  const safeVw = Math.max(240, vw);
  const safeVh = Math.max(240, vh);
  const safePageW = Math.max(1, pageW);
  const safePageH = Math.max(1, pageH);

  let fitZoom: number;
  if (options?.fullBleed) {
    const zoomX = safeVw / safePageW;
    const zoomY = safeVh / safePageH;
    const relDiff = Math.abs(zoomX - zoomY) / Math.max(zoomX, zoomY);
    // Cover tiny rounding drift (<1.5%) edge-to-edge; contain cleanly if rotated/different screen ratio
    fitZoom = relDiff < 0.015 ? Math.max(zoomX, zoomY) : Math.min(zoomX, zoomY);
  } else {
    const availW = Math.max(120, safeVw - paddingPx * 2);
    const availH = Math.max(120, safeVh - paddingPx * 2);
    fitZoom = Math.min(availW / safePageW, availH / safePageH);
  }

  const clampedZoom = Math.max(0.05, Math.min(4, fitZoom));
  return {
    x: safePageW * 0.5,
    y: safePageH * 0.5,
    zoom: clampedZoom,
    rotation: 0,
  };
}

export function computeBookFitCamera(
  book: Pick<SketchbookRecord, 'pageWidth' | 'pageHeight' | 'sizePreset'>,
  vw: number,
  vh: number,
  page?: Pick<SketchbookPageRecord, 'isSpread'> | null
): CameraState {
  const dims = resolvePageDimensions(book, page);
  const isDevicePreset = book.sizePreset === 'device' && !page?.isSpread;
  return computeFitPageCamera(
    dims.width,
    dims.height,
    vw,
    vh,
    isDevicePreset ? 0 : 64,
    {fullBleed: isDevicePreset}
  );
}

export function clampCameraToPageBounds(
  camera: CameraState,
  bounds: PageBounds,
  vw: number,
  vh: number
): CameraState {
  // Allow comfortable margin around the paper so users can comfortably draw at edges even when rotated
  const marginX = Math.max(
    bounds.width * 0.35,
    (vw * 0.35) / Math.max(0.06, camera.zoom)
  );
  const marginY = Math.max(
    bounds.height * 0.35,
    (vh * 0.35) / Math.max(0.06, camera.zoom)
  );
  const minX = -marginX;
  const maxX = bounds.width + marginX;
  const minY = -marginY;
  const maxY = bounds.height + marginY;
  return {
    ...camera,
    x: Math.max(minX, Math.min(maxX, camera.x)),
    y: Math.max(minY, Math.min(maxY, camera.y)),
  };
}

export function computeSketchbookMemoryAdvisory(params: {
  pageWidth: number;
  pageHeight: number;
  layerCount: number;
  activeTileCount: number;
  isTouchDevice: boolean;
}): string | null {
  const {pageWidth, pageHeight, layerCount, activeTileCount, isTouchDevice} =
    params;
  const pixels = pageWidth * pageHeight;
  const isHeavyRes = pixels >= HEAVY_RES_PIXEL_THRESHOLD;
  const isHighRes = pixels >= HIGH_RES_PIXEL_THRESHOLD;
  const tileThreshold = isTouchDevice
    ? HIGH_RES_TILE_ADVISORY_TOUCH
    : HIGH_RES_TILE_ADVISORY_DESKTOP;

  if (activeTileCount >= tileThreshold) {
    const estMb = Math.round(activeTileCount);
    return `描画メモリ目安が約 ${estMb}MB に達しています。動作を軽く保つには不要な層の結合をご検討ください。`;
  }
  if (isHeavyRes && layerCount >= (isTouchDevice ? 20 : 25)) {
    return `超高解像度用紙（${pageWidth}×${pageHeight}）で ${layerCount} 層使用中です。タブレットでは不要な層の結合を推奨します。`;
  }
  if (isHighRes && layerCount >= HIGH_RES_LAYER_ADVISORY) {
    return `高解像度用紙（${pageWidth}×${pageHeight}）で ${layerCount} 層使用中です。端末によっては動作が重くなる場合があります。`;
  }
  return null;
}

