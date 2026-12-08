import {
  BoardGridSettings,
  BrushSettings,
  CameraState,
  CropRectScreen,
  DEFAULT_HISTORY_LIMIT,
  ExportFormat,
  EyedropperSource,
  GlobalPressureSettings,
  LayerBlendMode,
  LayerConfig,
  LayerId,
  TileRecord,
  ToolType,
  collectLayerSubtreeRange,
  isLayerEffectivelyVisible,
  makeTileDbKey,
  normalizeHistoryLimit,
} from '../types/board';
import {MangaTomboSettings, PageBounds} from '../types/sketchbook';
import {
  GradientRegionReference,
  GradientScope,
  GradientShape,
  GradientStop,
  buildCanvasGradient,
  sortGradientStops,
} from '../types/gradient';
import {injectPngDpi} from './pngDpi';
import {drawMangaTombo, renderTomboLayerCanvas} from './mangaEngine';
import {PsdExtraTopLayer, exportPageToPsdBlob} from './psdCodec';

export interface TomboOverlayConfig {
  tombo: MangaTomboSettings;
  dpi: number;
  isSpread: boolean;
}

export interface CanvasTileStorageBridge {
  loadTiles: (scopeId: string) => Promise<TileRecord[]>;
  saveTilesBatch: (
    toSave: TileRecord[],
    toDeleteKeys: string[]
  ) => Promise<void>;
}
import {
  Point2D,
  TILE_SIZE,
  WorldBounds,
  clamp,
  getBoundsOfPoints,
  getScreenRectWorldCorners,
  getTileRangeForBounds,
  getVisibleWorldBounds,
  hexToRgb,
  rgbToHex,
} from './cameraMath';
import {
  SelectionRegion,
  SelectionTransform,
  boundsIntersect,
  createIdentityTransform,
  getBoundsCenter,
  transformSelectionRegion,
} from './selectionMath';
import {
  drawPerspectiveQuadPreview,
  renderPerspectiveQuadToCanvas,
} from './perspectiveWarp';
import {
  SymmetryTransform,
  applySymmetryToPoint,
  applySymmetryToTilt,
} from './rulerMath';
import {
  OneEuroPointFilter,
  StylusTiltInput,
  ZERO_STYLUS_TILT,
  computeStrokeDynamicsFactors,
  createDefaultGlobalPressureSettings,
  evaluatePressureFromSettings,
  expSmoothingAlpha,
  fillVariableWidthCapsule,
} from './strokeDynamics';
import {
  PencilDabSample,
  PencilGraphiteRenderer,
  computePencilDabSample,
} from './pencilEngine';
import {
  AirbrushCoverageTile,
  AirbrushDabSample,
  AirbrushRenderer,
  accumulateAirbrushDabsIntoTile,
  applyPremultipliedGaussianBlurPatch,
  computeAirbrushBlurStepDist,
  computeAirbrushDabAlpha,
  computeAirbrushPaintStepDist,
} from './airbrushEngine';
import {
  CustomBrushRecord,
  CustomBrushRuntimeAssets,
  CustomBrushStampSettings,
  usesCustomStampEngine,
} from '../types/customBrush';
import {
  CustomStampRenderer,
  StampDabSample,
  computeStampDabsForStep,
} from './customBrushEngine';
import {
  LayerAdjustmentSpec,
  accumulateLuminanceHistogram,
  applyPointAdjustmentToRgba,
  applyPremultipliedSeparableGaussianBlur,
  normalizeHistogramBins,
} from './layerAdjustmentEngine';

export interface LayerStructureSnapshot {
  layers: LayerConfig[];
  activeLayerId: LayerId;
}

export interface LayerStateDiff {
  before: LayerStructureSnapshot;
  after: LayerStructureSnapshot;
}

export interface HistoryStepResult {
  applied: boolean;
  layerState?: LayerStructureSnapshot;
}

function cloneLayerStructureSnapshot(
  snapshot: LayerStructureSnapshot
): LayerStructureSnapshot {
  return {
    layers: snapshot.layers.map((l) => ({...l})),
    activeLayerId: snapshot.activeLayerId,
  };
}

interface TileSnapshot {
  layerId: LayerId;
  tx: number;
  ty: number;
  before: HTMLCanvasElement | null;
  after?: HTMLCanvasElement | null;
}

interface HistoryEntry {
  tiles: Map<string, TileSnapshot>; // key: `${layerId}|${tx}|${ty}`
  layerState?: LayerStateDiff;
}

interface OilBristle {
  offsetNorm: number; // -1 to 1 across brush width
  widthFactor: number; // organic strand thickness multiplier
  initialLoad: number; // starting paint reservoir
  load: number; // current remaining paint reservoir
  r: number;
  g: number;
  b: number;
  prevX: number;
  prevY: number;
  shadeOffset: number; // subtle persistent tonal variation
  ridgeWeight: number; // 0..1 intensity for subtle impasto sheen
  phase: number; // slow organic sway phase
}

interface OilStepRecord {
  prevCX: number;
  prevCY: number;
  cx: number;
  cy: number;
  avgR: number;
  avgG: number;
  avgB: number;
  bodyAlpha: number;
  bodyWidth: number;
  drawSheen: boolean;
  hiDx: number;
  hiDy: number;
  prevX: Float64Array;
  prevY: Float64Array;
  nextX: Float64Array;
  nextY: Float64Array;
  rCol: Uint8Array;
  gCol: Uint8Array;
  bCol: Uint8Array;
  alpha: Float32Array;
  strandW: Float32Array;
  ridgeW: Float32Array;
  shadowAlpha: Float32Array;
  litAlpha: Float32Array;
}

interface OilStrokeState {
  bristles: OilBristle[];
  baseRgb: {r: number; g: number; b: number};
  angle: number;
  angleInitialized: boolean;
  prevCenterX: number;
  prevCenterY: number;
  prevRadius: number;
  distSinceSample: number;
  totalDist: number;
  // Reusable scratch buffers to eliminate per-step allocations & GC spikes
  scratchNextX: Float64Array;
  scratchNextY: Float64Array;
  scratchTmpR: Float32Array;
  scratchTmpG: Float32Array;
  scratchTmpB: Float32Array;
  // Pooled segment batch for single-pass drawAcrossTiles + polyline coalescing
  stepPool: OilStepRecord[];
  batchCount: number;
  batchHasSheen: boolean;
  batchMinX: number;
  batchMinY: number;
  batchMaxX: number;
  batchMaxY: number;
}

interface ActiveStrokeState {
  layerId: LayerId;
  tool: ToolType;
  settings: BrushSettings;
  globalPressure: GlobalPressureSettings;
  hasRealPressure: boolean;
  zoom: number;
  stabilizer: OneEuroPointFilter;
  lastRawWorld: Point2D;
  predictedPoints: Point2D[];
  lastWorld: Point2D;
  lastMid: Point2D;
  lastDrawnPoint: Point2D;
  lastDrawnRadius: number;
  lastDrawnOpacityFactor: number;
  lastDrawnPencilPreviewAlpha: number;
  lastDirection: Point2D;
  lastSpeedScreenPxPerSec: number;
  rawSmoothedPressure: number;
  lastPressure: number;
  lastTiltAmount: number;
  lastTiltAzimuth: number;
  hasTilt: boolean;
  lastTimestamp: number;
  totalDist: number;
  residualDist: number;
  hasMoved: boolean;
  airbrushDabCount: number;
  oilState: OilStrokeState | null;
  oilSampleCache: Map<string, Uint8ClampedArray | null> | null;
  watercolorTiles: Map<string, HTMLCanvasElement> | null;
  inkBufferTiles: Map<string, HTMLCanvasElement> | null;
  airbrushCoverageTiles: Map<string, AirbrushCoverageTile> | null;
  airbrushPreviewTiles: Map<string, HTMLCanvasElement> | null;
  customStamp: {
    brushId: string;
    isEraser: boolean;
    stamp: CustomBrushStampSettings;
    assets: CustomBrushRuntimeAssets;
  } | null;
  activeHistory: HistoryEntry;
}

interface StrokeActiveLayerCache {
  canvas: HTMLCanvasElement;
  minTx: number;
  maxTx: number;
  minTy: number;
  maxTy: number;
  div: number;
  tileStep: number;
  width: number;
  height: number;
}

interface StrokeCompositeCache {
  key: string;
  activeLayerId: LayerId;
  belowCanvas: HTMLCanvasElement;
  aboveCanvas: HTMLCanvasElement;
  hasAboveLayers: boolean;
  activeLayer: StrokeActiveLayerCache | null;
}

export interface ClipboardSelectionData {
  sourceCanvas: HTMLCanvasElement;
  sourceBounds: WorldBounds;
  originCenter: Point2D;
  baseRegion: SelectionRegion;
  sourceBoardId: string;
  sourceTitle?: string;
  sourceMode?: 'board' | 'sketchbook' | 'external';
  sourceWidthPx: number;
  sourceHeightPx: number;
  sourceLayerCount: number;
  wasCut: boolean;
  previewDataUrl: string;
  copiedAt: number;
}

interface FloatingTransformLayerEntry {
  layerId: LayerId;
  sourceCanvas: HTMLCanvasElement;
  hasPixels: boolean;
}

interface FloatingTransformBuffer {
  layerIds: LayerId[];
  entries: Map<LayerId, FloatingTransformLayerEntry>;
  mode: 'move' | 'duplicate' | 'paste' | 'image';
  sourceBounds: WorldBounds;
  originCenter: Point2D;
  baseRegion: SelectionRegion;
  previousSelectionMask: SelectionRegion | null;
  transform: SelectionTransform;
  historyEntry: HistoryEntry;
}

function shortestAngleDelta(from: number, to: number): number {
  let diff = (to - from) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function bristleHash(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function tileLocalKey(tx: number, ty: number): string {
  return `${tx},${ty}`;
}

function historyTileKey(layerId: LayerId, tx: number, ty: number): string {
  return `${layerId}|${tx}|${ty}`;
}

function layerBlendModeToCompositeOp(
  mode?: LayerBlendMode
): GlobalCompositeOperation {
  switch (mode) {
    case 'multiply':
      return 'multiply';
    case 'screen':
      return 'screen';
    case 'overlay':
      return 'overlay';
    case 'plus':
      return 'lighter';
    case 'darken':
      return 'darken';
    case 'lighten':
      return 'lighten';
    default:
      return 'source-over';
  }
}

function parseTileLocalKey(key: string): {tx: number; ty: number} {
  const [txStr, tyStr] = key.split(',');
  return {tx: Number(txStr), ty: Number(tyStr)};
}

function createTileCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = TILE_SIZE;
  c.height = TILE_SIZE;
  return c;
}

function cloneTileCanvas(src: HTMLCanvasElement): HTMLCanvasElement {
  const copy = createTileCanvas();
  const ctx = copy.getContext('2d');
  if (ctx) {
    ctx.drawImage(src, 0, 0);
  }
  return copy;
}

function restoreTileFromSnapshot(
  dest: HTMLCanvasElement,
  snapshot: HTMLCanvasElement
): void {
  const ctx = dest.getContext('2d');
  if (!ctx) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
  ctx.drawImage(snapshot, 0, 0);
  ctx.restore();
}

function releaseCanvasBackingStore(canvas: HTMLCanvasElement | null | undefined): void {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

function releaseTileSnapshot(snap: TileSnapshot): void {
  releaseCanvasBackingStore(snap.before);
  snap.before = null;
  releaseCanvasBackingStore(snap.after);
  snap.after = null;
}

function releaseHistoryEntry(entry: HistoryEntry): void {
  for (const snap of entry.tiles.values()) {
    releaseTileSnapshot(snap);
  }
  entry.tiles.clear();
}

function countHistoryEntrySnapshotCanvases(entry: HistoryEntry): number {
  let count = 0;
  for (const snap of entry.tiles.values()) {
    if (snap.before) count++;
    if (snap.after) count++;
  }
  return count;
}

function detectTouchPointerDevice(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    if (window.matchMedia?.('(pointer: coarse)').matches) return true;
  } catch {
    // Ignore unsupported media query
  }
  return typeof navigator !== 'undefined' && (navigator.maxTouchPoints ?? 0) > 0;
}

/**
 * Shared CPU-optimized scratch canvas for tile pixel readback (empty check, eyedropper,
 * oil bristle sampling). Reading from this dedicated scratch canvas instead of calling
 * getImageData directly on layer tiles keeps layer tiles on the GPU 2D backend.
 */
let sharedTileReadbackCanvas: HTMLCanvasElement | null = null;
let sharedTileReadbackCtx: CanvasRenderingContext2D | null = null;

function getSharedTileReadbackCtx(): CanvasRenderingContext2D | null {
  if (!sharedTileReadbackCanvas) {
    sharedTileReadbackCanvas = document.createElement('canvas');
    sharedTileReadbackCanvas.width = TILE_SIZE;
    sharedTileReadbackCanvas.height = TILE_SIZE;
    sharedTileReadbackCtx = sharedTileReadbackCanvas.getContext('2d', {
      willReadFrequently: true,
    });
  }
  return sharedTileReadbackCtx;
}

function isCanvasEmpty(canvas: HTMLCanvasElement): boolean {
  const rCtx = getSharedTileReadbackCtx();
  if (!rCtx) return true;
  rCtx.setTransform(1, 0, 0, 1, 0, 0);
  rCtx.globalAlpha = 1;
  rCtx.globalCompositeOperation = 'source-over';
  rCtx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
  rCtx.drawImage(canvas, 0, 0);
  const data = rCtx.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
  for (let i = 3; i < data.length; i += 16) {
    if (data[i] !== 0) return false;
  }
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 0) return false;
  }
  return true;
}

function canvasHasVisiblePixels(canvas: HTMLCanvasElement): boolean {
  if (canvas.width <= 0 || canvas.height <= 0) return false;
  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) return false;
  const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
  for (let i = 3; i < data.length; i += 16) {
    if (data[i] !== 0) return true;
  }
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 0) return true;
  }
  return false;
}

function createClipboardPreviewDataUrl(
  sourceCanvas: HTMLCanvasElement
): string {
  const thumbSize = 56;
  const pad = 4;
  const inner = thumbSize - pad * 2;
  const c = document.createElement('canvas');
  c.width = thumbSize;
  c.height = thumbSize;
  const ctx = c.getContext('2d');
  if (!ctx) return '';

  const sw = Math.max(1, sourceCanvas.width);
  const sh = Math.max(1, sourceCanvas.height);
  const scale = Math.min(inner / sw, inner / sh);
  const dw = Math.max(1, sw * scale);
  const dh = Math.max(1, sh * scale);
  const dx = (thumbSize - dw) * 0.5;
  const dy = (thumbSize - dh) * 0.5;

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(sourceCanvas, 0, 0, sw, sh, dx, dy, dw, dh);
  return c.toDataURL('image/png');
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality?: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mime, quality);
  });
}

export class InfiniteCanvasEngine {
  private boardId = '';
  private layerTiles = new Map<LayerId, Map<string, HTMLCanvasElement>>();
  private dirtyTileKeys = new Set<string>(); // `${layerId}|${tx}|${ty}`
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private historyLimit = DEFAULT_HISTORY_LIMIT;
  private maxHistorySnapshotCanvases = detectTouchPointerDevice() ? 140 : 320;
  private activeStroke: ActiveStrokeState | null = null;
  private activeMirrorStrokes: Array<{
    stroke: ActiveStrokeState;
    transform: SymmetryTransform;
  }> = [];
  private selectionMask: SelectionRegion | null = null;
  private floatingTransform: FloatingTransformBuffer | null = null;
  private activeGradientSession: {
    layerId: LayerId;
    startWorld: Point2D;
    endWorld: Point2D;
    shape: GradientShape;
    stops: GradientStop[];
    opacity: number;
    resolvedScope: 'selection' | 'area' | 'region';
    targetBounds: WorldBounds;
    clipPolygon: Point2D[] | null;
    regionMaskCanvas: HTMLCanvasElement | null;
    regionGridBounds: WorldBounds | null;
  } | null = null;
  private gradientMaskScratchCanvas: HTMLCanvasElement | null = null;
  private layerAdjustmentSession: {
    targets: Map<
      LayerId,
      {
        originalTiles: Map<string, HTMLCanvasElement>;
        previewTiles: Map<string, HTMLCanvasElement>;
        minTx: number;
        maxTx: number;
        minTy: number;
        maxTy: number;
      }
    >;
    compareOriginal: boolean;
    hasSelectionClip: boolean;
  } | null = null;
  private layerMovePreview: {
    layerIds: Set<LayerId>;
    dx: number;
    dy: number;
  } | null = null;
  private pencilRenderer: PencilGraphiteRenderer;
  private airbrushRenderer: AirbrushRenderer;
  private stampRenderer: CustomStampRenderer;
  private blurPatchCanvas: HTMLCanvasElement | null = null;
  private stitchCanvas: HTMLCanvasElement | null = null;
  private strokeCompositeCache: StrokeCompositeCache | null = null;
  /** Reusable offscreen scratch canvases for viewport recursive folder/clip compositing */
  private compositeScratchPool: HTMLCanvasElement[] = [];
  /** Current set of alpha-locked raster layer IDs synced from React layer state */
  private alphaLockedLayerIds = new Set<LayerId>();
  /** Local tile keys (`tx,ty`) modified on the active layer since last incremental activeLayerCache sync */
  private activeStrokeDirtyTileKeys = new Set<string>();
  /** Set while endStroke flushes final Bezier tails so drawAcrossTiles keeps the active cache incremental */
  private flushingStrokeLayerId: LayerId | null = null;
  private viewportCtxCache = new WeakMap<
    HTMLCanvasElement,
    CanvasRenderingContext2D
  >();
  private persistTimer: number | null = null;
  private pageBounds: PageBounds | null = null;
  private worldDensityScale = 1;
  private tileStorageBridge: CanvasTileStorageBridge | null = null;
  private onHistoryChange?: () => void;
  private onDirtyChange?: () => void;
  private onCanvasCommit?: () => void;

  constructor(callbacks?: {
    onHistoryChange?: () => void;
    onDirtyChange?: () => void;
    onCanvasCommit?: () => void;
    historyLimit?: number;
    pageBounds?: PageBounds | null;
    tileStorageBridge?: CanvasTileStorageBridge | null;
  }) {
    this.onHistoryChange = callbacks?.onHistoryChange;
    this.onDirtyChange = callbacks?.onDirtyChange;
    this.onCanvasCommit = callbacks?.onCanvasCommit;
    if (callbacks?.historyLimit !== undefined) {
      this.historyLimit = normalizeHistoryLimit(callbacks.historyLimit);
    }
    this.pageBounds = callbacks?.pageBounds ?? null;
    this.tileStorageBridge = callbacks?.tileStorageBridge ?? null;
    this.pencilRenderer = new PencilGraphiteRenderer();
    this.airbrushRenderer = new AirbrushRenderer();
    this.stampRenderer = new CustomStampRenderer();
    this.resetLayerMaps();
  }

  public setPageBounds(bounds: PageBounds | null): void {
    this.pageBounds = bounds
      ? {
          width: Math.max(1, Math.round(bounds.width)),
          height: Math.max(1, Math.round(bounds.height)),
        }
      : null;
    this.invalidateCompositeCache();
  }

  public getPageBounds(): PageBounds | null {
    return this.pageBounds;
  }

  public setWorldDensityScale(scale: number): void {
    const next =
      Number.isFinite(scale) && scale > 0 ? Math.max(0.5, Math.min(4, scale)) : 1;
    if (this.worldDensityScale !== next) {
      this.worldDensityScale = next;
      this.invalidateCompositeCache();
    }
  }

  public setTileStorageBridge(bridge: CanvasTileStorageBridge | null): void {
    this.tileStorageBridge = bridge;
  }

  public invalidateCustomBrushCache(brushId: string): void {
    this.stampRenderer.invalidateBrushCache(brushId);
  }

  public syncLayerMetadata(layers: readonly LayerConfig[]): void {
    this.alphaLockedLayerIds.clear();
    for (const layer of layers) {
      if (!layer.isFolder && layer.alphaLock) {
        this.alphaLockedLayerIds.add(layer.id);
      }
    }
  }

  public invalidateCompositeCache(): void {
    this.strokeCompositeCache = null;
    this.activeStrokeDirtyTileKeys.clear();
  }

  private resetLayerMaps(): void {
    for (const tileMap of this.layerTiles.values()) {
      for (const canvas of tileMap.values()) {
        canvas.width = 0;
        canvas.height = 0;
      }
      tileMap.clear();
    }
    this.layerTiles.clear();
    for (const sc of this.compositeScratchPool) {
      releaseCanvasBackingStore(sc);
    }
    this.compositeScratchPool = [];
    this.invalidateCompositeCache();
  }

  private ensureLayerMap(layerId: LayerId): Map<string, HTMLCanvasElement> {
    let map = this.layerTiles.get(layerId);
    if (!map) {
      map = new Map();
      this.layerTiles.set(layerId, map);
    }
    return map;
  }

  public getBoardId(): string {
    return this.boardId;
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public getUndoCount(): number {
    return this.undoStack.length;
  }

  public getRedoCount(): number {
    return this.redoStack.length;
  }

  public getHistoryLimit(): number {
    return this.historyLimit;
  }

  private releaseHistoryStack(stack: HistoryEntry[]): void {
    for (let i = 0; i < stack.length; i++) {
      releaseHistoryEntry(stack[i]);
    }
    stack.length = 0;
  }

  private trimHistoryStackToLimit(stack: HistoryEntry[], limit: number): boolean {
    if (stack.length <= limit) return false;
    const evicted = stack.splice(0, stack.length - limit);
    for (let i = 0; i < evicted.length; i++) {
      releaseHistoryEntry(evicted[i]);
    }
    return true;
  }

  /**
   * Keeps total GPU canvas backing-store memory used by Undo/Redo tile snapshots
   * within a safe per-platform ceiling (especially important for iPadOS Safari's
   * total canvas memory limit on 350dpi multi-layer pages) while always keeping
   * at least the 3 most recent undo steps.
   */
  private enforceHistoryCanvasBudget(): void {
    let total = 0;
    for (let i = 0; i < this.undoStack.length; i++) {
      total += countHistoryEntrySnapshotCanvases(this.undoStack[i]);
    }
    for (let i = 0; i < this.redoStack.length; i++) {
      total += countHistoryEntrySnapshotCanvases(this.redoStack[i]);
    }
    if (total <= this.maxHistorySnapshotCanvases) return;

    while (
      total > this.maxHistorySnapshotCanvases &&
      this.redoStack.length > 0
    ) {
      const oldestRedo = this.redoStack.shift()!;
      total -= countHistoryEntrySnapshotCanvases(oldestRedo);
      releaseHistoryEntry(oldestRedo);
    }

    const minPreservedUndo = 3;
    while (
      total > this.maxHistorySnapshotCanvases &&
      this.undoStack.length > minPreservedUndo
    ) {
      const oldestUndo = this.undoStack.shift()!;
      total -= countHistoryEntrySnapshotCanvases(oldestUndo);
      releaseHistoryEntry(oldestUndo);
    }
  }

  public setHistoryLimit(limit: number): void {
    const next = normalizeHistoryLimit(limit);
    this.historyLimit = next;
    let trimmed = false;
    if (this.trimHistoryStackToLimit(this.undoStack, next)) {
      trimmed = true;
    }
    if (this.trimHistoryStackToLimit(this.redoStack, next)) {
      trimmed = true;
    }
    this.enforceHistoryCanvasBudget();
    if (trimmed) {
      this.onHistoryChange?.();
    }
  }

  public schedulePersistNow(): void {
    if (this.dirtyTileKeys.size > 0) {
      this.schedulePersist();
    }
  }

  public getTileCount(): number {
    let count = 0;
    for (const map of this.layerTiles.values()) {
      count += map.size;
    }
    return count;
  }

  public async loadBoard(boardId: string): Promise<void> {
    if (this.boardId && this.dirtyTileKeys.size > 0) {
      await this.flushDirtyTiles();
    }

    this.boardId = boardId;
    this.resetLayerMaps();
    this.dirtyTileKeys.clear();
    this.releaseHistoryStack(this.undoStack);
    this.releaseHistoryStack(this.redoStack);
    this.activeStroke = null;
    this.selectionMask = null;
    this.floatingTransform = null;
    this.activeGradientSession = null;
    this.cancelLayerAdjustmentSession();
    this.onHistoryChange?.();

    const records = this.tileStorageBridge
      ? await this.tileStorageBridge.loadTiles(boardId)
      : [];
    await Promise.all(
      records.map(async (rec) => {
        try {
          const bitmap = await createImageBitmap(rec.blob);
          const canvas = createTileCanvas();
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(bitmap, 0, 0);
          }
          bitmap.close();
          const layerMap = this.ensureLayerMap(rec.layerId);
          layerMap.set(tileLocalKey(rec.tx, rec.ty), canvas);
        } catch {
          // Ignore corrupted tile blob gracefully
        }
      })
    );
  }

  private getOrCreateTile(
    layerId: LayerId,
    tx: number,
    ty: number
  ): HTMLCanvasElement {
    const layerMap = this.ensureLayerMap(layerId);
    const key = tileLocalKey(tx, ty);
    let tile = layerMap.get(key);
    if (!tile) {
      tile = createTileCanvas();
      layerMap.set(key, tile);
    }
    return tile;
  }

  private snapshotTileForHistory(
    entry: HistoryEntry,
    layerId: LayerId,
    tx: number,
    ty: number
  ): void {
    const hKey = historyTileKey(layerId, tx, ty);
    if (entry.tiles.has(hKey)) return;

    const existing = this.layerTiles.get(layerId)?.get(tileLocalKey(tx, ty));
    const before: HTMLCanvasElement | null = existing
      ? cloneTileCanvas(existing)
      : null;
    entry.tiles.set(hKey, {layerId, tx, ty, before});
  }

  private finalizeHistoryEntry(entry: HistoryEntry): void {
    if (entry.tiles.size === 0 && !entry.layerState) return;

    for (const snap of entry.tiles.values()) {
      const tile = this.layerTiles
        .get(snap.layerId)
        ?.get(tileLocalKey(snap.tx, snap.ty));
      snap.after = tile ? cloneTileCanvas(tile) : null;
      this.dirtyTileKeys.add(historyTileKey(snap.layerId, snap.tx, snap.ty));
    }

    this.undoStack.push(entry);
    this.trimHistoryStackToLimit(this.undoStack, this.historyLimit);
    this.releaseHistoryStack(this.redoStack);
    this.enforceHistoryCanvasBudget();
    this.onHistoryChange?.();
    this.onCanvasCommit?.();
    if (entry.tiles.size > 0) {
      this.schedulePersist();
    }
  }

  private rollbackHistoryEntry(entry: HistoryEntry): void {
    for (const snap of entry.tiles.values()) {
      const layerMap = this.ensureLayerMap(snap.layerId);
      const lKey = tileLocalKey(snap.tx, snap.ty);
      if (snap.before) {
        const tile = this.getOrCreateTile(snap.layerId, snap.tx, snap.ty);
        restoreTileFromSnapshot(tile, snap.before);
      } else {
        const existing = layerMap.get(lKey);
        layerMap.delete(lKey);
        releaseCanvasBackingStore(existing);
      }
    }
    releaseHistoryEntry(entry);
  }

  public hasActiveStroke(): boolean {
    return this.activeStroke !== null;
  }

  public recordLayerStructureChange(
    before: LayerStructureSnapshot,
    after: LayerStructureSnapshot
  ): void {
    if (this.activeStroke) {
      this.endStroke();
    }
    const entry: HistoryEntry = {
      tiles: new Map(),
      layerState: {
        before: cloneLayerStructureSnapshot(before),
        after: cloneLayerStructureSnapshot(after),
      },
    };
    this.invalidateCompositeCache();
    this.finalizeHistoryEntry(entry);
  }

  /**
   * Stamps a world-space canvas (at 0,0) onto `layerId` AND records both pixel
   * tile changes and layer-tree structure changes as ONE atomic Undo step.
   */
  public stampCanvasWithLayerStructureChange(
    layerId: LayerId,
    sourceCanvas: HTMLCanvasElement,
    before: LayerStructureSnapshot,
    after: LayerStructureSnapshot
  ): void {
    if (this.activeStroke) {
      this.endStroke();
    }
    const entry: HistoryEntry = {
      tiles: new Map(),
      layerState: {
        before: cloneLayerStructureSnapshot(before),
        after: cloneLayerStructureSnapshot(after),
      },
    };
    const w = sourceCanvas.width;
    const h = sourceCanvas.height;
    if (w > 0 && h > 0) {
      const tileRange = getTileRangeForBounds(
        {minX: 0, minY: 0, maxX: w, maxY: h},
        0
      );
      const layerMap = this.ensureLayerMap(layerId);
      const probe = document.createElement('canvas');
      probe.width = TILE_SIZE;
      probe.height = TILE_SIZE;
      const pCtx = probe.getContext('2d', {willReadFrequently: true});
      try {
        for (let ty = tileRange.minTy; ty <= tileRange.maxTy; ty++) {
          for (let tx = tileRange.minTx; tx <= tileRange.maxTx; tx++) {
            const sx = tx * TILE_SIZE;
            const sy = ty * TILE_SIZE;
            const sw = Math.min(TILE_SIZE, w - sx);
            const sh = Math.min(TILE_SIZE, h - sy);
            if (sw <= 0 || sh <= 0) continue;

            if (pCtx) {
              pCtx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
              pCtx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
              const imgData = pCtx.getImageData(0, 0, sw, sh).data;
              let nonEmpty = false;
              for (let i = 3; i < imgData.length; i += 4) {
                if (imgData[i] !== 0) {
                  nonEmpty = true;
                  break;
                }
              }
              if (!nonEmpty) continue;
            }

            this.snapshotTileForHistory(entry, layerId, tx, ty);
            const lKey = tileLocalKey(tx, ty);
            let tile = layerMap.get(lKey);
            if (!tile) {
              tile = createTileCanvas();
              layerMap.set(lKey, tile);
            }
            const tCtx = tile.getContext('2d');
            if (tCtx) {
              tCtx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, sw, sh);
            }
          }
        }
      } finally {
        releaseCanvasBackingStore(probe);
      }
    }
    this.invalidateCompositeCache();
    this.finalizeHistoryEntry(entry);
  }

  public deleteLayerWithHistory(
    layerId: LayerId,
    before: LayerStructureSnapshot,
    after: LayerStructureSnapshot
  ): void {
    this.deleteLayersWithHistory([layerId], before, after);
  }

  /**
   * Deletes tiles belonging to one or more layers (e.g. a folder and all its descendants)
   * and records both tile & layer structure diffs as a single atomic Undo entry.
   */
  public deleteLayersWithHistory(
    layerIds: readonly LayerId[],
    before: LayerStructureSnapshot,
    after: LayerStructureSnapshot
  ): void {
    if (this.activeStroke) {
      this.endStroke();
    }
    const idSet = new Set<LayerId>(layerIds);
    if (
      this.activeGradientSession &&
      idSet.has(this.activeGradientSession.layerId)
    ) {
      this.activeGradientSession = null;
    }

    const entry: HistoryEntry = {
      tiles: new Map(),
      layerState: {
        before: cloneLayerStructureSnapshot(before),
        after: cloneLayerStructureSnapshot(after),
      },
    };

    for (const layerId of idSet) {
      const layerMap = this.layerTiles.get(layerId);
      if (layerMap && layerMap.size > 0) {
        for (const key of Array.from(layerMap.keys())) {
          const {tx, ty} = parseTileLocalKey(key);
          this.snapshotTileForHistory(entry, layerId, tx, ty);
          const removed = layerMap.get(key);
          layerMap.delete(key);
          releaseCanvasBackingStore(removed);
        }
      }
      this.layerTiles.delete(layerId);
    }

    this.invalidateCompositeCache();
    this.finalizeHistoryEntry(entry);
  }

  public undo(options?: {deferPersist?: boolean}): HistoryStepResult {
    if (this.activeStroke) {
      this.endStroke();
    }
    const entry = this.undoStack.pop();
    if (!entry) return {applied: false};

    for (const snap of entry.tiles.values()) {
      const layerMap = this.ensureLayerMap(snap.layerId);
      const lKey = tileLocalKey(snap.tx, snap.ty);
      if (snap.before) {
        const tile = this.getOrCreateTile(snap.layerId, snap.tx, snap.ty);
        restoreTileFromSnapshot(tile, snap.before);
      } else {
        const existing = layerMap.get(lKey);
        layerMap.delete(lKey);
        releaseCanvasBackingStore(existing);
      }
      this.dirtyTileKeys.add(historyTileKey(snap.layerId, snap.tx, snap.ty));
    }

    if (entry.layerState || entry.tiles.size > 0) {
      this.invalidateCompositeCache();
    }

    this.redoStack.push(entry);
    this.trimHistoryStackToLimit(this.redoStack, this.historyLimit);
    this.enforceHistoryCanvasBudget();
    this.onHistoryChange?.();
    this.onCanvasCommit?.();
    if (!options?.deferPersist && entry.tiles.size > 0) {
      this.schedulePersist();
    }
    return {
      applied: true,
      layerState: entry.layerState
        ? cloneLayerStructureSnapshot(entry.layerState.before)
        : undefined,
    };
  }

  public redo(options?: {deferPersist?: boolean}): HistoryStepResult {
    if (this.activeStroke) {
      this.endStroke();
    }
    const entry = this.redoStack.pop();
    if (!entry) return {applied: false};

    for (const snap of entry.tiles.values()) {
      const layerMap = this.ensureLayerMap(snap.layerId);
      const lKey = tileLocalKey(snap.tx, snap.ty);
      if (snap.after) {
        const tile = this.getOrCreateTile(snap.layerId, snap.tx, snap.ty);
        restoreTileFromSnapshot(tile, snap.after);
      } else {
        const existing = layerMap.get(lKey);
        layerMap.delete(lKey);
        releaseCanvasBackingStore(existing);
      }
      this.dirtyTileKeys.add(historyTileKey(snap.layerId, snap.tx, snap.ty));
    }

    if (entry.layerState || entry.tiles.size > 0) {
      this.invalidateCompositeCache();
    }

    this.undoStack.push(entry);
    this.trimHistoryStackToLimit(this.undoStack, this.historyLimit);
    this.enforceHistoryCanvasBudget();
    this.onHistoryChange?.();
    this.onCanvasCommit?.();
    if (!options?.deferPersist && entry.tiles.size > 0) {
      this.schedulePersist();
    }
    return {
      applied: true,
      layerState: entry.layerState
        ? cloneLayerStructureSnapshot(entry.layerState.after)
        : undefined,
    };
  }

  public clearLayer(layerId: LayerId): void {
    this.clearLayersWithHistory([layerId]);
  }

  /**
   * Clears all pixels across one or more raster layers as a single atomic Undo step.
   */
  public clearLayersWithHistory(layerIds: readonly LayerId[]): boolean {
    if (this.activeStroke) {
      this.endStroke();
    }
    const uniqueIds = Array.from(new Set(layerIds));
    const entry: HistoryEntry = {tiles: new Map()};
    let clearedAny = false;

    for (const layerId of uniqueIds) {
      const layerMap = this.layerTiles.get(layerId);
      if (!layerMap || layerMap.size === 0) continue;
      for (const key of Array.from(layerMap.keys())) {
        const {tx, ty} = parseTileLocalKey(key);
        this.snapshotTileForHistory(entry, layerId, tx, ty);
        const removed = layerMap.get(key);
        layerMap.delete(key);
        releaseCanvasBackingStore(removed);
        clearedAny = true;
      }
    }

    if (!clearedAny) return false;
    this.finalizeHistoryEntry(entry);
    this.invalidateCompositeCache();
    return true;
  }

  /**
   * Sets a transient 60fps offset preview for one or more raster layers during
   * interactive layer dragging without mutating tile pixels.
   */
  public setLayerMovePreview(
    layerIds: readonly LayerId[],
    dx: number,
    dy: number
  ): void {
    if (layerIds.length === 0) {
      this.layerMovePreview = null;
      return;
    }
    this.layerMovePreview = {
      layerIds: new Set(layerIds),
      dx,
      dy,
    };
  }

  public clearLayerMovePreview(): void {
    this.layerMovePreview = null;
  }

  /**
   * Losslessly translates all pixels on one or more raster layers by exact integer
   * (Math.round(dx), Math.round(dy)) world pixels as a single atomic Undo step.
   */
  public translateLayersWithHistory(
    layerIds: readonly LayerId[],
    dx: number,
    dy: number
  ): boolean {
    const ix = Math.round(dx);
    const iy = Math.round(dy);
    if (ix === 0 && iy === 0) return false;
    if (this.activeStroke) {
      this.endStroke();
    }

    const uniqueIds = Array.from(new Set(layerIds));
    const entry: HistoryEntry = {tiles: new Map()};
    let movedAny = false;

    for (const layerId of uniqueIds) {
      const layerMap = this.layerTiles.get(layerId);
      if (!layerMap || layerMap.size === 0) continue;

      const sourceEntries: Array<{
        tx: number;
        ty: number;
        canvas: HTMLCanvasElement;
      }> = [];
      for (const [key, tile] of layerMap.entries()) {
        if (isCanvasEmpty(tile)) continue;
        const {tx, ty} = parseTileLocalKey(key);
        this.snapshotTileForHistory(entry, layerId, tx, ty);
        sourceEntries.push({tx, ty, canvas: tile});
      }
      if (sourceEntries.length === 0) continue;

      const nextMap = new Map<string, HTMLCanvasElement>();
      const getNextTile = (dtx: number, dty: number): HTMLCanvasElement => {
        const dKey = tileLocalKey(dtx, dty);
        let tile = nextMap.get(dKey);
        if (!tile) {
          tile = createTileCanvas();
          nextMap.set(dKey, tile);
        }
        return tile;
      };

      for (const src of sourceEntries) {
        const dstWorldX0 = src.tx * TILE_SIZE + ix;
        const dstWorldY0 = src.ty * TILE_SIZE + iy;
        const dstWorldX1 = dstWorldX0 + TILE_SIZE;
        const dstWorldY1 = dstWorldY0 + TILE_SIZE;

        const minDtx = Math.floor(dstWorldX0 / TILE_SIZE);
        const maxDtx = Math.floor((dstWorldX1 - 1) / TILE_SIZE);
        const minDty = Math.floor(dstWorldY0 / TILE_SIZE);
        const maxDty = Math.floor((dstWorldY1 - 1) / TILE_SIZE);

        for (let dty = minDty; dty <= maxDty; dty++) {
          for (let dtx = minDtx; dtx <= maxDtx; dtx++) {
            const tileWorldX0 = dtx * TILE_SIZE;
            const tileWorldY0 = dty * TILE_SIZE;
            const overlapX0 = Math.max(dstWorldX0, tileWorldX0);
            const overlapY0 = Math.max(dstWorldY0, tileWorldY0);
            const overlapX1 = Math.min(dstWorldX1, tileWorldX0 + TILE_SIZE);
            const overlapY1 = Math.min(dstWorldY1, tileWorldY0 + TILE_SIZE);
            const w = overlapX1 - overlapX0;
            const h = overlapY1 - overlapY0;
            if (w <= 0 || h <= 0) continue;

            const destTile = getNextTile(dtx, dty);
            const dCtx = destTile.getContext('2d');
            if (!dCtx) continue;
            dCtx.imageSmoothingEnabled = false;
            dCtx.drawImage(
              src.canvas,
              overlapX0 - dstWorldX0,
              overlapY0 - dstWorldY0,
              w,
              h,
              overlapX0 - tileWorldX0,
              overlapY0 - tileWorldY0,
              w,
              h
            );
          }
        }
      }

      // Snapshot all destination tile keys before swapping so Undo restores cleanly
      for (const dKey of nextMap.keys()) {
        const {tx: dtx, ty: dty} = parseTileLocalKey(dKey);
        this.snapshotTileForHistory(entry, layerId, dtx, dty);
      }

      // Release old canvases and commit non-empty destination tiles
      for (const oldTile of layerMap.values()) {
        releaseCanvasBackingStore(oldTile);
      }
      layerMap.clear();
      for (const [dKey, tile] of nextMap.entries()) {
        if (isCanvasEmpty(tile)) {
          releaseCanvasBackingStore(tile);
          continue;
        }
        layerMap.set(dKey, tile);
      }
      movedAny = true;
    }

    if (!movedAny) return false;
    this.finalizeHistoryEntry(entry);
    this.invalidateCompositeCache();
    return true;
  }

  /**
   * Losslessly flips pixel data horizontally around `canvasWidth` (world x -> canvasWidth - 1 - x)
   * across one or more raster layers as a single atomic Undo step.
   */
  public flipLayersHorizontalWithHistory(
    layerIds: readonly LayerId[],
    canvasWidth: number
  ): boolean {
    const widthInt = Math.max(1, Math.round(canvasWidth));
    if (this.activeStroke) {
      this.endStroke();
    }

    const uniqueIds = Array.from(new Set(layerIds));
    const entry: HistoryEntry = {tiles: new Map()};
    let flippedAny = false;

    const flipScratch = createTileCanvas();
    const flipCtx = flipScratch.getContext('2d');
    if (!flipCtx) return false;

    for (const layerId of uniqueIds) {
      const layerMap = this.layerTiles.get(layerId);
      if (!layerMap || layerMap.size === 0) continue;

      const sourceEntries: Array<{
        tx: number;
        ty: number;
        canvas: HTMLCanvasElement;
      }> = [];
      for (const [key, tile] of layerMap.entries()) {
        if (isCanvasEmpty(tile)) continue;
        const {tx, ty} = parseTileLocalKey(key);
        this.snapshotTileForHistory(entry, layerId, tx, ty);
        sourceEntries.push({tx, ty, canvas: tile});
      }
      if (sourceEntries.length === 0) continue;

      const nextMap = new Map<string, HTMLCanvasElement>();
      const getNextTile = (dtx: number, dty: number): HTMLCanvasElement => {
        const dKey = tileLocalKey(dtx, dty);
        let tile = nextMap.get(dKey);
        if (!tile) {
          tile = createTileCanvas();
          nextMap.set(dKey, tile);
        }
        return tile;
      };

      for (const src of sourceEntries) {
        flipCtx.setTransform(1, 0, 0, 1, 0, 0);
        flipCtx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
        flipCtx.save();
        flipCtx.translate(TILE_SIZE, 0);
        flipCtx.scale(-1, 1);
        flipCtx.imageSmoothingEnabled = false;
        flipCtx.drawImage(src.canvas, 0, 0);
        flipCtx.restore();

        // Source tile x range [tx*TILE_SIZE, (tx+1)*TILE_SIZE) mirrors to [widthInt - (tx+1)*TILE_SIZE, widthInt - tx*TILE_SIZE)
        const dstWorldX0 = widthInt - (src.tx + 1) * TILE_SIZE;
        const dstWorldX1 = dstWorldX0 + TILE_SIZE;
        const minDtx = Math.floor(dstWorldX0 / TILE_SIZE);
        const maxDtx = Math.floor((dstWorldX1 - 1) / TILE_SIZE);
        const dty = src.ty;

        for (let dtx = minDtx; dtx <= maxDtx; dtx++) {
          const tileWorldX0 = dtx * TILE_SIZE;
          const overlapX0 = Math.max(dstWorldX0, tileWorldX0);
          const overlapX1 = Math.min(dstWorldX1, tileWorldX0 + TILE_SIZE);
          const w = overlapX1 - overlapX0;
          if (w <= 0) continue;

          const destTile = getNextTile(dtx, dty);
          const dCtx = destTile.getContext('2d');
          if (!dCtx) continue;
          dCtx.imageSmoothingEnabled = false;
          dCtx.drawImage(
            flipScratch,
            overlapX0 - dstWorldX0,
            0,
            w,
            TILE_SIZE,
            overlapX0 - tileWorldX0,
            0,
            w,
            TILE_SIZE
          );
        }
      }

      for (const dKey of nextMap.keys()) {
        const {tx: dtx, ty: dty} = parseTileLocalKey(dKey);
        this.snapshotTileForHistory(entry, layerId, dtx, dty);
      }

      for (const oldTile of layerMap.values()) {
        releaseCanvasBackingStore(oldTile);
      }
      layerMap.clear();
      for (const [dKey, tile] of nextMap.entries()) {
        if (isCanvasEmpty(tile)) {
          releaseCanvasBackingStore(tile);
          continue;
        }
        layerMap.set(dKey, tile);
      }
      flippedAny = true;
    }

    releaseCanvasBackingStore(flipScratch);

    if (!flippedAny) return false;
    this.finalizeHistoryEntry(entry);
    this.invalidateCompositeCache();
    return true;
  }

  /**
   * Samples alpha (0..255) at an exact integer world coordinate on a single raster layer.
   */
  private sampleLayerAlphaAtPixel(
    layerId: LayerId,
    px: number,
    py: number
  ): number {
    const layerMap = this.layerTiles.get(layerId);
    if (!layerMap || layerMap.size === 0) return 0;
    const tx = Math.floor(px / TILE_SIZE);
    const ty = Math.floor(py / TILE_SIZE);
    const tile = layerMap.get(tileLocalKey(tx, ty));
    if (!tile) return 0;
    const lx = px - tx * TILE_SIZE;
    const ly = py - ty * TILE_SIZE;
    if (lx < 0 || lx >= TILE_SIZE || ly < 0 || ly >= TILE_SIZE) return 0;
    const ctx = tile.getContext('2d', {willReadFrequently: true});
    if (!ctx) return 0;
    return ctx.getImageData(lx, ly, 1, 1).data[3] ?? 0;
  }

  /**
   * Scans effectively visible raster layers from top to bottom at world coordinate (wx, wy).
   * Performs an exact pixel hit-test first, then falls back to concentric radii 1..fallbackRadius
   * (default 4px) so thin lineart is reliably picked on touch and mouse taps.
   */
  public pickTopVisibleLayerAtWorld(
    wx: number,
    wy: number,
    layers: readonly LayerConfig[],
    fallbackRadius = 4
  ): LayerId | null {
    const px = Math.floor(wx);
    const py = Math.floor(wy);
    const visibleRasterLayers: LayerConfig[] = [];
    for (let i = layers.length - 1; i >= 0; i--) {
      const layer = layers[i];
      if (layer.isFolder) continue;
      if (!isLayerEffectivelyVisible(layer, layers)) continue;
      const tileMap = this.layerTiles.get(layer.id);
      if (!tileMap || tileMap.size === 0) continue;
      visibleRasterLayers.push(layer);
    }
    if (visibleRasterLayers.length === 0) return null;

    const ALPHA_THRESHOLD = 8;

    // 1) Exact pixel check (topmost visible layer wins)
    for (const layer of visibleRasterLayers) {
      if (this.sampleLayerAlphaAtPixel(layer.id, px, py) > ALPHA_THRESHOLD) {
        return layer.id;
      }
    }

    // 2) Thin-lineart nearby fallback (concentric square rings r = 1..fallbackRadius)
    const maxR = Math.max(0, Math.min(8, Math.round(fallbackRadius)));
    for (let r = 1; r <= maxR; r++) {
      for (const layer of visibleRasterLayers) {
        let hit = false;
        for (let dy = -r; dy <= r && !hit; dy++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.abs(dx) !== r && Math.abs(dy) !== r) continue;
            if (
              this.sampleLayerAlphaAtPixel(layer.id, px + dx, py + dy) >
              ALPHA_THRESHOLD
            ) {
              hit = true;
              break;
            }
          }
        }
        if (hit) return layer.id;
      }
    }

    return null;
  }

  public hasLayerPixels(layerId: LayerId): boolean {
    const layerMap = this.layerTiles.get(layerId);
    if (!layerMap || layerMap.size === 0) return false;
    for (const tile of layerMap.values()) {
      if (!isCanvasEmpty(tile)) {
        return true;
      }
    }
    return false;
  }

  public hasAnyPixels(): boolean {
    for (const layerMap of this.layerTiles.values()) {
      for (const tile of layerMap.values()) {
        if (!isCanvasEmpty(tile)) return true;
      }
    }
    return false;
  }

  public getTotalActiveTileCount(): number {
    let total = 0;
    for (const layerMap of this.layerTiles.values()) {
      total += layerMap.size;
    }
    return total;
  }

  public deleteLayerTiles(layerId: LayerId): void {
    if (this.activeStroke?.layerId === layerId) {
      this.activeStroke = null;
    }
    if (this.activeGradientSession?.layerId === layerId) {
      this.activeGradientSession = null;
    }
    const removedMap = this.layerTiles.get(layerId);
    if (removedMap) {
      for (const tile of removedMap.values()) {
        releaseCanvasBackingStore(tile);
      }
    }
    this.layerTiles.delete(layerId);
    this.invalidateCompositeCache();

    const prefix = `${layerId}|`;
    for (const key of Array.from(this.dirtyTileKeys)) {
      if (key.startsWith(prefix)) {
        this.dirtyTileKeys.delete(key);
      }
    }

    const purgeStack = (stack: HistoryEntry[]): HistoryEntry[] => {
      const next: HistoryEntry[] = [];
      for (const entry of stack) {
        for (const [hKey, snap] of Array.from(entry.tiles.entries())) {
          if (snap.layerId === layerId) {
            releaseTileSnapshot(snap);
            entry.tiles.delete(hKey);
          }
        }
        if (entry.tiles.size > 0 || entry.layerState) {
          next.push(entry);
        }
      }
      return next;
    };

    this.undoStack = purgeStack(this.undoStack);
    this.redoStack = purgeStack(this.redoStack);
    this.onHistoryChange?.();
  }

  private sampleLayerPixel(
    layerId: LayerId,
    wx: number,
    wy: number
  ): {r: number; g: number; b: number; a: number} | null {
    const tx = Math.floor(wx / TILE_SIZE);
    const ty = Math.floor(wy / TILE_SIZE);
    const tile = this.layerTiles.get(layerId)?.get(tileLocalKey(tx, ty));
    if (!tile) return null;

    const lx = clamp(Math.floor(wx - tx * TILE_SIZE), 0, TILE_SIZE - 1);
    const ly = clamp(Math.floor(wy - ty * TILE_SIZE), 0, TILE_SIZE - 1);
    const rCtx = getSharedTileReadbackCtx();
    if (!rCtx) return null;
    rCtx.setTransform(1, 0, 0, 1, 0, 0);
    rCtx.globalAlpha = 1;
    rCtx.globalCompositeOperation = 'source-over';
    rCtx.clearRect(0, 0, 1, 1);
    rCtx.drawImage(tile, lx, ly, 1, 1, 0, 0, 1, 1);
    const data = rCtx.getImageData(0, 0, 1, 1).data;
    return {r: data[0], g: data[1], b: data[2], a: data[3]};
  }

  /**
   * Returns a cached per-stroke CPU pixel snapshot (Uint8ClampedArray) for a single tile.
   * Reads from the pre-stroke history snapshot (or live tile on first touch) AT MOST ONCE
   * per touched tile per stroke, eliminating repeated GPU→CPU pipeline stalls during oil painting.
   */
  private getOilTilePixelData(
    layerId: LayerId,
    sampleCache: Map<string, Uint8ClampedArray | null>,
    historyEntry: HistoryEntry,
    tx: number,
    ty: number
  ): Uint8ClampedArray | null {
    const lKey = tileLocalKey(tx, ty);
    if (sampleCache.has(lKey)) {
      return sampleCache.get(lKey) ?? null;
    }

    let sourceTile: HTMLCanvasElement | null = null;
    const hKey = historyTileKey(layerId, tx, ty);
    const histSnap = historyEntry.tiles.get(hKey);
    if (histSnap) {
      sourceTile = histSnap.before;
    } else {
      sourceTile = this.layerTiles.get(layerId)?.get(lKey) ?? null;
    }

    if (!sourceTile) {
      sampleCache.set(lKey, null);
      return null;
    }

    const rCtx = getSharedTileReadbackCtx();
    if (!rCtx) {
      sampleCache.set(lKey, null);
      return null;
    }

    // Cap per-stroke CPU pixel cache to 24 tiles (~24 MB max) via FIFO eviction
    if (sampleCache.size >= 24) {
      const oldestKey = sampleCache.keys().next().value;
      if (oldestKey !== undefined) {
        sampleCache.delete(oldestKey);
      }
    }

    rCtx.setTransform(1, 0, 0, 1, 0, 0);
    rCtx.globalAlpha = 1;
    rCtx.globalCompositeOperation = 'source-over';
    rCtx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
    rCtx.drawImage(sourceTile, 0, 0);
    const data = rCtx.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
    sampleCache.set(lKey, data);
    return data;
  }

  private createOilStepRecord(count: number): OilStepRecord {
    return {
      prevCX: 0,
      prevCY: 0,
      cx: 0,
      cy: 0,
      avgR: 0,
      avgG: 0,
      avgB: 0,
      bodyAlpha: 0,
      bodyWidth: 1,
      drawSheen: false,
      hiDx: 0,
      hiDy: 0,
      prevX: new Float64Array(count),
      prevY: new Float64Array(count),
      nextX: new Float64Array(count),
      nextY: new Float64Array(count),
      rCol: new Uint8Array(count),
      gCol: new Uint8Array(count),
      bCol: new Uint8Array(count),
      alpha: new Float32Array(count),
      strandW: new Float32Array(count),
      ridgeW: new Float32Array(count),
      shadowAlpha: new Float32Array(count),
      litAlpha: new Float32Array(count),
    };
  }

  private createOilStrokeState(
    layerId: LayerId,
    settings: BrushSettings,
    worldPos: Point2D,
    initialRadius: number,
    sampleCache: Map<string, Uint8ClampedArray | null> | null,
    historyEntry: HistoryEntry
  ): OilStrokeState {
    // Scale bristle count smoothly by nominal brush radius so <=20px fine brushes
    // avoid redundant overlapping hair passes while large brushes keep full richness.
    const nominalRadius = Math.max(0.5, settings.size * 0.5);
    const count =
      nominalRadius <= 4
        ? 3
        : nominalRadius <= 7
          ? 5
          : clamp(Math.round(nominalRadius * 0.85), 7, 22);
    const baseRgb = hexToRgb(settings.color);
    const mix = clamp(settings.oilMix ?? 0.58, 0, 1);
    const bristles: OilBristle[] = [];

    for (let i = 0; i < count; i++) {
      const t = count > 1 ? i / (count - 1) : 0.5;
      const h1 = bristleHash(i * 3.17 + 1.1);
      const h2 = bristleHash(i * 7.43 + 2.7);
      const h3 = bristleHash(i * 11.29 + 5.3);

      const baseNorm = (t - 0.5) * 1.84;
      const offsetNorm = clamp(baseNorm + (h1 - 0.5) * 0.14, -0.96, 0.96);
      const centerWeight = 1 - Math.abs(offsetNorm) * 0.35;
      const widthFactor = (0.76 + h2 * 0.48) * (0.88 + centerWeight * 0.22);
      const initialLoad = clamp(
        0.8 + centerWeight * 0.22 + (h3 - 0.5) * 0.12,
        0.68,
        1.06
      );
      const shadeOffset = ((i % 3) - 1) * 4.5 + (h2 - 0.5) * 5;
      const ridgeWeight = h3 > 0.42 ? 0.5 + h3 * 0.5 : 0;
      const phase = h1 * Math.PI * 2;

      let r = baseRgb.r;
      let g = baseRgb.g;
      let b = baseRgb.b;

      // Seed initial wet colors from CPU tile snapshot cache when mixing is enabled
      if (mix > 0.001 && sampleCache) {
        const sampleAngle = t * Math.PI * 2;
        const sampleR = Math.abs(offsetNorm) * initialRadius * 0.65;
        const sx = worldPos.x + Math.cos(sampleAngle) * sampleR;
        const sy = worldPos.y + Math.sin(sampleAngle) * sampleR;
        const tx = Math.floor(sx / TILE_SIZE);
        const ty = Math.floor(sy / TILE_SIZE);
        const tileData = this.getOilTilePixelData(
          layerId,
          sampleCache,
          historyEntry,
          tx,
          ty
        );
        if (tileData) {
          const lx = clamp(Math.floor(sx - tx * TILE_SIZE), 0, TILE_SIZE - 1);
          const ly = clamp(Math.floor(sy - ty * TILE_SIZE), 0, TILE_SIZE - 1);
          const off = (ly * TILE_SIZE + lx) * 4;
          const sa = tileData[off + 3];
          if (sa > 12) {
            const pickup = clamp(mix * 0.48 * (sa / 255), 0, 0.58);
            r = r * (1 - pickup) + tileData[off] * pickup;
            g = g * (1 - pickup) + tileData[off + 1] * pickup;
            b = b * (1 - pickup) + tileData[off + 2] * pickup;
          }
        }
      }

      bristles.push({
        offsetNorm,
        widthFactor,
        initialLoad,
        load: initialLoad,
        r,
        g,
        b,
        prevX: worldPos.x,
        prevY: worldPos.y,
        shadeOffset,
        ridgeWeight,
        phase,
      });
    }

    return {
      bristles,
      baseRgb,
      angle: 0,
      angleInitialized: false,
      prevCenterX: worldPos.x,
      prevCenterY: worldPos.y,
      prevRadius: initialRadius,
      distSinceSample: 0,
      totalDist: 0,
      scratchNextX: new Float64Array(count),
      scratchNextY: new Float64Array(count),
      scratchTmpR: new Float32Array(count),
      scratchTmpG: new Float32Array(count),
      scratchTmpB: new Float32Array(count),
      stepPool: [],
      batchCount: 0,
      batchHasSheen: false,
      batchMinX: Infinity,
      batchMinY: Infinity,
      batchMaxX: -Infinity,
      batchMaxY: -Infinity,
    };
  }

  private renderOilInitialTouch(
    stroke: ActiveStrokeState,
    x: number,
    y: number,
    radius: number
  ): void {
    const oil = stroke.oilState;
    if (!oil) return;

    let avgR = 0;
    let avgG = 0;
    let avgB = 0;
    for (const b of oil.bristles) {
      avgR += b.r;
      avgG += b.g;
      avgB += b.b;
    }
    const n = Math.max(1, oil.bristles.length);
    const rCol = Math.round(avgR / n);
    const gCol = Math.round(avgG / n);
    const bCol = Math.round(avgB / n);
    const touchR = Math.max(1.2, radius * 0.96);
    const pad = touchR + 2;

    this.drawAcrossTiles(
      stroke.layerId,
      {minX: x - pad, minY: y - pad, maxX: x + pad, maxY: y + pad},
      stroke.activeHistory,
      null,
      (ctx) => {
        const grad = ctx.createRadialGradient(x, y, touchR * 0.1, x, y, touchR);
        const coreAlpha = clamp(stroke.settings.opacity * 0.72, 0.16, 0.88);
        const midAlpha = clamp(stroke.settings.opacity * 0.56, 0.12, 0.74);
        grad.addColorStop(0, `rgba(${rCol},${gCol},${bCol},${coreAlpha})`);
        grad.addColorStop(0.72, `rgba(${rCol},${gCol},${bCol},${midAlpha})`);
        grad.addColorStop(1, `rgba(${rCol},${gCol},${bCol},0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, touchR, 0, Math.PI * 2);
        ctx.fill();
      }
    );
  }

  /**
   * Advances oil bristle physics for one Bezier sample and appends the step into
   * the stroke's reusable segment batch (zero per-step object/array allocations,
   * CPU-cached underpaint sampling, no per-step GPU flush).
   */
  private collectOilStep(
    stroke: ActiveStrokeState,
    x: number,
    y: number,
    curvedPressure: number,
    taperFactor: number,
    zoomOutSoftBoost: number
  ): void {
    const oil = stroke.oilState;
    if (!oil) return;

    const dx = x - oil.prevCenterX;
    const dy = y - oil.prevCenterY;
    const stepLen = Math.hypot(dx, dy);
    if (stepLen < 0.15) return;

    const {settings, layerId, activeHistory, oilSampleCache} = stroke;
    const {sizeFactor} = computeStrokeDynamicsFactors({
      curvedPressure,
      hasRealPressure: stroke.hasRealPressure,
      pressureEnabled: settings.pressureEnabled,
      pressureSizeEnabled: settings.pressureSizeEnabled,
      pressureMinSize: settings.pressureMinSize,
      pressureOpacityEnabled: false,
      pressureMinOpacity: settings.pressureMinOpacity,
      taperFactor,
      taperEnabled: settings.taperEnabled,
    });
    const radius = Math.max(0.85, settings.size * 0.5 * sizeFactor);

    oil.totalDist += stepLen;
    oil.distSinceSample += stepLen;

    const targetAngle = Math.atan2(dy, dx);
    if (!oil.angleInitialized) {
      oil.angle = targetAngle;
      oil.angleInitialized = true;
      const initPerpX = -Math.sin(oil.angle);
      const initPerpY = Math.cos(oil.angle);
      const initSpread = oil.prevRadius * 0.92;
      for (const b of oil.bristles) {
        b.prevX = oil.prevCenterX + initPerpX * (b.offsetNorm * initSpread);
        b.prevY = oil.prevCenterY + initPerpY * (b.offsetNorm * initSpread);
      }
    } else {
      // Smooth exponential angular inertia so curved strokes flex like real bristles
      const damping = clamp(stepLen / Math.max(4.5, radius * 0.72), 0.14, 0.42);
      oil.angle += shortestAngleDelta(oil.angle, targetAngle) * damping;
    }

    const fwdX = Math.cos(oil.angle);
    const fwdY = Math.sin(oil.angle);
    const perpX = -fwdY;
    const perpY = fwdX;
    const spread = radius * 0.92;

    const bristles = oil.bristles;
    const count = bristles.length;
    const nextX = oil.scratchNextX;
    const nextY = oil.scratchNextY;

    for (let i = 0; i < count; i++) {
      const b = bristles[i];
      const sway =
        Math.sin(oil.totalDist * 0.018 + b.phase) * radius * 0.032;
      const off = b.offsetNorm * spread + sway;
      nextX[i] = x + perpX * off;
      nextY[i] = y + perpY * off;
    }

    // 1) Throttled per-bristle wet color pickup from per-stroke CPU tile snapshot cache
    const mixStrength = clamp(settings.oilMix ?? 0.58, 0, 1);
    const oilLoad = clamp(settings.oilLoad ?? 0.72, 0.1, 1);
    const sampleInterval = Math.max(6.0, radius * 0.52) * zoomOutSoftBoost;

    if (
      mixStrength > 0.001 &&
      oilSampleCache &&
      oil.distSinceSample >= sampleInterval
    ) {
      oil.distSinceSample = 0;
      const lookahead = clamp(radius * 0.22, 1.5, 4.5);
      const baseRgb = oil.baseRgb;

      // Fast-path tile caching across bristles in the same step
      let lastTx = Number.NaN;
      let lastTy = Number.NaN;
      let lastTileData: Uint8ClampedArray | null = null;

      for (let i = 0; i < count; i++) {
        const b = bristles[i];
        const sx = nextX[i] + fwdX * lookahead;
        const sy = nextY[i] + fwdY * lookahead;
        const tx = Math.floor(sx / TILE_SIZE);
        const ty = Math.floor(sy / TILE_SIZE);
        if (tx !== lastTx || ty !== lastTy) {
          lastTx = tx;
          lastTy = ty;
          lastTileData = this.getOilTilePixelData(
            layerId,
            oilSampleCache,
            activeHistory,
            tx,
            ty
          );
        }

        if (lastTileData) {
          const lx = clamp(Math.floor(sx - tx * TILE_SIZE), 0, TILE_SIZE - 1);
          const ly = clamp(Math.floor(sy - ty * TILE_SIZE), 0, TILE_SIZE - 1);
          const off = (ly * TILE_SIZE + lx) * 4;
          const sa = lastTileData[off + 3];
          if (sa > 10) {
            const alphaFrac = sa / 255;
            const pickup = clamp(mixStrength * 0.44 * alphaFrac, 0, 0.56);
            b.r = b.r * (1 - pickup) + lastTileData[off] * pickup;
            b.g = b.g * (1 - pickup) + lastTileData[off + 1] * pickup;
            b.b = b.b * (1 - pickup) + lastTileData[off + 2] * pickup;
            // Wet underpaint lubricates bristles slightly
            b.load = Math.min(
              b.initialLoad,
              b.load + 0.024 * mixStrength * alphaFrac
            );
            continue;
          }
        }

        // Gentle recharge toward selected color inversely weighted by mix strength
        const recharge =
          (1 - mixStrength * 0.85) * 0.055 * clamp(b.load, 0.12, 1);
        b.r = b.r * (1 - recharge) + baseRgb.r * recharge;
        b.g = b.g * (1 - recharge) + baseRgb.g * recharge;
        b.b = b.b * (1 - recharge) + baseRgb.b * recharge;
      }

      // Subtle lateral diffusion between adjacent bristles using pre-allocated scratch buffers
      if (count >= 3) {
        const tmpR = oil.scratchTmpR;
        const tmpG = oil.scratchTmpG;
        const tmpB = oil.scratchTmpB;
        for (let i = 0; i < count; i++) {
          tmpR[i] = bristles[i].r;
          tmpG[i] = bristles[i].g;
          tmpB[i] = bristles[i].b;
        }
        const lat = 0.065;
        const self = 1 - lat * 2;
        for (let i = 1; i < count - 1; i++) {
          bristles[i].r =
            tmpR[i] * self + tmpR[i - 1] * lat + tmpR[i + 1] * lat;
          bristles[i].g =
            tmpG[i] * self + tmpG[i - 1] * lat + tmpG[i + 1] * lat;
          bristles[i].b =
            tmpB[i] * self + tmpB[i - 1] * lat + tmpB[i + 1] * lat;
        }
      }
    }

    // 2) Paint load / stretch depletion (outer strands naturally dry slightly sooner)
    const stretchLen =
      (140 + Math.pow(oilLoad, 1.85) * 2600) * clamp(radius / 12, 0.65, 2.4);
    const minLoadFloor = 0.06 + mixStrength * 0.22;
    let avgR = 0;
    let avgG = 0;
    let avgB = 0;
    let avgLoad = 0;

    for (let i = 0; i < count; i++) {
      const b = bristles[i];
      const edgeDryFactor = 1 + Math.abs(b.offsetNorm) * 1.15;
      b.load = Math.max(
        minLoadFloor,
        b.load - (stepLen / stretchLen) * edgeDryFactor
      );
      avgR += b.r;
      avgG += b.g;
      avgB += b.b;
      avgLoad += b.load;
    }
    avgR = Math.round(avgR / count);
    avgG = Math.round(avgG / count);
    avgB = Math.round(avgB / count);
    avgLoad = clamp(avgLoad / count, 0, 1);

    // 3) Record step into reusable segment batch
    const pad = Math.max(radius, oil.prevRadius) * 1.38 + 3;
    const minX = Math.min(oil.prevCenterX, x) - pad;
    const maxX = Math.max(oil.prevCenterX, x) + pad;
    const minY = Math.min(oil.prevCenterY, y) - pad;
    const maxY = Math.max(oil.prevCenterY, y) + pad;
    if (minX < oil.batchMinX) oil.batchMinX = minX;
    if (minY < oil.batchMinY) oil.batchMinY = minY;
    if (maxX > oil.batchMaxX) oil.batchMaxX = maxX;
    if (maxY > oil.batchMaxY) oil.batchMaxY = maxY;

    let step = oil.stepPool[oil.batchCount];
    if (!step) {
      step = this.createOilStepRecord(count);
      oil.stepPool.push(step);
    }
    oil.batchCount += 1;

    const strandBaseWidth = (radius * 2.18) / count;
    // Enable impasto ridge sheen only on brushes >= ~19-20px where directional highlights are visible
    const drawSheen = radius >= 9.5;
    if (drawSheen) {
      oil.batchHasSheen = true;
    }
    const ridgeShift = clamp(radius * 0.045, 0.5, 1.35);

    step.prevCX = oil.prevCenterX;
    step.prevCY = oil.prevCenterY;
    step.cx = x;
    step.cy = y;
    step.avgR = avgR;
    step.avgG = avgG;
    step.avgB = avgB;
    step.bodyAlpha = clamp(settings.opacity * 0.24 * avgLoad, 0.03, 0.36);
    step.bodyWidth = Math.max(1.4, radius * 1.72 * (0.65 + 0.35 * avgLoad));
    step.drawSheen = drawSheen;
    // Fixed soft upper-left studio light direction (-0.707, -0.707)
    step.hiDx = -0.707 * ridgeShift;
    step.hiDy = -0.707 * ridgeShift;

    for (let i = 0; i < count; i++) {
      const b = bristles[i];
      const loadVis = clamp(b.load, 0, 1);
      const edgeSoft = 1 - Math.abs(b.offsetNorm) * 0.22;
      step.prevX[i] = b.prevX;
      step.prevY[i] = b.prevY;
      step.nextX[i] = nextX[i];
      step.nextY[i] = nextY[i];
      step.rCol[i] = clamp(Math.round(b.r + b.shadeOffset * 0.45), 0, 255);
      step.gCol[i] = clamp(Math.round(b.g + b.shadeOffset * 0.45), 0, 255);
      step.bCol[i] = clamp(Math.round(b.b + b.shadeOffset * 0.45), 0, 255);
      step.alpha[i] = clamp(
        settings.opacity * (0.26 + 0.56 * loadVis) * edgeSoft,
        0.04,
        0.88
      );
      step.strandW[i] = Math.max(
        1.0,
        strandBaseWidth * b.widthFactor * (0.42 + 0.58 * loadVis)
      );

      if (drawSheen && b.ridgeWeight > 0 && b.load >= 0.32) {
        step.ridgeW[i] = Math.max(0.7, strandBaseWidth * b.widthFactor * 0.34);
        step.shadowAlpha[i] = clamp(
          settings.opacity * 0.042 * b.load * b.ridgeWeight,
          0.008,
          0.048
        );
        step.litAlpha[i] = clamp(
          settings.opacity * 0.065 * b.load * b.ridgeWeight,
          0.01,
          0.072
        );
      } else {
        step.shadowAlpha[i] = 0;
        step.litAlpha[i] = 0;
      }

      // Advance bristle history coordinates
      b.prevX = nextX[i];
      b.prevY = nextY[i];
    }

    oil.prevCenterX = x;
    oil.prevCenterY = y;
    oil.prevRadius = radius;
  }

  /**
   * Flushes all accumulated oil steps for a curve segment inside a single drawAcrossTiles
   * lock & clip per tile, coalescing consecutive compatible steps into continuous polylines.
   */
  private flushOilBatch(stroke: ActiveStrokeState): void {
    const oil = stroke.oilState;
    if (!oil || oil.batchCount <= 0 || oil.batchMinX >= oil.batchMaxX) {
      return;
    }

    const stepCount = oil.batchCount;
    const steps = oil.stepPool;
    const bristles = oil.bristles;
    const bristleCount = bristles.length;
    const hasSheen = oil.batchHasSheen;
    const bounds = {
      minX: oil.batchMinX,
      minY: oil.batchMinY,
      maxX: oil.batchMaxX,
      maxY: oil.batchMaxY,
    };

    this.drawAcrossTiles(
      stroke.layerId,
      bounds,
      stroke.activeHistory,
      null,
      (ctx) => {
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // Layer A: Soft unified creamy paint body (coalesced into polylines)
        let runR = -1;
        let runG = -1;
        let runB = -1;
        let runAlpha = -1;
        let runWidth = -1;
        let pathOpen = false;

        for (let s = 0; s < stepCount; s++) {
          const st = steps[s];
          const canMerge =
            pathOpen &&
            Math.abs(st.avgR - runR) <= 1 &&
            Math.abs(st.avgG - runG) <= 1 &&
            Math.abs(st.avgB - runB) <= 1 &&
            Math.abs(st.bodyAlpha - runAlpha) <= 0.025 &&
            Math.abs(st.bodyWidth - runWidth) <= 0.45;

          if (canMerge) {
            ctx.lineTo(st.cx, st.cy);
          } else {
            if (pathOpen) {
              ctx.stroke();
            }
            runR = st.avgR;
            runG = st.avgG;
            runB = st.avgB;
            runAlpha = st.bodyAlpha;
            runWidth = st.bodyWidth;
            ctx.globalAlpha = runAlpha;
            ctx.strokeStyle = `rgb(${runR},${runG},${runB})`;
            ctx.lineWidth = runWidth;
            ctx.beginPath();
            ctx.moveTo(st.prevCX, st.prevCY);
            ctx.lineTo(st.cx, st.cy);
            pathOpen = true;
          }
        }
        if (pathOpen) {
          ctx.stroke();
        }

        // Layer B: Continuous per-bristle wet color ribbons (coalesced per bristle)
        for (let i = 0; i < bristleCount; i++) {
          runR = -1;
          runG = -1;
          runB = -1;
          runAlpha = -1;
          runWidth = -1;
          pathOpen = false;

          for (let s = 0; s < stepCount; s++) {
            const st = steps[s];
            const r = st.rCol[i];
            const g = st.gCol[i];
            const b = st.bCol[i];
            const a = st.alpha[i];
            const w = st.strandW[i];

            const canMerge =
              pathOpen &&
              Math.abs(r - runR) <= 1 &&
              Math.abs(g - runG) <= 1 &&
              Math.abs(b - runB) <= 1 &&
              Math.abs(a - runAlpha) <= 0.025 &&
              Math.abs(w - runWidth) <= 0.4;

            if (canMerge) {
              ctx.lineTo(st.nextX[i], st.nextY[i]);
            } else {
              if (pathOpen) {
                ctx.stroke();
              }
              runR = r;
              runG = g;
              runB = b;
              runAlpha = a;
              runWidth = w;
              ctx.globalAlpha = runAlpha;
              ctx.strokeStyle = `rgb(${runR},${runG},${runB})`;
              ctx.lineWidth = runWidth;
              ctx.beginPath();
              ctx.moveTo(st.prevX[i], st.prevY[i]);
              ctx.lineTo(st.nextX[i], st.nextY[i]);
              pathOpen = true;
            }
          }
          if (pathOpen) {
            ctx.stroke();
          }
        }

        // Layer C: Whisper-soft directional impasto ridge highlight & trough shadow (only >= ~19px)
        if (hasSheen) {
          // Shadow troughs
          ctx.strokeStyle = 'rgb(14,14,20)';
          for (let i = 0; i < bristleCount; i++) {
            if (bristles[i].ridgeWeight <= 0) continue;
            runAlpha = -1;
            runWidth = -1;
            pathOpen = false;

            for (let s = 0; s < stepCount; s++) {
              const st = steps[s];
              const sa = st.shadowAlpha[i];
              if (sa <= 0) {
                if (pathOpen) {
                  ctx.stroke();
                  pathOpen = false;
                }
                continue;
              }
              const rw = st.ridgeW[i];
              const canMerge =
                pathOpen &&
                Math.abs(sa - runAlpha) <= 0.01 &&
                Math.abs(rw - runWidth) <= 0.35;

              if (canMerge) {
                ctx.lineTo(st.nextX[i] - st.hiDx, st.nextY[i] - st.hiDy);
              } else {
                if (pathOpen) {
                  ctx.stroke();
                }
                runAlpha = sa;
                runWidth = rw;
                ctx.globalAlpha = runAlpha;
                ctx.lineWidth = runWidth;
                ctx.beginPath();
                ctx.moveTo(st.prevX[i] - st.hiDx, st.prevY[i] - st.hiDy);
                ctx.lineTo(st.nextX[i] - st.hiDx, st.nextY[i] - st.hiDy);
                pathOpen = true;
              }
            }
            if (pathOpen) {
              ctx.stroke();
            }
          }

          // Lit paint ridges
          ctx.strokeStyle = 'rgb(255,255,255)';
          for (let i = 0; i < bristleCount; i++) {
            if (bristles[i].ridgeWeight <= 0) continue;
            runAlpha = -1;
            runWidth = -1;
            pathOpen = false;

            for (let s = 0; s < stepCount; s++) {
              const st = steps[s];
              const la = st.litAlpha[i];
              if (la <= 0) {
                if (pathOpen) {
                  ctx.stroke();
                  pathOpen = false;
                }
                continue;
              }
              const rw = st.ridgeW[i];
              const canMerge =
                pathOpen &&
                Math.abs(la - runAlpha) <= 0.012 &&
                Math.abs(rw - runWidth) <= 0.35;

              if (canMerge) {
                ctx.lineTo(st.nextX[i] + st.hiDx, st.nextY[i] + st.hiDy);
              } else {
                if (pathOpen) {
                  ctx.stroke();
                }
                runAlpha = la;
                runWidth = rw;
                ctx.globalAlpha = runAlpha;
                ctx.lineWidth = runWidth;
                ctx.beginPath();
                ctx.moveTo(st.prevX[i] + st.hiDx, st.prevY[i] + st.hiDy);
                ctx.lineTo(st.nextX[i] + st.hiDx, st.nextY[i] + st.hiDy);
                pathOpen = true;
              }
            }
            if (pathOpen) {
              ctx.stroke();
            }
          }
        }
      }
    );
  }

  /**
   * Samples exact color at a world coordinate directly from sparse tiles.
   * - 'all': Composites all visible fixed layers over the board's backgroundColor.
   * - 'active': Samples only the active layer; returns null on transparent pixels.
   */
  public pickColorAt(
    worldPos: Point2D,
    source: EyedropperSource,
    activeLayerId: LayerId,
    layers: LayerConfig[],
    backgroundColor = '#FFFFFF'
  ): string | null {
    if (source === 'active') {
      const activeLayer = layers.find((l) => l.id === activeLayerId);
      if (
        !activeLayer ||
        activeLayer.isFolder ||
        !isLayerEffectivelyVisible(activeLayer, layers) ||
        activeLayer.opacity <= 0
      ) {
        return null;
      }
      const sampled = this.sampleLayerPixel(
        activeLayerId,
        worldPos.x,
        worldPos.y
      );
      if (!sampled || sampled.a === 0) {
        return null;
      }
      return rgbToHex(sampled.r, sampled.g, sampled.b);
    }

    // All visible layers/folders composited accurately over paper background (respects blend modes & clipping)
    const rCtx = getSharedTileReadbackCtx();
    if (!rCtx) {
      return backgroundColor || '#FFFFFF';
    }
    const wx = Math.floor(worldPos.x);
    const wy = Math.floor(worldPos.y);
    const tx = Math.floor(wx / TILE_SIZE);
    const ty = Math.floor(wy / TILE_SIZE);
    const singleTileRange = {minTx: tx, maxTx: tx, minTy: ty, maxTy: ty};

    rCtx.save();
    rCtx.setTransform(1, 0, 0, 1, 0, 0);
    rCtx.globalAlpha = 1;
    rCtx.globalCompositeOperation = 'source-over';
    rCtx.fillStyle = backgroundColor || '#FFFFFF';
    rCtx.fillRect(0, 0, 1, 1);

    const tempPool: HTMLCanvasElement[] = [];
    try {
      this.compositeLayerTree({
        destCtx: rCtx,
        canvasW: 1,
        canvasH: 1,
        layers,
        parentId: '',
        applyTransform: (c) => {
          c.setTransform(1, 0, 0, 1, -wx, -wy);
        },
        renderLayerContent: (c, layer, opacity, compositeOp) => {
          const tileMap = this.layerTiles.get(layer.id);
          if (!tileMap || tileMap.size === 0) return;
          const tile = tileMap.get(tileLocalKey(tx, ty));
          if (!tile) return;
          c.save();
          c.globalAlpha = opacity;
          c.globalCompositeOperation = compositeOp;
          c.drawImage(tile, tx * TILE_SIZE, ty * TILE_SIZE);
          c.restore();
        },
        tileRange: singleTileRange,
        ephemeralPool: tempPool,
      });
    } finally {
      for (const sc of tempPool) {
        releaseCanvasBackingStore(sc);
      }
    }

    const px = rCtx.getImageData(0, 0, 1, 1).data;
    rCtx.restore();
    return rgbToHex(px[0], px[1], px[2]);
  }

  private applyPolygonClip(
    ctx: CanvasRenderingContext2D,
    points: Point2D[]
  ): void {
    if (points.length < 3) return;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) {
      ctx.lineTo(points[i].x, points[i].y);
    }
    ctx.closePath();
    ctx.clip();
  }

  public setSelectionMask(region: SelectionRegion | null): void {
    this.selectionMask = region;
  }

  public hasFloatingTransform(): boolean {
    return this.floatingTransform !== null;
  }

  /**
   * Acquires and reuses an offscreen scratch canvas sized to hold at least
   * reqW x reqH pixels without reallocating every frame. Shrinks back down
   * when drastically oversized to keep mobile GPU memory usage low.
   */
  private acquireStitchCanvas(
    reqW: number,
    reqH: number
  ): HTMLCanvasElement | null {
    const safeW = Math.max(1, Math.ceil(reqW));
    const safeH = Math.max(1, Math.ceil(reqH));
    if (!this.stitchCanvas) {
      this.stitchCanvas = document.createElement('canvas');
      this.stitchCanvas.width = safeW;
      this.stitchCanvas.height = safeH;
      return this.stitchCanvas;
    }

    const curW = this.stitchCanvas.width;
    const curH = this.stitchCanvas.height;
    const needsGrow = curW < safeW || curH < safeH;
    const drasticallyOversized =
      (curW > 1536 && curW > safeW * 2.5) ||
      (curH > 1536 && curH > safeH * 2.5);

    if (needsGrow || drasticallyOversized) {
      this.stitchCanvas.width = safeW;
      this.stitchCanvas.height = safeH;
    }
    return this.stitchCanvas;
  }

  /**
   * Composites all visible tiles of a tile map onto `ctx` without 512px
   * tile-boundary seams or semi-transparent double-blending.
   *
   * - 0 visible tiles: no-op
   * - 1 visible tile: fast direct draw
   * - 2+ visible tiles: stitches tiles at exact integer grid coordinates
   *   (zero rotation, zero subpixel offset, power-of-2 integer tile step)
   *   onto a reusable scratch canvas, then blits once under the active
   *   camera/scale/rotation/opacity transform.
   */
  private drawTileMapSeamless(
    ctx: CanvasRenderingContext2D,
    tileMap: Map<string, HTMLCanvasElement> | null | undefined,
    range: {minTx: number; maxTx: number; minTy: number; maxTy: number},
    options?: {
      maxStitchDim?: number;
      desiredScreenScale?: number;
    }
  ): void {
    if (!tileMap || tileMap.size === 0) return;

    const {minTx, maxTx, minTy, maxTy} = range;
    if (minTx > maxTx || minTy > maxTy) return;

    const visibleTiles: Array<{tx: number; ty: number; tile: HTMLCanvasElement}> =
      [];
    let usedMinTx = Infinity;
    let usedMaxTx = -Infinity;
    let usedMinTy = Infinity;
    let usedMaxTy = -Infinity;

    const rangeCells = (maxTx - minTx + 1) * (maxTy - minTy + 1);
    if (tileMap.size <= rangeCells) {
      for (const [key, tile] of tileMap.entries()) {
        const {tx, ty} = parseTileLocalKey(key);
        if (tx < minTx || tx > maxTx || ty < minTy || ty > maxTy) continue;
        visibleTiles.push({tx, ty, tile});
        if (tx < usedMinTx) usedMinTx = tx;
        if (tx > usedMaxTx) usedMaxTx = tx;
        if (ty < usedMinTy) usedMinTy = ty;
        if (ty > usedMaxTy) usedMaxTy = ty;
      }
    } else {
      for (let ty = minTy; ty <= maxTy; ty++) {
        for (let tx = minTx; tx <= maxTx; tx++) {
          const tile = tileMap.get(tileLocalKey(tx, ty));
          if (!tile) continue;
          visibleTiles.push({tx, ty, tile});
          if (tx < usedMinTx) usedMinTx = tx;
          if (tx > usedMaxTx) usedMaxTx = tx;
          if (ty < usedMinTy) usedMinTy = ty;
          if (ty > usedMaxTy) usedMaxTy = ty;
        }
      }
    }

    if (visibleTiles.length === 0) return;

    // Fast path: a single visible tile has no internal seams
    if (visibleTiles.length === 1) {
      const only = visibleTiles[0];
      ctx.drawImage(only.tile, only.tx * TILE_SIZE, only.ty * TILE_SIZE);
      return;
    }

    const cols = usedMaxTx - usedMinTx + 1;
    const rows = usedMaxTy - usedMinTy + 1;
    const maxStitchDim = options?.maxStitchDim ?? 2560;
    const desiredScreenScale = options?.desiredScreenScale;

    // Pick exact power-of-2 integer divisor (1, 2, 4, 8, 16, 32) so tileStep is
    // always an integer (512, 256, 128, 64, 32, 16) with zero subpixel gaps.
    let div = 1;
    while (
      div < 32 &&
      (cols * (TILE_SIZE / div) > maxStitchDim ||
        rows * (TILE_SIZE / div) > maxStitchDim)
    ) {
      div *= 2;
    }

    if (desiredScreenScale && desiredScreenScale > 0) {
      while (
        div < 16 &&
        1 / (div * 2) >= desiredScreenScale * 1.15 &&
        TILE_SIZE / (div * 2) >= 32
      ) {
        div *= 2;
      }
    }

    const tileStep = TILE_SIZE / div;
    const stitchW = cols * tileStep;
    const stitchH = rows * tileStep;
    const stitchCanvas = this.acquireStitchCanvas(stitchW, stitchH);
    const stitchCtx = stitchCanvas?.getContext('2d');

    if (!stitchCanvas || !stitchCtx) {
      // Safe fallback if offscreen context is unavailable
      for (const item of visibleTiles) {
        ctx.drawImage(item.tile, item.tx * TILE_SIZE, item.ty * TILE_SIZE);
      }
      return;
    }

    stitchCtx.setTransform(1, 0, 0, 1, 0, 0);
    stitchCtx.globalAlpha = 1;
    stitchCtx.globalCompositeOperation = 'source-over';
    // Clear full backing buffer so pooled areas outside stitchW x stitchH never bleed
    stitchCtx.clearRect(0, 0, stitchCanvas.width, stitchCanvas.height);

    if (div === 1) {
      stitchCtx.imageSmoothingEnabled = false;
      for (const item of visibleTiles) {
        const dx = (item.tx - usedMinTx) * TILE_SIZE;
        const dy = (item.ty - usedMinTy) * TILE_SIZE;
        stitchCtx.drawImage(item.tile, dx, dy);
      }
    } else {
      stitchCtx.imageSmoothingEnabled = true;
      stitchCtx.imageSmoothingQuality = 'medium';
      for (const item of visibleTiles) {
        const dx = (item.tx - usedMinTx) * tileStep;
        const dy = (item.ty - usedMinTy) * tileStep;
        stitchCtx.drawImage(
          item.tile,
          0,
          0,
          TILE_SIZE,
          TILE_SIZE,
          dx,
          dy,
          tileStep,
          tileStep
        );
      }
    }

    ctx.drawImage(
      stitchCanvas,
      0,
      0,
      stitchW,
      stitchH,
      usedMinTx * TILE_SIZE,
      usedMinTy * TILE_SIZE,
      cols * TILE_SIZE,
      rows * TILE_SIZE
    );
  }

  private drawAcrossTiles(
    layerId: LayerId,
    bounds: {minX: number; minY: number; maxX: number; maxY: number},
    historyEntry: HistoryEntry | null,
    targetMap: Map<string, HTMLCanvasElement> | null,
    drawFn: (ctx: CanvasRenderingContext2D, tileBounds: WorldBounds) => void,
    ignoreSelectionMask = false,
    respectAlphaLock = true
  ): void {
    const activeMask = ignoreSelectionMask ? null : this.selectionMask;
    if (activeMask && !boundsIntersect(bounds, activeMask.bounds)) {
      return;
    }

    const page = this.pageBounds;
    let clampedMinX = bounds.minX;
    let clampedMinY = bounds.minY;
    let clampedMaxX = bounds.maxX;
    let clampedMaxY = bounds.maxY;
    if (page) {
      clampedMinX = Math.max(0, clampedMinX);
      clampedMinY = Math.max(0, clampedMinY);
      clampedMaxX = Math.min(page.width, clampedMaxX);
      clampedMaxY = Math.min(page.height, clampedMaxY);
      if (clampedMaxX <= clampedMinX || clampedMaxY <= clampedMinY) {
        return;
      }
    }

    const applyAlphaLock =
      !targetMap && respectAlphaLock && this.alphaLockedLayerIds.has(layerId);
    const existingLayerMap = applyAlphaLock
      ? this.layerTiles.get(layerId) ?? null
      : null;
    if (applyAlphaLock && (!existingLayerMap || existingLayerMap.size === 0)) {
      return;
    }

    const minTx = Math.floor(clampedMinX / TILE_SIZE);
    const maxTx = Math.floor(Math.max(clampedMinX, clampedMaxX - 0.001) / TILE_SIZE);
    const minTy = Math.floor(clampedMinY / TILE_SIZE);
    const maxTy = Math.floor(Math.max(clampedMinY, clampedMaxY - 0.001) / TILE_SIZE);

    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const tileBounds: WorldBounds = {
          minX: tx * TILE_SIZE,
          minY: ty * TILE_SIZE,
          maxX: (tx + 1) * TILE_SIZE,
          maxY: (ty + 1) * TILE_SIZE,
        };
        if (activeMask && !boundsIntersect(tileBounds, activeMask.bounds)) {
          continue;
        }

        let tile: HTMLCanvasElement;
        if (targetMap) {
          const k = tileLocalKey(tx, ty);
          let existing = targetMap.get(k);
          if (!existing) {
            existing = createTileCanvas();
            targetMap.set(k, existing);
          }
          tile = existing;
        } else {
          if (applyAlphaLock && !existingLayerMap?.has(tileLocalKey(tx, ty))) {
            // Transparent tile cannot receive pixels when alphaLock is active
            continue;
          }
          if (historyEntry) {
            this.snapshotTileForHistory(historyEntry, layerId, tx, ty);
          }
          tile = this.getOrCreateTile(layerId, tx, ty);
        }

        const ctx = tile.getContext('2d');
        if (!ctx) continue;

        ctx.save();
        ctx.translate(-tx * TILE_SIZE, -ty * TILE_SIZE);
        if (page) {
          ctx.beginPath();
          ctx.rect(0, 0, page.width, page.height);
          ctx.clip();
        }
        if (activeMask) {
          this.applyPolygonClip(ctx, activeMask.worldPoints);
        }
        if (applyAlphaLock) {
          ctx.globalCompositeOperation = 'source-atop';
        }
        drawFn(ctx, tileBounds);
        ctx.restore();

        if (!targetMap) {
          if (
            (this.activeStroke && this.activeStroke.layerId === layerId) ||
            this.flushingStrokeLayerId === layerId
          ) {
            this.activeStrokeDirtyTileKeys.add(tileLocalKey(tx, ty));
          } else if (this.strokeCompositeCache) {
            // Non-stroke mutation (fill, gradient, paste, transform commit, etc.)
            this.invalidateCompositeCache();
          }
        }
      }
    }
  }

  private computeStartTaperFactor(
    settings: BrushSettings,
    totalDist: number
  ): number {
    if (!settings.taperEnabled || settings.taperStrength <= 0.01) return 1;
    // Saturate taper ramp length at larger brush sizes so 20..500px strokes reach
    // their full configured width rapidly instead of staying pinched for hundreds of px.
    const rawLen = settings.size * (1.35 + settings.taperStrength * 2.8);
    const maxTaperLen =
      28 +
      Math.sqrt(Math.max(1, settings.size)) *
        (7 + settings.taperStrength * 11);
    const taperLen = Math.max(6, Math.min(rawLen, maxTaperLen));
    if (totalDist >= taperLen) return 1;
    const p = clamp(totalDist / taperLen, 0, 1);
    const smooth = p * p * (3 - 2 * p);
    const minTip = Math.max(0.16, 1 - 0.82 * settings.taperStrength);
    return minTip + (1 - minTip) * smooth;
  }

  private createAndTouchStrokeBranch(
    layerId: LayerId,
    tool: ToolType,
    settings: BrushSettings,
    worldPos: Point2D,
    rawInputPressure: number,
    curvedPressure: number,
    initialTaper: number,
    initialRadius: number,
    initialDynamics: {sizeFactor: number; opacityFactor: number},
    globalPressure: GlobalPressureSettings,
    hasRealPressure: boolean,
    zoom: number,
    now: number,
    initTilt: StylusTiltInput,
    customStamp: ActiveStrokeState['customStamp'],
    sharedHistory: HistoryEntry,
    sharedOilSampleCache: Map<string, Uint8ClampedArray | null> | null,
    sharedWatercolorTiles: Map<string, HTMLCanvasElement> | null,
    sharedInkBufferTiles: Map<string, HTMLCanvasElement> | null,
    sharedAirbrushCoverageTiles: Map<string, AirbrushCoverageTile> | null,
    sharedAirbrushPreviewTiles: Map<string, HTMLCanvasElement> | null
  ): ActiveStrokeState {
    const oilInitialRadius = Math.max(1.1, initialRadius);
    const oilState =
      !customStamp && tool === 'oil'
        ? this.createOilStrokeState(
            layerId,
            settings,
            worldPos,
            oilInitialRadius,
            sharedOilSampleCache,
            sharedHistory
          )
        : null;

    const branch: ActiveStrokeState = {
      layerId,
      tool,
      settings: {...settings},
      globalPressure,
      hasRealPressure,
      zoom,
      stabilizer: new OneEuroPointFilter(
        worldPos,
        now,
        settings.smoothing,
        globalPressure.responsePriority
      ),
      lastRawWorld: {...worldPos},
      predictedPoints: [],
      lastWorld: {...worldPos},
      lastMid: {...worldPos},
      lastDrawnPoint: {...worldPos},
      lastDrawnRadius: initialRadius,
      lastDrawnOpacityFactor: initialDynamics.opacityFactor,
      lastDrawnPencilPreviewAlpha: clamp(
        settings.opacity * initialDynamics.opacityFactor * 0.45,
        0.04,
        0.55
      ),
      lastDirection: {x: 1, y: 0},
      lastSpeedScreenPxPerSec: 0,
      rawSmoothedPressure: rawInputPressure,
      lastPressure: curvedPressure,
      lastTiltAmount: initTilt.hasTilt ? initTilt.tiltAmount : 0,
      lastTiltAzimuth: initTilt.hasTilt ? initTilt.azimuthRad : 0,
      hasTilt: initTilt.hasTilt,
      lastTimestamp: now,
      totalDist: 0,
      residualDist: 0,
      hasMoved: false,
      airbrushDabCount: 0,
      oilState,
      oilSampleCache: sharedOilSampleCache,
      watercolorTiles: sharedWatercolorTiles,
      inkBufferTiles: sharedInkBufferTiles,
      airbrushCoverageTiles: sharedAirbrushCoverageTiles,
      airbrushPreviewTiles: sharedAirbrushPreviewTiles,
      customStamp,
      activeHistory: sharedHistory,
    };

    // Render initial contact dab
    if (customStamp) {
      const initStep = Math.max(
        0.65,
        initialRadius * 2 * customStamp.stamp.spacing
      );
      const initDabs = computeStampDabsForStep({
        x: worldPos.x,
        y: worldPos.y,
        baseRadius: initialRadius,
        stepDist: initStep,
        curvedPressure,
        hasRealPressure,
        pressureEnabled: settings.pressureEnabled,
        pressureOpacityEnabled: settings.pressureOpacityEnabled,
        pressureMinOpacity: settings.pressureMinOpacity,
        toolOpacity: settings.opacity,
        taperFactor: initialTaper,
        taperEnabled: settings.taperEnabled,
        strokeAngle: 0,
        tiltAmount: branch.lastTiltAmount,
        tiltAzimuth: branch.lastTiltAzimuth,
        stamp: customStamp.stamp,
      });
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const d of initDabs) {
        const r = Math.hypot(d.radiusX, d.radiusY) + 2;
        if (d.x - r < minX) minX = d.x - r;
        if (d.y - r < minY) minY = d.y - r;
        if (d.x + r > maxX) maxX = d.x + r;
        if (d.y + r > maxY) maxY = d.y + r;
      }
      if (minX < maxX) {
        this.drawAcrossTiles(
          layerId,
          {minX, minY, maxX, maxY},
          branch.activeHistory,
          null,
          (ctx) => {
            this.stampRenderer.renderDabBatch(
              ctx,
              {
                brushId: customStamp.brushId,
                color: settings.color,
                isEraser: customStamp.isEraser,
                stamp: customStamp.stamp,
                assets: customStamp.assets,
              },
              initDabs
            );
          }
        );
      }
    } else if (tool === 'oil') {
      this.renderOilInitialTouch(
        branch,
        worldPos.x,
        worldPos.y,
        oilInitialRadius
      );
    } else if (tool === 'pen' && settings.penVariant === 'pencil') {
      const dab = computePencilDabSample({
        x: worldPos.x,
        y: worldPos.y,
        baseRadius: initialRadius,
        stepDist: Math.max(0.6, initialRadius * 0.72),
        curvedPressure,
        hasRealPressure,
        pressureEnabled: settings.pressureEnabled,
        pressureOpacityEnabled: settings.pressureOpacityEnabled,
        pressureMinOpacity: settings.pressureMinOpacity,
        toolOpacity: settings.opacity,
        taperFactor: initialTaper,
        taperEnabled: settings.taperEnabled,
        hardness: settings.pencilHardness,
        grainStrength: settings.pencilGrain,
        tiltEnabled: settings.pencilTiltEnabled,
        tiltAmount: branch.lastTiltAmount,
        azimuthRad: branch.lastTiltAzimuth,
        strokeAngle: 0,
      });
      branch.lastDrawnPencilPreviewAlpha = clamp(
        dab.dabAlpha * 1.6,
        0.04,
        0.52
      );
      const pad = Math.max(dab.majorR, dab.minorR) + 2;
      this.drawAcrossTiles(
        layerId,
        {
          minX: worldPos.x - pad,
          minY: worldPos.y - pad,
          maxX: worldPos.x + pad,
          maxY: worldPos.y + pad,
        },
        branch.activeHistory,
        null,
        (ctx, tileBounds) => {
          this.pencilRenderer.renderDabBatch(
            ctx,
            settings.color,
            settings.pencilGrain,
            [dab],
            tileBounds
          );
        }
      );
    } else {
      this.stampDab(
        branch,
        worldPos.x,
        worldPos.y,
        curvedPressure,
        0,
        initialTaper,
        true
      );
    }

    return branch;
  }

  public beginStroke(
    layerId: LayerId,
    tool: ToolType,
    settings: BrushSettings,
    worldPos: Point2D,
    pressure: number,
    options?: {
      globalPressure?: GlobalPressureSettings;
      hasRealPressure?: boolean;
      zoom?: number;
      timestamp?: number;
      tilt?: StylusTiltInput;
      customBrush?: {
        brush: CustomBrushRecord;
        assets: CustomBrushRuntimeAssets;
      } | null;
      symmetryTransforms?: readonly SymmetryTransform[];
    }
  ): void {
    if (this.activeStroke) {
      this.endStroke();
    }
    if (this.persistTimer !== null) {
      window.clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    if (
      this.strokeCompositeCache &&
      this.strokeCompositeCache.activeLayerId !== layerId
    ) {
      this.invalidateCompositeCache();
    }

    const globalPressure =
      options?.globalPressure ?? createDefaultGlobalPressureSettings();
    const hasRealPressure = options?.hasRealPressure ?? false;
    const zoom = Math.max(0.1, options?.zoom ?? 1);
    const now = options?.timestamp ?? performance.now();
    const initTilt = options?.tilt ?? ZERO_STYLUS_TILT;

    const rawInputPressure = hasRealPressure
      ? clamp(pressure > 0 ? pressure : 0.22, 0.015, 1)
      : 0.72;
    const curvedPressure = hasRealPressure
      ? evaluatePressureFromSettings(rawInputPressure, globalPressure)
      : 0.72;

    const initialTaper =
      settings.taperEnabled && settings.taperStrength > 0.01
        ? Math.max(0.28, 1 - 0.62 * settings.taperStrength)
        : 1;

    const initialDynamics = computeStrokeDynamicsFactors({
      curvedPressure,
      hasRealPressure,
      pressureEnabled: settings.pressureEnabled,
      pressureSizeEnabled: settings.pressureSizeEnabled,
      pressureMinSize: settings.pressureMinSize,
      pressureOpacityEnabled: settings.pressureOpacityEnabled,
      pressureMinOpacity: settings.pressureMinOpacity,
      taperFactor: initialTaper,
      taperEnabled: settings.taperEnabled,
    });

    const initialRadius = Math.max(
      0.35,
      settings.size * 0.5 * initialDynamics.sizeFactor
    );

    const customBrushOpt = options?.customBrush ?? null;
    const customStamp =
      customBrushOpt && usesCustomStampEngine(customBrushOpt.brush)
        ? {
            brushId: customBrushOpt.brush.id,
            isEraser:
              tool === 'eraser' || customBrushOpt.brush.engineKind === 'eraser',
            stamp: {...customBrushOpt.brush.stamp},
            assets: customBrushOpt.assets,
          }
        : null;

    const useInkBuffer =
      !customStamp &&
      tool === 'pen' &&
      settings.penVariant === 'ink' &&
      settings.opacity < 0.995;
    const useAirbrushCoverageBuffer =
      !customStamp && tool === 'spray' && settings.airbrushMode !== 'blur';

    const sharedHistory: HistoryEntry = {tiles: new Map()};
    const sharedOilSampleCache =
      !customStamp && tool === 'oil'
        ? new Map<string, Uint8ClampedArray | null>()
        : null;
    const sharedWatercolorTiles =
      !customStamp && tool === 'watercolor'
        ? new Map<string, HTMLCanvasElement>()
        : null;
    const sharedInkBufferTiles = useInkBuffer
      ? new Map<string, HTMLCanvasElement>()
      : null;
    const sharedAirbrushCoverageTiles = useAirbrushCoverageBuffer
      ? new Map<string, AirbrushCoverageTile>()
      : null;
    const sharedAirbrushPreviewTiles = useAirbrushCoverageBuffer
      ? new Map<string, HTMLCanvasElement>()
      : null;

    this.activeStroke = this.createAndTouchStrokeBranch(
      layerId,
      tool,
      settings,
      worldPos,
      rawInputPressure,
      curvedPressure,
      initialTaper,
      initialRadius,
      initialDynamics,
      globalPressure,
      hasRealPressure,
      zoom,
      now,
      initTilt,
      customStamp,
      sharedHistory,
      sharedOilSampleCache,
      sharedWatercolorTiles,
      sharedInkBufferTiles,
      sharedAirbrushCoverageTiles,
      sharedAirbrushPreviewTiles
    );

    const symList = options?.symmetryTransforms ?? [];
    this.activeMirrorStrokes = symList.map((transform) => {
      const mirroredPos = applySymmetryToPoint(worldPos, transform);
      const mirroredTilt = applySymmetryToTilt(initTilt, transform);
      const branch = this.createAndTouchStrokeBranch(
        layerId,
        tool,
        settings,
        mirroredPos,
        rawInputPressure,
        curvedPressure,
        initialTaper,
        initialRadius,
        initialDynamics,
        globalPressure,
        hasRealPressure,
        zoom,
        now,
        mirroredTilt,
        customStamp,
        sharedHistory,
        sharedOilSampleCache,
        sharedWatercolorTiles,
        sharedInkBufferTiles,
        sharedAirbrushCoverageTiles,
        sharedAirbrushPreviewTiles
      );
      return {stroke: branch, transform};
    });
  }

  /**
   * Accumulates a batch of airbrush dabs into the stroke's 32-bit Float32Array
   * coverage tiles and updates their single-color RGBA preview canvases.
   */
  private accumulateAirbrushBatch(
    stroke: ActiveStrokeState,
    bounds: {minX: number; minY: number; maxX: number; maxY: number},
    dabs: readonly AirbrushDabSample[]
  ): void {
    const covMap = stroke.airbrushCoverageTiles;
    const previewMap = stroke.airbrushPreviewTiles;
    if (!covMap || !previewMap || dabs.length === 0) return;

    const activeMask = this.selectionMask;
    if (activeMask && !boundsIntersect(bounds, activeMask.bounds)) {
      return;
    }

    const page = this.pageBounds;
    let clampedMinX = bounds.minX;
    let clampedMinY = bounds.minY;
    let clampedMaxX = bounds.maxX;
    let clampedMaxY = bounds.maxY;
    if (page) {
      clampedMinX = Math.max(0, clampedMinX);
      clampedMinY = Math.max(0, clampedMinY);
      clampedMaxX = Math.min(page.width, clampedMaxX);
      clampedMaxY = Math.min(page.height, clampedMaxY);
      if (clampedMaxX <= clampedMinX || clampedMaxY <= clampedMinY) {
        return;
      }
    }

    const minTx = Math.floor(clampedMinX / TILE_SIZE);
    const maxTx = Math.floor(
      Math.max(clampedMinX, clampedMaxX - 0.001) / TILE_SIZE
    );
    const minTy = Math.floor(clampedMinY / TILE_SIZE);
    const maxTy = Math.floor(
      Math.max(clampedMinY, clampedMaxY - 0.001) / TILE_SIZE
    );

    const applyAlphaLock = this.alphaLockedLayerIds.has(stroke.layerId);
    const existingLayerMap = applyAlphaLock
      ? this.layerTiles.get(stroke.layerId) ?? null
      : null;
    if (applyAlphaLock && (!existingLayerMap || existingLayerMap.size === 0)) {
      return;
    }

    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const tileBounds: WorldBounds = {
          minX: tx * TILE_SIZE,
          minY: ty * TILE_SIZE,
          maxX: (tx + 1) * TILE_SIZE,
          maxY: (ty + 1) * TILE_SIZE,
        };
        if (activeMask && !boundsIntersect(tileBounds, activeMask.bounds)) {
          continue;
        }
        const lKey = tileLocalKey(tx, ty);
        if (applyAlphaLock && !existingLayerMap?.has(lKey)) {
          continue;
        }
        let tile = covMap.get(lKey);
        if (!tile) {
          const canvas = createTileCanvas();
          const ctx = canvas.getContext('2d');
          tile = {
            tx,
            ty,
            coverage: new Float32Array(TILE_SIZE * TILE_SIZE),
            canvas,
            ctx,
            imageData: null,
          };
          covMap.set(lKey, tile);
          previewMap.set(lKey, canvas);
        }
        accumulateAirbrushDabsIntoTile(
          tile,
          TILE_SIZE,
          stroke.settings.color,
          stroke.settings.airbrushHardness,
          stroke.settings.airbrushGrain,
          dabs
        );
      }
    }
  }

  private renderQuadraticStrokeSegment(
    stroke: ActiveStrokeState,
    p0: Point2D,
    p1: Point2D,
    p2: Point2D,
    startPressure: number,
    endPressure: number,
    startTiltAmount: number,
    endTiltAmount: number,
    startTiltAzimuth: number,
    endTiltAzimuth: number,
    endTaperMultiplierStart = 1,
    endTaperMultiplierEnd = 1
  ): void {
    // Accurate 4-chord arc length estimate for the quadratic Bezier curve
    let curveLen = 0;
    let prevX = p0.x;
    let prevY = p0.y;
    const probeSamples = 4;
    for (let k = 1; k <= probeSamples; k++) {
      const t = k / probeSamples;
      const omt = 1 - t;
      const qx = omt * omt * p0.x + 2 * omt * t * p1.x + t * t * p2.x;
      const qy = omt * omt * p0.y + 2 * omt * t * p1.y + t * t * p2.y;
      curveLen += Math.hypot(qx - prevX, qy - prevY);
      prevX = qx;
      prevY = qy;
    }

    const minSeg =
      stroke.zoom < 1
        ? Math.min(0.65, 0.22 / Math.max(0.1, stroke.zoom))
        : Math.min(0.22, 0.3 / Math.max(1, stroke.zoom));
    if (curveLen < minSeg) return;

    const baseRadius = Math.max(0.5, stroke.settings.size * 0.5);
    const zoomInv = 1 / Math.max(1, stroke.zoom);
    // When zoomed out on high-DPI pages (e.g. 350dpi full-page fit at zoom ~0.25-0.45),
    // gently adapt spacing to screen pixel density while preserving seamless overlap at 100% zoom.
    const zoomOutBoost =
      stroke.zoom < 1 ? clamp(1 / Math.max(0.15, stroke.zoom), 1, 3.0) : 1;
    const zoomOutSoftBoost =
      stroke.zoom < 1 ? clamp(1 / Math.sqrt(Math.max(0.15, stroke.zoom)), 1, 1.65) : 1;
    let stepDist = clamp(baseRadius * 0.24 * zoomOutSoftBoost, 0.34 * zoomInv, 2.6 * zoomOutSoftBoost);
    const customStamp = stroke.customStamp;
    if (customStamp) {
      stepDist = clamp(
        baseRadius * 2 * customStamp.stamp.spacing,
        Math.max(0.42 * zoomInv, 0.45),
        Math.max(4.5, baseRadius * 6)
      );
    } else if (stroke.tool === 'pen' && stroke.settings.penVariant === 'pencil') {
      // Calibrated pencil spacing (~3.5-5x overlap) so flow-compensated alpha never quantizes out.
      // For thin pencils (<=10px, baseRadius<=5px), use a slightly higher spacing ratio/floor
      // to cut coreMask draw volume by ~25-40% while keeping seamless flow-compensated graphite.
      // At zoom < 1, widen gently up to ~0.56*r (still >= 3.5x diameter overlap, zero beading at 100%).
      const tiltBoost =
        stroke.settings.pencilTiltEnabled &&
        Math.max(startTiltAmount, endTiltAmount) > 0.05
          ? 1 + Math.max(startTiltAmount, endTiltAmount) * 0.35
          : 1;
      const basePencilRatio = baseRadius <= 5 ? 0.42 : 0.34;
      const pencilRatio = basePencilRatio * zoomOutSoftBoost;
      const thinFloor = baseRadius <= 5 ? 0.56 : 0.48;
      const pencilMin =
        stroke.zoom < 1
          ? Math.min(Math.max(thinFloor, baseRadius * 0.62), thinFloor * zoomOutSoftBoost)
          : Math.max(thinFloor * zoomInv, baseRadius <= 5 ? 0.38 : 0);
      stepDist = clamp(
        baseRadius * pencilRatio * tiltBoost,
        pencilMin,
        Math.max(3.8 * zoomOutSoftBoost, baseRadius * 0.28)
      );
    } else if (stroke.tool === 'pen' && stroke.settings.penVariant === 'ink') {
      // Variable-width capsules form a continuous solid hull (zero gaps at any zoom),
      // so zoomed-out and large brushes can use wider chord steps with identical visual smoothness.
      stepDist = clamp(
        baseRadius * 0.28 * Math.min(zoomOutBoost, 2.2),
        0.35 * zoomInv * zoomOutBoost,
        Math.max(2.8 * zoomOutBoost, baseRadius * 0.24)
      );
    } else if (stroke.tool === 'eraser') {
      stepDist = clamp(
        baseRadius * 0.28 * Math.min(zoomOutBoost, 2.2),
        0.45 * zoomInv * zoomOutBoost,
        Math.max(3.2 * zoomOutBoost, baseRadius * 0.26)
      );
    } else if (stroke.tool === 'watercolor') {
      stepDist = Math.max(
        1.0 * zoomOutSoftBoost,
        baseRadius * Math.min(0.44, 0.26 * zoomOutSoftBoost)
      );
    } else if (stroke.tool === 'oil') {
      // Oil renders continuous polylines rather than discrete stamps, so <=20px fine brushes
      // can safely use a 2.2px chord floor without gaps while nearly halving per-segment work.
      stepDist = clamp(
        baseRadius * Math.min(0.48, 0.32 * zoomOutSoftBoost),
        2.2 * zoomOutSoftBoost,
        Math.max(5.5 * zoomOutSoftBoost, baseRadius * 0.28)
      );
    } else if (stroke.tool === 'spray') {
      const baseAirStep =
        stroke.settings.airbrushMode === 'blur'
          ? computeAirbrushBlurStepDist(baseRadius)
          : computeAirbrushPaintStepDist(baseRadius);
      stepDist = Math.min(
        Math.max(baseAirStep, baseRadius * 0.55),
        baseAirStep * zoomOutSoftBoost
      );
    }

    // Carry over arc-length residual so spacing stays mathematically uniform across pointer intervals
    let distCursor = stepDist - stroke.residualDist;
    if (distCursor < 0) distCursor = 0;

    const isCustomStamp = customStamp !== null;
    const isPencil =
      !isCustomStamp &&
      stroke.tool === 'pen' &&
      stroke.settings.penVariant === 'pencil';
    const isAirbrushPaint =
      !isCustomStamp &&
      stroke.tool === 'spray' &&
      stroke.settings.airbrushMode !== 'blur';
    const isInk =
      !isCustomStamp &&
      stroke.tool === 'pen' &&
      stroke.settings.penVariant === 'ink';
    const isEraser = !isCustomStamp && stroke.tool === 'eraser';
    const isOil = !isCustomStamp && stroke.tool === 'oil' && stroke.oilState !== null;

    if (isOil && stroke.oilState) {
      stroke.oilState.batchCount = 0;
      stroke.oilState.batchHasSheen = false;
      stroke.oilState.batchMinX = Infinity;
      stroke.oilState.batchMinY = Infinity;
      stroke.oilState.batchMaxX = -Infinity;
      stroke.oilState.batchMaxY = -Infinity;
    }

    const stampBatch: StampDabSample[] | null = isCustomStamp ? [] : null;
    const pencilBatch: PencilDabSample[] | null = isPencil ? [] : null;
    const airbrushBatch: AirbrushDabSample[] | null = isAirbrushPaint
      ? []
      : null;
    const capsuleBatch: Array<{
      x0: number;
      y0: number;
      r0: number;
      x1: number;
      y1: number;
      r1: number;
      alpha: number;
    }> | null = isInk || isEraser ? [] : null;

    let batchMinX = Infinity;
    let batchMinY = Infinity;
    let batchMaxX = -Infinity;
    let batchMaxY = -Infinity;

    const azDelta = shortestAngleDelta(startTiltAzimuth, endTiltAzimuth);

    let sampled = false;
    while (distCursor <= curveLen) {
      const t = clamp(distCursor / curveLen, 0, 1);
      const omt = 1 - t;
      const x = omt * omt * p0.x + 2 * omt * t * p1.x + t * t * p2.x;
      const y = omt * omt * p0.y + 2 * omt * t * p1.y + t * t * p2.y;

      const interpPressure =
        startPressure + (endPressure - startPressure) * t;
      const interpTilt =
        startTiltAmount + (endTiltAmount - startTiltAmount) * t;
      const interpAzimuth = startTiltAzimuth + azDelta * t;

      const ddx = x - stroke.lastDrawnPoint.x;
      const ddy = y - stroke.lastDrawnPoint.y;
      const hop = Math.hypot(ddx, ddy);
      if (hop > 0.01) {
        stroke.totalDist += hop;
        stroke.lastDirection = {x: ddx / hop, y: ddy / hop};
      }

      const startTaper = this.computeStartTaperFactor(
        stroke.settings,
        stroke.totalDist
      );
      const endTaper =
        endTaperMultiplierStart +
        (endTaperMultiplierEnd - endTaperMultiplierStart) * t;
      const combinedTaper = startTaper * endTaper;
      const angle = Math.atan2(stroke.lastDirection.y, stroke.lastDirection.x);

      if (stampBatch && customStamp) {
        const {sizeFactor, opacityFactor} = computeStrokeDynamicsFactors({
          curvedPressure: interpPressure,
          hasRealPressure: stroke.hasRealPressure,
          pressureEnabled: stroke.settings.pressureEnabled,
          pressureSizeEnabled: stroke.settings.pressureSizeEnabled,
          pressureMinSize: stroke.settings.pressureMinSize,
          pressureOpacityEnabled: stroke.settings.pressureOpacityEnabled,
          pressureMinOpacity: stroke.settings.pressureMinOpacity,
          taperFactor: combinedTaper,
          taperEnabled: stroke.settings.taperEnabled,
        });
        const radius = Math.max(0.4, stroke.settings.size * 0.5 * sizeFactor);
        const stepDabs = computeStampDabsForStep({
          x,
          y,
          baseRadius: radius,
          stepDist,
          curvedPressure: interpPressure,
          hasRealPressure: stroke.hasRealPressure,
          pressureEnabled: stroke.settings.pressureEnabled,
          pressureOpacityEnabled: stroke.settings.pressureOpacityEnabled,
          pressureMinOpacity: stroke.settings.pressureMinOpacity,
          toolOpacity: stroke.settings.opacity,
          taperFactor: combinedTaper,
          taperEnabled: stroke.settings.taperEnabled,
          strokeAngle: angle,
          tiltAmount: interpTilt,
          tiltAzimuth: interpAzimuth,
          stamp: customStamp.stamp,
        });
        for (let k = 0; k < stepDabs.length; k++) {
          const d = stepDabs[k];
          stampBatch.push(d);
          const pad = Math.hypot(d.radiusX, d.radiusY) + 2;
          if (d.x - pad < batchMinX) batchMinX = d.x - pad;
          if (d.y - pad < batchMinY) batchMinY = d.y - pad;
          if (d.x + pad > batchMaxX) batchMaxX = d.x + pad;
          if (d.y + pad > batchMaxY) batchMaxY = d.y + pad;
        }
        stroke.lastDrawnPoint = {x, y};
        stroke.lastDrawnRadius = radius;
        stroke.lastDrawnOpacityFactor = opacityFactor;
      } else if (pencilBatch) {
        const {sizeFactor, opacityFactor} = computeStrokeDynamicsFactors({
          curvedPressure: interpPressure,
          hasRealPressure: stroke.hasRealPressure,
          pressureEnabled: stroke.settings.pressureEnabled,
          pressureSizeEnabled: stroke.settings.pressureSizeEnabled,
          pressureMinSize: stroke.settings.pressureMinSize,
          pressureOpacityEnabled: stroke.settings.pressureOpacityEnabled,
          pressureMinOpacity: stroke.settings.pressureMinOpacity,
          taperFactor: combinedTaper,
          taperEnabled: stroke.settings.taperEnabled,
        });
        const radius = Math.max(0.35, stroke.settings.size * 0.5 * sizeFactor);
        const dab = computePencilDabSample({
          x,
          y,
          baseRadius: radius,
          stepDist,
          curvedPressure: interpPressure,
          hasRealPressure: stroke.hasRealPressure,
          pressureEnabled: stroke.settings.pressureEnabled,
          pressureOpacityEnabled: stroke.settings.pressureOpacityEnabled,
          pressureMinOpacity: stroke.settings.pressureMinOpacity,
          toolOpacity: stroke.settings.opacity,
          taperFactor: combinedTaper,
          taperEnabled: stroke.settings.taperEnabled,
          hardness: stroke.settings.pencilHardness,
          grainStrength: stroke.settings.pencilGrain,
          tiltEnabled: stroke.settings.pencilTiltEnabled,
          tiltAmount: interpTilt,
          azimuthRad: interpAzimuth,
          strokeAngle: angle,
        });
        pencilBatch.push(dab);
        const pad = Math.max(dab.majorR, dab.minorR) + 2;
        if (x - pad < batchMinX) batchMinX = x - pad;
        if (y - pad < batchMinY) batchMinY = y - pad;
        if (x + pad > batchMaxX) batchMaxX = x + pad;
        if (y + pad > batchMaxY) batchMaxY = y + pad;

        stroke.lastDrawnPoint = {x, y};
        stroke.lastDrawnRadius = dab.minorR;
        stroke.lastDrawnOpacityFactor = opacityFactor;
        stroke.lastDrawnPencilPreviewAlpha = clamp(
          dab.dabAlpha * 1.8,
          0.04,
          0.52
        );
      } else if (airbrushBatch) {
        const {sizeFactor, opacityFactor} = computeStrokeDynamicsFactors({
          curvedPressure: interpPressure,
          hasRealPressure: stroke.hasRealPressure,
          pressureEnabled: stroke.settings.pressureEnabled,
          pressureSizeEnabled: stroke.settings.pressureSizeEnabled,
          pressureMinSize: stroke.settings.pressureMinSize,
          pressureOpacityEnabled: stroke.settings.pressureOpacityEnabled,
          pressureMinOpacity: stroke.settings.pressureMinOpacity,
          taperFactor: combinedTaper,
          taperEnabled: stroke.settings.taperEnabled,
        });
        const radius = Math.max(0.6, stroke.settings.size * 0.5 * sizeFactor);
        const dabAlpha = computeAirbrushDabAlpha(
          stroke.settings.opacity,
          opacityFactor,
          radius,
          stepDist,
          stroke.settings.airbrushHardness
        );
        stroke.airbrushDabCount += 1;
        airbrushBatch.push({
          x,
          y,
          radius,
          alpha: dabAlpha,
          variantIndex: stroke.airbrushDabCount,
          rotationRad:
            (stroke.airbrushDabCount * 2.399963229728653) % (Math.PI * 2),
        });
        const pad = radius + 2;
        if (x - pad < batchMinX) batchMinX = x - pad;
        if (y - pad < batchMinY) batchMinY = y - pad;
        if (x + pad > batchMaxX) batchMaxX = x + pad;
        if (y + pad > batchMaxY) batchMaxY = y + pad;

        stroke.lastDrawnPoint = {x, y};
        stroke.lastDrawnRadius = radius;
        stroke.lastDrawnOpacityFactor = opacityFactor;
      } else if (capsuleBatch) {
        const {sizeFactor, opacityFactor} = computeStrokeDynamicsFactors({
          curvedPressure: interpPressure,
          hasRealPressure: stroke.hasRealPressure,
          pressureEnabled: stroke.settings.pressureEnabled,
          pressureSizeEnabled: stroke.settings.pressureSizeEnabled,
          pressureMinSize: stroke.settings.pressureMinSize,
          pressureOpacityEnabled: stroke.settings.pressureOpacityEnabled,
          pressureMinOpacity: stroke.settings.pressureMinOpacity,
          taperFactor: combinedTaper,
          taperEnabled: stroke.settings.taperEnabled,
        });
        const radius = Math.max(0.35, stroke.settings.size * 0.5 * sizeFactor);
        const prevX = stroke.lastDrawnPoint.x;
        const prevY = stroke.lastDrawnPoint.y;
        const prevR = stroke.lastDrawnRadius;
        const alpha = stroke.inkBufferTiles
          ? clamp(opacityFactor, 0.08, 1)
          : clamp(stroke.settings.opacity * opacityFactor, 0.05, 1);

        capsuleBatch.push({
          x0: prevX,
          y0: prevY,
          r0: prevR,
          x1: x,
          y1: y,
          r1: radius,
          alpha,
        });
        const segMinX = Math.min(prevX - prevR, x - radius) - 1.5;
        const segMinY = Math.min(prevY - prevR, y - radius) - 1.5;
        const segMaxX = Math.max(prevX + prevR, x + radius) + 1.5;
        const segMaxY = Math.max(prevY + prevR, y + radius) + 1.5;
        if (segMinX < batchMinX) batchMinX = segMinX;
        if (segMinY < batchMinY) batchMinY = segMinY;
        if (segMaxX > batchMaxX) batchMaxX = segMaxX;
        if (segMaxY > batchMaxY) batchMaxY = segMaxY;

        stroke.lastDrawnPoint = {x, y};
        stroke.lastDrawnRadius = radius;
        stroke.lastDrawnOpacityFactor = opacityFactor;
      } else if (isOil) {
        this.collectOilStep(
          stroke,
          x,
          y,
          interpPressure,
          combinedTaper,
          zoomOutSoftBoost
        );
        stroke.lastDrawnPoint = {x, y};
      } else {
        this.stampDab(
          stroke,
          x,
          y,
          interpPressure,
          angle,
          combinedTaper,
          false
        );
      }
      sampled = true;
      distCursor += stepDist;
    }

    // Flush batched custom stamp dabs (1 ctx lock & clip per tile per segment)
    if (
      stampBatch &&
      customStamp &&
      stampBatch.length > 0 &&
      batchMinX < batchMaxX
    ) {
      this.drawAcrossTiles(
        stroke.layerId,
        {minX: batchMinX, minY: batchMinY, maxX: batchMaxX, maxY: batchMaxY},
        stroke.activeHistory,
        null,
        (ctx) => {
          this.stampRenderer.renderDabBatch(
            ctx,
            {
              brushId: customStamp.brushId,
              color: stroke.settings.color,
              isEraser: customStamp.isEraser,
              stamp: customStamp.stamp,
              assets: customStamp.assets,
            },
            stampBatch
          );
        }
      );
    }

    // Flush batched pencil dabs (1 ctx lock & clip per tile per segment)
    if (pencilBatch && pencilBatch.length > 0 && batchMinX < batchMaxX) {
      this.drawAcrossTiles(
        stroke.layerId,
        {minX: batchMinX, minY: batchMinY, maxX: batchMaxX, maxY: batchMaxY},
        stroke.activeHistory,
        null,
        (ctx, tileBounds) => {
          this.pencilRenderer.renderDabBatch(
            ctx,
            stroke.settings.color,
            stroke.settings.pencilGrain,
            pencilBatch,
            tileBounds
          );
        }
      );
    }

    // Flush batched smooth airbrush paint dabs into 32-bit float coverage buffer
    if (airbrushBatch && airbrushBatch.length > 0 && batchMinX < batchMaxX) {
      if (stroke.airbrushCoverageTiles) {
        this.accumulateAirbrushBatch(
          stroke,
          {minX: batchMinX, minY: batchMinY, maxX: batchMaxX, maxY: batchMaxY},
          airbrushBatch
        );
      } else {
        this.drawAcrossTiles(
          stroke.layerId,
          {minX: batchMinX, minY: batchMinY, maxX: batchMaxX, maxY: batchMaxY},
          stroke.activeHistory,
          null,
          (ctx) => {
            this.airbrushRenderer.renderDabBatch(
              ctx,
              stroke.settings.color,
              stroke.settings.airbrushHardness,
              stroke.settings.airbrushGrain,
              airbrushBatch
            );
          }
        );
      }
    }

    // Flush batched ink / eraser capsules (1 ctx lock & clip per tile per segment)
    if (capsuleBatch && capsuleBatch.length > 0 && batchMinX < batchMaxX) {
      const targetMap = stroke.inkBufferTiles ?? null;
      const historyTarget = targetMap ? null : stroke.activeHistory;
      this.drawAcrossTiles(
        stroke.layerId,
        {minX: batchMinX, minY: batchMinY, maxX: batchMaxX, maxY: batchMaxY},
        historyTarget,
        targetMap,
        (ctx) => {
          if (isEraser) {
            ctx.globalCompositeOperation = 'destination-out';
            for (let i = 0; i < capsuleBatch.length; i++) {
              const seg = capsuleBatch[i];
              ctx.fillStyle = `rgba(0,0,0,${seg.alpha})`;
              fillVariableWidthCapsule(
                ctx,
                seg.x0,
                seg.y0,
                seg.r0,
                seg.x1,
                seg.y1,
                seg.r1
              );
            }
          } else {
            ctx.fillStyle = stroke.settings.color;
            for (let i = 0; i < capsuleBatch.length; i++) {
              const seg = capsuleBatch[i];
              ctx.globalAlpha = seg.alpha;
              fillVariableWidthCapsule(
                ctx,
                seg.x0,
                seg.y0,
                seg.r0,
                seg.x1,
                seg.y1,
                seg.r1
              );
            }
          }
        }
      );
    }

    // Flush batched oil polylines (1 ctx lock & clip per tile per segment)
    if (isOil && stroke.oilState && stroke.oilState.batchCount > 0) {
      this.flushOilBatch(stroke);
      stroke.oilState.batchCount = 0;
    }

    if (sampled) {
      stroke.residualDist = clamp(
        curveLen - (distCursor - stepDist),
        0,
        stepDist
      );
    } else {
      stroke.residualDist = clamp(stroke.residualDist + curveLen, 0, stepDist);
    }
  }

  private continueStrokeBranch(
    stroke: ActiveStrokeState,
    worldPos: Point2D,
    pressure: number,
    now: number,
    zoom: number | undefined,
    predictedWorldPoints: Point2D[] | undefined,
    incomingTilt: StylusTiltInput | undefined
  ): void {
    if (zoom) {
      stroke.zoom = Math.max(0.1, zoom);
    }
    stroke.lastRawWorld = {...worldPos};
    stroke.predictedPoints = predictedWorldPoints
      ? predictedWorldPoints.map((pt) => ({...pt}))
      : [];

    // 1) Velocity-adaptive One-Euro pointer stabilization with real monotonic dt
    const {
      point: filteredWorld,
      speedScreenPxPerSec,
      dtSec,
    } = stroke.stabilizer.filter(worldPos, now, stroke.zoom);
    stroke.lastSpeedScreenPxPerSec = speedScreenPxPerSec;

    // 2) Frame-rate-independent exponential pressure smoothing (60Hz–300Hz invariant)
    const isLowLatency = stroke.globalPressure.responsePriority === 'low-latency';
    let curvedPressure = stroke.lastPressure;
    if (stroke.hasRealPressure) {
      const clampedRaw = clamp(pressure > 0 ? pressure : 0.015, 0.015, 1);
      const tau =
        clampedRaw >= stroke.rawSmoothedPressure
          ? isLowLatency
            ? 0.005
            : 0.009
          : isLowLatency
            ? 0.011
            : 0.017;
      const pAlpha = expSmoothingAlpha(dtSec, tau);
      stroke.rawSmoothedPressure =
        stroke.rawSmoothedPressure +
        (clampedRaw - stroke.rawSmoothedPressure) * pAlpha;
      curvedPressure = evaluatePressureFromSettings(
        stroke.rawSmoothedPressure,
        stroke.globalPressure
      );
    } else {
      curvedPressure = 0.72;
    }

    // 3) Frame-rate-independent stylus tilt smoothing
    const prevTiltAmount = stroke.lastTiltAmount;
    const prevTiltAzimuth = stroke.lastTiltAzimuth;
    let nextTiltAmount = prevTiltAmount;
    let nextTiltAzimuth = prevTiltAzimuth;
    if (incomingTilt && incomingTilt.hasTilt) {
      if (!stroke.hasTilt) {
        stroke.hasTilt = true;
        nextTiltAmount = incomingTilt.tiltAmount;
        nextTiltAzimuth = incomingTilt.azimuthRad;
      } else {
        const magAlpha = expSmoothingAlpha(dtSec, 0.014);
        const azAlpha = expSmoothingAlpha(dtSec, 0.018);
        nextTiltAmount =
          prevTiltAmount + (incomingTilt.tiltAmount - prevTiltAmount) * magAlpha;
        nextTiltAzimuth =
          prevTiltAzimuth +
          shortestAngleDelta(prevTiltAzimuth, incomingTilt.azimuthRad) * azAlpha;
      }
    }

    const p0 = stroke.lastMid;
    const p1 = stroke.lastWorld;
    const p2 = {
      x: (p1.x + filteredWorld.x) * 0.5,
      y: (p1.y + filteredWorld.y) * 0.5,
    };

    const moveFromLast = Math.hypot(
      filteredWorld.x - p1.x,
      filteredWorld.y - p1.y
    );
    const minMove = Math.min(0.2, 0.28 / Math.max(1, stroke.zoom));
    if (moveFromLast < minMove) {
      stroke.lastTiltAmount = nextTiltAmount;
      stroke.lastTiltAzimuth = nextTiltAzimuth;
      stroke.lastTimestamp = now;
      return;
    }

    stroke.hasMoved = true;
    this.renderQuadraticStrokeSegment(
      stroke,
      p0,
      p1,
      p2,
      stroke.lastPressure,
      curvedPressure,
      prevTiltAmount,
      nextTiltAmount,
      prevTiltAzimuth,
      nextTiltAzimuth,
      1,
      1
    );

    stroke.lastMid = p2;
    stroke.lastWorld = {...filteredWorld};
    stroke.lastPressure = curvedPressure;
    stroke.lastTiltAmount = nextTiltAmount;
    stroke.lastTiltAzimuth = nextTiltAzimuth;
    stroke.lastTimestamp = now;
  }

  public continueStroke(
    worldPos: Point2D,
    pressure: number,
    options?: {
      zoom?: number;
      timestamp?: number;
      predictedWorldPoints?: Point2D[];
      tilt?: StylusTiltInput;
    }
  ): void {
    const stroke = this.activeStroke;
    if (!stroke) return;

    const now = options?.timestamp ?? performance.now();
    this.continueStrokeBranch(
      stroke,
      worldPos,
      pressure,
      now,
      options?.zoom,
      options?.predictedWorldPoints,
      options?.tilt
    );

    for (let i = 0; i < this.activeMirrorStrokes.length; i++) {
      const mirror = this.activeMirrorStrokes[i];
      const mPos = applySymmetryToPoint(worldPos, mirror.transform);
      const mTilt = options?.tilt
        ? applySymmetryToTilt(options.tilt, mirror.transform)
        : undefined;
      this.continueStrokeBranch(
        mirror.stroke,
        mPos,
        pressure,
        now,
        options?.zoom,
        undefined,
        mTilt
      );
    }
  }

  private stampDab(
    stroke: ActiveStrokeState,
    x: number,
    y: number,
    curvedPressure: number,
    _angle: number,
    taperFactor = 1,
    isInitialTouch = false
  ): void {
    const {tool, settings, layerId, activeHistory} = stroke;
    const {sizeFactor, opacityFactor} = computeStrokeDynamicsFactors({
      curvedPressure,
      hasRealPressure: stroke.hasRealPressure,
      pressureEnabled: settings.pressureEnabled,
      pressureSizeEnabled: settings.pressureSizeEnabled,
      pressureMinSize: settings.pressureMinSize,
      pressureOpacityEnabled: settings.pressureOpacityEnabled,
      pressureMinOpacity: settings.pressureMinOpacity,
      taperFactor,
      taperEnabled: settings.taperEnabled,
    });

    const radius = Math.max(0.35, settings.size * 0.5 * sizeFactor);
    const prevX = stroke.lastDrawnPoint.x;
    const prevY = stroke.lastDrawnPoint.y;
    const prevR = stroke.lastDrawnRadius;

    if (tool === 'eraser') {
      const minX = Math.min(prevX - prevR, x - radius) - 1.5;
      const minY = Math.min(prevY - prevR, y - radius) - 1.5;
      const maxX = Math.max(prevX + prevR, x + radius) + 1.5;
      const maxY = Math.max(prevY + prevR, y + radius) + 1.5;
      const effAlpha = clamp(settings.opacity * opacityFactor, 0.05, 1);

      this.drawAcrossTiles(
        layerId,
        {minX, minY, maxX, maxY},
        activeHistory,
        null,
        (ctx) => {
          ctx.globalCompositeOperation = 'destination-out';
          ctx.fillStyle = `rgba(0,0,0,${effAlpha})`;
          if (isInitialTouch) {
            ctx.beginPath();
            ctx.arc(x, y, radius, 0, Math.PI * 2);
            ctx.fill();
          } else {
            fillVariableWidthCapsule(ctx, prevX, prevY, prevR, x, y, radius);
          }
        }
      );
      stroke.lastDrawnPoint = {x, y};
      stroke.lastDrawnRadius = radius;
      stroke.lastDrawnOpacityFactor = opacityFactor;
      return;
    }

    if (tool === 'pen') {
      if (settings.penVariant === 'ink') {
        const minX = Math.min(prevX - prevR, x - radius) - 1.5;
        const minY = Math.min(prevY - prevR, y - radius) - 1.5;
        const maxX = Math.max(prevX + prevR, x + radius) + 1.5;
        const maxY = Math.max(prevY + prevR, y + radius) + 1.5;

        if (stroke.inkBufferTiles) {
          // Semi-transparent ink accumulates smoothly into a stroke tile buffer to avoid beaded overlaps
          const bufAlpha = clamp(opacityFactor, 0.08, 1);
          this.drawAcrossTiles(
            layerId,
            {minX, minY, maxX, maxY},
            null,
            stroke.inkBufferTiles,
            (ctx) => {
              ctx.globalAlpha = bufAlpha;
              ctx.fillStyle = settings.color;
              if (isInitialTouch) {
                ctx.beginPath();
                ctx.arc(x, y, radius, 0, Math.PI * 2);
                ctx.fill();
              } else {
                fillVariableWidthCapsule(
                  ctx,
                  prevX,
                  prevY,
                  prevR,
                  x,
                  y,
                  radius
                );
              }
            }
          );
        } else {
          const effAlpha = clamp(settings.opacity * opacityFactor, 0.05, 1);
          this.drawAcrossTiles(
            layerId,
            {minX, minY, maxX, maxY},
            activeHistory,
            null,
            (ctx) => {
              ctx.globalAlpha = effAlpha;
              ctx.fillStyle = settings.color;
              if (isInitialTouch) {
                ctx.beginPath();
                ctx.arc(x, y, radius, 0, Math.PI * 2);
                ctx.fill();
              } else {
                fillVariableWidthCapsule(
                  ctx,
                  prevX,
                  prevY,
                  prevR,
                  x,
                  y,
                  radius
                );
              }
            }
          );
        }
        stroke.lastDrawnPoint = {x, y};
        stroke.lastDrawnRadius = radius;
        stroke.lastDrawnOpacityFactor = opacityFactor;
      }
      return;
    }

    if (tool === 'watercolor' && stroke.watercolorTiles) {
      // Accumulate smoothly on temporary stroke buffer to avoid ugly dot overlaps
      const softR = radius * 1.18;
      const rgb = hexToRgb(settings.color);
      const wcScale = clamp(opacityFactor, 0.15, 1);
      this.drawAcrossTiles(
        layerId,
        {
          minX: x - softR - 2,
          minY: y - softR - 2,
          maxX: x + softR + 2,
          maxY: y + softR + 2,
        },
        null,
        stroke.watercolorTiles,
        (ctx) => {
          const grad = ctx.createRadialGradient(
            x,
            y,
            softR * 0.15,
            x,
            y,
            softR
          );
          grad.addColorStop(
            0,
            `rgba(${rgb.r},${rgb.g},${rgb.b},${(0.18 * wcScale).toFixed(3)})`
          );
          grad.addColorStop(
            0.72,
            `rgba(${rgb.r},${rgb.g},${rgb.b},${(0.26 * wcScale).toFixed(3)})`
          );
          grad.addColorStop(
            0.92,
            `rgba(${rgb.r},${rgb.g},${rgb.b},${(0.32 * wcScale).toFixed(3)})`
          );
          grad.addColorStop(1, `rgba(${rgb.r},${rgb.g},${rgb.b},0)`);
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(x, y, softR, 0, Math.PI * 2);
          ctx.fill();
        }
      );
      stroke.lastDrawnPoint = {x, y};
      stroke.lastDrawnRadius = radius;
      stroke.lastDrawnOpacityFactor = opacityFactor;
      return;
    }

    if (tool === 'oil') {
      return;
    }

    if (tool === 'spray') {
      const effRadius = Math.max(0.6, radius);
      if (settings.airbrushMode === 'blur') {
        this.applyAirbrushBlurDab(stroke, x, y, effRadius, opacityFactor);
      } else {
        const initStep = computeAirbrushPaintStepDist(effRadius);
        const baseDabAlpha = computeAirbrushDabAlpha(
          settings.opacity,
          opacityFactor,
          effRadius,
          initStep,
          settings.airbrushHardness
        );
        const dabAlpha = isInitialTouch
          ? clamp(baseDabAlpha * 1.9, 0.02, clamp(settings.opacity * opacityFactor, 0.04, 1))
          : baseDabAlpha;
        stroke.airbrushDabCount += 1;
        const pad = effRadius + 2;
        const dab: AirbrushDabSample = {
          x,
          y,
          radius: effRadius,
          alpha: dabAlpha,
          variantIndex: stroke.airbrushDabCount,
          rotationRad:
            (stroke.airbrushDabCount * 2.399963229728653) % (Math.PI * 2),
        };
        if (stroke.airbrushCoverageTiles) {
          this.accumulateAirbrushBatch(
            stroke,
            {minX: x - pad, minY: y - pad, maxX: x + pad, maxY: y + pad},
            [dab]
          );
        } else {
          this.drawAcrossTiles(
            layerId,
            {minX: x - pad, minY: y - pad, maxX: x + pad, maxY: y + pad},
            activeHistory,
            null,
            (ctx) => {
              this.airbrushRenderer.renderDabBatch(
                ctx,
                settings.color,
                settings.airbrushHardness,
                settings.airbrushGrain,
                [dab]
              );
            }
          );
        }
      }
      stroke.lastDrawnPoint = {x, y};
      stroke.lastDrawnRadius = effRadius;
      stroke.lastDrawnOpacityFactor = opacityFactor;
    }
  }

  private applyAirbrushBlurDab(
    stroke: ActiveStrokeState,
    x: number,
    y: number,
    radius: number,
    opacityFactor: number
  ): void {
    const {layerId, settings, activeHistory} = stroke;
    const layerMap = this.layerTiles.get(layerId);
    if (!layerMap || layerMap.size === 0) return;

    const writeMinX = Math.floor(x - radius - 1);
    const writeMinY = Math.floor(y - radius - 1);
    const writeMaxX = Math.ceil(x + radius + 1);
    const writeMaxY = Math.ceil(y + radius + 1);

    if (
      this.selectionMask &&
      !boundsIntersect(
        {minX: writeMinX, minY: writeMinY, maxX: writeMaxX, maxY: writeMaxY},
        this.selectionMask.bounds
      )
    ) {
      return;
    }

    const blurStrength = clamp(settings.airbrushBlurStrength ?? 0.55, 0.1, 1);
    const hardness = clamp(settings.airbrushHardness ?? 0.15, 0, 1);
    const sigma = clamp(radius * (0.1 + blurStrength * 0.24), 1.0, 15);
    const kernelRadius = clamp(
      Math.round(Math.sqrt((sigma * sigma * 4) / 3)),
      1,
      16
    );
    const pad = kernelRadius * 3 + 2;

    const bx = Math.floor(x - radius - pad);
    const by = Math.floor(y - radius - pad);
    const bxMax = Math.ceil(x + radius + pad);
    const byMax = Math.ceil(y + radius + pad);
    const bw = Math.max(1, bxMax - bx);
    const bh = Math.max(1, byMax - by);

    const minTx = Math.floor(bx / TILE_SIZE);
    const maxTx = Math.floor((bxMax - 1) / TILE_SIZE);
    const minTy = Math.floor(by / TILE_SIZE);
    const maxTy = Math.floor((byMax - 1) / TILE_SIZE);

    let hasAnyTile = false;
    for (let ty = minTy; ty <= maxTy && !hasAnyTile; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        if (layerMap.has(tileLocalKey(tx, ty))) {
          hasAnyTile = true;
          break;
        }
      }
    }
    if (!hasAnyTile) return;

    if (!this.blurPatchCanvas) {
      this.blurPatchCanvas = document.createElement('canvas');
    }
    if (this.blurPatchCanvas.width < bw || this.blurPatchCanvas.height < bh) {
      this.blurPatchCanvas.width = Math.max(this.blurPatchCanvas.width, bw);
      this.blurPatchCanvas.height = Math.max(this.blurPatchCanvas.height, bh);
    }
    const patchCanvas = this.blurPatchCanvas;
    const patchCtx = patchCanvas.getContext('2d', {willReadFrequently: true});
    if (!patchCtx) return;

    patchCtx.clearRect(0, 0, bw, bh);
    for (let ty = minTy; ty <= maxTy; ty++) {
      for (let tx = minTx; tx <= maxTx; tx++) {
        const tile = layerMap.get(tileLocalKey(tx, ty));
        if (!tile) continue;
        patchCtx.drawImage(tile, tx * TILE_SIZE - bx, ty * TILE_SIZE - by);
      }
    }

    const imgData = patchCtx.getImageData(0, 0, bw, bh);
    const blendAmount = clamp(
      blurStrength * settings.opacity * opacityFactor * 0.78,
      0.04,
      0.92
    );
    const modified = applyPremultipliedGaussianBlurPatch(
      imgData.data,
      bw,
      bh,
      x - bx,
      y - by,
      radius,
      hardness,
      kernelRadius,
      blendAmount
    );
    if (!modified) return;

    patchCtx.putImageData(imgData, 0, 0);

    const srcX = writeMinX - bx;
    const srcY = writeMinY - by;
    const drawW = writeMaxX - writeMinX;
    const drawH = writeMaxY - writeMinY;

    const isAlphaLocked = this.alphaLockedLayerIds.has(layerId);
    this.drawAcrossTiles(
      layerId,
      {minX: writeMinX, minY: writeMinY, maxX: writeMaxX, maxY: writeMaxY},
      activeHistory,
      null,
      (ctx) => {
        ctx.beginPath();
        ctx.rect(writeMinX, writeMinY, drawW, drawH);
        ctx.clip();
        ctx.globalCompositeOperation = isAlphaLocked ? 'source-atop' : 'copy';
        ctx.drawImage(
          patchCanvas,
          srcX,
          srcY,
          drawW,
          drawH,
          writeMinX,
          writeMinY,
          drawW,
          drawH
        );
      }
    );
  }

  private flushStrokeBranchTail(stroke: ActiveStrokeState): void {
    stroke.predictedPoints = [];
    if (!stroke.hasMoved) return;

    const p0 = stroke.lastMid;
    const p1 = stroke.lastWorld;
    let targetEnd = stroke.lastRawWorld;

    const tailDist = Math.hypot(targetEnd.x - p0.x, targetEnd.y - p0.y);
    const taperOn =
      stroke.settings.taperEnabled && stroke.settings.taperStrength > 0.01;

    // On fast flicks with taper enabled, add a crisp micro-flick tail along the exit vector
    const flickThreshold = Math.min(stroke.settings.size * 0.75, 48);
    if (
      taperOn &&
      stroke.lastSpeedScreenPxPerSec > 260 &&
      stroke.totalDist > flickThreshold
    ) {
      const maxFlick = Math.min(
        Math.max(4, stroke.settings.size * 1.4),
        32 + Math.sqrt(Math.max(1, stroke.settings.size)) * 8
      );
      const flickBoost = clamp(
        ((stroke.lastSpeedScreenPxPerSec - 260) / 1400) *
          Math.min(stroke.settings.size, 80) *
          1.25 *
          stroke.settings.taperStrength,
        0,
        maxFlick
      );
      targetEnd = {
        x: targetEnd.x + stroke.lastDirection.x * flickBoost,
        y: targetEnd.y + stroke.lastDirection.y * flickBoost,
      };
    }

    const finalTailLen = Math.hypot(targetEnd.x - p0.x, targetEnd.y - p0.y);
    if (finalTailLen > Math.min(0.2, 0.28 / Math.max(1, stroke.zoom))) {
      const endTaperTarget = taperOn
        ? Math.max(0.08, 1 - 0.9 * stroke.settings.taperStrength)
        : 1;
      const endPressure = stroke.hasRealPressure
        ? stroke.lastPressure * (taperOn ? 0.45 : 0.85)
        : stroke.lastPressure;
      this.renderQuadraticStrokeSegment(
        stroke,
        p0,
        tailDist > 0.5
          ? p1
          : {x: (p0.x + targetEnd.x) * 0.5, y: (p0.y + targetEnd.y) * 0.5},
        targetEnd,
        stroke.lastPressure,
        endPressure,
        stroke.lastTiltAmount,
        stroke.lastTiltAmount,
        stroke.lastTiltAzimuth,
        stroke.lastTiltAzimuth,
        1,
        endTaperTarget
      );
    }
  }

  public endStroke(): void {
    const stroke = this.activeStroke;
    if (!stroke) return;
    const mirrors = this.activeMirrorStrokes;
    // Clear activeStroke & mirrors up front so re-entrant or duplicate calls are strictly idempotent
    this.activeStroke = null;
    this.activeMirrorStrokes = [];

    this.flushingStrokeLayerId = stroke.layerId;
    try {
      this.flushStrokeBranchTail(stroke);
      for (let i = 0; i < mirrors.length; i++) {
        this.flushStrokeBranchTail(mirrors[i].stroke);
      }
    } finally {
      this.flushingStrokeLayerId = null;
    }

    // Commit temporary semi-transparent ink stroke tiles onto actual layer tiles once
    const isStrokeAlphaLocked = this.alphaLockedLayerIds.has(stroke.layerId);
    if (stroke.inkBufferTiles) {
      const existingDestMap = isStrokeAlphaLocked
        ? this.layerTiles.get(stroke.layerId) ?? null
        : null;
      for (const [lKey, iTile] of stroke.inkBufferTiles.entries()) {
        if (isStrokeAlphaLocked && !existingDestMap?.has(lKey)) {
          releaseCanvasBackingStore(iTile);
          continue;
        }
        const {tx, ty} = parseTileLocalKey(lKey);
        this.snapshotTileForHistory(
          stroke.activeHistory,
          stroke.layerId,
          tx,
          ty
        );
        const destTile = this.getOrCreateTile(stroke.layerId, tx, ty);
        const ctx = destTile.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.globalAlpha = clamp(stroke.settings.opacity, 0.05, 1);
          ctx.globalCompositeOperation = isStrokeAlphaLocked
            ? 'source-atop'
            : 'source-over';
          ctx.drawImage(iTile, 0, 0);
          ctx.restore();
        }
        releaseCanvasBackingStore(iTile);
        this.activeStrokeDirtyTileKeys.add(lKey);
      }
    }

    // Commit temporary watercolor stroke tiles onto actual layer tiles once
    if (stroke.tool === 'watercolor' && stroke.watercolorTiles) {
      const existingDestMap = isStrokeAlphaLocked
        ? this.layerTiles.get(stroke.layerId) ?? null
        : null;
      for (const [lKey, wTile] of stroke.watercolorTiles.entries()) {
        if (isStrokeAlphaLocked && !existingDestMap?.has(lKey)) {
          releaseCanvasBackingStore(wTile);
          continue;
        }
        const {tx, ty} = parseTileLocalKey(lKey);
        this.snapshotTileForHistory(
          stroke.activeHistory,
          stroke.layerId,
          tx,
          ty
        );
        const destTile = this.getOrCreateTile(stroke.layerId, tx, ty);
        const ctx = destTile.getContext('2d');
        if (ctx) {
          ctx.save();
          ctx.globalAlpha = clamp(stroke.settings.opacity, 0.08, 0.92);
          ctx.globalCompositeOperation = isStrokeAlphaLocked
            ? 'source-atop'
            : 'source-over';
          ctx.drawImage(wTile, 0, 0);
          ctx.restore();
        }
        releaseCanvasBackingStore(wTile);
        this.activeStrokeDirtyTileKeys.add(lKey);
      }
    }

    // Commit 32-bit float airbrush coverage tiles onto actual layer tiles once
    if (stroke.airbrushPreviewTiles) {
      const existingDestMap = isStrokeAlphaLocked
        ? this.layerTiles.get(stroke.layerId) ?? null
        : null;
      const activeMask = this.selectionMask;
      const page = this.pageBounds;
      for (const [lKey, aTile] of stroke.airbrushPreviewTiles.entries()) {
        if (isStrokeAlphaLocked && !existingDestMap?.has(lKey)) {
          releaseCanvasBackingStore(aTile);
          continue;
        }
        const {tx, ty} = parseTileLocalKey(lKey);
        this.snapshotTileForHistory(
          stroke.activeHistory,
          stroke.layerId,
          tx,
          ty
        );
        const destTile = this.getOrCreateTile(stroke.layerId, tx, ty);
        const ctx = destTile.getContext('2d');
        if (ctx) {
          ctx.save();
          if (page || activeMask) {
            ctx.translate(-tx * TILE_SIZE, -ty * TILE_SIZE);
            if (page) {
              ctx.beginPath();
              ctx.rect(0, 0, page.width, page.height);
              ctx.clip();
            }
            if (activeMask) {
              this.applyPolygonClip(ctx, activeMask.worldPoints);
            }
            ctx.translate(tx * TILE_SIZE, ty * TILE_SIZE);
          }
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = isStrokeAlphaLocked
            ? 'source-atop'
            : 'source-over';
          ctx.drawImage(aTile, 0, 0);
          ctx.restore();
        }
        releaseCanvasBackingStore(aTile);
        this.activeStrokeDirtyTileKeys.add(lKey);
      }
      stroke.airbrushPreviewTiles.clear();
      stroke.airbrushCoverageTiles?.clear();
    }

    // Release per-stroke oil CPU pixel snapshot cache immediately on pen-up
    if (stroke.oilSampleCache) {
      stroke.oilSampleCache.clear();
    }

    // Keep strokeCompositeCache warm for rapid consecutive strokes & instant pen-up compositing
    this.finalizeHistoryEntry(stroke.activeHistory);
    if (this.dirtyTileKeys.size > 0 && this.persistTimer === null) {
      this.schedulePersist();
    }
  }

  public abortStroke(): void {
    const stroke = this.activeStroke;
    if (!stroke) return;
    if (stroke.oilSampleCache) {
      stroke.oilSampleCache.clear();
    }
    if (stroke.inkBufferTiles) {
      for (const t of stroke.inkBufferTiles.values()) {
        releaseCanvasBackingStore(t);
      }
      stroke.inkBufferTiles.clear();
    }
    if (stroke.watercolorTiles) {
      for (const t of stroke.watercolorTiles.values()) {
        releaseCanvasBackingStore(t);
      }
      stroke.watercolorTiles.clear();
    }
    if (stroke.airbrushPreviewTiles) {
      for (const t of stroke.airbrushPreviewTiles.values()) {
        releaseCanvasBackingStore(t);
      }
      stroke.airbrushPreviewTiles.clear();
    }
    if (stroke.airbrushCoverageTiles) {
      stroke.airbrushCoverageTiles.clear();
    }
    this.rollbackHistoryEntry(stroke.activeHistory);
    this.activeStroke = null;
    this.activeMirrorStrokes = [];
    this.invalidateCompositeCache();
    if (this.dirtyTileKeys.size > 0 && this.persistTimer === null) {
      this.schedulePersist();
    }
  }

  /**
   * Commits a crisp straight-line stroke from startWorld to endWorld using the full brush engine
   * (preserving texture, dynamics, tilt, custom brushes, and optional symmetry transforms) as ONE Undo step.
   */
  public commitStraightLineStroke(
    layerId: LayerId,
    tool: ToolType,
    settings: BrushSettings,
    startWorld: Point2D,
    endWorld: Point2D,
    options?: {
      startPressure?: number;
      peakPressure?: number;
      endPressure?: number;
      globalPressure?: GlobalPressureSettings;
      hasRealPressure?: boolean;
      zoom?: number;
      tilt?: StylusTiltInput;
      customBrush?: {
        brush: CustomBrushRecord;
        assets: CustomBrushRuntimeAssets;
      } | null;
      symmetryTransforms?: readonly SymmetryTransform[];
    }
  ): void {
    const startP = options?.startPressure ?? 0.72;
    const peakP = options?.peakPressure ?? startP;
    const endP = options?.endPressure ?? peakP;
    const baseTs = performance.now();
    // Use zero stabilizer lag for mathematically exact start -> end placement
    const exactSettings: BrushSettings = {...settings, smoothing: 0};

    this.beginStroke(layerId, tool, exactSettings, startWorld, startP, {
      globalPressure: options?.globalPressure,
      hasRealPressure: options?.hasRealPressure,
      zoom: options?.zoom,
      timestamp: baseTs,
      tilt: options?.tilt,
      customBrush: options?.customBrush,
      symmetryTransforms: options?.symmetryTransforms,
    });

    const dist = Math.hypot(
      endWorld.x - startWorld.x,
      endWorld.y - startWorld.y
    );
    if (dist > 0.25) {
      const stepWorld = Math.max(2, Math.min(12, settings.size * 0.45));
      const steps = Math.max(2, Math.min(180, Math.ceil(dist / stepWorld)));
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const pt: Point2D = {
          x: startWorld.x + (endWorld.x - startWorld.x) * t,
          y: startWorld.y + (endWorld.y - startWorld.y) * t,
        };
        // Smooth pressure envelope: startP -> peakP -> endP
        const sampleP =
          t < 0.25
            ? startP + (peakP - startP) * (t / 0.25)
            : t > 0.8
              ? peakP + (endP - peakP) * ((t - 0.8) / 0.2)
              : peakP;
        this.continueStroke(pt, sampleP, {
          zoom: options?.zoom,
          timestamp: baseTs + i * 4,
          tilt: options?.tilt,
        });
      }
    }

    this.endStroke();
  }

  /**
   * Polygon fill (used for Rect Fill, Lasso Fill, and Viewport All Fill).
   */
  public fillPolygon(
    layerId: LayerId,
    worldPoints: Point2D[],
    color: string,
    opacity: number
  ): void {
    if (this.activeStroke) {
      this.endStroke();
    }
    if (worldPoints.length < 3) return;
    const bounds = getBoundsOfPoints(worldPoints);
    const pad = 2;
    const entry: HistoryEntry = {tiles: new Map()};

    this.drawAcrossTiles(
      layerId,
      {
        minX: bounds.minX - pad,
        minY: bounds.minY - pad,
        maxX: bounds.maxX + pad,
        maxY: bounds.maxY + pad,
      },
      entry,
      null,
      (ctx) => {
        ctx.globalAlpha = clamp(opacity, 0.05, 1);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(worldPoints[0].x, worldPoints[0].y);
        for (let i = 1; i < worldPoints.length; i++) {
          ctx.lineTo(worldPoints[i].x, worldPoints[i].y);
        }
        ctx.closePath();
        ctx.fill();
      }
    );

    this.finalizeHistoryEntry(entry);
  }

  /**
   * Fill inside an active selection polygon on the active layer (single Undo step).
   */
  public fillSelection(
    layerId: LayerId,
    region: SelectionRegion,
    color: string,
    opacity: number
  ): void {
    if (this.activeStroke) {
      this.endStroke();
    }
    if (region.worldPoints.length < 3) return;
    const pad = 2;
    const entry: HistoryEntry = {tiles: new Map()};

    this.drawAcrossTiles(
      layerId,
      {
        minX: region.bounds.minX - pad,
        minY: region.bounds.minY - pad,
        maxX: region.bounds.maxX + pad,
        maxY: region.bounds.maxY + pad,
      },
      entry,
      null,
      (ctx) => {
        ctx.globalAlpha = clamp(opacity, 0.05, 1);
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.moveTo(region.worldPoints[0].x, region.worldPoints[0].y);
        for (let i = 1; i < region.worldPoints.length; i++) {
          ctx.lineTo(region.worldPoints[i].x, region.worldPoints[i].y);
        }
        ctx.closePath();
        ctx.fill();
      },
      true
    );

    this.finalizeHistoryEntry(entry);
  }

  /**
   * Clear (erase to transparent) pixels inside an active selection polygon
   * across one or more target layers in a single atomic Undo step.
   */
  public clearSelection(
    targetLayers: LayerId | readonly LayerId[],
    region: SelectionRegion
  ): number {
    if (this.activeStroke) {
      this.endStroke();
    }
    if (region.worldPoints.length < 3) return 0;
    const layerIds = Array.from(
      new Set(Array.isArray(targetLayers) ? targetLayers : [targetLayers])
    );
    if (layerIds.length === 0) return 0;

    const pad = 2;
    const clearBounds: WorldBounds = {
      minX: region.bounds.minX - pad,
      minY: region.bounds.minY - pad,
      maxX: region.bounds.maxX + pad,
      maxY: region.bounds.maxY + pad,
    };
    const tileRange = getTileRangeForBounds(clearBounds);
    const entry: HistoryEntry = {tiles: new Map()};
    let touchedLayers = 0;

    for (const layerId of layerIds) {
      const layerMap = this.layerTiles.get(layerId);
      if (!layerMap || layerMap.size === 0) continue;

      let hasIntersectingTile = false;
      for (let ty = tileRange.minTy; ty <= tileRange.maxTy && !hasIntersectingTile; ty++) {
        for (let tx = tileRange.minTx; tx <= tileRange.maxTx; tx++) {
          if (layerMap.has(tileLocalKey(tx, ty))) {
            hasIntersectingTile = true;
            break;
          }
        }
      }
      if (!hasIntersectingTile) continue;

      touchedLayers++;
      this.drawAcrossTiles(
        layerId,
        clearBounds,
        entry,
        null,
        (ctx) => {
          ctx.globalCompositeOperation = 'destination-out';
          ctx.fillStyle = '#000000';
          ctx.beginPath();
          ctx.moveTo(region.worldPoints[0].x, region.worldPoints[0].y);
          for (let i = 1; i < region.worldPoints.length; i++) {
            ctx.lineTo(region.worldPoints[i].x, region.worldPoints[i].y);
          }
          ctx.closePath();
          ctx.fill();
        },
        true
      );
    }

    this.finalizeHistoryEntry(entry);
    return touchedLayers;
  }

  /**
   * Lift pixels inside selection across one or more target layers into
   * independent per-layer offscreen non-destructive transform buffers.
   * In 'move' mode, original pixels inside the selection are cut on each affected layer;
   * in 'duplicate' mode, original pixels remain intact. All layers share 1 atomic Undo step.
   */
  public beginSelectionTransform(
    targetLayers: LayerId | readonly LayerId[],
    region: SelectionRegion,
    mode: 'move' | 'duplicate',
    initialOffset?: Point2D
  ): {
    layerIds: LayerId[];
    sourceBounds: WorldBounds;
    originCenter: Point2D;
    transform: SelectionTransform;
    hasAnyPixels: boolean;
  } | null {
    if (this.activeStroke) {
      this.endStroke();
    }
    if (region.worldPoints.length < 3) return null;
    const layerIds = Array.from(
      new Set(Array.isArray(targetLayers) ? targetLayers : [targetLayers])
    );
    if (layerIds.length === 0) return null;

    if (this.floatingTransform) {
      this.commitSelectionTransform();
    }

    const sourceBounds: WorldBounds = {
      minX: Math.floor(region.bounds.minX),
      minY: Math.floor(region.bounds.minY),
      maxX: Math.ceil(region.bounds.maxX),
      maxY: Math.ceil(region.bounds.maxY),
    };
    const worldW = Math.max(1, sourceBounds.maxX - sourceBounds.minX);
    const worldH = Math.max(1, sourceBounds.maxY - sourceBounds.minY);

    const maxDim = 2400;
    const scale = Math.min(1, maxDim / Math.max(worldW, worldH));
    const bufW = Math.max(1, Math.round(worldW * scale));
    const bufH = Math.max(1, Math.round(worldH * scale));

    const tileRange = getTileRangeForBounds(sourceBounds);
    const entries = new Map<LayerId, FloatingTransformLayerEntry>();
    const historyEntry: HistoryEntry = {tiles: new Map()};
    const pad = 2;
    let hasAnyPixels = false;

    for (const layerId of layerIds) {
      const layerMap = this.layerTiles.get(layerId);
      if (!layerMap || layerMap.size === 0) continue;

      let hasIntersectingTile = false;
      for (let ty = tileRange.minTy; ty <= tileRange.maxTy && !hasIntersectingTile; ty++) {
        for (let tx = tileRange.minTx; tx <= tileRange.maxTx; tx++) {
          if (layerMap.has(tileLocalKey(tx, ty))) {
            hasIntersectingTile = true;
            break;
          }
        }
      }
      if (!hasIntersectingTile) continue;

      const sourceCanvas = document.createElement('canvas');
      sourceCanvas.width = bufW;
      sourceCanvas.height = bufH;
      const sCtx = sourceCanvas.getContext('2d', {willReadFrequently: true});
      if (!sCtx) continue;

      sCtx.save();
      sCtx.scale(scale, scale);
      sCtx.translate(-sourceBounds.minX, -sourceBounds.minY);
      this.applyPolygonClip(sCtx, region.worldPoints);
      this.drawTileMapSeamless(sCtx, layerMap, tileRange, {
        maxStitchDim: 3072,
        desiredScreenScale: scale,
      });
      sCtx.restore();

      const hasPixels = canvasHasVisiblePixels(sourceCanvas);
      if (!hasPixels) continue;

      hasAnyPixels = true;
      entries.set(layerId, {layerId, sourceCanvas, hasPixels: true});

      if (mode === 'move') {
        this.drawAcrossTiles(
          layerId,
          {
            minX: sourceBounds.minX - pad,
            minY: sourceBounds.minY - pad,
            maxX: sourceBounds.maxX + pad,
            maxY: sourceBounds.maxY + pad,
          },
          historyEntry,
          null,
          (ctx) => {
            ctx.globalCompositeOperation = 'destination-out';
            ctx.fillStyle = '#000000';
            ctx.beginPath();
            ctx.moveTo(region.worldPoints[0].x, region.worldPoints[0].y);
            for (let i = 1; i < region.worldPoints.length; i++) {
              ctx.lineTo(region.worldPoints[i].x, region.worldPoints[i].y);
            }
            ctx.closePath();
            ctx.fill();
          },
          true
        );
      }
    }

    const originCenter = getBoundsCenter(sourceBounds);
    const transform = createIdentityTransform(sourceBounds);
    if (initialOffset) {
      transform.centerX += initialOffset.x;
      transform.centerY += initialOffset.y;
    }

    this.floatingTransform = {
      layerIds,
      entries,
      mode,
      sourceBounds,
      originCenter,
      baseRegion: region,
      previousSelectionMask: region,
      transform,
      historyEntry,
    };

    return {
      layerIds,
      sourceBounds,
      originCenter,
      transform: {...transform},
      hasAnyPixels,
    };
  }

  /**
   * Captures selection pixels across one or more target layers flattened in
   * ascending z-order (honoring layer opacity) into an in-memory clipboard buffer.
   * In 'cut' mode, erases captured selection pixels across all touched target layers
   * as 1 atomic Undo step. Returns null if no visible pixels exist in the selection.
   */
  public extractSelectionClipboard(
    targetLayers: readonly LayerId[],
    layers: readonly LayerConfig[],
    region: SelectionRegion,
    boardId: string,
    mode: 'copy' | 'cut',
    sourceMeta?: {title?: string; mode?: 'board' | 'sketchbook'}
  ): ClipboardSelectionData | null {
    if (region.worldPoints.length < 3 || targetLayers.length === 0) {
      return null;
    }

    const targetSet = new Set(targetLayers);
    const orderedLayers = layers.filter((layer) => targetSet.has(layer.id));
    if (orderedLayers.length === 0) return null;

    const sourceBounds: WorldBounds = {
      minX: Math.floor(region.bounds.minX),
      minY: Math.floor(region.bounds.minY),
      maxX: Math.ceil(region.bounds.maxX),
      maxY: Math.ceil(region.bounds.maxY),
    };
    const worldW = Math.max(1, sourceBounds.maxX - sourceBounds.minX);
    const worldH = Math.max(1, sourceBounds.maxY - sourceBounds.minY);

    const maxDim = 2400;
    const scale = Math.min(1, maxDim / Math.max(worldW, worldH));
    const bufW = Math.max(1, Math.round(worldW * scale));
    const bufH = Math.max(1, Math.round(worldH * scale));

    const sourceCanvas = document.createElement('canvas');
    sourceCanvas.width = bufW;
    sourceCanvas.height = bufH;
    const sCtx = sourceCanvas.getContext('2d', {willReadFrequently: true});
    if (!sCtx) return null;

    const tileRange = getTileRangeForBounds(sourceBounds);
    const layersWithTiles: LayerId[] = [];

    sCtx.save();
    sCtx.scale(scale, scale);
    sCtx.translate(-sourceBounds.minX, -sourceBounds.minY);
    this.applyPolygonClip(sCtx, region.worldPoints);

    for (const layer of orderedLayers) {
      if (layer.opacity <= 0) continue;
      const layerMap = this.layerTiles.get(layer.id);
      if (!layerMap || layerMap.size === 0) continue;

      let hasIntersectingTile = false;
      for (
        let ty = tileRange.minTy;
        ty <= tileRange.maxTy && !hasIntersectingTile;
        ty++
      ) {
        for (let tx = tileRange.minTx; tx <= tileRange.maxTx; tx++) {
          if (layerMap.has(tileLocalKey(tx, ty))) {
            hasIntersectingTile = true;
            break;
          }
        }
      }
      if (!hasIntersectingTile) continue;

      layersWithTiles.push(layer.id);
      sCtx.save();
      sCtx.globalAlpha = clamp(layer.opacity, 0, 1);
      this.drawTileMapSeamless(sCtx, layerMap, tileRange, {
        maxStitchDim: 3072,
        desiredScreenScale: scale,
      });
      sCtx.restore();
    }
    sCtx.restore();

    if (layersWithTiles.length === 0 || !canvasHasVisiblePixels(sourceCanvas)) {
      return null;
    }

    if (mode === 'cut') {
      const pad = 2;
      const clearBounds: WorldBounds = {
        minX: sourceBounds.minX - pad,
        minY: sourceBounds.minY - pad,
        maxX: sourceBounds.maxX + pad,
        maxY: sourceBounds.maxY + pad,
      };
      const entry: HistoryEntry = {tiles: new Map()};
      for (const layerId of layersWithTiles) {
        this.drawAcrossTiles(
          layerId,
          clearBounds,
          entry,
          null,
          (ctx) => {
            ctx.globalCompositeOperation = 'destination-out';
            ctx.fillStyle = '#000000';
            ctx.beginPath();
            ctx.moveTo(region.worldPoints[0].x, region.worldPoints[0].y);
            for (let i = 1; i < region.worldPoints.length; i++) {
              ctx.lineTo(region.worldPoints[i].x, region.worldPoints[i].y);
            }
            ctx.closePath();
            ctx.fill();
          },
          true
        );
      }
      this.finalizeHistoryEntry(entry);
    }

    const originCenter = getBoundsCenter(sourceBounds);
    const clonedRegion: SelectionRegion = {
      shape: region.shape,
      worldPoints: region.worldPoints.map((pt) => ({x: pt.x, y: pt.y})),
      bounds: {...region.bounds},
    };

    return {
      sourceCanvas,
      sourceBounds,
      originCenter,
      baseRegion: clonedRegion,
      sourceBoardId: boardId,
      sourceTitle: sourceMeta?.title,
      sourceMode: sourceMeta?.mode,
      sourceWidthPx: Math.max(1, Math.round(worldW)),
      sourceHeightPx: Math.max(1, Math.round(worldH)),
      sourceLayerCount: orderedLayers.length,
      wasCut: mode === 'cut',
      previewDataUrl: createClipboardPreviewDataUrl(sourceCanvas),
      copiedAt: Date.now(),
    };
  }

  /**
   * Starts a non-destructive floating transform session from clipboard data
   * targeting a single user-selected destination layer.
   * Cancelling leaves all tiles untouched; committing writes to targetLayerId in 1 Undo step.
   */
  public beginPasteTransform(
    targetLayerId: LayerId,
    clipboard: ClipboardSelectionData,
    pasteCenterWorld: Point2D,
    initialScale = 1
  ): {
    layerIds: LayerId[];
    sourceBounds: WorldBounds;
    originCenter: Point2D;
    transform: SelectionTransform;
    hasAnyPixels: boolean;
  } | null {
    if (this.floatingTransform) {
      this.commitSelectionTransform();
    }

    const previousSelectionMask = this.selectionMask;
    const sourceBounds: WorldBounds = {...clipboard.sourceBounds};
    const originCenter: Point2D = {...clipboard.originCenter};
    const transform = createIdentityTransform(sourceBounds);
    const safeScale =
      Number.isFinite(initialScale) && initialScale > 0
        ? clamp(initialScale, 0.05, 1)
        : 1;
    transform.centerX = pasteCenterWorld.x;
    transform.centerY = pasteCenterWorld.y;
    transform.scaleX = safeScale;
    transform.scaleY = safeScale;

    const entries = new Map<LayerId, FloatingTransformLayerEntry>();
    entries.set(targetLayerId, {
      layerId: targetLayerId,
      sourceCanvas: clipboard.sourceCanvas,
      hasPixels: true,
    });

    this.floatingTransform = {
      layerIds: [targetLayerId],
      entries,
      mode: 'paste',
      sourceBounds,
      originCenter,
      baseRegion: clipboard.baseRegion,
      previousSelectionMask,
      transform,
      historyEntry: {tiles: new Map()},
    };

    return {
      layerIds: [targetLayerId],
      sourceBounds,
      originCenter,
      transform: {...transform},
      hasAnyPixels: true,
    };
  }

  /**
   * Starts a non-destructive floating transform session for a locally imported image
   * targeting a single user-selected layer.
   * Cancelling leaves all tiles untouched; committing rasterizes to targetLayerId
   * as 1 atomic Undo step and clears the selection mask so drawing can resume immediately.
   */
  public beginImageInsertTransform(
    targetLayerId: LayerId,
    sourceCanvas: HTMLCanvasElement,
    worldWidth: number,
    worldHeight: number,
    centerWorld: Point2D,
    initialRotation = 0
  ): {
    layerIds: LayerId[];
    sourceBounds: WorldBounds;
    originCenter: Point2D;
    baseRegion: SelectionRegion;
    transform: SelectionTransform;
  } | null {
    if (this.floatingTransform) {
      this.commitSelectionTransform();
    }

    const previousSelectionMask = this.selectionMask;
    const halfW = Math.max(4, worldWidth * 0.5);
    const halfH = Math.max(4, worldHeight * 0.5);

    const sourceBounds: WorldBounds = {
      minX: centerWorld.x - halfW,
      minY: centerWorld.y - halfH,
      maxX: centerWorld.x + halfW,
      maxY: centerWorld.y + halfH,
    };
    const originCenter: Point2D = {
      x: centerWorld.x,
      y: centerWorld.y,
    };
    const baseRegion: SelectionRegion = {
      shape: 'rect',
      worldPoints: [
        {x: sourceBounds.minX, y: sourceBounds.minY},
        {x: sourceBounds.maxX, y: sourceBounds.minY},
        {x: sourceBounds.maxX, y: sourceBounds.maxY},
        {x: sourceBounds.minX, y: sourceBounds.maxY},
      ],
      bounds: {...sourceBounds},
    };

    const transform = createIdentityTransform(sourceBounds);
    transform.centerX = centerWorld.x;
    transform.centerY = centerWorld.y;
    transform.rotation = initialRotation;

    const entries = new Map<LayerId, FloatingTransformLayerEntry>();
    entries.set(targetLayerId, {
      layerId: targetLayerId,
      sourceCanvas,
      hasPixels: true,
    });

    this.floatingTransform = {
      layerIds: [targetLayerId],
      entries,
      mode: 'image',
      sourceBounds,
      originCenter,
      baseRegion,
      previousSelectionMask,
      transform,
      historyEntry: {tiles: new Map()},
    };

    return {
      layerIds: [targetLayerId],
      sourceBounds,
      originCenter,
      baseRegion,
      transform: {...transform},
    };
  }

  /**
   * Non-destructively swaps the active floating image bitmap after trimming,
   * updating sourceBounds and baseRegion (rect or smooth ellipse polygon) while
   * preserving current scale, rotation, flip, and pinning the retained subject in world space.
   */
  public replaceImageInsertSource(
    nextSourceCanvas: HTMLCanvasElement,
    nextWorldWidth: number,
    nextWorldHeight: number,
    prevCenterOffsetLocal: Point2D,
    nextCenterOffsetLocal: Point2D,
    shape: 'rect' | 'ellipse'
  ): {
    layerIds: LayerId[];
    sourceBounds: WorldBounds;
    originCenter: Point2D;
    baseRegion: SelectionRegion;
    transform: SelectionTransform;
  } | null {
    const ft = this.floatingTransform;
    if (!ft || ft.mode !== 'image') return null;
    const layerId = ft.layerIds[0];
    const entry = layerId ? ft.entries.get(layerId) : undefined;
    if (!layerId || !entry) return null;

    const halfW = Math.max(2, nextWorldWidth * 0.5);
    const halfH = Math.max(2, nextWorldHeight * 0.5);

    const localDx =
      (nextCenterOffsetLocal.x - prevCenterOffsetLocal.x) *
      ft.transform.scaleX *
      (ft.transform.flipX ? -1 : 1);
    const localDy =
      (nextCenterOffsetLocal.y - prevCenterOffsetLocal.y) *
      ft.transform.scaleY *
      (ft.transform.flipY ? -1 : 1);
    const cos = Math.cos(ft.transform.rotation);
    const sin = Math.sin(ft.transform.rotation);
    const worldDx = localDx * cos - localDy * sin;
    const worldDy = localDx * sin + localDy * cos;

    ft.transform = {
      ...ft.transform,
      centerX: ft.transform.centerX + worldDx,
      centerY: ft.transform.centerY + worldDy,
    };

    const sourceBounds: WorldBounds = {
      minX: ft.originCenter.x - halfW,
      minY: ft.originCenter.y - halfH,
      maxX: ft.originCenter.x + halfW,
      maxY: ft.originCenter.y + halfH,
    };

    const worldPoints: Point2D[] =
      shape === 'ellipse'
        ? Array.from({length: 48}, (_, i) => {
            const theta = (i / 48) * Math.PI * 2;
            return {
              x: ft.originCenter.x + Math.cos(theta) * halfW,
              y: ft.originCenter.y + Math.sin(theta) * halfH,
            };
          })
        : [
            {x: sourceBounds.minX, y: sourceBounds.minY},
            {x: sourceBounds.maxX, y: sourceBounds.minY},
            {x: sourceBounds.maxX, y: sourceBounds.maxY},
            {x: sourceBounds.minX, y: sourceBounds.maxY},
          ];

    const baseRegion: SelectionRegion = {
      shape: shape === 'ellipse' ? 'ellipse' : 'rect',
      worldPoints,
      bounds: {...sourceBounds},
    };

    entry.sourceCanvas = nextSourceCanvas;
    entry.hasPixels = true;
    ft.sourceBounds = sourceBounds;
    ft.baseRegion = baseRegion;

    return {
      layerIds: [...ft.layerIds],
      sourceBounds,
      originCenter: {...ft.originCenter},
      baseRegion,
      transform: {...ft.transform},
    };
  }

  public updateSelectionTransform(nextTransform: SelectionTransform): void {
    if (!this.floatingTransform) return;
    this.floatingTransform.transform = {
      ...nextTransform,
      perspectiveCorners: nextTransform.perspectiveCorners
        ? {
            nw: {...nextTransform.perspectiveCorners.nw},
            ne: {...nextTransform.perspectiveCorners.ne},
            se: {...nextTransform.perspectiveCorners.se},
            sw: {...nextTransform.perspectiveCorners.sw},
          }
        : null,
    };
  }

  public commitSelectionTransform(): SelectionRegion | null {
    const ft = this.floatingTransform;
    if (!ft) return null;
    this.floatingTransform = null;

    const nextRegion = transformSelectionRegion(
      ft.baseRegion,
      ft.originCenter,
      ft.transform
    );
    const pad = 4;
    const commitBounds: WorldBounds = {
      minX: nextRegion.bounds.minX - pad,
      minY: nextRegion.bounds.minY - pad,
      maxX: nextRegion.bounds.maxX + pad,
      maxY: nextRegion.bounds.maxY + pad,
    };
    const w = ft.sourceBounds.maxX - ft.sourceBounds.minX;
    const h = ft.sourceBounds.maxY - ft.sourceBounds.minY;

    if (ft.transform.perspectiveCorners) {
      const quad = ft.transform.perspectiveCorners;
      for (const entry of ft.entries.values()) {
        if (!entry.hasPixels) continue;
        const warped = renderPerspectiveQuadToCanvas(
          entry.sourceCanvas,
          quad,
          ft.transform.flipX,
          ft.transform.flipY
        );
        if (!warped) continue;
        try {
          const wb = warped.bounds;
          const warpBounds: WorldBounds = {
            minX: wb.minX - 2,
            minY: wb.minY - 2,
            maxX: wb.maxX + 2,
            maxY: wb.maxY + 2,
          };
          this.drawAcrossTiles(
            entry.layerId,
            warpBounds,
            ft.historyEntry,
            null,
            (ctx) => {
              ctx.imageSmoothingEnabled = true;
              ctx.imageSmoothingQuality = 'high';
              ctx.drawImage(
                warped.canvas,
                wb.minX,
                wb.minY,
                wb.maxX - wb.minX,
                wb.maxY - wb.minY
              );
            },
            true
          );
        } finally {
          releaseCanvasBackingStore(warped.canvas);
        }
      }
    } else {
      for (const entry of ft.entries.values()) {
        if (!entry.hasPixels) continue;
        this.drawAcrossTiles(
          entry.layerId,
          commitBounds,
          ft.historyEntry,
          null,
          (ctx) => {
            ctx.imageSmoothingEnabled = true;
            ctx.imageSmoothingQuality = 'high';
            ctx.translate(ft.transform.centerX, ft.transform.centerY);
            ctx.rotate(ft.transform.rotation);
            ctx.scale(
              ft.transform.scaleX * (ft.transform.flipX ? -1 : 1),
              ft.transform.scaleY * (ft.transform.flipY ? -1 : 1)
            );
            ctx.drawImage(entry.sourceCanvas, -w * 0.5, -h * 0.5, w, h);
          },
          true
        );
      }
    }

    this.finalizeHistoryEntry(ft.historyEntry);
    if (ft.mode === 'image') {
      this.selectionMask = null;
      return null;
    }
    this.selectionMask = nextRegion;
    return nextRegion;
  }

  public cancelSelectionTransform(): SelectionRegion | null {
    const ft = this.floatingTransform;
    if (!ft) return null;
    this.floatingTransform = null;
    this.rollbackHistoryEntry(ft.historyEntry);
    this.selectionMask = ft.previousSelectionMask;
    return ft.previousSelectionMask;
  }

  public flipSelectionInstant(
    targetLayers: LayerId | readonly LayerId[],
    region: SelectionRegion,
    axis: 'horizontal' | 'vertical'
  ): SelectionRegion | null {
    const started = this.beginSelectionTransform(targetLayers, region, 'move');
    if (!started) return null;
    this.updateSelectionTransform({
      ...started.transform,
      flipX: axis === 'horizontal',
      flipY: axis === 'vertical',
    });
    return this.commitSelectionTransform();
  }

  /**
   * Exact O(W*H) circular binary morphological dilation or erosion via
   * separable 1D squared Euclidean distance transform (Felzenszwalb-Huttenlocher).
   */
  private morphBinaryMask(
    mask: Uint8Array,
    w: number,
    h: number,
    radiusPx: number,
    mode: 'dilate' | 'erode'
  ): Uint8Array {
    if (radiusPx <= 0 || w <= 0 || h <= 0) return mask;
    const total = w * h;
    const INF = 1e12;
    const target = mode === 'dilate' ? 1 : 0;
    const dt = new Float32Array(total);
    for (let i = 0; i < total; i++) {
      dt[i] = mask[i] === target ? 0 : INF;
    }

    const maxDim = Math.max(w, h);
    const f = new Float32Array(maxDim);
    const v = new Int32Array(maxDim);
    const z = new Float32Array(maxDim + 1);

    const dt1d = (n: number, out: Float32Array, offset: number, stride: number) => {
      let k = 0;
      v[0] = 0;
      z[0] = -INF;
      z[1] = INF;
      for (let q = 1; q < n; q++) {
        const fq = f[q];
        if (fq >= INF) continue;
        let s = ((fq + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
        while (k > 0 && s <= z[k]) {
          k--;
          s = ((fq + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
        }
        if (f[v[k]] >= INF) {
          v[k] = q;
          z[k] = -INF;
          z[k + 1] = INF;
        } else {
          k++;
          v[k] = q;
          z[k] = s;
          z[k + 1] = INF;
        }
      }
      if (f[v[0]] >= INF) {
        for (let q = 0; q < n; q++) {
          out[offset + q * stride] = INF;
        }
        return;
      }
      let p = 0;
      for (let q = 0; q < n; q++) {
        while (z[p + 1] < q) p++;
        const dq = q - v[p];
        out[offset + q * stride] = dq * dq + f[v[p]];
      }
    };

    // Row pass
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) f[x] = dt[row + x];
      dt1d(w, dt, row, 1);
    }
    // Column pass
    for (let x = 0; x < w; x++) {
      for (let y = 0; y < h; y++) f[y] = dt[y * w + x];
      dt1d(h, dt, x, w);
    }

    const out = new Uint8Array(total);
    const r2 = radiusPx * radiusPx + 0.25;
    if (mode === 'dilate') {
      for (let i = 0; i < total; i++) {
        out[i] = dt[i] <= r2 ? 1 : 0;
      }
    } else {
      for (let i = 0; i < total; i++) {
        out[i] = dt[i] > r2 ? 1 : 0;
      }
    }
    return out;
  }

  /**
   * Safe bounded scanline flood fill in infinite canvas space.
   * Uses the visible viewport + margin as boundary so unbounded fills never hang.
   * Supports morphological gap closing (0..10px) and post-fill region expand/contract (-3..+5px).
   */
  public floodFill(
    layerId: LayerId,
    startWorld: Point2D,
    vw: number,
    vh: number,
    camera: CameraState,
    color: string,
    opacity: number,
    tolerance: number,
    options?: {
      gapClosePx?: number;
      expandPx?: number;
    }
  ): boolean {
    if (this.activeStroke) {
      this.endStroke();
    }
    const page = this.pageBounds;
    if (
      page &&
      (startWorld.x < 0 ||
        startWorld.y < 0 ||
        startWorld.x >= page.width ||
        startWorld.y >= page.height)
    ) {
      return false;
    }
    const worldBounds = page
      ? {minX: 0, minY: 0, maxX: page.width, maxY: page.height}
      : getVisibleWorldBounds(vw, vh, camera, 80);
    const minX = page
      ? 0
      : Math.floor(Math.min(worldBounds.minX, startWorld.x - 16));
    const minY = page
      ? 0
      : Math.floor(Math.min(worldBounds.minY, startWorld.y - 16));
    const maxX = page
      ? page.width
      : Math.ceil(Math.max(worldBounds.maxX, startWorld.x + 16));
    const maxY = page
      ? page.height
      : Math.ceil(Math.max(worldBounds.maxY, startWorld.y + 16));

    const worldW = Math.max(1, maxX - minX);
    const worldH = Math.max(1, maxY - minY);

    // Cap working pixel grid so flood fill stays instant even when zoomed way out
    const maxDim = 1200;
    const scale = Math.min(1, maxDim / Math.max(worldW, worldH));
    const gridW = Math.max(1, Math.round(worldW * scale));
    const gridH = Math.max(1, Math.round(worldH * scale));

    const workCanvas = document.createElement('canvas');
    workCanvas.width = gridW;
    workCanvas.height = gridH;
    const wCtx = workCanvas.getContext('2d', {willReadFrequently: true});
    if (!wCtx) return false;

    // Composite active layer tiles seamlessly into the working grid
    const tileRange = getTileRangeForBounds({minX, minY, maxX, maxY});
    const layerMap = this.layerTiles.get(layerId);
    wCtx.save();
    wCtx.scale(scale, scale);
    wCtx.translate(-minX, -minY);
    this.drawTileMapSeamless(wCtx, layerMap, tileRange, {
      maxStitchDim: 3072,
      desiredScreenScale: scale,
    });
    wCtx.restore();

    const sx = clamp(Math.floor((startWorld.x - minX) * scale), 0, gridW - 1);
    const sy = clamp(Math.floor((startWorld.y - minY) * scale), 0, gridH - 1);

    const srcData = wCtx.getImageData(0, 0, gridW, gridH).data;
    const startIdx = (sy * gridW + sx) * 4;
    const sr = srcData[startIdx];
    const sg = srcData[startIdx + 1];
    const sb = srcData[startIdx + 2];
    const sa = srcData[startIdx + 3];

    const fillRgb = hexToRgb(color);
    const fillA = Math.round(clamp(opacity, 0.05, 1) * 255);

    // Skip if clicking pixel already identical to target fill
    if (
      Math.abs(sr - fillRgb.r) <= 2 &&
      Math.abs(sg - fillRgb.g) <= 2 &&
      Math.abs(sb - fillRgb.b) <= 2 &&
      Math.abs(sa - fillA) <= 2
    ) {
      releaseCanvasBackingStore(workCanvas);
      return false;
    }

    const tol = clamp(tolerance, 0, 120) * 2.55;
    const totalPixels = gridW * gridH;
    const visited = new Uint8Array(totalPixels);
    const filled = new Uint8Array(totalPixels);

    const matchesTarget = (pixelOffset: number): boolean => {
      const idx = pixelOffset * 4;
      const a = srcData[idx + 3];
      if (sa < 12) {
        // Clicking transparent canvas: fill transparent & lightly anti-aliased pixels
        return a <= Math.max(24, tol * 0.7);
      }
      if (a < 12) return false;
      const dr = Math.abs(srcData[idx] - sr);
      const dg = Math.abs(srcData[idx + 1] - sg);
      const db = Math.abs(srcData[idx + 2] - sb);
      const da = Math.abs(a - sa);
      return dr <= tol && dg <= tol && db <= tol && da <= tol + 24;
    };

    // Optional morphological gap closing on barrier mask before flood fill
    const gapClosePx = clamp(Math.round(options?.gapClosePx ?? 0), 0, 10);
    let closedBarrier: Uint8Array | null = null;
    if (gapClosePx > 0) {
      const barrier = new Uint8Array(totalPixels);
      for (let i = 0; i < totalPixels; i++) {
        barrier[i] = matchesTarget(i) ? 0 : 1;
      }
      const closeRadius = Math.max(1, Math.ceil(gapClosePx * 0.5 * scale));
      const dilated = this.morphBinaryMask(
        barrier,
        gridW,
        gridH,
        closeRadius,
        'dilate'
      );
      closedBarrier = this.morphBinaryMask(
        dilated,
        gridW,
        gridH,
        closeRadius,
        'erode'
      );
      // Keep the clicked seed pixel passable if it originally matched target
      const seedOffset = sy * gridW + sx;
      if (barrier[seedOffset] === 0) {
        closedBarrier[seedOffset] = 0;
      }
    }

    const canFillPixel = (pixelOffset: number): boolean => {
      if (visited[pixelOffset]) return false;
      if (closedBarrier && closedBarrier[pixelOffset]) return false;
      return matchesTarget(pixelOffset);
    };

    // Fast iterative scanline flood fill
    const stack: number[] = [sx, sy];
    let filledCount = 0;

    while (stack.length > 0) {
      const cy = stack.pop()!;
      let cx = stack.pop()!;
      const rowOffset = cy * gridW;

      while (cx >= 0 && canFillPixel(rowOffset + cx)) {
        cx--;
      }
      cx++;

      let spanAbove = false;
      let spanBelow = false;

      while (cx < gridW && canFillPixel(rowOffset + cx)) {
        const idx = rowOffset + cx;
        visited[idx] = 1;
        filled[idx] = 1;
        filledCount++;

        if (cy > 0) {
          const upIdx = idx - gridW;
          const upMatch = canFillPixel(upIdx);
          if (!spanAbove && upMatch) {
            stack.push(cx, cy - 1);
            spanAbove = true;
          } else if (spanAbove && !upMatch) {
            spanAbove = false;
          }
        }
        if (cy < gridH - 1) {
          const downIdx = idx + gridW;
          const downMatch = canFillPixel(downIdx);
          if (!spanBelow && downMatch) {
            stack.push(cx, cy + 1);
            spanBelow = true;
          } else if (spanBelow && !downMatch) {
            spanBelow = false;
          }
        }
        cx++;
      }
    }

    releaseCanvasBackingStore(workCanvas);
    if (filledCount === 0) return false;

    // Post-fill region expansion / contraction (-3..+5px, default +1px eliminates AA seams)
    const rawExpand = clamp(Math.round(options?.expandPx ?? 1), -3, 5);
    let finalMask: Uint8Array = filled;
    if (rawExpand > 0) {
      const expRadius = Math.max(1, Math.round(rawExpand * scale));
      finalMask = this.morphBinaryMask(filled, gridW, gridH, expRadius, 'dilate');
    } else if (rawExpand < 0) {
      const erodeRadius = Math.max(1, Math.round(Math.abs(rawExpand) * scale));
      finalMask = this.morphBinaryMask(
        filled,
        gridW,
        gridH,
        erodeRadius,
        'erode'
      );
    }

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = gridW;
    maskCanvas.height = gridH;
    const mCtx = maskCanvas.getContext('2d')!;
    const outImg = mCtx.createImageData(gridW, gridH);
    const out = outImg.data;

    let anyFinalPixel = false;
    for (let i = 0; i < totalPixels; i++) {
      if (finalMask[i]) {
        anyFinalPixel = true;
        const p = i * 4;
        out[p] = fillRgb.r;
        out[p + 1] = fillRgb.g;
        out[p + 2] = fillRgb.b;
        out[p + 3] = fillA;
      }
    }
    if (!anyFinalPixel) {
      releaseCanvasBackingStore(maskCanvas);
      return false;
    }
    mCtx.putImageData(outImg, 0, 0);

    // Stamp filled mask across affected tiles on active layer
    const entry: HistoryEntry = {tiles: new Map()};
    this.drawAcrossTiles(
      layerId,
      {minX, minY, maxX, maxY},
      entry,
      null,
      (ctx) => {
        ctx.drawImage(maskCanvas, minX, minY, worldW, worldH);
      }
    );
    releaseCanvasBackingStore(maskCanvas);
    this.finalizeHistoryEntry(entry);
    return true;
  }

  /**
   * Begins a non-destructive real-canvas live preview session for color adjustments
   * or finishing filters on one or more raster layers (supports single, multi-select, and folder targets).
   */
  public beginLayerAdjustmentSession(
    layerIdsInput: LayerId | readonly LayerId[]
  ): {
    ok: boolean;
    histogram: number[];
    rawHistogramBins: number[];
    hasSelection: boolean;
    affectedLayerCount: number;
    reason?: string;
  } {
    if (this.activeStroke) {
      this.endStroke();
    }
    if (this.layerAdjustmentSession) {
      this.cancelLayerAdjustmentSession();
    }

    const requestedIds = Array.from(
      new Set(Array.isArray(layerIdsInput) ? layerIdsInput : [layerIdsInput])
    );
    const hasSelection = Boolean(
      this.selectionMask && this.selectionMask.worldPoints.length >= 3
    );

    const targets = new Map<
      LayerId,
      {
        originalTiles: Map<string, HTMLCanvasElement>;
        previewTiles: Map<string, HTMLCanvasElement>;
        minTx: number;
        maxTx: number;
        minTy: number;
        maxTy: number;
      }
    >();

    const histBins = new Uint32Array(256);
    const activeMask = hasSelection ? this.selectionMask : null;
    const histScratch = activeMask ? createTileCanvas() : null;
    const histScratchCtx = histScratch
      ? histScratch.getContext('2d', {willReadFrequently: true})
      : null;

    for (const layerId of requestedIds) {
      const layerMap = this.layerTiles.get(layerId);
      if (!layerMap || layerMap.size === 0) continue;

      const originalTiles = new Map<string, HTMLCanvasElement>();
      const previewTiles = new Map<string, HTMLCanvasElement>();
      let minTx = Infinity;
      let maxTx = -Infinity;
      let minTy = Infinity;
      let maxTy = -Infinity;

      for (const [lKey, tile] of layerMap.entries()) {
        const {tx, ty} = parseTileLocalKey(lKey);
        if (tx < minTx) minTx = tx;
        if (tx > maxTx) maxTx = tx;
        if (ty < minTy) minTy = ty;
        if (ty > maxTy) maxTy = ty;

        const origClone = cloneTileCanvas(tile);
        const previewClone = cloneTileCanvas(tile);
        originalTiles.set(lKey, origClone);
        previewTiles.set(lKey, previewClone);

        const tileBounds: WorldBounds = {
          minX: tx * TILE_SIZE,
          minY: ty * TILE_SIZE,
          maxX: (tx + 1) * TILE_SIZE,
          maxY: (ty + 1) * TILE_SIZE,
        };
        if (activeMask) {
          if (boundsIntersect(tileBounds, activeMask.bounds) && histScratchCtx) {
            histScratchCtx.setTransform(1, 0, 0, 1, 0, 0);
            histScratchCtx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
            histScratchCtx.save();
            histScratchCtx.translate(-tx * TILE_SIZE, -ty * TILE_SIZE);
            this.applyPolygonClip(histScratchCtx, activeMask.worldPoints);
            histScratchCtx.drawImage(origClone, tx * TILE_SIZE, ty * TILE_SIZE);
            histScratchCtx.restore();
            const data = histScratchCtx.getImageData(
              0,
              0,
              TILE_SIZE,
              TILE_SIZE
            ).data;
            accumulateLuminanceHistogram(data, histBins);
          }
        } else {
          const oCtx = origClone.getContext('2d', {willReadFrequently: true});
          if (oCtx) {
            const data = oCtx.getImageData(0, 0, TILE_SIZE, TILE_SIZE).data;
            accumulateLuminanceHistogram(data, histBins);
          }
        }
      }

      if (originalTiles.size > 0) {
        targets.set(layerId, {
          originalTiles,
          previewTiles,
          minTx,
          maxTx,
          minTy,
          maxTy,
        });
      }
    }

    if (histScratch) {
      releaseCanvasBackingStore(histScratch);
    }

    if (targets.size === 0) {
      return {
        ok: false,
        histogram: new Array<number>(256).fill(0),
        rawHistogramBins: new Array<number>(256).fill(0),
        hasSelection,
        affectedLayerCount: 0,
        reason:
          requestedIds.length > 1
            ? '選択対象に描画内容のあるレイヤーがありません'
            : '選択レイヤーに描画内容がありません',
      };
    }

    this.layerAdjustmentSession = {
      targets,
      compareOriginal: false,
      hasSelectionClip: hasSelection,
    };
    this.invalidateCompositeCache();

    return {
      ok: true,
      histogram: normalizeHistogramBins(histBins),
      rawHistogramBins: Array.from(histBins),
      hasSelection,
      affectedLayerCount: targets.size,
    };
  }

  /**
   * Recomputes the non-destructive preview tiles from the immutable original snapshots
   * across all target layers in the active adjustment session.
   */
  public updateLayerAdjustmentPreview(spec: LayerAdjustmentSpec): boolean {
    const session = this.layerAdjustmentSession;
    if (!session) return false;

    const activeMask =
      this.selectionMask && this.selectionMask.worldPoints.length >= 3
        ? this.selectionMask
        : null;
    const page = this.pageBounds;

    if (spec.type === 'gaussian-blur') {
      const radius = Math.max(0.5, Math.min(30, spec.params.radius));
      const pad = Math.ceil(radius * 1.6) + 4;

      for (const target of session.targets.values()) {
        let worldMinX = target.minTx * TILE_SIZE - pad;
        let worldMinY = target.minTy * TILE_SIZE - pad;
        let worldMaxX = (target.maxTx + 1) * TILE_SIZE + pad;
        let worldMaxY = (target.maxTy + 1) * TILE_SIZE + pad;

        if (activeMask) {
          worldMinX = Math.max(
            worldMinX,
            Math.floor(activeMask.bounds.minX) - pad
          );
          worldMinY = Math.max(
            worldMinY,
            Math.floor(activeMask.bounds.minY) - pad
          );
          worldMaxX = Math.min(
            worldMaxX,
            Math.ceil(activeMask.bounds.maxX) + pad
          );
          worldMaxY = Math.min(
            worldMaxY,
            Math.ceil(activeMask.bounds.maxY) + pad
          );
        }
        if (page) {
          worldMinX = Math.max(0, worldMinX);
          worldMinY = Math.max(0, worldMinY);
          worldMaxX = Math.min(page.width, worldMaxX);
          worldMaxY = Math.min(page.height, worldMaxY);
        }

        const worldW = Math.max(1, Math.ceil(worldMaxX - worldMinX));
        const worldH = Math.max(1, Math.ceil(worldMaxY - worldMinY));
        const maxWorkDim = 2560;
        const scale = Math.min(1, maxWorkDim / Math.max(worldW, worldH));
        const workW = Math.max(1, Math.round(worldW * scale));
        const workH = Math.max(1, Math.round(worldH * scale));

        const workCanvas = document.createElement('canvas');
        workCanvas.width = workW;
        workCanvas.height = workH;
        const wCtx = workCanvas.getContext('2d', {willReadFrequently: true});
        if (!wCtx) {
          releaseCanvasBackingStore(workCanvas);
          continue;
        }

        wCtx.save();
        wCtx.scale(scale, scale);
        wCtx.translate(-worldMinX, -worldMinY);
        for (const [lKey, origTile] of target.originalTiles.entries()) {
          const {tx, ty} = parseTileLocalKey(lKey);
          wCtx.drawImage(origTile, tx * TILE_SIZE, ty * TILE_SIZE);
        }
        wCtx.restore();

        const img = wCtx.getImageData(0, 0, workW, workH);
        applyPremultipliedSeparableGaussianBlur(
          img.data,
          workW,
          workH,
          radius * scale
        );
        wCtx.putImageData(img, 0, 0);

        const minTx = Math.floor(worldMinX / TILE_SIZE);
        const maxTx = Math.floor(
          Math.max(worldMinX, worldMaxX - 0.001) / TILE_SIZE
        );
        const minTy = Math.floor(worldMinY / TILE_SIZE);
        const maxTy = Math.floor(
          Math.max(worldMinY, worldMaxY - 0.001) / TILE_SIZE
        );
        const touchedKeys = new Set<string>();

        for (let ty = minTy; ty <= maxTy; ty++) {
          for (let tx = minTx; tx <= maxTx; tx++) {
            const lKey = tileLocalKey(tx, ty);
            const tileBounds: WorldBounds = {
              minX: tx * TILE_SIZE,
              minY: ty * TILE_SIZE,
              maxX: (tx + 1) * TILE_SIZE,
              maxY: (ty + 1) * TILE_SIZE,
            };
            if (activeMask && !boundsIntersect(tileBounds, activeMask.bounds)) {
              const origTile = target.originalTiles.get(lKey);
              if (origTile) {
                touchedKeys.add(lKey);
                let dest = target.previewTiles.get(lKey);
                if (!dest) {
                  dest = createTileCanvas();
                  target.previewTiles.set(lKey, dest);
                }
                const dCtx = dest.getContext('2d');
                if (dCtx) {
                  dCtx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
                  dCtx.drawImage(origTile, 0, 0);
                }
              }
              continue;
            }

            touchedKeys.add(lKey);
            let dest = target.previewTiles.get(lKey);
            if (!dest) {
              dest = createTileCanvas();
              target.previewTiles.set(lKey, dest);
            }
            const dCtx = dest.getContext('2d');
            if (!dCtx) continue;

            dCtx.setTransform(1, 0, 0, 1, 0, 0);
            dCtx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
            const origTile = target.originalTiles.get(lKey);

            if (activeMask) {
              if (origTile) {
                dCtx.drawImage(origTile, 0, 0);
              }
              dCtx.save();
              dCtx.translate(-tx * TILE_SIZE, -ty * TILE_SIZE);
              if (page) {
                dCtx.beginPath();
                dCtx.rect(0, 0, page.width, page.height);
                dCtx.clip();
              }
              this.applyPolygonClip(dCtx, activeMask.worldPoints);
              dCtx.clearRect(
                tx * TILE_SIZE,
                ty * TILE_SIZE,
                TILE_SIZE,
                TILE_SIZE
              );
              dCtx.imageSmoothingEnabled = true;
              dCtx.drawImage(workCanvas, worldMinX, worldMinY, worldW, worldH);
              dCtx.restore();
            } else {
              dCtx.save();
              dCtx.translate(-tx * TILE_SIZE, -ty * TILE_SIZE);
              if (page) {
                dCtx.beginPath();
                dCtx.rect(0, 0, page.width, page.height);
                dCtx.clip();
              }
              dCtx.imageSmoothingEnabled = true;
              dCtx.drawImage(workCanvas, worldMinX, worldMinY, worldW, worldH);
              dCtx.restore();
            }
          }
        }

        // Restore any original tiles outside blur range & drop stale extra tiles
        for (const [lKey, tile] of Array.from(target.previewTiles.entries())) {
          if (touchedKeys.has(lKey)) continue;
          const origTile = target.originalTiles.get(lKey);
          if (origTile) {
            const dCtx = tile.getContext('2d');
            if (dCtx) {
              dCtx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
              dCtx.drawImage(origTile, 0, 0);
            }
          } else {
            releaseCanvasBackingStore(tile);
            target.previewTiles.delete(lKey);
          }
        }

        releaseCanvasBackingStore(workCanvas);
      }

      this.invalidateCompositeCache();
      return true;
    }

    // Point-wise adjustment (HSL / Tone Curve / Levels / Line Extract): per-tile fast path across all target layers
    const tempTile = activeMask ? createTileCanvas() : null;
    const tempCtx = tempTile ? tempTile.getContext('2d') : null;

    for (const target of session.targets.values()) {
      for (const [lKey, tile] of Array.from(target.previewTiles.entries())) {
        if (!target.originalTiles.has(lKey)) {
          releaseCanvasBackingStore(tile);
          target.previewTiles.delete(lKey);
        }
      }

      for (const [lKey, origTile] of target.originalTiles.entries()) {
        const {tx, ty} = parseTileLocalKey(lKey);
        let dest = target.previewTiles.get(lKey);
        if (!dest) {
          dest = createTileCanvas();
          target.previewTiles.set(lKey, dest);
        }
        const dCtx = dest.getContext('2d');
        const oCtx = origTile.getContext('2d', {willReadFrequently: true});
        if (!dCtx || !oCtx) continue;

        const tileBounds: WorldBounds = {
          minX: tx * TILE_SIZE,
          minY: ty * TILE_SIZE,
          maxX: (tx + 1) * TILE_SIZE,
          maxY: (ty + 1) * TILE_SIZE,
        };
        if (activeMask && !boundsIntersect(tileBounds, activeMask.bounds)) {
          dCtx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
          dCtx.drawImage(origTile, 0, 0);
          continue;
        }

        const img = oCtx.getImageData(0, 0, TILE_SIZE, TILE_SIZE);
        applyPointAdjustmentToRgba(img.data, spec);

        if (activeMask && tempTile && tempCtx) {
          tempCtx.putImageData(img, 0, 0);
          dCtx.setTransform(1, 0, 0, 1, 0, 0);
          dCtx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
          dCtx.drawImage(origTile, 0, 0);
          dCtx.save();
          dCtx.translate(-tx * TILE_SIZE, -ty * TILE_SIZE);
          this.applyPolygonClip(dCtx, activeMask.worldPoints);
          dCtx.clearRect(
            tx * TILE_SIZE,
            ty * TILE_SIZE,
            TILE_SIZE,
            TILE_SIZE
          );
          dCtx.drawImage(tempTile, tx * TILE_SIZE, ty * TILE_SIZE);
          dCtx.restore();
        } else {
          dCtx.putImageData(img, 0, 0);
        }
      }
    }

    if (tempTile) {
      releaseCanvasBackingStore(tempTile);
    }

    this.invalidateCompositeCache();
    return true;
  }

  public setLayerAdjustmentCompareOriginal(compareOriginal: boolean): void {
    if (!this.layerAdjustmentSession) return;
    if (this.layerAdjustmentSession.compareOriginal === compareOriginal) return;
    this.layerAdjustmentSession.compareOriginal = compareOriginal;
    this.invalidateCompositeCache();
  }

  /**
   * Commits the current live adjustment preview across all target layers as ONE atomic Undo step.
   */
  public commitLayerAdjustmentSession(): boolean {
    const session = this.layerAdjustmentSession;
    if (!session) return false;
    this.layerAdjustmentSession = null;

    const entry: HistoryEntry = {tiles: new Map()};

    for (const [layerId, target] of session.targets.entries()) {
      const {originalTiles, previewTiles} = target;
      const layerMap = this.ensureLayerMap(layerId);
      const allKeys = new Set<string>([
        ...originalTiles.keys(),
        ...previewTiles.keys(),
      ]);

      for (const lKey of allKeys) {
        const {tx, ty} = parseTileLocalKey(lKey);
        this.snapshotTileForHistory(entry, layerId, tx, ty);
        const nextTile = previewTiles.get(lKey);
        const prevTile = layerMap.get(lKey);
        if (nextTile) {
          if (prevTile && prevTile !== nextTile) {
            releaseCanvasBackingStore(prevTile);
          }
          layerMap.set(lKey, nextTile);
        } else if (prevTile) {
          releaseCanvasBackingStore(prevTile);
          layerMap.delete(lKey);
        }
        this.dirtyTileKeys.add(historyTileKey(layerId, tx, ty));
      }

      for (const t of originalTiles.values()) {
        releaseCanvasBackingStore(t);
      }
      originalTiles.clear();
      previewTiles.clear();
    }
    session.targets.clear();

    this.finalizeHistoryEntry(entry);
    this.invalidateCompositeCache();
    if (this.dirtyTileKeys.size > 0 && this.persistTimer === null) {
      this.schedulePersist();
    }
    return true;
  }

  public cancelLayerAdjustmentSession(): void {
    const session = this.layerAdjustmentSession;
    if (!session) return;
    this.layerAdjustmentSession = null;
    for (const target of session.targets.values()) {
      for (const t of target.originalTiles.values()) {
        releaseCanvasBackingStore(t);
      }
      for (const t of target.previewTiles.values()) {
        releaseCanvasBackingStore(t);
      }
      target.originalTiles.clear();
      target.previewTiles.clear();
    }
    session.targets.clear();
    this.invalidateCompositeCache();
  }

  private getEffectiveLayerTileMap(
    layerId: LayerId
  ): Map<string, HTMLCanvasElement> | undefined {
    const adj = this.layerAdjustmentSession;
    if (adj && !adj.compareOriginal) {
      const target = adj.targets.get(layerId);
      if (target) return target.previewTiles;
    }
    return this.layerTiles.get(layerId);
  }

  /**
   * Extracts a 1px fringe-dilated binary alpha mask for a closed region starting at `startWorld`.
   * Supports referencing either the active layer only OR all visible layers (e.g. coloring below line art).
   */
  private computeClosedRegionMask(
    layerId: LayerId,
    startWorld: Point2D,
    viewportWorldBounds: WorldBounds,
    tolerance: number,
    layers: readonly LayerConfig[],
    referenceMode: GradientRegionReference
  ): {
    maskCanvas: HTMLCanvasElement;
    regionBounds: WorldBounds;
    gridBounds: WorldBounds;
  } | null {
    const page = this.pageBounds;
    if (
      page &&
      (startWorld.x < 0 ||
        startWorld.y < 0 ||
        startWorld.x >= page.width ||
        startWorld.y >= page.height)
    ) {
      return null;
    }

    const minX = page
      ? 0
      : Math.floor(Math.min(viewportWorldBounds.minX, startWorld.x - 16));
    const minY = page
      ? 0
      : Math.floor(Math.min(viewportWorldBounds.minY, startWorld.y - 16));
    const maxX = page
      ? page.width
      : Math.ceil(Math.max(viewportWorldBounds.maxX, startWorld.x + 16));
    const maxY = page
      ? page.height
      : Math.ceil(Math.max(viewportWorldBounds.maxY, startWorld.y + 16));

    const worldW = Math.max(1, maxX - minX);
    const worldH = Math.max(1, maxY - minY);

    const maxDim = 1200;
    const scale = Math.min(1, maxDim / Math.max(worldW, worldH));
    const gridW = Math.max(1, Math.round(worldW * scale));
    const gridH = Math.max(1, Math.round(worldH * scale));

    const workCanvas = document.createElement('canvas');
    workCanvas.width = gridW;
    workCanvas.height = gridH;
    const wCtx = workCanvas.getContext('2d', {willReadFrequently: true});
    if (!wCtx) return null;

    const tileRange = getTileRangeForBounds({minX, minY, maxX, maxY});
    wCtx.save();
    wCtx.scale(scale, scale);
    wCtx.translate(-minX, -minY);

    if (referenceMode === 'all') {
      const tempPool: HTMLCanvasElement[] = [];
      try {
        this.compositeLayerTree({
          destCtx: wCtx,
          canvasW: gridW,
          canvasH: gridH,
          layers,
          parentId: '',
          applyTransform: (c) => {
            c.setTransform(scale, 0, 0, scale, -minX * scale, -minY * scale);
          },
          renderLayerContent: (c, layer, opacity, compositeOp) => {
            const tileMap = this.layerTiles.get(layer.id);
            if (!tileMap || tileMap.size === 0) return;
            c.save();
            c.globalAlpha = opacity;
            c.globalCompositeOperation = compositeOp;
            this.drawTileMapSeamless(c, tileMap, tileRange, {
              maxStitchDim: 3072,
              desiredScreenScale: scale,
            });
            c.restore();
          },
          tileRange,
          ephemeralPool: tempPool,
        });
      } finally {
        for (const sc of tempPool) {
          releaseCanvasBackingStore(sc);
        }
      }
    } else {
      const layerMap = this.layerTiles.get(layerId);
      this.drawTileMapSeamless(wCtx, layerMap, tileRange, {
        maxStitchDim: 3072,
        desiredScreenScale: scale,
      });
    }
    wCtx.restore();

    const sx = clamp(Math.floor((startWorld.x - minX) * scale), 0, gridW - 1);
    const sy = clamp(Math.floor((startWorld.y - minY) * scale), 0, gridH - 1);

    const srcData = wCtx.getImageData(0, 0, gridW, gridH).data;
    const startIdx = (sy * gridW + sx) * 4;
    const sr = srcData[startIdx];
    const sg = srcData[startIdx + 1];
    const sb = srcData[startIdx + 2];
    const sa = srcData[startIdx + 3];

    const tol = clamp(tolerance, 0, 120) * 2.55;
    const visited = new Uint8Array(gridW * gridH);
    const filled = new Uint8Array(gridW * gridH);

    const matchesTarget = (pixelOffset: number): boolean => {
      const idx = pixelOffset * 4;
      const a = srcData[idx + 3];
      if (sa < 12) {
        return a <= Math.max(24, tol * 0.7);
      }
      if (a < 12) return false;
      const dr = Math.abs(srcData[idx] - sr);
      const dg = Math.abs(srcData[idx + 1] - sg);
      const db = Math.abs(srcData[idx + 2] - sb);
      const da = Math.abs(a - sa);
      return dr <= tol && dg <= tol && db <= tol && da <= tol + 24;
    };

    const stack: number[] = [sx, sy];
    let filledCount = 0;

    while (stack.length > 0) {
      const cy = stack.pop()!;
      let cx = stack.pop()!;
      const rowOffset = cy * gridW;

      while (cx >= 0 && !visited[rowOffset + cx] && matchesTarget(rowOffset + cx)) {
        cx--;
      }
      cx++;

      let spanAbove = false;
      let spanBelow = false;

      while (
        cx < gridW &&
        !visited[rowOffset + cx] &&
        matchesTarget(rowOffset + cx)
      ) {
        const idx = rowOffset + cx;
        visited[idx] = 1;
        filled[idx] = 1;
        filledCount++;

        if (cy > 0) {
          const upIdx = idx - gridW;
          const upMatch = !visited[upIdx] && matchesTarget(upIdx);
          if (!spanAbove && upMatch) {
            stack.push(cx, cy - 1);
            spanAbove = true;
          } else if (spanAbove && !upMatch) {
            spanAbove = false;
          }
        }
        if (cy < gridH - 1) {
          const downIdx = idx + gridW;
          const downMatch = !visited[downIdx] && matchesTarget(downIdx);
          if (!spanBelow && downMatch) {
            stack.push(cx, cy + 1);
            spanBelow = true;
          } else if (spanBelow && !downMatch) {
            spanBelow = false;
          }
        }
        cx++;
      }
    }

    if (filledCount === 0) return null;

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = gridW;
    maskCanvas.height = gridH;
    const mCtx = maskCanvas.getContext('2d');
    if (!mCtx) return null;
    const outImg = mCtx.createImageData(gridW, gridH);
    const out = outImg.data;

    let minGx = gridW;
    let minGy = gridH;
    let maxGx = 0;
    let maxGy = 0;

    for (let y = 0; y < gridH; y++) {
      const row = y * gridW;
      for (let x = 0; x < gridW; x++) {
        const i = row + x;
        let on = filled[i] === 1;
        if (!on) {
          if (
            (x > 0 && filled[i - 1]) ||
            (x < gridW - 1 && filled[i + 1]) ||
            (y > 0 && filled[i - gridW]) ||
            (y < gridH - 1 && filled[i + gridW])
          ) {
            on = true;
          }
        }
        if (on) {
          const p = i * 4;
          out[p] = 255;
          out[p + 1] = 255;
          out[p + 2] = 255;
          out[p + 3] = 255;
          if (x < minGx) minGx = x;
          if (x > maxGx) maxGx = x;
          if (y < minGy) minGy = y;
          if (y > maxGy) maxGy = y;
        }
      }
    }
    mCtx.putImageData(outImg, 0, 0);

    const invScale = 1 / scale;
    const regionBounds: WorldBounds = {
      minX: Math.max(minX, Math.floor(minX + minGx * invScale) - 2),
      minY: Math.max(minY, Math.floor(minY + minGy * invScale) - 2),
      maxX: Math.min(maxX, Math.ceil(minX + (maxGx + 1) * invScale) + 2),
      maxY: Math.min(maxY, Math.ceil(minY + (maxGy + 1) * invScale) + 2),
    };

    return {
      maskCanvas,
      regionBounds,
      gridBounds: {minX, minY, maxX, maxY},
    };
  }

  public beginGradientSession(options: {
    layerId: LayerId;
    startWorld: Point2D;
    endWorld: Point2D;
    shape: GradientShape;
    stops: readonly GradientStop[];
    opacity: number;
    scope: GradientScope;
    viewportWorldBounds: WorldBounds;
    layers: readonly LayerConfig[];
    regionReference: GradientRegionReference;
    regionTolerance: number;
  }): {
    ok: boolean;
    resolvedScope?: 'selection' | 'area' | 'region';
    reason?: string;
  } {
    const page = this.pageBounds;
    const sortedStops = sortGradientStops(options.stops);
    const safeOpacity = clamp(options.opacity, 0.05, 1);

    // 1) Active Selection takes highest priority
    if (this.selectionMask && this.selectionMask.worldPoints.length >= 3) {
      let targetBounds: WorldBounds = {...this.selectionMask.bounds};
      if (page) {
        targetBounds = {
          minX: Math.max(0, targetBounds.minX),
          minY: Math.max(0, targetBounds.minY),
          maxX: Math.min(page.width, targetBounds.maxX),
          maxY: Math.min(page.height, targetBounds.maxY),
        };
        if (
          targetBounds.maxX <= targetBounds.minX ||
          targetBounds.maxY <= targetBounds.minY
        ) {
          return {ok: false, reason: '選択範囲が用紙の外側にあります'};
        }
      }
      this.activeGradientSession = {
        layerId: options.layerId,
        startWorld: {...options.startWorld},
        endWorld: {...options.endWorld},
        shape: options.shape,
        stops: sortedStops,
        opacity: safeOpacity,
        resolvedScope: 'selection',
        targetBounds,
        clipPolygon: this.selectionMask.worldPoints.map((p) => ({...p})),
        regionMaskCanvas: null,
        regionGridBounds: null,
      };
      return {ok: true, resolvedScope: 'selection'};
    }

    // 2) Closed Region (flood-fill mask computed once at drag start)
    if (options.scope === 'region') {
      const region = this.computeClosedRegionMask(
        options.layerId,
        options.startWorld,
        options.viewportWorldBounds,
        options.regionTolerance,
        options.layers,
        options.regionReference
      );
      if (!region) {
        return {
          ok: false,
          reason: page
            ? '用紙内の塗りつぶし可能な閉領域が見つかりませんでした'
            : '閉じた領域が見つかりませんでした',
        };
      }
      this.activeGradientSession = {
        layerId: options.layerId,
        startWorld: {...options.startWorld},
        endWorld: {...options.endWorld},
        shape: options.shape,
        stops: sortedStops,
        opacity: safeOpacity,
        resolvedScope: 'region',
        targetBounds: region.regionBounds,
        clipPolygon: null,
        regionMaskCanvas: region.maskCanvas,
        regionGridBounds: region.gridBounds,
      };
      return {ok: true, resolvedScope: 'region'};
    }

    // 3) Whole Page (ShiroBook) OR Snapshot of Visible Viewport (ShiroBoard)
    const targetBounds: WorldBounds = page
      ? {minX: 0, minY: 0, maxX: page.width, maxY: page.height}
      : {
          minX: Math.floor(options.viewportWorldBounds.minX),
          minY: Math.floor(options.viewportWorldBounds.minY),
          maxX: Math.ceil(options.viewportWorldBounds.maxX),
          maxY: Math.ceil(options.viewportWorldBounds.maxY),
        };

    this.activeGradientSession = {
      layerId: options.layerId,
      startWorld: {...options.startWorld},
      endWorld: {...options.endWorld},
      shape: options.shape,
      stops: sortedStops,
      opacity: safeOpacity,
      resolvedScope: 'area',
      targetBounds,
      clipPolygon: null,
      regionMaskCanvas: null,
      regionGridBounds: null,
    };
    return {ok: true, resolvedScope: 'area'};
  }

  public updateGradientSession(patch: {
    startWorld?: Point2D;
    endWorld?: Point2D;
    shape?: GradientShape;
    stops?: readonly GradientStop[];
    opacity?: number;
  }): boolean {
    const s = this.activeGradientSession;
    if (!s) return false;
    if (patch.startWorld) s.startWorld = {...patch.startWorld};
    if (patch.endWorld) s.endWorld = {...patch.endWorld};
    if (patch.shape) s.shape = patch.shape;
    if (patch.stops) s.stops = sortGradientStops(patch.stops);
    if (patch.opacity !== undefined) s.opacity = clamp(patch.opacity, 0.05, 1);
    return true;
  }

  public hasActiveGradientSession(): boolean {
    return this.activeGradientSession !== null;
  }

  public cancelGradientSession(): void {
    this.activeGradientSession = null;
  }

  private buildMaskedGradientCanvas(
    session: NonNullable<InfiniteCanvasEngine['activeGradientSession']>
  ): HTMLCanvasElement | null {
    const mask = session.regionMaskCanvas;
    const gridBounds = session.regionGridBounds;
    if (!mask || !gridBounds) return null;

    if (!this.gradientMaskScratchCanvas) {
      this.gradientMaskScratchCanvas = document.createElement('canvas');
    }
    const scratch = this.gradientMaskScratchCanvas;
    if (scratch.width !== mask.width || scratch.height !== mask.height) {
      scratch.width = mask.width;
      scratch.height = mask.height;
    }
    const sCtx = scratch.getContext('2d');
    if (!sCtx) return null;

    const worldW = Math.max(1, gridBounds.maxX - gridBounds.minX);
    const worldH = Math.max(1, gridBounds.maxY - gridBounds.minY);
    const scaleX = mask.width / worldW;
    const scaleY = mask.height / worldH;

    sCtx.save();
    sCtx.setTransform(1, 0, 0, 1, 0, 0);
    sCtx.globalAlpha = 1;
    sCtx.globalCompositeOperation = 'copy';
    sCtx.drawImage(mask, 0, 0);

    sCtx.globalCompositeOperation = 'source-in';
    sCtx.scale(scaleX, scaleY);
    sCtx.translate(-gridBounds.minX, -gridBounds.minY);
    sCtx.fillStyle = buildCanvasGradient(
      sCtx,
      session.shape,
      session.startWorld.x,
      session.startWorld.y,
      session.endWorld.x,
      session.endWorld.y,
      session.stops,
      session.opacity
    );
    sCtx.fillRect(gridBounds.minX, gridBounds.minY, worldW, worldH);
    sCtx.restore();

    return scratch;
  }

  private renderGradientSessionOnWorldCtx(
    ctx: CanvasRenderingContext2D,
    session: NonNullable<InfiniteCanvasEngine['activeGradientSession']>,
    layerOpacity: number
  ): void {
    ctx.save();
    ctx.globalAlpha = layerOpacity;

    if (session.regionMaskCanvas && session.regionGridBounds) {
      const masked = this.buildMaskedGradientCanvas(session);
      if (masked) {
        const gb = session.regionGridBounds;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(
          masked,
          gb.minX,
          gb.minY,
          gb.maxX - gb.minX,
          gb.maxY - gb.minY
        );
      }
      ctx.restore();
      return;
    }

    if (session.clipPolygon && session.clipPolygon.length >= 3) {
      this.applyPolygonClip(ctx, session.clipPolygon);
    }

    const tb = session.targetBounds;
    ctx.fillStyle = buildCanvasGradient(
      ctx,
      session.shape,
      session.startWorld.x,
      session.startWorld.y,
      session.endWorld.x,
      session.endWorld.y,
      session.stops,
      session.opacity
    );
    ctx.fillRect(tb.minX, tb.minY, tb.maxX - tb.minX, tb.maxY - tb.minY);
    ctx.restore();
  }

  public commitGradientSession(): boolean {
    const session = this.activeGradientSession;
    if (!session) return false;
    this.activeGradientSession = null;

    const tb = session.targetBounds;
    if (tb.maxX <= tb.minX || tb.maxY <= tb.minY) {
      return false;
    }

    const entry: HistoryEntry = {tiles: new Map()};

    if (session.regionMaskCanvas && session.regionGridBounds) {
      const masked = this.buildMaskedGradientCanvas(session);
      if (!masked) return false;
      const gb = session.regionGridBounds;
      const gw = gb.maxX - gb.minX;
      const gh = gb.maxY - gb.minY;

      this.drawAcrossTiles(
        session.layerId,
        tb,
        entry,
        null,
        (tileCtx) => {
          tileCtx.imageSmoothingEnabled = true;
          tileCtx.imageSmoothingQuality = 'high';
          tileCtx.drawImage(masked, gb.minX, gb.minY, gw, gh);
        },
        true
      );
    } else {
      const hasClip = Boolean(
        session.clipPolygon && session.clipPolygon.length >= 3
      );
      this.drawAcrossTiles(
        session.layerId,
        tb,
        entry,
        null,
        (tileCtx) => {
          if (hasClip && session.clipPolygon) {
            this.applyPolygonClip(tileCtx, session.clipPolygon);
          }
          tileCtx.fillStyle = buildCanvasGradient(
            tileCtx,
            session.shape,
            session.startWorld.x,
            session.startWorld.y,
            session.endWorld.x,
            session.endWorld.y,
            session.stops,
            session.opacity
          );
          tileCtx.fillRect(
            tb.minX,
            tb.minY,
            tb.maxX - tb.minX,
            tb.maxY - tb.minY
          );
        },
        true
      );
    }

    this.finalizeHistoryEntry(entry);
    return true;
  }

  private drawBoardGrid(
    ctx: CanvasRenderingContext2D,
    worldBounds: WorldBounds,
    screenScale: number,
    grid?: BoardGridSettings
  ): void {
    if (!grid || !grid.visible || grid.opacity <= 0) return;

    const safeScale = Math.max(0.05, screenScale);
    const density = this.pageBounds ? 1 : this.worldDensityScale;
    const baseSpacing = clamp(Math.round(grid.spacing || 40), 16, 160) * density;
    const minScreenGap = grid.type === 'dot' ? 10 : 8;

    let step = baseSpacing;
    while (step * safeScale < minScreenGap && step < baseSpacing * 64) {
      step *= 2;
    }

    const spanX = Math.max(1, worldBounds.maxX - worldBounds.minX);
    const spanY = Math.max(1, worldBounds.maxY - worldBounds.minY);
    const maxLinesPerAxis = grid.type === 'dot' ? 140 : 320;
    while (
      (spanX / step > maxLinesPerAxis || spanY / step > maxLinesPerAxis) &&
      step < baseSpacing * 256
    ) {
      step *= 2;
    }

    const startX = Math.floor(worldBounds.minX / step) * step;
    const endX = Math.ceil(worldBounds.maxX / step) * step;
    const startY = Math.floor(worldBounds.minY / step) * step;
    const endY = Math.ceil(worldBounds.maxY / step) * step;

    ctx.save();
    ctx.globalAlpha = clamp(grid.opacity, 0.05, 1);

    if (grid.type === 'grid' || grid.type === 'ruled') {
      ctx.strokeStyle = grid.color;
      ctx.lineWidth = 1 / safeScale;
      ctx.beginPath();

      if (grid.type === 'grid') {
        for (let x = startX; x <= endX; x += step) {
          ctx.moveTo(x, worldBounds.minY);
          ctx.lineTo(x, worldBounds.maxY);
        }
      }
      for (let y = startY; y <= endY; y += step) {
        ctx.moveTo(worldBounds.minX, y);
        ctx.lineTo(worldBounds.maxX, y);
      }

      ctx.stroke();
    } else if (grid.type === 'dot') {
      ctx.fillStyle = grid.color;
      const dotRadius =
        clamp(1.25 * Math.sqrt(Math.max(0.25, safeScale)), 1.0, 2.2) /
        safeScale;
      ctx.beginPath();
      for (let y = startY; y <= endY; y += step) {
        for (let x = startX; x <= endX; x += step) {
          ctx.moveTo(x + dotRadius, y);
          ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
        }
      }
      ctx.fill();
    }

    ctx.restore();
  }

  private getViewportContext(
    canvas: HTMLCanvasElement,
    desynchronized: boolean
  ): CanvasRenderingContext2D | null {
    const cached = this.viewportCtxCache.get(canvas);
    if (cached) return cached;

    let ctx: CanvasRenderingContext2D | null = null;
    if (desynchronized) {
      try {
        ctx = canvas.getContext('2d', {
          alpha: false,
          desynchronized: true,
        });
      } catch {
        ctx = null;
      }
    }
    if (!ctx) {
      try {
        ctx = canvas.getContext('2d', {alpha: false});
      } catch {
        ctx = canvas.getContext('2d');
      }
    }
    if (ctx) {
      this.viewportCtxCache.set(canvas, ctx);
    }
    return ctx;
  }

  private renderBackgroundAndGrid(
    ctx: CanvasRenderingContext2D,
    vw: number,
    vh: number,
    dpr: number,
    camera: CameraState,
    visibleBounds: WorldBounds,
    backgroundColor: string,
    grid?: BoardGridSettings
  ): void {
    const page = this.pageBounds;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = page ? '#E4E4E7' : backgroundColor;
    ctx.fillRect(0, 0, vw, vh);

    const flipX = camera.flipHorizontal ? -1 : 1;
    ctx.translate(vw / 2, vh / 2);
    ctx.scale(flipX * camera.zoom, camera.zoom);
    ctx.rotate(camera.rotation);
    ctx.translate(-camera.x, -camera.y);

    if (page) {
      // Studio desk drop shadow & crisp paper sheet frame
      ctx.save();
      ctx.shadowColor = 'rgba(24, 24, 27, 0.14)';
      ctx.shadowBlur = 28;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 8;
      ctx.fillStyle = backgroundColor || '#FFFFFF';
      ctx.fillRect(0, 0, page.width, page.height);
      ctx.restore();

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, page.width, page.height);
      ctx.clip();
      const pageVisibleBounds: WorldBounds = {
        minX: Math.max(0, visibleBounds.minX),
        minY: Math.max(0, visibleBounds.minY),
        maxX: Math.min(page.width, visibleBounds.maxX),
        maxY: Math.min(page.height, visibleBounds.maxY),
      };
      this.drawBoardGrid(ctx, pageVisibleBounds, camera.zoom, grid);
      ctx.restore();

      const isFullBleedCoveringViewport =
        Math.abs(camera.rotation) < 1e-4 &&
        visibleBounds.minX >= -0.5 &&
        visibleBounds.minY >= -0.5 &&
        visibleBounds.maxX <= page.width + 0.5 &&
        visibleBounds.maxY <= page.height + 0.5;

      if (!isFullBleedCoveringViewport) {
        ctx.save();
        ctx.strokeStyle = 'rgba(24, 24, 27, 0.14)';
        ctx.lineWidth = Math.max(0.75, 1 / camera.zoom);
        ctx.strokeRect(0, 0, page.width, page.height);
        ctx.restore();
      }
      return;
    }

    this.drawBoardGrid(ctx, visibleBounds, camera.zoom, grid);

    // Subtle luminance-adaptive origin anchor mark at world (0,0)
    const bgRgb = hexToRgb(backgroundColor);
    const luminance = 0.299 * bgRgb.r + 0.587 * bgRgb.g + 0.114 * bgRgb.b;
    const crossHalf = 10 / camera.zoom;
    ctx.save();
    ctx.strokeStyle =
      luminance < 128
        ? 'rgba(255, 255, 255, 0.24)'
        : 'rgba(24, 24, 27, 0.14)';
    ctx.lineWidth = 1 / camera.zoom;
    ctx.beginPath();
    ctx.moveTo(-crossHalf, 0);
    ctx.lineTo(crossHalf, 0);
    ctx.moveTo(0, -crossHalf);
    ctx.lineTo(0, crossHalf);
    ctx.stroke();
    ctx.restore();
  }

  private buildActiveLayerCache(
    existingCanvas: HTMLCanvasElement | undefined,
    layerId: LayerId,
    visibleTileRange: {
      minTx: number;
      maxTx: number;
      minTy: number;
      maxTy: number;
    },
    screenScale: number
  ): StrokeActiveLayerCache | null {
    let minTx = visibleTileRange.minTx;
    let maxTx = visibleTileRange.maxTx;
    let minTy = visibleTileRange.minTy;
    let maxTy = visibleTileRange.maxTy;
    if (this.pageBounds) {
      const pageMaxTx = Math.floor(
        Math.max(0, this.pageBounds.width - 1) / TILE_SIZE
      );
      const pageMaxTy = Math.floor(
        Math.max(0, this.pageBounds.height - 1) / TILE_SIZE
      );
      minTx = Math.max(0, minTx);
      minTy = Math.max(0, minTy);
      maxTx = Math.min(pageMaxTx, maxTx);
      maxTy = Math.min(pageMaxTy, maxTy);
    }
    if (minTx > maxTx || minTy > maxTy) return null;

    const cols = maxTx - minTx + 1;
    const rows = maxTy - minTy + 1;
    const maxStitchDim = 2560;
    let div = 1;
    while (
      div < 32 &&
      (cols * (TILE_SIZE / div) > maxStitchDim ||
        rows * (TILE_SIZE / div) > maxStitchDim)
    ) {
      div *= 2;
    }
    if (screenScale > 0) {
      while (
        div < 16 &&
        1 / (div * 2) >= screenScale * 1.15 &&
        TILE_SIZE / (div * 2) >= 32
      ) {
        div *= 2;
      }
    }

    const tileStep = TILE_SIZE / div;
    const width = cols * tileStep;
    const height = rows * tileStep;

    const canvas = existingCanvas ?? document.createElement('canvas');
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    const aCtx = canvas.getContext('2d');
    if (!aCtx) return null;

    aCtx.setTransform(1, 0, 0, 1, 0, 0);
    aCtx.globalAlpha = 1;
    aCtx.globalCompositeOperation = 'source-over';
    aCtx.clearRect(0, 0, width, height);

    const tileMap = this.layerTiles.get(layerId);
    if (tileMap && tileMap.size > 0) {
      if (div === 1) {
        aCtx.imageSmoothingEnabled = false;
      } else {
        aCtx.imageSmoothingEnabled = true;
        aCtx.imageSmoothingQuality = 'medium';
      }
      for (let ty = minTy; ty <= maxTy; ty++) {
        for (let tx = minTx; tx <= maxTx; tx++) {
          const tile = tileMap.get(tileLocalKey(tx, ty));
          if (!tile) continue;
          const dx = (tx - minTx) * tileStep;
          const dy = (ty - minTy) * tileStep;
          if (div === 1) {
            aCtx.drawImage(tile, dx, dy);
          } else {
            aCtx.drawImage(
              tile,
              0,
              0,
              TILE_SIZE,
              TILE_SIZE,
              dx,
              dy,
              tileStep,
              tileStep
            );
          }
        }
      }
    }

    return {
      canvas,
      minTx,
      maxTx,
      minTy,
      maxTy,
      div,
      tileStep,
      width,
      height,
    };
  }

  private syncActiveLayerCache(
    activeCache: StrokeActiveLayerCache,
    layerId: LayerId
  ): void {
    if (this.activeStrokeDirtyTileKeys.size === 0) return;
    const aCtx = activeCache.canvas.getContext('2d');
    if (!aCtx) return;

    const tileMap = this.layerTiles.get(layerId);
    const {minTx, maxTx, minTy, maxTy, div, tileStep} = activeCache;

    aCtx.save();
    aCtx.setTransform(1, 0, 0, 1, 0, 0);
    aCtx.globalAlpha = 1;
    aCtx.globalCompositeOperation = 'source-over';
    if (div === 1) {
      aCtx.imageSmoothingEnabled = false;
    } else {
      aCtx.imageSmoothingEnabled = true;
      aCtx.imageSmoothingQuality = 'medium';
    }

    for (const localKey of this.activeStrokeDirtyTileKeys) {
      const {tx, ty} = parseTileLocalKey(localKey);
      if (tx < minTx || tx > maxTx || ty < minTy || ty > maxTy) continue;
      const dx = (tx - minTx) * tileStep;
      const dy = (ty - minTy) * tileStep;
      aCtx.clearRect(dx, dy, tileStep, tileStep);
      const tile = tileMap?.get(localKey);
      if (tile) {
        if (div === 1) {
          aCtx.drawImage(tile, dx, dy);
        } else {
          aCtx.drawImage(
            tile,
            0,
            0,
            TILE_SIZE,
            TILE_SIZE,
            dx,
            dy,
            tileStep,
            tileStep
          );
        }
      }
    }
    aCtx.restore();
    this.activeStrokeDirtyTileKeys.clear();
  }

  private acquireCompositeScratch(
    w: number,
    h: number,
    ephemeralPool?: HTMLCanvasElement[]
  ): HTMLCanvasElement {
    const safeW = Math.max(1, Math.round(w));
    const safeH = Math.max(1, Math.round(h));
    if (ephemeralPool) {
      const c = document.createElement('canvas');
      c.width = safeW;
      c.height = safeH;
      ephemeralPool.push(c);
      return c;
    }
    let c = this.compositeScratchPool.pop();
    if (!c) {
      c = document.createElement('canvas');
    }
    if (c.width !== safeW || c.height !== safeH) {
      c.width = safeW;
      c.height = safeH;
    }
    return c;
  }

  private releaseCompositeScratch(
    canvas: HTMLCanvasElement,
    ephemeralPool?: HTMLCanvasElement[]
  ): void {
    if (ephemeralPool) {
      // Ephemeral canvases are released in the caller's finally block
      return;
    }
    if (this.compositeScratchPool.length < 8) {
      this.compositeScratchPool.push(canvas);
    } else {
      releaseCanvasBackingStore(canvas);
    }
  }

  /**
   * Unified multi-level recursive layer/folder compositor shared by live viewport
   * rendering, PNG/JPEG exports, thumbnails, eyedropper, closed-region fill, and folder merge.
   *
   * Rules (strictly aligned with Qt ShiroBook):
   * - Groups consecutive `clipToBelow === true` siblings onto the preceding base sibling
   *   (the bottom-most element inside a folder NEVER clips outside its folder).
   * - Hidden or opacity<=0 folders skip their entire subtree.
   * - Fast path: a normal folder (`blendMode === 'normal' && opacity >= 0.999`) with no
   *   clipped children renders directly to `destCtx` with ZERO temporary canvas allocation.
   * - Non-normal / semi-transparent folders and clipping groups render to transparent
   *   offscreen scratch canvases, apply `destination-in` with the base alpha mask for
   *   clipped groups, and composite onto `destCtx` with the base/folder blend mode & opacity.
   */
  private compositeLayerTree(params: {
    destCtx: CanvasRenderingContext2D;
    canvasW: number;
    canvasH: number;
    layers: readonly LayerConfig[];
    parentId: string;
    applyTransform: (ctx: CanvasRenderingContext2D) => void;
    renderLayerContent: (
      ctx: CanvasRenderingContext2D,
      layer: LayerConfig,
      opacity: number,
      compositeOp: GlobalCompositeOperation
    ) => void;
    tileRange: {minTx: number; maxTx: number; minTy: number; maxTy: number};
    ephemeralPool?: HTMLCanvasElement[];
    includeLayerPredicate?: (layer: LayerConfig) => boolean;
  }): void {
    const {
      destCtx,
      canvasW,
      canvasH,
      layers,
      parentId,
      applyTransform,
      renderLayerContent,
      ephemeralPool,
      includeLayerPredicate,
    } = params;

    const siblings = layers.filter(
      (l) => (l.parentFolderId ?? '') === parentId
    );
    if (siblings.length === 0) return;

    const renderIsolatedNode = (
      node: LayerConfig,
      targetCtx: CanvasRenderingContext2D,
      opacity: number,
      compositeOp: GlobalCompositeOperation
    ): void => {
      if (!node.isFolder) {
        if (includeLayerPredicate && !includeLayerPredicate(node)) return;
        targetCtx.save();
        applyTransform(targetCtx);
        renderLayerContent(targetCtx, node, opacity, compositeOp);
        targetCtx.restore();
        return;
      }

      // Fast path for normal opaque pass-through folder when compositing with normal op & opacity 1
      if (compositeOp === 'source-over' && opacity >= 0.999) {
        this.compositeLayerTree({
          ...params,
          destCtx: targetCtx,
          parentId: node.id,
        });
        return;
      }

      const folderCanvas = this.acquireCompositeScratch(
        canvasW,
        canvasH,
        ephemeralPool
      );
      const fCtx = folderCanvas.getContext('2d');
      if (fCtx) {
        fCtx.setTransform(1, 0, 0, 1, 0, 0);
        fCtx.clearRect(0, 0, canvasW, canvasH);
        this.compositeLayerTree({
          ...params,
          destCtx: fCtx,
          parentId: node.id,
        });

        targetCtx.save();
        targetCtx.setTransform(1, 0, 0, 1, 0, 0);
        targetCtx.globalAlpha = opacity;
        targetCtx.globalCompositeOperation = compositeOp;
        targetCtx.drawImage(folderCanvas, 0, 0);
        targetCtx.restore();
      }
      this.releaseCompositeScratch(folderCanvas, ephemeralPool);
    };

    let idx = 0;
    while (idx < siblings.length) {
      const base = siblings[idx];
      let groupEnd = idx + 1;
      // Collect consecutive clipToBelow siblings attached to this base
      while (groupEnd < siblings.length && siblings[groupEnd].clipToBelow) {
        groupEnd += 1;
      }

      const hasClippedChildren = groupEnd > idx + 1;

      if (!base.visible || base.opacity <= 0) {
        // Hidden base hides its clipped children as well
        idx = groupEnd;
        continue;
      }

      const baseOp = layerBlendModeToCompositeOp(base.blendMode);
      const baseOpacity = clamp(base.opacity, 0, 1);

      if (!hasClippedChildren) {
        renderIsolatedNode(base, destCtx, baseOpacity, baseOp);
        idx = groupEnd;
        continue;
      }

      // Check if any clipped child is actually visible; if none, skip clipping offscreen overhead!
      let hasVisibleClipped = false;
      for (let c = idx + 1; c < groupEnd; c++) {
        const child = siblings[c];
        if (child.visible && child.opacity > 0) {
          hasVisibleClipped = true;
          break;
        }
      }
      if (!hasVisibleClipped) {
        renderIsolatedNode(base, destCtx, baseOpacity, baseOp);
        idx = groupEnd;
        continue;
      }

      // Clipping group: render base into transparent offscreen baseCanvas, composite clipped children
      // onto groupCanvas with their own blendMode & opacity, mask via destination-in, then composite
      // groupCanvas onto destCtx with base's blendMode & opacity.
      const baseCanvas = this.acquireCompositeScratch(
        canvasW,
        canvasH,
        ephemeralPool
      );
      const groupCanvas = this.acquireCompositeScratch(
        canvasW,
        canvasH,
        ephemeralPool
      );
      const bCtx = baseCanvas.getContext('2d');
      const gCtx = groupCanvas.getContext('2d');

      if (bCtx && gCtx) {
        bCtx.setTransform(1, 0, 0, 1, 0, 0);
        bCtx.clearRect(0, 0, canvasW, canvasH);
        renderIsolatedNode(base, bCtx, 1, 'source-over');

        gCtx.setTransform(1, 0, 0, 1, 0, 0);
        gCtx.clearRect(0, 0, canvasW, canvasH);
        gCtx.globalAlpha = 1;
        gCtx.globalCompositeOperation = 'source-over';
        gCtx.drawImage(baseCanvas, 0, 0);

        for (let c = idx + 1; c < groupEnd; c++) {
          const child = siblings[c];
          if (!child.visible || child.opacity <= 0) continue;
          const childOp = layerBlendModeToCompositeOp(child.blendMode);
          const childOpacity = clamp(child.opacity, 0, 1);
          renderIsolatedNode(child, gCtx, childOpacity, childOp);
        }

        // Apply base alpha mask strictly to clipped group
        gCtx.save();
        gCtx.setTransform(1, 0, 0, 1, 0, 0);
        gCtx.globalAlpha = 1;
        gCtx.globalCompositeOperation = 'destination-in';
        gCtx.drawImage(baseCanvas, 0, 0);
        gCtx.restore();

        destCtx.save();
        destCtx.setTransform(1, 0, 0, 1, 0, 0);
        destCtx.globalAlpha = baseOpacity;
        destCtx.globalCompositeOperation = baseOp;
        destCtx.drawImage(groupCanvas, 0, 0);
        destCtx.restore();
      }

      this.releaseCompositeScratch(groupCanvas, ephemeralPool);
      this.releaseCompositeScratch(baseCanvas, ephemeralPool);
      idx = groupEnd;
    }
  }

  private renderSingleLayerLive(
    ctx: CanvasRenderingContext2D,
    layer: LayerConfig,
    camera: CameraState,
    visibleTileRange: {
      minTx: number;
      maxTx: number;
      minTy: number;
      maxTy: number;
    },
    screenScale: number,
    activeLayerCache?: StrokeActiveLayerCache | null,
    overrideOpacity?: number,
    overrideCompositeOp?: GlobalCompositeOperation,
    viewportCanvasDims?: {
      w: number;
      h: number;
      applyTransform: (c: CanvasRenderingContext2D) => void;
    }
  ): void {
    const tileMap = this.getEffectiveLayerTileMap(layer.id);
    const effOpacity =
      overrideOpacity !== undefined ? overrideOpacity : layer.opacity;
    const effOp =
      overrideCompositeOp !== undefined
        ? overrideCompositeOp
        : layerBlendModeToCompositeOp(layer.blendMode);

    const hasInkPreview = Boolean(
      this.activeStroke &&
        this.activeStroke.layerId === layer.id &&
        this.activeStroke.inkBufferTiles
    );
    const hasWatercolorPreview = Boolean(
      this.activeStroke &&
        this.activeStroke.layerId === layer.id &&
        this.activeStroke.watercolorTiles
    );
    const hasAirbrushPreview = Boolean(
      this.activeStroke &&
        this.activeStroke.layerId === layer.id &&
        this.activeStroke.airbrushPreviewTiles
    );
    const hasChasePreview = Boolean(
      this.activeStroke &&
        this.activeStroke.layerId === layer.id &&
        this.activeStroke.hasMoved &&
        this.activeStroke.tool === 'pen' &&
        this.activeStroke.globalPressure.lowLatencyPreview
    );
    const hasGradientPreview = Boolean(
      this.activeGradientSession &&
        this.activeGradientSession.layerId === layer.id
    );
    const floatingEntry = this.floatingTransform?.entries.get(layer.id);
    const hasFloatingPreview = Boolean(
      this.floatingTransform && floatingEntry && floatingEntry.hasPixels
    );

    // When alphaLock is active AND there are transient live previews (watercolor,
    // semi-transparent ink, airbrush coverage buffer, chase tip, or gradient), isolate
    // onto a scratch canvas so transient previews respect existing layer alpha via source-atop.
    if (
      layer.alphaLock &&
      viewportCanvasDims &&
      (hasInkPreview ||
        hasWatercolorPreview ||
        hasAirbrushPreview ||
        hasChasePreview ||
        hasGradientPreview)
    ) {
      const scratch = this.acquireCompositeScratch(
        viewportCanvasDims.w,
        viewportCanvasDims.h
      );
      const sCtx = scratch.getContext('2d');
      if (sCtx) {
        sCtx.setTransform(1, 0, 0, 1, 0, 0);
        sCtx.clearRect(0, 0, viewportCanvasDims.w, viewportCanvasDims.h);
        sCtx.save();
        viewportCanvasDims.applyTransform(sCtx);
        sCtx.globalAlpha = 1;
        sCtx.globalCompositeOperation = 'source-over';
        this.drawTileMapSeamless(sCtx, tileMap, visibleTileRange, {
          maxStitchDim: 2560,
          desiredScreenScale: screenScale,
        });

        sCtx.globalCompositeOperation = 'source-atop';
        if (hasInkPreview && this.activeStroke?.inkBufferTiles) {
          sCtx.globalAlpha = clamp(this.activeStroke.settings.opacity, 0.05, 1);
          this.drawTileMapSeamless(
            sCtx,
            this.activeStroke.inkBufferTiles,
            visibleTileRange,
            {maxStitchDim: 2560, desiredScreenScale: screenScale}
          );
        }
        if (hasWatercolorPreview && this.activeStroke?.watercolorTiles) {
          sCtx.globalAlpha = clamp(
            this.activeStroke.settings.opacity,
            0.08,
            0.92
          );
          this.drawTileMapSeamless(
            sCtx,
            this.activeStroke.watercolorTiles,
            visibleTileRange,
            {maxStitchDim: 2560, desiredScreenScale: screenScale}
          );
        }
        if (hasAirbrushPreview && this.activeStroke?.airbrushPreviewTiles) {
          sCtx.save();
          if (this.selectionMask) {
            this.applyPolygonClip(sCtx, this.selectionMask.worldPoints);
          }
          sCtx.globalAlpha = 1;
          this.drawTileMapSeamless(
            sCtx,
            this.activeStroke.airbrushPreviewTiles,
            visibleTileRange,
            {maxStitchDim: 2560, desiredScreenScale: screenScale}
          );
          sCtx.restore();
        }
        if (hasGradientPreview && this.activeGradientSession) {
          this.renderGradientSessionOnWorldCtx(
            sCtx,
            this.activeGradientSession,
            1
          );
        }
        sCtx.restore();

        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = effOpacity;
        ctx.globalCompositeOperation = effOp;
        ctx.drawImage(scratch, 0, 0);
        ctx.restore();
      }
      this.releaseCompositeScratch(scratch);
      return;
    }

    const movePreview =
      this.layerMovePreview && this.layerMovePreview.layerIds.has(layer.id)
        ? this.layerMovePreview
        : null;
    const effectiveTileRange = movePreview
      ? {
          minTx:
            visibleTileRange.minTx - Math.ceil(movePreview.dx / TILE_SIZE) - 1,
          maxTx:
            visibleTileRange.maxTx - Math.floor(movePreview.dx / TILE_SIZE) + 1,
          minTy:
            visibleTileRange.minTy - Math.ceil(movePreview.dy / TILE_SIZE) - 1,
          maxTy:
            visibleTileRange.maxTy - Math.floor(movePreview.dy / TILE_SIZE) + 1,
        }
      : visibleTileRange;

    ctx.save();
    if (movePreview) {
      ctx.translate(movePreview.dx, movePreview.dy);
    }
    ctx.globalAlpha = effOpacity;
    ctx.globalCompositeOperation = effOp;
    if (activeLayerCache && !movePreview) {
      this.syncActiveLayerCache(activeLayerCache, layer.id);
      const cols = activeLayerCache.maxTx - activeLayerCache.minTx + 1;
      const rows = activeLayerCache.maxTy - activeLayerCache.minTy + 1;
      ctx.drawImage(
        activeLayerCache.canvas,
        0,
        0,
        activeLayerCache.width,
        activeLayerCache.height,
        activeLayerCache.minTx * TILE_SIZE,
        activeLayerCache.minTy * TILE_SIZE,
        cols * TILE_SIZE,
        rows * TILE_SIZE
      );
    } else {
      this.drawTileMapSeamless(ctx, tileMap, effectiveTileRange, {
        maxStitchDim: 2560,
        desiredScreenScale: screenScale,
      });
    }

    // Live semi-transparent ink preview layer before stroke commits
    if (hasInkPreview && this.activeStroke?.inkBufferTiles) {
      ctx.globalAlpha =
        effOpacity * clamp(this.activeStroke.settings.opacity, 0.05, 1);
      this.drawTileMapSeamless(
        ctx,
        this.activeStroke.inkBufferTiles,
        visibleTileRange,
        {
          maxStitchDim: 2560,
          desiredScreenScale: screenScale,
        }
      );
    }

    // Live watercolor preview layer before stroke commits
    if (hasWatercolorPreview && this.activeStroke?.watercolorTiles) {
      ctx.globalAlpha =
        effOpacity * clamp(this.activeStroke.settings.opacity, 0.08, 0.92);
      this.drawTileMapSeamless(
        ctx,
        this.activeStroke.watercolorTiles,
        visibleTileRange,
        {
          maxStitchDim: 2560,
          desiredScreenScale: screenScale,
        }
      );
    }

    // Live 32-bit float airbrush coverage preview before stroke commits
    if (hasAirbrushPreview && this.activeStroke?.airbrushPreviewTiles) {
      ctx.save();
      if (this.selectionMask) {
        this.applyPolygonClip(ctx, this.selectionMask.worldPoints);
      }
      ctx.globalAlpha = effOpacity;
      this.drawTileMapSeamless(
        ctx,
        this.activeStroke.airbrushPreviewTiles,
        visibleTileRange,
        {
          maxStitchDim: 2560,
          desiredScreenScale: screenScale,
        }
      );
      ctx.restore();
    }

    // Zero-lag transient chase & predicted tip preview for pen strokes
    if (hasChasePreview && this.activeStroke) {
      const s = this.activeStroke;
      const previewChain: Point2D[] = [s.lastDrawnPoint];
      const pushIfDistinct = (pt: Point2D) => {
        const prev = previewChain[previewChain.length - 1];
        if (
          Math.hypot(pt.x - prev.x, pt.y - prev.y) >
          0.35 / Math.max(1, camera.zoom)
        ) {
          previewChain.push(pt);
        }
      };
      pushIfDistinct(s.lastWorld);
      pushIfDistinct(s.lastRawWorld);
      // Append up to 2 predicted pointer positions for ultra-responsive stylus feel
      for (let pi = 0; pi < Math.min(2, s.predictedPoints.length); pi++) {
        pushIfDistinct(s.predictedPoints[pi]);
      }

      if (previewChain.length >= 2) {
        ctx.save();
        const previewOpacity =
          s.settings.penVariant === 'pencil'
            ? clamp(
                effOpacity * s.lastDrawnPencilPreviewAlpha * 0.65,
                0.03,
                0.38
              )
            : clamp(
                effOpacity * s.settings.opacity * s.lastDrawnOpacityFactor,
                0.06,
                1
              );
        ctx.globalAlpha = previewOpacity;
        ctx.fillStyle = s.settings.color;
        const rBase = Math.max(0.35, s.lastDrawnRadius);
        for (let ci = 0; ci < previewChain.length - 1; ci++) {
          const a = previewChain[ci];
          const b = previewChain[ci + 1];
          const rA = ci === 0 ? rBase : rBase * 0.92;
          const rB =
            ci === previewChain.length - 2 ? rBase * 0.82 : rBase * 0.92;
          fillVariableWidthCapsule(ctx, a.x, a.y, rA, b.x, b.y, rB);
        }
        ctx.restore();
      }
    }

    // Live floating selection transform preview at each target layer's exact z-order
    if (hasFloatingPreview && this.floatingTransform && floatingEntry) {
      const ft = this.floatingTransform;
      ctx.save();
      ctx.globalAlpha = effOpacity;
      ctx.globalCompositeOperation = effOp;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      if (ft.transform.perspectiveCorners) {
        drawPerspectiveQuadPreview(
          ctx,
          floatingEntry.sourceCanvas,
          ft.transform.perspectiveCorners,
          ft.transform.flipX,
          ft.transform.flipY,
          10
        );
      } else {
        const w = ft.sourceBounds.maxX - ft.sourceBounds.minX;
        const h = ft.sourceBounds.maxY - ft.sourceBounds.minY;
        ctx.translate(ft.transform.centerX, ft.transform.centerY);
        ctx.rotate(ft.transform.rotation);
        ctx.scale(
          ft.transform.scaleX * (ft.transform.flipX ? -1 : 1),
          ft.transform.scaleY * (ft.transform.flipY ? -1 : 1)
        );
        ctx.drawImage(floatingEntry.sourceCanvas, -w * 0.5, -h * 0.5, w, h);
      }
      ctx.restore();
    }

    // Live interactive gradient preview at the target layer's exact z-order
    if (hasGradientPreview && this.activeGradientSession) {
      this.renderGradientSessionOnWorldCtx(
        ctx,
        this.activeGradientSession,
        effOpacity
      );
    }

    ctx.restore();
  }

  /**
   * Determines whether the Phase 2 O(dirty tiles) 3-slice strokeCompositeCache
   * can safely accelerate viewport rendering for `activeLayerId` without distorting
   * clipping groups, isolated folders, or blend modes on layers above.
   */
  private canUseStrokeCompositeFastPath(
    layers: readonly LayerConfig[],
    activeLayerId: LayerId
  ): boolean {
    const activeIdx = layers.findIndex((l) => l.id === activeLayerId);
    if (activeIdx < 0) return false;
    const activeLayer = layers[activeIdx];
    if (
      activeLayer.isFolder ||
      !isLayerEffectivelyVisible(activeLayer, layers) ||
      activeLayer.opacity <= 0
    ) {
      return false;
    }

    // Live alphaLock preview with buffered ink/watercolor/airbrush uses isolated source-atop
    if (
      activeLayer.alphaLock &&
      this.activeStroke &&
      this.activeStroke.layerId === activeLayerId &&
      (this.activeStroke.inkBufferTiles ||
        this.activeStroke.watercolorTiles ||
        this.activeStroke.airbrushPreviewTiles)
    ) {
      return false;
    }

    const byId = new Map<LayerId, LayerConfig>();
    for (const l of layers) byId.set(l.id, l);

    // Helper: check if `node` is part of a clipping group among its direct siblings
    const isInClippingGroup = (node: LayerConfig): boolean => {
      const pid = node.parentFolderId ?? '';
      const sibs = layers.filter((l) => (l.parentFolderId ?? '') === pid);
      const sIdx = sibs.findIndex((l) => l.id === node.id);
      if (sIdx < 0) return false;
      if (node.clipToBelow && sIdx > 0) return true;
      if (sIdx + 1 < sibs.length && sibs[sIdx + 1].clipToBelow) return true;
      return false;
    };

    if (isInClippingGroup(activeLayer)) return false;

    // Walk ancestors: all ancestor folders must be normal opaque pass-through folders
    const ancestorIds = new Set<LayerId>();
    let curPid = activeLayer.parentFolderId ?? '';
    while (curPid) {
      if (ancestorIds.has(curPid)) break;
      const anc = byId.get(curPid);
      if (!anc || !anc.isFolder) break;
      ancestorIds.add(anc.id);
      if (
        (anc.blendMode ?? 'normal') !== 'normal' ||
        anc.opacity < 0.999 ||
        isInClippingGroup(anc)
      ) {
        return false;
      }
      curPid = anc.parentFolderId ?? '';
    }

    // Any visible layer/folder strictly above activeLayer with non-normal blendMode
    // must blend dynamically against the live stroke rather than a pre-baked aboveCanvas.
    for (let i = activeIdx + 1; i < layers.length; i++) {
      const above = layers[i];
      if (ancestorIds.has(above.id)) continue;
      if (!above.visible || above.opacity <= 0) continue;
      if ((above.blendMode ?? 'normal') !== 'normal') {
        return false;
      }
    }

    return true;
  }

  private ensureStrokeCompositeCache(
    targetW: number,
    targetH: number,
    vw: number,
    vh: number,
    dpr: number,
    camera: CameraState,
    layers: LayerConfig[],
    activeLayerId: LayerId,
    backgroundColor: string,
    visibleBounds: WorldBounds,
    visibleTileRange: {
      minTx: number;
      maxTx: number;
      minTy: number;
      maxTy: number;
    },
    screenScale: number,
    grid?: BoardGridSettings,
    allowBuild = true
  ): StrokeCompositeCache | null {
    const activeIdx = layers.findIndex((l) => l.id === activeLayerId);
    if (activeIdx < 0) return null;

    const layerSig = layers
      .map(
        (l) =>
          `${l.id}:${l.visible ? 1 : 0}:${l.opacity.toFixed(2)}:${l.blendMode ?? 'normal'}:${l.clipToBelow ? 1 : 0}:${l.isFolder ? 1 : 0}:${l.parentFolderId ?? ''}`
      )
      .join(',');
    const gridSig = grid
      ? `${grid.visible ? 1 : 0}:${grid.type}:${grid.color}:${grid.opacity.toFixed(2)}:${grid.spacing}`
      : 'none';
    const pageSig = this.pageBounds
      ? `${this.pageBounds.width}x${this.pageBounds.height}`
      : 'inf';
    const key = [
      this.boardId,
      activeLayerId,
      pageSig,
      targetW,
      targetH,
      dpr,
      camera.x.toFixed(2),
      camera.y.toFixed(2),
      camera.zoom.toFixed(4),
      camera.rotation.toFixed(4),
      camera.flipHorizontal ? 'F1' : 'F0',
      backgroundColor,
      gridSig,
      layerSig,
    ].join('|');

    if (this.strokeCompositeCache && this.strokeCompositeCache.key === key) {
      return this.strokeCompositeCache;
    }
    if (!allowBuild) {
      return null;
    }

    const flipX = camera.flipHorizontal ? -1 : 1;
    const applyWorldTransform = (c: CanvasRenderingContext2D) => {
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.translate(vw / 2, vh / 2);
      c.scale(flipX * camera.zoom, camera.zoom);
      c.rotate(camera.rotation);
      c.translate(-camera.x, -camera.y);
      if (this.pageBounds) {
        c.beginPath();
        c.rect(0, 0, this.pageBounds.width, this.pageBounds.height);
        c.clip();
      }
    };

    const belowIdSet = new Set<LayerId>();
    for (let i = 0; i < activeIdx; i++) {
      if (!layers[i].isFolder) belowIdSet.add(layers[i].id);
    }
    const aboveIdSet = new Set<LayerId>();
    for (let i = activeIdx + 1; i < layers.length; i++) {
      if (!layers[i].isFolder) aboveIdSet.add(layers[i].id);
    }

    const belowCanvas =
      this.strokeCompositeCache?.belowCanvas ?? document.createElement('canvas');
    if (belowCanvas.width !== targetW || belowCanvas.height !== targetH) {
      belowCanvas.width = targetW;
      belowCanvas.height = targetH;
    }
    const belowCtx = belowCanvas.getContext('2d');
    if (!belowCtx) return null;

    belowCtx.save();
    this.renderBackgroundAndGrid(
      belowCtx,
      vw,
      vh,
      dpr,
      camera,
      visibleBounds,
      backgroundColor,
      grid
    );
    if (belowIdSet.size > 0) {
      this.compositeLayerTree({
        destCtx: belowCtx,
        canvasW: targetW,
        canvasH: targetH,
        layers,
        parentId: '',
        applyTransform: applyWorldTransform,
        renderLayerContent: (c, layer, opacity, compositeOp) => {
          const tileMap = this.layerTiles.get(layer.id);
          if (!tileMap || tileMap.size === 0) return;
          c.save();
          c.globalAlpha = opacity;
          c.globalCompositeOperation = compositeOp;
          this.drawTileMapSeamless(c, tileMap, visibleTileRange, {
            maxStitchDim: 2560,
            desiredScreenScale: screenScale,
          });
          c.restore();
        },
        tileRange: visibleTileRange,
        includeLayerPredicate: (l) => belowIdSet.has(l.id),
      });
    }
    belowCtx.restore();

    const aboveCanvas =
      this.strokeCompositeCache?.aboveCanvas ?? document.createElement('canvas');
    let hasAboveLayers = false;
    for (const lid of aboveIdSet) {
      const layer = layers.find((l) => l.id === lid);
      if (!layer || !isLayerEffectivelyVisible(layer, layers) || layer.opacity <= 0) {
        continue;
      }
      const tileMap = this.layerTiles.get(lid);
      if (tileMap && tileMap.size > 0) {
        hasAboveLayers = true;
        break;
      }
    }

    if (hasAboveLayers) {
      if (aboveCanvas.width !== targetW || aboveCanvas.height !== targetH) {
        aboveCanvas.width = targetW;
        aboveCanvas.height = targetH;
      }
      const aboveCtx = aboveCanvas.getContext('2d');
      if (aboveCtx) {
        aboveCtx.save();
        aboveCtx.setTransform(1, 0, 0, 1, 0, 0);
        aboveCtx.clearRect(0, 0, targetW, targetH);
        this.compositeLayerTree({
          destCtx: aboveCtx,
          canvasW: targetW,
          canvasH: targetH,
          layers,
          parentId: '',
          applyTransform: applyWorldTransform,
          renderLayerContent: (c, layer, opacity, compositeOp) => {
            const tileMap = this.layerTiles.get(layer.id);
            if (!tileMap || tileMap.size === 0) return;
            c.save();
            c.globalAlpha = opacity;
            c.globalCompositeOperation = compositeOp;
            this.drawTileMapSeamless(c, tileMap, visibleTileRange, {
              maxStitchDim: 2560,
              desiredScreenScale: screenScale,
            });
            c.restore();
          },
          tileRange: visibleTileRange,
          includeLayerPredicate: (l) => aboveIdSet.has(l.id),
        });
        aboveCtx.restore();
      }
    }

    const activeLayer = this.buildActiveLayerCache(
      this.strokeCompositeCache?.activeLayer?.canvas,
      activeLayerId,
      visibleTileRange,
      screenScale
    );
    this.activeStrokeDirtyTileKeys.clear();

    this.strokeCompositeCache = {
      key,
      activeLayerId,
      belowCanvas,
      aboveCanvas,
      hasAboveLayers,
      activeLayer,
    };
    return this.strokeCompositeCache;
  }

  public renderToViewport(
    canvas: HTMLCanvasElement,
    vw: number,
    vh: number,
    camera: CameraState,
    layers: LayerConfig[],
    backgroundColor = '#FFFFFF',
    grid?: BoardGridSettings,
    options?: {
      desynchronized?: boolean;
      tomboOverlay?: TomboOverlayConfig;
    }
  ): void {
    this.syncLayerMetadata(layers);

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(1, Math.round(vw * dpr));
    const targetH = Math.max(1, Math.round(vh * dpr));
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
      this.invalidateCompositeCache();
    }

    const ctx = this.getViewportContext(
      canvas,
      options?.desynchronized ?? false
    );
    if (!ctx) return;

    const visibleBounds = getVisibleWorldBounds(vw, vh, camera, 32);
    const visibleTileRange = getTileRangeForBounds(visibleBounds);
    const screenScale = camera.zoom * dpr;

    const flipX = camera.flipHorizontal ? -1 : 1;
    const applyWorldTransform = (c: CanvasRenderingContext2D) => {
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.translate(vw / 2, vh / 2);
      c.scale(flipX * camera.zoom, camera.zoom);
      c.rotate(camera.rotation);
      c.translate(-camera.x, -camera.y);
      if (this.pageBounds) {
        c.beginPath();
        c.rect(0, 0, this.pageBounds.width, this.pageBounds.height);
        c.clip();
      }
    };

    const drawViewportTomboOverlay = () => {
      const ov = options?.tomboOverlay;
      if (!ov || !ov.tombo.enabled || !this.pageBounds) return;
      ctx.save();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.translate(vw / 2, vh / 2);
      ctx.scale(flipX * camera.zoom, camera.zoom);
      ctx.rotate(camera.rotation);
      ctx.translate(-camera.x, -camera.y);
      drawMangaTombo(ctx, {
        pageWidth: this.pageBounds.width,
        pageHeight: this.pageBounds.height,
        dpi: ov.dpi,
        isSpread: ov.isSpread,
        tombo: ov.tombo,
        zoom: camera.zoom,
      });
      ctx.restore();
    };

    // O(dirty tiles) fast path: cache static layers above & below AND incrementally
    // patch only dirty tiles on the active layer (also stays warm across rapid strokes & pen-up).
    const cachedLayerId =
      this.activeStroke?.layerId ??
      this.strokeCompositeCache?.activeLayerId ??
      null;
    if (
      cachedLayerId &&
      !this.floatingTransform &&
      !this.activeGradientSession &&
      !this.layerAdjustmentSession &&
      !this.layerMovePreview &&
      this.canUseStrokeCompositeFastPath(layers, cachedLayerId)
    ) {
      const activeLayer = layers.find((l) => l.id === cachedLayerId);
      if (activeLayer) {
        const cache = this.ensureStrokeCompositeCache(
          targetW,
          targetH,
          vw,
          vh,
          dpr,
          camera,
          layers,
          activeLayer.id,
          backgroundColor,
          visibleBounds,
          visibleTileRange,
          screenScale,
          grid,
          this.activeStroke !== null
        );
        if (cache) {
          ctx.save();
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.globalAlpha = 1;
          ctx.globalCompositeOperation = 'source-over';
          ctx.drawImage(cache.belowCanvas, 0, 0);

          ctx.save();
          applyWorldTransform(ctx);
          this.renderSingleLayerLive(
            ctx,
            activeLayer,
            camera,
            visibleTileRange,
            screenScale,
            cache.activeLayer,
            activeLayer.opacity,
            layerBlendModeToCompositeOp(activeLayer.blendMode),
            {w: targetW, h: targetH, applyTransform: applyWorldTransform}
          );
          ctx.restore();

          if (cache.hasAboveLayers) {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = 'source-over';
            ctx.drawImage(cache.aboveCanvas, 0, 0);
          }
          drawViewportTomboOverlay();
          ctx.restore();
          return;
        }
      }
    }

    ctx.save();
    this.renderBackgroundAndGrid(
      ctx,
      vw,
      vh,
      dpr,
      camera,
      visibleBounds,
      backgroundColor,
      grid
    );

    this.compositeLayerTree({
      destCtx: ctx,
      canvasW: targetW,
      canvasH: targetH,
      layers,
      parentId: '',
      applyTransform: applyWorldTransform,
      renderLayerContent: (c, layer, opacity, compositeOp) => {
        this.renderSingleLayerLive(
          c,
          layer,
          camera,
          visibleTileRange,
          screenScale,
          null,
          opacity,
          compositeOp,
          {w: targetW, h: targetH, applyTransform: applyWorldTransform}
        );
      },
      tileRange: visibleTileRange,
    });

    drawViewportTomboOverlay();
    ctx.restore();
  }

  /**
   * Exports either the entire current viewport OR a user-selected screen crop rect.
   * Respects current zoom, pan, rotation, multi-level folders, blend modes, clipping,
   * layer visibility, opacity, optional ruling lines, configurable exportScale (up to 6144px),
   * and PNG pHYs DPI metadata.
   */
  public async exportImage(params: {
    cropRect: CropRectScreen | null;
    vw: number;
    vh: number;
    camera: CameraState;
    layers: LayerConfig[];
    format: ExportFormat;
    includeBackground: boolean;
    backgroundColor: string;
    grid?: BoardGridSettings;
    includeGrid?: boolean;
    tomboOverlay?: TomboOverlayConfig;
    includeTombo?: boolean;
    exportScale?: number;
    maxDim?: number;
    dpi?: number;
    jpegQuality?: number;
  }): Promise<{
    blob: Blob;
    width: number;
    height: number;
    previewUrl: string;
    wasDownscaled?: boolean;
  }> {
    const {
      cropRect,
      vw,
      vh,
      camera,
      layers,
      format,
      includeBackground,
      backgroundColor,
      grid,
      includeGrid,
    } = params;
    const rect: CropRectScreen = cropRect ?? {x: 0, y: 0, width: vw, height: vh};

    const safeW = Math.max(8, Math.round(rect.width));
    const safeH = Math.max(8, Math.round(rect.height));

    const requestedScale = clamp(params.exportScale ?? 2, 0.5, 4);
    const maxDim = clamp(Math.round(params.maxDim ?? 6144), 512, 6144);
    const clampedScale = Math.min(
      requestedScale,
      maxDim / Math.max(safeW, safeH)
    );
    const targetW = Math.max(1, Math.round(safeW * clampedScale));
    const targetH = Math.max(1, Math.round(safeH * clampedScale));
    const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
    const quality =
      format === 'jpeg'
        ? clamp(params.jpegQuality ?? 0.92, 0.5, 1)
        : undefined;

    const worldCorners = getScreenRectWorldCorners(
      rect.x,
      rect.y,
      rect.width,
      rect.height,
      vw,
      vh,
      camera
    );
    const bounds = getBoundsOfPoints(worldCorners);
    const exportTileRange = getTileRangeForBounds(bounds, 1);

    const renderToCanvas = async (
      outW: number,
      outH: number
    ): Promise<{blob: Blob; canvas: HTMLCanvasElement} | null> => {
      const outCanvas = document.createElement('canvas');
      outCanvas.width = outW;
      outCanvas.height = outH;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) return null;

      if (includeBackground || format === 'jpeg') {
        ctx.fillStyle = backgroundColor || '#FFFFFF';
        ctx.fillRect(0, 0, outW, outH);
      }

      const scaleX = outW / safeW;
      const scaleY = outH / safeH;

      const applyExportTransform = (c: CanvasRenderingContext2D) => {
        c.setTransform(scaleX, 0, 0, scaleY, 0, 0);
        c.translate(-rect.x, -rect.y);
        c.translate(vw / 2, vh / 2);
        c.scale(camera.zoom, camera.zoom);
        c.rotate(camera.rotation);
        c.translate(-camera.x, -camera.y);
      };

      if (includeGrid && grid?.visible) {
        ctx.save();
        applyExportTransform(ctx);
        this.drawBoardGrid(ctx, bounds, camera.zoom * scaleX, grid);
        ctx.restore();
      }

      const stitchLimit = Math.min(6144, Math.max(3072, Math.max(outW, outH)));
      const tempPool: HTMLCanvasElement[] = [];
      try {
        this.compositeLayerTree({
          destCtx: ctx,
          canvasW: outW,
          canvasH: outH,
          layers,
          parentId: '',
          applyTransform: applyExportTransform,
          renderLayerContent: (c, layer, opacity, compositeOp) => {
            const tileMap = this.layerTiles.get(layer.id);
            if (!tileMap || tileMap.size === 0) return;
            c.save();
            c.globalAlpha = opacity;
            c.globalCompositeOperation = compositeOp;
            this.drawTileMapSeamless(c, tileMap, exportTileRange, {
              maxStitchDim: stitchLimit,
              desiredScreenScale: camera.zoom * scaleX,
            });
            c.restore();
          },
          tileRange: exportTileRange,
          ephemeralPool: tempPool,
        });
      } finally {
        for (const sc of tempPool) {
          releaseCanvasBackingStore(sc);
        }
      }

      if (
        params.includeTombo &&
        params.tomboOverlay?.tombo.enabled &&
        this.pageBounds
      ) {
        ctx.save();
        applyExportTransform(ctx);
        drawMangaTombo(ctx, {
          pageWidth: this.pageBounds.width,
          pageHeight: this.pageBounds.height,
          dpi: params.tomboOverlay.dpi,
          isSpread: params.tomboOverlay.isSpread,
          tombo: params.tomboOverlay.tombo,
        });
        ctx.restore();
      }

      const blob = await canvasToBlob(outCanvas, mime, quality);
      if (!blob || blob.size === 0) return null;
      return {blob, canvas: outCanvas};
    };

    let outW = targetW;
    let outH = targetH;
    let wasDownscaled = clampedScale < requestedScale - 0.01;
    let rendered = await renderToCanvas(outW, outH);

    // Graceful mobile Safari fallback if backing-store area exceeds ~16MP
    if (!rendered && outW * outH > 16_000_000) {
      const safeFactor = Math.sqrt(15_500_000 / (outW * outH));
      outW = Math.max(512, Math.floor(outW * safeFactor));
      outH = Math.max(512, Math.floor(outH * safeFactor));
      wasDownscaled = true;
      rendered = await renderToCanvas(outW, outH);
    }

    if (!rendered) {
      throw new Error('画像の書き出しに失敗しました');
    }

    let finalBlob = rendered.blob;
    if (format === 'png' && params.dpi && params.dpi > 0) {
      finalBlob = await injectPngDpi(finalBlob, params.dpi);
    }

    // Build a lightweight <=640px preview data URL
    const maxPreviewEdge = 640;
    const previewScale = Math.min(1, maxPreviewEdge / Math.max(outW, outH));
    let previewUrl = '';
    if (previewScale < 1) {
      const previewCanvas = document.createElement('canvas');
      previewCanvas.width = Math.max(16, Math.round(outW * previewScale));
      previewCanvas.height = Math.max(16, Math.round(outH * previewScale));
      const pCtx = previewCanvas.getContext('2d');
      if (pCtx) {
        pCtx.imageSmoothingEnabled = true;
        pCtx.imageSmoothingQuality = 'high';
        pCtx.drawImage(
          rendered.canvas,
          0,
          0,
          previewCanvas.width,
          previewCanvas.height
        );
        previewUrl = previewCanvas.toDataURL(mime, quality);
      }
    }
    if (!previewUrl) {
      previewUrl = rendered.canvas.toDataURL(mime, quality);
    }

    return {blob: finalBlob, width: outW, height: outH, previewUrl, wasDownscaled};
  }

  public generateThumbnail(
    vw: number,
    vh: number,
    camera: CameraState,
    layers: LayerConfig[],
    backgroundColor = '#FFFFFF',
    grid?: BoardGridSettings
  ): string {
    const thumbW = 320;
    const thumbH = 200;
    const c = document.createElement('canvas');
    c.width = thumbW;
    c.height = thumbH;
    const ctx = c.getContext('2d')!;

    ctx.fillStyle = backgroundColor || '#FFFFFF';
    ctx.fillRect(0, 0, thumbW, thumbH);

    const scaleX = thumbW / Math.max(1, vw);
    const scaleY = thumbH / Math.max(1, vh);
    const fitScale = Math.min(scaleX, scaleY);

    const applyThumbTransform = (tCtx: CanvasRenderingContext2D) => {
      tCtx.setTransform(1, 0, 0, 1, 0, 0);
      tCtx.translate(thumbW / 2, thumbH / 2);
      tCtx.scale(camera.zoom * fitScale, camera.zoom * fitScale);
      tCtx.rotate(camera.rotation);
      tCtx.translate(-camera.x, -camera.y);
    };

    const visibleBounds = getVisibleWorldBounds(vw, vh, camera, 120);
    ctx.save();
    applyThumbTransform(ctx);
    this.drawBoardGrid(ctx, visibleBounds, camera.zoom * fitScale, grid);
    ctx.restore();

    const thumbTileRange = getTileRangeForBounds(visibleBounds);
    const thumbScale = camera.zoom * fitScale;
    const tempPool: HTMLCanvasElement[] = [];
    try {
      this.compositeLayerTree({
        destCtx: ctx,
        canvasW: thumbW,
        canvasH: thumbH,
        layers,
        parentId: '',
        applyTransform: applyThumbTransform,
        renderLayerContent: (tCtx, layer, opacity, compositeOp) => {
          const tileMap = this.layerTiles.get(layer.id);
          if (!tileMap || tileMap.size === 0) return;
          tCtx.save();
          tCtx.globalAlpha = opacity;
          tCtx.globalCompositeOperation = compositeOp;
          this.drawTileMapSeamless(tCtx, tileMap, thumbTileRange, {
            maxStitchDim: 1536,
            desiredScreenScale: thumbScale,
          });
          tCtx.restore();
        },
        tileRange: thumbTileRange,
        ephemeralPool: tempPool,
      });
    } finally {
      for (const sc of tempPool) {
        releaseCanvasBackingStore(sc);
      }
    }

    return c.toDataURL('image/jpeg', 0.72);
  }

  /**
   * Merge upperLayerId down onto lowerLayerId (respecting upperOpacity, upperBlendMode,
   * and optional upperClipToBelow), remove upperLayerId tiles, and record tile + layer
   * structure changes as 1 atomic Undo step.
   */
  public mergeLayerDownWithHistory(
    upperLayerId: LayerId,
    lowerLayerId: LayerId,
    upperOpacity: number,
    before: LayerStructureSnapshot,
    after: LayerStructureSnapshot,
    options?: {
      upperBlendMode?: LayerBlendMode;
      upperClipToBelow?: boolean;
    }
  ): boolean {
    if (upperLayerId === lowerLayerId) return false;
    if (this.activeStroke) {
      this.endStroke();
    }
    if (this.activeGradientSession?.layerId === upperLayerId) {
      this.activeGradientSession = null;
    }

    const entry: HistoryEntry = {
      tiles: new Map(),
      layerState: {
        before: cloneLayerStructureSnapshot(before),
        after: cloneLayerStructureSnapshot(after),
      },
    };

    const upperMap = this.layerTiles.get(upperLayerId);
    const lowerMap = this.layerTiles.get(lowerLayerId);
    const blendOp = layerBlendModeToCompositeOp(options?.upperBlendMode);
    const clipToBelow = Boolean(options?.upperClipToBelow);

    if (upperMap && upperMap.size > 0) {
      const alpha = clamp(upperOpacity, 0, 1);

      for (const [localKey, upperCanvas] of Array.from(upperMap.entries())) {
        const [txStr, tyStr] = localKey.split(',');
        const tx = Number(txStr);
        const ty = Number(tyStr);
        if (!Number.isInteger(tx) || !Number.isInteger(ty)) continue;

        this.snapshotTileForHistory(entry, lowerLayerId, tx, ty);
        this.snapshotTileForHistory(entry, upperLayerId, tx, ty);

        if (alpha > 0) {
          if (clipToBelow) {
            const existingLower = lowerMap?.get(localKey);
            if (existingLower) {
              const tmp = createTileCanvas();
              const tCtx = tmp.getContext('2d');
              const lCtx = existingLower.getContext('2d');
              if (tCtx && lCtx) {
                tCtx.drawImage(existingLower, 0, 0);
                tCtx.globalAlpha = alpha;
                tCtx.globalCompositeOperation = blendOp;
                tCtx.drawImage(upperCanvas, 0, 0);
                tCtx.globalAlpha = 1;
                tCtx.globalCompositeOperation = 'destination-in';
                tCtx.drawImage(existingLower, 0, 0);

                lCtx.save();
                lCtx.setTransform(1, 0, 0, 1, 0, 0);
                lCtx.globalAlpha = 1;
                lCtx.globalCompositeOperation = 'copy';
                lCtx.drawImage(tmp, 0, 0);
                lCtx.restore();
              }
              releaseCanvasBackingStore(tmp);
            }
          } else {
            const lowerTile = this.getOrCreateTile(lowerLayerId, tx, ty);
            const lCtx = lowerTile.getContext('2d');
            if (lCtx) {
              lCtx.save();
              lCtx.globalAlpha = alpha;
              lCtx.globalCompositeOperation = blendOp;
              lCtx.drawImage(upperCanvas, 0, 0);
              lCtx.restore();
            }
          }
        }

        upperMap.delete(localKey);
        releaseCanvasBackingStore(upperCanvas);
      }
    }

    this.layerTiles.delete(upperLayerId);
    this.invalidateCompositeCache();
    this.finalizeHistoryEntry(entry);
    return true;
  }

  /**
   * Rasterizes a folder's entire descendant subtree at native 1:1 tile resolution into
   * `mergedLayerId`, removes all descendant layer tiles, and records tile + layer structure
   * changes as 1 atomic Undo step.
   */
  public mergeFolderWithHistory(
    folderId: LayerId,
    layers: readonly LayerConfig[],
    mergedLayerId: LayerId,
    before: LayerStructureSnapshot,
    after: LayerStructureSnapshot
  ): boolean {
    const folderIdx = layers.findIndex((l) => l.id === folderId);
    if (folderIdx < 0 || !layers[folderIdx].isFolder) return false;

    if (this.activeStroke) {
      this.endStroke();
    }

    const {start, end} = collectLayerSubtreeRange(folderIdx, layers);
    const descendantLayers = layers.slice(start, end - 1);
    const descendantRasterIds = descendantLayers
      .filter((l) => !l.isFolder)
      .map((l) => l.id);

    if (
      this.activeGradientSession &&
      descendantRasterIds.includes(this.activeGradientSession.layerId)
    ) {
      this.activeGradientSession = null;
    }

    const entry: HistoryEntry = {
      tiles: new Map(),
      layerState: {
        before: cloneLayerStructureSnapshot(before),
        after: cloneLayerStructureSnapshot(after),
      },
    };

    // Collect union of all populated tile coordinates across all raster descendants
    const tileCoords = new Map<string, {tx: number; ty: number}>();
    for (const lid of descendantRasterIds) {
      const tMap = this.layerTiles.get(lid);
      if (!tMap) continue;
      for (const localKey of tMap.keys()) {
        if (!tileCoords.has(localKey)) {
          const {tx, ty} = parseTileLocalKey(localKey);
          if (Number.isInteger(tx) && Number.isInteger(ty)) {
            tileCoords.set(localKey, {tx, ty});
          }
        }
      }
    }

    // Snapshot every source tile before modifying/removing anything
    for (const lid of descendantRasterIds) {
      const tMap = this.layerTiles.get(lid);
      if (!tMap) continue;
      for (const localKey of tMap.keys()) {
        const {tx, ty} = parseTileLocalKey(localKey);
        this.snapshotTileForHistory(entry, lid, tx, ty);
      }
    }

    // Rasterize each populated tile using our exact multi-level recursive compositor
    const renderedTiles = new Map<string, HTMLCanvasElement>();
    for (const [localKey, {tx, ty}] of tileCoords.entries()) {
      const outTile = createTileCanvas();
      const outCtx = outTile.getContext('2d');
      if (outCtx) {
        const tempPool: HTMLCanvasElement[] = [];
        try {
          this.compositeLayerTree({
            destCtx: outCtx,
            canvasW: TILE_SIZE,
            canvasH: TILE_SIZE,
            layers,
            parentId: folderId,
            applyTransform: (c) => {
              c.setTransform(1, 0, 0, 1, -tx * TILE_SIZE, -ty * TILE_SIZE);
            },
            renderLayerContent: (c, layer, opacity, compositeOp) => {
              const tile = this.layerTiles.get(layer.id)?.get(localKey);
              if (!tile) return;
              c.save();
              c.globalAlpha = opacity;
              c.globalCompositeOperation = compositeOp;
              c.drawImage(tile, tx * TILE_SIZE, ty * TILE_SIZE);
              c.restore();
            },
            tileRange: {minTx: tx, maxTx: tx, minTy: ty, maxTy: ty},
            ephemeralPool: tempPool,
          });
        } finally {
          for (const sc of tempPool) {
            releaseCanvasBackingStore(sc);
          }
        }
        if (!isCanvasEmpty(outTile)) {
          renderedTiles.set(localKey, outTile);
        } else {
          releaseCanvasBackingStore(outTile);
        }
      } else {
        releaseCanvasBackingStore(outTile);
      }
    }

    // Clear and release all descendant layer tile maps
    for (const lid of descendantRasterIds) {
      const tMap = this.layerTiles.get(lid);
      if (tMap) {
        for (const c of tMap.values()) {
          releaseCanvasBackingStore(c);
        }
        tMap.clear();
      }
      this.layerTiles.delete(lid);
    }

    // Install rasterized tiles into mergedLayerId
    if (renderedTiles.size > 0) {
      const destMap = this.ensureLayerMap(mergedLayerId);
      for (const [localKey, tileCanvas] of renderedTiles.entries()) {
        const {tx, ty} = parseTileLocalKey(localKey);
        this.snapshotTileForHistory(entry, mergedLayerId, tx, ty);
        const existing = destMap.get(localKey);
        if (existing) {
          releaseCanvasBackingStore(existing);
        }
        destMap.set(localKey, tileCanvas);
      }
    }

    this.invalidateCompositeCache();
    this.finalizeHistoryEntry(entry);
    return true;
  }

  /**
   * Composites an arbitrary subset of selected layers/folders (specified by the
   * expanded set of all selected IDs `includedIds`) in exact bottom-to-top tree
   * order into `mergedLayerId`, clears all removed raster layers, and records
   * both tile & layer-structure diffs as 1 atomic Undo step.
   */
  public mergeSelectedLayersWithHistory(
    includedIds: ReadonlySet<LayerId>,
    layers: readonly LayerConfig[],
    mergedLayerId: LayerId,
    before: LayerStructureSnapshot,
    after: LayerStructureSnapshot
  ): boolean {
    if (includedIds.size === 0) return false;
    if (this.activeStroke) {
      this.endStroke();
    }

    const removedRasterIds = layers
      .filter((l) => !l.isFolder && includedIds.has(l.id))
      .map((l) => l.id);

    if (
      this.activeGradientSession &&
      removedRasterIds.includes(this.activeGradientSession.layerId)
    ) {
      this.activeGradientSession = null;
    }

    const entry: HistoryEntry = {
      tiles: new Map(),
      layerState: {
        before: cloneLayerStructureSnapshot(before),
        after: cloneLayerStructureSnapshot(after),
      },
    };

    // Build a filtered layer tree containing only the selected items (promoting roots whose parent is not selected)
    const filteredLayers: LayerConfig[] = layers
      .filter((l) => includedIds.has(l.id))
      .map((l) => ({
        ...l,
        parentFolderId:
          l.parentFolderId && includedIds.has(l.parentFolderId)
            ? l.parentFolderId
            : '',
      }));

    // Collect union of all populated tile coordinates across selected raster layers
    const tileCoords = new Map<string, {tx: number; ty: number}>();
    for (const lid of removedRasterIds) {
      const tMap = this.layerTiles.get(lid);
      if (!tMap) continue;
      for (const localKey of tMap.keys()) {
        if (!tileCoords.has(localKey)) {
          const {tx, ty} = parseTileLocalKey(localKey);
          if (Number.isInteger(tx) && Number.isInteger(ty)) {
            tileCoords.set(localKey, {tx, ty});
          }
        }
      }
    }

    // Snapshot every source tile before modifying/removing
    for (const lid of removedRasterIds) {
      const tMap = this.layerTiles.get(lid);
      if (!tMap) continue;
      for (const localKey of tMap.keys()) {
        const {tx, ty} = parseTileLocalKey(localKey);
        this.snapshotTileForHistory(entry, lid, tx, ty);
      }
    }

    // Rasterize each populated tile using the recursive folder/clip compositor
    const renderedTiles = new Map<string, HTMLCanvasElement>();
    for (const [localKey, {tx, ty}] of tileCoords.entries()) {
      const outTile = createTileCanvas();
      const outCtx = outTile.getContext('2d');
      if (outCtx) {
        const tempPool: HTMLCanvasElement[] = [];
        try {
          this.compositeLayerTree({
            destCtx: outCtx,
            canvasW: TILE_SIZE,
            canvasH: TILE_SIZE,
            layers: filteredLayers,
            parentId: '',
            applyTransform: (c) => {
              c.setTransform(1, 0, 0, 1, -tx * TILE_SIZE, -ty * TILE_SIZE);
            },
            renderLayerContent: (c, layer, opacity, compositeOp) => {
              const tile = this.layerTiles.get(layer.id)?.get(localKey);
              if (!tile) return;
              c.save();
              c.globalAlpha = opacity;
              c.globalCompositeOperation = compositeOp;
              c.drawImage(tile, tx * TILE_SIZE, ty * TILE_SIZE);
              c.restore();
            },
            tileRange: {minTx: tx, maxTx: tx, minTy: ty, maxTy: ty},
            ephemeralPool: tempPool,
          });
        } finally {
          for (const sc of tempPool) {
            releaseCanvasBackingStore(sc);
          }
        }
        if (!isCanvasEmpty(outTile)) {
          renderedTiles.set(localKey, outTile);
        } else {
          releaseCanvasBackingStore(outTile);
        }
      } else {
        releaseCanvasBackingStore(outTile);
      }
    }

    // Clear and release all source raster layers
    for (const lid of removedRasterIds) {
      const tMap = this.layerTiles.get(lid);
      if (tMap) {
        for (const c of tMap.values()) {
          releaseCanvasBackingStore(c);
        }
        tMap.clear();
      }
      this.layerTiles.delete(lid);
    }

    // Install rasterized tiles into mergedLayerId
    if (renderedTiles.size > 0) {
      const destMap = this.ensureLayerMap(mergedLayerId);
      for (const [localKey, tileCanvas] of renderedTiles.entries()) {
        const {tx, ty} = parseTileLocalKey(localKey);
        this.snapshotTileForHistory(entry, mergedLayerId, tx, ty);
        const existing = destMap.get(localKey);
        if (existing) {
          releaseCanvasBackingStore(existing);
        }
        destMap.set(localKey, tileCanvas);
      }
    }

    this.invalidateCompositeCache();
    this.finalizeHistoryEntry(entry);
    return true;
  }

  /**
   * Duplicates one or more raster layers' tile data (e.g., single layer duplication or
   * full multi-level folder subtree duplication) and records tile + layer structure
   * changes as 1 atomic Undo step.
   */
  public duplicateLayersWithHistory(
    sourceToClonePairs: ReadonlyArray<{sourceId: LayerId; cloneId: LayerId}>,
    before: LayerStructureSnapshot,
    after: LayerStructureSnapshot
  ): boolean {
    if (this.activeStroke) {
      this.endStroke();
    }

    const entry: HistoryEntry = {
      tiles: new Map(),
      layerState: {
        before: cloneLayerStructureSnapshot(before),
        after: cloneLayerStructureSnapshot(after),
      },
    };

    for (const {sourceId, cloneId} of sourceToClonePairs) {
      if (!sourceId || !cloneId || sourceId === cloneId) continue;
      const sourceMap = this.layerTiles.get(sourceId);
      if (!sourceMap || sourceMap.size === 0) continue;

      const destMap = this.ensureLayerMap(cloneId);
      for (const [localKey, srcCanvas] of sourceMap.entries()) {
        const {tx, ty} = parseTileLocalKey(localKey);
        if (!Number.isInteger(tx) || !Number.isInteger(ty)) continue;

        this.snapshotTileForHistory(entry, cloneId, tx, ty);
        const cloneTile = createTileCanvas();
        const cCtx = cloneTile.getContext('2d');
        if (cCtx) {
          cCtx.drawImage(srcCanvas, 0, 0);
        }
        const existing = destMap.get(localKey);
        if (existing) {
          releaseCanvasBackingStore(existing);
        }
        destMap.set(localKey, cloneTile);
      }
    }

    this.invalidateCompositeCache();
    this.finalizeHistoryEntry(entry);
    return true;
  }

  /**
   * Renders a lightweight transparent PNG thumbnail for a single raster layer
   * (used for LayerPanel 32x24 previews). Returns null if the layer has no tiles.
   */
  public renderLayerThumbnailDataUrl(
    layerId: LayerId,
    outW = 64,
    outH = 48
  ): string | null {
    const tileMap = this.layerTiles.get(layerId);
    if (!tileMap || tileMap.size === 0) return null;

    let minX = 0;
    let minY = 0;
    let width = 0;
    let height = 0;

    if (
      this.pageBounds &&
      this.pageBounds.width > 0 &&
      this.pageBounds.height > 0
    ) {
      minX = 0;
      minY = 0;
      width = this.pageBounds.width;
      height = this.pageBounds.height;
    } else {
      let minTx = Infinity;
      let maxTx = -Infinity;
      let minTy = Infinity;
      let maxTy = -Infinity;
      for (const localKey of tileMap.keys()) {
        const {tx, ty} = parseTileLocalKey(localKey);
        if (!Number.isInteger(tx) || !Number.isInteger(ty)) continue;
        if (tx < minTx) minTx = tx;
        if (tx > maxTx) maxTx = tx;
        if (ty < minTy) minTy = ty;
        if (ty > maxTy) maxTy = ty;
      }
      if (!Number.isFinite(minTx) || !Number.isFinite(minTy)) return null;
      minX = minTx * TILE_SIZE;
      minY = minTy * TILE_SIZE;
      width = Math.max(TILE_SIZE, (maxTx - minTx + 1) * TILE_SIZE);
      height = Math.max(TILE_SIZE, (maxTy - minTy + 1) * TILE_SIZE);
    }

    const c = document.createElement('canvas');
    c.width = outW;
    c.height = outH;
    const ctx = c.getContext('2d');
    if (!ctx) {
      releaseCanvasBackingStore(c);
      return null;
    }

    const pad = 2;
    const availW = Math.max(1, outW - pad * 2);
    const availH = Math.max(1, outH - pad * 2);
    const scale = Math.min(availW / Math.max(1, width), availH / Math.max(1, height));
    const drawW = width * scale;
    const drawH = height * scale;
    const offsetX = (outW - drawW) * 0.5 - minX * scale;
    const offsetY = (outH - drawH) * 0.5 - minY * scale;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'medium';
    ctx.save();
    ctx.setTransform(scale, 0, 0, scale, offsetX, offsetY);

    const maxX = minX + width;
    const maxY = minY + height;
    let drewAny = false;
    for (const [localKey, tileCanvas] of tileMap.entries()) {
      const {tx, ty} = parseTileLocalKey(localKey);
      if (!Number.isInteger(tx) || !Number.isInteger(ty)) continue;
      const wx = tx * TILE_SIZE;
      const wy = ty * TILE_SIZE;
      if (
        wx + TILE_SIZE < minX ||
        wx > maxX ||
        wy + TILE_SIZE < minY ||
        wy > maxY
      ) {
        continue;
      }
      ctx.drawImage(tileCanvas, wx, wy);
      drewAny = true;
    }
    ctx.restore();

    const dataUrl = drewAny ? c.toDataURL('image/png') : null;
    releaseCanvasBackingStore(c);
    return dataUrl;
  }

  /**
   * Exports the full fixed page rect [0..pageWidth, 0..pageHeight] cleanly at native resolution
   * (up to 6144px), respecting multi-level folders, blend modes, and clipping groups, embedding
   * PNG pHYs DPI metadata when provided and falling back gracefully if a mobile browser rejects
   * very large backing-store canvas allocations.
   */
  public async exportFullPageImage(params: {
    layers: LayerConfig[];
    format: ExportFormat;
    includeBackground: boolean;
    backgroundColor: string;
    grid?: BoardGridSettings;
    includeGrid?: boolean;
    tomboOverlay?: TomboOverlayConfig;
    includeTombo?: boolean;
    dpi?: number;
    jpegQuality?: number;
  }): Promise<{
    blob: Blob;
    width: number;
    height: number;
    previewUrl: string;
    wasDownscaled?: boolean;
  }> {
    const page = this.pageBounds;
    if (!page) {
      throw new Error('固定ページモードではありません');
    }
    const nativeW = Math.max(1, page.width);
    const nativeH = Math.max(1, page.height);
    const mime = params.format === 'jpeg' ? 'image/jpeg' : 'image/png';
    const quality =
      params.format === 'jpeg'
        ? clamp(params.jpegQuality ?? 0.92, 0.5, 1)
        : undefined;

    const renderToCanvas = async (
      targetW: number,
      targetH: number
    ): Promise<{blob: Blob; canvas: HTMLCanvasElement} | null> => {
      const outCanvas = document.createElement('canvas');
      outCanvas.width = targetW;
      outCanvas.height = targetH;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) return null;

      if (params.includeBackground || params.format === 'jpeg') {
        ctx.fillStyle = params.backgroundColor || '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
      }

      const scaleX = targetW / nativeW;
      const scaleY = targetH / nativeH;
      const isNativeOneToOne = targetW === nativeW && targetH === nativeH;

      const applyPageTransform = (c: CanvasRenderingContext2D) => {
        if (isNativeOneToOne) {
          c.setTransform(1, 0, 0, 1, 0, 0);
        } else {
          c.setTransform(scaleX, 0, 0, scaleY, 0, 0);
          c.imageSmoothingEnabled = true;
          c.imageSmoothingQuality = 'high';
        }
      };

      const pageBoundsWorld: WorldBounds = {
        minX: 0,
        minY: 0,
        maxX: nativeW,
        maxY: nativeH,
      };

      if (params.includeGrid && params.grid?.visible) {
        ctx.save();
        applyPageTransform(ctx);
        this.drawBoardGrid(ctx, pageBoundsWorld, scaleX, params.grid);
        ctx.restore();
      }

      const tileRange = getTileRangeForBounds(pageBoundsWorld, 0);
      const tempPool: HTMLCanvasElement[] = [];
      try {
        this.compositeLayerTree({
          destCtx: ctx,
          canvasW: targetW,
          canvasH: targetH,
          layers: params.layers,
          parentId: '',
          applyTransform: applyPageTransform,
          renderLayerContent: (c, layer, opacity, compositeOp) => {
            const tileMap = this.layerTiles.get(layer.id);
            if (!tileMap || tileMap.size === 0) return;
            c.save();
            c.globalAlpha = opacity;
            c.globalCompositeOperation = compositeOp;
            if (isNativeOneToOne) {
              // Exact integer 1:1 coordinates eliminate subpixel seams and avoid extra full-page stitch RAM
              for (let ty = tileRange.minTy; ty <= tileRange.maxTy; ty++) {
                for (let tx = tileRange.minTx; tx <= tileRange.maxTx; tx++) {
                  const tile = tileMap.get(tileLocalKey(tx, ty));
                  if (!tile) continue;
                  c.drawImage(tile, tx * TILE_SIZE, ty * TILE_SIZE);
                }
              }
            } else {
              this.drawTileMapSeamless(c, tileMap, tileRange, {
                maxStitchDim: 4096,
              });
            }
            c.restore();
          },
          tileRange,
          ephemeralPool: tempPool,
        });
      } finally {
        for (const sc of tempPool) {
          releaseCanvasBackingStore(sc);
        }
      }

      if (params.includeTombo && params.tomboOverlay?.tombo.enabled) {
        ctx.save();
        applyPageTransform(ctx);
        drawMangaTombo(ctx, {
          pageWidth: nativeW,
          pageHeight: nativeH,
          dpi: params.tomboOverlay.dpi,
          isSpread: params.tomboOverlay.isSpread,
          tombo: params.tomboOverlay.tombo,
        });
        ctx.restore();
      }

      const blob = await canvasToBlob(outCanvas, mime, quality);
      if (!blob || blob.size === 0) return null;
      return {blob, canvas: outCanvas};
    };

    let outW = nativeW;
    let outH = nativeH;
    let wasDownscaled = false;
    let rendered = await renderToCanvas(nativeW, nativeH);

    // Graceful mobile Safari fallback if backing-store area exceeds ~16MP
    if (!rendered && nativeW * nativeH > 16_000_000) {
      const safeFactor = Math.sqrt(15_500_000 / (nativeW * nativeH));
      outW = Math.max(512, Math.floor(nativeW * safeFactor));
      outH = Math.max(512, Math.floor(nativeH * safeFactor));
      wasDownscaled = true;
      rendered = await renderToCanvas(outW, outH);
    }

    if (!rendered) {
      throw new Error('ページ画像の書き出しに失敗しました');
    }

    let finalBlob = rendered.blob;
    if (params.format === 'png' && params.dpi && params.dpi > 0) {
      const effectiveDpi = wasDownscaled
        ? Math.max(72, Math.round(params.dpi * (outW / nativeW)))
        : params.dpi;
      finalBlob = await injectPngDpi(finalBlob, effectiveDpi);
    }

    // Build a lightweight <=640px preview data URL to avoid holding multi-MB base64 strings in state
    const maxPreviewEdge = 640;
    const previewScale = Math.min(1, maxPreviewEdge / Math.max(outW, outH));
    let previewUrl = '';
    if (previewScale < 1) {
      const previewCanvas = document.createElement('canvas');
      previewCanvas.width = Math.max(16, Math.round(outW * previewScale));
      previewCanvas.height = Math.max(16, Math.round(outH * previewScale));
      const pCtx = previewCanvas.getContext('2d');
      if (pCtx) {
        pCtx.imageSmoothingEnabled = true;
        pCtx.imageSmoothingQuality = 'high';
        pCtx.drawImage(
          rendered.canvas,
          0,
          0,
          previewCanvas.width,
          previewCanvas.height
        );
        previewUrl = previewCanvas.toDataURL(mime, quality);
      }
    }
    if (!previewUrl) {
      previewUrl = rendered.canvas.toDataURL(mime, quality);
    }

    return {blob: finalBlob, width: outW, height: outH, previewUrl, wasDownscaled};
  }

  /**
   * Generates a crisp aspect-preserving thumbnail of the entire fixed page.
   */
  public generatePageThumbnail(
    layers: LayerConfig[],
    backgroundColor = '#FFFFFF',
    grid?: BoardGridSettings
  ): string {
    const page = this.pageBounds;
    if (!page) return '';
    const maxThumbSide = 320;
    const scale = Math.min(
      1,
      maxThumbSide / Math.max(page.width, page.height)
    );
    const thumbW = Math.max(16, Math.round(page.width * scale));
    const thumbH = Math.max(16, Math.round(page.height * scale));
    const c = document.createElement('canvas');
    c.width = thumbW;
    c.height = thumbH;
    const ctx = c.getContext('2d')!;

    ctx.fillStyle = backgroundColor || '#FFFFFF';
    ctx.fillRect(0, 0, thumbW, thumbH);

    const applyThumbTransform = (tCtx: CanvasRenderingContext2D) => {
      tCtx.setTransform(scale, 0, 0, scale, 0, 0);
    };

    const pageWorld: WorldBounds = {
      minX: 0,
      minY: 0,
      maxX: page.width,
      maxY: page.height,
    };
    ctx.save();
    applyThumbTransform(ctx);
    this.drawBoardGrid(ctx, pageWorld, scale, grid);
    ctx.restore();

    const tileRange = getTileRangeForBounds(pageWorld, 0);
    const tempPool: HTMLCanvasElement[] = [];
    try {
      this.compositeLayerTree({
        destCtx: ctx,
        canvasW: thumbW,
        canvasH: thumbH,
        layers,
        parentId: '',
        applyTransform: applyThumbTransform,
        renderLayerContent: (tCtx, layer, opacity, compositeOp) => {
          const tileMap = this.layerTiles.get(layer.id);
          if (!tileMap || tileMap.size === 0) return;
          tCtx.save();
          tCtx.globalAlpha = opacity;
          tCtx.globalCompositeOperation = compositeOp;
          this.drawTileMapSeamless(tCtx, tileMap, tileRange, {
            maxStitchDim: 1536,
            desiredScreenScale: scale,
          });
          tCtx.restore();
        },
        tileRange,
        ephemeralPool: tempPool,
      });
    } finally {
      for (const sc of tempPool) {
        releaseCanvasBackingStore(sc);
      }
    }
    return c.toDataURL('image/jpeg', 0.78);
  }

  /**
   * Synchronously composites a lightweight full-page snapshot onto an offscreen canvas
   * (scaled so the long edge is at most maxLongSide, default 1080px, with even dimensions
   * for clean VP8/VP9 video encoding). Caller owns the returned canvas and should reset
   * its width/height to 0 after async JPEG encoding.
   */
  public capturePageSnapshotCanvas(
    layers: LayerConfig[],
    backgroundColor = '#FFFFFF',
    grid?: BoardGridSettings,
    maxLongSide = 1080
  ): {canvas: HTMLCanvasElement; width: number; height: number} | null {
    const page = this.pageBounds;
    if (!page) return null;

    const safeMaxSide = Math.max(64, Math.min(2160, Math.round(maxLongSide)));
    const scale = Math.min(
      1,
      safeMaxSide / Math.max(page.width, page.height)
    );
    // Keep even dimensions (>= 16) so VP8/VP9 video encoders never introduce edge padding artifacts
    const toEven = (v: number) => Math.max(16, Math.round(v / 2) * 2);
    const snapW = Math.min(safeMaxSide, toEven(page.width * scale));
    const snapH = Math.min(safeMaxSide, toEven(page.height * scale));
    const scaleX = snapW / page.width;
    const scaleY = snapH / page.height;

    const c = document.createElement('canvas');
    c.width = snapW;
    c.height = snapH;
    const ctx = c.getContext('2d');
    if (!ctx) {
      releaseCanvasBackingStore(c);
      return null;
    }

    const tempPool: HTMLCanvasElement[] = [];
    try {
      ctx.fillStyle = backgroundColor || '#FFFFFF';
      ctx.fillRect(0, 0, snapW, snapH);

      const applySnapTransform = (tCtx: CanvasRenderingContext2D) => {
        tCtx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
      };

      const pageWorld: WorldBounds = {
        minX: 0,
        minY: 0,
        maxX: page.width,
        maxY: page.height,
      };
      if (grid) {
        ctx.save();
        applySnapTransform(ctx);
        this.drawBoardGrid(ctx, pageWorld, Math.min(scaleX, scaleY), grid);
        ctx.restore();
      }

      const tileRange = getTileRangeForBounds(pageWorld, 0);
      this.compositeLayerTree({
        destCtx: ctx,
        canvasW: snapW,
        canvasH: snapH,
        layers,
        parentId: '',
        applyTransform: applySnapTransform,
        renderLayerContent: (tCtx, layer, opacity, compositeOp) => {
          const tileMap = this.getEffectiveLayerTileMap(layer.id);
          if (!tileMap || tileMap.size === 0) return;
          tCtx.save();
          tCtx.globalAlpha = opacity;
          tCtx.globalCompositeOperation = compositeOp;
          this.drawTileMapSeamless(tCtx, tileMap, tileRange, {
            maxStitchDim: 2048,
            desiredScreenScale: Math.min(scaleX, scaleY),
          });
          tCtx.restore();
        },
        tileRange,
        ephemeralPool: tempPool,
      });

      return {canvas: c, width: snapW, height: snapH};
    } catch (err) {
      releaseCanvasBackingStore(c);
      throw err;
    } finally {
      for (const sc of tempPool) {
        releaseCanvasBackingStore(sc);
      }
    }
  }

  /**
   * Captures a lightweight full-page composite snapshot as a JPEG Blob
   * (scaled so the long edge is at most maxLongSide, default 1080px, with even dimensions
   * for clean VP8/VP9 video encoding) for per-page timelapse recording.
   */
  public async capturePageSnapshotBlob(
    layers: LayerConfig[],
    backgroundColor = '#FFFFFF',
    grid?: BoardGridSettings,
    maxLongSide = 1080,
    quality = 0.82
  ): Promise<{blob: Blob; width: number; height: number} | null> {
    const snap = this.capturePageSnapshotCanvas(
      layers,
      backgroundColor,
      grid,
      maxLongSide
    );
    if (!snap) return null;
    try {
      const blob = await new Promise<Blob | null>((resolve) => {
        snap.canvas.toBlob(
          (result) => resolve(result),
          'image/jpeg',
          Math.max(0.4, Math.min(0.95, quality))
        );
      });
      if (!blob) return null;
      return {blob, width: snap.width, height: snap.height};
    } finally {
      releaseCanvasBackingStore(snap.canvas);
    }
  }

  /**
   * Renders a single raster layer's tiles onto a page-sized 1:1 HTMLCanvasElement
   * for PSD export. Returns null if the layer currently has no tiles.
   */
  public renderLayerToCanvas(
    layerId: LayerId,
    width: number,
    height: number
  ): HTMLCanvasElement | null {
    return this.renderLayerToCanvasRegion(layerId, 0, 0, width, height);
  }

  public renderLayerToCanvasRegion(
    layerId: LayerId,
    srcX: number,
    srcY: number,
    width: number,
    height: number
  ): HTMLCanvasElement | null {
    const tileMap = this.getEffectiveLayerTileMap(layerId);
    if (!tileMap || tileMap.size === 0) return null;
    const w = Math.max(1, Math.round(width));
    const h = Math.max(1, Math.round(height));
    const ox = Math.round(srcX);
    const oy = Math.round(srcY);
    const tileRange = getTileRangeForBounds(
      {minX: ox, minY: oy, maxX: ox + w, maxY: oy + h},
      0
    );

    let hasAnyTileInBounds = false;
    for (let ty = tileRange.minTy; ty <= tileRange.maxTy; ty++) {
      for (let tx = tileRange.minTx; tx <= tileRange.maxTx; tx++) {
        if (tileMap.has(tileLocalKey(tx, ty))) {
          hasAnyTileInBounds = true;
          break;
        }
      }
      if (hasAnyTileInBounds) break;
    }
    if (!hasAnyTileInBounds) return null;

    const out = document.createElement('canvas');
    out.width = w;
    out.height = h;
    const ctx = out.getContext('2d');
    if (!ctx) return null;

    for (let ty = tileRange.minTy; ty <= tileRange.maxTy; ty++) {
      for (let tx = tileRange.minTx; tx <= tileRange.maxTx; tx++) {
        const tile = tileMap.get(tileLocalKey(tx, ty));
        if (!tile) continue;
        ctx.drawImage(tile, tx * TILE_SIZE - ox, ty * TILE_SIZE - oy);
      }
    }
    return out;
  }

  /**
   * Exports the currently active page (full or left/right spread half) to a PSD Blob,
   * optionally including a top `トンボガイド` layer when tombo is enabled.
   */
  public exportActivePageToPsdBlob(params: {
    layers: LayerConfig[];
    backgroundColor: string;
    dpi: number;
    isSpread: boolean;
    slice?: 'full' | 'left' | 'right';
    tombo?: MangaTomboSettings;
    includeTomboLayer?: boolean;
  }): Blob {
    const page = this.pageBounds;
    if (!page) {
      throw new Error('固定ページモードではありません');
    }
    const fullW = Math.max(1, Math.round(page.width));
    const fullH = Math.max(1, Math.round(page.height));
    const slice = params.isSpread && params.slice ? params.slice : 'full';
    const halfW = Math.max(1, Math.floor(fullW * 0.5));
    const srcX = slice === 'right' ? halfW : 0;
    const outW =
      slice === 'left' ? halfW : slice === 'right' ? fullW - halfW : fullW;

    const compositeCanvas = document.createElement('canvas');
    compositeCanvas.width = outW;
    compositeCanvas.height = fullH;
    const cCtx = compositeCanvas.getContext('2d');
    if (!cCtx) {
      throw new Error('PSD合成キャンバスの生成に失敗しました');
    }

    cCtx.fillStyle = params.backgroundColor || '#FFFFFF';
    cCtx.fillRect(0, 0, outW, fullH);

    const regionWorld: WorldBounds = {
      minX: srcX,
      minY: 0,
      maxX: srcX + outW,
      maxY: fullH,
    };
    const tileRange = getTileRangeForBounds(regionWorld, 0);
    const applyRegionTransform = (c: CanvasRenderingContext2D) => {
      c.setTransform(1, 0, 0, 1, -srcX, 0);
    };

    const tempPool: HTMLCanvasElement[] = [];
    let tomboCanvas: HTMLCanvasElement | null = null;
    try {
      this.compositeLayerTree({
        destCtx: cCtx,
        canvasW: outW,
        canvasH: fullH,
        layers: params.layers,
        parentId: '',
        applyTransform: applyRegionTransform,
        renderLayerContent: (c, layer, opacity, compositeOp) => {
          const tileMap = this.getEffectiveLayerTileMap(layer.id);
          if (!tileMap || tileMap.size === 0) return;
          c.save();
          c.globalAlpha = opacity;
          c.globalCompositeOperation = compositeOp;
          for (let ty = tileRange.minTy; ty <= tileRange.maxTy; ty++) {
            for (let tx = tileRange.minTx; tx <= tileRange.maxTx; tx++) {
              const tile = tileMap.get(tileLocalKey(tx, ty));
              if (!tile) continue;
              c.drawImage(tile, tx * TILE_SIZE, ty * TILE_SIZE);
            }
          }
          c.restore();
        },
        tileRange,
        ephemeralPool: tempPool,
      });

      const extraTopLayers: PsdExtraTopLayer[] = [];
      if (params.includeTomboLayer && params.tombo?.enabled) {
        tomboCanvas = renderTomboLayerCanvas({
          pageWidth: fullW,
          pageHeight: fullH,
          dpi: params.dpi,
          isSpread: params.isSpread,
          tombo: params.tombo,
          slice,
        });
        if (tomboCanvas) {
          cCtx.setTransform(1, 0, 0, 1, 0, 0);
          cCtx.drawImage(tomboCanvas, 0, 0);
          extraTopLayers.push({
            name: 'トンボガイド',
            canvas: tomboCanvas,
            opacity: 1,
            visible: true,
            locked: true,
          });
        }
      }

      return exportPageToPsdBlob({
        width: outW,
        height: fullH,
        dpi: params.dpi,
        backgroundColor: params.backgroundColor,
        layers: params.layers,
        renderLayerCanvas: (layerId) =>
          this.renderLayerToCanvasRegion(layerId, srcX, 0, outW, fullH),
        compositeCanvas,
        extraTopLayers,
      });
    } finally {
      for (const sc of tempPool) {
        releaseCanvasBackingStore(sc);
      }
      if (tomboCanvas) {
        releaseCanvasBackingStore(tomboCanvas);
      }
      releaseCanvasBackingStore(compositeCanvas);
    }
  }

  /**
   * Exports an arbitrary stored (non-active) page from its TileRecord[] to one or two
   * PSD Blobs (supporting spread left/right splitting and optional `トンボガイド` layer).
   */
  public async exportArbitraryPageToPsdBlobs(params: {
    pageWidth: number;
    pageHeight: number;
    layers: LayerConfig[];
    backgroundColor: string;
    dpi: number;
    isSpread: boolean;
    slices: readonly ('full' | 'left' | 'right')[];
    tombo?: MangaTomboSettings;
    includeTomboLayer?: boolean;
    tiles: TileRecord[];
  }): Promise<Blob[]> {
    const fullW = Math.max(1, Math.round(params.pageWidth));
    const fullH = Math.max(1, Math.round(params.pageHeight));
    const halfW = Math.max(1, Math.floor(fullW * 0.5));

    const tempLayerTiles = new Map<LayerId, Map<string, HTMLCanvasElement>>();
    const allTempTileCanvases: HTMLCanvasElement[] = [];

    try {
      for (const rec of params.tiles) {
        if (!rec.blob || rec.blob.size === 0) continue;
        let bmp: ImageBitmap | null = null;
        try {
          if (typeof createImageBitmap === 'function') {
            bmp = await createImageBitmap(rec.blob);
          }
        } catch {
          bmp = null;
        }
        const tileCanvas = document.createElement('canvas');
        tileCanvas.width = TILE_SIZE;
        tileCanvas.height = TILE_SIZE;
        const tCtx = tileCanvas.getContext('2d');
        if (!tCtx) {
          bmp?.close();
          continue;
        }
        if (bmp) {
          tCtx.drawImage(bmp, 0, 0);
          bmp.close();
        } else {
          const url = URL.createObjectURL(rec.blob);
          try {
            const img = await new Promise<HTMLImageElement>((resolve, reject) => {
              const el = new Image();
              el.onload = () => resolve(el);
              el.onerror = () => reject(new Error('Tile load failed'));
              el.src = url;
            });
            tCtx.drawImage(img, 0, 0);
          } catch {
            continue;
          } finally {
            URL.revokeObjectURL(url);
          }
        }
        allTempTileCanvases.push(tileCanvas);
        let lMap = tempLayerTiles.get(rec.layerId);
        if (!lMap) {
          lMap = new Map();
          tempLayerTiles.set(rec.layerId, lMap);
        }
        lMap.set(tileLocalKey(rec.tx, rec.ty), tileCanvas);
      }

      const results: Blob[] = [];
      for (const rawSlice of params.slices) {
        const slice = params.isSpread ? rawSlice : 'full';
        const srcX = slice === 'right' ? halfW : 0;
        const outW =
          slice === 'left' ? halfW : slice === 'right' ? fullW - halfW : fullW;

        const compositeCanvas = document.createElement('canvas');
        compositeCanvas.width = outW;
        compositeCanvas.height = fullH;
        const cCtx = compositeCanvas.getContext('2d');
        if (!cCtx) {
          throw new Error('PSD合成キャンバスの生成に失敗しました');
        }
        cCtx.fillStyle = params.backgroundColor || '#FFFFFF';
        cCtx.fillRect(0, 0, outW, fullH);

        const regionWorld: WorldBounds = {
          minX: srcX,
          minY: 0,
          maxX: srcX + outW,
          maxY: fullH,
        };
        const tileRange = getTileRangeForBounds(regionWorld, 0);
        const applyRegionTransform = (c: CanvasRenderingContext2D) => {
          c.setTransform(1, 0, 0, 1, -srcX, 0);
        };

        const tempPool: HTMLCanvasElement[] = [];
        let tomboCanvas: HTMLCanvasElement | null = null;
        try {
          this.compositeLayerTree({
            destCtx: cCtx,
            canvasW: outW,
            canvasH: fullH,
            layers: params.layers,
            parentId: '',
            applyTransform: applyRegionTransform,
            renderLayerContent: (c, layer, opacity, compositeOp) => {
              const tileMap = tempLayerTiles.get(layer.id);
              if (!tileMap || tileMap.size === 0) return;
              c.save();
              c.globalAlpha = opacity;
              c.globalCompositeOperation = compositeOp;
              for (let ty = tileRange.minTy; ty <= tileRange.maxTy; ty++) {
                for (let tx = tileRange.minTx; tx <= tileRange.maxTx; tx++) {
                  const tile = tileMap.get(tileLocalKey(tx, ty));
                  if (!tile) continue;
                  c.drawImage(tile, tx * TILE_SIZE, ty * TILE_SIZE);
                }
              }
              c.restore();
            },
            tileRange,
            ephemeralPool: tempPool,
          });

          const extraTopLayers: PsdExtraTopLayer[] = [];
          if (params.includeTomboLayer && params.tombo?.enabled) {
            tomboCanvas = renderTomboLayerCanvas({
              pageWidth: fullW,
              pageHeight: fullH,
              dpi: params.dpi,
              isSpread: params.isSpread,
              tombo: params.tombo,
              slice,
            });
            if (tomboCanvas) {
              cCtx.setTransform(1, 0, 0, 1, 0, 0);
              cCtx.drawImage(tomboCanvas, 0, 0);
              extraTopLayers.push({
                name: 'トンボガイド',
                canvas: tomboCanvas,
                opacity: 1,
                visible: true,
                locked: true,
              });
            }
          }

          const blob = exportPageToPsdBlob({
            width: outW,
            height: fullH,
            dpi: params.dpi,
            backgroundColor: params.backgroundColor,
            layers: params.layers,
            renderLayerCanvas: (layerId) => {
              const tileMap = tempLayerTiles.get(layerId);
              if (!tileMap || tileMap.size === 0) return null;
              let hasAny = false;
              for (let ty = tileRange.minTy; ty <= tileRange.maxTy && !hasAny; ty++) {
                for (let tx = tileRange.minTx; tx <= tileRange.maxTx; tx++) {
                  if (tileMap.has(tileLocalKey(tx, ty))) {
                    hasAny = true;
                    break;
                  }
                }
              }
              if (!hasAny) return null;
              const lc = document.createElement('canvas');
              lc.width = outW;
              lc.height = fullH;
              const lCtx = lc.getContext('2d');
              if (!lCtx) return null;
              for (let ty = tileRange.minTy; ty <= tileRange.maxTy; ty++) {
                for (let tx = tileRange.minTx; tx <= tileRange.maxTx; tx++) {
                  const tile = tileMap.get(tileLocalKey(tx, ty));
                  if (!tile) continue;
                  lCtx.drawImage(tile, tx * TILE_SIZE - srcX, ty * TILE_SIZE);
                }
              }
              return lc;
            },
            compositeCanvas,
            extraTopLayers,
          });
          results.push(blob);
        } finally {
          for (const sc of tempPool) {
            releaseCanvasBackingStore(sc);
          }
          if (tomboCanvas) {
            releaseCanvasBackingStore(tomboCanvas);
          }
          releaseCanvasBackingStore(compositeCanvas);
        }
      }
      return results;
    } finally {
      for (const tc of allTempTileCanvases) {
        releaseCanvasBackingStore(tc);
      }
    }
  }

  /**
   * Renders a full-page composite canvas (either 1:1 for PSD merged preview or
   * aspect-fitted to maxDim for the floating Navigator sub-view).
   */
  public renderFullPageCompositeCanvas(params: {
    layers: LayerConfig[];
    includeBackground: boolean;
    backgroundColor: string;
    grid?: BoardGridSettings;
    includeGrid?: boolean;
    maxDim?: number;
  }): HTMLCanvasElement | null {
    const page = this.pageBounds;
    if (!page) return null;
    const nativeW = Math.max(1, page.width);
    const nativeH = Math.max(1, page.height);
    const scale =
      params.maxDim && params.maxDim > 0
        ? Math.min(1, params.maxDim / Math.max(nativeW, nativeH))
        : 1;
    const outW = Math.max(16, Math.round(nativeW * scale));
    const outH = Math.max(16, Math.round(nativeH * scale));
    const isOneToOne = outW === nativeW && outH === nativeH;

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    if (params.includeBackground) {
      ctx.fillStyle = params.backgroundColor || '#FFFFFF';
      ctx.fillRect(0, 0, outW, outH);
    }

    const scaleX = outW / nativeW;
    const scaleY = outH / nativeH;
    const applyTransform = (c: CanvasRenderingContext2D) => {
      if (isOneToOne) {
        c.setTransform(1, 0, 0, 1, 0, 0);
      } else {
        c.setTransform(scaleX, 0, 0, scaleY, 0, 0);
        c.imageSmoothingEnabled = true;
        c.imageSmoothingQuality = 'high';
      }
    };

    const pageWorld: WorldBounds = {
      minX: 0,
      minY: 0,
      maxX: nativeW,
      maxY: nativeH,
    };

    if (params.includeGrid && params.grid?.visible) {
      ctx.save();
      applyTransform(ctx);
      this.drawBoardGrid(ctx, pageWorld, scaleX, params.grid);
      ctx.restore();
    }

    const tileRange = getTileRangeForBounds(pageWorld, 0);
    const tempPool: HTMLCanvasElement[] = [];
    try {
      this.compositeLayerTree({
        destCtx: ctx,
        canvasW: outW,
        canvasH: outH,
        layers: params.layers,
        parentId: '',
        applyTransform,
        renderLayerContent: (c, layer, opacity, compositeOp) => {
          const tileMap = this.getEffectiveLayerTileMap(layer.id);
          if (!tileMap || tileMap.size === 0) return;
          c.save();
          c.globalAlpha = opacity;
          c.globalCompositeOperation = compositeOp;
          if (isOneToOne) {
            for (let ty = tileRange.minTy; ty <= tileRange.maxTy; ty++) {
              for (let tx = tileRange.minTx; tx <= tileRange.maxTx; tx++) {
                const tile = tileMap.get(tileLocalKey(tx, ty));
                if (!tile) continue;
                c.drawImage(tile, tx * TILE_SIZE, ty * TILE_SIZE);
              }
            }
          } else {
            this.drawTileMapSeamless(c, tileMap, tileRange, {
              maxStitchDim: 2048,
              desiredScreenScale: scaleX,
            });
          }
          c.restore();
        },
        tileRange,
        ephemeralPool: tempPool,
      });
    } finally {
      for (const sc of tempPool) {
        releaseCanvasBackingStore(sc);
      }
    }
    return canvas;
  }

  /**
   * Renders an arbitrary stored page from its TileRecord[] into a PNG/JPEG Blob
   * at full page resolution without disturbing the currently active page state.
   */
  public async exportArbitraryPageFromTiles(params: {
    pageWidth: number;
    pageHeight: number;
    layers: LayerConfig[];
    backgroundColor: string;
    grid?: BoardGridSettings;
    includeBackground: boolean;
    includeGrid?: boolean;
    tomboOverlay?: TomboOverlayConfig;
    includeTombo?: boolean;
    format: ExportFormat;
    jpegQuality?: number;
    dpi?: number;
    tiles: TileRecord[];
  }): Promise<Blob> {
    const nativeW = Math.max(1, Math.round(params.pageWidth));
    const nativeH = Math.max(1, Math.round(params.pageHeight));
    const mime = params.format === 'jpeg' ? 'image/jpeg' : 'image/png';
    const quality =
      params.format === 'jpeg'
        ? clamp(params.jpegQuality ?? 0.92, 0.5, 1)
        : undefined;

    // Decode TileRecord blobs into a temporary per-layer map
    const tempLayerTiles = new Map<LayerId, Map<string, HTMLCanvasElement>>();
    const allTempTileCanvases: HTMLCanvasElement[] = [];

    try {
      for (const rec of params.tiles) {
        if (!rec.blob || rec.blob.size === 0) continue;
        let bmp: ImageBitmap | null = null;
        try {
          if (typeof createImageBitmap === 'function') {
            bmp = await createImageBitmap(rec.blob);
          }
        } catch {
          bmp = null;
        }
        const tileCanvas = document.createElement('canvas');
        tileCanvas.width = TILE_SIZE;
        tileCanvas.height = TILE_SIZE;
        const tCtx = tileCanvas.getContext('2d');
        if (!tCtx) {
          bmp?.close();
          continue;
        }
        if (bmp) {
          tCtx.drawImage(bmp, 0, 0);
          bmp.close();
        } else {
          const url = URL.createObjectURL(rec.blob);
          try {
            const img = await new Promise<HTMLImageElement>((resolve, reject) => {
              const el = new Image();
              el.onload = () => resolve(el);
              el.onerror = () => reject(new Error('Tile load failed'));
              el.src = url;
            });
            tCtx.drawImage(img, 0, 0);
          } catch {
            // Skip corrupt tile gracefully
            continue;
          } finally {
            URL.revokeObjectURL(url);
          }
        }
        allTempTileCanvases.push(tileCanvas);
        let lMap = tempLayerTiles.get(rec.layerId);
        if (!lMap) {
          lMap = new Map();
          tempLayerTiles.set(rec.layerId, lMap);
        }
        lMap.set(tileLocalKey(rec.tx, rec.ty), tileCanvas);
      }

      const outCanvas = document.createElement('canvas');
      outCanvas.width = nativeW;
      outCanvas.height = nativeH;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) {
        throw new Error('ページ出力用キャンバスの生成に失敗しました');
      }

      if (params.includeBackground || params.format === 'jpeg') {
        ctx.fillStyle = params.backgroundColor || '#FFFFFF';
        ctx.fillRect(0, 0, nativeW, nativeH);
      }

      const pageWorld: WorldBounds = {
        minX: 0,
        minY: 0,
        maxX: nativeW,
        maxY: nativeH,
      };
      const identityTransform = (c: CanvasRenderingContext2D) => {
        c.setTransform(1, 0, 0, 1, 0, 0);
      };

      if (params.includeGrid && params.grid?.visible) {
        ctx.save();
        identityTransform(ctx);
        this.drawBoardGrid(ctx, pageWorld, 1, params.grid);
        ctx.restore();
      }

      const tileRange = getTileRangeForBounds(pageWorld, 0);
      const tempPool: HTMLCanvasElement[] = [];
      try {
        this.compositeLayerTree({
          destCtx: ctx,
          canvasW: nativeW,
          canvasH: nativeH,
          layers: params.layers,
          parentId: '',
          applyTransform: identityTransform,
          renderLayerContent: (c, layer, opacity, compositeOp) => {
            const tileMap = tempLayerTiles.get(layer.id);
            if (!tileMap || tileMap.size === 0) return;
            c.save();
            c.globalAlpha = opacity;
            c.globalCompositeOperation = compositeOp;
            for (let ty = tileRange.minTy; ty <= tileRange.maxTy; ty++) {
              for (let tx = tileRange.minTx; tx <= tileRange.maxTx; tx++) {
                const tile = tileMap.get(tileLocalKey(tx, ty));
                if (!tile) continue;
                c.drawImage(tile, tx * TILE_SIZE, ty * TILE_SIZE);
              }
            }
            c.restore();
          },
          tileRange,
          ephemeralPool: tempPool,
        });
      } finally {
        for (const sc of tempPool) {
          releaseCanvasBackingStore(sc);
        }
      }

      if (params.includeTombo && params.tomboOverlay?.tombo.enabled) {
        ctx.save();
        identityTransform(ctx);
        drawMangaTombo(ctx, {
          pageWidth: nativeW,
          pageHeight: nativeH,
          dpi: params.tomboOverlay.dpi,
          isSpread: params.tomboOverlay.isSpread,
          tombo: params.tomboOverlay.tombo,
        });
        ctx.restore();
      }

      const rawBlob = await canvasToBlob(outCanvas, mime, quality);
      releaseCanvasBackingStore(outCanvas);
      if (!rawBlob || rawBlob.size === 0) {
        throw new Error('ページ画像のエンコードに失敗しました');
      }
      if (params.format === 'png' && params.dpi && params.dpi > 0) {
        return await injectPngDpi(rawBlob, params.dpi);
      }
      return rawBlob;
    } finally {
      for (const tc of allTempTileCanvases) {
        releaseCanvasBackingStore(tc);
      }
    }
  }

  /**
   * Slices a full-page HTMLCanvasElement into non-empty 512x512 PNG TileRecords
   * ready to be persisted via SketchbookStorageAdapter.savePageTilesBatch().
   */
  public async sliceCanvasToTileRecords(
    boardId: string,
    layerId: LayerId,
    canvas: HTMLCanvasElement
  ): Promise<TileRecord[]> {
    const w = canvas.width;
    const h = canvas.height;
    if (w <= 0 || h <= 0) return [];
    const maxTx = Math.floor((w - 1) / TILE_SIZE);
    const maxTy = Math.floor((h - 1) / TILE_SIZE);
    const now = Date.now();
    const out: TileRecord[] = [];

    const tileCanvas = document.createElement('canvas');
    tileCanvas.width = TILE_SIZE;
    tileCanvas.height = TILE_SIZE;
    const tCtx = tileCanvas.getContext('2d', {willReadFrequently: true});
    if (!tCtx) return [];

    try {
      for (let ty = 0; ty <= maxTy; ty++) {
        for (let tx = 0; tx <= maxTx; tx++) {
          const sx = tx * TILE_SIZE;
          const sy = ty * TILE_SIZE;
          const sw = Math.min(TILE_SIZE, w - sx);
          const sh = Math.min(TILE_SIZE, h - sy);
          if (sw <= 0 || sh <= 0) continue;

          tCtx.clearRect(0, 0, TILE_SIZE, TILE_SIZE);
          tCtx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);

          const data = tCtx.getImageData(0, 0, sw, sh).data;
          let hasAlpha = false;
          for (let i = 3; i < data.length; i += 4) {
            if (data[i] !== 0) {
              hasAlpha = true;
              break;
            }
          }
          if (!hasAlpha) continue;

          const blob = await canvasToBlob(tileCanvas, 'image/png');
          if (!blob || blob.size === 0) continue;
          out.push({
            key: makeTileDbKey(boardId, layerId, tx, ty),
            boardId,
            layerId,
            tx,
            ty,
            blob,
            updatedAt: now,
          });
        }
      }
    } finally {
      releaseCanvasBackingStore(tileCanvas);
    }

    return out;
  }

  private schedulePersist(): void {
    if (this.persistTimer !== null) {
      window.clearTimeout(this.persistTimer);
    }
    this.persistTimer = window.setTimeout(() => {
      this.persistTimer = null;
      if (this.activeStroke) {
        this.schedulePersist();
        return;
      }
      void this.flushDirtyTiles({background: true});
    }, 1400);
  }

  public async flushDirtyTiles(options?: {
    background?: boolean;
  }): Promise<void> {
    const targetBoardId = this.boardId;
    if (!targetBoardId || this.dirtyTileKeys.size === 0) return;

    const isBackground = options?.background === true;
    const pendingKeys = Array.from(this.dirtyTileKeys);
    this.dirtyTileKeys.clear();

    const toSave: TileRecord[] = [];
    const toDelete: string[] = [];
    const now = Date.now();

    // Snapshot tile references synchronously before async blob encoding so
    // a board/page switch mid-flush can never mis-key or drop another page's tiles.
    const snapshotJobs: Array<{
      compositeKey: string;
      layerId: LayerId;
      tx: number;
      ty: number;
      dbKey: string;
      tile: HTMLCanvasElement;
    }> = [];

    for (const composite of pendingKeys) {
      const [layerIdStr, txStr, tyStr] = composite.split('|');
      const layerId = layerIdStr as LayerId;
      const tx = Number(txStr);
      const ty = Number(tyStr);
      const dbKey = makeTileDbKey(targetBoardId, layerId, tx, ty);
      const layerMap = this.layerTiles.get(layerId);
      const tile = layerMap?.get(tileLocalKey(tx, ty));

      if (!tile || isCanvasEmpty(tile)) {
        layerMap?.delete(tileLocalKey(tx, ty));
        releaseCanvasBackingStore(tile);
        toDelete.push(dbKey);
        continue;
      }

      snapshotJobs.push({compositeKey: composite, layerId, tx, ty, dbKey, tile});
    }

    let interruptedByStroke = false;
    for (let i = 0; i < snapshotJobs.length; i++) {
      // If the user started drawing again during a background flush, yield remaining
      // PNG encodings back to the dirty queue so the new stroke stays responsive.
      if (
        isBackground &&
        (this.activeStroke !== null || this.boardId !== targetBoardId)
      ) {
        if (this.boardId === targetBoardId) {
          for (let r = i; r < snapshotJobs.length; r++) {
            this.dirtyTileKeys.add(snapshotJobs[r].compositeKey);
          }
          interruptedByStroke = true;
        }
        break;
      }

      const job = snapshotJobs[i];
      const blob = await canvasToBlob(job.tile, 'image/png');
      if (blob) {
        toSave.push({
          key: job.dbKey,
          boardId: targetBoardId,
          layerId: job.layerId,
          tx: job.tx,
          ty: job.ty,
          blob,
          updatedAt: now,
        });
      }

      // Gently yield every 2 PNG encodings during background flushes on high-DPI pages
      if (isBackground && (i + 1) % 2 === 0 && i + 1 < snapshotJobs.length) {
        await new Promise<void>((resolve) => {
          window.setTimeout(resolve, 0);
        });
      }
    }

    if (this.tileStorageBridge && (toSave.length > 0 || toDelete.length > 0)) {
      await this.tileStorageBridge.saveTilesBatch(toSave, toDelete);
    }
    if (this.boardId === targetBoardId) {
      if (interruptedByStroke) {
        this.schedulePersist();
      } else {
        this.onDirtyChange?.();
      }
    }
  }
}
