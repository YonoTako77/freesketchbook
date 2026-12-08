export type LayerId = string;

export const MIN_LAYERS = 1;
export const MAX_LAYERS = 50;

export type LayerBlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'plus'
  | 'darken'
  | 'lighten';

export const LAYER_BLEND_MODE_OPTIONS: ReadonlyArray<{
  id: LayerBlendMode;
  label: string;
}> = [
  {id: 'normal', label: '通常'},
  {id: 'multiply', label: '乗算'},
  {id: 'screen', label: 'スクリーン'},
  {id: 'overlay', label: 'オーバーレイ'},
  {id: 'plus', label: '加算（発光）'},
  {id: 'darken', label: '比較（暗）'},
  {id: 'lighten', label: '比較（明）'},
];

export const LAYER_COLOR_TAGS: ReadonlyArray<{
  name: string;
  color: string;
}> = [
  {name: 'レッド', color: '#EF4444'},
  {name: 'オレンジ', color: '#F97316'},
  {name: 'イエロー', color: '#EAB308'},
  {name: 'グリーン', color: '#22C55E'},
  {name: 'ブルー', color: '#3B82F6'},
  {name: 'パープル', color: '#8B5CF6'},
  {name: 'ピンク', color: '#EC4899'},
];

export function normalizeLayerBlendMode(value: unknown): LayerBlendMode {
  switch (value) {
    case 'multiply':
    case 'screen':
    case 'overlay':
    case 'plus':
    case 'darken':
    case 'lighten':
      return value;
    default:
      return 'normal';
  }
}

export interface LayerConfig {
  id: LayerId;
  index: number; // 1 to N (bottom to top)
  name: string;
  visible: boolean;
  locked?: boolean;
  opacity: number; // 0 to 1
  blendMode?: LayerBlendMode; // default 'normal'
  clipToBelow?: boolean; // default false (clip to layer/folder below)
  alphaLock?: boolean; // default false (protect transparent pixels; always false on folders)
  isFolder?: boolean; // default false
  parentFolderId?: string; // default '' (empty for root)
  folderExpanded?: boolean; // default true
  colorTag?: string; // default '' (7-color tag hex e.g. '#3B82F6', empty if unset)
}

export type ToolType =
  | 'pen'
  | 'watercolor'
  | 'oil'
  | 'spray'
  | 'fill'
  | 'gradient'
  | 'select'
  | 'eyedropper'
  | 'eraser'
  | 'hand'
  | 'moveLayer'
  | 'autoSelectLayer';

export type MoveSlotTool = 'hand' | 'moveLayer' | 'autoSelectLayer';

export function isMoveSlotTool(tool: ToolType): tool is MoveSlotTool {
  return tool === 'hand' || tool === 'moveLayer' || tool === 'autoSelectLayer';
}

export interface MoveLayerSettings {
  /** タッチ／クリック位置の可視レイヤーを自動選択してから移動する */
  autoSelectOnTouch: boolean;
  /** 自動選択時にレイヤーがフォルダ配下なら親フォルダごと選択する */
  selectParentFolder: boolean;
}

export const DEFAULT_MOVE_LAYER_SETTINGS: MoveLayerSettings = {
  autoSelectOnTouch: false,
  selectParentFolder: false,
};

export type PenVariant = 'pencil' | 'ink';

export type PencilHardness = '2H' | 'HB' | '2B' | '6B';

export type AirbrushMode = 'paint' | 'blur';

export type StrokeResponsePriority = 'low-latency' | 'balanced';

export type FillMode = 'bucket' | 'rect' | 'lasso' | 'all';

export type SelectionShape = 'lasso' | 'rect' | 'ellipse';

export type SelectionLayerScope = 'active' | 'visible' | 'custom';

export type EyedropperSource = 'all' | 'active';

export type PressureCurvePreset =
  | 'soft'
  | 'standard'
  | 'firm'
  | 's-curve'
  | 'custom';

export const MIN_PRESSURE_CURVE_POINTS = 2;
export const MAX_PRESSURE_CURVE_POINTS = 8;
export const MIN_PRESSURE_POINT_GAP = 0.03;

export interface PressureCurvePoint {
  x: number; // 0..1 (input pressure)
  y: number; // 0..1 (output pressure)
}

export interface GlobalPressureSettings {
  preset: PressureCurvePreset;
  /** Multi-point monotone cubic spline control points (2..8 pts, endpoints adjustable in x & y) */
  points: PressureCurvePoint[];
  /** Legacy 2-point cubic Bezier fallback synced for backward compatibility */
  cp1: PressureCurvePoint;
  cp2: PressureCurvePoint;
  lowLatencyPreview: boolean;
  responsePriority: StrokeResponsePriority;
  desynchronizedCanvas: boolean;
  /** True only when the user explicitly opted into experimental desynchronized Canvas after v2 default-OFF migration */
  desynchronizedCanvasOptIn?: boolean;
}

export interface ToolBrushProfile {
  size: number;
  opacity: number;
  smoothing: number; // 0..100 (velocity-adaptive stabilizer)
  pressureEnabled: boolean;
  pressureSizeEnabled: boolean;
  pressureMinSize: number; // 0.05..1
  pressureOpacityEnabled: boolean;
  pressureMinOpacity: number; // 0.02..1
  taperEnabled: boolean;
  taperStrength: number; // 0..1
  pencilHardness?: PencilHardness;
  pencilGrain?: number; // 0..1 (world-locked paper tooth strength)
  pencilTiltEnabled?: boolean;
  airbrushMode?: AirbrushMode;
  airbrushHardness?: number; // 0..1 (0 = ultra-soft gradient, 1 = crisp edge)
  airbrushGrain?: number; // 0..1 (0 = silky smooth, >0 = subtle mist noise)
  airbrushBlurStrength?: number; // 0.1..1 (Gaussian blur strength in blur mode)
}

export interface BrushSettings {
  color: string;
  size: number; // px in world units
  opacity: number; // 0.05 to 1
  penVariant: PenVariant;
  pencilHardness: PencilHardness;
  pencilGrain: number; // 0 to 1
  pencilTiltEnabled: boolean;
  oilMix: number; // 0 to 1 (per-bristle wet color pickup strength)
  oilLoad: number; // 0.1 to 1 (paint stretch / reservoir length)
  airbrushMode: AirbrushMode;
  airbrushHardness: number; // 0 to 1
  airbrushGrain: number; // 0 to 1
  airbrushBlurStrength: number; // 0.1 to 1
  fillMode: FillMode;
  fillTolerance: number; // 0 to 100
  fillGapClose: number; // 0 to 10 px (morphological closing radius for line-art gaps)
  fillExpand: number; // -3 to +5 px (post-fill mask dilation/erosion)
  selectionShape: SelectionShape;
  eyedropperSource: EyedropperSource;
  smoothing: number; // 0 to 100
  pressureEnabled: boolean;
  pressureSizeEnabled: boolean;
  pressureMinSize: number; // 0.05 to 1
  pressureOpacityEnabled: boolean;
  pressureMinOpacity: number; // 0.02 to 1
  taperEnabled: boolean;
  taperStrength: number; // 0 to 1
}

export const AIRBRUSH_HARDNESS_PRESETS: ReadonlyArray<{
  id: 'ultra-soft' | 'soft' | 'medium' | 'hard';
  label: string;
  value: number;
}> = [
  {id: 'ultra-soft', label: '超ソフト', value: 0.0},
  {id: 'soft', label: 'ソフト', value: 0.25},
  {id: 'medium', label: 'ミディアム', value: 0.6},
  {id: 'hard', label: 'ハード', value: 0.92},
];

export interface CameraState {
  x: number; // World coordinate at viewport center
  y: number;
  zoom: number; // 0.1 to 12
  rotation: number; // Radians
  flipHorizontal?: boolean; // Non-destructive horizontal mirror preview
}

export type BoardGridType = 'grid' | 'ruled' | 'dot';

export interface BoardGridSettings {
  visible: boolean;
  type: BoardGridType;
  color: string;
  opacity: number; // 0.05 to 1
  spacing: number; // 16 to 160 world px
}

export type BoardResolutionScale = 1 | 1.5 | 2;

export const BOARD_RESOLUTION_SCALE_OPTIONS: readonly BoardResolutionScale[] = [
  1, 1.5, 2,
] as const;

export const BOARD_MIN_DPI = 72;
export const BOARD_MAX_DPI = 600;
export const BOARD_DPI_PRESETS = [72, 150, 300, 350, 600] as const;

export interface BoardRecord {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  camera: CameraState;
  backgroundColor: string;
  grid?: BoardGridSettings;
  layers: LayerConfig[];
  thumbnailDataUrl?: string;
  /** Internal pixel density multiplier for infinite canvas (1 = standard, 1.5 = hi-res, 2 = ultra hi-res) */
  resolutionScale?: number;
  /** Reference DPI used for export metadata and physical print size readout */
  dpi?: number;
}

export interface TileRecord {
  key: string; // `${boardId}:${layerId}:${tx}:${ty}`
  boardId: string;
  layerId: LayerId;
  tx: number;
  ty: number;
  blob: Blob;
  updatedAt: number;
}

export function makeTileDbKey(
  boardId: string,
  layerId: LayerId,
  tx: number,
  ty: number
): string {
  return `${boardId}:${layerId}:${tx}:${ty}`;
}

export interface CropRectScreen {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ExportScope = 'viewport' | 'selection';
export type ExportFormat = 'png' | 'jpeg';

export type CreativeToolType =
  | 'pen'
  | 'watercolor'
  | 'oil'
  | 'spray'
  | 'fill'
  | 'gradient'
  | 'select';
export type DockPosition = 'top' | 'bottom' | 'left' | 'right';
export type DockPopover = 'tool' | 'layers' | 'ruler' | 'more' | null;

export type RulerType =
  | 'line'
  | 'parallel'
  | 'ellipse'
  | 'symmetry'
  | 'perspective';
export type RulerTypeCode = 0 | 1 | 2 | 3 | 4;
export type StraightLineMode = 'preview' | 'realtime';
export type SymmetryCount = 2 | 3 | 4 | 6 | 8 | 12;

export const MAX_PAGE_RULERS = 24;

export const SYMMETRY_COUNT_OPTIONS: readonly SymmetryCount[] = [
  2, 3, 4, 6, 8, 12,
] as const;

export function rulerTypeToCode(type: RulerType): RulerTypeCode {
  switch (type) {
    case 'line':
      return 0;
    case 'parallel':
      return 1;
    case 'ellipse':
      return 2;
    case 'symmetry':
      return 3;
    case 'perspective':
      return 4;
  }
}

export function rulerCodeToType(code: number): RulerType {
  switch (code) {
    case 1:
      return 'parallel';
    case 2:
      return 'ellipse';
    case 3:
      return 'symmetry';
    case 4:
      return 'perspective';
    default:
      return 'line';
  }
}

export function getRulerTypeLabel(type: RulerType | RulerTypeCode): string {
  const t = typeof type === 'number' ? rulerCodeToType(type) : type;
  switch (t) {
    case 'line':
      return '直線';
    case 'parallel':
      return '平行線';
    case 'ellipse':
      return '円・楕円';
    case 'symmetry':
      return '対称';
    case 'perspective':
      return 'パース';
  }
}

export function normalizeSymmetryCount(val: unknown): SymmetryCount {
  if (
    val === 2 ||
    val === 3 ||
    val === 4 ||
    val === 6 ||
    val === 8 ||
    val === 12
  ) {
    return val;
  }
  return 2;
}

export interface RulerInstance {
  id: string;
  name: string;
  type: RulerTypeCode; // 0:Line, 1:Parallel, 2:Ellipse, 3:Symmetry, 4:Perspective
  visible: boolean;
  locked: boolean;
  isFolder?: boolean; // default false
  parentFolderId?: string; // default ''
  folderExpanded?: boolean; // default true
  centerX: number;
  centerY: number;
  angleRad: number;
  ellipseRx: number;
  ellipseRy: number;
  ellipseLockCircle: boolean;
  ellipseConcentric: boolean;
  symmetryCount: number;
  symmetryMirror: boolean;
  vp1X: number;
  vp1Y: number;
  vp2X?: number;
  vp2Y?: number;
}

export interface PersistedPageRulers {
  enabled: boolean;
  type: number;
  angleSnap15: boolean;
  symmetryCount: number;
  symmetryMirror: boolean;
  straightLineMode: number; // 0: preview, 1: realtime
  straightLineAngleSnap15: boolean;
  snapActiveRulerOnly: boolean;
  perspectiveEyeLevelMagnet: boolean;
  activeRulerId: string;
  rulers: RulerInstance[];
}

export interface RulerSettings {
  enabled: boolean;
  type: RulerType;
  locked: boolean;
  angleSnap15: boolean;
  /** World-space center of the active ruler */
  centerX: number;
  centerY: number;
  /** Orientation angle in radians (0 = horizontal, PI/2 = vertical) */
  angleRad: number;
  /** Ellipse semi-axes in world px */
  ellipseRx: number;
  ellipseRy: number;
  ellipseLockCircle: boolean;
  ellipseConcentric: boolean;
  /** Symmetry divisions (2 = bilateral mirror, 3..12 = radial/kaleidoscope) */
  symmetryCount: SymmetryCount;
  symmetryMirror: boolean;
  /** Active perspective vanishing points */
  vp1X: number;
  vp1Y: number;
  vp2X?: number;
  vp2Y?: number;
  /** Hold-key straight-line drawing behavior */
  straightLineMode: StraightLineMode;
  straightLineAngleSnap15: boolean;
  /** Multi-ruler hybrid snap mode: true = active ruler only, false = all visible rulers */
  snapActiveRulerOnly: boolean;
  /** Magnet snap vanishing points to other perspective EL lines & center perpendiculars */
  perspectiveEyeLevelMagnet: boolean;
  /** Currently selected ruler/folder ID */
  activeRulerId: string;
  /** Full multi-ruler list (max 24 items, flat list with parentFolderId hierarchy) */
  rulers: RulerInstance[];
  /** Whether the ruler has been positioned on the canvas at least once */
  initializedOnCanvas: boolean;
}

export function generateRulerId(prefix = 'ruler'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function createRulerInstance(
  overrides?: Partial<RulerInstance>
): RulerInstance {
  const typeCode: RulerTypeCode =
    overrides?.type === 0 ||
    overrides?.type === 1 ||
    overrides?.type === 2 ||
    overrides?.type === 3 ||
    overrides?.type === 4
      ? overrides.type
      : 0;
  const cx =
    typeof overrides?.centerX === 'number' && Number.isFinite(overrides.centerX)
      ? overrides.centerX
      : 0;
  const cy =
    typeof overrides?.centerY === 'number' && Number.isFinite(overrides.centerY)
      ? overrides.centerY
      : 0;
  const isFolder = Boolean(overrides?.isFolder);
  return {
    id:
      typeof overrides?.id === 'string' && overrides.id.trim()
        ? overrides.id.trim()
        : generateRulerId(isFolder ? 'rfolder' : 'ruler'),
    name:
      typeof overrides?.name === 'string' && overrides.name.trim()
        ? overrides.name.trim()
        : isFolder
          ? '定規フォルダ'
          : `${getRulerTypeLabel(typeCode)}定規`,
    type: typeCode,
    visible: overrides?.visible !== undefined ? Boolean(overrides.visible) : true,
    locked: Boolean(overrides?.locked),
    isFolder,
    parentFolderId:
      typeof overrides?.parentFolderId === 'string'
        ? overrides.parentFolderId
        : '',
    folderExpanded:
      overrides?.folderExpanded !== undefined
        ? Boolean(overrides.folderExpanded)
        : true,
    centerX: cx,
    centerY: cy,
    angleRad:
      typeof overrides?.angleRad === 'number' &&
      Number.isFinite(overrides.angleRad)
        ? overrides.angleRad
        : typeCode === 3
          ? Math.PI * 0.5
          : 0,
    ellipseRx:
      typeof overrides?.ellipseRx === 'number' &&
      Number.isFinite(overrides.ellipseRx)
        ? Math.max(16, Math.min(20000, overrides.ellipseRx))
        : 220,
    ellipseRy:
      typeof overrides?.ellipseRy === 'number' &&
      Number.isFinite(overrides.ellipseRy)
        ? Math.max(16, Math.min(20000, overrides.ellipseRy))
        : 160,
    ellipseLockCircle: Boolean(overrides?.ellipseLockCircle),
    ellipseConcentric: Boolean(overrides?.ellipseConcentric),
    symmetryCount: normalizeSymmetryCount(overrides?.symmetryCount),
    symmetryMirror:
      typeof overrides?.symmetryMirror === 'boolean'
        ? overrides.symmetryMirror
        : true,
    vp1X:
      typeof overrides?.vp1X === 'number' && Number.isFinite(overrides.vp1X)
        ? overrides.vp1X
        : cx - 320,
    vp1Y:
      typeof overrides?.vp1Y === 'number' && Number.isFinite(overrides.vp1Y)
        ? overrides.vp1Y
        : cy,
    ...(typeof overrides?.vp2X === 'number' &&
    Number.isFinite(overrides.vp2X) &&
    typeof overrides?.vp2Y === 'number' &&
    Number.isFinite(overrides.vp2Y)
      ? {vp2X: overrides.vp2X, vp2Y: overrides.vp2Y}
      : {}),
  };
}

export function normalizeRulerInstancesList(
  rawList: unknown
): RulerInstance[] {
  if (!Array.isArray(rawList)) return [];
  const seen = new Set<string>();
  const out: RulerInstance[] = [];
  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object') continue;
    const inst = createRulerInstance(raw as Partial<RulerInstance>);
    if (seen.has(inst.id)) {
      inst.id = generateRulerId(inst.isFolder ? 'rfolder' : 'ruler');
    }
    seen.add(inst.id);
    out.push(inst);
    if (out.length >= MAX_PAGE_RULERS) break;
  }

  // Validate parentFolderId references & break any cycles
  const byId = new Map(out.map((r) => [r.id, r]));
  for (const item of out) {
    if (!item.parentFolderId) {
      item.parentFolderId = '';
      continue;
    }
    const parent = byId.get(item.parentFolderId);
    if (!parent || !parent.isFolder || parent.id === item.id) {
      item.parentFolderId = '';
      continue;
    }
    // Check ancestor cycle
    const visited = new Set<string>([item.id]);
    let cur: RulerInstance | undefined = parent;
    let cyclic = false;
    while (cur && cur.parentFolderId) {
      if (visited.has(cur.id)) {
        cyclic = true;
        break;
      }
      visited.add(cur.id);
      cur = byId.get(cur.parentFolderId);
    }
    if (cyclic || (cur && visited.has(cur.id))) {
      item.parentFolderId = '';
    }
  }
  return out;
}

export function isRulerEffectivelyVisible(
  item: RulerInstance,
  all: readonly RulerInstance[]
): boolean {
  if (!item.visible) return false;
  const byId = new Map(all.map((r) => [r.id, r]));
  const visited = new Set<string>([item.id]);
  let pid = item.parentFolderId || '';
  while (pid) {
    if (visited.has(pid)) break;
    visited.add(pid);
    const p = byId.get(pid);
    if (!p) break;
    if (!p.visible) return false;
    pid = p.parentFolderId || '';
  }
  return true;
}

export function isRulerEffectivelyLocked(
  item: RulerInstance,
  all: readonly RulerInstance[]
): boolean {
  if (item.locked) return true;
  const byId = new Map(all.map((r) => [r.id, r]));
  const visited = new Set<string>([item.id]);
  let pid = item.parentFolderId || '';
  while (pid) {
    if (visited.has(pid)) break;
    visited.add(pid);
    const p = byId.get(pid);
    if (!p) break;
    if (p.locked) return true;
    pid = p.parentFolderId || '';
  }
  return false;
}

export function getRulerDescendantIds(
  folderId: string,
  all: readonly RulerInstance[]
): Set<string> {
  const result = new Set<string>();
  const queue = [folderId];
  while (queue.length > 0) {
    const cur = queue.shift()!;
    for (const item of all) {
      if (item.parentFolderId === cur && !result.has(item.id)) {
        result.add(item.id);
        if (item.isFolder) queue.push(item.id);
      }
    }
  }
  return result;
}

export function getActiveRulerInstance(
  settings: RulerSettings
): RulerInstance | null {
  if (settings.rulers.length === 0) return null;
  const exact = settings.rulers.find(
    (r) => r.id === settings.activeRulerId && !r.isFolder
  );
  if (exact) return exact;
  return settings.rulers.find((r) => !r.isFolder) ?? null;
}

export function syncRulerSettingsFromActive(
  settings: RulerSettings
): RulerSettings {
  const active = getActiveRulerInstance(settings);
  if (!active) return settings;
  return {
    ...settings,
    activeRulerId: settings.rulers.some((r) => r.id === settings.activeRulerId)
      ? settings.activeRulerId
      : active.id,
    type: rulerCodeToType(active.type),
    locked: isRulerEffectivelyLocked(active, settings.rulers),
    centerX: active.centerX,
    centerY: active.centerY,
    angleRad: active.angleRad,
    ellipseRx: active.ellipseRx,
    ellipseRy: active.ellipseRy,
    ellipseLockCircle: active.ellipseLockCircle,
    ellipseConcentric: active.ellipseConcentric,
    symmetryCount: normalizeSymmetryCount(active.symmetryCount),
    symmetryMirror: active.symmetryMirror,
    vp1X: active.vp1X,
    vp1Y: active.vp1Y,
    vp2X: active.vp2X,
    vp2Y: active.vp2Y,
  };
}

export function createDefaultRulerSettings(): RulerSettings {
  const first = createRulerInstance({
    id: 'ruler-default-1',
    name: '直線定規 1',
    type: 0,
    centerX: 0,
    centerY: 0,
    angleRad: 0,
    ellipseRx: 220,
    ellipseRy: 160,
    symmetryCount: 2,
    symmetryMirror: true,
    vp1X: -320,
    vp1Y: 0,
  });
  return {
    enabled: false,
    type: 'line',
    locked: false,
    angleSnap15: true,
    centerX: 0,
    centerY: 0,
    angleRad: 0,
    ellipseRx: 220,
    ellipseRy: 160,
    ellipseLockCircle: false,
    ellipseConcentric: false,
    symmetryCount: 2,
    symmetryMirror: true,
    vp1X: -320,
    vp1Y: 0,
    straightLineMode: 'preview',
    straightLineAngleSnap15: true,
    snapActiveRulerOnly: false,
    perspectiveEyeLevelMagnet: true,
    activeRulerId: first.id,
    rulers: [first],
    initializedOnCanvas: false,
  };
}

export function resolveRulerSettings(raw: unknown): RulerSettings {
  const def = createDefaultRulerSettings();
  if (!raw || typeof raw !== 'object') return def;
  const r = raw as Partial<RulerSettings>;
  const validType: RulerType =
    r.type === 'line' ||
    r.type === 'parallel' ||
    r.type === 'ellipse' ||
    r.type === 'symmetry' ||
    r.type === 'perspective'
      ? r.type
      : def.type;
  const validSym = normalizeSymmetryCount(r.symmetryCount);
  const cx =
    typeof r.centerX === 'number' && Number.isFinite(r.centerX)
      ? r.centerX
      : def.centerX;
  const cy =
    typeof r.centerY === 'number' && Number.isFinite(r.centerY)
      ? r.centerY
      : def.centerY;
  const angleRad =
    typeof r.angleRad === 'number' && Number.isFinite(r.angleRad)
      ? r.angleRad
      : def.angleRad;
  const ellipseRx =
    typeof r.ellipseRx === 'number' && Number.isFinite(r.ellipseRx)
      ? Math.max(16, Math.min(20000, r.ellipseRx))
      : def.ellipseRx;
  const ellipseRy =
    typeof r.ellipseRy === 'number' && Number.isFinite(r.ellipseRy)
      ? Math.max(16, Math.min(20000, r.ellipseRy))
      : def.ellipseRy;
  const symmetryMirror =
    typeof r.symmetryMirror === 'boolean'
      ? r.symmetryMirror
      : def.symmetryMirror;
  const vp1X =
    typeof r.vp1X === 'number' && Number.isFinite(r.vp1X) ? r.vp1X : cx - 320;
  const vp1Y =
    typeof r.vp1Y === 'number' && Number.isFinite(r.vp1Y) ? r.vp1Y : cy;
  const vp2X =
    typeof r.vp2X === 'number' && Number.isFinite(r.vp2X) ? r.vp2X : undefined;
  const vp2Y =
    typeof r.vp2Y === 'number' && Number.isFinite(r.vp2Y) ? r.vp2Y : undefined;

  let rulers = Array.isArray(r.rulers)
    ? normalizeRulerInstancesList(r.rulers)
    : [];
  if (rulers.length === 0 && !Array.isArray(r.rulers)) {
    // Migrate legacy single-ruler settings cleanly into a 1-item RulerInstance list
    rulers = [
      createRulerInstance({
        id: 'ruler-default-1',
        name: `${getRulerTypeLabel(validType)}定規 1`,
        type: rulerTypeToCode(validType),
        visible: true,
        locked: Boolean(r.locked),
        centerX: cx,
        centerY: cy,
        angleRad,
        ellipseRx,
        ellipseRy,
        ellipseLockCircle: Boolean(r.ellipseLockCircle),
        ellipseConcentric: Boolean(r.ellipseConcentric),
        symmetryCount: validSym,
        symmetryMirror,
        vp1X,
        vp1Y,
        vp2X,
        vp2Y,
      }),
    ];
  }

  const activeRulerId =
    typeof r.activeRulerId === 'string' &&
    rulers.some((item) => item.id === r.activeRulerId)
      ? r.activeRulerId
      : rulers.find((item) => !item.isFolder)?.id ?? rulers[0]?.id ?? '';

  const base: RulerSettings = {
    enabled: Boolean(r.enabled),
    type: validType,
    locked: Boolean(r.locked),
    angleSnap15:
      typeof r.angleSnap15 === 'boolean' ? r.angleSnap15 : def.angleSnap15,
    centerX: cx,
    centerY: cy,
    angleRad,
    ellipseRx,
    ellipseRy,
    ellipseLockCircle: Boolean(r.ellipseLockCircle),
    ellipseConcentric: Boolean(r.ellipseConcentric),
    symmetryCount: validSym,
    symmetryMirror,
    vp1X,
    vp1Y,
    ...(vp2X !== undefined && vp2Y !== undefined ? {vp2X, vp2Y} : {}),
    straightLineMode:
      r.straightLineMode === 'realtime' ? 'realtime' : 'preview',
    straightLineAngleSnap15:
      typeof r.straightLineAngleSnap15 === 'boolean'
        ? r.straightLineAngleSnap15
        : def.straightLineAngleSnap15,
    snapActiveRulerOnly: Boolean(r.snapActiveRulerOnly),
    perspectiveEyeLevelMagnet:
      typeof r.perspectiveEyeLevelMagnet === 'boolean'
        ? r.perspectiveEyeLevelMagnet
        : true,
    activeRulerId,
    rulers,
    initializedOnCanvas: Boolean(r.initializedOnCanvas),
  };

  return syncRulerSettingsFromActive(base);
}

export function rulerSettingsToPersistedPageRulers(
  settings: RulerSettings
): PersistedPageRulers {
  return {
    enabled: settings.enabled,
    type: rulerTypeToCode(settings.type),
    angleSnap15: settings.angleSnap15,
    symmetryCount: settings.symmetryCount,
    symmetryMirror: settings.symmetryMirror,
    straightLineMode: settings.straightLineMode === 'realtime' ? 1 : 0,
    straightLineAngleSnap15: settings.straightLineAngleSnap15,
    snapActiveRulerOnly: settings.snapActiveRulerOnly,
    perspectiveEyeLevelMagnet: settings.perspectiveEyeLevelMagnet,
    activeRulerId: settings.activeRulerId,
    rulers: settings.rulers.map((r) => ({
      id: r.id,
      name: r.name,
      type: r.type,
      visible: r.visible,
      locked: r.locked,
      isFolder: Boolean(r.isFolder),
      parentFolderId: r.parentFolderId ?? '',
      folderExpanded: r.folderExpanded !== false,
      centerX: r.centerX,
      centerY: r.centerY,
      angleRad: r.angleRad,
      ellipseRx: r.ellipseRx,
      ellipseRy: r.ellipseRy,
      ellipseLockCircle: r.ellipseLockCircle,
      ellipseConcentric: r.ellipseConcentric,
      symmetryCount: r.symmetryCount,
      symmetryMirror: r.symmetryMirror,
      vp1X: r.vp1X,
      vp1Y: r.vp1Y,
      ...(typeof r.vp2X === 'number' && typeof r.vp2Y === 'number'
        ? {vp2X: r.vp2X, vp2Y: r.vp2Y}
        : {}),
    })),
  };
}

export function normalizePersistedPageRulers(
  raw: unknown
): PersistedPageRulers | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const p = raw as Partial<PersistedPageRulers>;
  const rulers = normalizeRulerInstancesList(p.rulers);
  const typeNum =
    typeof p.type === 'number' && p.type >= 0 && p.type <= 4 ? p.type : 0;
  const activeId =
    typeof p.activeRulerId === 'string' &&
    rulers.some((r) => r.id === p.activeRulerId)
      ? p.activeRulerId
      : rulers.find((r) => !r.isFolder)?.id ?? rulers[0]?.id ?? '';
  return {
    enabled: Boolean(p.enabled),
    type: typeNum,
    angleSnap15: typeof p.angleSnap15 === 'boolean' ? p.angleSnap15 : true,
    symmetryCount: normalizeSymmetryCount(p.symmetryCount),
    symmetryMirror:
      typeof p.symmetryMirror === 'boolean' ? p.symmetryMirror : true,
    straightLineMode: p.straightLineMode === 1 ? 1 : 0,
    straightLineAngleSnap15:
      typeof p.straightLineAngleSnap15 === 'boolean'
        ? p.straightLineAngleSnap15
        : true,
    snapActiveRulerOnly: Boolean(p.snapActiveRulerOnly),
    perspectiveEyeLevelMagnet:
      typeof p.perspectiveEyeLevelMagnet === 'boolean'
        ? p.perspectiveEyeLevelMagnet
        : true,
    activeRulerId: activeId,
    rulers,
  };
}

export function persistedPageRulersToRulerSettings(
  persisted: PersistedPageRulers | undefined,
  pageWidth?: number,
  pageHeight?: number,
  fallbackGlobalPrefs?: Pick<
    RulerSettings,
    'straightLineMode' | 'straightLineAngleSnap15' | 'angleSnap15'
  >
): RulerSettings {
  if (!persisted) {
    const cx = pageWidth ? pageWidth * 0.5 : 0;
    const cy = pageHeight ? pageHeight * 0.5 : 0;
    const def = createDefaultRulerSettings();
    const first = createRulerInstance({
      id: 'ruler-default-1',
      name: '直線定規 1',
      type: 0,
      centerX: cx,
      centerY: cy,
      vp1X: cx - Math.max(240, (pageWidth ?? 1200) * 0.35),
      vp1Y: cy,
    });
    return syncRulerSettingsFromActive({
      ...def,
      enabled: false,
      angleSnap15: fallbackGlobalPrefs?.angleSnap15 ?? def.angleSnap15,
      straightLineMode:
        fallbackGlobalPrefs?.straightLineMode ?? def.straightLineMode,
      straightLineAngleSnap15:
        fallbackGlobalPrefs?.straightLineAngleSnap15 ??
        def.straightLineAngleSnap15,
      centerX: cx,
      centerY: cy,
      activeRulerId: first.id,
      rulers: [first],
      initializedOnCanvas: Boolean(pageWidth && pageHeight),
    });
  }

  return resolveRulerSettings({
    enabled: persisted.enabled,
    type: rulerCodeToType(persisted.type),
    angleSnap15: persisted.angleSnap15,
    symmetryCount: normalizeSymmetryCount(persisted.symmetryCount),
    symmetryMirror: persisted.symmetryMirror,
    straightLineMode:
      persisted.straightLineMode === 1 ? 'realtime' : 'preview',
    straightLineAngleSnap15: persisted.straightLineAngleSnap15,
    snapActiveRulerOnly: persisted.snapActiveRulerOnly,
    perspectiveEyeLevelMagnet: persisted.perspectiveEyeLevelMagnet,
    activeRulerId: persisted.activeRulerId,
    rulers: persisted.rulers,
    initializedOnCanvas: persisted.rulers.length > 0,
  });
}

export const FIXED_LAYER_IDS: readonly LayerId[] = [
  'layer-1',
  'layer-2',
  'layer-3',
  'layer-4',
] as const;

export const MIN_HISTORY_LIMIT = 30;
export const MAX_HISTORY_LIMIT = 300;
export const DEFAULT_HISTORY_LIMIT = 100;
export const HISTORY_LIMIT_PRESETS: readonly number[] = [
  30, 50, 100, 200, 300,
] as const;

export function normalizeHistoryLimit(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_HISTORY_LIMIT;
  }
  return Math.max(
    MIN_HISTORY_LIMIT,
    Math.min(MAX_HISTORY_LIMIT, Math.round(value))
  );
}

export function isSafeLayerId(value: unknown): value is LayerId {
  return (
    typeof value === 'string' &&
    value.length > 0 &&
    value.length <= 64 &&
    /^[A-Za-z0-9_-]+$/.test(value)
  );
}

export function layerNestingDepth(
  layerId: LayerId,
  layers: readonly LayerConfig[]
): number {
  const byId = new Map<LayerId, LayerConfig>();
  for (const l of layers) byId.set(l.id, l);
  let depth = 0;
  const visited = new Set<LayerId>([layerId]);
  let cur = byId.get(layerId);
  while (cur && cur.parentFolderId) {
    const pid = cur.parentFolderId;
    if (visited.has(pid)) break;
    const parent = byId.get(pid);
    if (!parent || !parent.isFolder) break;
    visited.add(pid);
    depth += 1;
    cur = parent;
  }
  return depth;
}

export function isLayerDescendantOf(
  layerId: LayerId,
  ancestorId: LayerId,
  layers: readonly LayerConfig[]
): boolean {
  if (!layerId || !ancestorId || layerId === ancestorId) return false;
  const byId = new Map<LayerId, LayerConfig>();
  for (const l of layers) byId.set(l.id, l);
  const visited = new Set<LayerId>([layerId]);
  let cur = byId.get(layerId);
  while (cur && cur.parentFolderId) {
    const pid = cur.parentFolderId;
    if (pid === ancestorId) return true;
    if (visited.has(pid)) return false;
    const parent = byId.get(pid);
    if (!parent || !parent.isFolder) return false;
    visited.add(pid);
    cur = parent;
  }
  return false;
}

export function isLayerEffectivelyVisible(
  layer: LayerConfig,
  layers: readonly LayerConfig[]
): boolean {
  if (!layer.visible) return false;
  if (!layer.parentFolderId) return true;
  const byId = new Map<LayerId, LayerConfig>();
  for (const l of layers) byId.set(l.id, l);
  const visited = new Set<LayerId>([layer.id]);
  let curPid = layer.parentFolderId;
  while (curPid) {
    if (visited.has(curPid)) break;
    const parent = byId.get(curPid);
    if (!parent || !parent.isFolder) break;
    if (!parent.visible || parent.opacity <= 0) return false;
    visited.add(curPid);
    curPid = parent.parentFolderId ?? '';
  }
  return true;
}

export function isLayerEffectivelyLocked(
  layer: LayerConfig,
  layers: readonly LayerConfig[]
): boolean {
  if (layer.locked) return true;
  if (!layer.parentFolderId) return false;
  const byId = new Map<LayerId, LayerConfig>();
  for (const l of layers) byId.set(l.id, l);
  const visited = new Set<LayerId>([layer.id]);
  let curPid = layer.parentFolderId;
  while (curPid) {
    if (visited.has(curPid)) break;
    const parent = byId.get(curPid);
    if (!parent || !parent.isFolder) break;
    if (parent.locked) return true;
    visited.add(curPid);
    curPid = parent.parentFolderId ?? '';
  }
  return false;
}

export function isLayerEditable(
  layer: LayerConfig,
  layers?: readonly LayerConfig[]
): boolean {
  if (layer.isFolder) return false;
  if (layers) {
    return (
      isLayerEffectivelyVisible(layer, layers) &&
      !isLayerEffectivelyLocked(layer, layers)
    );
  }
  return layer.visible && !layer.locked;
}

export function reindexLayers(layers: readonly LayerConfig[]): LayerConfig[] {
  return layers.map((layer, idx) => ({
    ...layer,
    index: idx + 1,
  }));
}

/**
 * Repairs missing/non-folder parent references and cycles, normalizes optional
 * fields, and orders layers bottom-to-top in contiguous folder blocks:
 *   [descendants (bottom..top), folderItself]
 * while preserving relative sibling order and re-indexing 1..N.
 */
export function canonicalizeLayerTreeOrder(
  layers: readonly LayerConfig[]
): LayerConfig[] {
  if (layers.length === 0) return [];
  const byId = new Map<LayerId, LayerConfig>();
  const cloned: LayerConfig[] = layers.map((l) => {
    const isFolder = Boolean(l.isFolder);
    const copy: LayerConfig = {
      id: l.id,
      index: l.index,
      name: l.name,
      visible: typeof l.visible === 'boolean' ? l.visible : true,
      locked: Boolean(l.locked),
      opacity:
        typeof l.opacity === 'number' && Number.isFinite(l.opacity)
          ? Math.min(1, Math.max(0, l.opacity))
          : 1,
      blendMode: normalizeLayerBlendMode(l.blendMode),
      clipToBelow: Boolean(l.clipToBelow),
      alphaLock: isFolder ? false : Boolean(l.alphaLock),
      isFolder,
      parentFolderId:
        typeof l.parentFolderId === 'string' ? l.parentFolderId : '',
      folderExpanded:
        typeof l.folderExpanded === 'boolean' ? l.folderExpanded : true,
      colorTag: typeof l.colorTag === 'string' ? l.colorTag.trim() : '',
    };
    byId.set(copy.id, copy);
    return copy;
  });

  // Validate parent pointers (must exist, be a folder, and never form a cycle)
  for (const item of cloned) {
    let pid = item.parentFolderId ?? '';
    if (!pid || pid === item.id) {
      item.parentFolderId = '';
      continue;
    }
    const parent = byId.get(pid);
    if (!parent || !parent.isFolder) {
      item.parentFolderId = '';
      continue;
    }
    const seen = new Set<LayerId>([item.id]);
    let cur: LayerConfig | undefined = parent;
    let hasCycle = false;
    while (cur) {
      if (seen.has(cur.id)) {
        hasCycle = true;
        break;
      }
      seen.add(cur.id);
      const nextPid: string = cur.parentFolderId ?? '';
      cur = nextPid ? byId.get(nextPid) : undefined;
      if (cur && !cur.isFolder) {
        cur = undefined;
      }
    }
    if (hasCycle) {
      item.parentFolderId = '';
    }
  }

  // Group direct children by parentFolderId preserving bottom-to-top relative order
  const childrenByParent = new Map<string, LayerConfig[]>();
  for (const item of cloned) {
    const pid = item.parentFolderId ?? '';
    let list = childrenByParent.get(pid);
    if (!list) {
      list = [];
      childrenByParent.set(pid, list);
    }
    list.push(item);
  }

  const emitted = new Set<LayerId>();
  const out: LayerConfig[] = [];
  const emit = (parentId: string) => {
    const kids = childrenByParent.get(parentId);
    if (!kids) return;
    for (const item of kids) {
      if (emitted.has(item.id)) continue;
      emitted.add(item.id);
      if (item.isFolder) {
        emit(item.id);
      }
      out.push(item);
    }
  };
  emit('');

  // Safety net: append any unemitted items at root
  for (const item of cloned) {
    if (!emitted.has(item.id)) {
      item.parentFolderId = '';
      out.push(item);
    }
  }

  return reindexLayers(out);
}

/**
 * Returns the half-open contiguous range [start, end) covering layers[index]
 * and (if it is a folder) all of its descendants in canonical bottom-to-top order.
 */
export function collectLayerSubtreeRange(
  index: number,
  layers: readonly LayerConfig[]
): {start: number; end: number} {
  if (index < 0 || index >= layers.length) {
    return {start: 0, end: 0};
  }
  const item = layers[index];
  if (!item.isFolder) {
    return {start: index, end: index + 1};
  }
  let start = index;
  while (
    start > 0 &&
    isLayerDescendantOf(layers[start - 1].id, item.id, layers)
  ) {
    start -= 1;
  }
  return {start, end: index + 1};
}

export type LayerDropPlacement =
  | 'intoFolder'
  | 'aboveTarget'
  | 'belowTarget'
  | 'toRootBottom';

/**
 * Moves a layer (or an entire folder subtree block) according to drop placement,
 * updating parentFolderId, auto-expanding collapsed target folders on intoFolder,
 * blocking cyclic drops, and re-canonicalizing the tree.
 */
export function moveLayerBlockByDrop(
  layers: readonly LayerConfig[],
  movedId: LayerId,
  targetId: LayerId | null,
  placement: LayerDropPlacement
): LayerConfig[] {
  const canon = canonicalizeLayerTreeOrder(layers);
  const movedIdx = canon.findIndex((l) => l.id === movedId);
  if (movedIdx < 0) return canon;

  const {start, end} = collectLayerSubtreeRange(movedIdx, canon);
  const block = canon.slice(start, end).map((l) => ({...l}));
  const rest = [...canon.slice(0, start), ...canon.slice(end)].map((l) => ({
    ...l,
  }));

  if (placement === 'toRootBottom') {
    block[block.length - 1].parentFolderId = '';
    return canonicalizeLayerTreeOrder([...block, ...rest]);
  }

  if (!targetId || targetId === movedId) return canon;
  if (isLayerDescendantOf(targetId, movedId, canon)) {
    return canon;
  }

  const tIdx = rest.findIndex((l) => l.id === targetId);
  if (tIdx < 0) return canon;

  const target = rest[tIdx];
  const {start: tStart, end: tEnd} = collectLayerSubtreeRange(tIdx, rest);

  let effectivePlacement = placement;
  if (effectivePlacement === 'intoFolder' && !target.isFolder) {
    effectivePlacement = 'aboveTarget';
  }

  let newParentId = target.parentFolderId ?? '';
  let insertAt = tEnd;

  if (effectivePlacement === 'intoFolder') {
    newParentId = target.id;
    rest[tIdx] = {...target, folderExpanded: true};
    // Immediately before folder header = topmost child of that folder in bottom-to-top order
    insertAt = tIdx;
  } else if (effectivePlacement === 'aboveTarget') {
    newParentId = target.parentFolderId ?? '';
    insertAt = tEnd;
  } else {
    // 'belowTarget'
    newParentId = target.parentFolderId ?? '';
    insertAt = tStart;
  }

  block[block.length - 1].parentFolderId = newParentId;
  const merged = [...rest.slice(0, insertAt), ...block, ...rest.slice(insertAt)];
  return canonicalizeLayerTreeOrder(merged);
}

/**
 * Steps a layer or folder block one visual slot up or down, seamlessly entering
 * expanded folders and exiting top/bottom folder boundaries.
 */
export function stepMoveLayerBlock(
  layers: readonly LayerConfig[],
  movedId: LayerId,
  moveUp: boolean
): LayerConfig[] {
  const canon = canonicalizeLayerTreeOrder(layers);
  const movedIdx = canon.findIndex((l) => l.id === movedId);
  if (movedIdx < 0) return canon;

  const moved = canon[movedIdx];
  const curParentId = moved.parentFolderId ?? '';
  const siblings = canon.filter(
    (l) => (l.parentFolderId ?? '') === curParentId
  );
  const sibPos = siblings.findIndex((l) => l.id === movedId);
  if (sibPos < 0) return canon;

  if (moveUp) {
    if (sibPos < siblings.length - 1) {
      const aboveSib = siblings[sibPos + 1];
      if (aboveSib.isFolder && aboveSib.folderExpanded !== false) {
        // Enter expanded folder above from its bottom edge
        const {start, end} = collectLayerSubtreeRange(movedIdx, canon);
        const block = canon.slice(start, end).map((l) => ({...l}));
        const rest = [
          ...canon.slice(0, start),
          ...canon.slice(end),
        ].map((l) => ({...l}));
        const aIdx = rest.findIndex((l) => l.id === aboveSib.id);
        if (aIdx < 0) return canon;
        const {start: aStart} = collectLayerSubtreeRange(aIdx, rest);
        block[block.length - 1].parentFolderId = aboveSib.id;
        return canonicalizeLayerTreeOrder([
          ...rest.slice(0, aStart),
          ...block,
          ...rest.slice(aStart),
        ]);
      }
      return moveLayerBlockByDrop(canon, movedId, aboveSib.id, 'aboveTarget');
    }
    if (curParentId) {
      // Exit current folder upward
      return moveLayerBlockByDrop(canon, movedId, curParentId, 'aboveTarget');
    }
    return canon;
  }

  // moveDown
  if (sibPos > 0) {
    const belowSib = siblings[sibPos - 1];
    if (belowSib.isFolder && belowSib.folderExpanded !== false) {
      // Enter expanded folder below from its top edge
      return moveLayerBlockByDrop(canon, movedId, belowSib.id, 'intoFolder');
    }
    return moveLayerBlockByDrop(canon, movedId, belowSib.id, 'belowTarget');
  }
  if (curParentId) {
    // Exit current folder downward
    return moveLayerBlockByDrop(canon, movedId, curParentId, 'belowTarget');
  }
  return canon;
}

/**
 * Deduplicates a multi-selection so that any layer or subfolder whose ancestor
 * folder is also selected is excluded, preserving canonical bottom-to-top order.
 */
export function deduplicateSelectedLayerRoots(
  selectedIds: readonly LayerId[],
  layers: readonly LayerConfig[]
): LayerId[] {
  if (selectedIds.length === 0) return [];
  const canon = canonicalizeLayerTreeOrder(layers);
  const selectedSet = new Set<LayerId>(selectedIds);
  const byId = new Map<LayerId, LayerConfig>();
  for (const l of canon) {
    byId.set(l.id, l);
  }

  const roots: LayerId[] = [];
  for (const layer of canon) {
    if (!selectedSet.has(layer.id)) continue;
    let hasSelectedAncestor = false;
    let pid = layer.parentFolderId ?? '';
    const visited = new Set<LayerId>([layer.id]);
    while (pid) {
      if (visited.has(pid)) break;
      visited.add(pid);
      if (selectedSet.has(pid)) {
        hasSelectedAncestor = true;
        break;
      }
      const parent = byId.get(pid);
      pid = parent?.parentFolderId ?? '';
    }
    if (!hasSelectedAncestor) {
      roots.push(layer.id);
    }
  }
  return roots;
}

/**
 * Expands a list of selected layer/folder IDs to the full set of IDs including
 * all descendants of any selected folders.
 */
export function collectSelectedSubtreeIds(
  selectedIds: readonly LayerId[],
  layers: readonly LayerConfig[]
): Set<LayerId> {
  const canon = canonicalizeLayerTreeOrder(layers);
  const roots = deduplicateSelectedLayerRoots(selectedIds, canon);
  const out = new Set<LayerId>();
  for (const rootId of roots) {
    const idx = canon.findIndex((l) => l.id === rootId);
    if (idx < 0) continue;
    const {start, end} = collectLayerSubtreeRange(idx, canon);
    for (let i = start; i < end; i++) {
      out.add(canon[i].id);
    }
  }
  return out;
}

/**
 * Resolves all effectively visible & unlocked raster layer IDs covered by
 * `selectedIds` (expanding selected folders to their raster descendants),
 * returned in canonical bottom-to-top order.
 */
export function collectEditableRasterLayerIdsFromSelection(
  selectedIds: readonly LayerId[],
  layers: readonly LayerConfig[]
): LayerId[] {
  const canon = canonicalizeLayerTreeOrder(layers);
  const expanded = collectSelectedSubtreeIds(selectedIds, canon);
  const out: LayerId[] = [];
  for (const layer of canon) {
    if (!expanded.has(layer.id)) continue;
    if (isLayerEditable(layer, canon)) {
      out.push(layer.id);
    }
  }
  return out;
}

/**
 * Moves multiple selected layer/folder root blocks together via Drag & Drop,
 * preserving their relative bottom-to-top order and preventing self/descendant cycles.
 */
export function moveLayerBlocksByDrop(
  layers: readonly LayerConfig[],
  movedIds: readonly LayerId[],
  targetId: LayerId | null,
  placement: LayerDropPlacement
): LayerConfig[] {
  const canon = canonicalizeLayerTreeOrder(layers);
  const roots = deduplicateSelectedLayerRoots(movedIds, canon);
  if (roots.length === 0) return canon;
  if (roots.length === 1) {
    return moveLayerBlockByDrop(canon, roots[0], targetId, placement);
  }

  const movedSubtreeSet = collectSelectedSubtreeIds(roots, canon);
  if (targetId !== null && movedSubtreeSet.has(targetId)) {
    return canon;
  }

  // Extract each root subtree block in canonical bottom-to-top order
  const movedBlocks: LayerConfig[][] = [];
  for (const rootId of roots) {
    const idx = canon.findIndex((l) => l.id === rootId);
    if (idx < 0) continue;
    const {start, end} = collectLayerSubtreeRange(idx, canon);
    movedBlocks.push(canon.slice(start, end).map((l) => ({...l})));
  }
  if (movedBlocks.length === 0) return canon;

  const rest = canon
    .filter((l) => !movedSubtreeSet.has(l.id))
    .map((l) => ({...l}));

  let nextParentId = '';
  let insertAt = rest.length;

  if (placement === 'toRootBottom' || targetId === null) {
    nextParentId = '';
    insertAt = 0;
  } else {
    const targetIdx = rest.findIndex((l) => l.id === targetId);
    if (targetIdx < 0) return canon;
    const target = rest[targetIdx];
    const {start: tStart, end: tEnd} = collectLayerSubtreeRange(
      targetIdx,
      rest
    );
    if (placement === 'intoFolder' && target.isFolder) {
      nextParentId = target.id;
      rest[targetIdx] = {...target, folderExpanded: true};
      insertAt = targetIdx; // topmost child inside folder (just before folder entry)
    } else if (placement === 'aboveTarget') {
      nextParentId = target.parentFolderId ?? '';
      insertAt = tEnd;
    } else {
      // 'belowTarget'
      nextParentId = target.parentFolderId ?? '';
      insertAt = tStart;
    }
  }

  const combinedMoved: LayerConfig[] = [];
  for (const block of movedBlocks) {
    block[block.length - 1] = {
      ...block[block.length - 1],
      parentFolderId: nextParentId,
    };
    combinedMoved.push(...block);
  }

  return canonicalizeLayerTreeOrder([
    ...rest.slice(0, insertAt),
    ...combinedMoved,
    ...rest.slice(insertAt),
  ]);
}

/**
 * Steps one or more selected layer/folder root blocks up or down by one visual slot,
 * preserving relative order and handling folder entry/exit cleanly.
 */
export function stepMoveLayerBlocks(
  layers: readonly LayerConfig[],
  movedIds: readonly LayerId[],
  moveUp: boolean
): LayerConfig[] {
  const canon = canonicalizeLayerTreeOrder(layers);
  const roots = deduplicateSelectedLayerRoots(movedIds, canon);
  if (roots.length === 0) return canon;
  if (roots.length === 1) {
    return stepMoveLayerBlock(canon, roots[0], moveUp);
  }

  const movedSubtreeSet = collectSelectedSubtreeIds(roots, canon);
  const leadId = moveUp ? roots[roots.length - 1] : roots[0];
  const leadIdx = canon.findIndex((l) => l.id === leadId);
  if (leadIdx < 0) return canon;
  const lead = canon[leadIdx];
  const curParentId = lead.parentFolderId ?? '';

  // Look at siblings in the lead's parent that are NOT part of the moved selection
  const allSiblings = canon.filter(
    (l) => (l.parentFolderId ?? '') === curParentId
  );
  const leadSibPos = allSiblings.findIndex((l) => l.id === leadId);
  if (leadSibPos < 0) return canon;

  if (moveUp) {
    let aboveSib: LayerConfig | null = null;
    for (let i = leadSibPos + 1; i < allSiblings.length; i++) {
      if (!movedSubtreeSet.has(allSiblings[i].id)) {
        aboveSib = allSiblings[i];
        break;
      }
    }
    if (aboveSib) {
      if (aboveSib.isFolder && aboveSib.folderExpanded !== false) {
        // Enter expanded folder above from its bottom edge
        const movedBlocks: LayerConfig[][] = [];
        for (const rootId of roots) {
          const idx = canon.findIndex((l) => l.id === rootId);
          if (idx < 0) continue;
          const {start, end} = collectLayerSubtreeRange(idx, canon);
          const block = canon.slice(start, end).map((l) => ({...l}));
          block[block.length - 1].parentFolderId = aboveSib.id;
          movedBlocks.push(block);
        }
        const rest = canon
          .filter((l) => !movedSubtreeSet.has(l.id))
          .map((l) => ({...l}));
        const aIdx = rest.findIndex((l) => l.id === aboveSib!.id);
        if (aIdx < 0) return canon;
        const {start: aStart} = collectLayerSubtreeRange(aIdx, rest);
        const combined = movedBlocks.flat();
        return canonicalizeLayerTreeOrder([
          ...rest.slice(0, aStart),
          ...combined,
          ...rest.slice(aStart),
        ]);
      }
      return moveLayerBlocksByDrop(canon, roots, aboveSib.id, 'aboveTarget');
    }
    if (curParentId) {
      return moveLayerBlocksByDrop(canon, roots, curParentId, 'aboveTarget');
    }
    return canon;
  }

  // moveDown
  let belowSib: LayerConfig | null = null;
  for (let i = leadSibPos - 1; i >= 0; i--) {
    if (!movedSubtreeSet.has(allSiblings[i].id)) {
      belowSib = allSiblings[i];
      break;
    }
  }
  if (belowSib) {
    if (belowSib.isFolder && belowSib.folderExpanded !== false) {
      return moveLayerBlocksByDrop(canon, roots, belowSib.id, 'intoFolder');
    }
    return moveLayerBlocksByDrop(canon, roots, belowSib.id, 'belowTarget');
  }
  if (curParentId) {
    return moveLayerBlocksByDrop(canon, roots, curParentId, 'belowTarget');
  }
  return canon;
}

/**
 * Creates a new folder at the topmost selected root's parent/position and
 * moves all deduplicated selected roots into it preserving relative order.
 */
export function groupSelectedLayersIntoNewFolder(
  layers: readonly LayerConfig[],
  selectedIds: readonly LayerId[]
): {layers: LayerConfig[]; folder: LayerConfig} | null {
  const canon = canonicalizeLayerTreeOrder(layers);
  const roots = deduplicateSelectedLayerRoots(selectedIds, canon);
  if (roots.length === 0) return null;

  const topRootId = roots[roots.length - 1];
  const topRootIdx = canon.findIndex((l) => l.id === topRootId);
  if (topRootIdx < 0) return null;
  const topRoot = canon[topRootIdx];
  const targetParentId = topRoot.parentFolderId ?? '';

  const newFolder = createNextFolder(canon, targetParentId);
  const movedSubtreeSet = collectSelectedSubtreeIds(roots, canon);

  // Extract each root's subtree block and reparent its root into `newFolder`
  const groupedChildren: LayerConfig[] = [];
  for (const rootId of roots) {
    const idx = canon.findIndex((l) => l.id === rootId);
    if (idx < 0) continue;
    const {start, end} = collectLayerSubtreeRange(idx, canon);
    const block = canon.slice(start, end).map((l) => ({...l}));
    block[block.length - 1].parentFolderId = newFolder.id;
    groupedChildren.push(...block);
  }

  // Compute insertion index in `rest` right where `topRoot` sat
  let insertAt = 0;
  for (let i = 0; i < topRootIdx; i++) {
    if (!movedSubtreeSet.has(canon[i].id)) {
      insertAt++;
    }
  }
  const rest = canon
    .filter((l) => !movedSubtreeSet.has(l.id))
    .map((l) => ({...l}));

  const nextLayers = canonicalizeLayerTreeOrder([
    ...rest.slice(0, insertAt),
    ...groupedChildren,
    newFolder,
    ...rest.slice(insertAt),
  ]);

  return {layers: nextLayers, folder: newFolder};
}

export function createNextLayer(
  existing: readonly LayerConfig[],
  parentFolderId = ''
): LayerConfig {
  const existingIds = new Set(existing.map((l) => l.id));
  const existingNames = new Set(existing.map((l) => l.name.trim()));
  let num = existing.filter((l) => !l.isFolder).length + 1;
  while (existingNames.has(`レイヤー ${num}`)) {
    num += 1;
  }

  let id = `layer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  while (existingIds.has(id)) {
    id = `layer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  return {
    id,
    index: existing.length + 1,
    name: `レイヤー ${num}`,
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    clipToBelow: false,
    alphaLock: false,
    isFolder: false,
    parentFolderId,
    folderExpanded: true,
    colorTag: '',
  };
}

export function createNextFolder(
  existing: readonly LayerConfig[],
  parentFolderId = ''
): LayerConfig {
  const existingIds = new Set(existing.map((l) => l.id));
  const existingNames = new Set(existing.map((l) => l.name.trim()));
  let num = existing.filter((l) => l.isFolder).length + 1;
  while (existingNames.has(`フォルダ ${num}`)) {
    num += 1;
  }

  let id = `folder-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  while (existingIds.has(id)) {
    id = `folder-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  }

  return {
    id,
    index: existing.length + 1,
    name: `フォルダ ${num}`,
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal',
    clipToBelow: false,
    alphaLock: false,
    isFolder: true,
    parentFolderId,
    folderExpanded: true,
    colorTag: '',
  };
}

export function normalizeLayersList(raw: unknown): LayerConfig[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return createDefaultLayers();
  }
  const seen = new Set<string>();
  const out: LayerConfig[] = [];
  for (const item of raw) {
    if (out.length >= MAX_LAYERS) break;
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<LayerConfig>;
    if (!isSafeLayerId(rec.id) || seen.has(rec.id)) continue;
    seen.add(rec.id);
    const idx = out.length + 1;
    const isFolder = Boolean(rec.isFolder);
    const name =
      typeof rec.name === 'string' && rec.name.trim().length > 0
        ? rec.name.trim().slice(0, 40)
        : isFolder
          ? `フォルダ ${idx}`
          : `レイヤー ${idx}`;
    const opacity =
      typeof rec.opacity === 'number' && Number.isFinite(rec.opacity)
        ? Math.min(1, Math.max(0, rec.opacity))
        : 1;
    out.push({
      id: rec.id,
      index: idx,
      name,
      visible: typeof rec.visible === 'boolean' ? rec.visible : true,
      locked: typeof rec.locked === 'boolean' ? rec.locked : false,
      opacity,
      blendMode: normalizeLayerBlendMode(rec.blendMode),
      clipToBelow: typeof rec.clipToBelow === 'boolean' ? rec.clipToBelow : false,
      alphaLock: isFolder
        ? false
        : typeof rec.alphaLock === 'boolean'
          ? rec.alphaLock
          : false,
      isFolder,
      parentFolderId:
        typeof rec.parentFolderId === 'string' ? rec.parentFolderId : '',
      folderExpanded:
        typeof rec.folderExpanded === 'boolean' ? rec.folderExpanded : true,
      colorTag: typeof rec.colorTag === 'string' ? rec.colorTag.trim() : '',
    });
  }
  return out.length >= MIN_LAYERS
    ? canonicalizeLayerTreeOrder(out)
    : createDefaultLayers();
}

export function resolveSelectionTargetLayerIds(
  layers: readonly LayerConfig[],
  activeLayerId: LayerId,
  scope: SelectionLayerScope,
  customLayerIds: readonly LayerId[]
): LayerId[] {
  if (scope === 'active') {
    const active = layers.find((l) => l.id === activeLayerId);
    return active && isLayerEditable(active, layers) ? [active.id] : [];
  }
  if (scope === 'visible') {
    return layers.filter((l) => isLayerEditable(l, layers)).map((l) => l.id);
  }
  const selectedSet = new Set<LayerId>(customLayerIds);
  return layers
    .filter((l) => selectedSet.has(l.id) && isLayerEditable(l, layers))
    .map((l) => l.id);
}

export function createDefaultLayers(): LayerConfig[] {
  const baseFields = {
    visible: true,
    locked: false,
    opacity: 1,
    blendMode: 'normal' as LayerBlendMode,
    clipToBelow: false,
    alphaLock: false,
    isFolder: false,
    parentFolderId: '',
    folderExpanded: true,
    colorTag: '',
  };
  return [
    {id: 'layer-1', index: 1, name: 'レイヤー 1', ...baseFields},
    {id: 'layer-2', index: 2, name: 'レイヤー 2', ...baseFields},
    {id: 'layer-3', index: 3, name: 'レイヤー 3', ...baseFields},
    {id: 'layer-4', index: 4, name: 'レイヤー 4', ...baseFields},
  ];
}

export function resolveBoardResolutionScale(
  board?: Pick<BoardRecord, 'resolutionScale'> | null
): BoardResolutionScale {
  const raw = board?.resolutionScale;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 1;
  if (raw >= 1.75) return 2;
  if (raw >= 1.25) return 1.5;
  return 1;
}

export function getDefaultDpiForBoardScale(scale: BoardResolutionScale): number {
  if (scale >= 2) return 300;
  if (scale >= 1.5) return 216;
  return 144;
}

export function clampBoardDpi(dpi: number): number {
  if (!Number.isFinite(dpi)) return 144;
  return Math.max(BOARD_MIN_DPI, Math.min(BOARD_MAX_DPI, Math.round(dpi)));
}

export function resolveBoardDpi(
  board?: Pick<BoardRecord, 'dpi' | 'resolutionScale'> | null
): number {
  if (board && typeof board.dpi === 'number' && Number.isFinite(board.dpi)) {
    return clampBoardDpi(board.dpi);
  }
  return getDefaultDpiForBoardScale(resolveBoardResolutionScale(board));
}

export function createDefaultCamera(resolutionScale = 1): CameraState {
  const safeScale =
    Number.isFinite(resolutionScale) && resolutionScale > 0
      ? resolutionScale
      : 1;
  return {x: 0, y: 0, zoom: 1 / safeScale, rotation: 0};
}

export const DEFAULT_CANVAS_BG = '#FFFFFF';

export const CANVAS_BG_PRESETS: ReadonlyArray<{
  name: string;
  color: string;
}> = [
  {name: '純白', color: '#FFFFFF'},
  {name: '生成り', color: '#FAF7F0'},
  {name: 'クラフト', color: '#EFE6D5'},
  {name: 'ライトグレー', color: '#ECEEF2'},
  {name: 'スレートグレー', color: '#4B5563'},
  {name: 'ダークスレート', color: '#18181B'},
  {name: '黒板グリーン', color: '#1E352F'},
];

export const GRID_COLOR_PRESETS: ReadonlyArray<{
  name: string;
  color: string;
}> = [
  {name: 'スレート', color: '#94A3B8'},
  {name: 'グラファイト', color: '#52525B'},
  {name: '製図ブルー', color: '#3B82F6'},
  {name: 'ティール', color: '#0D9488'},
  {name: 'レッド', color: '#E11D48'},
  {name: 'チョーク白', color: '#FFFFFF'},
];

export function createDefaultGridSettings(): BoardGridSettings {
  return {
    visible: false,
    type: 'grid',
    color: '#94A3B8',
    opacity: 0.35,
    spacing: 40,
  };
}

export function resolveBoardGridSettings(
  grid?: Partial<BoardGridSettings> | null
): BoardGridSettings {
  const def = createDefaultGridSettings();
  if (!grid) return def;
  const type: BoardGridType =
    grid.type === 'grid' || grid.type === 'ruled' || grid.type === 'dot'
      ? grid.type
      : def.type;
  const opacity =
    typeof grid.opacity === 'number' && Number.isFinite(grid.opacity)
      ? Math.min(1, Math.max(0.05, grid.opacity))
      : def.opacity;
  const spacing =
    typeof grid.spacing === 'number' && Number.isFinite(grid.spacing)
      ? Math.min(160, Math.max(16, Math.round(grid.spacing)))
      : def.spacing;
  return {
    visible: typeof grid.visible === 'boolean' ? grid.visible : def.visible,
    type,
    color:
      typeof grid.color === 'string' && grid.color.trim().length > 0
        ? grid.color.trim()
        : def.color,
    opacity,
    spacing,
  };
}

export function createNewBoard(
  title: string,
  options?: {
    resolutionScale?: BoardResolutionScale;
    dpi?: number;
  }
): BoardRecord {
  const now = Date.now();
  const resolutionScale: BoardResolutionScale = options?.resolutionScale ?? 1;
  const dpi =
    options?.dpi !== undefined
      ? clampBoardDpi(options.dpi)
      : getDefaultDpiForBoardScale(resolutionScale);
  return {
    id: `board-${now}-${Math.random().toString(36).slice(2, 8)}`,
    title,
    createdAt: now,
    updatedAt: now,
    camera: createDefaultCamera(resolutionScale),
    backgroundColor: DEFAULT_CANVAS_BG,
    grid: createDefaultGridSettings(),
    layers: createDefaultLayers(),
    resolutionScale,
    dpi,
  };
}

export const MIN_BRUSH_SIZE = 1;
export const MAX_BRUSH_SIZE = 500;
export const BRUSH_SIZE_SLIDER_MAX = 2000;
export const BRUSH_QUICK_SIZE_PRESETS = [3, 10, 25, 60, 150, 350] as const;

/**
 * Nonlinear cubic slider curve (0..2000 <-> 1..500px):
 * - First 25% of track covers 1..9px for effortless thin-line precision on touchscreens
 * - 25%..50% covers 9..63px for everyday lining & sketching
 * - 50%..100% covers 63..500px for 350dpi washes, airbrush, and broad erasing
 */
export function brushSizeToSliderPos(size: number): number {
  const clamped = Math.max(MIN_BRUSH_SIZE, Math.min(MAX_BRUSH_SIZE, size));
  const norm = (clamped - MIN_BRUSH_SIZE) / (MAX_BRUSH_SIZE - MIN_BRUSH_SIZE);
  return Math.round(Math.cbrt(norm) * BRUSH_SIZE_SLIDER_MAX);
}

export function sliderPosToBrushSize(pos: number): number {
  const clampedPos = Math.max(0, Math.min(BRUSH_SIZE_SLIDER_MAX, pos));
  const u = clampedPos / BRUSH_SIZE_SLIDER_MAX;
  const raw = MIN_BRUSH_SIZE + (MAX_BRUSH_SIZE - MIN_BRUSH_SIZE) * u * u * u;
  return Math.max(MIN_BRUSH_SIZE, Math.min(MAX_BRUSH_SIZE, Math.round(raw)));
}

/**
 * Smooth perceptual preview dot diameter (px) that keeps visibly growing
 * all the way up to 500px without saturating prematurely at 45px.
 */
export function brushSizeToPreviewDotPx(size: number, maxDotPx = 28): number {
  const clamped = Math.max(MIN_BRUSH_SIZE, Math.min(MAX_BRUSH_SIZE, size));
  const norm = (clamped - MIN_BRUSH_SIZE) / (MAX_BRUSH_SIZE - MIN_BRUSH_SIZE);
  const minDotPx = 4;
  return Number((minDotPx + Math.cbrt(norm) * (maxDotPx - minDotPx)).toFixed(1));
}

export const DEFAULT_TOOL_SIZES: Record<ToolType, number> = {
  pen: 4,
  watercolor: 28,
  oil: 22,
  spray: 36,
  fill: 10,
  gradient: 10,
  select: 10,
  eyedropper: 10,
  eraser: 24,
  hand: 10,
  moveLayer: 10,
  autoSelectLayer: 10,
};

export const DEFAULT_TOOL_OPACITIES: Record<ToolType, number> = {
  pen: 1,
  watercolor: 0.45,
  oil: 0.92,
  spray: 0.65,
  fill: 1,
  gradient: 1,
  select: 1,
  eyedropper: 1,
  eraser: 1,
  hand: 1,
  moveLayer: 1,
  autoSelectLayer: 1,
};

export type BrushProfileKey =
  | 'pen-pencil'
  | 'pen-ink'
  | 'watercolor'
  | 'oil'
  | 'spray'
  | 'eraser';

export type ToolBrushProfileMap = Record<BrushProfileKey, ToolBrushProfile>;

export function getBrushProfileKey(
  tool: ToolType,
  penVariant: PenVariant
): BrushProfileKey | null {
  if (tool === 'pen') {
    return penVariant === 'ink' ? 'pen-ink' : 'pen-pencil';
  }
  if (
    tool === 'watercolor' ||
    tool === 'oil' ||
    tool === 'spray' ||
    tool === 'eraser'
  ) {
    return tool;
  }
  return null;
}

export function createDefaultToolBrushProfiles(): ToolBrushProfileMap {
  return {
    'pen-pencil': {
      size: DEFAULT_TOOL_SIZES.pen,
      opacity: DEFAULT_TOOL_OPACITIES.pen,
      smoothing: 14,
      pressureEnabled: true,
      pressureSizeEnabled: true,
      pressureMinSize: 0.25,
      pressureOpacityEnabled: true,
      pressureMinOpacity: 0.06,
      taperEnabled: true,
      taperStrength: 0.35,
      pencilHardness: 'HB',
      pencilGrain: 0.55,
      pencilTiltEnabled: true,
    },
    'pen-ink': {
      size: DEFAULT_TOOL_SIZES.pen,
      opacity: DEFAULT_TOOL_OPACITIES.pen,
      smoothing: 34,
      pressureEnabled: true,
      pressureSizeEnabled: true,
      pressureMinSize: 0.12,
      pressureOpacityEnabled: false,
      pressureMinOpacity: 0.5,
      taperEnabled: true,
      taperStrength: 0.55,
    },
    watercolor: {
      size: DEFAULT_TOOL_SIZES.watercolor,
      opacity: DEFAULT_TOOL_OPACITIES.watercolor,
      smoothing: 20,
      pressureEnabled: true,
      pressureSizeEnabled: true,
      pressureMinSize: 0.35,
      pressureOpacityEnabled: true,
      pressureMinOpacity: 0.25,
      taperEnabled: true,
      taperStrength: 0.25,
    },
    oil: {
      size: DEFAULT_TOOL_SIZES.oil,
      opacity: DEFAULT_TOOL_OPACITIES.oil,
      smoothing: 24,
      pressureEnabled: true,
      pressureSizeEnabled: true,
      pressureMinSize: 0.3,
      pressureOpacityEnabled: false,
      pressureMinOpacity: 0.4,
      taperEnabled: true,
      taperStrength: 0.2,
    },
    spray: {
      size: DEFAULT_TOOL_SIZES.spray,
      opacity: DEFAULT_TOOL_OPACITIES.spray,
      smoothing: 18,
      pressureEnabled: true,
      pressureSizeEnabled: true,
      pressureMinSize: 0.35,
      pressureOpacityEnabled: true,
      pressureMinOpacity: 0.15,
      taperEnabled: false,
      taperStrength: 0.2,
      airbrushMode: 'paint',
      airbrushHardness: 0.15,
      airbrushGrain: 0,
      airbrushBlurStrength: 0.55,
    },
    eraser: {
      size: DEFAULT_TOOL_SIZES.eraser,
      opacity: DEFAULT_TOOL_OPACITIES.eraser,
      smoothing: 16,
      pressureEnabled: false,
      pressureSizeEnabled: true,
      pressureMinSize: 0.35,
      pressureOpacityEnabled: false,
      pressureMinOpacity: 0.4,
      taperEnabled: false,
      taperStrength: 0.15,
    },
  };
}

export function resolveToolBrushProfileMap(
  raw?: Partial<Record<BrushProfileKey, Partial<ToolBrushProfile>>> | null
): ToolBrushProfileMap {
  const defaults = createDefaultToolBrushProfiles();
  if (!raw || typeof raw !== 'object') return defaults;
  const clampNum = (v: unknown, min: number, max: number, fb: number) =>
    typeof v === 'number' && Number.isFinite(v)
      ? Math.min(max, Math.max(min, v))
      : fb;

  const keys: BrushProfileKey[] = [
    'pen-pencil',
    'pen-ink',
    'watercolor',
    'oil',
    'spray',
    'eraser',
  ];
  const out = {...defaults};
  for (const key of keys) {
    const src = raw[key];
    if (!src || typeof src !== 'object') continue;
    const def = defaults[key];
    const rawHardness = src.pencilHardness;
    const validHardness: PencilHardness | undefined =
      rawHardness === '2H' ||
      rawHardness === 'HB' ||
      rawHardness === '2B' ||
      rawHardness === '6B'
        ? rawHardness
        : def.pencilHardness;

    out[key] = {
      size: Math.round(clampNum(src.size, MIN_BRUSH_SIZE, MAX_BRUSH_SIZE, def.size)),
      opacity: clampNum(src.opacity, 0.05, 1, def.opacity),
      smoothing: Math.round(clampNum(src.smoothing, 0, 100, def.smoothing)),
      pressureEnabled:
        typeof src.pressureEnabled === 'boolean'
          ? src.pressureEnabled
          : def.pressureEnabled,
      pressureSizeEnabled:
        typeof src.pressureSizeEnabled === 'boolean'
          ? src.pressureSizeEnabled
          : def.pressureSizeEnabled,
      pressureMinSize: clampNum(src.pressureMinSize, 0.05, 1, def.pressureMinSize),
      pressureOpacityEnabled:
        typeof src.pressureOpacityEnabled === 'boolean'
          ? src.pressureOpacityEnabled
          : def.pressureOpacityEnabled,
      pressureMinOpacity: clampNum(
        src.pressureMinOpacity,
        0.02,
        1,
        def.pressureMinOpacity
      ),
      taperEnabled:
        typeof src.taperEnabled === 'boolean'
          ? src.taperEnabled
          : def.taperEnabled,
      taperStrength: clampNum(src.taperStrength, 0, 1, def.taperStrength),
      ...(validHardness !== undefined ? {pencilHardness: validHardness} : {}),
      ...(def.pencilGrain !== undefined || src.pencilGrain !== undefined
        ? {
            pencilGrain: clampNum(
              src.pencilGrain,
              0,
              1,
              def.pencilGrain ?? 0.55
            ),
          }
        : {}),
      ...(def.pencilTiltEnabled !== undefined ||
      src.pencilTiltEnabled !== undefined
        ? {
            pencilTiltEnabled:
              typeof src.pencilTiltEnabled === 'boolean'
                ? src.pencilTiltEnabled
                : (def.pencilTiltEnabled ?? true),
          }
        : {}),
      ...(def.airbrushMode !== undefined || src.airbrushMode !== undefined
        ? {
            airbrushMode:
              src.airbrushMode === 'blur'
                ? 'blur'
                : src.airbrushMode === 'paint'
                  ? 'paint'
                  : (def.airbrushMode ?? 'paint'),
          }
        : {}),
      ...(def.airbrushHardness !== undefined ||
      src.airbrushHardness !== undefined
        ? {
            airbrushHardness: clampNum(
              src.airbrushHardness,
              0,
              1,
              def.airbrushHardness ?? 0.15
            ),
          }
        : {}),
      ...(def.airbrushGrain !== undefined || src.airbrushGrain !== undefined
        ? {
            airbrushGrain: clampNum(
              src.airbrushGrain,
              0,
              1,
              def.airbrushGrain ?? 0
            ),
          }
        : {}),
      ...(def.airbrushBlurStrength !== undefined ||
      src.airbrushBlurStrength !== undefined
        ? {
            airbrushBlurStrength: clampNum(
              src.airbrushBlurStrength,
              0.1,
              1,
              def.airbrushBlurStrength ?? 0.55
            ),
          }
        : {}),
    };
  }
  return out;
}

export const PRESET_SWATCHES: readonly string[] = [
  '#111827', // Sumi Ink
  '#52525B', // Graphite
  '#DC2626', // Vermilion
  '#EA580C', // Burnt Orange
  '#D97706', // Ochre
  '#16A34A', // Forest
  '#0D9488', // Teal
  '#2563EB', // Cobalt
  '#4F46E5', // Ultramarine
  '#9333EA', // Violet
  '#DB2777', // Rose
  '#FFFFFF', // White
];
