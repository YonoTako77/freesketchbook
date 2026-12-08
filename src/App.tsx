import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {EyeOff, FlipHorizontal2, ImagePlus, Lock} from 'lucide-react';
import {
  BoardGridSettings,
  BoardRecord,
  BrushSettings,
  CameraState,
  CreativeToolType,
  CropRectScreen,
  DEFAULT_HISTORY_LIMIT,
  DockPopover,
  DockPosition,
  ExportScope,
  FIXED_LAYER_IDS,
  GlobalPressureSettings,
  LayerBlendMode,
  LayerConfig,
  LayerDropPlacement,
  LayerId,
  MAX_BRUSH_SIZE,
  MIN_BRUSH_SIZE,
  MIN_LAYERS,
  RulerSettings,
  SelectionLayerScope,
  TileRecord,
  ToolBrushProfileMap,
  ToolType,
  DEFAULT_MOVE_LAYER_SETTINGS,
  MoveLayerSettings,
  MoveSlotTool,
  brushSizeToPreviewDotPx,
  canonicalizeLayerTreeOrder,
  collectEditableRasterLayerIdsFromSelection,
  collectLayerSubtreeRange,
  collectSelectedSubtreeIds,
  createDefaultCamera,
  createDefaultLayers,
  createDefaultRulerSettings,
  createDefaultToolBrushProfiles,
  createNextFolder,
  createNextLayer,
  deduplicateSelectedLayerRoots,
  getActiveRulerInstance,
  getBrushProfileKey,
  groupSelectedLayersIntoNewFolder,
  isLayerEditable,
  isLayerEffectivelyLocked,
  isLayerEffectivelyVisible,
  isMoveSlotTool,
  makeTileDbKey,
  moveLayerBlockByDrop,
  moveLayerBlocksByDrop,
  normalizeHistoryLimit,
  persistedPageRulersToRulerSettings,
  reindexLayers,
  resolveBoardGridSettings,
  resolveRulerSettings,
  resolveSelectionTargetLayerIds,
  resolveToolBrushProfileMap,
  rulerSettingsToPersistedPageRulers,
  stepMoveLayerBlock,
  stepMoveLayerBlocks,
  syncRulerSettingsFromActive,
} from './types/board';
import {
  deleteCustomBrush,
  deleteCustomBrushesBatch,
  deleteCustomBrushFolder,
  importCustomBrushFoldersToDb,
  importCustomBrushesToDb,
  listCustomBrushFolders,
  listCustomBrushes,
  saveCustomBrush,
  saveCustomBrushFolder,
  saveCustomBrushFoldersBatch,
  saveCustomBrushesBatch,
} from './storage/customBrushDb';
import {
  CustomBrushCategory,
  CustomBrushFolder,
  CustomBrushRecord,
  CustomBrushRuntimeAssets,
  MAX_CUSTOM_BRUSHES,
  applyCustomBrushToSettings,
  createNewCustomBrushFolder,
  mapEngineKindToToolType,
} from './types/customBrush';
import {
  CustomBrushAssetCache,
  renderCustomBrushStrokePreviewDataUrl,
} from './engine/customBrushEngine';
import {
  BackupAppSettings,
  BackupPreview,
  SettingsMigrationSelection,
  buildSettingsBackupFilename,
  formatByteSize,
  packSettingsBackupArchive,
  prepareBrushImportRecords,
} from './storage/backupArchive';
import {
  ClipboardSelectionData,
  InfiniteCanvasEngine,
  LayerStructureSnapshot,
  TomboOverlayConfig,
} from './engine/InfiniteCanvasEngine';
import {
  MangaPanelInsertOptions,
  computeMangaPanelRects,
  renderMangaPanelsToCanvas,
} from './engine/mangaEngine';
import {
  computeAutoFitWorldSize,
  decodeImageFileToCanvas,
  extractImageFilesFromList,
} from './engine/imageImport';
import {
  StylusTiltInput,
  createDefaultGlobalPressureSettings,
  extractStylusTilt,
  resolveGlobalPressureSettings,
} from './engine/strokeDynamics';
import {
  MAX_ZOOM,
  MIN_ZOOM,
  Point2D,
  clamp,
  degToRad,
  getScreenRectWorldCorners,
  getVisibleWorldBounds,
  normalizeAngleRad,
  screenToWorld,
  worldToScreen,
} from './engine/cameraMath';
import {
  CustomGradientPreset,
  GradientSettings,
  MAX_CUSTOM_GRADIENT_PRESETS,
  buildDynamicTemplateStops,
  cloneGradientStops,
  generateCustomGradientPresetId,
  loadCustomGradientPresets,
  loadGradientSettings,
  saveCustomGradientPresets,
  saveGradientSettings,
  sortGradientStops,
} from './types/gradient';
import {
  SelectionRegion,
  SelectionTransform,
  TransformHandleId,
  buildEllipseWorldPolygon,
  buildRectWorldPolygon,
  createIdentityTransform,
  createSelectionRegion,
  getAffineWorldCorners,
  getConstrainedScreenRect,
  pointInPolygon,
  worldDeltaToLocalAxes,
} from './engine/selectionMath';
import {
  StrokeGuideSession,
  computeStraightLineEndpoint,
  constrainStrokePoint,
  createStrokeGuideSession,
  getActiveSymmetryTransforms,
} from './engine/rulerMath';
import {BrushStudioModal} from './components/BrushStudioModal';
import {ClipboardPasteBar} from './components/ClipboardPasteBar';
import {CropSelectionOverlay} from './components/CropSelectionOverlay';
import {DataTransferModal} from './components/DataTransferModal';
import {ExportModal, SequentialExportOptions} from './components/ExportModal';
import {CanvasNavigatorWindow} from './components/CanvasNavigatorWindow';
import {ColorPickerWindow} from './components/ColorPickerWindow';
import {ReferenceImageWindow} from './components/ReferenceImageWindow';
import {TextInsertModal} from './components/TextInsertModal';
import {TimelapseModal} from './components/TimelapseModal';
import {
  TIMELAPSE_JPEG_QUALITY,
  TIMELAPSE_MAX_LONG_SIDE,
  appendTimelapseFrame,
  clearTimelapseFrames,
  clearTimelapseFramesForPages,
  getTimelapseStats,
} from './storage/timelapseStorage';
import {importPsdFile} from './engine/psdCodec';
import {createZipBlob} from './engine/zipWriter';
import {
  DEFAULT_IMAGE_TRIM_SPEC,
  ImageTrimSpec,
  isImageTrimActive,
  renderTrimmedImageCanvas,
} from './engine/imageTrim';
import {
  ActiveGradientDraft,
  GradientOverlay,
} from './components/GradientOverlay';
import {ImageTrimModal} from './components/ImageTrimModal';
import {OfflineIndicator} from './components/PWAInstallButton';
import {PressureCurveModal} from './components/PressureCurveModal';
import {
  RulerOverlay,
  StraightLinePreviewState,
} from './components/RulerOverlay';
import {
  ActiveTransformSession,
  SelectionOverlay,
} from './components/SelectionOverlay';
import {LayerAdjustmentPanel} from './components/LayerAdjustmentPanel';
import {ShortcutSettingsModal} from './components/ShortcutSettingsModal';
import {UnifiedEdgeDock} from './components/UnifiedEdgeDock';
import {PageOverviewModal} from './components/PageOverviewModal';
import {SketchbookDrawer} from './components/SketchbookDrawer';
import {SketchbookResizeModal} from './components/SketchbookResizeModal';
import {MangaTomboModal} from './components/MangaTomboModal';
import {MangaPanelTemplateModal} from './components/MangaPanelTemplateModal';
import {DrawingGuideTemplateModal} from './components/DrawingGuideTemplateModal';
import {
  PsdExportModal,
  PsdExportModalOptions,
} from './components/PsdExportModal';
import {
  LayerAdjustmentKind,
  LayerAdjustmentSpec,
} from './engine/layerAdjustmentEngine';
import {
  DrawingGuideMode,
  DrawingGuideOptions,
  renderDrawingGuideToCanvas,
} from './engine/drawingGuideEngine';
import {
  buildShirobrushFilename,
  exportCustomBrushesToShirobrushBlob,
  finalizeImportCandidate,
  parseExternalBrushFile,
} from './engine/brushImporters';
import {
  MAX_SKETCHBOOK_LAYERS,
  MangaBindingDirection,
  MangaTomboSettings,
  ResizeAnchor,
  SketchbookPageRecord,
  SketchbookRecord,
  SketchbookResizeMode,
  SketchbookSizePresetId,
  SketchbookStorageStatus,
  clampCameraToPageBounds,
  computeBookFitCamera,
  computeDevicePageSize,
  computeSketchbookMemoryAdvisory,
  createNewSketchbook,
  createNewSketchbookPage,
  generatePageId,
  normalizeMangaBindingDirection,
  resolveBookDpi,
  resolvePageDimensions,
  resolvePageTombo,
} from './types/sketchbook';
import {
  InitializedSketchbookStorage,
  SketchbookStorageAdapter,
  disconnectOsDirectory,
  initializeSketchbookStorage,
  pickAndConnectOsDirectory,
  reconnectSavedOsDirectory,
  supportsOsDirectoryPicker,
} from './storage/sketchbookStorage';
import {
  exportSketchbookArchive,
  importSketchbookArchive,
} from './storage/sketchbookArchive';
import {resizeSketchbookAllPages} from './storage/sketchbookResize';
import {
  clearSharedClipboard,
  decodeImageBlobToClipboardData,
  isLikelySelfWrittenOsClipboardImage,
  loadSharedClipboard,
  readOsClipboardImageBlob,
  saveSharedClipboard,
  subscribeSharedClipboard,
} from './storage/sharedClipboard';
import {
  KeyBinding,
  ShortcutActionId,
  ShortcutMap,
  createDefaultShortcuts,
  detectIsMac,
  findConflictingAction,
  formatKeyBinding,
  loadShortcuts,
  matchesKeyBinding,
  matchesKeyBindingRelease,
  saveShortcuts,
} from './shortcuts/shortcutRegistry';

const DOCK_POS_STORAGE_KEY = 'shirobook-dock-pos-v1';
const DOCK_BRUSH_FOLDER_STORAGE_KEY = 'shirobook-dock-brush-folder-v1';
const STYLUS_ONLY_STORAGE_KEY = 'shirobook-stylus-only-v1';
const GLOBAL_PRESSURE_STORAGE_KEY = 'shirobook-global-pressure-v1';
const TOOL_PROFILES_STORAGE_KEY = 'shirobook-tool-profiles-v1';
const HISTORY_LIMIT_STORAGE_KEY = 'shirobook-history-limit-v1';
const RULER_SETTINGS_STORAGE_KEY = 'shirobook-ruler-settings-v1';
const FILL_SETTINGS_STORAGE_KEY = 'shirobook-fill-settings-v1';
const RECENT_COLORS_STORAGE_KEY = 'shirobook-recent-colors-v1';
const MAX_RECENT_COLORS = 12;

interface PersistedFillSettings {
  fillTolerance: number;
  fillGapClose: number;
  fillExpand: number;
}

function loadInitialFillSettings(): PersistedFillSettings {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(FILL_SETTINGS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<PersistedFillSettings>;
        const tol = Number(parsed.fillTolerance);
        const gap = Number(parsed.fillGapClose);
        const exp = Number(parsed.fillExpand);
        return {
          fillTolerance: Number.isFinite(tol) ? clamp(Math.round(tol), 0, 100) : 28,
          fillGapClose: Number.isFinite(gap) ? clamp(Math.round(gap), 0, 10) : 0,
          fillExpand: Number.isFinite(exp) ? clamp(Math.round(exp), -3, 5) : 1,
        };
      }
    } catch {
      // ignore storage errors
    }
  }
  return {fillTolerance: 28, fillGapClose: 0, fillExpand: 1};
}

function saveFillSettingsToStorage(settings: PersistedFillSettings): void {
  try {
    window.localStorage.setItem(
      FILL_SETTINGS_STORAGE_KEY,
      JSON.stringify(settings)
    );
  } catch {
    // ignore storage errors
  }
}

function normalizeRecentColorHex(hex: string): string | null {
  const trimmed = (hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) {
    return `#${trimmed.toLowerCase()}`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(trimmed)) {
    return `#${trimmed[0]}${trimmed[0]}${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}`.toLowerCase();
  }
  return null;
}

function loadInitialRecentColors(): string[] {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(RECENT_COLORS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          const out: string[] = [];
          for (const item of parsed) {
            if (typeof item !== 'string') continue;
            const norm = normalizeRecentColorHex(item);
            if (norm && !out.includes(norm)) {
              out.push(norm);
              if (out.length >= MAX_RECENT_COLORS) break;
            }
          }
          return out;
        }
      }
    } catch {
      // ignore storage errors
    }
  }
  return [];
}

function saveRecentColorsToStorage(colors: readonly string[]): void {
  try {
    window.localStorage.setItem(
      RECENT_COLORS_STORAGE_KEY,
      JSON.stringify(colors.slice(0, MAX_RECENT_COLORS))
    );
  } catch {
    // ignore storage errors
  }
}

function loadInitialHistoryLimit(): number {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(HISTORY_LIMIT_STORAGE_KEY);
      if (raw !== null) {
        return normalizeHistoryLimit(Number(raw));
      }
    } catch {
      // ignore storage errors
    }
  }
  return DEFAULT_HISTORY_LIMIT;
}

function saveHistoryLimitToStorage(limit: number): void {
  try {
    window.localStorage.setItem(HISTORY_LIMIT_STORAGE_KEY, String(limit));
  } catch {
    // ignore storage errors
  }
}

function isModifierKeyCode(code: string): boolean {
  return (
    code === 'MetaLeft' ||
    code === 'MetaRight' ||
    code === 'ControlLeft' ||
    code === 'ControlRight' ||
    code === 'ShiftLeft' ||
    code === 'ShiftRight' ||
    code === 'AltLeft' ||
    code === 'AltRight'
  );
}

function loadInitialGlobalPressure(): GlobalPressureSettings {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(GLOBAL_PRESSURE_STORAGE_KEY);
      if (raw) {
        return resolveGlobalPressureSettings(JSON.parse(raw));
      }
    } catch {
      // ignore storage errors
    }
  }
  return createDefaultGlobalPressureSettings();
}

function saveGlobalPressureToStorage(settings: GlobalPressureSettings): void {
  try {
    window.localStorage.setItem(
      GLOBAL_PRESSURE_STORAGE_KEY,
      JSON.stringify(settings)
    );
  } catch {
    // ignore storage errors
  }
}

function loadInitialToolProfiles(): ToolBrushProfileMap {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(TOOL_PROFILES_STORAGE_KEY);
      if (raw) {
        return resolveToolBrushProfileMap(JSON.parse(raw));
      }
    } catch {
      // ignore storage errors
    }
  }
  return createDefaultToolBrushProfiles();
}

function saveToolProfilesToStorage(profiles: ToolBrushProfileMap): void {
  try {
    window.localStorage.setItem(
      TOOL_PROFILES_STORAGE_KEY,
      JSON.stringify(profiles)
    );
  } catch {
    // ignore storage errors
  }
}

function isSizedBrushTool(tool: ToolType): boolean {
  return (
    tool === 'pen' ||
    tool === 'watercolor' ||
    tool === 'oil' ||
    tool === 'spray' ||
    tool === 'eraser'
  );
}

function getBrushCursorDiameterScale(tool: ToolType): number {
  if (tool === 'watercolor') return 1.18;
  return 1.0;
}

function detectTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarsePointer =
    typeof window.matchMedia === 'function' &&
    (window.matchMedia('(any-pointer: coarse)').matches ||
      window.matchMedia('(pointer: coarse)').matches);
  const hasTouchPoints =
    typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
  return coarsePointer || hasTouchPoints;
}

function hasSavedStylusPreference(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const saved = window.localStorage.getItem(STYLUS_ONLY_STORAGE_KEY);
    return saved === 'true' || saved === 'false';
  } catch {
    return false;
  }
}

function loadInitialStylusOnlyMode(touchCapable: boolean): boolean {
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(STYLUS_ONLY_STORAGE_KEY);
      if (saved === 'true') return true;
      if (saved === 'false') return false;
    } catch {
      // ignore storage errors
    }
  }
  return touchCapable;
}

function loadInitialDockPosition(): DockPosition {
  if (typeof window !== 'undefined') {
    try {
      const saved = window.localStorage.getItem(DOCK_POS_STORAGE_KEY);
      if (
        saved === 'top' ||
        saved === 'bottom' ||
        saved === 'left' ||
        saved === 'right'
      ) {
        return saved;
      }
    } catch {
      // ignore storage errors
    }
    return window.innerWidth >= 768 ? 'left' : 'top';
  }
  return 'left';
}

interface TrackedPointer {
  id: number;
  x: number;
  y: number;
  pressure: number;
  pointerType: string;
}

interface FillOverlayState {
  mode: 'rect' | 'lasso';
  points: Point2D[]; // Screen coordinates while dragging
}

interface QueuedImageItem {
  file: File;
  targetLayerId: LayerId;
  dropWorld?: Point2D;
}

function pageRecordToBoardView(
  book: SketchbookRecord,
  page: SketchbookPageRecord,
  camera: CameraState
): BoardRecord {
  const pageIdx = Math.max(0, book.pageIds.indexOf(page.id));
  return {
    id: page.id,
    title: `${book.title} P.${pageIdx + 1}`,
    createdAt: page.createdAt,
    updatedAt: page.updatedAt,
    camera,
    layers: page.layers,
    backgroundColor: page.backgroundColor,
    grid: page.grid,
    thumbnailDataUrl: page.thumbnailDataUrl,
  };
}

export default function App() {
  const effectiveMaxLayers = MAX_SKETCHBOOK_LAYERS;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<InfiniteCanvasEngine | null>(null);

  // Viewport size
  const [viewport, setViewport] = useState(() => ({
    vw: typeof window !== 'undefined' ? window.innerWidth : 1280,
    vh: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  // Active page view-model & camera state
  const [activeBoard, setActiveBoard] = useState<BoardRecord | null>(null);
  const [activeLayerId, setActiveLayerId] = useState<LayerId>('layer-1');
  const [selectedLayerIds, setSelectedLayerIds] = useState<LayerId[]>([
    'layer-1',
  ]);
  const selectedLayerIdsRef = useRef<LayerId[]>(selectedLayerIds);
  selectedLayerIdsRef.current = selectedLayerIds;
  const selectionAnchorLayerIdRef = useRef<LayerId | null>('layer-1');
  const [camera, setCamera] = useState<CameraState>(createDefaultCamera);

  // Sketchbook state
  const [sketchbooks, setSketchbooks] = useState<SketchbookRecord[]>([]);
  const [activeBook, setActiveBook] = useState<SketchbookRecord | null>(null);
  const [activePage, setActivePage] = useState<SketchbookPageRecord | null>(
    null
  );
  const [showPageOverview, setShowPageOverview] = useState(false);
  const [resizeTargetBookId, setResizeTargetBookId] = useState<string | null>(
    null
  );
  const [isResizingBook, setIsResizingBook] = useState(false);
  const [resizeProgressLabel, setResizeProgressLabel] = useState<string | null>(
    null
  );
  const [resizeErrorMessage, setResizeErrorMessage] = useState<string | null>(
    null
  );
  const [isPageTransitioning, setIsPageTransitioning] = useState(false);
  const [storageBusyMessage, setStorageBusyMessage] = useState<string | null>(
    null
  );
  const [memoryAdvisory, setMemoryAdvisory] = useState<string | null>(null);
  const [storageStatus, setStorageStatus] = useState<SketchbookStorageStatus>(
    () => ({
      kind: 'opfs',
      label: '保存先を初期化中...',
      directoryName: null,
      supportsOsFolderPicker: supportsOsDirectoryPicker(),
      needsPermissionReconnect: false,
      savedDirectoryName: null,
      isPersistentStorageGranted: null,
    })
  );
  const storageAdapterRef = useRef<SketchbookStorageAdapter | null>(null);
  const savedOsHandleRef =
    useRef<InitializedSketchbookStorage['savedHandle']>(null);
  const sketchbooksRef = useRef<SketchbookRecord[]>([]);
  sketchbooksRef.current = sketchbooks;
  const activeBookRef = useRef<SketchbookRecord | null>(null);
  activeBookRef.current = activeBook;
  const activePageRef = useRef<SketchbookPageRecord | null>(null);
  activePageRef.current = activePage;
  const isPageTransitioningRef = useRef(false);
  isPageTransitioningRef.current = isPageTransitioning;
  const threeFingerSwipeRef = useRef<{
    startX: number;
    startY: number;
    triggered: boolean;
  } | null>(null);

  // Tool & Brush state (remember per-tool smoothing, pressure, taper, size & opacity)
  const [activeTool, setActiveTool] = useState<ToolType>('pen');
  const [lastCreativeTool, setLastCreativeTool] =
    useState<CreativeToolType>('pen');
  const lastColorToolRef = useRef<CreativeToolType>('pen');
  const toolProfilesRef = useRef<ToolBrushProfileMap>(loadInitialToolProfiles());
  const [globalPressure, setGlobalPressure] = useState<GlobalPressureSettings>(
    loadInitialGlobalPressure
  );

  const [brushSettings, setBrushSettings] = useState<BrushSettings>(() => {
    const initialPen = toolProfilesRef.current['pen-pencil'];
    const initialAirbrush = toolProfilesRef.current.spray;
    const initialFill = loadInitialFillSettings();
    return {
      color: '#111827',
      size: initialPen.size,
      opacity: initialPen.opacity,
      penVariant: 'pencil',
      oilMix: 0.58,
      oilLoad: 0.72,
      airbrushMode: initialAirbrush.airbrushMode ?? 'paint',
      airbrushHardness: initialAirbrush.airbrushHardness ?? 0.15,
      airbrushGrain: initialAirbrush.airbrushGrain ?? 0,
      airbrushBlurStrength: initialAirbrush.airbrushBlurStrength ?? 0.55,
      fillMode: 'bucket',
      fillTolerance: initialFill.fillTolerance,
      fillGapClose: initialFill.fillGapClose,
      fillExpand: initialFill.fillExpand,
      selectionShape: 'lasso',
      eyedropperSource: 'all',
      smoothing: initialPen.smoothing,
      pressureEnabled: initialPen.pressureEnabled,
      pressureSizeEnabled: initialPen.pressureSizeEnabled,
      pressureMinSize: initialPen.pressureMinSize,
      pressureOpacityEnabled: initialPen.pressureOpacityEnabled,
      pressureMinOpacity: initialPen.pressureMinOpacity,
      taperEnabled: initialPen.taperEnabled,
      taperStrength: initialPen.taperStrength,
      pencilHardness: initialPen.pencilHardness ?? 'HB',
      pencilGrain: initialPen.pencilGrain ?? 0.55,
      pencilTiltEnabled: initialPen.pencilTiltEnabled ?? true,
    };
  });

  // Recently used colors (max 12, auto-recorded on draw/fill/gradient/eyedropper)
  const [recentColors, setRecentColors] = useState<string[]>(
    loadInitialRecentColors
  );
  const recordRecentColor = useCallback((hex: string) => {
    const norm = normalizeRecentColorHex(hex);
    if (!norm) return;
    setRecentColors((prev) => {
      if (prev[0] === norm) return prev;
      const next = [norm, ...prev.filter((c) => c !== norm)].slice(
        0,
        MAX_RECENT_COLORS
      );
      saveRecentColorsToStorage(next);
      return next;
    });
  }, []);

  // History flags & configurable limit
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);
  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);
  const [historyLimit, setHistoryLimit] = useState<number>(
    loadInitialHistoryLimit
  );
  const historyLimitRef = useRef(historyLimit);
  historyLimitRef.current = historyLimit;
  const [layerThumbVersion, setLayerThumbVersion] = useState(0);
  const copiedFolderRef = useRef<{
    boardId: string;
    rootIds: LayerId[];
    copiedAt: number;
  } | null>(null);

  // Unified single-edge dock & modal states
  const [isTouchDevice, setIsTouchDevice] = useState<boolean>(detectTouchDevice);
  const [stylusOnlyMode, setStylusOnlyMode] = useState<boolean>(() =>
    loadInitialStylusOnlyMode(detectTouchDevice())
  );
  const [dockPosition, setDockPosition] = useState<DockPosition>(
    loadInitialDockPosition
  );
  const [isDockCollapsed, setIsDockCollapsed] = useState(false);
  const [activePopover, setActivePopover] = useState<DockPopover>(null);
  const [isActivelyDrawing, setIsActivelyDrawing] = useState(false);
  const [lastMoveSlotTool, setLastMoveSlotTool] = useState<MoveSlotTool>('hand');
  const [moveLayerSettings, setMoveLayerSettings] = useState<MoveLayerSettings>(
    () => {
      if (typeof window === 'undefined') return {...DEFAULT_MOVE_LAYER_SETTINGS};
      try {
        const raw = window.localStorage.getItem(
          'shirobook-move-layer-settings-v1'
        );
        if (!raw) return {...DEFAULT_MOVE_LAYER_SETTINGS};
        const parsed = JSON.parse(raw) as Partial<MoveLayerSettings>;
        return {
          autoSelectOnTouch: Boolean(parsed.autoSelectOnTouch),
          selectParentFolder: Boolean(parsed.selectParentFolder),
        };
      } catch {
        return {...DEFAULT_MOVE_LAYER_SETTINGS};
      }
    }
  );
  const moveLayerSettingsRef = useRef(moveLayerSettings);
  moveLayerSettingsRef.current = moveLayerSettings;
  const handleUpdateMoveLayerSettings = useCallback(
    (partial: Partial<MoveLayerSettings>) => {
      setMoveLayerSettings((prev) => {
        const next: MoveLayerSettings = {...prev, ...partial};
        moveLayerSettingsRef.current = next;
        try {
          window.localStorage.setItem(
            'shirobook-move-layer-settings-v1',
            JSON.stringify(next)
          );
        } catch {
          // ignore storage quota errors
        }
        return next;
      });
    },
    []
  );
  const [layerMoveHud, setLayerMoveHud] = useState<{
    dx: number;
    dy: number;
    count: number;
    axisLocked: 'x' | 'y' | null;
  } | null>(null);
  const layerMoveHudTimerRef = useRef<number | null>(null);
  const flashLayerMoveHud = useCallback(
    (dx: number, dy: number, count: number, axisLocked: 'x' | 'y' | null = null) => {
      if (layerMoveHudTimerRef.current !== null) {
        window.clearTimeout(layerMoveHudTimerRef.current);
        layerMoveHudTimerRef.current = null;
      }
      setLayerMoveHud({dx, dy, count, axisLocked});
      layerMoveHudTimerRef.current = window.setTimeout(() => {
        layerMoveHudTimerRef.current = null;
        setLayerMoveHud(null);
      }, 1150);
    },
    []
  );
  const finalizeCanvasInteractionsRef = useRef<
    ((commitDraw?: boolean) => void) | null
  >(null);
  const finalizeSinglePointerRef = useRef<
    | ((
        pointerId: number,
        pointerType: string,
        eventKind:
          | 'pointerup'
          | 'pointercancel'
          | 'lostpointercapture'
          | 'buttons-released',
        clientX: number,
        clientY: number,
        shiftKey: boolean
      ) => void)
    | null
  >(null);
  const [showBoardDrawer, setShowBoardDrawer] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showTimelapseModal, setShowTimelapseModal] = useState(false);
  const [timelapseFrameCount, setTimelapseFrameCount] = useState(0);
  const [timelapseFrameVersion, setTimelapseFrameVersion] = useState(0);
  const timelapseEncodeQueueRef = useRef<
    Array<{
      pageId: string;
      canvas: HTMLCanvasElement;
      width: number;
      height: number;
    }>
  >([]);
  const timelapseDrainPromiseRef = useRef<Promise<void> | null>(null);
  const timelapseMicrotaskPageIdRef = useRef<string | null>(null);
  const timelapseEpochRef = useRef(0);
  const [isNavigatorOpen, setIsNavigatorOpen] = useState(false);
  const [isColorWindowOpen, setIsColorWindowOpen] = useState(false);
  const [isReferenceWindowOpen, setIsReferenceWindowOpen] = useState(false);
  const [showTextInsertModal, setShowTextInsertModal] = useState(false);
  const [showShortcutModal, setShowShortcutModal] = useState(false);
  const [showPressureCurveModal, setShowPressureCurveModal] = useState(false);
  const [showDataTransferModal, setShowDataTransferModal] = useState(false);
  const [drawingGuideModalMode, setDrawingGuideModalMode] =
    useState<DrawingGuideMode | null>(null);
  const [layerAdjustmentState, setLayerAdjustmentState] = useState<{
    kind: LayerAdjustmentKind;
    targetLayerIds: LayerId[];
    boardId: string;
    layerName: string;
    histogram: number[];
    rawHistogramBins: number[];
    hasSelection: boolean;
  } | null>(null);
  const layerAdjustmentStateRef = useRef(layerAdjustmentState);
  layerAdjustmentStateRef.current = layerAdjustmentState;
  const [isExportingMigrationBrushes, setIsExportingMigrationBrushes] =
    useState(false);
  const [showBrushStudioModal, setShowBrushStudioModal] = useState(false);
  const [brushStudioInitialMode, setBrushStudioInitialMode] = useState<
    'editor' | 'organize' | 'import'
  >('editor');
  const [customBrushes, setCustomBrushes] = useState<CustomBrushRecord[]>([]);
  const [customBrushFolders, setCustomBrushFolders] = useState<
    CustomBrushFolder[]
  >([]);
  const [activeCustomBrushId, setActiveCustomBrushId] = useState<string | null>(
    null
  );
  const [lastCreativeCustomBrushId, setLastCreativeCustomBrushId] = useState<
    string | null
  >(null);
  const [lastEraserCustomBrushId, setLastEraserCustomBrushId] = useState<
    string | null
  >(null);
  const [lastCreativeWasCustom, setLastCreativeWasCustom] = useState(false);
  const [lastEraserWasCustom, setLastEraserWasCustom] = useState(false);
  const [activeDockFolderId, setActiveDockFolderId] = useState<string>(() => {
    try {
      return (
        window.localStorage.getItem(DOCK_BRUSH_FOLDER_STORAGE_KEY) || 'all'
      );
    } catch {
      return 'all';
    }
  });
  const brushAssetCacheRef = useRef<CustomBrushAssetCache>(
    new CustomBrushAssetCache()
  );
  const customBrushSaveTimerRef = useRef<number | null>(null);
  const [pendingImportFile, setPendingImportFile] = useState<File | null>(null);
  const [isExportingBackup, setIsExportingBackup] = useState(false);
  const [shortcuts, setShortcuts] = useState<ShortcutMap>(() =>
    loadShortcuts()
  );
  const isMac = useMemo(() => detectIsMac(), []);
  const [exportScope, setExportScope] = useState<ExportScope>('viewport');
  const [isSelectingCrop, setIsSelectingCrop] = useState(false);
  const [cropRect, setCropRect] = useState<CropRectScreen | null>(null);
  const [fillOverlay, setFillOverlay] = useState<FillOverlayState | null>(null);
  const [gradientSettings, setGradientSettings] = useState<GradientSettings>(
    () => loadGradientSettings(brushSettings.color)
  );
  const gradientSettingsRef = useRef(gradientSettings);
  gradientSettingsRef.current = gradientSettings;
  const [customGradientPresets, setCustomGradientPresets] = useState<
    CustomGradientPreset[]
  >(() => loadCustomGradientPresets());
  const customGradientPresetsRef = useRef(customGradientPresets);
  customGradientPresetsRef.current = customGradientPresets;
  const [activeGradientDraft, setActiveGradientDraft] =
    useState<ActiveGradientDraft | null>(null);
  const activeGradientDraftRef = useRef(activeGradientDraft);
  activeGradientDraftRef.current = activeGradientDraft;
  const [toastState, setToastState] = useState<{
    message: string;
    swatch?: string;
  } | null>(null);
  const [brushSizeHud, setBrushSizeHud] = useState<{
    size: number;
    color: string;
    isEraser: boolean;
  } | null>(null);
  const [isCanvasHoverPointer, setIsCanvasHoverPointer] = useState(false);

  // Selection & Non-Destructive Floating Transform state
  const [activeSelection, setActiveSelection] =
    useState<SelectionRegion | null>(null);
  const [selectionDraftScreenPoints, setSelectionDraftScreenPoints] = useState<
    Point2D[] | null
  >(null);
  const [transformSession, setTransformSession] =
    useState<ActiveTransformSession | null>(null);
  const [transformHistoryCounts, setTransformHistoryCounts] = useState({
    undo: 0,
    redo: 0,
  });
  const transformHistoryRef = useRef<{
    undo: Array<{transform: SelectionTransform; trimSpec?: ImageTrimSpec}>;
    redo: Array<{transform: SelectionTransform; trimSpec?: ImageTrimSpec}>;
  }>({undo: [], redo: []});
  const [activeTransformHandle, setActiveTransformHandle] =
    useState<TransformHandleId | null>(null);
  const [selectionLayerScope, setSelectionLayerScope] =
    useState<SelectionLayerScope>('active');
  const [selectionCustomLayerIds, setSelectionCustomLayerIds] = useState<
    LayerId[]
  >(() => [...FIXED_LAYER_IDS]);

  // Session-wide in-memory Clipboard (survives board switches for cross-board paste)
  const [clipboard, setClipboard] = useState<ClipboardSelectionData | null>(
    null
  );

  // Canvas Rulers (4 types) & Hold-Key Straight-Line Drawing State
  const [rulerSettings, setRulerSettings] = useState<RulerSettings>(() => {
    if (typeof window === 'undefined') return createDefaultRulerSettings();
    try {
      const raw = window.localStorage.getItem(RULER_SETTINGS_STORAGE_KEY);
      if (!raw) return createDefaultRulerSettings();
      return resolveRulerSettings(JSON.parse(raw));
    } catch {
      return createDefaultRulerSettings();
    }
  });
  const rulerSettingsRef = useRef(rulerSettings);
  rulerSettingsRef.current = rulerSettings;
  const [straightPreview, setStraightPreview] =
    useState<StraightLinePreviewState | null>(null);
  const straightLineKeyHeldRef = useRef(false);
  const strokeGuideSessionRef = useRef<StrokeGuideSession | null>(null);
  const straightLineDraftRef = useRef<{
    startWorld: Point2D;
    endWorld: Point2D;
    tool: ToolType;
    layerId: LayerId;
    startPressure: number;
    peakPressure: number;
    lastPressure: number;
    hasRealPressure: boolean;
    tilt: StylusTiltInput;
    customBrushId: string | null;
    angleSnap15: boolean;
  } | null>(null);
  const [pasteTargetLayerId, setPasteTargetLayerId] =
    useState<LayerId>('layer-1');
  const pasteTargetManuallySetRef = useRef(false);

  // Per-Layer Image Insertion Queue & Full-Canvas Drag-and-Drop state
  const imageFileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingImageTargetLayerRef = useRef<LayerId>('layer-1');
  const imageQueueRef = useRef<{
    items: QueuedImageItem[];
    total: number;
    processed: number;
    generation: number;
  }>({items: [], total: 0, processed: 0, generation: 0});
  const startNextQueuedImageRef = useRef<
    (expectedGen: number) => Promise<void>
  >(async () => {});
  const canvasDragDepthRef = useRef(0);
  const [isCanvasDragOver, setIsCanvasDragOver] = useState(false);
  const [activeImageSource, setActiveImageSource] = useState<{
    originalCanvas: HTMLCanvasElement;
    originalWorldWidth: number;
    originalWorldHeight: number;
    trimSpec: ImageTrimSpec;
  } | null>(null);
  const activeImageSourceRef = useRef<{
    originalCanvas: HTMLCanvasElement;
    originalWorldWidth: number;
    originalWorldHeight: number;
    trimSpec: ImageTrimSpec;
  } | null>(null);
  const [showImageTrimModal, setShowImageTrimModal] = useState(false);
  const [showMangaTomboModal, setShowMangaTomboModal] = useState(false);
  const [showMangaPanelModal, setShowMangaPanelModal] = useState(false);
  const [showPsdExportModal, setShowPsdExportModal] = useState(false);
  const [psdModalMeta, setPsdModalMeta] = useState<{
    spreadPageCount: number;
    anyTomboEnabled: boolean;
  }>({spreadPageCount: 0, anyTomboEnabled: false});

  const resolvedSelectionTargetLayerIds = useMemo(() => {
    if (!activeBoard) return [];
    return resolveSelectionTargetLayerIds(
      activeBoard.layers,
      activeLayerId,
      selectionLayerScope,
      selectionCustomLayerIds
    );
  }, [
    activeBoard,
    activeLayerId,
    selectionLayerScope,
    selectionCustomLayerIds,
  ]);

  const isOverlayBlocking =
    isSelectingCrop ||
    showExportModal ||
    showBoardDrawer ||
    showPageOverview ||
    Boolean(resizeTargetBookId) ||
    showShortcutModal ||
    showPressureCurveModal ||
    showDataTransferModal ||
    showBrushStudioModal ||
    showImageTrimModal ||
    showTextInsertModal ||
    showTimelapseModal ||
    showMangaTomboModal ||
    showMangaPanelModal ||
    Boolean(drawingGuideModalMode) ||
    showPsdExportModal;

  // Live refs for 60fps pointer/RAF loops without stale closures
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const activeBoardRef = useRef(activeBoard);
  activeBoardRef.current = activeBoard;
  const activeLayerIdRef = useRef(activeLayerId);
  activeLayerIdRef.current = activeLayerId;
  const activeToolRef = useRef(activeTool);
  activeToolRef.current = activeTool;
  const brushSettingsRef = useRef(brushSettings);
  brushSettingsRef.current = brushSettings;
  const customBrushesRef = useRef(customBrushes);
  customBrushesRef.current = customBrushes;
  const customBrushFoldersRef = useRef(customBrushFolders);
  customBrushFoldersRef.current = customBrushFolders;
  const activeCustomBrushIdRef = useRef(activeCustomBrushId);
  activeCustomBrushIdRef.current = activeCustomBrushId;
  const lastCreativeCustomBrushIdRef = useRef(lastCreativeCustomBrushId);
  lastCreativeCustomBrushIdRef.current = lastCreativeCustomBrushId;
  const lastEraserCustomBrushIdRef = useRef(lastEraserCustomBrushId);
  lastEraserCustomBrushIdRef.current = lastEraserCustomBrushId;
  const lastCreativeWasCustomRef = useRef(lastCreativeWasCustom);
  lastCreativeWasCustomRef.current = lastCreativeWasCustom;
  const penShortcutPrefersCustomRef = useRef(false);
  const lastEraserWasCustomRef = useRef(lastEraserWasCustom);
  lastEraserWasCustomRef.current = lastEraserWasCustom;
  const globalPressureRef = useRef(globalPressure);
  globalPressureRef.current = globalPressure;
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;
  const isOverlayBlockingRef = useRef(isOverlayBlocking);
  isOverlayBlockingRef.current = isOverlayBlocking;
  const shortcutsRef = useRef(shortcuts);
  shortcutsRef.current = shortcuts;
  const dockPositionRef = useRef(dockPosition);
  dockPositionRef.current = dockPosition;
  const showShortcutModalRef = useRef(showShortcutModal);
  showShortcutModalRef.current = showShortcutModal;
  const showDataTransferModalRef = useRef(showDataTransferModal);
  showDataTransferModalRef.current = showDataTransferModal;
  const showImageTrimModalRef = useRef(showImageTrimModal);
  showImageTrimModalRef.current = showImageTrimModal;
  const showBrushStudioModalRef = useRef(showBrushStudioModal);
  showBrushStudioModalRef.current = showBrushStudioModal;
  const activeSelectionRef = useRef(activeSelection);
  activeSelectionRef.current = activeSelection;
  const transformSessionRef = useRef(transformSession);
  transformSessionRef.current = transformSession;
  const selectionLayerScopeRef = useRef(selectionLayerScope);
  selectionLayerScopeRef.current = selectionLayerScope;
  const selectionCustomLayerIdsRef = useRef(selectionCustomLayerIds);
  selectionCustomLayerIdsRef.current = selectionCustomLayerIds;
  const clipboardRef = useRef(clipboard);
  clipboardRef.current = clipboard;
  const nativePasteHandledAtRef = useRef<number>(0);
  const pasteFallbackTimerRef = useRef<number | null>(null);
  const pasteTargetLayerIdRef = useRef(pasteTargetLayerId);
  pasteTargetLayerIdRef.current = pasteTargetLayerId;
  const isTouchDeviceRef = useRef(isTouchDevice);
  isTouchDeviceRef.current = isTouchDevice;
  const stylusOnlyModeRef = useRef(stylusOnlyMode);
  stylusOnlyModeRef.current = stylusOnlyMode;
  const lastStylusHintAtRef = useRef<number>(0);
  const brushCursorRef = useRef<HTMLDivElement | null>(null);
  const isCanvasHoverPointerRef = useRef(false);
  const lastCursorRef = useRef<{
    x: number;
    y: number;
    insideCanvas: boolean;
    pointerType: string;
  }>({x: 0, y: 0, insideCanvas: false, pointerType: ''});

  const setCanvasHoverPointer = useCallback((active: boolean) => {
    if (isCanvasHoverPointerRef.current !== active) {
      isCanvasHoverPointerRef.current = active;
      setIsCanvasHoverPointer(active);
    }
  }, []);

  const syncBrushCursorElement = useCallback(() => {
    const el = brushCursorRef.current;
    if (!el) return;

    const cursor = lastCursorRef.current;
    const tool = activeToolRef.current;
    const shouldShow =
      cursor.insideCanvas &&
      cursor.pointerType !== '' &&
      cursor.pointerType !== 'touch' &&
      isSizedBrushTool(tool) &&
      !isOverlayBlockingRef.current &&
      !transformSessionRef.current;

    if (!shouldShow) {
      el.style.opacity = '0';
      return;
    }

    const maxDiameter = Math.max(
      120,
      Math.max(viewportRef.current.vw, viewportRef.current.vh) * 1.25
    );
    const rawDiameter =
      brushSettingsRef.current.size *
      cameraRef.current.zoom *
      getBrushCursorDiameterScale(tool);
    const diameter = clamp(rawDiameter, 6, maxDiameter);
    const half = diameter * 0.5;

    el.style.width = `${diameter}px`;
    el.style.height = `${diameter}px`;
    el.style.transform = `translate3d(${cursor.x - half}px, ${cursor.y - half}px, 0)`;
    el.style.opacity = '1';
  }, []);

  // Synchronize pointer ring immediately even when pointer is stationary
  // (e.g. keyboard brush size shortcuts, zoom, tool switch, modals)
  useLayoutEffect(() => {
    syncBrushCursorElement();
  }, [
    syncBrushCursorElement,
    brushSettings.size,
    camera.zoom,
    activeTool,
    isOverlayBlocking,
    transformSession,
    viewport.vw,
    viewport.vh,
  ]);

  // Render scheduling via RAF
  const needsRenderRef = useRef(true);
  const requestRender = useCallback(() => {
    needsRenderRef.current = true;
  }, []);

  // Toast helper
  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((message: string, swatch?: string) => {
    setToastState({message, swatch});
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastState(null);
    }, 2400);
  }, []);

  // Brief non-blocking brush size HUD indicator for keyboard shortcuts
  const brushSizeHudTimerRef = useRef<number | null>(null);
  const showBrushSizeHud = useCallback(
    (size: number, color: string, isEraser: boolean) => {
      setBrushSizeHud({size, color, isEraser});
      if (brushSizeHudTimerRef.current !== null) {
        window.clearTimeout(brushSizeHudTimerRef.current);
      }
      brushSizeHudTimerRef.current = window.setTimeout(() => {
        setBrushSizeHud(null);
      }, 950);
    },
    []
  );

  // Live actual-size brush preview circle centered on canvas while adjusting size slider
  const [isPreviewingBrushSize, setIsPreviewingBrushSize] = useState(false);
  const brushSizePreviewTimerRef = useRef<number | null>(null);
  const handleBrushSizePreviewChange = useCallback(
    (mode: boolean | 'pulse') => {
      if (brushSizePreviewTimerRef.current !== null) {
        window.clearTimeout(brushSizePreviewTimerRef.current);
        brushSizePreviewTimerRef.current = null;
      }
      if (mode === 'pulse') {
        setIsPreviewingBrushSize(true);
        brushSizePreviewTimerRef.current = window.setTimeout(() => {
          brushSizePreviewTimerRef.current = null;
          setIsPreviewingBrushSize(false);
        }, 650);
        return;
      }
      setIsPreviewingBrushSize(mode);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (brushSizePreviewTimerRef.current !== null) {
        window.clearTimeout(brushSizePreviewTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!isPreviewingBrushSize) return;
    const handleRelease = () => {
      // Only dismiss on global pointer release when dragging (not during a timed preset pulse)
      if (brushSizePreviewTimerRef.current === null) {
        setIsPreviewingBrushSize(false);
      }
    };
    window.addEventListener('pointerup', handleRelease, true);
    window.addEventListener('pointercancel', handleRelease, true);
    window.addEventListener('blur', handleRelease);
    return () => {
      window.removeEventListener('pointerup', handleRelease, true);
      window.removeEventListener('pointercancel', handleRelease, true);
      window.removeEventListener('blur', handleRelease);
    };
  }, [isPreviewingBrushSize]);

  // React to dynamic touch/coarse-pointer environment changes
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(any-pointer: coarse)');
    const onChange = () => {
      if (mq.matches || navigator.maxTouchPoints > 0) {
        setIsTouchDevice(true);
        if (!hasSavedStylusPreference()) {
          setStylusOnlyMode(true);
        }
      }
    };
    mq.addEventListener?.('change', onChange);
    return () => {
      mq.removeEventListener?.('change', onChange);
    };
  }, []);

  const handleToggleStylusOnly = useCallback(() => {
    setStylusOnlyMode((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(STYLUS_ONLY_STORAGE_KEY, String(next));
      } catch {
        // ignore storage errors
      }
      showToast(
        next
          ? 'ペン専用 ON（1本指を無視・2本指操作は有効）'
          : 'ペン専用 OFF（指・ペン両方で描画可能）'
      );
      return next;
    });
  }, [showToast]);

  const pageRulerSaveTimerRef = useRef<number | null>(null);

  const handleUpdateRulerSettings = useCallback(
    (updater: (prev: RulerSettings) => RulerSettings) => {
      setRulerSettings((prev) => {
        const next = resolveRulerSettings(updater(prev));
        rulerSettingsRef.current = next;
        try {
          window.localStorage.setItem(
            RULER_SETTINGS_STORAGE_KEY,
            JSON.stringify(next)
          );
        } catch {
          // ignore storage errors
        }

        // Persist per-page rulers onto the active page record (debounced for drag smoothness)
        const curPage = activePageRef.current;
        const adapter = storageAdapterRef.current;
        if (curPage && adapter) {
          const persisted = rulerSettingsToPersistedPageRulers(next);
          const updatedPage: SketchbookPageRecord = {
            ...curPage,
            pageRulers: persisted,
            updatedAt: Date.now(),
          };
          activePageRef.current = updatedPage;
          if (pageRulerSaveTimerRef.current !== null) {
            window.clearTimeout(pageRulerSaveTimerRef.current);
          }
          pageRulerSaveTimerRef.current = window.setTimeout(() => {
            pageRulerSaveTimerRef.current = null;
            const latestPage = activePageRef.current;
            const latestAdapter = storageAdapterRef.current;
            if (latestPage && latestAdapter && latestPage.id === updatedPage.id) {
              void latestAdapter.savePage(latestPage);
            }
          }, 160);
        }

        return next;
      });
    },
    []
  );

  const handleCenterRulerOnViewport = useCallback(() => {
    const cam = cameraRef.current;
    const vp = viewportRef.current;
    const targetRadius = Math.max(
      24,
      (Math.min(vp.vw, vp.vh) * 0.22) / Math.max(0.05, cam.zoom)
    );
    handleUpdateRulerSettings((prev) => {
      const active = getActiveRulerInstance(prev);
      if (!active) {
        return {
          ...prev,
          centerX: cam.x,
          centerY: cam.y,
          ellipseRx: !prev.initializedOnCanvas ? targetRadius : prev.ellipseRx,
          ellipseRy: !prev.initializedOnCanvas ? targetRadius : prev.ellipseRy,
          initializedOnCanvas: true,
        };
      }
      const dx = cam.x - active.centerX;
      const dy = cam.y - active.centerY;
      const nextRulers = prev.rulers.map((r) => {
        if (r.id !== active.id) return r;
        return {
          ...r,
          centerX: cam.x,
          centerY: cam.y,
          ellipseRx: !prev.initializedOnCanvas ? targetRadius : r.ellipseRx,
          ellipseRy: !prev.initializedOnCanvas ? targetRadius : r.ellipseRy,
          vp1X: r.type === 4 ? r.vp1X + dx : r.vp1X,
          vp1Y: r.type === 4 ? r.vp1Y + dy : r.vp1Y,
          ...(r.type === 4 &&
          typeof r.vp2X === 'number' &&
          typeof r.vp2Y === 'number'
            ? {vp2X: r.vp2X + dx, vp2Y: r.vp2Y + dy}
            : {}),
        };
      });
      return syncRulerSettingsFromActive({
        ...prev,
        rulers: nextRulers,
        initializedOnCanvas: true,
      });
    });
  }, [handleUpdateRulerSettings]);

  const isStraightLineKeyHeld = useCallback(
    (ev?: {shiftKey?: boolean}): boolean => {
      if (straightLineKeyHeldRef.current) return true;
      const binding = shortcutsRef.current.straightLineHold;
      return binding.code === 'Shift' && Boolean(ev?.shiftKey);
    },
    []
  );

  // Gradient Tool handlers & foreground-color auto-sync for dynamic templates
  const handleUpdateGradientSettings = useCallback(
    (patch: Partial<GradientSettings>) => {
      setGradientSettings((prev) => {
        const next: GradientSettings = {
          ...prev,
          ...patch,
          stops: patch.stops ? sortGradientStops(patch.stops) : prev.stops,
        };
        gradientSettingsRef.current = next;
        saveGradientSettings(next);

        if (activeGradientDraftRef.current) {
          engineRef.current?.updateGradientSession({
            shape: next.shape,
            stops: next.stops,
            opacity: next.opacity,
          });
          setActiveGradientDraft((cur) =>
            cur
              ? {
                  ...cur,
                  shape: next.shape,
                  stops: sortGradientStops(next.stops),
                }
              : null
          );
          requestRender();
        }
        return next;
      });
    },
    [requestRender]
  );

  useEffect(() => {
    const dynId = gradientSettingsRef.current.dynamicTemplateId;
    if (!dynId) return;
    const syncedStops = buildDynamicTemplateStops(dynId, brushSettings.color);
    setGradientSettings((prev) => {
      if (prev.dynamicTemplateId !== dynId) return prev;
      const next: GradientSettings = {...prev, stops: syncedStops};
      gradientSettingsRef.current = next;
      saveGradientSettings(next);
      return next;
    });
    if (activeGradientDraftRef.current) {
      engineRef.current?.updateGradientSession({stops: syncedStops});
      setActiveGradientDraft((cur) =>
        cur ? {...cur, stops: syncedStops} : null
      );
      requestRender();
    }
  }, [brushSettings.color, requestRender]);

  const handleSaveCustomGradientPreset = useCallback(
    (rawName: string) => {
      const current = gradientSettingsRef.current;
      const now = Date.now();
      const presetName =
        rawName.trim().slice(0, 32) ||
        `マイグラデ ${customGradientPresetsRef.current.length + 1}`;
      const newPreset: CustomGradientPreset = {
        id: generateCustomGradientPresetId(),
        name: presetName,
        stops: cloneGradientStops(current.stops),
        defaultShape: current.shape,
        createdAt: now,
        updatedAt: now,
      };
      setCustomGradientPresets((prev) => {
        const next = [newPreset, ...prev].slice(0, MAX_CUSTOM_GRADIENT_PRESETS);
        customGradientPresetsRef.current = next;
        saveCustomGradientPresets(next);
        return next;
      });
      setGradientSettings((prev) => {
        const next: GradientSettings = {
          ...prev,
          activePresetId: newPreset.id,
          dynamicTemplateId: null,
        };
        gradientSettingsRef.current = next;
        saveGradientSettings(next);
        return next;
      });
      showToast(`マイプリセット「${presetName}」を保存しました`);
    },
    [showToast]
  );

  const handleDeleteCustomGradientPreset = useCallback(
    (presetId: string) => {
      const target = customGradientPresetsRef.current.find(
        (p) => p.id === presetId
      );
      setCustomGradientPresets((prev) => {
        const next = prev.filter((p) => p.id !== presetId);
        customGradientPresetsRef.current = next;
        saveCustomGradientPresets(next);
        return next;
      });
      if (gradientSettingsRef.current.activePresetId === presetId) {
        setGradientSettings((prev) => {
          const next = {...prev, activePresetId: null};
          gradientSettingsRef.current = next;
          saveGradientSettings(next);
          return next;
        });
      }
      if (target) {
        showToast(`「${target.name}」を削除しました`);
      }
    },
    [showToast]
  );

  const commitActiveGradientDraft = useCallback(
    (silent = false): boolean => {
      const draft = activeGradientDraftRef.current;
      if (!draft) return false;
      const committed = engineRef.current?.commitGradientSession() ?? false;
      activeGradientDraftRef.current = null;
      setActiveGradientDraft(null);
      requestRender();
      if (committed) {
        for (let i = draft.stops.length - 1; i >= 0; i--) {
          recordRecentColor(draft.stops[i].color);
        }
        if (!silent) {
          showToast('グラデーションを適用しました');
        }
      }
      return committed;
    },
    [recordRecentColor, requestRender, showToast]
  );

  const cancelActiveGradientDraft = useCallback(() => {
    engineRef.current?.cancelGradientSession();
    activeGradientDraftRef.current = null;
    setActiveGradientDraft(null);
    requestRender();
  }, [requestRender]);

  const handleUpdateGradientEndpoints = useCallback(
    (startWorld: Point2D, endWorld: Point2D) => {
      engineRef.current?.updateGradientSession({startWorld, endWorld});
      setActiveGradientDraft((prev) =>
        prev
          ? {
              ...prev,
              startWorld: {...startWorld},
              endWorld: {...endWorld},
            }
          : null
      );
      requestRender();
    },
    [requestRender]
  );

  const handleReverseActiveGradient = useCallback(() => {
    const draft = activeGradientDraftRef.current;
    if (!draft) return;
    const swappedStart = {...draft.endWorld};
    const swappedEnd = {...draft.startWorld};
    engineRef.current?.updateGradientSession({
      startWorld: swappedStart,
      endWorld: swappedEnd,
    });
    setActiveGradientDraft((prev) =>
      prev
        ? {
            ...prev,
            startWorld: swappedStart,
            endWorld: swappedEnd,
          }
        : null
    );
    requestRender();
  }, [requestRender]);

  // Persist active page metadata & thumbnail (debounced)
  const boardSaveTimerRef = useRef<number | null>(null);
  const deferredThumbTimerRef = useRef<number | null>(null);
  const deferredThumbIdleIdRef = useRef<number | null>(null);
  const dirtyBookDefaultsIdRef = useRef<string | null>(null);

  const cancelDeferredThumbnailUpdate = useCallback(() => {
    if (deferredThumbTimerRef.current !== null) {
      window.clearTimeout(deferredThumbTimerRef.current);
      deferredThumbTimerRef.current = null;
    }
    if (deferredThumbIdleIdRef.current !== null) {
      const cancelIdle = (
        window as Window & {cancelIdleCallback?: (id: number) => void}
      ).cancelIdleCallback;
      if (typeof cancelIdle === 'function') {
        cancelIdle(deferredThumbIdleIdRef.current);
      }
      deferredThumbIdleIdRef.current = null;
    }
  }, []);

  const persistBoardMetadata = useCallback(
    (board: BoardRecord, updateThumb = false) => {
      const engine = engineRef.current;
      const adapter = storageAdapterRef.current;
      const book = activeBookRef.current;
      const curPage = activePageRef.current;
      if (!adapter || !book || !curPage || curPage.id !== board.id) return;

      if (updateThumb) {
        cancelDeferredThumbnailUpdate();
      }

      const now = Date.now();
      let nextThumb = curPage.thumbnailDataUrl;
      if (updateThumb && engine) {
        nextThumb = engine.generatePageThumbnail(
          board.layers,
          board.backgroundColor,
          resolveBoardGridSettings(board.grid)
        );
      }
      const nextPage: SketchbookPageRecord = {
        ...curPage,
        layers: board.layers,
        backgroundColor: board.backgroundColor,
        grid: board.grid,
        pageRulers: rulerSettingsToPersistedPageRulers(rulerSettingsRef.current),
        thumbnailDataUrl: nextThumb,
        updatedAt: now,
      };
      if (pageRulerSaveTimerRef.current !== null) {
        window.clearTimeout(pageRulerSaveTimerRef.current);
        pageRulerSaveTimerRef.current = null;
      }
      activePageRef.current = nextPage;
      setActivePage(nextPage);
      void adapter.savePage(nextPage);

      const shouldUpdateCover = Boolean(
        updateThumb && book.pageIds[0] === nextPage.id && nextThumb
      );
      const shouldPersistBookDefaults =
        dirtyBookDefaultsIdRef.current === book.id;

      if (shouldUpdateCover || shouldPersistBookDefaults) {
        const nextBook: SketchbookRecord = {
          ...book,
          ...(shouldUpdateCover && nextThumb
            ? {coverThumbnailUrl: nextThumb}
            : {}),
          updatedAt: now,
        };
        if (shouldPersistBookDefaults) {
          dirtyBookDefaultsIdRef.current = null;
        }
        activeBookRef.current = nextBook;
        setActiveBook(nextBook);
        setSketchbooks((prev) =>
          prev
            .map((b) => (b.id === nextBook.id ? nextBook : b))
            .sort((a, b) => b.updatedAt - a.updatedAt)
        );
        void adapter.saveBook(nextBook);
      }

      if (engine) {
        setMemoryAdvisory(
          computeSketchbookMemoryAdvisory({
            pageWidth: book.pageWidth,
            pageHeight: book.pageHeight,
            layerCount: board.layers.length,
            activeTileCount: engine.getTotalActiveTileCount(),
            isTouchDevice,
          })
        );
      }
    },
    [cancelDeferredThumbnailUpdate, isTouchDevice]
  );

  const scheduleDeferredThumbnailUpdate = useCallback(
    (boardId: string) => {
      cancelDeferredThumbnailUpdate();
      deferredThumbTimerRef.current = window.setTimeout(() => {
        deferredThumbTimerRef.current = null;
        const runUpdate = () => {
          deferredThumbIdleIdRef.current = null;
          const latest = activeBoardRef.current;
          const eng = engineRef.current;
          if (!latest || latest.id !== boardId || !eng) return;
          if (
            interactionRef.current.mode === 'draw' ||
            eng.hasActiveStroke()
          ) {
            scheduleDeferredThumbnailUpdate(boardId);
            return;
          }
          persistBoardMetadata({...latest, camera: cameraRef.current}, true);
        };
        const reqIdle = (
          window as Window & {
            requestIdleCallback?: (
              cb: () => void,
              opts?: {timeout?: number}
            ) => number;
          }
        ).requestIdleCallback;
        if (typeof reqIdle === 'function') {
          deferredThumbIdleIdRef.current = reqIdle(runUpdate, {timeout: 2000});
        } else {
          runUpdate();
        }
      }, 3500);
    },
    [cancelDeferredThumbnailUpdate, persistBoardMetadata]
  );

  const releaseTimelapseCanvas = useCallback((c: HTMLCanvasElement) => {
    c.width = 0;
    c.height = 0;
  }, []);

  const clearTimelapseQueue = useCallback(() => {
    timelapseEpochRef.current += 1;
    timelapseMicrotaskPageIdRef.current = null;
    const queued = timelapseEncodeQueueRef.current.splice(0);
    for (const item of queued) {
      releaseTimelapseCanvas(item.canvas);
    }
  }, [releaseTimelapseCanvas]);

  const drainTimelapseQueue = useCallback((): Promise<void> => {
    if (timelapseDrainPromiseRef.current) {
      return timelapseDrainPromiseRef.current;
    }
    const promise = (async () => {
      try {
        while (timelapseEncodeQueueRef.current.length > 0) {
          const item = timelapseEncodeQueueRef.current.shift();
          if (!item) break;
          const epochAtStart = timelapseEpochRef.current;
          let blob: Blob | null = null;
          try {
            blob = await new Promise<Blob | null>((resolve) => {
              item.canvas.toBlob(
                (result) => resolve(result),
                'image/jpeg',
                TIMELAPSE_JPEG_QUALITY
              );
            });
          } finally {
            releaseTimelapseCanvas(item.canvas);
          }
          if (!blob || blob.size === 0) continue;
          // Drop in-flight frame if queue was explicitly cleared (e.g. "記録をクリア")
          if (timelapseEpochRef.current !== epochAtStart) continue;
          const res = await appendTimelapseFrame(
            item.pageId,
            blob,
            item.width,
            item.height
          );
          if (activePageRef.current?.id === item.pageId) {
            setTimelapseFrameCount(res.count);
            setTimelapseFrameVersion((v) => v + 1);
          }
        }
      } finally {
        timelapseDrainPromiseRef.current = null;
        if (timelapseEncodeQueueRef.current.length > 0) {
          void drainTimelapseQueue();
        }
      }
    })();
    timelapseDrainPromiseRef.current = promise;
    return promise;
  }, [releaseTimelapseCanvas]);

  const enqueueTimelapseSnapshotSync = useCallback(
    (targetPageId: string) => {
      const page = activePageRef.current;
      const board = activeBoardRef.current;
      const engine = engineRef.current;
      if (
        !page ||
        !board ||
        !engine ||
        page.id !== targetPageId ||
        board.id !== targetPageId ||
        !page.timelapseEnabled
      ) {
        return;
      }
      const snap = engine.capturePageSnapshotCanvas(
        board.layers,
        board.backgroundColor,
        resolveBoardGridSettings(board.grid),
        TIMELAPSE_MAX_LONG_SIDE
      );
      if (!snap) return;

      const MAX_ENCODE_QUEUE = 3;
      const queue = timelapseEncodeQueueRef.current;
      if (queue.length >= MAX_ENCODE_QUEUE) {
        // Coalesce only when ultra-fast strokes outpace async JPEG encoding
        const replaced = queue[queue.length - 1];
        if (replaced) {
          releaseTimelapseCanvas(replaced.canvas);
        }
        queue[queue.length - 1] = {
          pageId: targetPageId,
          canvas: snap.canvas,
          width: snap.width,
          height: snap.height,
        };
      } else {
        queue.push({
          pageId: targetPageId,
          canvas: snap.canvas,
          width: snap.width,
          height: snap.height,
        });
      }
      void drainTimelapseQueue();
    },
    [drainTimelapseQueue, releaseTimelapseCanvas]
  );

  const scheduleTimelapseCommitCapture = useCallback(
    (pageId: string) => {
      if (
        !activePageRef.current ||
        activePageRef.current.id !== pageId ||
        !activePageRef.current.timelapseEnabled
      ) {
        return;
      }
      if (timelapseMicrotaskPageIdRef.current === pageId) {
        return;
      }
      timelapseMicrotaskPageIdRef.current = pageId;
      queueMicrotask(() => {
        if (timelapseMicrotaskPageIdRef.current !== pageId) return;
        timelapseMicrotaskPageIdRef.current = null;
        enqueueTimelapseSnapshotSync(pageId);
      });
    },
    [enqueueTimelapseSnapshotSync]
  );

  const flushTimelapseQueue = useCallback(async () => {
    const pendingMicrotaskPageId = timelapseMicrotaskPageIdRef.current;
    if (pendingMicrotaskPageId) {
      timelapseMicrotaskPageIdRef.current = null;
      enqueueTimelapseSnapshotSync(pendingMicrotaskPageId);
    }
    while (
      timelapseDrainPromiseRef.current ||
      timelapseEncodeQueueRef.current.length > 0
    ) {
      await drainTimelapseQueue();
    }
  }, [drainTimelapseQueue, enqueueTimelapseSnapshotSync]);

  const onCanvasCommitHandlerRef = useRef<() => void>(() => {});
  onCanvasCommitHandlerRef.current = () => {
    const current = activeBoardRef.current;
    if (!current) return;
    scheduleTimelapseCommitCapture(current.id);
  };

  const onDirtyChangeHandlerRef = useRef<() => void>(() => {});
  onDirtyChangeHandlerRef.current = () => {
    const current = activeBoardRef.current;
    if (!current) return;
    // Save lightweight metadata immediately; defer heavy full-page thumbnail
    // compositing (especially costly on 350dpi pages) until drawing is idle.
    persistBoardMetadata({...current, camera: cameraRef.current}, false);
    scheduleDeferredThumbnailUpdate(current.id);
  };

  useEffect(() => {
    return () => {
      cancelDeferredThumbnailUpdate();
      clearTimelapseQueue();
    };
  }, [cancelDeferredThumbnailUpdate, clearTimelapseQueue]);

  const scheduleBoardSave = useCallback(
    (board: BoardRecord, updateThumb = false) => {
      if (boardSaveTimerRef.current !== null) {
        window.clearTimeout(boardSaveTimerRef.current);
      }
      boardSaveTimerRef.current = window.setTimeout(() => {
        boardSaveTimerRef.current = null;
        const latest = activeBoardRef.current;
        if (latest && latest.id === board.id) {
          persistBoardMetadata(
            {...latest, camera: cameraRef.current},
            updateThumb
          );
        }
      }, 650);
    },
    [persistBoardMetadata]
  );

  const openSketchbookPage = useCallback(
    async (
      adapter: SketchbookStorageAdapter,
      book: SketchbookRecord,
      targetPageId: string,
      options?: {skipFlushPrevious?: boolean}
    ) => {
      const engine = engineRef.current;
      if (!engine) return;
      isPageTransitioningRef.current = true;
      setIsPageTransitioning(true);
      try {
        if (!options?.skipFlushPrevious) {
          finalizeCanvasInteractionsRef.current?.(true);
          if (transformSessionRef.current) {
            engine.commitSelectionTransform();
            transformSessionRef.current = null;
            setTransformSession(null);
            activeImageSourceRef.current = null;
            setActiveImageSource(null);
            setShowImageTrimModal(false);
          }
          await flushTimelapseQueue();
          transformHistoryRef.current = {undo: [], redo: []};
          setTransformHistoryCounts({undo: 0, redo: 0});
          if (activeBoardRef.current && activePageRef.current) {
            persistBoardMetadata(activeBoardRef.current, true);
          }
          await engine.flushDirtyTiles();
        } else {
          clearTimelapseQueue();
          transformSessionRef.current = null;
          setTransformSession(null);
          transformHistoryRef.current = {undo: [], redo: []};
          setTransformHistoryCounts({undo: 0, redo: 0});
        }

        let page = await adapter.loadPage(book.id, targetPageId);
        if (!page) {
          page = {
            ...createNewSketchbookPage(book),
            id: targetPageId,
          };
          await adapter.savePage(page);
        }

        const pageDims = resolvePageDimensions(book, page);
        engine.setPageBounds({width: pageDims.width, height: pageDims.height});
        engine.setTileStorageBridge({
          loadTiles: (pid) => adapter.loadPageTiles(book.id, pid),
          saveTilesBatch: (toSave, toDelete) =>
            adapter.savePageTilesBatch(book.id, targetPageId, toSave, toDelete),
        });

        const liveVw = Math.max(
          1,
          Math.round(canvasRef.current?.clientWidth || viewportRef.current.vw)
        );
        const liveVh = Math.max(
          1,
          Math.round(canvasRef.current?.clientHeight || viewportRef.current.vh)
        );
        const fitCamera = computeBookFitCamera(book, liveVw, liveVh, page);

        let updatedBook =
          activeBookRef.current &&
          activeBookRef.current.id === book.id &&
          activeBookRef.current.coverThumbnailUrl &&
          activeBookRef.current.coverThumbnailUrl !== book.coverThumbnailUrl
            ? {
                ...book,
                coverThumbnailUrl: activeBookRef.current.coverThumbnailUrl,
              }
            : book;
        if (updatedBook.lastOpenedPageId !== page.id) {
          updatedBook = {
            ...updatedBook,
            lastOpenedPageId: page.id,
            updatedAt: Date.now(),
          };
          await adapter.saveBook(updatedBook);
        }

        const boardView = pageRecordToBoardView(updatedBook, page, fitCamera);
        activeBookRef.current = updatedBook;
        activePageRef.current = page;
        activeBoardRef.current = boardView;
        cameraRef.current = fitCamera;

        setActiveBook(updatedBook);
        setActivePage(page);
        setActiveBoard(boardView);
        setSketchbooks((prev) => {
          const exists = prev.some((b) => b.id === updatedBook.id);
          const list = exists
            ? prev.map((b) => (b.id === updatedBook.id ? updatedBook : b))
            : [updatedBook, ...prev];
          return [...list].sort((a, b) => b.updatedAt - a.updatedAt);
        });
        setCamera(fitCamera);
        const firstLayerId = page.layers[0]?.id ?? 'layer-1';
        activeLayerIdRef.current = firstLayerId;
        setActiveLayerId(firstLayerId);
        setSelectionCustomLayerIds(page.layers.map((l) => l.id));

        // Restore page-specific rulers (Qt .shirobook compatible pageRulers)
        if (pageRulerSaveTimerRef.current !== null) {
          window.clearTimeout(pageRulerSaveTimerRef.current);
          pageRulerSaveTimerRef.current = null;
        }
        const restoredRulers = persistedPageRulersToRulerSettings(
          page.pageRulers,
          pageDims.width,
          pageDims.height,
          {
            angleSnap15: rulerSettingsRef.current.angleSnap15,
            straightLineMode: rulerSettingsRef.current.straightLineMode,
            straightLineAngleSnap15:
              rulerSettingsRef.current.straightLineAngleSnap15,
          }
        );
        rulerSettingsRef.current = restoredRulers;
        setRulerSettings(restoredRulers);

        await engine.loadBoard(page.id);
        setTimelapseFrameCount(0);
        void getTimelapseStats(page.id).then((stats) => {
          if (activePageRef.current?.id === page.id) {
            setTimelapseFrameCount(stats.count);
          }
        });
        setMemoryAdvisory(
          computeSketchbookMemoryAdvisory({
            pageWidth: pageDims.width,
            pageHeight: pageDims.height,
            layerCount: page.layers.length,
            activeTileCount: engine.getTotalActiveTileCount(),
            isTouchDevice,
          })
        );
        requestRender();
      } finally {
        isPageTransitioningRef.current = false;
        setIsPageTransitioning(false);
      }
    },
    [
      clearTimelapseQueue,
      flushTimelapseQueue,
      isTouchDevice,
      persistBoardMetadata,
      requestRender,
    ]
  );

  const handleToggleTimelapseRecording = useCallback(
    async (enabled: boolean) => {
      const adapter = storageAdapterRef.current;
      const curPage = activePageRef.current;
      if (!adapter || !curPage) return;

      const nextPage: SketchbookPageRecord = {
        ...curPage,
        timelapseEnabled: enabled,
        updatedAt: Date.now(),
      };
      activePageRef.current = nextPage;
      setActivePage(nextPage);
      await adapter.savePage(nextPage);

      if (enabled) {
        showToast('このページのタイムラプス記録を ON にしました');
        const stats = await getTimelapseStats(nextPage.id);
        if (activePageRef.current?.id === nextPage.id) {
          setTimelapseFrameCount(stats.count);
          if (stats.count === 0) {
            enqueueTimelapseSnapshotSync(nextPage.id);
            await flushTimelapseQueue();
          }
        }
      } else {
        await flushTimelapseQueue();
        showToast('このページのタイムラプス記録を OFF にしました');
      }
    },
    [enqueueTimelapseSnapshotSync, flushTimelapseQueue, showToast]
  );

  // Initialize Engine once
  if (!engineRef.current) {
    engineRef.current = new InfiniteCanvasEngine({
      historyLimit: historyLimitRef.current,
      onHistoryChange: () => {
        const eng = engineRef.current;
        if (!eng) return;
        setCanUndo(eng.canUndo());
        setCanRedo(eng.canRedo());
        setUndoCount(eng.getUndoCount());
        setRedoCount(eng.getRedoCount());
        setLayerThumbVersion((v) => v + 1);
      },
      onDirtyChange: () => {
        onDirtyChangeHandlerRef.current();
      },
      onCanvasCommit: () => {
        onCanvasCommitHandlerRef.current();
      },
    });
  }

  // Initial load (ShiroBook OS Folder / OPFS / IndexedDB fallback)
  useEffect(() => {
    let mounted = true;
    void (async () => {
      const init = await initializeSketchbookStorage();
      if (!mounted) return;
      storageAdapterRef.current = init.adapter;
      savedOsHandleRef.current = init.savedHandle;
      setStorageStatus(init.status);

      let booksList = await init.adapter.listBooks();
      if (booksList.length === 0) {
        const liveVw = Math.max(
          1,
          Math.round(canvasRef.current?.clientWidth || viewportRef.current.vw)
        );
        const liveVh = Math.max(
          1,
          Math.round(canvasRef.current?.clientHeight || viewportRef.current.vh)
        );
        const deviceSize = computeDevicePageSize(liveVw, liveVh);
        const {book, firstPage} = createNewSketchbook({
          title: 'スケッチブック 1',
          pageWidth: deviceSize.width,
          pageHeight: deviceSize.height,
          sizePreset: 'device',
        });
        await init.adapter.saveBook(book);
        await init.adapter.savePage(firstPage);
        booksList = [book];
      }
      if (!mounted) return;
      setSketchbooks(booksList);

      const meta = await init.adapter.loadWorkspaceMeta();
      const targetBook =
        (meta?.activeBookId
          ? booksList.find((b) => b.id === meta.activeBookId)
          : null) ?? booksList[0];
      const targetPageId = targetBook.pageIds.includes(
        targetBook.lastOpenedPageId
      )
        ? targetBook.lastOpenedPageId
        : targetBook.pageIds[0];

      await openSketchbookPage(init.adapter, targetBook, targetPageId, {
        skipFlushPrevious: true,
      });
    })();

    return () => {
      mounted = false;
    };
  }, [openSketchbookPage]);

  // Viewport resize listener (keeps canvas backing store 1:1 with CSS box across mobile/tablet/desktop)
  useEffect(() => {
    const syncViewportSize = () => {
      const canvasEl = canvasRef.current;
      const nextVw = Math.max(
        1,
        Math.round(canvasEl?.clientWidth || window.innerWidth)
      );
      const nextVh = Math.max(
        1,
        Math.round(canvasEl?.clientHeight || window.innerHeight)
      );
      setViewport((prev) =>
        prev.vw === nextVw && prev.vh === nextVh
          ? prev
          : {vw: nextVw, vh: nextVh}
      );
      requestRender();
    };

    syncViewportSize();
    window.addEventListener('resize', syncViewportSize);
    window.visualViewport?.addEventListener('resize', syncViewportSize);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && canvasRef.current) {
      observer = new ResizeObserver(syncViewportSize);
      observer.observe(canvasRef.current);
    }

    return () => {
      window.removeEventListener('resize', syncViewportSize);
      window.visualViewport?.removeEventListener('resize', syncViewportSize);
      observer?.disconnect();
    };
  }, [requestRender, globalPressure.desynchronizedCanvas]);

  // Flush active strokes and dirty tiles when tab hides or page closes
  useEffect(() => {
    const flushAll = () => {
      finalizeCanvasInteractionsRef.current?.(true);
      void engineRef.current?.flushDirtyTiles();
      const b = activeBoardRef.current;
      if (b) {
        persistBoardMetadata({...b, camera: cameraRef.current}, true);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushAll();
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flushAll);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flushAll);
    };
  }, [persistBoardMetadata]);

  // Synchronous viewport paint helper (shared by rAF loop and low-latency pen input)
  const lastDrawEventTimeStampRef = useRef<number>(-1);
  const lastDrawEventSourceRef = useRef<'down' | 'raw' | 'move'>('down');
  const lastViewportRenderMsRef = useRef<number>(0);
  const lastViewportRenderAtRef = useRef<number>(0);

  const renderViewportNow = useCallback(() => {
    const canvas = canvasRef.current;
    const engine = engineRef.current;
    const board = activeBoardRef.current;
    if (!canvas || !engine || !board) return;
    const book = activeBookRef.current;
    const page = activePageRef.current;
    const tomboOverlay: TomboOverlayConfig | undefined =
      book && page
        ? {
            tombo: resolvePageTombo(book, page),
            dpi: resolveBookDpi(book),
            isSpread: Boolean(page.isSpread),
          }
        : undefined;
    const t0 = performance.now();
    engine.renderToViewport(
      canvas,
      viewportRef.current.vw,
      viewportRef.current.vh,
      cameraRef.current,
      board.layers,
      board.backgroundColor,
      resolveBoardGridSettings(board.grid),
      {
        desynchronized: globalPressureRef.current.desynchronizedCanvas,
        tomboOverlay,
      }
    );
    const t1 = performance.now();
    lastViewportRenderMsRef.current = t1 - t0;
    lastViewportRenderAtRef.current = t1;
    needsRenderRef.current = false;
  }, []);

  /**
   * Schedules or executes viewport repaint after ingesting pointer samples.
   * Pointer input (including pointerrawupdate + getCoalescedEvents) is ALWAYS ingested
   * immediately at full hardware rate, while tablet/touch browsers and high-DPI pages
   * coalesce viewport presentation cleanly to VSync (60/120Hz rAF) to avoid redundant
   * sub-VSync compositing stalls.
   */
  const scheduleDrawViewportRender = useCallback(
    (source: 'down' | 'raw' | 'move') => {
      if (globalPressureRef.current.responsePriority !== 'low-latency') {
        requestRender();
        return;
      }
      // On touch/tablet browsers (iPadOS Safari / Android Chrome), presentation is strictly
      // VSync-bound, so synchronous sub-VSync repaints during pointermove/rawupdate waste GPU
      // budget and starve upcoming pointer events.
      if (isTouchDevice) {
        requestRender();
        return;
      }
      const book = activeBookRef.current;
      const dims = book
        ? resolvePageDimensions(book, activePageRef.current)
        : null;
      const isHighResPage =
        dims !== null && dims.width * dims.height >= 4_500_000;
      const now = performance.now();
      const sinceLastPaint = now - lastViewportRenderAtRef.current;
      if (
        isHighResPage ||
        lastViewportRenderMsRef.current >= 5.0 ||
        (source === 'raw' && sinceLastPaint < 4.5)
      ) {
        requestRender();
        return;
      }
      renderViewportNow();
    },
    [isTouchDevice, renderViewportNow, requestRender]
  );

  // Main 60fps RAF render loop (only paints when dirty)
  useEffect(() => {
    let rafId = 0;
    const loop = () => {
      if (needsRenderRef.current) {
        renderViewportNow();
      }
      rafId = window.requestAnimationFrame(loop);
    };
    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, [renderViewportNow]);

  // Trigger render whenever camera, layers, board background color, grid, or desync mode changes
  useEffect(() => {
    requestRender();
  }, [
    camera,
    activeBoard?.layers,
    activeBoard?.backgroundColor,
    activeBoard?.grid,
    viewport,
    globalPressure.desynchronizedCanvas,
    requestRender,
  ]);

  // Selection & Non-Destructive Transform Helpers
  const applySelectionState = useCallback(
    (region: SelectionRegion | null) => {
      activeSelectionRef.current = region;
      setActiveSelection(region);
      engineRef.current?.setSelectionMask(region);
      if (region) {
        setIsActivelyDrawing(false);
      }
      requestRender();
    },
    [requestRender]
  );

  const clearImageQueue = useCallback(() => {
    imageQueueRef.current = {
      items: [],
      total: 0,
      processed: 0,
      generation: imageQueueRef.current.generation + 1,
    };
  }, []);

  const syncTransformHistoryCounts = useCallback(() => {
    setTransformHistoryCounts({
      undo: transformHistoryRef.current.undo.length,
      redo: transformHistoryRef.current.redo.length,
    });
  }, []);

  const clearTransformHistory = useCallback(() => {
    transformHistoryRef.current = {undo: [], redo: []};
    setTransformHistoryCounts({undo: 0, redo: 0});
  }, []);

  const captureTransformSnapshot = useCallback((): {
    transform: SelectionTransform;
    trimSpec?: ImageTrimSpec;
  } | null => {
    const session = transformSessionRef.current;
    if (!session) return null;
    const src =
      session.mode === 'image' ? activeImageSourceRef.current : null;
    const pc = session.transform.perspectiveCorners;
    return {
      transform: {
        ...session.transform,
        perspectiveCorners: pc
          ? {
              nw: {...pc.nw},
              ne: {...pc.ne},
              se: {...pc.se},
              sw: {...pc.sw},
            }
          : null,
      },
      trimSpec: src ? {...src.trimSpec} : undefined,
    };
  }, []);

  const pushTransformHistory = useCallback(
    (snap: {transform: SelectionTransform; trimSpec?: ImageTrimSpec} | null) => {
      if (!snap) return;
      const stack = transformHistoryRef.current;
      const pc = snap.transform.perspectiveCorners;
      stack.undo.push({
        transform: {
          ...snap.transform,
          perspectiveCorners: pc
            ? {
                nw: {...pc.nw},
                ne: {...pc.ne},
                se: {...pc.se},
                sw: {...pc.sw},
              }
            : null,
        },
        trimSpec: snap.trimSpec ? {...snap.trimSpec} : undefined,
      });
      if (stack.undo.length > 50) {
        stack.undo.splice(0, stack.undo.length - 50);
      }
      stack.redo = [];
      syncTransformHistoryCounts();
    },
    [syncTransformHistoryCounts]
  );

  const applyTransformHistorySnapshot = useCallback(
    (snap: {transform: SelectionTransform; trimSpec?: ImageTrimSpec}) => {
      const session = transformSessionRef.current;
      const engine = engineRef.current;
      if (!session || !engine) return;

      if (
        session.mode === 'image' &&
        snap.trimSpec &&
        activeImageSourceRef.current
      ) {
        const src = activeImageSourceRef.current;
        const curSpec = src.trimSpec;
        const targetSpec = snap.trimSpec;
        const trimChanged =
          curSpec.shape !== targetSpec.shape ||
          Math.abs(curSpec.x - targetSpec.x) > 1e-5 ||
          Math.abs(curSpec.y - targetSpec.y) > 1e-5 ||
          Math.abs(curSpec.w - targetSpec.w) > 1e-5 ||
          Math.abs(curSpec.h - targetSpec.h) > 1e-5;

        if (trimChanged) {
          const trimmedCanvas = renderTrimmedImageCanvas(
            src.originalCanvas,
            targetSpec
          );
          const prevCenterOffsetLocal: Point2D = {
            x: (curSpec.x + curSpec.w * 0.5 - 0.5) * src.originalWorldWidth,
            y: (curSpec.y + curSpec.h * 0.5 - 0.5) * src.originalWorldHeight,
          };
          const nextCenterOffsetLocal: Point2D = {
            x:
              (targetSpec.x + targetSpec.w * 0.5 - 0.5) *
              src.originalWorldWidth,
            y:
              (targetSpec.y + targetSpec.h * 0.5 - 0.5) *
              src.originalWorldHeight,
          };
          const nextWorldWidth = Math.max(
            4,
            src.originalWorldWidth * targetSpec.w
          );
          const nextWorldHeight = Math.max(
            4,
            src.originalWorldHeight * targetSpec.h
          );

          const updated = engine.replaceImageInsertSource(
            trimmedCanvas,
            nextWorldWidth,
            nextWorldHeight,
            prevCenterOffsetLocal,
            nextCenterOffsetLocal,
            targetSpec.shape
          );
          if (updated) {
            const exactTransform: SelectionTransform = {...snap.transform};
            engine.updateSelectionTransform(exactTransform);

            const nextSource = {
              ...src,
              trimSpec: {...targetSpec},
            };
            activeImageSourceRef.current = nextSource;
            setActiveImageSource(nextSource);

            activeSelectionRef.current = updated.baseRegion;
            setActiveSelection(updated.baseRegion);

            const nextSession: ActiveTransformSession = {
              ...session,
              targetLayerIds: updated.layerIds,
              sourceBounds: updated.sourceBounds,
              originCenter: updated.originCenter,
              transform: exactTransform,
            };
            transformSessionRef.current = nextSession;
            setTransformSession(nextSession);
            requestRender();
            return;
          }
        }
      }

      const exactTransform: SelectionTransform = {...snap.transform};
      const nextSession: ActiveTransformSession = {
        ...session,
        transform: exactTransform,
      };
      transformSessionRef.current = nextSession;
      setTransformSession(nextSession);
      engine.updateSelectionTransform(exactTransform);
      requestRender();
    },
    [requestRender]
  );

  const commitActiveTransform = useCallback(
    (silent = false): SelectionRegion | null => {
      const currentSession = transformSessionRef.current;
      if (!currentSession) return activeSelectionRef.current;
      const targetCount = currentSession.targetLayerIds.length;
      const shouldAdvanceQueue =
        !silent &&
        currentSession.mode === 'image' &&
        imageQueueRef.current.items.length > 0;
      if (silent && currentSession.mode === 'image') {
        clearImageQueue();
      }
      const committed = engineRef.current?.commitSelectionTransform() ?? null;
      transformSessionRef.current = null;
      setTransformSession(null);
      clearTransformHistory();
      setActiveTransformHandle(null);
      activeImageSourceRef.current = null;
      setActiveImageSource(null);
      setShowImageTrimModal(false);
      applySelectionState(committed);
      requestRender();
      if (!silent) {
        if (currentSession.mode === 'image') {
          if (!shouldAdvanceQueue) {
            const destLayer = activeBoardRef.current?.layers.find(
              (l) => l.id === currentSession.targetLayerIds[0]
            );
            showToast(
              `${destLayer?.name ?? '指定レイヤー'}へ画像を確定しました`
            );
          }
        } else if (currentSession.mode === 'paste') {
          const destLayer = activeBoardRef.current?.layers.find(
            (l) => l.id === currentSession.targetLayerIds[0]
          );
          showToast(
            `${destLayer?.name ?? '指定レイヤー'}へ貼り付けを確定しました`
          );
        } else if (targetCount > 1) {
          showToast(`${targetCount}枚のレイヤーに変形を反映しました`);
        }
      }
      if (shouldAdvanceQueue) {
        void startNextQueuedImageRef.current(imageQueueRef.current.generation);
      }
      return committed;
    },
    [
      applySelectionState,
      clearImageQueue,
      clearTransformHistory,
      requestRender,
      showToast,
    ]
  );

  const cancelActiveTransform = useCallback(() => {
    const currentSession = transformSessionRef.current;
    if (!currentSession) return;
    const hasQueuedImages =
      currentSession.mode === 'image' && imageQueueRef.current.items.length > 0;
    const restored = engineRef.current?.cancelSelectionTransform() ?? null;
    transformSessionRef.current = null;
    setTransformSession(null);
    clearTransformHistory();
    setActiveTransformHandle(null);
    activeImageSourceRef.current = null;
    setActiveImageSource(null);
    setShowImageTrimModal(false);
    applySelectionState(restored);
    requestRender();
    if (hasQueuedImages) {
      void startNextQueuedImageRef.current(imageQueueRef.current.generation);
    }
  }, [applySelectionState, clearTransformHistory, requestRender]);

  const clearActiveSelection = useCallback(() => {
    clearImageQueue();
    if (transformSessionRef.current) {
      commitActiveTransform(true);
    }
    setSelectionDraftScreenPoints(null);
    applySelectionState(null);
  }, [applySelectionState, clearImageQueue, commitActiveTransform]);

  // Hydrate & sync shared clipboard across boards, books, modes, reloads, and sibling tabs
  useEffect(() => {
    let cancelled = false;

    const syncFromSharedStore = async (allowClear = false) => {
      const latest = await loadSharedClipboard();
      if (cancelled) return;
      if (!latest) {
        if (allowClear && clipboardRef.current) {
          clipboardRef.current = null;
          setClipboard(null);
          pasteTargetManuallySetRef.current = false;
        }
        return;
      }
      const current = clipboardRef.current;
      if (!current || latest.copiedAt > current.copiedAt) {
        clipboardRef.current = latest;
        setClipboard(latest);
      }
    };

    void syncFromSharedStore(false);

    const unsubscribe = subscribeSharedClipboard((event) => {
      if (event.type === 'cleared') {
        clipboardRef.current = null;
        setClipboard(null);
        pasteTargetManuallySetRef.current = false;
      } else if (event.type === 'updated') {
        if (event.copiedAt > (clipboardRef.current?.copiedAt ?? 0)) {
          void syncFromSharedStore(false);
        }
      }
    });

    const onWindowFocus = () => {
      void syncFromSharedStore(true);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void syncFromSharedStore(true);
      }
    };
    window.addEventListener('focus', onWindowFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      cancelled = true;
      unsubscribe();
      window.removeEventListener('focus', onWindowFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, []);

  // Keep engine alphaLock metadata synchronized whenever board layers change
  useEffect(() => {
    if (!activeBoard) return;
    engineRef.current?.syncLayerMetadata(activeBoard.layers);
  }, [activeBoard?.layers]);

  // Keep paste destination layer aligned with the newly active board/page
  useEffect(() => {
    if (!activeBoard) return;
    pasteTargetManuallySetRef.current = false;
    const activeLayerObj = activeBoard.layers.find(
      (l) => l.id === activeLayerIdRef.current
    );
    const fallback =
      (activeLayerObj && isLayerEditable(activeLayerObj, activeBoard.layers)
        ? activeLayerObj
        : activeBoard.layers.find((l) =>
            isLayerEditable(l, activeBoard.layers)
          )) ?? activeBoard.layers[0];
    if (fallback) {
      pasteTargetLayerIdRef.current = fallback.id;
      setPasteTargetLayerId(fallback.id);
    }
  }, [activeBoard?.id]);

  // Keep multi-selection normalized whenever activeBoard or activeLayerId changes (page switch, Undo/Redo, add/delete)
  useEffect(() => {
    if (!activeBoard) return;
    const validIds = new Set(activeBoard.layers.map((l) => l.id));
    setSelectedLayerIds((prev) => {
      const filtered = prev.filter((id) => validIds.has(id));
      if (filtered.length === 0 || !filtered.includes(activeLayerId)) {
        const next = validIds.has(activeLayerId)
          ? [activeLayerId]
          : activeBoard.layers[0]
            ? [activeBoard.layers[0].id]
            : [];
        selectedLayerIdsRef.current = next;
        selectionAnchorLayerIdRef.current = next[0] ?? null;
        return next;
      }
      if (filtered.length !== prev.length) {
        selectedLayerIdsRef.current = filtered;
        return filtered;
      }
      return prev;
    });
  }, [activeBoard?.id, activeBoard?.layers, activeLayerId]);

  const handleSelectLayer = useCallback(
    (
      id: LayerId,
      mode: 'single' | 'toggle' | 'range' = 'single',
      orderedDisplayIds?: readonly LayerId[]
    ) => {
      const board = activeBoardRef.current;
      const layers = board?.layers ?? [];
      if (!layers.some((l) => l.id === id)) return;

      const curSelected = selectedLayerIdsRef.current.filter((sid) =>
        layers.some((l) => l.id === sid)
      );

      let nextSelected: LayerId[];
      let nextActive: LayerId = id;

      if (mode === 'toggle') {
        if (curSelected.includes(id)) {
          if (curSelected.length <= 1) {
            nextSelected = [id];
            nextActive = id;
          } else {
            nextSelected = curSelected.filter((sid) => sid !== id);
            nextActive =
              activeLayerIdRef.current === id
                ? nextSelected[nextSelected.length - 1]
                : activeLayerIdRef.current;
          }
        } else {
          nextSelected = [...curSelected, id];
          nextActive = id;
          selectionAnchorLayerIdRef.current = id;
        }
      } else if (mode === 'range') {
        const displayOrder =
          orderedDisplayIds && orderedDisplayIds.length > 0
            ? orderedDisplayIds
            : [...layers].reverse().map((l) => l.id);
        const anchorId =
          selectionAnchorLayerIdRef.current &&
          displayOrder.includes(selectionAnchorLayerIdRef.current)
            ? selectionAnchorLayerIdRef.current
            : activeLayerIdRef.current;
        const aIdx = displayOrder.indexOf(anchorId);
        const bIdx = displayOrder.indexOf(id);
        if (aIdx >= 0 && bIdx >= 0) {
          const lo = Math.min(aIdx, bIdx);
          const hi = Math.max(aIdx, bIdx);
          nextSelected = displayOrder.slice(lo, hi + 1);
        } else {
          nextSelected = [id];
        }
        nextActive = id;
      } else {
        nextSelected = [id];
        nextActive = id;
        selectionAnchorLayerIdRef.current = id;
      }

      if (nextActive !== activeLayerIdRef.current) {
        if (transformSessionRef.current) {
          commitActiveTransform(true);
        }
        if (activeGradientDraftRef.current) {
          commitActiveGradientDraft(true);
        }
      }
      selectedLayerIdsRef.current = nextSelected;
      setSelectedLayerIds(nextSelected);
      activeLayerIdRef.current = nextActive;
      setActiveLayerId(nextActive);
      if (!pasteTargetManuallySetRef.current) {
        const layerObj = layers.find((l) => l.id === nextActive);
        if (layerObj && isLayerEditable(layerObj, layers)) {
          pasteTargetLayerIdRef.current = nextActive;
          setPasteTargetLayerId(nextActive);
        }
      }
    },
    [commitActiveGradientDraft, commitActiveTransform]
  );

  const handleChangePasteTargetLayer = useCallback((id: LayerId) => {
    pasteTargetManuallySetRef.current = true;
    pasteTargetLayerIdRef.current = id;
    setPasteTargetLayerId(id);
  }, []);

  const handleClearClipboard = useCallback(() => {
    clipboardRef.current = null;
    setClipboard(null);
    pasteTargetManuallySetRef.current = false;
    void clearSharedClipboard();
  }, []);

  const handleChangeSelectionLayerScope = useCallback(
    (scope: SelectionLayerScope) => {
      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }
      setSelectionLayerScope(scope);
      if (scope === 'custom') {
        const board = activeBoardRef.current;
        if (board) {
          const editable = resolveSelectionTargetLayerIds(
            board.layers,
            activeLayerIdRef.current,
            'custom',
            selectionCustomLayerIdsRef.current
          );
          if (editable.length === 0) {
            const visibleUnlocked = resolveSelectionTargetLayerIds(
              board.layers,
              activeLayerIdRef.current,
              'visible',
              selectionCustomLayerIdsRef.current
            );
            if (visibleUnlocked.length > 0) {
              setSelectionCustomLayerIds(visibleUnlocked);
            }
          }
        }
      }
    },
    [commitActiveTransform]
  );

  const handleToggleSelectionCustomLayer = useCallback(
    (id: LayerId) => {
      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }
      setSelectionCustomLayerIds((prev) =>
        prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
      );
    },
    [commitActiveTransform]
  );

  // Settings & Custom Brush Migration Export / Import (.shiroboard compatible + .shirobrush)
  const triggerBlobDownload = useCallback((blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }, []);

  const handleExportSettingsBackup = useCallback(async () => {
    setIsExportingBackup(true);
    try {
      const [allCustomBrushes, allCustomBrushFolders] = await Promise.all([
        listCustomBrushes(),
        listCustomBrushFolders(),
      ]);
      const settings: BackupAppSettings = {
        shortcuts: shortcutsRef.current,
        dockPosition: dockPositionRef.current,
        stylusOnlyMode: stylusOnlyModeRef.current,
        globalPressure: globalPressureRef.current,
        toolBrushProfiles: toolProfilesRef.current,
        historyLimit: historyLimitRef.current,
        customGradients: customGradientPresetsRef.current,
      };
      const blob = packSettingsBackupArchive({
        settings,
        customBrushes: allCustomBrushes,
        customBrushFolders: allCustomBrushFolders,
      });
      triggerBlobDownload(blob, buildSettingsBackupFilename());
      const brushSuffix =
        allCustomBrushes.length > 0
          ? `カスタムブラシ ${allCustomBrushes.length} 本と`
          : '';
      showToast(
        `${brushSuffix}設定を書き出しました（${formatByteSize(blob.size)}）`
      );
    } catch {
      showToast('設定・ブラシの書き出しに失敗しました');
    } finally {
      setIsExportingBackup(false);
    }
  }, [showToast, triggerBlobDownload]);

  const handleImportShirobrushFile = useCallback(
    async (file: File) => {
      const parsed = await parseExternalBrushFile(file);
      if (parsed.candidates.length === 0) {
        throw new Error('取り込めるカスタムブラシが見つかりませんでした');
      }

      const remainingSlots = Math.max(
        0,
        MAX_CUSTOM_BRUSHES - customBrushesRef.current.length
      );
      if (remainingSlots === 0) {
        throw new Error(
          `カスタムブラシの上限（${MAX_CUSTOM_BRUSHES}本）に達しています`
        );
      }

      const folderIdMap = new Map<string, string>();
      const foldersToCreate: CustomBrushFolder[] = [];
      if (parsed.importedFolders && parsed.importedFolders.length > 0) {
        const existingFolders = [...customBrushFoldersRef.current];
        let maxOrder = existingFolders.reduce(
          (max, f) => Math.max(max, f.sortOrder),
          0
        );
        for (const importedFolder of parsed.importedFolders) {
          const matchByIdOrName = existingFolders.find(
            (f) => f.id === importedFolder.id || f.name === importedFolder.name
          );
          if (matchByIdOrName) {
            folderIdMap.set(importedFolder.id, matchByIdOrName.id);
          } else {
            maxOrder += 1;
            const created = createNewCustomBrushFolder(
              importedFolder.name,
              maxOrder
            );
            existingFolders.push(created);
            foldersToCreate.push(created);
            folderIdMap.set(importedFolder.id, created.id);
          }
        }
      }

      if (foldersToCreate.length > 0) {
        await saveCustomBrushFoldersBatch(foldersToCreate);
        setCustomBrushFolders((prev) => {
          const map = new Map<string, CustomBrushFolder>();
          for (const f of prev) map.set(f.id, f);
          for (const f of foldersToCreate) map.set(f.id, f);
          return Array.from(map.values()).sort(
            (a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt
          );
        });
      }

      const targets = parsed.candidates.slice(0, remainingSlots);
      const baseSortOrder =
        customBrushesRef.current.reduce(
          (max, b) => Math.max(max, b.sortOrder),
          0
        ) + 1;

      const records: CustomBrushRecord[] = [];
      for (let i = 0; i < targets.length; i++) {
        const cand = targets[i];
        const rawFolderId = cand.brush.folderId ?? null;
        const resolvedFolderId = rawFolderId
          ? folderIdMap.get(rawFolderId) ?? null
          : null;
        const finalized = await finalizeImportCandidate(
          cand,
          baseSortOrder + i,
          resolvedFolderId
        );
        const assets: CustomBrushRuntimeAssets = {
          tipCanvas: finalized.tipCanvas,
          grainCanvas: finalized.grainCanvas,
        };
        const recordWithPreview = finalized.record.previewDataUrl
          ? finalized.record
          : {
              ...finalized.record,
              previewDataUrl: renderCustomBrushStrokePreviewDataUrl(
                finalized.record,
                assets
              ),
            };
        brushAssetCacheRef.current.setDirect(
          recordWithPreview.id,
          recordWithPreview.tipBlob,
          recordWithPreview.grainBlob,
          assets
        );
        engineRef.current?.invalidateCustomBrushCache(recordWithPreview.id);
        records.push(recordWithPreview);
      }

      await saveCustomBrushesBatch(records);
      setCustomBrushes((prev) => {
        const merged = [...prev, ...records];
        merged.sort(
          (a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt
        );
        return merged;
      });

      const folderSuffix =
        foldersToCreate.length > 0
          ? `（フォルダ ${foldersToCreate.length} 件を作成）`
          : '';
      showToast(
        `${records.length} 本のカスタムブラシを取り込みました${folderSuffix}`
      );
    },
    [showToast]
  );

  const handleConfirmImportMigration = useCallback(
    async (
      file: File,
      preview: BackupPreview,
      selection: SettingsMigrationSelection
    ) => {
      const importedSummary: string[] = [];

      if (
        selection.importBrushes &&
        (preview.customBrushCount > 0 ||
          preview.customBrushFolderCount > 0 ||
          selection.brushMode === 'replace')
      ) {
        const {
          customBrushes: importedCustomBrushes,
          customBrushFolders: importedCustomBrushFolders,
        } = prepareBrushImportRecords(file, preview, selection.brushMode);

        await importCustomBrushFoldersToDb(
          importedCustomBrushFolders,
          selection.brushMode
        );
        await importCustomBrushesToDb(
          importedCustomBrushes,
          selection.brushMode
        );

        const [refreshedBrushes, refreshedFolders] = await Promise.all([
          listCustomBrushes(),
          listCustomBrushFolders(),
        ]);
        brushAssetCacheRef.current.clear();
        setCustomBrushFolders(refreshedFolders);

        const hydrated = await Promise.all(
          refreshedBrushes.map(async (brush) => {
            const assets = await brushAssetCacheRef.current.ensureLoaded(brush);
            if (!brush.previewDataUrl) {
              return {
                ...brush,
                previewDataUrl: renderCustomBrushStrokePreviewDataUrl(
                  brush,
                  assets
                ),
              };
            }
            return brush;
          })
        );
        setCustomBrushes(hydrated);

        if (
          activeCustomBrushIdRef.current &&
          !hydrated.some((b) => b.id === activeCustomBrushIdRef.current)
        ) {
          activeCustomBrushIdRef.current = null;
          setActiveCustomBrushId(null);
        }
        if (
          lastCreativeCustomBrushIdRef.current &&
          !hydrated.some(
            (b) =>
              b.id === lastCreativeCustomBrushIdRef.current &&
              b.engineKind !== 'eraser'
          )
        ) {
          lastCreativeCustomBrushIdRef.current = null;
          setLastCreativeCustomBrushId(null);
          lastCreativeWasCustomRef.current = false;
          setLastCreativeWasCustom(false);
          penShortcutPrefersCustomRef.current = false;
        }
        if (
          lastEraserCustomBrushIdRef.current &&
          !hydrated.some(
            (b) =>
              b.id === lastEraserCustomBrushIdRef.current &&
              b.engineKind === 'eraser'
          )
        ) {
          lastEraserCustomBrushIdRef.current = null;
          setLastEraserCustomBrushId(null);
          lastEraserWasCustomRef.current = false;
          setLastEraserWasCustom(false);
        }

        importedSummary.push(`ブラシ ${importedCustomBrushes.length} 本`);
      }

      if (preview.settings) {
        const s = preview.settings;

        if (selection.shortcuts) {
          setShortcuts(s.shortcuts);
          saveShortcuts(s.shortcuts);
          importedSummary.push('ショートカット');
        }

        if (selection.dockPosition) {
          setDockPosition(s.dockPosition);
          try {
            window.localStorage.setItem(DOCK_POS_STORAGE_KEY, s.dockPosition);
          } catch {
            // ignore storage errors
          }
          importedSummary.push('ドック位置');
        }

        if (selection.stylusOnlyMode) {
          setStylusOnlyMode(s.stylusOnlyMode);
          try {
            window.localStorage.setItem(
              STYLUS_ONLY_STORAGE_KEY,
              String(s.stylusOnlyMode)
            );
          } catch {
            // ignore storage errors
          }
          importedSummary.push('ペン専用モード');
        }

        if (selection.globalPressure && s.globalPressure) {
          setGlobalPressure(s.globalPressure);
          globalPressureRef.current = s.globalPressure;
          saveGlobalPressureToStorage(s.globalPressure);
          importedSummary.push('筆圧カーブ');
        }

        if (selection.historyLimit && s.historyLimit !== undefined) {
          const importedLimit = normalizeHistoryLimit(s.historyLimit);
          historyLimitRef.current = importedLimit;
          setHistoryLimit(importedLimit);
          saveHistoryLimitToStorage(importedLimit);
          engineRef.current?.setHistoryLimit(importedLimit);
          importedSummary.push('履歴上限');
        }

        if (selection.toolBrushProfiles && s.toolBrushProfiles) {
          toolProfilesRef.current = s.toolBrushProfiles;
          saveToolProfilesToStorage(s.toolBrushProfiles);
          const curKey = getBrushProfileKey(
            activeToolRef.current,
            brushSettingsRef.current.penVariant
          );
          if (curKey) {
            const prof = s.toolBrushProfiles[curKey];
            setBrushSettings((prev) => ({
              ...prev,
              ...prof,
            }));
          }
          importedSummary.push('ツールプロファイル');
        }

        if (
          selection.customGradients &&
          s.customGradients &&
          s.customGradients.length > 0
        ) {
          const importedGrads = s.customGradients;
          setCustomGradientPresets((prev) => {
            const next = [
              ...importedGrads.filter(
                (g) => !prev.some((existing) => existing.id === g.id)
              ),
              ...prev,
            ].slice(0, MAX_CUSTOM_GRADIENT_PRESETS);
            customGradientPresetsRef.current = next;
            saveCustomGradientPresets(next);
            return next;
          });
          importedSummary.push(
            `グラデーション ${importedGrads.length} 件`
          );
        }
      }

      if (importedSummary.length > 0) {
        showToast(`${importedSummary.join('・')}を復元しました`);
      }
    },
    [showToast]
  );

  // Load saved custom brushes & folders from IndexedDB on startup & preload runtime canvases
  useEffect(() => {
    let cancelled = false;
    void Promise.all([listCustomBrushes(), listCustomBrushFolders()]).then(
      async ([loaded, loadedFolders]) => {
        if (cancelled) return;
        setCustomBrushFolders(loadedFolders);
        const hydrated = await Promise.all(
          loaded.map(async (brush) => {
            const assets = await brushAssetCacheRef.current.ensureLoaded(brush);
            if (!brush.previewDataUrl) {
              return {
                ...brush,
                previewDataUrl: renderCustomBrushStrokePreviewDataUrl(
                  brush,
                  assets
                ),
              };
            }
            return brush;
          })
        );
        if (!cancelled) {
          setCustomBrushes(hydrated);
        }
      }
    );
    return () => {
      cancelled = true;
    };
  }, []);

  // Dynamic layer mutations (1 to MAX_LAYERS)
  const updateActiveBoardLayers = useCallback(
    (
      updater: (layer: LayerConfig) => LayerConfig,
      options?: {invalidateComposite?: boolean}
    ) => {
      setActiveBoard((prev) => {
        if (!prev) return prev;
        const nextLayers = prev.layers.map(updater);
        const updated = {...prev, layers: nextLayers, updatedAt: Date.now()};
        activeBoardRef.current = updated;
        engineRef.current?.syncLayerMetadata(nextLayers);
        if (options?.invalidateComposite !== false) {
          engineRef.current?.invalidateCompositeCache();
        }
        scheduleBoardSave(updated, true);
        return updated;
      });
      requestRender();
    },
    [requestRender, scheduleBoardSave]
  );

  const handleAddLayer = useCallback(() => {
    const board = activeBoardRef.current;
    if (!board) return;
    if (board.layers.length >= effectiveMaxLayers) {
      showToast(`レイヤーは最大 ${effectiveMaxLayers} 枚まで追加できます`);
      return;
    }
    if (transformSessionRef.current) {
      commitActiveTransform(true);
    }
    const beforeSnapshot: LayerStructureSnapshot = {
      layers: board.layers.map((l) => ({...l})),
      activeLayerId: activeLayerIdRef.current,
    };
    const activeIdx = board.layers.findIndex(
      (l) => l.id === activeLayerIdRef.current
    );
    const activeLayer = activeIdx >= 0 ? board.layers[activeIdx] : null;
    const targetParentId = activeLayer?.isFolder
      ? activeLayer.id
      : (activeLayer?.parentFolderId ?? '');
    const newLayer = createNextLayer(board.layers, targetParentId);

    let draftLayers: LayerConfig[];
    if (activeLayer?.isFolder && activeIdx >= 0) {
      // Insert as topmost child inside the selected folder and auto-expand it
      const expandedLayers = board.layers.map((l, idx) =>
        idx === activeIdx ? {...l, folderExpanded: true} : l
      );
      draftLayers = [
        ...expandedLayers.slice(0, activeIdx),
        newLayer,
        ...expandedLayers.slice(activeIdx),
      ];
    } else {
      const insertAt = activeIdx >= 0 ? activeIdx + 1 : board.layers.length;
      draftLayers = [
        ...board.layers.slice(0, insertAt),
        newLayer,
        ...board.layers.slice(insertAt),
      ];
    }
    const nextLayers = canonicalizeLayerTreeOrder(draftLayers);
    const afterSnapshot: LayerStructureSnapshot = {
      layers: nextLayers.map((l) => ({...l})),
      activeLayerId: newLayer.id,
    };
    engineRef.current?.recordLayerStructureChange(
      beforeSnapshot,
      afterSnapshot
    );
    engineRef.current?.syncLayerMetadata(nextLayers);
    engineRef.current?.invalidateCompositeCache();

    const updated: BoardRecord = {
      ...board,
      layers: nextLayers,
      updatedAt: Date.now(),
    };
    activeBoardRef.current = updated;
    setActiveBoard(updated);
    scheduleBoardSave(updated, true);

    activeLayerIdRef.current = newLayer.id;
    setActiveLayerId(newLayer.id);
    if (!pasteTargetManuallySetRef.current) {
      pasteTargetLayerIdRef.current = newLayer.id;
      setPasteTargetLayerId(newLayer.id);
    }
    setSelectionCustomLayerIds((prev) =>
      prev.includes(newLayer.id) ? prev : [...prev, newLayer.id]
    );
    if (activeBookRef.current && engineRef.current) {
      setMemoryAdvisory(
        computeSketchbookMemoryAdvisory({
          pageWidth: activeBookRef.current.pageWidth,
          pageHeight: activeBookRef.current.pageHeight,
          layerCount: nextLayers.length,
          activeTileCount: engineRef.current.getTotalActiveTileCount(),
          isTouchDevice,
        })
      );
    }
    requestRender();
    showToast(`${newLayer.name} を追加しました`);
  }, [
    commitActiveTransform,
    effectiveMaxLayers,
    isTouchDevice,
    requestRender,
    scheduleBoardSave,
    showToast,
  ]);

  const handleAddFolder = useCallback(() => {
    const board = activeBoardRef.current;
    if (!board) return;
    if (board.layers.length >= effectiveMaxLayers) {
      showToast(`レイヤー・フォルダは最大 ${effectiveMaxLayers} 個まで追加できます`);
      return;
    }
    if (transformSessionRef.current) {
      commitActiveTransform(true);
    }
    const beforeSnapshot: LayerStructureSnapshot = {
      layers: board.layers.map((l) => ({...l})),
      activeLayerId: activeLayerIdRef.current,
    };

    const curSelected = selectedLayerIdsRef.current.filter((sid) =>
      board.layers.some((l) => l.id === sid)
    );
    const isMultiGroup = curSelected.length > 1;
    let newFolder: LayerConfig;
    let nextLayers: LayerConfig[];

    if (isMultiGroup) {
      const grouped = groupSelectedLayersIntoNewFolder(
        board.layers,
        curSelected
      );
      if (!grouped) return;
      newFolder = grouped.folder;
      nextLayers = grouped.layers;
    } else {
      const activeIdx = board.layers.findIndex(
        (l) => l.id === activeLayerIdRef.current
      );
      const activeLayer = activeIdx >= 0 ? board.layers[activeIdx] : null;
      const targetParentId = activeLayer?.isFolder
        ? activeLayer.id
        : (activeLayer?.parentFolderId ?? '');
      newFolder = createNextFolder(board.layers, targetParentId);

      let draftLayers: LayerConfig[];
      if (activeLayer?.isFolder && activeIdx >= 0) {
        const expandedLayers = board.layers.map((l, idx) =>
          idx === activeIdx ? {...l, folderExpanded: true} : l
        );
        draftLayers = [
          ...expandedLayers.slice(0, activeIdx),
          newFolder,
          ...expandedLayers.slice(activeIdx),
        ];
      } else {
        const insertAt = activeIdx >= 0 ? activeIdx + 1 : board.layers.length;
        draftLayers = [
          ...board.layers.slice(0, insertAt),
          newFolder,
          ...board.layers.slice(insertAt),
        ];
      }
      nextLayers = canonicalizeLayerTreeOrder(draftLayers);
    }

    const afterSnapshot: LayerStructureSnapshot = {
      layers: nextLayers.map((l) => ({...l})),
      activeLayerId: newFolder.id,
    };
    engineRef.current?.recordLayerStructureChange(
      beforeSnapshot,
      afterSnapshot
    );
    engineRef.current?.syncLayerMetadata(nextLayers);
    engineRef.current?.invalidateCompositeCache();

    const updated: BoardRecord = {
      ...board,
      layers: nextLayers,
      updatedAt: Date.now(),
    };
    activeBoardRef.current = updated;
    setActiveBoard(updated);
    scheduleBoardSave(updated, true);

    activeLayerIdRef.current = newFolder.id;
    setActiveLayerId(newFolder.id);
    selectedLayerIdsRef.current = [newFolder.id];
    setSelectedLayerIds([newFolder.id]);
    selectionAnchorLayerIdRef.current = newFolder.id;

    if (activeBookRef.current && engineRef.current) {
      setMemoryAdvisory(
        computeSketchbookMemoryAdvisory({
          pageWidth: activeBookRef.current.pageWidth,
          pageHeight: activeBookRef.current.pageHeight,
          layerCount: nextLayers.length,
          activeTileCount: engineRef.current.getTotalActiveTileCount(),
          isTouchDevice,
        })
      );
    }
    requestRender();
    showToast(
      isMultiGroup
        ? `選択中の${curSelected.length}件を「${newFolder.name}」にまとめました`
        : `${newFolder.name} を作成しました`
    );
  }, [
    commitActiveTransform,
    effectiveMaxLayers,
    isTouchDevice,
    requestRender,
    scheduleBoardSave,
    showToast,
  ]);

  /**
   * Auto-creates a new normal raster layer as the topmost child inside `folderId`
   * (expanding the folder if collapsed) so image paste / image insert onto a selected
   * folder succeeds smoothly without allowing direct brush drawing on folders.
   */
  const createAutoChildLayerInFolder = useCallback(
    (folderId: LayerId): LayerConfig | null => {
      const board = activeBoardRef.current;
      if (!board) return null;
      const folderIdx = board.layers.findIndex((l) => l.id === folderId);
      if (folderIdx < 0) return null;
      const folder = board.layers[folderIdx];
      if (!folder.isFolder) return null;
      if (!isLayerEffectivelyVisible(folder, board.layers)) {
        showToast(`${folder.name} は非表示です（表示ONで追加できます）`);
        return null;
      }
      if (isLayerEffectivelyLocked(folder, board.layers)) {
        showToast(`${folder.name} はロック中です（ロック解除で追加できます）`);
        return null;
      }
      if (board.layers.length >= effectiveMaxLayers) {
        showToast(
          `レイヤーは最大 ${effectiveMaxLayers} 枚までのためフォルダ内に自動作成できません`
        );
        return null;
      }

      const beforeSnapshot: LayerStructureSnapshot = {
        layers: board.layers.map((l) => ({...l})),
        activeLayerId: activeLayerIdRef.current,
      };
      const newLayer = createNextLayer(board.layers, folder.id);
      const expandedLayers = board.layers.map((l, idx) =>
        idx === folderIdx ? {...l, folderExpanded: true} : l
      );
      const draftLayers = [
        ...expandedLayers.slice(0, folderIdx),
        newLayer,
        ...expandedLayers.slice(folderIdx),
      ];
      const nextLayers = canonicalizeLayerTreeOrder(draftLayers);
      const afterSnapshot: LayerStructureSnapshot = {
        layers: nextLayers.map((l) => ({...l})),
        activeLayerId: newLayer.id,
      };

      engineRef.current?.recordLayerStructureChange(
        beforeSnapshot,
        afterSnapshot
      );
      engineRef.current?.syncLayerMetadata(nextLayers);
      engineRef.current?.invalidateCompositeCache();

      const updated: BoardRecord = {
        ...board,
        layers: nextLayers,
        updatedAt: Date.now(),
      };
      activeBoardRef.current = updated;
      setActiveBoard(updated);
      scheduleBoardSave(updated, true);

      activeLayerIdRef.current = newLayer.id;
      setActiveLayerId(newLayer.id);
      pasteTargetLayerIdRef.current = newLayer.id;
      setPasteTargetLayerId(newLayer.id);
      setSelectionCustomLayerIds((prev) =>
        prev.includes(newLayer.id) ? prev : [...prev, newLayer.id]
      );
      if (activeBookRef.current && engineRef.current) {
        setMemoryAdvisory(
          computeSketchbookMemoryAdvisory({
            pageWidth: activeBookRef.current.pageWidth,
            pageHeight: activeBookRef.current.pageHeight,
            layerCount: nextLayers.length,
            activeTileCount: engineRef.current.getTotalActiveTileCount(),
            isTouchDevice,
          })
        );
      }
      requestRender();
      return newLayer;
    },
    [
      effectiveMaxLayers,
      isTouchDevice,
      requestRender,
      scheduleBoardSave,
      showToast,
    ]
  );

  const handleDuplicateLayer = useCallback(
    (idOrIds?: LayerId | readonly LayerId[]) => {
      const board = activeBoardRef.current;
      const engine = engineRef.current;
      if (!board || !engine) return;

      let rawTargetIds: LayerId[];
      if (Array.isArray(idOrIds)) {
        rawTargetIds = [...idOrIds];
      } else if (typeof idOrIds === 'string') {
        const curSel = selectedLayerIdsRef.current;
        rawTargetIds =
          curSel.length > 1 && curSel.includes(idOrIds) ? [...curSel] : [idOrIds];
      } else {
        const curSel = selectedLayerIdsRef.current;
        rawTargetIds =
          curSel.length > 1 ? [...curSel] : [activeLayerIdRef.current];
      }

      const rootIds = deduplicateSelectedLayerRoots(rawTargetIds, board.layers);
      if (rootIds.length === 0) return;

      const rootEntries: Array<{
        root: LayerConfig;
        start: number;
        end: number;
        sourceBlock: LayerConfig[];
      }> = [];
      let totalCloneCount = 0;
      for (const rid of rootIds) {
        const idx = board.layers.findIndex((l) => l.id === rid);
        if (idx < 0) continue;
        const {start, end} = collectLayerSubtreeRange(idx, board.layers);
        const sourceBlock = board.layers.slice(start, end);
        totalCloneCount += sourceBlock.length;
        rootEntries.push({root: board.layers[idx], start, end, sourceBlock});
      }
      if (rootEntries.length === 0) return;

      if (board.layers.length + totalCloneCount > effectiveMaxLayers) {
        showToast(
          `レイヤー・フォルダの上限（${effectiveMaxLayers}個）を超えるため複製できません`
        );
        return;
      }

      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }

      const beforeSnapshot: LayerStructureSnapshot = {
        layers: board.layers.map((l) => ({...l})),
        activeLayerId: activeLayerIdRef.current,
      };

      const workingLayers: LayerConfig[] = [...board.layers];
      const rasterClonePairs: Array<{sourceId: LayerId; cloneId: LayerId}> = [];
      const clonedRootIds: LayerId[] = [];
      const insertions = new Map<number, LayerConfig[]>();

      for (const {root, end, sourceBlock} of rootEntries) {
        const idMap = new Map<LayerId, LayerId>();
        const clonedStubs: LayerConfig[] = [];

        for (const src of sourceBlock) {
          const fresh = src.isFolder
            ? createNextFolder(workingLayers, '')
            : createNextLayer(workingLayers, '');
          workingLayers.push(fresh);
          idMap.set(src.id, fresh.id);

          const isRootTarget = src.id === root.id;
          const copySuffix = ' のコピー';
          const baseName = src.name;
          const cloneName = isRootTarget
            ? baseName.length + copySuffix.length <= 24
              ? `${baseName}${copySuffix}`
              : `${baseName.slice(0, Math.max(1, 24 - copySuffix.length))}${copySuffix}`
            : baseName;

          clonedStubs.push({
            ...src,
            id: fresh.id,
            index: fresh.index,
            name: cloneName,
          });
        }

        const clonedBlock: LayerConfig[] = clonedStubs.map((cloned, i) => {
          const src = sourceBlock[i];
          const isRootTarget = src.id === root.id;
          const nextParentId = isRootTarget
            ? (src.parentFolderId ?? '')
            : (idMap.get(src.parentFolderId ?? '') ?? (src.parentFolderId ?? ''));
          if (!src.isFolder) {
            rasterClonePairs.push({sourceId: src.id, cloneId: cloned.id});
          }
          return {
            ...cloned,
            parentFolderId: nextParentId,
          };
        });

        const clonedRootId = idMap.get(root.id)!;
        clonedRootIds.push(clonedRootId);
        const existingAtEnd = insertions.get(end) ?? [];
        insertions.set(end, [...existingAtEnd, ...clonedBlock]);
      }

      // Splice cloned blocks directly above their source items (preserving relative order)
      const draftLayers: LayerConfig[] = [];
      for (let i = 0; i <= board.layers.length; i++) {
        const ins = insertions.get(i);
        if (ins) {
          draftLayers.push(...ins);
        }
        if (i < board.layers.length) {
          draftLayers.push(board.layers[i]);
        }
      }

      const nextLayers = canonicalizeLayerTreeOrder(draftLayers);
      const topClonedRootId = clonedRootIds[clonedRootIds.length - 1];
      const topSourceRoot = rootEntries[rootEntries.length - 1].root;

      const afterSnapshot: LayerStructureSnapshot = {
        layers: nextLayers.map((l) => ({...l})),
        activeLayerId: topClonedRootId,
      };

      engine.duplicateLayersWithHistory(
        rasterClonePairs,
        beforeSnapshot,
        afterSnapshot
      );
      engine.syncLayerMetadata(nextLayers);
      engine.invalidateCompositeCache();

      const updated: BoardRecord = {
        ...board,
        layers: nextLayers,
        updatedAt: Date.now(),
      };
      activeBoardRef.current = updated;
      setActiveBoard(updated);
      scheduleBoardSave(updated, true);

      activeLayerIdRef.current = topClonedRootId;
      setActiveLayerId(topClonedRootId);
      selectedLayerIdsRef.current = clonedRootIds;
      setSelectedLayerIds(clonedRootIds);
      selectionAnchorLayerIdRef.current = topClonedRootId;

      if (
        rootEntries.length === 1 &&
        !topSourceRoot.isFolder &&
        !pasteTargetManuallySetRef.current
      ) {
        pasteTargetLayerIdRef.current = topClonedRootId;
        setPasteTargetLayerId(topClonedRootId);
      }

      if (activeBookRef.current) {
        setMemoryAdvisory(
          computeSketchbookMemoryAdvisory({
            pageWidth: activeBookRef.current.pageWidth,
            pageHeight: activeBookRef.current.pageHeight,
            layerCount: nextLayers.length,
            activeTileCount: engine.getTotalActiveTileCount(),
            isTouchDevice,
          })
        );
      }
      requestRender();
      showToast(
        rootEntries.length > 1
          ? `${rootEntries.length}件を一括複製しました（計${totalCloneCount}件）`
          : topSourceRoot.isFolder
            ? totalCloneCount > 1
              ? `フォルダ「${topSourceRoot.name}」を中身ごと複製しました（計${totalCloneCount}件）`
              : `フォルダ「${topSourceRoot.name}」を複製しました`
            : `${topSourceRoot.name} を複製しました`
      );
    },
    [
      commitActiveTransform,
      effectiveMaxLayers,
      isTouchDevice,
      requestRender,
      scheduleBoardSave,
      showToast,
    ]
  );

  const handleGetLayerThumbnail = useCallback((id: LayerId): string | null => {
    return engineRef.current?.renderLayerThumbnailDataUrl(id, 64, 48) ?? null;
  }, []);

  const handleCancelLayerAdjustment = useCallback(() => {
    if (!layerAdjustmentStateRef.current) return;
    engineRef.current?.cancelLayerAdjustmentSession();
    layerAdjustmentStateRef.current = null;
    setLayerAdjustmentState(null);
    requestRender();
  }, [requestRender]);

  const handleApplyLayerAdjustment = useCallback(() => {
    const current = layerAdjustmentStateRef.current;
    if (!current) return;
    const committed = engineRef.current?.commitLayerAdjustmentSession() ?? false;
    layerAdjustmentStateRef.current = null;
    setLayerAdjustmentState(null);
    if (committed) {
      setLayerThumbVersion((v) => v + 1);
      requestRender();
      showToast(
        current.kind === 'color'
          ? current.targetLayerIds.length > 1
            ? `${current.targetLayerIds.length}層に色調補正を一括適用しました`
            : '色調補正を適用しました'
          : current.targetLayerIds.length > 1
            ? `${current.targetLayerIds.length}層に仕上げフィルタを一括適用しました`
            : '仕上げフィルタを適用しました'
      );
    }
  }, [requestRender, showToast]);

  const handleUpdateLayerAdjustmentPreview = useCallback(
    (spec: LayerAdjustmentSpec) => {
      if (!layerAdjustmentStateRef.current) return;
      engineRef.current?.updateLayerAdjustmentPreview(spec);
      requestRender();
    },
    [requestRender]
  );

  const handleToggleLayerAdjustmentCompare = useCallback(
    (compareOriginal: boolean) => {
      if (!layerAdjustmentStateRef.current) return;
      engineRef.current?.setLayerAdjustmentCompareOriginal(compareOriginal);
      requestRender();
    },
    [requestRender]
  );

  const handleOpenLayerAdjustment = useCallback(
    (kind: 'color' | 'filter') => {
      const board = activeBoardRef.current;
      const engine = engineRef.current;
      if (!board || !engine) return;

      const curSelected = selectedLayerIdsRef.current.filter((sid) =>
        board.layers.some((l) => l.id === sid)
      );
      const effectiveSelection =
        curSelected.length > 0 ? curSelected : [activeLayerIdRef.current];
      const editableRasterIds = collectEditableRasterLayerIdsFromSelection(
        effectiveSelection,
        board.layers
      );

      if (editableRasterIds.length === 0) {
        const active = board.layers.find(
          (l) => l.id === activeLayerIdRef.current
        );
        if (active && !active.isFolder) {
          if (!isLayerEffectivelyVisible(active, board.layers)) {
            showToast(`${active.name} は非表示です（表示ONで補正できます）`);
            return;
          }
          if (isLayerEffectivelyLocked(active, board.layers)) {
            showToast(`${active.name} はロック中です（解除後に補正できます）`);
            return;
          }
        }
        showToast(
          '補正可能な表示中・未ロックのレイヤーが選択されていません'
        );
        return;
      }

      if (transformSessionRef.current) {
        commitActiveTransform();
      }
      if (activeGradientDraftRef.current) {
        commitActiveGradientDraft(true);
      }

      const res = engine.beginLayerAdjustmentSession(editableRasterIds);
      if (!res.ok) {
        showToast(res.reason ?? '選択対象に描画内容がありません');
        return;
      }

      const active = board.layers.find(
        (l) => l.id === activeLayerIdRef.current
      );
      let label: string;
      if (editableRasterIds.length === 1) {
        const only = board.layers.find((l) => l.id === editableRasterIds[0]);
        label = only?.name ?? active?.name ?? 'レイヤー';
      } else if (effectiveSelection.length === 1 && active?.isFolder) {
        label = `${active.name}（${res.affectedLayerCount}層）`;
      } else {
        label = `選択 ${res.affectedLayerCount}層`;
      }

      const nextState = {
        kind,
        targetLayerIds: editableRasterIds,
        boardId: board.id,
        layerName: label,
        histogram: res.histogram,
        rawHistogramBins: res.rawHistogramBins,
        hasSelection: res.hasSelection,
      };
      layerAdjustmentStateRef.current = nextState;
      setLayerAdjustmentState(nextState);
      setActivePopover(null);
      requestRender();
    },
    [
      commitActiveGradientDraft,
      commitActiveTransform,
      requestRender,
      showToast,
    ]
  );

  // Auto-cancel live layer adjustment if page/board switches or target layers disappear
  useEffect(() => {
    const adj = layerAdjustmentStateRef.current;
    if (!adj) return;
    const validIds = new Set((activeBoard?.layers ?? []).map((l) => l.id));
    const missingTarget = adj.targetLayerIds.some((id) => !validIds.has(id));
    if (adj.boardId !== (activeBoard?.id ?? '') || missingTarget) {
      engineRef.current?.cancelLayerAdjustmentSession();
      layerAdjustmentStateRef.current = null;
      setLayerAdjustmentState(null);
      requestRender();
    }
  }, [activeBoard?.id, activeBoard?.layers, requestRender]);
  // keep next handler cleanly separated

  const handleDeleteLayer = useCallback(
    (id: LayerId, mode: 'delete-subtree' | 'ungroup' = 'delete-subtree') => {
      const board = activeBoardRef.current;
      if (!board) return;
      if (board.layers.length <= MIN_LAYERS) {
        showToast('最低1枚のレイヤーが必要です');
        return;
      }
      const isBatchDelete =
        mode === 'delete-subtree' &&
        selectedLayerIdsRef.current.length > 1 &&
        selectedLayerIdsRef.current.includes(id);

      if (isBatchDelete) {
        const selectedRoots = deduplicateSelectedLayerRoots(
          selectedLayerIdsRef.current,
          board.layers
        );
        const removedIdSet = collectSelectedSubtreeIds(
          selectedRoots,
          board.layers
        );
        const removedLayers = board.layers.filter((l) =>
          removedIdSet.has(l.id)
        );
        if (removedLayers.length === 0) return;
        if (
          removedLayers.some((l) => isLayerEffectivelyLocked(l, board.layers))
        ) {
          showToast(
            '選択中にロック中のレイヤーまたはフォルダが含まれているため削除できません'
          );
          return;
        }
        const remaining = board.layers.filter((l) => !removedIdSet.has(l.id));
        if (remaining.length < MIN_LAYERS) {
          showToast('最低1枚のレイヤーが必要です');
          return;
        }

        clearImageQueue();
        if (transformSessionRef.current) {
          cancelActiveTransform();
        }
        clearActiveSelection();

        const beforeBatchSnapshot: LayerStructureSnapshot = {
          layers: board.layers.map((l) => ({...l})),
          activeLayerId: activeLayerIdRef.current,
        };
        const firstRemovedIdx = board.layers.findIndex((l) =>
          removedIdSet.has(l.id)
        );
        const nextLayers = canonicalizeLayerTreeOrder(remaining);
        const fallbackLayer =
          nextLayers[
            Math.min(Math.max(0, firstRemovedIdx), nextLayers.length - 1)
          ] ?? nextLayers[0];
        const nextActiveLayerId = removedIdSet.has(activeLayerIdRef.current)
          ? fallbackLayer.id
          : activeLayerIdRef.current;
        const afterBatchSnapshot: LayerStructureSnapshot = {
          layers: nextLayers.map((l) => ({...l})),
          activeLayerId: nextActiveLayerId,
        };

        engineRef.current?.deleteLayersWithHistory(
          Array.from(removedIdSet),
          beforeBatchSnapshot,
          afterBatchSnapshot
        );
        engineRef.current?.syncLayerMetadata(nextLayers);
        engineRef.current?.invalidateCompositeCache();

        const updated: BoardRecord = {
          ...board,
          layers: nextLayers,
          updatedAt: Date.now(),
        };
        activeBoardRef.current = updated;
        setActiveBoard(updated);
        scheduleBoardSave(updated, true);

        activeLayerIdRef.current = nextActiveLayerId;
        setActiveLayerId(nextActiveLayerId);
        selectedLayerIdsRef.current = [nextActiveLayerId];
        setSelectedLayerIds([nextActiveLayerId]);
        selectionAnchorLayerIdRef.current = nextActiveLayerId;

        if (removedIdSet.has(pasteTargetLayerIdRef.current) && fallbackLayer) {
          pasteTargetManuallySetRef.current = false;
          const nextPaste =
            (isLayerEditable(fallbackLayer, nextLayers)
              ? fallbackLayer
              : nextLayers.find((l) => isLayerEditable(l, nextLayers))) ??
            fallbackLayer;
          pasteTargetLayerIdRef.current = nextPaste.id;
          setPasteTargetLayerId(nextPaste.id);
        }

        setSelectionCustomLayerIds((prev) => {
          const filtered = prev.filter((layerId) => !removedIdSet.has(layerId));
          return filtered.length > 0
            ? filtered
            : fallbackLayer
              ? [fallbackLayer.id]
              : [];
        });

        if (activeBookRef.current && engineRef.current) {
          setMemoryAdvisory(
            computeSketchbookMemoryAdvisory({
              pageWidth: activeBookRef.current.pageWidth,
              pageHeight: activeBookRef.current.pageHeight,
              layerCount: nextLayers.length,
              activeTileCount: engineRef.current.getTotalActiveTileCount(),
              isTouchDevice,
            })
          );
        }

        requestRender();
        showToast(
          `選択した${selectedRoots.length}項目（計${removedLayers.length}件）を削除しました`
        );
        return;
      }

      const targetIdx = board.layers.findIndex((l) => l.id === id);
      if (targetIdx < 0) return;
      const target = board.layers[targetIdx];
      if (isLayerEffectivelyLocked(target, board.layers)) {
        showToast(`${target.name} はロック中です（解除後に削除できます）`);
        return;
      }

      const beforeSnapshot: LayerStructureSnapshot = {
        layers: board.layers.map((l) => ({...l})),
        activeLayerId: activeLayerIdRef.current,
      };

      if (target.isFolder && mode === 'ungroup') {
        const parentPid = target.parentFolderId ?? '';
        const ungrouped = board.layers
          .filter((l) => l.id !== target.id)
          .map((l) =>
            (l.parentFolderId ?? '') === target.id
              ? {...l, parentFolderId: parentPid}
              : l
          );
        if (ungrouped.length < MIN_LAYERS) {
          showToast('最低1枚のレイヤーが必要です');
          return;
        }
        clearImageQueue();
        if (transformSessionRef.current) {
          cancelActiveTransform();
        }
        clearActiveSelection();

        const nextLayers = canonicalizeLayerTreeOrder(ungrouped);
        const fallbackLayer =
          nextLayers[Math.min(targetIdx, nextLayers.length - 1)] ??
          nextLayers[0];
        const nextActiveLayerId =
          activeLayerIdRef.current === id && fallbackLayer
            ? fallbackLayer.id
            : activeLayerIdRef.current;
        const afterSnapshot: LayerStructureSnapshot = {
          layers: nextLayers.map((l) => ({...l})),
          activeLayerId: nextActiveLayerId,
        };
        engineRef.current?.recordLayerStructureChange(
          beforeSnapshot,
          afterSnapshot
        );
        engineRef.current?.syncLayerMetadata(nextLayers);
        engineRef.current?.invalidateCompositeCache();

        const updated: BoardRecord = {
          ...board,
          layers: nextLayers,
          updatedAt: Date.now(),
        };
        activeBoardRef.current = updated;
        setActiveBoard(updated);
        scheduleBoardSave(updated, true);

        if (activeLayerIdRef.current !== nextActiveLayerId) {
          activeLayerIdRef.current = nextActiveLayerId;
          setActiveLayerId(nextActiveLayerId);
        }
        if (activeBookRef.current && engineRef.current) {
          setMemoryAdvisory(
            computeSketchbookMemoryAdvisory({
              pageWidth: activeBookRef.current.pageWidth,
              pageHeight: activeBookRef.current.pageHeight,
              layerCount: nextLayers.length,
              activeTileCount: engineRef.current.getTotalActiveTileCount(),
              isTouchDevice,
            })
          );
        }
        requestRender();
        showToast(`${target.name} を解除しました（子レイヤーは残っています）`);
        return;
      }

      const {start, end} = collectLayerSubtreeRange(targetIdx, board.layers);
      const removedSlice = board.layers.slice(start, end);
      if (
        target.isFolder &&
        removedSlice.some((l) => l.id !== target.id && l.locked)
      ) {
        showToast(
          'フォルダ内にロック中のレイヤーが含まれているため削除できません'
        );
        return;
      }
      const removedIds = removedSlice.map((l) => l.id);
      const removedIdSet = new Set(removedIds);
      const remaining = board.layers.filter((l) => !removedIdSet.has(l.id));
      if (remaining.length < MIN_LAYERS) {
        showToast('最低1枚のレイヤーが必要です');
        return;
      }

      clearImageQueue();
      if (transformSessionRef.current) {
        cancelActiveTransform();
      }
      clearActiveSelection();

      const nextLayers = canonicalizeLayerTreeOrder(remaining);
      const fallbackLayer =
        nextLayers[Math.min(start, nextLayers.length - 1)] ?? nextLayers[0];
      const nextActiveLayerId = removedIdSet.has(activeLayerIdRef.current)
        ? fallbackLayer.id
        : activeLayerIdRef.current;
      const afterSnapshot: LayerStructureSnapshot = {
        layers: nextLayers.map((l) => ({...l})),
        activeLayerId: nextActiveLayerId,
      };

      engineRef.current?.deleteLayersWithHistory(
        removedIds,
        beforeSnapshot,
        afterSnapshot
      );
      engineRef.current?.syncLayerMetadata(nextLayers);
      engineRef.current?.invalidateCompositeCache();

      const updated: BoardRecord = {
        ...board,
        layers: nextLayers,
        updatedAt: Date.now(),
      };
      activeBoardRef.current = updated;
      setActiveBoard(updated);
      scheduleBoardSave(updated, true);

      if (activeLayerIdRef.current !== nextActiveLayerId) {
        activeLayerIdRef.current = nextActiveLayerId;
        setActiveLayerId(nextActiveLayerId);
      }

      if (removedIdSet.has(pasteTargetLayerIdRef.current) && fallbackLayer) {
        pasteTargetManuallySetRef.current = false;
        const nextPaste =
          (isLayerEditable(fallbackLayer, nextLayers)
            ? fallbackLayer
            : nextLayers.find((l) => isLayerEditable(l, nextLayers))) ??
          fallbackLayer;
        pasteTargetLayerIdRef.current = nextPaste.id;
        setPasteTargetLayerId(nextPaste.id);
      }

      setSelectionCustomLayerIds((prev) => {
        const filtered = prev.filter((layerId) => !removedIdSet.has(layerId));
        return filtered.length > 0
          ? filtered
          : fallbackLayer
            ? [fallbackLayer.id]
            : [];
      });

      if (activeBookRef.current && engineRef.current) {
        setMemoryAdvisory(
          computeSketchbookMemoryAdvisory({
            pageWidth: activeBookRef.current.pageWidth,
            pageHeight: activeBookRef.current.pageHeight,
            layerCount: nextLayers.length,
            activeTileCount: engineRef.current.getTotalActiveTileCount(),
            isTouchDevice,
          })
        );
      }

      requestRender();
      showToast(
        target.isFolder && removedIds.length > 1
          ? `${target.name}（計${removedIds.length}件）を削除しました`
          : `${target.name} を削除しました`
      );
    },
    [
      cancelActiveTransform,
      clearActiveSelection,
      clearImageQueue,
      isTouchDevice,
      requestRender,
      scheduleBoardSave,
      showToast,
    ]
  );

  const handleMergeLayerDown = useCallback(
    (id: LayerId) => {
      const board = activeBoardRef.current;
      const engine = engineRef.current;
      if (!board || !engine) return;
      const isBatchMerge =
        selectedLayerIdsRef.current.length > 1 &&
        selectedLayerIdsRef.current.includes(id);

      if (isBatchMerge) {
        const selectedRoots = deduplicateSelectedLayerRoots(
          selectedLayerIdsRef.current,
          board.layers
        );
        const includedSet = collectSelectedSubtreeIds(
          selectedRoots,
          board.layers
        );
        const includedLayers = board.layers.filter((l) =>
          includedSet.has(l.id)
        );
        if (includedLayers.length < 2) return;
        if (
          includedLayers.some((l) => isLayerEffectivelyLocked(l, board.layers))
        ) {
          showToast(
            '選択中にロック中のレイヤーまたはフォルダがあるため結合できません'
          );
          return;
        }

        clearImageQueue();
        if (transformSessionRef.current) {
          commitActiveTransform(true);
        }
        clearActiveSelection();

        const beforeSnapshot: LayerStructureSnapshot = {
          layers: board.layers.map((l) => ({...l})),
          activeLayerId: activeLayerIdRef.current,
        };
        const topSelectedRootId = selectedRoots[selectedRoots.length - 1];
        const topRootIdx = board.layers.findIndex(
          (l) => l.id === topSelectedRootId
        );
        const topRoot =
          topRootIdx >= 0
            ? board.layers[topRootIdx]
            : includedLayers[includedLayers.length - 1];
        const mergedParentId = topRoot?.parentFolderId ?? '';
        const mergedBase = createNextLayer(board.layers, mergedParentId);
        const mergedLayer: LayerConfig = {
          ...mergedBase,
          name: `${topRoot?.name || 'レイヤー'} 結合`,
          visible: true,
          locked: false,
          opacity: 1,
          blendMode: 'normal',
          clipToBelow: false,
          alphaLock: false,
          isFolder: false,
          parentFolderId: mergedParentId,
          folderExpanded: true,
          colorTag: topRoot?.colorTag ?? '',
        };

        const rawNext: LayerConfig[] = [];
        let inserted = false;
        for (let i = 0; i < board.layers.length; i++) {
          const layer = board.layers[i];
          if (i === topRootIdx) {
            rawNext.push(mergedLayer);
            inserted = true;
          }
          if (!includedSet.has(layer.id)) {
            rawNext.push(layer);
          }
        }
        if (!inserted) {
          rawNext.push(mergedLayer);
        }
        const nextLayers = canonicalizeLayerTreeOrder(rawNext);
        const afterSnapshot: LayerStructureSnapshot = {
          layers: nextLayers.map((l) => ({...l})),
          activeLayerId: mergedLayer.id,
        };

        engine.mergeSelectedLayersWithHistory(
          includedSet,
          board.layers,
          mergedLayer.id,
          beforeSnapshot,
          afterSnapshot
        );
        engine.syncLayerMetadata(nextLayers);
        engine.invalidateCompositeCache();

        const updated: BoardRecord = {
          ...board,
          layers: nextLayers,
          updatedAt: Date.now(),
        };
        activeBoardRef.current = updated;
        setActiveBoard(updated);
        activeLayerIdRef.current = mergedLayer.id;
        setActiveLayerId(mergedLayer.id);
        selectedLayerIdsRef.current = [mergedLayer.id];
        setSelectedLayerIds([mergedLayer.id]);
        selectionAnchorLayerIdRef.current = mergedLayer.id;
        if (includedSet.has(pasteTargetLayerIdRef.current)) {
          pasteTargetLayerIdRef.current = mergedLayer.id;
          setPasteTargetLayerId(mergedLayer.id);
        }
        setSelectionCustomLayerIds((prev) => {
          const filtered = prev.filter((lid) => !includedSet.has(lid));
          return filtered.includes(mergedLayer.id)
            ? filtered
            : [...filtered, mergedLayer.id];
        });
        scheduleBoardSave(updated, true);

        if (activeBookRef.current) {
          setMemoryAdvisory(
            computeSketchbookMemoryAdvisory({
              pageWidth: activeBookRef.current.pageWidth,
              pageHeight: activeBookRef.current.pageHeight,
              layerCount: nextLayers.length,
              activeTileCount: engine.getTotalActiveTileCount(),
              isTouchDevice,
            })
          );
        }
        requestRender();
        showToast(
          `選択した${selectedRoots.length}項目を1枚のレイヤーに結合しました`
        );
        return;
      }

      const idx = board.layers.findIndex((l) => l.id === id);
      if (idx < 0) return;
      const target = board.layers[idx];

      // Folder merge: rasterize the entire folder subtree into 1 normal layer
      if (target.isFolder) {
        if (isLayerEffectivelyLocked(target, board.layers)) {
          showToast('ロック中のフォルダは結合できません');
          return;
        }
        const {start, end} = collectLayerSubtreeRange(idx, board.layers);
        const subtree = board.layers.slice(start, end);
        if (subtree.some((l) => l.id !== target.id && l.locked)) {
          showToast('フォルダ内にロック中のレイヤーがあるため結合できません');
          return;
        }

        clearImageQueue();
        if (transformSessionRef.current) {
          commitActiveTransform(true);
        }
        clearActiveSelection();

        const beforeSnapshot: LayerStructureSnapshot = {
          layers: board.layers.map((l) => ({...l})),
          activeLayerId: activeLayerIdRef.current,
        };
        const mergedBase = createNextLayer(
          board.layers,
          target.parentFolderId ?? ''
        );
        const mergedLayer: LayerConfig = {
          ...mergedBase,
          name: target.name,
          visible: target.visible,
          locked: target.locked,
          opacity: target.opacity,
          blendMode: target.blendMode ?? 'normal',
          clipToBelow: Boolean(target.clipToBelow),
          alphaLock: false,
          isFolder: false,
          parentFolderId: target.parentFolderId ?? '',
          folderExpanded: true,
          colorTag: target.colorTag ?? '',
        };
        const removedSet = new Set(subtree.map((l) => l.id));
        const nextLayers = canonicalizeLayerTreeOrder([
          ...board.layers.slice(0, start),
          mergedLayer,
          ...board.layers.slice(end),
        ]);
        const afterSnapshot: LayerStructureSnapshot = {
          layers: nextLayers.map((l) => ({...l})),
          activeLayerId: mergedLayer.id,
        };

        engine.mergeFolderWithHistory(
          target.id,
          board.layers,
          mergedLayer.id,
          beforeSnapshot,
          afterSnapshot
        );
        engine.syncLayerMetadata(nextLayers);
        engine.invalidateCompositeCache();

        const updated: BoardRecord = {
          ...board,
          layers: nextLayers,
          updatedAt: Date.now(),
        };
        activeBoardRef.current = updated;
        setActiveBoard(updated);
        activeLayerIdRef.current = mergedLayer.id;
        setActiveLayerId(mergedLayer.id);
        if (removedSet.has(pasteTargetLayerIdRef.current)) {
          pasteTargetLayerIdRef.current = mergedLayer.id;
          setPasteTargetLayerId(mergedLayer.id);
        }
        setSelectionCustomLayerIds((prev) => {
          const filtered = prev.filter((lid) => !removedSet.has(lid));
          return filtered.includes(mergedLayer.id)
            ? filtered
            : [...filtered, mergedLayer.id];
        });
        scheduleBoardSave(updated, true);

        if (activeBookRef.current) {
          setMemoryAdvisory(
            computeSketchbookMemoryAdvisory({
              pageWidth: activeBookRef.current.pageWidth,
              pageHeight: activeBookRef.current.pageHeight,
              layerCount: nextLayers.length,
              activeTileCount: engine.getTotalActiveTileCount(),
              isTouchDevice,
            })
          );
        }
        requestRender();
        showToast(`${target.name} を1枚のレイヤーに結合しました`);
        return;
      }

      // Normal layer merge down into direct lower raster sibling in the same folder
      if (idx <= 0) return;
      const upper = target;
      const lower = board.layers[idx - 1];
      if (
        !lower ||
        lower.isFolder ||
        (lower.parentFolderId ?? '') !== (upper.parentFolderId ?? '')
      ) {
        showToast('同じ階層の下に結合可能なレイヤーがありません');
        return;
      }
      if (
        isLayerEffectivelyLocked(upper, board.layers) ||
        isLayerEffectivelyLocked(lower, board.layers)
      ) {
        showToast('ロック中のレイヤーは結合できません');
        return;
      }

      clearImageQueue();
      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }
      clearActiveSelection();

      const beforeSnapshot: LayerStructureSnapshot = {
        layers: board.layers.map((l) => ({...l})),
        activeLayerId: activeLayerIdRef.current,
      };
      const nextLayers = canonicalizeLayerTreeOrder(
        board.layers.filter((l) => l.id !== upper.id)
      );
      const afterSnapshot: LayerStructureSnapshot = {
        layers: nextLayers.map((l) => ({...l})),
        activeLayerId: lower.id,
      };

      engine.mergeLayerDownWithHistory(
        upper.id,
        lower.id,
        upper.visible ? upper.opacity : 0,
        beforeSnapshot,
        afterSnapshot,
        {
          upperBlendMode: upper.blendMode,
          upperClipToBelow: upper.clipToBelow,
        }
      );
      engine.syncLayerMetadata(nextLayers);
      engine.invalidateCompositeCache();

      const updated: BoardRecord = {
        ...board,
        layers: nextLayers,
        updatedAt: Date.now(),
      };
      activeBoardRef.current = updated;
      setActiveBoard(updated);
      activeLayerIdRef.current = lower.id;
      setActiveLayerId(lower.id);
      if (pasteTargetLayerIdRef.current === upper.id) {
        pasteTargetLayerIdRef.current = lower.id;
        setPasteTargetLayerId(lower.id);
      }
      setSelectionCustomLayerIds((prev) => {
        const filtered = prev.filter((lid) => lid !== upper.id);
        return filtered.length > 0 ? filtered : [lower.id];
      });
      scheduleBoardSave(updated, true);

      if (activeBookRef.current) {
        setMemoryAdvisory(
          computeSketchbookMemoryAdvisory({
            pageWidth: activeBookRef.current.pageWidth,
            pageHeight: activeBookRef.current.pageHeight,
            layerCount: nextLayers.length,
            activeTileCount: engine.getTotalActiveTileCount(),
            isTouchDevice,
          })
        );
      }
      requestRender();
      showToast(`${upper.name} を ${lower.name} に結合しました`);
    },
    [
      clearActiveSelection,
      clearImageQueue,
      commitActiveTransform,
      isTouchDevice,
      requestRender,
      scheduleBoardSave,
      showToast,
    ]
  );

  // ---------- Sketchbook Page Flipping, Overview, Multi-Book & OS Storage Handlers ----------

  const handleGoToSketchbookPage = useCallback(
    async (pageId: string) => {
      const adapter = storageAdapterRef.current;
      const book = activeBookRef.current;
      if (!adapter || !book || isPageTransitioningRef.current) return;
      if (activePageRef.current?.id === pageId) return;
      if (!book.pageIds.includes(pageId)) return;
      await openSketchbookPage(adapter, book, pageId);
    },
    [openSketchbookPage]
  );

  const handleNextSketchbookPage = useCallback(async () => {
    const adapter = storageAdapterRef.current;
    const book = activeBookRef.current;
    const curPage = activePageRef.current;
    if (!adapter || !book || !curPage || isPageTransitioningRef.current) return;

    const curIdx = book.pageIds.indexOf(curPage.id);
    if (curIdx >= 0 && curIdx < book.pageIds.length - 1) {
      await openSketchbookPage(adapter, book, book.pageIds[curIdx + 1]);
      return;
    }

    // Infinite page flip: auto-append a fresh blank page at the end
    const newPage = createNewSketchbookPage(book);
    const nextBook: SketchbookRecord = {
      ...book,
      pageIds: [...book.pageIds, newPage.id],
      lastOpenedPageId: newPage.id,
      updatedAt: Date.now(),
    };
    await adapter.savePage(newPage);
    await adapter.saveBook(nextBook);
    if (dirtyBookDefaultsIdRef.current === nextBook.id) {
      dirtyBookDefaultsIdRef.current = null;
    }
    activeBookRef.current = nextBook;
    await openSketchbookPage(adapter, nextBook, newPage.id);
    showToast(`P.${nextBook.pageIds.length}（白紙）を追加しました`);
  }, [openSketchbookPage, showToast]);

  const handlePrevSketchbookPage = useCallback(async () => {
    const adapter = storageAdapterRef.current;
    const book = activeBookRef.current;
    const curPage = activePageRef.current;
    const engine = engineRef.current;
    if (!adapter || !book || !curPage || isPageTransitioningRef.current) return;

    const curIdx = book.pageIds.indexOf(curPage.id);
    if (curIdx <= 0) return;

    const prevPageId = book.pageIds[curIdx - 1];
    const isTrailingBlank =
      curIdx === book.pageIds.length - 1 &&
      book.pageIds.length > 1 &&
      curPage.layers.length <= 4 &&
      engine !== null &&
      !engine.hasAnyPixels();

    if (isTrailingBlank) {
      const trimmedBook: SketchbookRecord = {
        ...book,
        pageIds: book.pageIds.slice(0, -1),
        lastOpenedPageId: prevPageId,
        updatedAt: Date.now(),
      };
      await adapter.deletePage(book.id, curPage.id);
      void clearTimelapseFrames(curPage.id);
      await adapter.saveBook(trimmedBook);
      if (dirtyBookDefaultsIdRef.current === trimmedBook.id) {
        dirtyBookDefaultsIdRef.current = null;
      }
      await openSketchbookPage(adapter, trimmedBook, prevPageId, {
        skipFlushPrevious: true,
      });
      return;
    }

    await openSketchbookPage(adapter, book, prevPageId);
  }, [openSketchbookPage]);

  const handleAddSketchbookPageAtEnd = useCallback(async () => {
    const adapter = storageAdapterRef.current;
    const book = activeBookRef.current;
    if (!adapter || !book || isPageTransitioningRef.current) return;
    const newPage = createNewSketchbookPage(book);
    const nextBook: SketchbookRecord = {
      ...book,
      pageIds: [...book.pageIds, newPage.id],
      lastOpenedPageId: newPage.id,
      updatedAt: Date.now(),
    };
    await adapter.savePage(newPage);
    await adapter.saveBook(nextBook);
    if (dirtyBookDefaultsIdRef.current === nextBook.id) {
      dirtyBookDefaultsIdRef.current = null;
    }
    activeBookRef.current = nextBook;
    await openSketchbookPage(adapter, nextBook, newPage.id);
    showToast(`P.${nextBook.pageIds.length} を追加しました`);
  }, [openSketchbookPage, showToast]);

  const handleInsertSketchbookPageAfter = useCallback(
    async (afterPageId: string) => {
      const adapter = storageAdapterRef.current;
      const book = activeBookRef.current;
      if (!adapter || !book || isPageTransitioningRef.current) return;
      const idx = book.pageIds.indexOf(afterPageId);
      const insertIdx = idx >= 0 ? idx + 1 : book.pageIds.length;
      const newPage = createNewSketchbookPage(book);
      const nextPageIds = [
        ...book.pageIds.slice(0, insertIdx),
        newPage.id,
        ...book.pageIds.slice(insertIdx),
      ];
      const nextBook: SketchbookRecord = {
        ...book,
        pageIds: nextPageIds,
        updatedAt: Date.now(),
      };
      await adapter.savePage(newPage);
      await adapter.saveBook(nextBook);
      if (dirtyBookDefaultsIdRef.current === nextBook.id) {
        dirtyBookDefaultsIdRef.current = null;
      }
      activeBookRef.current = nextBook;
      setActiveBook(nextBook);
      setSketchbooks((prev) =>
        prev.map((b) => (b.id === nextBook.id ? nextBook : b))
      );
      showToast(`P.${insertIdx + 1} に白紙ページを挿入しました`);
    },
    [showToast]
  );

  const handleDuplicateSketchbookPage = useCallback(
    async (sourcePageId: string) => {
      const adapter = storageAdapterRef.current;
      const book = activeBookRef.current;
      if (!adapter || !book || isPageTransitioningRef.current) return;

      if (activePageRef.current?.id === sourcePageId) {
        await engineRef.current?.flushDirtyTiles();
        if (activeBoardRef.current) {
          persistBoardMetadata(activeBoardRef.current, true);
        }
      }

      const sourcePage = await adapter.loadPage(book.id, sourcePageId);
      if (!sourcePage) return;
      const newPageId = generatePageId();
      const now = Date.now();
      const dupPage: SketchbookPageRecord = {
        ...sourcePage,
        id: newPageId,
        createdAt: now,
        updatedAt: now,
      };
      await adapter.savePage(dupPage);

      const sourceTiles = await adapter.loadPageTiles(book.id, sourcePageId);
      if (sourceTiles.length > 0) {
        const clonedTiles = sourceTiles.map((t) => ({
          ...t,
          key: makeTileDbKey(newPageId, t.layerId, t.tx, t.ty),
          boardId: newPageId,
          updatedAt: now,
        }));
        await adapter.savePageTilesBatch(book.id, newPageId, clonedTiles, []);
      }

      const idx = book.pageIds.indexOf(sourcePageId);
      const insertIdx = idx >= 0 ? idx + 1 : book.pageIds.length;
      const nextBook: SketchbookRecord = {
        ...book,
        pageIds: [
          ...book.pageIds.slice(0, insertIdx),
          newPageId,
          ...book.pageIds.slice(insertIdx),
        ],
        updatedAt: now,
      };
      await adapter.saveBook(nextBook);
      activeBookRef.current = nextBook;
      setActiveBook(nextBook);
      setSketchbooks((prev) =>
        prev.map((b) => (b.id === nextBook.id ? nextBook : b))
      );
      showToast(`ページを複製しました (P.${insertIdx + 1})`);
    },
    [persistBoardMetadata, showToast]
  );

  const handleDeleteSketchbookPage = useCallback(
    async (targetPageId: string) => {
      const adapter = storageAdapterRef.current;
      const book = activeBookRef.current;
      if (!adapter || !book || book.pageIds.length <= 1) return;
      const idx = book.pageIds.indexOf(targetPageId);
      if (idx < 0) return;

      const nextPageIds = book.pageIds.filter((id) => id !== targetPageId);
      const fallbackPageId =
        nextPageIds[Math.min(idx, nextPageIds.length - 1)] ?? nextPageIds[0];
      const nextBook: SketchbookRecord = {
        ...book,
        pageIds: nextPageIds,
        lastOpenedPageId:
          book.lastOpenedPageId === targetPageId
            ? fallbackPageId
            : book.lastOpenedPageId,
        updatedAt: Date.now(),
      };
      await adapter.deletePage(book.id, targetPageId);
      void clearTimelapseFrames(targetPageId);
      await adapter.saveBook(nextBook);

      if (activePageRef.current?.id === targetPageId) {
        await openSketchbookPage(adapter, nextBook, fallbackPageId, {
          skipFlushPrevious: true,
        });
      } else {
        activeBookRef.current = nextBook;
        setActiveBook(nextBook);
        setSketchbooks((prev) =>
          prev.map((b) => (b.id === nextBook.id ? nextBook : b))
        );
      }
      showToast('ページを削除しました');
    },
    [openSketchbookPage, showToast]
  );

  const handleReorderSketchbookPages = useCallback(
    async (fromIndex: number, toIndex: number) => {
      const adapter = storageAdapterRef.current;
      const book = activeBookRef.current;
      if (!adapter || !book) return;
      if (
        fromIndex === toIndex ||
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= book.pageIds.length ||
        toIndex >= book.pageIds.length
      ) {
        return;
      }
      const nextIds = [...book.pageIds];
      const [moved] = nextIds.splice(fromIndex, 1);
      nextIds.splice(toIndex, 0, moved);
      const nextBook: SketchbookRecord = {
        ...book,
        pageIds: nextIds,
        updatedAt: Date.now(),
      };
      await adapter.saveBook(nextBook);
      activeBookRef.current = nextBook;
      setActiveBook(nextBook);
      setSketchbooks((prev) =>
        prev.map((b) => (b.id === nextBook.id ? nextBook : b))
      );
      showToast(`P.${fromIndex + 1} を P.${toIndex + 1} へ移動しました`);
    },
    [showToast]
  );

  const handleSelectSketchbook = useCallback(
    async (bookId: string) => {
      const adapter = storageAdapterRef.current;
      if (!adapter || isPageTransitioningRef.current) return;
      const target = sketchbooksRef.current.find((b) => b.id === bookId);
      if (!target || target.id === activeBookRef.current?.id) return;
      const pageId = target.pageIds.includes(target.lastOpenedPageId)
        ? target.lastOpenedPageId
        : target.pageIds[0];
      await adapter.saveWorkspaceMeta({
        version: 1,
        activeBookId: target.id,
        bookIds: sketchbooksRef.current.map((b) => b.id),
        updatedAt: Date.now(),
      });
      await openSketchbookPage(adapter, target, pageId);
    },
    [openSketchbookPage]
  );

  const handleCreateSketchbook = useCallback(
    async (params: {
      title: string;
      pageWidth: number;
      pageHeight: number;
      sizePreset: SketchbookSizePresetId;
      dpi?: number;
      resolutionScale?: number;
      bindingDirection?: MangaBindingDirection;
      defaultSpread?: boolean;
      defaultTombo?: MangaTomboSettings;
    }) => {
      const adapter = storageAdapterRef.current;
      if (!adapter) return;
      const {book, firstPage} = createNewSketchbook(params);
      await adapter.saveBook(book);
      await adapter.savePage(firstPage);
      await adapter.saveWorkspaceMeta({
        version: 1,
        activeBookId: book.id,
        bookIds: [book.id, ...sketchbooksRef.current.map((b) => b.id)],
        updatedAt: Date.now(),
      });
      await openSketchbookPage(adapter, book, firstPage.id);
      showToast(
        `「${book.title}」を作成しました (${book.pageWidth}×${book.pageHeight} · ${resolveBookDpi(book)}dpi)`
      );
    },
    [openSketchbookPage, showToast]
  );

  const handleOpenResizeSketchbook = useCallback(
    async (bookId: string) => {
      if (isResizingBook) return;
      if (activeBookRef.current?.id === bookId) {
        await engineRef.current?.flushDirtyTiles();
        if (activeBoardRef.current) {
          persistBoardMetadata(activeBoardRef.current, true);
        }
      }
      setResizeErrorMessage(null);
      setResizeProgressLabel(null);
      setResizeTargetBookId(bookId);
    },
    [isResizingBook, persistBoardMetadata]
  );

  const handleConfirmResizeSketchbook = useCallback(
    async (params: {
      bookId: string;
      newWidth: number;
      newHeight: number;
      newDpi: number;
      newResolutionScale: number;
      newSizePreset: SketchbookSizePresetId;
      mode: SketchbookResizeMode;
      anchor: ResizeAnchor;
      bindingDirection?: MangaBindingDirection;
      defaultSpread?: boolean;
      defaultTombo?: MangaTomboSettings;
    }) => {
      const adapter = storageAdapterRef.current;
      if (!adapter || isResizingBook) return;
      const targetBook = sketchbooksRef.current.find(
        (b) => b.id === params.bookId
      );
      if (!targetBook) return;

      setIsResizingBook(true);
      setResizeErrorMessage(null);
      setResizeProgressLabel('変換を準備しています...');

      try {
        if (activeBookRef.current?.id === targetBook.id) {
          await engineRef.current?.flushDirtyTiles();
          if (activeBoardRef.current) {
            persistBoardMetadata(activeBoardRef.current, true);
          }
        }

        const result = await resizeSketchbookAllPages(adapter, targetBook, {
          newWidth: params.newWidth,
          newHeight: params.newHeight,
          newDpi: params.newDpi,
          newResolutionScale: params.newResolutionScale,
          newSizePreset: params.newSizePreset,
          mode: params.mode,
          anchor: params.anchor,
          bindingDirection: params.bindingDirection,
          defaultSpread: params.defaultSpread,
          defaultTombo: params.defaultTombo,
          onProgress: ({label}) => setResizeProgressLabel(label),
        });

        setSketchbooks((prev) =>
          prev.map((b) =>
            b.id === result.updatedBook.id ? result.updatedBook : b
          )
        );

        if (activeBookRef.current?.id === result.updatedBook.id) {
          const curPageId =
            activePageRef.current?.id ??
            result.updatedBook.lastOpenedPageId ??
            result.updatedBook.pageIds[0];
          activeBookRef.current = result.updatedBook;
          setActiveBook(result.updatedBook);
          if (result.dimensionsChanged && curPageId) {
            await openSketchbookPage(
              adapter,
              result.updatedBook,
              curPageId,
              {skipFlushPrevious: true}
            );
          } else {
            requestRender();
          }
        }

        setResizeTargetBookId(null);
        setResizeProgressLabel(null);
        showToast(
          result.dimensionsChanged
            ? `「${result.updatedBook.title}」を ${result.updatedBook.pageWidth}×${result.updatedBook.pageHeight} (${resolveBookDpi(result.updatedBook)}dpi) へ変更しました`
            : `「${result.updatedBook.title}」の設定・解像度を ${resolveBookDpi(result.updatedBook)}dpi に更新しました`
        );
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'サイズ・解像度の変更中にエラーが発生しました';
        setResizeErrorMessage(msg);
      } finally {
        setIsResizingBook(false);
        setResizeProgressLabel(null);
      }
    },
    [
      isResizingBook,
      openSketchbookPage,
      persistBoardMetadata,
      requestRender,
      showToast,
    ]
  );

  const handleRenameSketchbook = useCallback(
    async (bookId: string, title: string) => {
      const adapter = storageAdapterRef.current;
      if (!adapter) return;
      const target = sketchbooksRef.current.find((b) => b.id === bookId);
      if (!target) return;
      const updated: SketchbookRecord = {
        ...target,
        title: title.trim() || target.title,
        updatedAt: Date.now(),
      };
      await adapter.saveBook(updated);
      setSketchbooks((prev) =>
        prev.map((b) => (b.id === bookId ? updated : b))
      );
      if (activeBookRef.current?.id === bookId) {
        activeBookRef.current = updated;
        setActiveBook(updated);
      }
    },
    []
  );

  const handleDeleteSketchbook = useCallback(
    async (bookId: string) => {
      const adapter = storageAdapterRef.current;
      if (!adapter) return;
      const deletingBook = sketchbooksRef.current.find((b) => b.id === bookId);
      await adapter.deleteBook(bookId);
      if (deletingBook?.pageIds.length) {
        void clearTimelapseFramesForPages(deletingBook.pageIds);
      }
      const remaining = sketchbooksRef.current.filter((b) => b.id !== bookId);
      if (remaining.length === 0) {
        const liveVw = Math.max(
          1,
          Math.round(canvasRef.current?.clientWidth || viewportRef.current.vw)
        );
        const liveVh = Math.max(
          1,
          Math.round(canvasRef.current?.clientHeight || viewportRef.current.vh)
        );
        const dev = computeDevicePageSize(liveVw, liveVh);
        const {book, firstPage} = createNewSketchbook({
          title: 'スケッチブック 1',
          pageWidth: dev.width,
          pageHeight: dev.height,
          sizePreset: 'device',
        });
        await adapter.saveBook(book);
        await adapter.savePage(firstPage);
        setSketchbooks([book]);
        await openSketchbookPage(adapter, book, firstPage.id, {
          skipFlushPrevious: true,
        });
      } else {
        setSketchbooks(remaining);
        if (activeBookRef.current?.id === bookId) {
          const next = remaining[0];
          const nextPageId = next.pageIds.includes(next.lastOpenedPageId)
            ? next.lastOpenedPageId
            : next.pageIds[0];
          await openSketchbookPage(adapter, next, nextPageId, {
            skipFlushPrevious: true,
          });
        }
      }
      showToast('スケッチブックを削除しました');
    },
    [openSketchbookPage, showToast]
  );

  const reloadWorkspaceFromAdapter = useCallback(
    async (nextInit: InitializedSketchbookStorage) => {
      storageAdapterRef.current = nextInit.adapter;
      savedOsHandleRef.current = nextInit.savedHandle;
      setStorageStatus(nextInit.status);

      let list = await nextInit.adapter.listBooks();
      if (list.length === 0) {
        const liveVw = Math.max(
          1,
          Math.round(canvasRef.current?.clientWidth || viewportRef.current.vw)
        );
        const liveVh = Math.max(
          1,
          Math.round(canvasRef.current?.clientHeight || viewportRef.current.vh)
        );
        const dev = computeDevicePageSize(liveVw, liveVh);
        const {book, firstPage} = createNewSketchbook({
          title: 'スケッチブック 1',
          pageWidth: dev.width,
          pageHeight: dev.height,
          sizePreset: 'device',
        });
        await nextInit.adapter.saveBook(book);
        await nextInit.adapter.savePage(firstPage);
        list = [book];
      }
      setSketchbooks(list);
      const target = list[0];
      const pageId = target.pageIds.includes(target.lastOpenedPageId)
        ? target.lastOpenedPageId
        : target.pageIds[0];
      await openSketchbookPage(nextInit.adapter, target, pageId, {
        skipFlushPrevious: true,
      });
    },
    [openSketchbookPage]
  );

  const handleConnectOsFolder = useCallback(async () => {
    try {
      await engineRef.current?.flushDirtyTiles();
      if (activeBoardRef.current) {
        persistBoardMetadata(activeBoardRef.current, true);
      }
      setStorageBusyMessage('OSフォルダへ接続中...');
      const nextInit = await pickAndConnectOsDirectory(
        storageAdapterRef.current,
        (msg) => setStorageBusyMessage(msg)
      );
      if (!nextInit) {
        setStorageBusyMessage(null);
        return;
      }
      await reloadWorkspaceFromAdapter(nextInit);
      showToast(`OSフォルダ「${nextInit.status.directoryName}」に接続しました`);
    } catch {
      showToast('OSフォルダへの接続に失敗しました');
    } finally {
      setStorageBusyMessage(null);
    }
  }, [persistBoardMetadata, reloadWorkspaceFromAdapter, showToast]);

  const handleReconnectOsFolder = useCallback(async () => {
    try {
      setStorageBusyMessage('OSフォルダへ再接続中...');
      const nextInit = await reconnectSavedOsDirectory(savedOsHandleRef.current);
      if (!nextInit) {
        showToast('再接続がキャンセルされました');
        return;
      }
      await reloadWorkspaceFromAdapter(nextInit);
      showToast(`OSフォルダ「${nextInit.status.directoryName}」に再接続しました`);
    } finally {
      setStorageBusyMessage(null);
    }
  }, [reloadWorkspaceFromAdapter, showToast]);

  const handleDisconnectOsFolder = useCallback(async () => {
    await engineRef.current?.flushDirtyTiles();
    const nextInit = await disconnectOsDirectory();
    await reloadWorkspaceFromAdapter(nextInit);
    showToast('ブラウザ高速保存 (OPFS) に切り替えました');
  }, [reloadWorkspaceFromAdapter, showToast]);

  const handleExportBookArchive = useCallback(
    async (targetBookId?: string) => {
      const adapter = storageAdapterRef.current;
      const book = targetBookId
        ? sketchbooksRef.current.find((b) => b.id === targetBookId) ?? null
        : activeBookRef.current;
      if (!adapter || !book) return;
      try {
        setStorageBusyMessage(`「${book.title}」を書き出し中...`);
        if (book.id === activeBookRef.current?.id) {
          await engineRef.current?.flushDirtyTiles();
          if (activeBoardRef.current) {
            persistBoardMetadata(activeBoardRef.current, true);
          }
          if (activePageRef.current) {
            await adapter.savePage(activePageRef.current);
          }
        }
        const {blob, fileName, pageCount} = await exportSketchbookArchive(
          adapter,
          book
        );
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
        showToast(`「${book.title}」(${pageCount}ページ) を出力しました`);
      } catch {
        showToast('冊子ファイルの出力に失敗しました');
      } finally {
        setStorageBusyMessage(null);
      }
    },
    [persistBoardMetadata, showToast]
  );

  const handleExportAllCustomBrushesForMigration = useCallback(async () => {
    const brushes = customBrushesRef.current;
    if (brushes.length === 0) {
      showToast('書き出すカスタムブラシがありません');
      return;
    }
    setIsExportingMigrationBrushes(true);
    try {
      const blob = await exportCustomBrushesToShirobrushBlob(brushes, {
        folders: customBrushFoldersRef.current,
      });
      const fileName = buildShirobrushFilename(brushes);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast(`カスタムブラシ ${brushes.length} 本を出力しました`);
    } catch {
      showToast('カスタムブラシの書き出しに失敗しました');
    } finally {
      setIsExportingMigrationBrushes(false);
    }
  }, [showToast]);

  const handleImportBookArchive = useCallback(
    async (file: File) => {
      const adapter = storageAdapterRef.current;
      if (!adapter) return;
      try {
        setStorageBusyMessage('冊子アーカイブを読み込み中...');
        const {book, pageCount} = await importSketchbookArchive(adapter, file);
        const refreshed = await adapter.listBooks();
        setSketchbooks(refreshed);
        await openSketchbookPage(adapter, book, book.pageIds[0]);
        showToast(`「${book.title}」(${pageCount}ページ) を読み込みました`);
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : '冊子ファイルの読み込みに失敗しました'
        );
      } finally {
        setStorageBusyMessage(null);
      }
    },
    [openSketchbookPage, showToast]
  );

  const handleOpenPsdExportModal = useCallback(async () => {
    const adapter = storageAdapterRef.current;
    const book = activeBookRef.current;
    const curPage = activePageRef.current;
    if (!book) return;

    let spreadCount = 0;
    let anyTombo = false;
    for (const pid of book.pageIds) {
      const page =
        pid === curPage?.id
          ? curPage
          : adapter
            ? await adapter.loadPage(book.id, pid)
            : null;
      if (page?.isSpread) spreadCount += 1;
      if (resolvePageTombo(book, page).enabled) anyTombo = true;
    }
    setPsdModalMeta({
      spreadPageCount: spreadCount,
      anyTomboEnabled: anyTombo,
    });
    setShowBoardDrawer(false);
    setShowPsdExportModal(true);
  }, []);

  const handleExportPsdModal = useCallback(
    async (options: PsdExportModalOptions) => {
      const adapter = storageAdapterRef.current;
      const engine = engineRef.current;
      const book = activeBookRef.current;
      const board = activeBoardRef.current;
      const activePg = activePageRef.current;
      if (!adapter || !engine || !book || !board || !activePg) return;

      try {
        await engine.flushDirtyTiles();
        persistBoardMetadata(board, true);

        const dpi = resolveBookDpi(book);
        const binding = normalizeMangaBindingDirection(book.bindingDirection);
        const splitSlices: readonly ('left' | 'right')[] =
          binding === 'rtl' ? ['right', 'left'] : ['left', 'right'];
        const safeTitle =
          book.title.replace(/[\\/:*?"<>|]/g, '_').trim() || 'shirobook';

        const triggerDownload = (blob: Blob, fileName: string) => {
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = fileName;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
          window.setTimeout(() => URL.revokeObjectURL(url), 1500);
        };

        if (options.scope === 'current') {
          const isSpread = Boolean(activePg.isSpread);
          const pageTombo = resolvePageTombo(book, activePg);
          const includeTomboLayer = Boolean(
            options.includeTomboLayer && pageTombo.enabled
          );

          if (isSpread && options.splitSpreads) {
            const entries: Array<{name: string; data: Uint8Array}> = [];
            for (let s = 0; s < splitSlices.length; s++) {
              options.onProgress(s + 1, splitSlices.length);
              await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
              const blob = engine.exportActivePageToPsdBlob({
                layers: board.layers,
                backgroundColor: board.backgroundColor,
                dpi,
                isSpread: true,
                slice: splitSlices[s],
                tombo: pageTombo,
                includeTomboLayer,
              });
              const buf = await blob.arrayBuffer();
              entries.push({
                name: `${String(s + 1).padStart(3, '0')}.psd`,
                data: new Uint8Array(buf),
              });
            }
            const zipBlob = createZipBlob(entries);
            const pageIdx = Math.max(0, book.pageIds.indexOf(activePg.id)) + 1;
            triggerDownload(
              zipBlob,
              `${safeTitle}_p${String(pageIdx).padStart(3, '0')}_split_psd.zip`
            );
            showToast(
              `見開きページを${binding === 'rtl' ? '右→左' : '左→右'}で 2 枚の PSD (ZIP) に書き出しました`
            );
          } else {
            options.onProgress(1, 1);
            await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
            const blob = engine.exportActivePageToPsdBlob({
              layers: board.layers,
              backgroundColor: board.backgroundColor,
              dpi,
              isSpread,
              slice: 'full',
              tombo: pageTombo,
              includeTomboLayer,
            });
            const pageIdx = Math.max(0, book.pageIds.indexOf(activePg.id)) + 1;
            triggerDownload(
              blob,
              `${safeTitle}_p${String(pageIdx).padStart(3, '0')}.psd`
            );
            showToast(
              `PSD を出力しました（${board.layers.length}層・${dpi}dpi${includeTomboLayer ? '・トンボガイド付' : ''}）`
            );
          }
          return;
        }

        // All pages sequential PSD ZIP export
        const entries: Array<{name: string; data: Uint8Array}> = [];
        const totalPages = book.pageIds.length;
        let seqNumber = 0;

        // Pre-count total output files for smooth progress
        const pageMetaList: Array<{
          pageId: string;
          page: SketchbookPageRecord | null;
          isSpread: boolean;
          slices: readonly ('full' | 'left' | 'right')[];
        }> = [];
        let totalOutputs = 0;
        for (let i = 0; i < totalPages; i++) {
          const pid = book.pageIds[i];
          const pg =
            pid === activePg.id
              ? activePg
              : await adapter.loadPage(book.id, pid);
          const isSpread = Boolean(pg?.isSpread);
          const slices: readonly ('full' | 'left' | 'right')[] =
            isSpread && options.splitSpreads ? splitSlices : ['full'];
          totalOutputs += slices.length;
          pageMetaList.push({pageId: pid, page: pg, isSpread, slices});
        }

        const padWidth = totalOutputs >= 1000 ? 4 : 3;

        for (const item of pageMetaList) {
          const pageTombo = resolvePageTombo(book, item.page);
          const includeTomboLayer = Boolean(
            options.includeTomboLayer && pageTombo.enabled
          );

          if (item.pageId === activePg.id) {
            for (const sl of item.slices) {
              seqNumber += 1;
              options.onProgress(seqNumber, Math.max(1, totalOutputs));
              await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
              const blob = engine.exportActivePageToPsdBlob({
                layers: board.layers,
                backgroundColor: board.backgroundColor,
                dpi,
                isSpread: item.isSpread,
                slice: sl,
                tombo: pageTombo,
                includeTomboLayer,
              });
              const buf = await blob.arrayBuffer();
              entries.push({
                name: `${String(seqNumber).padStart(padWidth, '0')}.psd`,
                data: new Uint8Array(buf),
              });
            }
          } else {
            const dims = resolvePageDimensions(book, item.page);
            const tiles = await adapter.loadPageTiles(book.id, item.pageId);
            const blobs = await engine.exportArbitraryPageToPsdBlobs({
              pageWidth: dims.width,
              pageHeight: dims.height,
              layers: item.page?.layers ?? createDefaultLayers(),
              backgroundColor:
                item.page?.backgroundColor ||
                book.defaultBackgroundColor ||
                '#FFFFFF',
              dpi,
              isSpread: item.isSpread,
              slices: item.slices,
              tombo: pageTombo,
              includeTomboLayer,
              tiles,
            });
            for (const blob of blobs) {
              seqNumber += 1;
              options.onProgress(seqNumber, Math.max(1, totalOutputs));
              await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
              const buf = await blob.arrayBuffer();
              entries.push({
                name: `${String(seqNumber).padStart(padWidth, '0')}.psd`,
                data: new Uint8Array(buf),
              });
            }
          }
        }

        const zipBlob = createZipBlob(entries);
        triggerDownload(zipBlob, `${safeTitle}_psd_pages.zip`);
        showToast(
          `全 ${entries.length} ファイルの連番 PSD ZIP を書き出しました（${dpi}dpi）`
        );
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'PSD ファイルの書き出しに失敗しました'
        );
      }
    },
    [persistBoardMetadata, showToast]
  );

  // Manga Workflow Handlers (Step 10: Spreads, Tombo, Panel Templates, 3-Layer Set)
  const handleTogglePageSpread = useCallback(
    async (targetPageId?: string) => {
      const adapter = storageAdapterRef.current;
      const engine = engineRef.current;
      const book = activeBookRef.current;
      const curPage = activePageRef.current;
      if (!adapter || !engine || !book) return;

      const resolvedId = targetPageId ?? curPage?.id;
      if (!resolvedId) return;

      if (curPage && resolvedId === curPage.id) {
        if (transformSessionRef.current) {
          commitActiveTransform(true);
        }
        if (activeGradientDraftRef.current) {
          commitActiveGradientDraft(true);
        }
        const nextIsSpread = !curPage.isSpread;
        const nextPage: SketchbookPageRecord = {
          ...curPage,
          isSpread: nextIsSpread,
          updatedAt: Date.now(),
        };
        const nextDims = resolvePageDimensions(book, nextPage);
        activePageRef.current = nextPage;
        setActivePage(nextPage);
        engine.setPageBounds({width: nextDims.width, height: nextDims.height});

        const liveVw = Math.max(
          1,
          Math.round(canvasRef.current?.clientWidth || viewportRef.current.vw)
        );
        const liveVh = Math.max(
          1,
          Math.round(canvasRef.current?.clientHeight || viewportRef.current.vh)
        );
        const fitCam = computeBookFitCamera(book, liveVw, liveVh, nextPage);
        cameraRef.current = fitCam;
        setCamera(fitCam);

        await adapter.savePage(nextPage);
        if (activeBoardRef.current) {
          persistBoardMetadata(activeBoardRef.current, true);
        }
        setMemoryAdvisory(
          computeSketchbookMemoryAdvisory({
            pageWidth: nextDims.width,
            pageHeight: nextDims.height,
            layerCount: nextPage.layers.length,
            activeTileCount: engine.getTotalActiveTileCount(),
            isTouchDevice,
          })
        );
        requestRender();
        showToast(
          nextIsSpread
            ? `見開きページに切り替えました (${nextDims.width}×${nextDims.height} px)`
            : `単ページに切り替えました (${nextDims.width}×${nextDims.height} px)`
        );
        return;
      }

      // Toggle non-active page from PageOverviewModal
      const loaded = await adapter.loadPage(book.id, resolvedId);
      if (!loaded) return;
      const nextPage: SketchbookPageRecord = {
        ...loaded,
        isSpread: !loaded.isSpread,
        updatedAt: Date.now(),
      };
      await adapter.savePage(nextPage);
      showToast(
        nextPage.isSpread
          ? '選択ページを見開きに設定しました'
          : '選択ページを単ページに戻しました'
      );
    },
    [
      commitActiveGradientDraft,
      commitActiveTransform,
      isTouchDevice,
      persistBoardMetadata,
      requestRender,
      showToast,
    ]
  );

  const handleTogglePageTombo = useCallback(
    async (targetPageId?: string) => {
      const adapter = storageAdapterRef.current;
      const book = activeBookRef.current;
      const curPage = activePageRef.current;
      if (!adapter || !book) return;

      const resolvedId = targetPageId ?? curPage?.id;
      if (!resolvedId) return;

      if (curPage && resolvedId === curPage.id) {
        const currentTombo = resolvePageTombo(book, curPage);
        const nextTombo: MangaTomboSettings = {
          ...currentTombo,
          enabled: !currentTombo.enabled,
        };
        const nextPage: SketchbookPageRecord = {
          ...curPage,
          tombo: nextTombo,
          updatedAt: Date.now(),
        };
        activePageRef.current = nextPage;
        setActivePage(nextPage);
        await adapter.savePage(nextPage);
        requestRender();
        showToast(
          nextTombo.enabled
            ? 'トンボ枠を ON にしました'
            : 'トンボ枠を OFF にしました'
        );
        return;
      }

      const loaded = await adapter.loadPage(book.id, resolvedId);
      if (!loaded) return;
      const currentTombo = resolvePageTombo(book, loaded);
      const nextTombo: MangaTomboSettings = {
        ...currentTombo,
        enabled: !currentTombo.enabled,
      };
      await adapter.savePage({
        ...loaded,
        tombo: nextTombo,
        updatedAt: Date.now(),
      });
      showToast(
        nextTombo.enabled
          ? '選択ページのトンボを ON にしました'
          : '選択ページのトンボを OFF にしました'
      );
    },
    [requestRender, showToast]
  );

  const handleSaveMangaTombo = useCallback(
    async (
      nextTombo: MangaTomboSettings,
      nextBindingDirection: MangaBindingDirection,
      applyAsBookDefault: boolean
    ) => {
      const adapter = storageAdapterRef.current;
      const book = activeBookRef.current;
      const curPage = activePageRef.current;
      if (!adapter || !book || !curPage) return;

      const nextPage: SketchbookPageRecord = {
        ...curPage,
        tombo: nextTombo,
        updatedAt: Date.now(),
      };
      activePageRef.current = nextPage;
      setActivePage(nextPage);
      await adapter.savePage(nextPage);

      const bindingChanged =
        normalizeMangaBindingDirection(book.bindingDirection) !==
        nextBindingDirection;
      if (bindingChanged || applyAsBookDefault) {
        const nextBook: SketchbookRecord = {
          ...book,
          bindingDirection: nextBindingDirection,
          defaultTombo: applyAsBookDefault ? nextTombo : book.defaultTombo,
          updatedAt: Date.now(),
        };
        activeBookRef.current = nextBook;
        setActiveBook(nextBook);
        setSketchbooks((prev) =>
          prev.map((b) => (b.id === nextBook.id ? nextBook : b))
        );
        await adapter.saveBook(nextBook);
      }

      requestRender();
      showToast(
        nextTombo.enabled
          ? 'トンボ設定を適用しました'
          : 'トンボ設定を保存しました（非表示）'
      );
    },
    [requestRender, showToast]
  );

  const handleInsertMangaPanelTemplate = useCallback(
    (options: MangaPanelInsertOptions) => {
      const engine = engineRef.current;
      const board = activeBoardRef.current;
      const book = activeBookRef.current;
      const page = activePageRef.current;
      if (!engine || !board || !book || !page) return;

      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }
      if (activeGradientDraftRef.current) {
        commitActiveGradientDraft(true);
      }

      if (board.layers.length >= effectiveMaxLayers) {
        showToast(`レイヤーは最大 ${effectiveMaxLayers} 枚までです`);
        return;
      }

      const dims = resolvePageDimensions(book, page);
      const dpi = resolveBookDpi(book);
      const tombo = resolvePageTombo(book, page);
      const rects = computeMangaPanelRects({
        pageWidth: dims.width,
        pageHeight: dims.height,
        dpi,
        isSpread: Boolean(page.isSpread),
        tombo,
        options,
      });
      if (rects.length === 0) return;

      const panelCanvas = renderMangaPanelsToCanvas({
        pageWidth: dims.width,
        pageHeight: dims.height,
        rects,
        lineWidthPx: options.lineWidthPx,
      });
      if (!panelCanvas) return;

      try {
        const beforeSnapshot: LayerStructureSnapshot = {
          layers: board.layers.map((l) => ({...l})),
          activeLayerId: activeLayerIdRef.current,
        };
        const activeIdx = board.layers.findIndex(
          (l) => l.id === activeLayerIdRef.current
        );
        const activeLayer = activeIdx >= 0 ? board.layers[activeIdx] : null;
        const targetParentId = activeLayer?.isFolder
          ? activeLayer.id
          : (activeLayer?.parentFolderId ?? '');
        const baseNew = createNextLayer(board.layers, targetParentId);
        const newLayer: LayerConfig = {
          ...baseNew,
          name: 'コマ枠',
        };

        let draftLayers: LayerConfig[];
        if (activeLayer?.isFolder && activeIdx >= 0) {
          const expandedLayers = board.layers.map((l, idx) =>
            idx === activeIdx ? {...l, folderExpanded: true} : l
          );
          draftLayers = [
            ...expandedLayers.slice(0, activeIdx),
            newLayer,
            ...expandedLayers.slice(activeIdx),
          ];
        } else {
          const insertAt = activeIdx >= 0 ? activeIdx + 1 : board.layers.length;
          draftLayers = [
            ...board.layers.slice(0, insertAt),
            newLayer,
            ...board.layers.slice(insertAt),
          ];
        }
        const nextLayers = canonicalizeLayerTreeOrder(draftLayers);
        const afterSnapshot: LayerStructureSnapshot = {
          layers: nextLayers.map((l) => ({...l})),
          activeLayerId: newLayer.id,
        };

        // Single atomic Undo step: creating the「コマ枠」layer + stamping all panel borders
        engine.stampCanvasWithLayerStructureChange(
          newLayer.id,
          panelCanvas,
          beforeSnapshot,
          afterSnapshot
        );
        engine.syncLayerMetadata(nextLayers);
        engine.invalidateCompositeCache();

        const updated: BoardRecord = {
          ...board,
          layers: nextLayers,
          updatedAt: Date.now(),
        };
        activeBoardRef.current = updated;
        setActiveBoard(updated);
        activeLayerIdRef.current = newLayer.id;
        setActiveLayerId(newLayer.id);
        selectedLayerIdsRef.current = [newLayer.id];
        setSelectedLayerIds([newLayer.id]);
        if (!pasteTargetManuallySetRef.current) {
          setPasteTargetLayerId(newLayer.id);
        }
        setLayerThumbVersion((v) => v + 1);
        scheduleBoardSave(updated, true);
        scheduleTimelapseCommitCapture(updated.id);
        requestRender();
        showToast(`「コマ枠」レイヤーを作成し、${rects.length} コマを挿入しました`);
      } finally {
        panelCanvas.width = 0;
        panelCanvas.height = 0;
      }
    },
    [
      commitActiveGradientDraft,
      commitActiveTransform,
      effectiveMaxLayers,
      requestRender,
      scheduleBoardSave,
      scheduleTimelapseCommitCapture,
      showToast,
    ]
  );

  // Step 11: Insert Drawing Auxiliary Guide Template (immediate new guide layer OR floating placement)
  const handleInsertDrawingGuide = useCallback(
    (options: DrawingGuideOptions) => {
      const engine = engineRef.current;
      const board = activeBoardRef.current;
      const book = activeBookRef.current;
      const page = activePageRef.current;
      if (!engine || !board || !book || !page) return;

      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }
      if (activeGradientDraftRef.current) {
        commitActiveGradientDraft(true);
      }

      const dims = resolvePageDimensions(book, page);
      const rendered = renderDrawingGuideToCanvas({
        pageWidth: dims.width,
        pageHeight: dims.height,
        options,
      });
      if (!rendered) {
        showToast('描画補助ガイドの生成に失敗しました');
        return;
      }

      if (options.insertMode === 'floating') {
        let targetLayer = board.layers.find(
          (l) => l.id === activeLayerIdRef.current
        );
        if (!targetLayer || !isLayerEditable(targetLayer, board.layers)) {
          targetLayer = board.layers.find((l) =>
            isLayerEditable(l, board.layers)
          );
        }
        if (!targetLayer) {
          rendered.canvas.width = 0;
          rendered.canvas.height = 0;
          showToast(
            '配置可能なレイヤーがありません（ロック・非表示を解除してください）'
          );
          return;
        }

        const cam = cameraRef.current;
        const {vw, vh} = viewportRef.current;
        let worldWidth = rendered.width;
        let worldHeight = rendered.height;
        let centerWorld: Point2D = {x: dims.width * 0.5, y: dims.height * 0.5};
        let initialRotation = 0;

        if (options.mode === 'proportion') {
          const maxFitW = (vw * 0.76) / Math.max(0.05, cam.zoom);
          const maxFitH = (vh * 0.78) / Math.max(0.05, cam.zoom);
          const fitScale = Math.min(
            1,
            maxFitW / Math.max(1, rendered.width),
            maxFitH / Math.max(1, rendered.height)
          );
          worldWidth = Math.max(48, rendered.width * fitScale);
          worldHeight = Math.max(48, rendered.height * fitScale);
          centerWorld = {x: cam.x, y: cam.y};
          initialRotation = normalizeAngleRad(-cam.rotation);
        }

        const started = engine.beginImageInsertTransform(
          targetLayer.id,
          rendered.canvas,
          worldWidth,
          worldHeight,
          centerWorld,
          initialRotation
        );
        if (!started) {
          rendered.canvas.width = 0;
          rendered.canvas.height = 0;
          showToast('ガイドの仮配置を開始できませんでした');
          return;
        }

        activeLayerIdRef.current = targetLayer.id;
        setActiveLayerId(targetLayer.id);
        setActivePopover(null);
        setDrawingGuideModalMode(null);

        activeSelectionRef.current = started.baseRegion;
        setActiveSelection(started.baseRegion);

        activeImageSourceRef.current = null;
        setActiveImageSource(null);
        setShowImageTrimModal(false);

        const session: ActiveTransformSession = {
          targetLayerIds: started.layerIds,
          sourceBounds: started.sourceBounds,
          originCenter: started.originCenter,
          initialCenter: {...centerWorld},
          initialRotation,
          transform: started.transform,
          mode: 'image',
        };
        clearTransformHistory();
        transformSessionRef.current = session;
        setTransformSession(session);
        requestRender();
        showToast(
          `${targetLayer.name}へ${rendered.suggestedName}を仮配置（移動・拡縮・回転後に「確定」）`
        );
        return;
      }

      // Immediate mode: create new guide layer (default 55% opacity) + stamp in 1 atomic Undo step
      if (board.layers.length >= effectiveMaxLayers) {
        rendered.canvas.width = 0;
        rendered.canvas.height = 0;
        showToast(`レイヤーは最大 ${effectiveMaxLayers} 枚までです`);
        return;
      }

      try {
        const beforeSnapshot: LayerStructureSnapshot = {
          layers: board.layers.map((l) => ({...l})),
          activeLayerId: activeLayerIdRef.current,
        };
        const activeIdx = board.layers.findIndex(
          (l) => l.id === activeLayerIdRef.current
        );
        const activeLayer = activeIdx >= 0 ? board.layers[activeIdx] : null;
        const targetParentId = activeLayer?.isFolder
          ? activeLayer.id
          : (activeLayer?.parentFolderId ?? '');
        const baseNew = createNextLayer(board.layers, targetParentId);
        const guideOpacity = Math.max(0.1, Math.min(1, options.layerOpacity));
        const newLayer: LayerConfig = {
          ...baseNew,
          name: rendered.suggestedName,
          opacity: guideOpacity,
          colorTag: '#38BDF8',
        };

        let draftLayers: LayerConfig[];
        if (activeLayer?.isFolder && activeIdx >= 0) {
          const expandedLayers = board.layers.map((l, idx) =>
            idx === activeIdx ? {...l, folderExpanded: true} : l
          );
          draftLayers = [
            ...expandedLayers.slice(0, activeIdx),
            newLayer,
            ...expandedLayers.slice(activeIdx),
          ];
        } else {
          const insertAt = activeIdx >= 0 ? activeIdx + 1 : board.layers.length;
          draftLayers = [
            ...board.layers.slice(0, insertAt),
            newLayer,
            ...board.layers.slice(insertAt),
          ];
        }
        const nextLayers = canonicalizeLayerTreeOrder(draftLayers);
        const afterSnapshot: LayerStructureSnapshot = {
          layers: nextLayers.map((l) => ({...l})),
          activeLayerId: newLayer.id,
        };

        engine.stampCanvasWithLayerStructureChange(
          newLayer.id,
          rendered.canvas,
          beforeSnapshot,
          afterSnapshot
        );
        engine.syncLayerMetadata(nextLayers);
        engine.invalidateCompositeCache();

        const updated: BoardRecord = {
          ...board,
          layers: nextLayers,
          updatedAt: Date.now(),
        };
        activeBoardRef.current = updated;
        setActiveBoard(updated);
        activeLayerIdRef.current = newLayer.id;
        setActiveLayerId(newLayer.id);
        selectedLayerIdsRef.current = [newLayer.id];
        setSelectedLayerIds([newLayer.id]);
        if (!pasteTargetManuallySetRef.current) {
          setPasteTargetLayerId(newLayer.id);
        }
        setLayerThumbVersion((v) => v + 1);
        scheduleBoardSave(updated, true);
        scheduleTimelapseCommitCapture(updated.id);
        requestRender();
        showToast(
          `「${newLayer.name}」レイヤーを挿入しました（不透明度 ${Math.round(
            guideOpacity * 100
          )}%）`
        );
      } finally {
        rendered.canvas.width = 0;
        rendered.canvas.height = 0;
      }
    },
    [
      clearTransformHistory,
      commitActiveGradientDraft,
      commitActiveTransform,
      effectiveMaxLayers,
      requestRender,
      scheduleBoardSave,
      scheduleTimelapseCommitCapture,
      showToast,
    ]
  );

  const handleCreateMangaNameThreeLayers = useCallback(() => {
    const engine = engineRef.current;
    const board = activeBoardRef.current;
    if (!engine || !board) return;

    if (transformSessionRef.current) {
      commitActiveTransform(true);
    }
    if (activeGradientDraftRef.current) {
      commitActiveGradientDraft(true);
    }

    // Bottom-to-top stacking order: ラフ・ネーム (bottom, sky-blue) -> コマ枠 (mid) -> メモ (top, amber)
    const desiredSpecs: ReadonlyArray<{name: string; colorTag: string}> = [
      {name: 'ラフ・ネーム', colorTag: '#38BDF8'},
      {name: 'コマ枠', colorTag: ''},
      {name: 'メモ', colorTag: '#F59E0B'},
    ];

    const existingByName = new Map<string, LayerConfig>();
    for (const l of board.layers) {
      if (!l.isFolder && !existingByName.has(l.name)) {
        existingByName.set(l.name, l);
      }
    }

    const missingSpecs = desiredSpecs.filter((s) => !existingByName.has(s.name));
    if (missingSpecs.length === 0) {
      const roughLayer = existingByName.get('ラフ・ネーム');
      if (roughLayer) {
        activeLayerIdRef.current = roughLayer.id;
        setActiveLayerId(roughLayer.id);
        selectedLayerIdsRef.current = [roughLayer.id];
        setSelectedLayerIds([roughLayer.id]);
      }
      showToast('ネーム用3層はすでに揃っています（「ラフ・ネーム」を選択）');
      return;
    }

    if (board.layers.length + missingSpecs.length > effectiveMaxLayers) {
      showToast(
        `レイヤー上限（最大 ${effectiveMaxLayers} 枚）を超えるため追加できません`
      );
      return;
    }

    const beforeSnapshot: LayerStructureSnapshot = {
      layers: board.layers.map((l) => ({...l})),
      activeLayerId: activeLayerIdRef.current,
    };

    const workingLayers = [...board.layers];
    const createdByName = new Map<string, LayerConfig>();
    for (const spec of missingSpecs) {
      const baseNew = createNextLayer(workingLayers, '');
      const created: LayerConfig = {
        ...baseNew,
        name: spec.name,
        colorTag: spec.colorTag,
      };
      workingLayers.push(created);
      createdByName.set(spec.name, created);
    }

    const nextLayers = canonicalizeLayerTreeOrder(workingLayers);
    const targetActiveLayer =
      createdByName.get('ラフ・ネーム') ??
      existingByName.get('ラフ・ネーム') ??
      nextLayers[nextLayers.length - 1];

    const afterSnapshot: LayerStructureSnapshot = {
      layers: nextLayers.map((l) => ({...l})),
      activeLayerId: targetActiveLayer.id,
    };

    // Single atomic Undo step for creating all missing rough layers
    engine.recordLayerStructureChange(beforeSnapshot, afterSnapshot);
    engine.syncLayerMetadata(nextLayers);
    engine.invalidateCompositeCache();

    const updated: BoardRecord = {
      ...board,
      layers: nextLayers,
      updatedAt: Date.now(),
    };
    activeBoardRef.current = updated;
    setActiveBoard(updated);
    activeLayerIdRef.current = targetActiveLayer.id;
    setActiveLayerId(targetActiveLayer.id);
    selectedLayerIdsRef.current = [targetActiveLayer.id];
    setSelectedLayerIds([targetActiveLayer.id]);
    if (!pasteTargetManuallySetRef.current) {
      setPasteTargetLayerId(targetActiveLayer.id);
    }
    setLayerThumbVersion((v) => v + 1);
    scheduleBoardSave(updated, true);
    requestRender();

    const createdNames = missingSpecs.map((s) => `「${s.name}」`).join('・');
    showToast(`${createdNames}を作成し、「ラフ・ネーム」を選択しました`);
  }, [
    commitActiveGradientDraft,
    commitActiveTransform,
    effectiveMaxLayers,
    requestRender,
    scheduleBoardSave,
    showToast,
  ]);

  const handleImportPsdFile = useCallback(
    async (file: File) => {
      const adapter = storageAdapterRef.current;
      const engine = engineRef.current;
      if (!adapter || !engine) return;
      try {
        setStorageBusyMessage(`「${file.name}」のPSDを解析・読み込み中...`);
        await engine.flushDirtyTiles();
        if (activeBoardRef.current) {
          persistBoardMetadata(activeBoardRef.current, true);
        }

        const imported = await importPsdFile(file);
        const {book, firstPage} = createNewSketchbook({
          title: imported.title,
          pageWidth: imported.width,
          pageHeight: imported.height,
          sizePreset: 'custom',
          dpi: imported.dpi,
          defaultBackgroundColor: imported.backgroundColor,
        });
        firstPage.layers = imported.layers;

        await adapter.saveBook(book);
        await adapter.savePage(firstPage);

        const allTiles: TileRecord[] = [];
        for (const [layerId, layerCanvas] of imported.layerCanvases.entries()) {
          try {
            const recs = await engine.sliceCanvasToTileRecords(
              firstPage.id,
              layerId,
              layerCanvas
            );
            allTiles.push(...recs);
          } finally {
            layerCanvas.width = 0;
            layerCanvas.height = 0;
          }
        }
        if (allTiles.length > 0) {
          await adapter.savePageTilesBatch(book.id, firstPage.id, allTiles, []);
        }

        const refreshed = await adapter.listBooks();
        setSketchbooks(refreshed);
        await openSketchbookPage(adapter, book, firstPage.id);
        setShowBoardDrawer(false);

        const extraNotes: string[] = [];
        if (imported.wasRescaled) {
          extraNotes.push(`${imported.width}×${imported.height}へ自動フィット`);
        }
        if (imported.truncatedLayerCount > 0) {
          extraNotes.push(
            `上限超過のため ${imported.truncatedLayerCount} 層を省略`
          );
        }
        const suffix =
          extraNotes.length > 0 ? `（${extraNotes.join('・')}）` : '';
        showToast(
          `PSD「${book.title}」（${imported.layers.length}層・${imported.dpi}dpi）を読み込みました${suffix}`
        );
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : 'PSDファイルの読み込みに失敗しました'
        );
      } finally {
        setStorageBusyMessage(null);
      }
    },
    [openSketchbookPage, persistBoardMetadata, showToast]
  );

  const handleExportAllPagesSequential = useCallback(
    async (options: SequentialExportOptions) => {
      const adapter = storageAdapterRef.current;
      const book = activeBookRef.current;
      const engine = engineRef.current;
      if (!adapter || !book || !engine) return;

      try {
        await engine.flushDirtyTiles();
        if (activeBoardRef.current) {
          persistBoardMetadata(activeBoardRef.current, true);
        }

        const total = book.pageIds.length;
        const padWidth = total >= 1000 ? 4 : 3;
        const ext = options.format === 'jpeg' ? 'jpg' : 'png';
        const dpi = resolveBookDpi(book);
        const entries: Array<{name: string; data: Uint8Array}> = [];

        for (let i = 0; i < total; i++) {
          const pageId = book.pageIds[i];
          options.onProgress(i + 1, total);
          // Yield a frame so the progress bar updates smoothly
          await new Promise<void>((resolve) => window.setTimeout(resolve, 0));

          let blob: Blob;
          if (pageId === activePageRef.current?.id && activeBoardRef.current) {
            const curTombo = resolvePageTombo(book, activePageRef.current);
            const exported = await engine.exportFullPageImage({
              layers: activeBoardRef.current.layers,
              format: options.format,
              includeBackground: options.includeBackground,
              backgroundColor: activeBoardRef.current.backgroundColor,
              grid: resolveBoardGridSettings(activeBoardRef.current.grid),
              includeGrid: options.includeGrid,
              tomboOverlay: {
                tombo: curTombo,
                dpi,
                isSpread: Boolean(activePageRef.current.isSpread),
              },
              includeTombo: Boolean(options.includeTombo && curTombo.enabled),
              dpi,
              jpegQuality: options.jpegQuality,
            });
            blob = exported.blob;
          } else {
            const page = await adapter.loadPage(book.id, pageId);
            const tiles = await adapter.loadPageTiles(book.id, pageId);
            const pageDims = resolvePageDimensions(book, page);
            const pageTombo = resolvePageTombo(book, page);
            blob = await engine.exportArbitraryPageFromTiles({
              pageWidth: pageDims.width,
              pageHeight: pageDims.height,
              layers: page?.layers ?? createDefaultLayers(),
              backgroundColor:
                page?.backgroundColor || book.defaultBackgroundColor || '#FFFFFF',
              grid: resolveBoardGridSettings(page?.grid ?? book.defaultGrid),
              includeBackground: options.includeBackground,
              includeGrid: options.includeGrid,
              tomboOverlay: {
                tombo: pageTombo,
                dpi,
                isSpread: Boolean(page?.isSpread),
              },
              includeTombo: Boolean(options.includeTombo && pageTombo.enabled),
              format: options.format,
              jpegQuality: options.jpegQuality,
              dpi,
              tiles,
            });
          }

          const arrBuf = await blob.arrayBuffer();
          entries.push({
            name: `${String(i + 1).padStart(padWidth, '0')}.${ext}`,
            data: new Uint8Array(arrBuf),
          });
        }

        const zipBlob = createZipBlob(entries);
        const safeTitle =
          book.title.replace(/[\\/:*?"<>|]/g, '_').trim() || 'shirobook';
        const url = URL.createObjectURL(zipBlob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `${safeTitle}_pages_${ext}.zip`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
        showToast(
          `全 ${total} ページを連番 ${ext.toUpperCase()} ZIP で書き出しました`
        );
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : '全ページ連番ZIP書き出しに失敗しました'
        );
      }
    },
    [persistBoardMetadata, showToast]
  );

  const handlePrintBookPdf = useCallback(async () => {
    const adapter = storageAdapterRef.current;
    const book = activeBookRef.current;
    const engine = engineRef.current;
    if (!adapter || !book || !engine) return;
    try {
      setStorageBusyMessage('印刷 / PDF 用データを準備中...');
      await engine.flushDirtyTiles();
      if (activeBoardRef.current) {
        persistBoardMetadata(activeBoardRef.current, true);
      }

      const dpi = resolveBookDpi(book);
      const pageImages: string[] = [];
      for (const pageId of book.pageIds) {
        if (pageId === activePageRef.current?.id && activeBoardRef.current) {
          const curTombo = resolvePageTombo(book, activePageRef.current);
          const exported = await engine.exportFullPageImage({
            layers: activeBoardRef.current.layers,
            format: 'png',
            includeBackground: true,
            backgroundColor: activeBoardRef.current.backgroundColor,
            grid: resolveBoardGridSettings(activeBoardRef.current.grid),
            includeGrid: false,
            tomboOverlay: {
              tombo: curTombo,
              dpi,
              isSpread: Boolean(activePageRef.current.isSpread),
            },
            includeTombo: Boolean(curTombo.enabled && curTombo.showOnExport),
          });
          pageImages.push(exported.previewUrl);
        } else {
          const page = await adapter.loadPage(book.id, pageId);
          if (page?.thumbnailDataUrl) {
            pageImages.push(page.thumbnailDataUrl);
          } else {
            const blank = document.createElement('canvas');
            blank.width = 64;
            blank.height = 64;
            const bctx = blank.getContext('2d');
            if (bctx) {
              bctx.fillStyle = page?.backgroundColor || '#FFFFFF';
              bctx.fillRect(0, 0, 64, 64);
            }
            pageImages.push(blank.toDataURL('image/png'));
          }
        }
      }

      const activeDims = resolvePageDimensions(book, activePageRef.current);
      const isLandscape = activeDims.width > activeDims.height;
      const iframe = document.createElement('iframe');
      iframe.style.position = 'fixed';
      iframe.style.right = '0';
      iframe.style.bottom = '0';
      iframe.style.width = '0';
      iframe.style.height = '0';
      iframe.style.border = '0';
      document.body.appendChild(iframe);

      const doc = iframe.contentDocument;
      if (doc) {
        doc.open();
        doc.write(`<!doctype html><html><head><title>${book.title.replace(/</g, '&lt;')}</title><style>
          @page { size: ${isLandscape ? 'landscape' : 'portrait'}; margin: 0; }
          html, body { margin: 0; padding: 0; background: #fff; }
          .sheet { width: 100vw; height: 100vh; display: flex; align-items: center; justify-content: center; page-break-after: always; break-after: page; }
          .sheet:last-child { page-break-after: auto; break-after: auto; }
          img { max-width: 100%; max-height: 100%; object-fit: contain; }
        </style></head><body>${pageImages
          .map((src) => `<div class="sheet"><img src="${src}" /></div>`)
          .join('')}</body></html>`);
        doc.close();
        window.setTimeout(() => {
          try {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
          } finally {
            window.setTimeout(() => {
              if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
            }, 3000);
          }
        }, 250);
      }
    } catch {
      showToast('印刷データの生成に失敗しました');
    } finally {
      setStorageBusyMessage(null);
    }
  }, [persistBoardMetadata, showToast]);

  const commitLayerTreeReorder = useCallback(
    (board: BoardRecord, nextLayers: LayerConfig[]) => {
      const changed =
        nextLayers.length !== board.layers.length ||
        nextLayers.some(
          (l, i) =>
            l.id !== board.layers[i]?.id ||
            (l.parentFolderId ?? '') !==
              (board.layers[i]?.parentFolderId ?? '')
        );
      if (!changed) return;

      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }
      const beforeSnapshot: LayerStructureSnapshot = {
        layers: board.layers.map((l) => ({...l})),
        activeLayerId: activeLayerIdRef.current,
      };
      const afterSnapshot: LayerStructureSnapshot = {
        layers: nextLayers.map((l) => ({...l})),
        activeLayerId: activeLayerIdRef.current,
      };
      engineRef.current?.recordLayerStructureChange(
        beforeSnapshot,
        afterSnapshot
      );
      const updated: BoardRecord = {
        ...board,
        layers: nextLayers,
        updatedAt: Date.now(),
      };
      engineRef.current?.syncLayerMetadata(nextLayers);
      engineRef.current?.invalidateCompositeCache();
      activeBoardRef.current = updated;
      setActiveBoard(updated);
      scheduleBoardSave(updated, true);
      requestRender();
    },
    [commitActiveTransform, requestRender, scheduleBoardSave]
  );

  const handleMoveLayersByDrop = useCallback(
    (
      movedIds: readonly LayerId[],
      targetId: LayerId | null,
      placement: LayerDropPlacement
    ) => {
      const board = activeBoardRef.current;
      if (!board || movedIds.length === 0) return;
      const roots = deduplicateSelectedLayerRoots(movedIds, board.layers);
      if (roots.length === 0) return;
      if (
        roots.some((rid) => {
          const layer = board.layers.find((l) => l.id === rid);
          return !layer || isLayerEffectivelyLocked(layer, board.layers);
        })
      ) {
        return;
      }
      const nextLayers = moveLayerBlocksByDrop(
        board.layers,
        roots,
        targetId,
        placement
      );
      commitLayerTreeReorder(board, nextLayers);
    },
    [commitLayerTreeReorder]
  );

  const handleMoveLayerByDrop = useCallback(
    (
      movedId: LayerId,
      targetId: LayerId | null,
      placement: LayerDropPlacement
    ) => {
      const ids =
        selectedLayerIdsRef.current.length > 1 &&
        selectedLayerIdsRef.current.includes(movedId)
          ? selectedLayerIdsRef.current
          : [movedId];
      handleMoveLayersByDrop(ids, targetId, placement);
    },
    [handleMoveLayersByDrop]
  );

  const handleReorderLayer = useCallback(
    (sourceId: LayerId, targetIndex: number) => {
      const board = activeBoardRef.current;
      if (!board) return;
      const fromIdx = board.layers.findIndex((l) => l.id === sourceId);
      if (fromIdx < 0) return;
      if (isLayerEffectivelyLocked(board.layers[fromIdx], board.layers)) return;
      const clampedTarget = Math.max(
        0,
        Math.min(board.layers.length - 1, targetIndex)
      );
      if (fromIdx === clampedTarget) return;

      const targetLayer = board.layers[clampedTarget];
      if (!targetLayer || targetLayer.id === sourceId) return;
      const placement: LayerDropPlacement =
        clampedTarget > fromIdx ? 'aboveTarget' : 'belowTarget';
      const nextLayers = moveLayerBlockByDrop(
        board.layers,
        sourceId,
        targetLayer.id,
        placement
      );
      commitLayerTreeReorder(board, nextLayers);
    },
    [commitLayerTreeReorder]
  );

  const handleMoveLayer = useCallback(
    (id: LayerId, direction: 'up' | 'down') => {
      const board = activeBoardRef.current;
      if (!board) return;
      const isBatch =
        selectedLayerIdsRef.current.length > 1 &&
        selectedLayerIdsRef.current.includes(id);
      if (isBatch) {
        const roots = deduplicateSelectedLayerRoots(
          selectedLayerIdsRef.current,
          board.layers
        );
        if (
          roots.some((rid) => {
            const layer = board.layers.find((l) => l.id === rid);
            return !layer || isLayerEffectivelyLocked(layer, board.layers);
          })
        ) {
          return;
        }
        const nextLayers = stepMoveLayerBlocks(
          board.layers,
          roots,
          direction === 'up'
        );
        commitLayerTreeReorder(board, nextLayers);
        return;
      }
      const target = board.layers.find((l) => l.id === id);
      if (!target || isLayerEffectivelyLocked(target, board.layers)) return;
      const nextLayers = stepMoveLayerBlock(
        board.layers,
        id,
        direction === 'up'
      );
      commitLayerTreeReorder(board, nextLayers);
    },
    [commitLayerTreeReorder]
  );

  const handleHasLayerPixels = useCallback((id: LayerId): boolean => {
    const engine = engineRef.current;
    const board = activeBoardRef.current;
    if (!engine) return false;
    if (board) {
      const idx = board.layers.findIndex((l) => l.id === id);
      if (idx >= 0 && board.layers[idx].isFolder) {
        const {start, end} = collectLayerSubtreeRange(idx, board.layers);
        for (let i = start; i < end; i++) {
          if (!board.layers[i].isFolder && engine.hasLayerPixels(board.layers[i].id)) {
            return true;
          }
        }
        return false;
      }
    }
    return engine.hasLayerPixels(id);
  }, []);

  const applyBatchLayerAttributeChange = useCallback(
    (
      id: LayerId,
      updater: (layer: LayerConfig, targetSet: ReadonlySet<LayerId>) => LayerConfig,
      options?: {invalidateComposite?: boolean; recordHistoryOnBatch?: boolean}
    ) => {
      const board = activeBoardRef.current;
      if (!board) return;
      const isBatch =
        selectedLayerIdsRef.current.length > 1 &&
        selectedLayerIdsRef.current.includes(id);
      const targetSet = new Set<LayerId>(
        isBatch ? selectedLayerIdsRef.current : [id]
      );
      const beforeSnapshot: LayerStructureSnapshot | null =
        isBatch && options?.recordHistoryOnBatch
          ? {
              layers: board.layers.map((l) => ({...l})),
              activeLayerId: activeLayerIdRef.current,
            }
          : null;
      const nextLayers = board.layers.map((l) => updater(l, targetSet));
      if (beforeSnapshot) {
        engineRef.current?.recordLayerStructureChange(beforeSnapshot, {
          layers: nextLayers.map((l) => ({...l})),
          activeLayerId: activeLayerIdRef.current,
        });
      }
      const updated: BoardRecord = {
        ...board,
        layers: nextLayers,
        updatedAt: Date.now(),
      };
      activeBoardRef.current = updated;
      setActiveBoard(updated);
      engineRef.current?.syncLayerMetadata(nextLayers);
      if (options?.invalidateComposite !== false) {
        engineRef.current?.invalidateCompositeCache();
      }
      scheduleBoardSave(updated, true);
      requestRender();
    },
    [requestRender, scheduleBoardSave]
  );

  const handleToggleLayerVisibility = useCallback(
    (id: LayerId) => {
      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }
      const board = activeBoardRef.current;
      const clicked = board?.layers.find((l) => l.id === id);
      if (!clicked) return;
      const nextVisible = !clicked.visible;
      applyBatchLayerAttributeChange(
        id,
        (l, targetSet) => (targetSet.has(l.id) ? {...l, visible: nextVisible} : l),
        {recordHistoryOnBatch: true}
      );
      if (activeBoardRef.current) {
        scheduleTimelapseCommitCapture(activeBoardRef.current.id);
      }
    },
    [
      applyBatchLayerAttributeChange,
      commitActiveTransform,
      scheduleTimelapseCommitCapture,
    ]
  );

  const handleToggleLayerLock = useCallback(
    (id: LayerId) => {
      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }
      const board = activeBoardRef.current;
      const clicked = board?.layers.find((l) => l.id === id);
      if (!clicked) return;
      const nextLocked = !clicked.locked;
      applyBatchLayerAttributeChange(
        id,
        (l, targetSet) => (targetSet.has(l.id) ? {...l, locked: nextLocked} : l),
        {invalidateComposite: false, recordHistoryOnBatch: true}
      );
    },
    [applyBatchLayerAttributeChange, commitActiveTransform]
  );

  const handleChangeLayerOpacity = useCallback(
    (id: LayerId, opacity: number) => {
      applyBatchLayerAttributeChange(id, (l, targetSet) =>
        targetSet.has(l.id) ? {...l, opacity} : l
      );
    },
    [applyBatchLayerAttributeChange]
  );

  const handleChangeLayerBlendMode = useCallback(
    (id: LayerId, blendMode: LayerBlendMode) => {
      applyBatchLayerAttributeChange(
        id,
        (l, targetSet) => (targetSet.has(l.id) ? {...l, blendMode} : l),
        {recordHistoryOnBatch: true}
      );
    },
    [applyBatchLayerAttributeChange]
  );

  const handleToggleLayerClip = useCallback(
    (id: LayerId) => {
      const board = activeBoardRef.current;
      const clicked = board?.layers.find((l) => l.id === id);
      if (!clicked) return;
      const nextClip = !clicked.clipToBelow;
      applyBatchLayerAttributeChange(
        id,
        (l, targetSet) =>
          targetSet.has(l.id) ? {...l, clipToBelow: nextClip} : l,
        {recordHistoryOnBatch: true}
      );
    },
    [applyBatchLayerAttributeChange]
  );

  const handleToggleLayerAlphaLock = useCallback(
    (id: LayerId) => {
      const board = activeBoardRef.current;
      const clicked = board?.layers.find((l) => l.id === id);
      if (!clicked) return;
      const nextAlphaLock = !clicked.alphaLock;
      applyBatchLayerAttributeChange(
        id,
        (l, targetSet) =>
          targetSet.has(l.id) && !l.isFolder
            ? {...l, alphaLock: nextAlphaLock}
            : l,
        {invalidateComposite: false, recordHistoryOnBatch: true}
      );
    },
    [applyBatchLayerAttributeChange]
  );

  const handleToggleFolderExpanded = useCallback(
    (id: LayerId) => {
      updateActiveBoardLayers(
        (l) =>
          l.id === id && l.isFolder
            ? {...l, folderExpanded: !(l.folderExpanded !== false)}
            : l,
        {invalidateComposite: false}
      );
    },
    [updateActiveBoardLayers]
  );

  const handleChangeLayerColorTag = useCallback(
    (id: LayerId, colorTag: string) => {
      applyBatchLayerAttributeChange(
        id,
        (l, targetSet) => (targetSet.has(l.id) ? {...l, colorTag} : l),
        {invalidateComposite: false, recordHistoryOnBatch: true}
      );
    },
    [applyBatchLayerAttributeChange]
  );

  const handleRenameLayer = useCallback(
    (id: LayerId, newName: string) => {
      updateActiveBoardLayers(
        (l) => (l.id === id ? {...l, name: newName} : l),
        {invalidateComposite: false}
      );
    },
    [updateActiveBoardLayers]
  );

  const handleClearLayer = useCallback(
    (id: LayerId) => {
      const board = activeBoardRef.current;
      if (!board) return;
      const targetRoots =
        selectedLayerIdsRef.current.length > 1 &&
        selectedLayerIdsRef.current.includes(id)
          ? selectedLayerIdsRef.current
          : [id];

      const expandedIds = collectSelectedSubtreeIds(targetRoots, board.layers);
      const clearableIds = board.layers
        .filter(
          (l) =>
            expandedIds.has(l.id) &&
            !l.isFolder &&
            !isLayerEffectivelyLocked(l, board.layers)
        )
        .map((l) => l.id);

      if (clearableIds.length === 0) {
        const singleTarget =
          targetRoots.length === 1
            ? board.layers.find((l) => l.id === targetRoots[0])
            : null;
        if (
          singleTarget &&
          !singleTarget.isFolder &&
          isLayerEffectivelyLocked(singleTarget, board.layers)
        ) {
          showToast(
            `${singleTarget.name} はロック中です（解除後にクリアできます）`
          );
        } else {
          showToast(
            'クリア可能な通常レイヤーがありません（ロック状態を確認してください）'
          );
        }
        return;
      }

      if (transformSessionRef.current) {
        clearImageQueue();
        cancelActiveTransform();
      }

      const activeSelection = activeSelectionRef.current;
      if (activeSelection) {
        const touched =
          engineRef.current?.clearSelection(clearableIds, activeSelection) ?? 0;
        if (touched > 0) {
          setLayerThumbVersion((v) => v + 1);
          scheduleTimelapseCommitCapture(board.id);
        }
        requestRender();
        showToast(
          touched > 0
            ? clearableIds.length > 1
              ? `${clearableIds.length}枚のレイヤーの選択範囲内を消去しました`
              : '選択範囲内を消去しました'
            : '選択範囲内に消去対象の描画がありません'
        );
        return;
      }

      const cleared =
        engineRef.current?.clearLayersWithHistory(clearableIds) ?? false;
      if (cleared) {
        setLayerThumbVersion((v) => v + 1);
        scheduleTimelapseCommitCapture(board.id);
      }
      requestRender();
      showToast(
        cleared
          ? clearableIds.length > 1
            ? `${clearableIds.length}枚のレイヤーの描画をクリアしました`
            : 'レイヤーの描画をクリアしました'
          : 'クリア対象の描画がありません'
      );
    },
    [
      cancelActiveTransform,
      clearImageQueue,
      requestRender,
      scheduleTimelapseCommitCapture,
      showToast,
    ]
  );

  // Selection Action Bar Operations
  const ensureActiveLayerEditable = useCallback((): boolean => {
    const board = activeBoardRef.current;
    if (!board) return false;
    const layer = board.layers.find((l) => l.id === activeLayerIdRef.current);
    if (!layer) return false;
    if (layer.isFolder) {
      showToast(
        'フォルダには直接編集できません（中のレイヤーを選択してください）'
      );
      return false;
    }
    if (!isLayerEffectivelyVisible(layer, board.layers)) {
      showToast(`${layer.name} は非表示です（表示ONで編集できます）`);
      return false;
    }
    if (isLayerEffectivelyLocked(layer, board.layers)) {
      showToast(`${layer.name} はロック中です（ロック解除で編集できます）`);
      return false;
    }
    return true;
  }, [showToast]);

  const resolveEditableSelectionTargets = useCallback((): LayerId[] => {
    const board = activeBoardRef.current;
    if (!board) return [];
    const scope = selectionLayerScopeRef.current;
    if (scope === 'active') {
      return ensureActiveLayerEditable() ? [activeLayerIdRef.current] : [];
    }
    const targets = resolveSelectionTargetLayerIds(
      board.layers,
      activeLayerIdRef.current,
      scope,
      selectionCustomLayerIdsRef.current
    );
    if (targets.length === 0) {
      showToast(
        scope === 'visible'
          ? '編集可能な表示レイヤーがありません（非表示・ロック中は保護）'
          : '反映先に編集可能なレイヤーがありません（非表示・ロック中は保護）'
      );
    }
    return targets;
  }, [ensureActiveLayerEditable, showToast]);

  const handleEnterTransform = useCallback(
    (mode: 'move' | 'duplicate' = 'move'): ActiveTransformSession | null => {
      const targets = resolveEditableSelectionTargets();
      if (targets.length === 0) return null;
      const engine = engineRef.current;
      const region = activeSelectionRef.current;
      if (!engine || !region) return null;

      const initialOffset =
        mode === 'duplicate'
          ? {
              x: 16 / Math.max(0.25, cameraRef.current.zoom),
              y: 16 / Math.max(0.25, cameraRef.current.zoom),
            }
          : undefined;

      const started = engine.beginSelectionTransform(
        targets,
        region,
        mode,
        initialOffset
      );
      if (!started) return null;

      const session: ActiveTransformSession = {
        targetLayerIds: started.layerIds,
        sourceBounds: started.sourceBounds,
        originCenter: started.originCenter,
        initialCenter: {
          x: started.transform.centerX,
          y: started.transform.centerY,
        },
        transform: started.transform,
        mode,
      };
      clearTransformHistory();
      transformSessionRef.current = session;
      setTransformSession(session);
      requestRender();

      if (mode === 'duplicate') {
        showToast(
          started.layerIds.length > 1
            ? `${started.layerIds.length}枚のレイヤーを複製しました（ドラッグで配置・確定）`
            : '選択範囲を複製しました（ドラッグで配置・確定）'
        );
      }
      return session;
    },
    [
      clearTransformHistory,
      requestRender,
      resolveEditableSelectionTargets,
      showToast,
    ]
  );

  const handleCopyOrCutSelection = useCallback(
    (mode: 'copy' | 'cut') => {
      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }
      const engine = engineRef.current;
      const board = activeBoardRef.current;
      const region = activeSelectionRef.current;
      if (!engine || !board) return;
      if (!region) {
        if (mode === 'copy') {
          const selectedRoots = deduplicateSelectedLayerRoots(
            selectedLayerIdsRef.current,
            board.layers
          );
          if (selectedRoots.length > 1) {
            copiedFolderRef.current = {
              boardId: board.id,
              rootIds: selectedRoots,
              copiedAt: Date.now(),
            };
            showToast(
              `選択した${selectedRoots.length}項目をコピーしました（Cmd/Ctrl+V で構造ごと複製）`
            );
            return;
          }
          const activeObj = board.layers.find(
            (l) => l.id === activeLayerIdRef.current
          );
          if (activeObj?.isFolder) {
            copiedFolderRef.current = {
              boardId: board.id,
              rootIds: [activeObj.id],
              copiedAt: Date.now(),
            };
            showToast(
              `フォルダ「${activeObj.name}」をコピーしました（Cmd/Ctrl+V で構造ごと複製）`
            );
            return;
          }
        }
        showToast(
          mode === 'cut'
            ? '選択範囲を作成してから切り取ってください'
            : '選択範囲を作成してからコピーしてください'
        );
        return;
      }
      copiedFolderRef.current = null;

      const targets = resolveEditableSelectionTargets();
      if (targets.length === 0) return;

      let sourceTitle = board.title?.trim() || 'スケッチブック';
      if (activeBookRef.current) {
        const book = activeBookRef.current;
        const pageIndex = book.pageIds.indexOf(board.id);
        const pageNum = pageIndex >= 0 ? pageIndex + 1 : 1;
        sourceTitle = `${book.title?.trim() || 'スケッチブック'} · P.${pageNum}`;
      }

      const extracted = engine.extractSelectionClipboard(
        targets,
        board.layers,
        region,
        board.id,
        mode,
        {
          title: sourceTitle,
          mode: 'sketchbook',
        }
      );
      if (!extracted) {
        showToast('選択範囲に描画がありません');
        return;
      }

      clipboardRef.current = extracted;
      setClipboard(extracted);
      pasteTargetManuallySetRef.current = false;
      void saveSharedClipboard(extracted, {writeToOsClipboard: true});

      const activeLayerObj = board.layers.find(
        (l) => l.id === activeLayerIdRef.current
      );
      const defaultPasteLayer =
        (activeLayerObj && isLayerEditable(activeLayerObj, board.layers)
          ? activeLayerObj
          : board.layers.find((l) => isLayerEditable(l, board.layers))) ??
        board.layers[0];
      if (defaultPasteLayer) {
        pasteTargetLayerIdRef.current = defaultPasteLayer.id;
        setPasteTargetLayerId(defaultPasteLayer.id);
      }

      if (mode === 'cut') {
        requestRender();
      }

      if (mode === 'cut') {
        showToast(
          extracted.sourceLayerCount > 1
            ? `${extracted.sourceLayerCount}層を統合して切り取りました`
            : '選択範囲を切り取りました'
        );
      } else {
        showToast(
          extracted.sourceLayerCount > 1
            ? `${extracted.sourceLayerCount}層を統合してコピーしました`
            : '選択範囲をコピーしました'
        );
      }
    },
    [
      commitActiveTransform,
      requestRender,
      resolveEditableSelectionTargets,
      showToast,
    ]
  );

  const handleCopySelection = useCallback(() => {
    handleCopyOrCutSelection('copy');
  }, [handleCopyOrCutSelection]);

  const handleCutSelection = useCallback(() => {
    handleCopyOrCutSelection('cut');
  }, [handleCopyOrCutSelection]);

  const handlePasteFromClipboard = useCallback(
    (
      explicitLayerId?: LayerId,
      explicitClipboard?: ClipboardSelectionData
    ): boolean => {
      const clip = explicitClipboard ?? clipboardRef.current;
      const board = activeBoardRef.current;
      const engine = engineRef.current;
      if (!board || !engine) return false;
      if (!clip) {
        showToast('クリップボードが空です');
        return false;
      }

      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }

      const preferredId = explicitLayerId ?? pasteTargetLayerIdRef.current;
      let targetLayer = board.layers.find((l) => l.id === preferredId);
      const activeLayerObj = board.layers.find(
        (l) => l.id === activeLayerIdRef.current
      );

      // If the active item is a folder (and user didn't pick another explicit raster layer),
      // auto-create a child raster layer inside that folder and paste onto it.
      if (
        (!explicitLayerId &&
          !pasteTargetManuallySetRef.current &&
          activeLayerObj?.isFolder) ||
        targetLayer?.isFolder
      ) {
        const folderTarget = targetLayer?.isFolder
          ? targetLayer
          : activeLayerObj!;
        const autoCreated = createAutoChildLayerInFolder(folderTarget.id);
        if (!autoCreated) return false;
        targetLayer = autoCreated;
      } else if (!targetLayer) {
        targetLayer =
          (activeLayerObj && isLayerEditable(activeLayerObj, board.layers)
            ? activeLayerObj
            : board.layers.find((l) => isLayerEditable(l, board.layers))) ??
          board.layers.find((l) => !l.isFolder) ??
          board.layers[0];
      }
      const latestBoard = activeBoardRef.current ?? board;
      if (!targetLayer) return false;
      if (targetLayer.isFolder) {
        const autoCreated = createAutoChildLayerInFolder(targetLayer.id);
        if (!autoCreated) return false;
        targetLayer = autoCreated;
      }
      const latestLayers = (activeBoardRef.current ?? latestBoard).layers;
      if (!isLayerEffectivelyVisible(targetLayer, latestLayers)) {
        showToast(
          `${targetLayer.name} は非表示です（貼り付け先を変更してください）`
        );
        return false;
      }
      if (isLayerEffectivelyLocked(targetLayer, latestLayers)) {
        showToast(
          `${targetLayer.name} はロック中です（貼り付け先を変更してください）`
        );
        return false;
      }

      const cam = cameraRef.current;
      const {vw, vh} = viewportRef.current;
      let pasteCenterWorld: Point2D = {x: cam.x, y: cam.y};
      let initialScale = 1;

      if (clip.sourceBoardId === board.id) {
        const originScreen = worldToScreen(
          clip.originCenter.x,
          clip.originCenter.y,
          vw,
          vh,
          cam
        );
        const margin = 40;
        const isOriginVisible =
          originScreen.x >= margin &&
          originScreen.x <= vw - margin &&
          originScreen.y >= margin &&
          originScreen.y <= vh - margin;

        if (isOriginVisible) {
          if (clip.wasCut) {
            pasteCenterWorld = {...clip.originCenter};
          } else {
            const offsetWorld = 16 / Math.max(0.25, cam.zoom);
            pasteCenterWorld = {
              x: clip.originCenter.x + offsetWorld,
              y: clip.originCenter.y + offsetWorld,
            };
          }
        }
      } else {
        // Cross-board / cross-book / cross-page / external OS clipboard:
        // Place at viewport center (clamped onto page bounds in ShiroBook),
        // and non-destructively shrink ONLY when larger than the visible canvas/page.
        const book = activeBookRef.current;
        const pageDims = book
          ? resolvePageDimensions(book, activePageRef.current)
          : null;
        if (pageDims) {
          const marginX = Math.min(pageDims.width * 0.15, 64);
          const marginY = Math.min(pageDims.height * 0.15, 64);
          pasteCenterWorld = {
            x: Math.max(
              marginX,
              Math.min(pageDims.width - marginX, pasteCenterWorld.x)
            ),
            y: Math.max(
              marginY,
              Math.min(pageDims.height - marginY, pasteCenterWorld.y)
            ),
          };
        }

        const clipWorldW = Math.max(
          1,
          clip.sourceBounds.maxX - clip.sourceBounds.minX
        );
        const clipWorldH = Math.max(
          1,
          clip.sourceBounds.maxY - clip.sourceBounds.minY
        );
        const visWorldW = vw / Math.max(0.05, cam.zoom);
        const visWorldH = vh / Math.max(0.05, cam.zoom);
        const maxFitW = pageDims
          ? Math.min(visWorldW * 0.82, pageDims.width * 0.88)
          : visWorldW * 0.82;
        const maxFitH = pageDims
          ? Math.min(visWorldH * 0.82, pageDims.height * 0.88)
          : visWorldH * 0.82;
        const rawScale = Math.min(
          1,
          maxFitW / clipWorldW,
          maxFitH / clipWorldH
        );
        if (Number.isFinite(rawScale) && rawScale > 0) {
          initialScale = Math.max(0.05, Math.min(1, rawScale));
        }
      }

      const started = engine.beginPasteTransform(
        targetLayer.id,
        clip,
        pasteCenterWorld,
        initialScale
      );
      if (!started) return false;

      activeLayerIdRef.current = targetLayer.id;
      setActiveLayerId(targetLayer.id);
      pasteTargetLayerIdRef.current = targetLayer.id;
      setPasteTargetLayerId(targetLayer.id);

      // Update React selection outline to match pasted shape while engine keeps previousSelectionMask for Cancel
      activeSelectionRef.current = clip.baseRegion;
      setActiveSelection(clip.baseRegion);

      const session: ActiveTransformSession = {
        targetLayerIds: started.layerIds,
        sourceBounds: started.sourceBounds,
        originCenter: started.originCenter,
        initialCenter: {...pasteCenterWorld},
        transform: started.transform,
        mode: 'paste',
      };
      clearTransformHistory();
      transformSessionRef.current = session;
      setTransformSession(session);
      requestRender();
      showToast(
        initialScale < 0.995
          ? `${targetLayer.name}へペーストしました（サイズ自動調整・確定で反映）`
          : `${targetLayer.name}へペーストしました（位置調整後に確定）`
      );
      return true;
    },
    [
      clearTransformHistory,
      commitActiveTransform,
      createAutoChildLayerInFolder,
      requestRender,
      showToast,
    ]
  );

  const tryPasteCopiedFolder = useCallback((): boolean => {
    const copied = copiedFolderRef.current;
    const board = activeBoardRef.current;
    if (!copied || !board) return false;
    if (copied.boardId !== board.id) {
      copiedFolderRef.current = null;
      return false;
    }
    const rasterClip = clipboardRef.current;
    if (rasterClip && rasterClip.copiedAt > copied.copiedAt) {
      return false;
    }
    const validRootIds = copied.rootIds.filter((rid) =>
      board.layers.some((l) => l.id === rid)
    );
    if (validRootIds.length === 0) {
      copiedFolderRef.current = null;
      return false;
    }
    handleDuplicateLayer(validRootIds);
    return true;
  }, [handleDuplicateLayer]);

  const handlePasteFromOsClipboard = useCallback(async () => {
    const result = await readOsClipboardImageBlob();
    if (result.status === 'ok') {
      const current = clipboardRef.current;
      if (
        current &&
        isLikelySelfWrittenOsClipboardImage(result.blob.size, current.copiedAt)
      ) {
        handlePasteFromClipboard(undefined, current);
        return;
      }
      const decoded = await decodeImageBlobToClipboardData(
        result.blob,
        'OSクリップボード'
      );
      if (decoded) {
        clipboardRef.current = decoded;
        setClipboard(decoded);
        void saveSharedClipboard(decoded, {writeToOsClipboard: false});
        handlePasteFromClipboard(undefined, decoded);
        return;
      }
    }

    if (clipboardRef.current) {
      handlePasteFromClipboard();
      return;
    }

    if (result.status === 'denied') {
      showToast(
        'クリップボードの読み取りが許可されませんでした（Cmd/Ctrl+V をお試しください）'
      );
    } else {
      showToast('クリップボードに貼り付け可能な画像がありません');
    }
  }, [handlePasteFromClipboard, showToast]);

  // Per-Layer Image Insertion (File Picker + Canvas / Layer Row Drag & Drop + Sequential Queue)
  const startNextQueuedImage = useCallback(
    async (expectedGen: number) => {
      while (imageQueueRef.current.generation === expectedGen) {
        const nextItem = imageQueueRef.current.items.shift();
        if (!nextItem) {
          imageQueueRef.current.total = 0;
          imageQueueRef.current.processed = 0;
          return;
        }

        const board = activeBoardRef.current;
        const engine = engineRef.current;
        if (!board || !engine) {
          clearImageQueue();
          return;
        }

        const targetLayer = board.layers.find(
          (l) => l.id === nextItem.targetLayerId
        );
        if (!targetLayer || !isLayerEditable(targetLayer, board.layers)) {
          imageQueueRef.current.processed += 1;
          showToast(
            targetLayer?.isFolder
              ? `${targetLayer.name} はフォルダのためスキップしました`
              : targetLayer && !isLayerEffectivelyVisible(targetLayer, board.layers)
                ? `${targetLayer.name} は非表示のためスキップしました`
                : `${targetLayer?.name ?? '指定レイヤー'} はロック中のためスキップしました`
          );
          continue;
        }

        let decoded;
        try {
          decoded = await decodeImageFileToCanvas(nextItem.file, 2400);
        } catch {
          if (imageQueueRef.current.generation !== expectedGen) return;
          imageQueueRef.current.processed += 1;
          showToast(`画像を読み込めませんでした（${nextItem.file.name}）`);
          continue;
        }

        if (imageQueueRef.current.generation !== expectedGen) {
          return;
        }

        const currentBoard = activeBoardRef.current;
        const currentEngine = engineRef.current;
        if (!currentBoard || !currentEngine) {
          clearImageQueue();
          return;
        }

        const freshLayer = currentBoard.layers.find(
          (l) => l.id === nextItem.targetLayerId
        );
        if (!freshLayer || !isLayerEditable(freshLayer, currentBoard.layers)) {
          imageQueueRef.current.processed += 1;
          continue;
        }

        const cam = cameraRef.current;
        const {vw, vh} = viewportRef.current;
        const {worldWidth, worldHeight} = computeAutoFitWorldSize(
          decoded.naturalWidth,
          decoded.naturalHeight,
          vw,
          vh,
          cam.zoom,
          0.72
        );

        const centerWorld: Point2D = nextItem.dropWorld
          ? {...nextItem.dropWorld}
          : {x: cam.x, y: cam.y};
        const initialRotation = normalizeAngleRad(-cam.rotation);

        const started = currentEngine.beginImageInsertTransform(
          freshLayer.id,
          decoded.canvas,
          worldWidth,
          worldHeight,
          centerWorld,
          initialRotation
        );
        if (!started) {
          imageQueueRef.current.processed += 1;
          continue;
        }

        imageQueueRef.current.processed += 1;
        const queueIndex = imageQueueRef.current.processed;
        const queueTotal = Math.max(queueIndex, imageQueueRef.current.total);

        activeLayerIdRef.current = freshLayer.id;
        setActiveLayerId(freshLayer.id);
        setActivePopover(null);

        activeSelectionRef.current = started.baseRegion;
        setActiveSelection(started.baseRegion);

        const nextImageSource = {
          originalCanvas: decoded.canvas,
          originalWorldWidth: worldWidth,
          originalWorldHeight: worldHeight,
          trimSpec: {...DEFAULT_IMAGE_TRIM_SPEC},
        };
        activeImageSourceRef.current = nextImageSource;
        setActiveImageSource(nextImageSource);
        setShowImageTrimModal(false);

        const session: ActiveTransformSession = {
          targetLayerIds: started.layerIds,
          sourceBounds: started.sourceBounds,
          originCenter: started.originCenter,
          initialCenter: {...centerWorld},
          initialRotation,
          transform: started.transform,
          mode: 'image',
          queueIndex: queueTotal > 1 ? queueIndex : undefined,
          queueTotal: queueTotal > 1 ? queueTotal : undefined,
        };
        clearTransformHistory();
        transformSessionRef.current = session;
        setTransformSession(session);
        requestRender();

        if (queueTotal > 1) {
          showToast(
            `${freshLayer.name}へ画像を配置（${queueIndex}/${queueTotal}・調整後に確定）`
          );
        } else {
          showToast(
            `${freshLayer.name}へ画像を挿入しました（位置・サイズ調整後に確定）`
          );
        }
        return;
      }
    },
    [clearImageQueue, clearTransformHistory, requestRender, showToast]
  );
  startNextQueuedImageRef.current = startNextQueuedImage;

  const handleApplyImageTrim = useCallback(
    (nextSpec: ImageTrimSpec) => {
      const src = activeImageSourceRef.current;
      const session = transformSessionRef.current;
      const engine = engineRef.current;
      if (!src || !session || session.mode !== 'image' || !engine) {
        setShowImageTrimModal(false);
        return;
      }

      const prevSpec = src.trimSpec;
      const trimChanged =
        prevSpec.shape !== nextSpec.shape ||
        Math.abs(prevSpec.x - nextSpec.x) > 1e-5 ||
        Math.abs(prevSpec.y - nextSpec.y) > 1e-5 ||
        Math.abs(prevSpec.w - nextSpec.w) > 1e-5 ||
        Math.abs(prevSpec.h - nextSpec.h) > 1e-5;
      if (!trimChanged) {
        setShowImageTrimModal(false);
        return;
      }

      const beforeSnap = captureTransformSnapshot();
      const trimmedCanvas = renderTrimmedImageCanvas(
        src.originalCanvas,
        nextSpec
      );
      const prevCenterOffsetLocal: Point2D = {
        x: (prevSpec.x + prevSpec.w * 0.5 - 0.5) * src.originalWorldWidth,
        y: (prevSpec.y + prevSpec.h * 0.5 - 0.5) * src.originalWorldHeight,
      };
      const nextCenterOffsetLocal: Point2D = {
        x: (nextSpec.x + nextSpec.w * 0.5 - 0.5) * src.originalWorldWidth,
        y: (nextSpec.y + nextSpec.h * 0.5 - 0.5) * src.originalWorldHeight,
      };
      const nextWorldWidth = Math.max(4, src.originalWorldWidth * nextSpec.w);
      const nextWorldHeight = Math.max(4, src.originalWorldHeight * nextSpec.h);

      const updated = engine.replaceImageInsertSource(
        trimmedCanvas,
        nextWorldWidth,
        nextWorldHeight,
        prevCenterOffsetLocal,
        nextCenterOffsetLocal,
        nextSpec.shape
      );
      if (!updated) {
        setShowImageTrimModal(false);
        return;
      }

      pushTransformHistory(beforeSnap);

      const nextSource = {
        ...src,
        trimSpec: {...nextSpec},
      };
      activeImageSourceRef.current = nextSource;
      setActiveImageSource(nextSource);

      activeSelectionRef.current = updated.baseRegion;
      setActiveSelection(updated.baseRegion);

      const nextSession: ActiveTransformSession = {
        ...session,
        targetLayerIds: updated.layerIds,
        sourceBounds: updated.sourceBounds,
        originCenter: updated.originCenter,
        transform: updated.transform,
      };
      transformSessionRef.current = nextSession;
      setTransformSession(nextSession);

      setShowImageTrimModal(false);
      requestRender();
      showToast(
        isImageTrimActive(nextSpec)
          ? nextSpec.shape === 'ellipse'
            ? '円形・楕円トリミングを適用しました'
            : 'トリミングを適用しました'
          : 'トリミングを全体に戻しました'
      );
    },
    [captureTransformSnapshot, pushTransformHistory, requestRender, showToast]
  );

  const enqueueImageFiles = useCallback(
    (
      files: FileList | readonly File[],
      targetLayerId: LayerId,
      dropWorld?: Point2D
    ) => {
      const board = activeBoardRef.current;
      if (!board) return;

      const {valid, skippedCount} = extractImageFilesFromList(files);
      if (valid.length === 0) {
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          const lowerName = f?.name.toLowerCase() ?? '';
          if (
            f &&
            (lowerName.endsWith('.shiroboard') ||
              lowerName.endsWith('.shirobrush'))
          ) {
            setPendingImportFile(f);
            setShowDataTransferModal(true);
            return;
          }
        }
        showToast(
          '対応していないファイル形式です（PNG / JPEG / WebP 等の画像に対応）'
        );
        return;
      }

      let effectiveTargetLayerId = targetLayerId;
      const targetLayer = board.layers.find((l) => l.id === targetLayerId);
      if (!targetLayer) return;
      if (targetLayer.isFolder) {
        const autoCreated = createAutoChildLayerInFolder(targetLayer.id);
        if (!autoCreated) return;
        effectiveTargetLayerId = autoCreated.id;
        showToast(
          `フォルダ「${targetLayer.name}」内に「${autoCreated.name}」を作成しました`
        );
      } else {
        if (!isLayerEffectivelyVisible(targetLayer, board.layers)) {
          showToast(
            `${targetLayer.name} は非表示です（表示ONで画像を挿入できます）`
          );
          return;
        }
        if (isLayerEffectivelyLocked(targetLayer, board.layers)) {
          showToast(
            `${targetLayer.name} はロック中です（ロック解除で画像を挿入できます）`
          );
          return;
        }
      }

      if (skippedCount > 0) {
        showToast(`画像以外のファイル ${skippedCount} 件を除外しました`);
      }

      const newItems: QueuedImageItem[] = valid.map((file, idx) => {
        let itemDropWorld = dropWorld;
        if (dropWorld && idx > 0) {
          const stepWorld = (18 * idx) / Math.max(0.25, cameraRef.current.zoom);
          itemDropWorld = {
            x: dropWorld.x + stepWorld,
            y: dropWorld.y + stepWorld,
          };
        }
        return {
          file,
          targetLayerId: effectiveTargetLayerId,
          dropWorld: itemDropWorld,
        };
      });

      if (transformSessionRef.current?.mode === 'image') {
        imageQueueRef.current.items.push(...newItems);
        imageQueueRef.current.total =
          Math.max(1, imageQueueRef.current.total) + newItems.length;
        const cur = transformSessionRef.current;
        if (cur) {
          const updatedSession: ActiveTransformSession = {
            ...cur,
            queueIndex: cur.queueIndex ?? imageQueueRef.current.processed,
            queueTotal: imageQueueRef.current.total,
          };
          transformSessionRef.current = updatedSession;
          setTransformSession(updatedSession);
        }
        showToast(`挿入待ちキューに ${newItems.length} 枚追加しました`);
        return;
      }

      if (transformSessionRef.current) {
        commitActiveTransform(true);
      }

      const nextGen = imageQueueRef.current.generation + 1;
      imageQueueRef.current = {
        items: newItems,
        total: newItems.length,
        processed: 0,
        generation: nextGen,
      };
      void startNextQueuedImage(nextGen);
    },
    [
      commitActiveTransform,
      createAutoChildLayerInFolder,
      showToast,
      startNextQueuedImage,
    ]
  );

  const handleRequestInsertImage = useCallback(
    (layerId: LayerId) => {
      const board = activeBoardRef.current;
      if (!board) return;
      const targetLayer = board.layers.find((l) => l.id === layerId);
      if (!targetLayer) return;
      if (targetLayer.isFolder && board.layers.length >= effectiveMaxLayers) {
        showToast(
          `レイヤーは最大 ${effectiveMaxLayers} 枚までのためフォルダ内に画像レイヤーを追加できません`
        );
        return;
      }
      if (!isLayerEffectivelyVisible(targetLayer, board.layers)) {
        showToast(
          `${targetLayer.name} は非表示です（表示ONで画像を挿入できます）`
        );
        return;
      }
      if (isLayerEffectivelyLocked(targetLayer, board.layers)) {
        showToast(
          `${targetLayer.name} はロック中です（ロック解除で画像を挿入できます）`
        );
        return;
      }
      pendingImageTargetLayerRef.current = layerId;
      const input = imageFileInputRef.current;
      if (input) {
        input.value = '';
        input.click();
      }
    },
    [effectiveMaxLayers, showToast]
  );

  const handleImageFileInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      if (!files || files.length === 0) return;
      const fileArray = Array.from(files);
      e.target.value = '';
      enqueueImageFiles(fileArray, pendingImageTargetLayerRef.current);
    },
    [enqueueImageFiles]
  );

  const handleDropImagesOnLayer = useCallback(
    (layerId: LayerId, files: FileList | File[]) => {
      canvasDragDepthRef.current = 0;
      setIsCanvasDragOver(false);
      enqueueImageFiles(files, layerId);
    },
    [enqueueImageFiles]
  );

  const handleAbortImageQueue = useCallback(() => {
    const remaining = imageQueueRef.current.items.length;
    clearImageQueue();
    if (transformSessionRef.current?.mode === 'image') {
      cancelActiveTransform();
    }
    showToast(
      remaining > 0
        ? `残りの画像挿入（計 ${remaining + 1} 枚）を中止しました`
        : '画像挿入を中止しました'
    );
  }, [cancelActiveTransform, clearImageQueue, showToast]);

  const isFileDragEvent = useCallback((e: React.DragEvent): boolean => {
    return Array.from(e.dataTransfer?.types ?? []).includes('Files');
  }, []);

  const handleCanvasDragEnter = useCallback(
    (e: React.DragEvent) => {
      if (isOverlayBlockingRef.current || !isFileDragEvent(e)) return;
      e.preventDefault();
      canvasDragDepthRef.current += 1;
      if (canvasDragDepthRef.current === 1) {
        setIsCanvasDragOver(true);
      }
    },
    [isFileDragEvent]
  );

  const handleCanvasDragOver = useCallback(
    (e: React.DragEvent) => {
      if (isOverlayBlockingRef.current || !isFileDragEvent(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    },
    [isFileDragEvent]
  );

  const handleCanvasDragLeave = useCallback(
    (e: React.DragEvent) => {
      if (isOverlayBlockingRef.current || !isFileDragEvent(e)) return;
      e.preventDefault();
      canvasDragDepthRef.current = Math.max(0, canvasDragDepthRef.current - 1);
      if (canvasDragDepthRef.current === 0) {
        setIsCanvasDragOver(false);
      }
    },
    [isFileDragEvent]
  );

  const handleCanvasDrop = useCallback(
    (e: React.DragEvent) => {
      if (isOverlayBlockingRef.current || !isFileDragEvent(e)) return;
      e.preventDefault();
      canvasDragDepthRef.current = 0;
      setIsCanvasDragOver(false);
      const files = e.dataTransfer?.files;
      if (!files || files.length === 0) return;

      const fileList = Array.from(files);
      const psdFile = fileList.find((f) => /\.psd$/i.test(f.name));
      if (psdFile) {
        void handleImportPsdFile(psdFile);
        return;
      }
      const shirobookFile = fileList.find((f) => /\.shirobook$/i.test(f.name));
      if (shirobookFile) {
        void handleImportBookArchive(shirobookFile);
        return;
      }

      const dropWorld = screenToWorld(
        e.clientX,
        e.clientY,
        viewportRef.current.vw,
        viewportRef.current.vh,
        cameraRef.current
      );
      enqueueImageFiles(files, activeLayerIdRef.current, dropWorld);
    },
    [
      enqueueImageFiles,
      handleImportBookArchive,
      handleImportPsdFile,
      isFileDragEvent,
    ]
  );

  useEffect(() => {
    if (isOverlayBlocking) {
      canvasDragDepthRef.current = 0;
      setIsCanvasDragOver(false);
    }
  }, [isOverlayBlocking]);

  useEffect(() => {
    const resetDragOverlay = () => {
      canvasDragDepthRef.current = 0;
      setIsCanvasDragOver(false);
    };
    window.addEventListener('blur', resetDragOverlay);
    return () => {
      window.removeEventListener('blur', resetDragOverlay);
    };
  }, []);

  const handleFillSelection = useCallback(() => {
    if (!ensureActiveLayerEditable()) return;
    const engine = engineRef.current;
    const region = activeSelectionRef.current;
    if (!engine || !region) return;
    engine.fillSelection(
      activeLayerIdRef.current,
      region,
      brushSettingsRef.current.color,
      brushSettingsRef.current.opacity
    );
    requestRender();
    const activeLayer = activeBoardRef.current?.layers.find(
      (l) => l.id === activeLayerIdRef.current
    );
    showToast(
      selectionLayerScopeRef.current !== 'active'
        ? `${activeLayer?.name ?? '現在のレイヤー'}を塗りつぶしました（塗りは現在のみ）`
        : '選択範囲を塗りつぶしました'
    );
  }, [ensureActiveLayerEditable, requestRender, showToast]);

  const handleClearSelectionPixels = useCallback(() => {
    const targets = resolveEditableSelectionTargets();
    if (targets.length === 0) return;
    const engine = engineRef.current;
    const region = activeSelectionRef.current;
    if (!engine || !region) return;
    if (transformSessionRef.current) {
      cancelActiveTransform();
    }
    engine.clearSelection(targets, region);
    requestRender();
    showToast(
      targets.length > 1
        ? `${targets.length}枚のレイヤーの選択範囲内を消去しました`
        : '選択範囲内を消去しました'
    );
  }, [
    cancelActiveTransform,
    requestRender,
    resolveEditableSelectionTargets,
    showToast,
  ]);

  const handleFlipHorizontalInstant = useCallback(() => {
    const targets = resolveEditableSelectionTargets();
    if (targets.length === 0) return;
    const engine = engineRef.current;
    const region = activeSelectionRef.current;
    if (!engine || !region) return;
    const nextRegion = engine.flipSelectionInstant(targets, region, 'horizontal');
    if (nextRegion) {
      applySelectionState(nextRegion);
      requestRender();
      showToast(
        targets.length > 1
          ? `${targets.length}枚のレイヤーを左右反転しました`
          : '選択範囲を左右反転しました'
      );
    }
  }, [
    applySelectionState,
    requestRender,
    resolveEditableSelectionTargets,
    showToast,
  ]);

  const handleFlipTransformAxis = useCallback(
    (axis: 'x' | 'y') => {
      const session = transformSessionRef.current;
      const engine = engineRef.current;
      if (!session || !engine) return;
      pushTransformHistory(captureTransformSnapshot());
      const pc = session.transform.perspectiveCorners;
      const nextTransform: SelectionTransform = pc
        ? {
            ...session.transform,
            perspectiveCorners:
              axis === 'x'
                ? {
                    nw: {...pc.ne},
                    ne: {...pc.nw},
                    se: {...pc.sw},
                    sw: {...pc.se},
                  }
                : {
                    nw: {...pc.sw},
                    ne: {...pc.se},
                    se: {...pc.ne},
                    sw: {...pc.nw},
                  },
          }
        : {
            ...session.transform,
            flipX:
              axis === 'x' ? !session.transform.flipX : session.transform.flipX,
            flipY:
              axis === 'y' ? !session.transform.flipY : session.transform.flipY,
          };
      const nextSession: ActiveTransformSession = {
        ...session,
        transform: nextTransform,
      };
      transformSessionRef.current = nextSession;
      setTransformSession(nextSession);
      engine.updateSelectionTransform(nextTransform);
      requestRender();
    },
    [captureTransformSnapshot, pushTransformHistory, requestRender]
  );

  const handleTogglePerspectiveMode = useCallback(() => {
    const session = transformSessionRef.current;
    const engine = engineRef.current;
    if (!session || !engine) return;
    pushTransformHistory(captureTransformSnapshot());
    const cur = session.transform;
    const nextTransform: SelectionTransform = cur.perspectiveCorners
      ? {
          ...cur,
          centerX:
            (cur.perspectiveCorners.nw.x +
              cur.perspectiveCorners.ne.x +
              cur.perspectiveCorners.se.x +
              cur.perspectiveCorners.sw.x) *
            0.25,
          centerY:
            (cur.perspectiveCorners.nw.y +
              cur.perspectiveCorners.ne.y +
              cur.perspectiveCorners.se.y +
              cur.perspectiveCorners.sw.y) *
            0.25,
          perspectiveCorners: null,
        }
      : {
          ...cur,
          perspectiveCorners: getAffineWorldCorners(session.sourceBounds, cur),
        };
    const nextSession: ActiveTransformSession = {
      ...session,
      transform: nextTransform,
    };
    transformSessionRef.current = nextSession;
    setTransformSession(nextSession);
    engine.updateSelectionTransform(nextTransform);
    requestRender();
  }, [captureTransformSnapshot, pushTransformHistory, requestRender]);

  const handleResetTransform = useCallback(() => {
    const session = transformSessionRef.current;
    const engine = engineRef.current;
    if (!session || !engine) return;
    const identity = createIdentityTransform(session.sourceBounds);
    if (session.initialCenter) {
      identity.centerX = session.initialCenter.x;
      identity.centerY = session.initialCenter.y;
    }
    if (typeof session.initialRotation === 'number') {
      identity.rotation = session.initialRotation;
    }
    const cur = session.transform;
    const unchanged =
      !cur.perspectiveCorners &&
      Math.abs(cur.centerX - identity.centerX) < 1e-4 &&
      Math.abs(cur.centerY - identity.centerY) < 1e-4 &&
      Math.abs(cur.scaleX - identity.scaleX) < 1e-4 &&
      Math.abs(cur.scaleY - identity.scaleY) < 1e-4 &&
      Math.abs(cur.rotation - identity.rotation) < 1e-4 &&
      cur.flipX === identity.flipX &&
      cur.flipY === identity.flipY;
    if (unchanged) return;
    pushTransformHistory(captureTransformSnapshot());
    const nextSession: ActiveTransformSession = {
      ...session,
      transform: identity,
    };
    transformSessionRef.current = nextSession;
    setTransformSession(nextSession);
    engine.updateSelectionTransform(identity);
    requestRender();
  }, [captureTransformSnapshot, pushTransformHistory, requestRender]);

  // Interactive Transform Gizmo Drag (window-level tracking for smooth corner/edge/rotate/move + 4-corner perspective)
  const handleStartTransformHandle = useCallback(
    (
      handle: TransformHandleId,
      e: React.PointerEvent,
      explicitSession?: ActiveTransformSession
    ) => {
      e.stopPropagation();
      e.preventDefault();
      const session = explicitSession ?? transformSessionRef.current;
      if (!session) return;

      const initPc = session.transform.perspectiveCorners;
      const clonedInitPc = initPc
        ? {
            nw: {...initPc.nw},
            ne: {...initPc.ne},
            se: {...initPc.se},
            sw: {...initPc.sw},
          }
        : null;

      const beforeDragSnap = {
        transform: {
          ...session.transform,
          perspectiveCorners: clonedInitPc
            ? {
                nw: {...clonedInitPc.nw},
                ne: {...clonedInitPc.ne},
                se: {...clonedInitPc.se},
                sw: {...clonedInitPc.sw},
              }
            : null,
        },
        trimSpec:
          session.mode === 'image' && activeImageSourceRef.current
            ? {...activeImageSourceRef.current.trimSpec}
            : undefined,
      };
      let didMutateTransform = false;

      const pointerId = e.pointerId;
      const startWorld = screenToWorld(
        e.clientX,
        e.clientY,
        viewportRef.current.vw,
        viewportRef.current.vh,
        cameraRef.current
      );
      const initialTransform: SelectionTransform = {
        ...session.transform,
        perspectiveCorners: clonedInitPc,
      };
      const originHalfW = Math.max(
        1,
        (session.sourceBounds.maxX - session.sourceBounds.minX) * 0.5
      );
      const originHalfH = Math.max(
        1,
        (session.sourceBounds.maxY - session.sourceBounds.minY) * 0.5
      );
      const startAngle = Math.atan2(
        startWorld.y - initialTransform.centerY,
        startWorld.x - initialTransform.centerX
      );

      setActiveTransformHandle(handle);
      setIsActivelyDrawing(true);

      const onWindowMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        const curSession = transformSessionRef.current;
        const engine = engineRef.current;
        if (!curSession || !engine) return;

        const curWorld = screenToWorld(
          ev.clientX,
          ev.clientY,
          viewportRef.current.vw,
          viewportRef.current.vh,
          cameraRef.current
        );

        let nextTransform: SelectionTransform = {...initialTransform};

        if (initialTransform.perspectiveCorners) {
          const baseQuad = initialTransform.perspectiveCorners;
          const dx = curWorld.x - startWorld.x;
          const dy = curWorld.y - startWorld.y;

          if (handle === 'move') {
            nextTransform.perspectiveCorners = {
              nw: {x: baseQuad.nw.x + dx, y: baseQuad.nw.y + dy},
              ne: {x: baseQuad.ne.x + dx, y: baseQuad.ne.y + dy},
              se: {x: baseQuad.se.x + dx, y: baseQuad.se.y + dy},
              sw: {x: baseQuad.sw.x + dx, y: baseQuad.sw.y + dy},
            };
            nextTransform.centerX = initialTransform.centerX + dx;
            nextTransform.centerY = initialTransform.centerY + dy;
          } else if (
            handle === 'nw' ||
            handle === 'ne' ||
            handle === 'se' ||
            handle === 'sw'
          ) {
            const nextQuad = {
              nw: {...baseQuad.nw},
              ne: {...baseQuad.ne},
              se: {...baseQuad.se},
              sw: {...baseQuad.sw},
            };
            nextQuad[handle] = {
              x: baseQuad[handle].x + dx,
              y: baseQuad[handle].y + dy,
            };
            nextTransform.perspectiveCorners = nextQuad;
            nextTransform.centerX =
              (nextQuad.nw.x + nextQuad.ne.x + nextQuad.se.x + nextQuad.sw.x) *
              0.25;
            nextTransform.centerY =
              (nextQuad.nw.y + nextQuad.ne.y + nextQuad.se.y + nextQuad.sw.y) *
              0.25;
          }
          if (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4) {
            didMutateTransform = true;
          }
        } else if (handle === 'move') {
          nextTransform.centerX =
            initialTransform.centerX + (curWorld.x - startWorld.x);
          nextTransform.centerY =
            initialTransform.centerY + (curWorld.y - startWorld.y);
        } else if (handle === 'rotate') {
          const curAngle = Math.atan2(
            curWorld.y - initialTransform.centerY,
            curWorld.x - initialTransform.centerX
          );
          let nextRot = normalizeAngleRad(
            initialTransform.rotation + (curAngle - startAngle)
          );
          if (ev.shiftKey) {
            const snap = degToRad(15);
            nextRot = normalizeAngleRad(Math.round(nextRot / snap) * snap);
          }
          nextTransform.rotation = nextRot;
        } else {
          // Opposite-corner / opposite-edge anchored scaling in rotated local space
          const signX =
            handle === 'w' || handle === 'nw' || handle === 'sw'
              ? -1
              : handle === 'e' || handle === 'ne' || handle === 'se'
                ? 1
                : 0;
          const signY =
            handle === 'n' || handle === 'nw' || handle === 'ne'
              ? -1
              : handle === 's' || handle === 'sw' || handle === 'se'
                ? 1
                : 0;

          const halfW0 = originHalfW * initialTransform.scaleX;
          const halfH0 = originHalfH * initialTransform.scaleY;
          const anchorLocalX = -signX * halfW0;
          const anchorLocalY = -signY * halfH0;

          const pLocal = worldDeltaToLocalAxes(
            {
              x: curWorld.x - initialTransform.centerX,
              y: curWorld.y - initialTransform.centerY,
            },
            initialTransform.rotation
          );

          let nextScaleX = initialTransform.scaleX;
          let nextScaleY = initialTransform.scaleY;

          if (signX !== 0) {
            const newW = Math.max(4, (pLocal.x - anchorLocalX) * signX);
            nextScaleX = clamp(newW / (originHalfW * 2), 0.05, 16);
          }
          if (signY !== 0) {
            const newH = Math.max(4, (pLocal.y - anchorLocalY) * signY);
            nextScaleY = clamp(newH / (originHalfH * 2), 0.05, 16);
          }

          // Corner handles preserve aspect ratio by default; hold Shift for free stretch
          if (signX !== 0 && signY !== 0 && !ev.shiftKey) {
            const ratioX = nextScaleX / Math.max(0.01, initialTransform.scaleX);
            const ratioY = nextScaleY / Math.max(0.01, initialTransform.scaleY);
            const uniformRatio =
              Math.abs(ratioX - 1) >= Math.abs(ratioY - 1) ? ratioX : ratioY;
            nextScaleX = clamp(
              initialTransform.scaleX * uniformRatio,
              0.05,
              16
            );
            nextScaleY = clamp(
              initialTransform.scaleY * uniformRatio,
              0.05,
              16
            );
          }

          const newHalfW = originHalfW * nextScaleX;
          const newHalfH = originHalfH * nextScaleY;
          const shiftLocalX = signX !== 0 ? anchorLocalX + signX * newHalfW : 0;
          const shiftLocalY = signY !== 0 ? anchorLocalY + signY * newHalfH : 0;

          const cos = Math.cos(initialTransform.rotation);
          const sin = Math.sin(initialTransform.rotation);
          nextTransform.scaleX = nextScaleX;
          nextTransform.scaleY = nextScaleY;
          nextTransform.centerX =
            initialTransform.centerX + (shiftLocalX * cos - shiftLocalY * sin);
          nextTransform.centerY =
            initialTransform.centerY + (shiftLocalX * sin + shiftLocalY * cos);
        }

        if (
          Math.abs(nextTransform.centerX - initialTransform.centerX) > 1e-4 ||
          Math.abs(nextTransform.centerY - initialTransform.centerY) > 1e-4 ||
          Math.abs(nextTransform.scaleX - initialTransform.scaleX) > 1e-4 ||
          Math.abs(nextTransform.scaleY - initialTransform.scaleY) > 1e-4 ||
          Math.abs(nextTransform.rotation - initialTransform.rotation) > 1e-4
        ) {
          didMutateTransform = true;
        }

        const updatedSession: ActiveTransformSession = {
          ...curSession,
          transform: nextTransform,
        };
        transformSessionRef.current = updatedSession;
        setTransformSession(updatedSession);
        engine.updateSelectionTransform(nextTransform);
        requestRender();
      };

      const onWindowUp = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return;
        window.removeEventListener('pointermove', onWindowMove);
        window.removeEventListener('pointerup', onWindowUp);
        window.removeEventListener('pointercancel', onWindowUp);
        setActiveTransformHandle(null);
        setIsActivelyDrawing(false);
        if (didMutateTransform && transformSessionRef.current) {
          pushTransformHistory(beforeDragSnap);
        }
      };

      window.addEventListener('pointermove', onWindowMove);
      window.addEventListener('pointerup', onWindowUp);
      window.addEventListener('pointercancel', onWindowUp);
    },
    [pushTransformHistory, requestRender]
  );

  // Place rendered horizontal/vertical text as a floating transform session
  const handlePlaceTextCanvas = useCallback(
    (
      canvas: HTMLCanvasElement,
      logicalWidth: number,
      logicalHeight: number,
      _label: string
    ) => {
      const board = activeBoardRef.current;
      const engine = engineRef.current;
      if (!board || !engine) return;

      if (activeGradientDraftRef.current) {
        commitActiveGradientDraft(true);
      }
      if (transformSessionRef.current) {
        commitActiveTransform();
      }

      let targetLayer = board.layers.find((l) => l.id === activeLayerIdRef.current);
      if (!targetLayer || !isLayerEditable(targetLayer, board.layers)) {
        targetLayer = board.layers.find((l) => isLayerEditable(l, board.layers));
      }
      if (!targetLayer) {
        showToast('描画可能なレイヤーがありません（ロック・非表示を解除してください）');
        return;
      }

      const cam = cameraRef.current;
      const {vw, vh} = viewportRef.current;
      const maxFitW = (vw * 0.72) / Math.max(0.05, cam.zoom);
      const maxFitH = (vh * 0.72) / Math.max(0.05, cam.zoom);
      const fitScale = Math.min(
        1,
        maxFitW / Math.max(1, logicalWidth),
        maxFitH / Math.max(1, logicalHeight)
      );
      const worldWidth = Math.max(24, logicalWidth * fitScale);
      const worldHeight = Math.max(24, logicalHeight * fitScale);
      const centerWorld: Point2D = {x: cam.x, y: cam.y};
      const initialRotation = normalizeAngleRad(-cam.rotation);

      const started = engine.beginImageInsertTransform(
        targetLayer.id,
        canvas,
        worldWidth,
        worldHeight,
        centerWorld,
        initialRotation
      );
      if (!started) {
        showToast('テキストの配置を開始できませんでした');
        return;
      }

      activeLayerIdRef.current = targetLayer.id;
      setActiveLayerId(targetLayer.id);
      setActivePopover(null);
      setShowTextInsertModal(false);

      activeSelectionRef.current = started.baseRegion;
      setActiveSelection(started.baseRegion);

      activeImageSourceRef.current = null;
      setActiveImageSource(null);
      setShowImageTrimModal(false);

      const session: ActiveTransformSession = {
        targetLayerIds: started.layerIds,
        sourceBounds: started.sourceBounds,
        originCenter: started.originCenter,
        initialCenter: {...centerWorld},
        initialRotation,
        transform: started.transform,
        mode: 'image',
      };
      clearTransformHistory();
      transformSessionRef.current = session;
      setTransformSession(session);
      requestRender();
      showToast(
        `${targetLayer.name}へテキストを仮配置（移動・回転・自由変形後に「確定」）`
      );
    },
    [
      clearTransformHistory,
      commitActiveGradientDraft,
      commitActiveTransform,
      requestRender,
      showToast,
    ]
  );

  // Pick color directly from the Reference Image floating window
  const handlePickReferenceColor = useCallback(
    (hex: string) => {
      setBrushSettings((prev) => ({...prev, color: hex}));
      recordRecentColor(hex);
      showToast(`参考画像から色を取得 ${hex.toUpperCase()}`, hex);
    },
    [recordRecentColor, showToast]
  );

  const handleChangeBackgroundColor = useCallback(
    (color: string) => {
      const prevBoard = activeBoardRef.current;
      if (!prevBoard) return;
      const now = Date.now();
      const updatedBoard: BoardRecord = {
        ...prevBoard,
        backgroundColor: color,
        updatedAt: now,
      };
      activeBoardRef.current = updatedBoard;
      setActiveBoard(updatedBoard);
      scheduleBoardSave(updatedBoard, true);
      scheduleTimelapseCommitCapture(updatedBoard.id);

      const curBook = activeBookRef.current;
      if (curBook && curBook.defaultBackgroundColor !== color) {
        const updatedBook: SketchbookRecord = {
          ...curBook,
          defaultBackgroundColor: color,
          updatedAt: now,
        };
        activeBookRef.current = updatedBook;
        dirtyBookDefaultsIdRef.current = updatedBook.id;
        setActiveBook(updatedBook);
        setSketchbooks((prev) =>
          prev.map((b) => (b.id === updatedBook.id ? updatedBook : b))
        );
      }

      requestRender();
    },
    [requestRender, scheduleBoardSave, scheduleTimelapseCommitCapture]
  );

  const handleUpdateBoardGrid = useCallback(
    (partial: Partial<BoardGridSettings>) => {
      const prevBoard = activeBoardRef.current;
      if (!prevBoard) return;
      const now = Date.now();
      const currentGrid = resolveBoardGridSettings(prevBoard.grid);
      const nextGrid = resolveBoardGridSettings({...currentGrid, ...partial});
      const updatedBoard: BoardRecord = {
        ...prevBoard,
        grid: nextGrid,
        updatedAt: now,
      };
      activeBoardRef.current = updatedBoard;
      setActiveBoard(updatedBoard);
      scheduleBoardSave(updatedBoard, true);

      const curBook = activeBookRef.current;
      if (curBook) {
        const updatedBook: SketchbookRecord = {
          ...curBook,
          defaultGrid: {...nextGrid},
          updatedAt: now,
        };
        activeBookRef.current = updatedBook;
        dirtyBookDefaultsIdRef.current = updatedBook.id;
        setActiveBook(updatedBook);
        setSketchbooks((prev) =>
          prev.map((b) => (b.id === updatedBook.id ? updatedBook : b))
        );
      }

      requestRender();
    },
    [requestRender, scheduleBoardSave]
  );

  const handleChangeDockPosition = useCallback((pos: DockPosition) => {
    setDockPosition(pos);
    try {
      window.localStorage.setItem(DOCK_POS_STORAGE_KEY, pos);
    } catch {
      // ignore storage errors
    }
  }, []);

  // Tool switching with per-tool recall and independent creative/eraser custom brush memory
  const handleSelectTool = useCallback(
    (
      tool: ToolType,
      keepPopoverOpen = false,
      options?: {preferRememberedCustom?: boolean}
    ) => {
      const preferRememberedCustom = options?.preferRememberedCustom ?? false;
      const isCreativeDomainTool =
        tool === 'pen' ||
        tool === 'watercolor' ||
        tool === 'oil' ||
        tool === 'spray' ||
        tool === 'fill' ||
        tool === 'gradient' ||
        tool === 'select';

      if (tool !== 'select' && transformSessionRef.current) {
        clearImageQueue();
        commitActiveTransform();
      }

      if (preferRememberedCustom) {
        if (
          tool === 'eraser' &&
          lastEraserWasCustomRef.current &&
          lastEraserCustomBrushIdRef.current
        ) {
          const rememberedEraser = customBrushesRef.current.find(
            (b) =>
              b.id === lastEraserCustomBrushIdRef.current &&
              b.engineKind === 'eraser'
          );
          if (rememberedEraser) {
            if (activeGradientDraftRef.current) {
              commitActiveGradientDraft(true);
            }
            activeCustomBrushIdRef.current = rememberedEraser.id;
            setActiveCustomBrushId(rememberedEraser.id);
            setActiveTool('eraser');
            setBrushSettings((prev) => {
              const next = applyCustomBrushToSettings(prev, rememberedEraser);
              brushSettingsRef.current = next;
              return next;
            });
            void brushAssetCacheRef.current.ensureLoaded(rememberedEraser);
            if (keepPopoverOpen) {
              setActivePopover('tool');
            } else {
              setActivePopover((prev) => (prev !== null ? 'tool' : null));
            }
            return;
          }
          lastEraserCustomBrushIdRef.current = null;
          setLastEraserCustomBrushId(null);
          lastEraserWasCustomRef.current = false;
          setLastEraserWasCustom(false);
        } else if (
          isCreativeDomainTool &&
          lastCreativeWasCustomRef.current &&
          lastCreativeCustomBrushIdRef.current
        ) {
          const rememberedCreative = customBrushesRef.current.find(
            (b) =>
              b.id === lastCreativeCustomBrushIdRef.current &&
              b.engineKind !== 'eraser'
          );
          if (rememberedCreative) {
            if (activeGradientDraftRef.current) {
              commitActiveGradientDraft(true);
            }
            const mappedTool = mapEngineKindToToolType(
              rememberedCreative.engineKind
            );
            activeCustomBrushIdRef.current = rememberedCreative.id;
            setActiveCustomBrushId(rememberedCreative.id);
            penShortcutPrefersCustomRef.current = true;
            setActiveTool(mappedTool);
            if (
              mappedTool === 'pen' ||
              mappedTool === 'watercolor' ||
              mappedTool === 'oil' ||
              mappedTool === 'spray'
            ) {
              lastColorToolRef.current = mappedTool;
              setLastCreativeTool(mappedTool);
            }
            setBrushSettings((prev) => {
              const next = applyCustomBrushToSettings(
                prev,
                rememberedCreative
              );
              brushSettingsRef.current = next;
              return next;
            });
            void brushAssetCacheRef.current.ensureLoaded(rememberedCreative);
            if (keepPopoverOpen) {
              setActivePopover('tool');
            } else {
              setActivePopover((prev) => (prev !== null ? 'tool' : null));
            }
            return;
          }
          lastCreativeCustomBrushIdRef.current = null;
          setLastCreativeCustomBrushId(null);
          lastCreativeWasCustomRef.current = false;
          setLastCreativeWasCustom(false);
          penShortcutPrefersCustomRef.current = false;
        }
      } else {
        // Explicit standard tool selection marks dock-return mode as standard
        // while keeping lastCreativeCustomBrushId / lastEraserCustomBrushId intact for the Custom slot
        if (isCreativeDomainTool) {
          lastCreativeWasCustomRef.current = false;
          setLastCreativeWasCustom(false);
          if (tool === 'pen') {
            penShortcutPrefersCustomRef.current = false;
          }
        } else if (tool === 'eraser') {
          lastEraserWasCustomRef.current = false;
          setLastEraserWasCustom(false);
        }
      }

      setActiveCustomBrushId(null);
      activeCustomBrushIdRef.current = null;
      if (tool !== 'gradient' && activeGradientDraftRef.current) {
        commitActiveGradientDraft(true);
      }
      setActiveTool(tool);
      if (isCreativeDomainTool) {
        if (tool !== 'select') {
          lastColorToolRef.current = tool;
        }
        setLastCreativeTool(tool);
      }
      const profileKey = getBrushProfileKey(
        tool,
        brushSettingsRef.current.penVariant
      );
      if (profileKey) {
        const prof = toolProfilesRef.current[profileKey];
        setBrushSettings((prev) => ({
          ...prev,
          size: prof.size,
          opacity: prof.opacity,
          smoothing: prof.smoothing,
          pressureEnabled: prof.pressureEnabled,
          pressureSizeEnabled: prof.pressureSizeEnabled,
          pressureMinSize: prof.pressureMinSize,
          pressureOpacityEnabled: prof.pressureOpacityEnabled,
          pressureMinOpacity: prof.pressureMinOpacity,
          taperEnabled: prof.taperEnabled,
          taperStrength: prof.taperStrength,
          ...(prof.pencilHardness !== undefined
            ? {pencilHardness: prof.pencilHardness}
            : {}),
          ...(prof.pencilGrain !== undefined
            ? {pencilGrain: prof.pencilGrain}
            : {}),
          ...(prof.pencilTiltEnabled !== undefined
            ? {pencilTiltEnabled: prof.pencilTiltEnabled}
            : {}),
          ...(prof.airbrushMode !== undefined
            ? {airbrushMode: prof.airbrushMode}
            : {}),
          ...(prof.airbrushHardness !== undefined
            ? {airbrushHardness: prof.airbrushHardness}
            : {}),
          ...(prof.airbrushGrain !== undefined
            ? {airbrushGrain: prof.airbrushGrain}
            : {}),
          ...(prof.airbrushBlurStrength !== undefined
            ? {airbrushBlurStrength: prof.airbrushBlurStrength}
            : {}),
        }));
      }
      if (isMoveSlotTool(tool)) {
        setLastMoveSlotTool(tool);
      }
      if (keepPopoverOpen) {
        setActivePopover('tool');
      } else if (tool === 'hand') {
        setActivePopover(null);
      } else {
        setActivePopover((prev) => {
          if (prev !== null) {
            return 'tool';
          }
          if (tool === 'fill' || tool === 'gradient' || tool === 'select') {
            return 'tool';
          }
          return null;
        });
      }
    },
    [clearImageQueue, commitActiveGradientDraft, commitActiveTransform]
  );

  const handleSelectCustomBrush = useCallback(
    (brushId: string) => {
      const brush = customBrushesRef.current.find((b) => b.id === brushId);
      if (!brush) return;
      if (transformSessionRef.current) {
        clearImageQueue();
        commitActiveTransform();
      }
      if (activeGradientDraftRef.current) {
        commitActiveGradientDraft(true);
      }
      const mappedTool = mapEngineKindToToolType(brush.engineKind);
      activeCustomBrushIdRef.current = brush.id;
      setActiveCustomBrushId(brush.id);
      if (mappedTool === 'eraser') {
        lastEraserCustomBrushIdRef.current = brush.id;
        setLastEraserCustomBrushId(brush.id);
        lastEraserWasCustomRef.current = true;
        setLastEraserWasCustom(true);
      } else if (
        mappedTool === 'pen' ||
        mappedTool === 'watercolor' ||
        mappedTool === 'oil' ||
        mappedTool === 'spray'
      ) {
        lastCreativeCustomBrushIdRef.current = brush.id;
        setLastCreativeCustomBrushId(brush.id);
        lastCreativeWasCustomRef.current = true;
        setLastCreativeWasCustom(true);
        penShortcutPrefersCustomRef.current = true;
        lastColorToolRef.current = mappedTool;
        setLastCreativeTool(mappedTool);
      }
      setActiveTool(mappedTool);
      setBrushSettings((prev) => {
        const next = applyCustomBrushToSettings(prev, brush);
        brushSettingsRef.current = next;
        return next;
      });
      void brushAssetCacheRef.current.ensureLoaded(brush);
    },
    [clearImageQueue, commitActiveGradientDraft, commitActiveTransform]
  );

  const handleSelectCustomCreativeSlot = useCallback(() => {
    const creativeList = customBrushesRef.current.filter(
      (b) => b.engineKind !== 'eraser'
    );
    if (creativeList.length === 0) {
      if (transformSessionRef.current) {
        clearImageQueue();
        commitActiveTransform();
      }
      if (activeGradientDraftRef.current) {
        commitActiveGradientDraft(true);
      }
      return;
    }
    const remembered = lastCreativeCustomBrushIdRef.current
      ? creativeList.find((b) => b.id === lastCreativeCustomBrushIdRef.current)
      : null;
    const target = remembered ?? creativeList[0];
    handleSelectCustomBrush(target.id);
  }, [
    clearImageQueue,
    commitActiveGradientDraft,
    commitActiveTransform,
    handleSelectCustomBrush,
  ]);

  const handlePenShortcut = useCallback(() => {
    const rememberedId = lastCreativeCustomBrushIdRef.current;
    const rememberedCreative = rememberedId
      ? customBrushesRef.current.find(
          (b) => b.id === rememberedId && b.engineKind !== 'eraser'
        ) ?? null
      : null;

    if (rememberedId && !rememberedCreative) {
      lastCreativeCustomBrushIdRef.current = null;
      setLastCreativeCustomBrushId(null);
      lastCreativeWasCustomRef.current = false;
      setLastCreativeWasCustom(false);
      penShortcutPrefersCustomRef.current = false;
    }

    const isOnCreativeCustom =
      activeCustomBrushIdRef.current !== null &&
      activeToolRef.current !== 'eraser';
    const isOnStandardPen =
      activeToolRef.current === 'pen' &&
      activeCustomBrushIdRef.current === null;

    if (isOnCreativeCustom) {
      handleSelectTool('pen');
      return;
    }

    if (isOnStandardPen) {
      if (rememberedCreative) {
        handleSelectCustomBrush(rememberedCreative.id);
        setActivePopover((prev) => (prev !== null ? 'tool' : null));
      }
      return;
    }

    if (penShortcutPrefersCustomRef.current && rememberedCreative) {
      handleSelectCustomBrush(rememberedCreative.id);
      setActivePopover((prev) => (prev !== null ? 'tool' : null));
      return;
    }

    handleSelectTool('pen');
  }, [handleSelectCustomBrush, handleSelectTool]);

  const handleSelectCustomEraserTab = useCallback(() => {
    const eraserList = customBrushesRef.current.filter(
      (b) => b.engineKind === 'eraser'
    );
    if (eraserList.length === 0) return;
    const remembered = lastEraserCustomBrushIdRef.current
      ? eraserList.find((b) => b.id === lastEraserCustomBrushIdRef.current)
      : null;
    const target = remembered ?? eraserList[0];
    handleSelectCustomBrush(target.id);
  }, [handleSelectCustomBrush]);

  const handleSaveCustomBrush = useCallback(
    async (brush: CustomBrushRecord, assets?: CustomBrushRuntimeAssets) => {
      if (assets) {
        brushAssetCacheRef.current.setDirect(
          brush.id,
          brush.tipBlob,
          brush.grainBlob,
          assets
        );
      } else {
        await brushAssetCacheRef.current.ensureLoaded(brush);
      }
      engineRef.current?.invalidateCustomBrushCache(brush.id);
      await saveCustomBrush(brush);
      setCustomBrushes((prev) => {
        const exists = prev.some((b) => b.id === brush.id);
        const next = exists
          ? prev.map((b) => (b.id === brush.id ? brush : b))
          : [...prev, brush];
        next.sort(
          (a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt
        );
        return next;
      });
      const mappedTool = mapEngineKindToToolType(brush.engineKind);
      if (
        mappedTool === 'eraser' &&
        lastCreativeCustomBrushIdRef.current === brush.id
      ) {
        lastCreativeCustomBrushIdRef.current = null;
        setLastCreativeCustomBrushId(null);
        lastCreativeWasCustomRef.current = false;
        setLastCreativeWasCustom(false);
        penShortcutPrefersCustomRef.current = false;
        lastEraserCustomBrushIdRef.current = brush.id;
        setLastEraserCustomBrushId(brush.id);
      } else if (
        mappedTool !== 'eraser' &&
        lastEraserCustomBrushIdRef.current === brush.id
      ) {
        lastEraserCustomBrushIdRef.current = null;
        setLastEraserCustomBrushId(null);
        lastEraserWasCustomRef.current = false;
        setLastEraserWasCustom(false);
        lastCreativeCustomBrushIdRef.current = brush.id;
        setLastCreativeCustomBrushId(brush.id);
      }
      if (activeCustomBrushIdRef.current === brush.id) {
        setActiveTool(mappedTool);
        if (mappedTool === 'eraser') {
          lastEraserWasCustomRef.current = true;
          setLastEraserWasCustom(true);
        } else if (
          mappedTool === 'pen' ||
          mappedTool === 'watercolor' ||
          mappedTool === 'oil' ||
          mappedTool === 'spray'
        ) {
          lastCreativeWasCustomRef.current = true;
          setLastCreativeWasCustom(true);
          penShortcutPrefersCustomRef.current = true;
          lastColorToolRef.current = mappedTool;
          setLastCreativeTool(mappedTool);
        }
        setBrushSettings((prev) => {
          const next = applyCustomBrushToSettings(prev, brush);
          brushSettingsRef.current = next;
          return next;
        });
      }
    },
    []
  );

  const handleAddCustomBrushesBatch = useCallback(
    async (
      items: Array<{
        record: CustomBrushRecord;
        assets: CustomBrushRuntimeAssets;
      }>
    ) => {
      if (items.length === 0) return;
      for (const item of items) {
        brushAssetCacheRef.current.setDirect(
          item.record.id,
          item.record.tipBlob,
          item.record.grainBlob,
          item.assets
        );
        engineRef.current?.invalidateCustomBrushCache(item.record.id);
      }
      const records = items.map((i) => i.record);
      await saveCustomBrushesBatch(records);
      setCustomBrushes((prev) => {
        const merged = [...prev, ...records];
        merged.sort(
          (a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt
        );
        return merged;
      });
      showToast(`${records.length} 本のカスタムブラシを追加しました`);
    },
    [showToast]
  );

  const handleDeleteCustomBrush = useCallback(
    async (brushId: string) => {
      await deleteCustomBrush(brushId);
      brushAssetCacheRef.current.delete(brushId);
      engineRef.current?.invalidateCustomBrushCache(brushId);
      setCustomBrushes((prev) => prev.filter((b) => b.id !== brushId));
      if (activeCustomBrushIdRef.current === brushId) {
        activeCustomBrushIdRef.current = null;
        setActiveCustomBrushId(null);
      }
      if (lastCreativeCustomBrushIdRef.current === brushId) {
        lastCreativeCustomBrushIdRef.current = null;
        setLastCreativeCustomBrushId(null);
        lastCreativeWasCustomRef.current = false;
        setLastCreativeWasCustom(false);
        penShortcutPrefersCustomRef.current = false;
      }
      if (lastEraserCustomBrushIdRef.current === brushId) {
        lastEraserCustomBrushIdRef.current = null;
        setLastEraserCustomBrushId(null);
        lastEraserWasCustomRef.current = false;
        setLastEraserWasCustom(false);
      }
    },
    []
  );

  const handleReorderCustomBrushes = useCallback(async (orderedIds: string[]) => {
    const orderMap = new Map<string, number>();
    orderedIds.forEach((id, idx) => orderMap.set(id, idx + 1));
    const updated = customBrushesRef.current
      .map((b) => ({
        ...b,
        sortOrder: orderMap.get(b.id) ?? b.sortOrder,
      }))
      .sort((a, b) => a.sortOrder - b.sortOrder);
    setCustomBrushes(updated);
    await saveCustomBrushesBatch(updated);
  }, []);

  const handleSelectDockFolder = useCallback((folderId: string) => {
    setActiveDockFolderId(folderId);
    try {
      window.localStorage.setItem(DOCK_BRUSH_FOLDER_STORAGE_KEY, folderId);
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleSaveCustomBrushFolder = useCallback(
    async (folder: CustomBrushFolder) => {
      await saveCustomBrushFolder(folder);
      setCustomBrushFolders((prev) => {
        const exists = prev.some((f) => f.id === folder.id);
        const next = exists
          ? prev.map((f) => (f.id === folder.id ? folder : f))
          : [...prev, folder];
        next.sort(
          (a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt
        );
        return next;
      });
    },
    []
  );

  const handleSaveCustomBrushFoldersBatch = useCallback(
    async (foldersToSave: readonly CustomBrushFolder[]) => {
      if (foldersToSave.length === 0) return;
      await saveCustomBrushFoldersBatch(foldersToSave);
      setCustomBrushFolders((prev) => {
        const map = new Map<string, CustomBrushFolder>();
        for (const f of prev) map.set(f.id, f);
        for (const f of foldersToSave) map.set(f.id, f);
        return Array.from(map.values()).sort(
          (a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt
        );
      });
    },
    []
  );

  const handleDeleteCustomBrushFolder = useCallback(
    async (
      folderId: string,
      mode: 'keep-brushes' | 'delete-brushes',
      silent = false
    ) => {
      await deleteCustomBrushFolder(folderId, mode);
      setCustomBrushFolders((prev) => prev.filter((f) => f.id !== folderId));

      if (mode === 'delete-brushes') {
        const removedIds = new Set(
          customBrushesRef.current
            .filter((b) => b.folderId === folderId)
            .map((b) => b.id)
        );
        for (const id of removedIds) {
          brushAssetCacheRef.current.delete(id);
          engineRef.current?.invalidateCustomBrushCache(id);
        }
        setCustomBrushes((prev) => prev.filter((b) => b.folderId !== folderId));
        if (
          activeCustomBrushIdRef.current &&
          removedIds.has(activeCustomBrushIdRef.current)
        ) {
          activeCustomBrushIdRef.current = null;
          setActiveCustomBrushId(null);
        }
        if (
          lastCreativeCustomBrushIdRef.current &&
          removedIds.has(lastCreativeCustomBrushIdRef.current)
        ) {
          lastCreativeCustomBrushIdRef.current = null;
          setLastCreativeCustomBrushId(null);
          lastCreativeWasCustomRef.current = false;
          setLastCreativeWasCustom(false);
          penShortcutPrefersCustomRef.current = false;
        }
        if (
          lastEraserCustomBrushIdRef.current &&
          removedIds.has(lastEraserCustomBrushIdRef.current)
        ) {
          lastEraserCustomBrushIdRef.current = null;
          setLastEraserCustomBrushId(null);
          lastEraserWasCustomRef.current = false;
          setLastEraserWasCustom(false);
        }
        if (!silent) {
          showToast('フォルダと中のブラシを削除しました');
        }
      } else {
        const now = Date.now();
        setCustomBrushes((prev) =>
          prev.map((b) =>
            b.folderId === folderId ? {...b, folderId: null, updatedAt: now} : b
          )
        );
        if (!silent) {
          showToast('フォルダを削除しました（ブラシは未分類へ移動）');
        }
      }

      setActiveDockFolderId((prev) => {
        if (prev !== folderId) return prev;
        try {
          window.localStorage.setItem(DOCK_BRUSH_FOLDER_STORAGE_KEY, 'all');
        } catch {
          // ignore
        }
        return 'all';
      });
    },
    [showToast]
  );

  const handleMoveCustomBrushesToFolder = useCallback(
    async (brushIds: readonly string[], targetFolderId: string | null) => {
      if (brushIds.length === 0) return;
      const idSet = new Set(brushIds);
      const now = Date.now();
      const changed: CustomBrushRecord[] = [];
      const nextAll = customBrushesRef.current.map((b) => {
        if (!idSet.has(b.id)) return b;
        const updated = {...b, folderId: targetFolderId, updatedAt: now};
        changed.push(updated);
        return updated;
      });
      if (changed.length === 0) return;
      await saveCustomBrushesBatch(changed);
      setCustomBrushes(nextAll);
      showToast(`${changed.length} 本のブラシを移動しました`);
    },
    [showToast]
  );

  const handleUpdateCustomBrushesBatch = useCallback(
    async (
      updates: ReadonlyArray<{
        id: string;
        folderId?: string | null;
        category?: CustomBrushCategory;
        updatedAt?: number;
      }>,
      toastMessage?: string
    ) => {
      if (updates.length === 0) return;
      const updateMap = new Map(updates.map((u) => [u.id, u]));
      const now = Date.now();
      const changed: CustomBrushRecord[] = [];
      const nextAll = customBrushesRef.current.map((b) => {
        const patch = updateMap.get(b.id);
        if (!patch) return b;
        const updated: CustomBrushRecord = {
          ...b,
          folderId:
            patch.folderId !== undefined ? patch.folderId : b.folderId ?? null,
          category:
            patch.category !== undefined ? patch.category : b.category,
          updatedAt: patch.updatedAt ?? now,
        };
        changed.push(updated);
        return updated;
      });
      if (changed.length === 0) return;
      await saveCustomBrushesBatch(changed);
      setCustomBrushes(nextAll);
      if (toastMessage) {
        showToast(toastMessage);
      }
    },
    [showToast]
  );

  const handleDeleteCustomBrushesBatch = useCallback(
    async (brushIds: readonly string[]) => {
      if (brushIds.length === 0) return;
      const removeSet = new Set(brushIds);
      await deleteCustomBrushesBatch(brushIds);
      for (const id of removeSet) {
        brushAssetCacheRef.current.delete(id);
        engineRef.current?.invalidateCustomBrushCache(id);
      }
      setCustomBrushes((prev) => prev.filter((b) => !removeSet.has(b.id)));
      if (
        activeCustomBrushIdRef.current &&
        removeSet.has(activeCustomBrushIdRef.current)
      ) {
        activeCustomBrushIdRef.current = null;
        setActiveCustomBrushId(null);
      }
      if (
        lastCreativeCustomBrushIdRef.current &&
        removeSet.has(lastCreativeCustomBrushIdRef.current)
      ) {
        lastCreativeCustomBrushIdRef.current = null;
        setLastCreativeCustomBrushId(null);
        lastCreativeWasCustomRef.current = false;
        setLastCreativeWasCustom(false);
        penShortcutPrefersCustomRef.current = false;
      }
      if (
        lastEraserCustomBrushIdRef.current &&
        removeSet.has(lastEraserCustomBrushIdRef.current)
      ) {
        lastEraserCustomBrushIdRef.current = null;
        setLastEraserCustomBrushId(null);
        lastEraserWasCustomRef.current = false;
        setLastEraserWasCustom(false);
      }
      showToast(`${removeSet.size} 本のカスタムブラシを削除しました`);
    },
    [showToast]
  );

  const performEyedropperPick = useCallback(
    (clientX: number, clientY: number, preserveActiveTool = false) => {
      const board = activeBoardRef.current;
      const engine = engineRef.current;
      if (!board || !engine) return;

      const worldPos = screenToWorld(
        clientX,
        clientY,
        viewportRef.current.vw,
        viewportRef.current.vh,
        cameraRef.current
      );
      const picked = engine.pickColorAt(
        worldPos,
        brushSettingsRef.current.eyedropperSource,
        activeLayerIdRef.current,
        board.layers,
        board.backgroundColor
      );

      if (!picked) {
        showToast('選択レイヤーに色がありません');
        return;
      }

      recordRecentColor(picked);

      if (preserveActiveTool) {
        setBrushSettings((prev) => ({
          ...prev,
          color: picked,
        }));
      } else {
        const returnTool = lastColorToolRef.current;
        const rememberedCreative = lastCreativeCustomBrushIdRef.current
          ? customBrushesRef.current.find(
              (b) =>
                b.id === lastCreativeCustomBrushIdRef.current &&
                b.engineKind !== 'eraser'
            ) ?? null
          : null;
        const shouldRestoreCustom =
          lastCreativeWasCustomRef.current && rememberedCreative !== null;

        if (shouldRestoreCustom && rememberedCreative) {
          const mappedTool = mapEngineKindToToolType(
            rememberedCreative.engineKind
          );
          activeCustomBrushIdRef.current = rememberedCreative.id;
          setActiveCustomBrushId(rememberedCreative.id);
          penShortcutPrefersCustomRef.current = true;
          setBrushSettings((prev) => {
            const next = applyCustomBrushToSettings(
              {...prev, color: picked},
              rememberedCreative
            );
            brushSettingsRef.current = next;
            return next;
          });
          setActiveTool(mappedTool);
          void brushAssetCacheRef.current.ensureLoaded(rememberedCreative);
        } else {
          activeCustomBrushIdRef.current = null;
          setActiveCustomBrushId(null);
          const returnKey = getBrushProfileKey(
            returnTool,
            brushSettingsRef.current.penVariant
          );
          const prof = returnKey ? toolProfilesRef.current[returnKey] : null;
          setBrushSettings((prev) => {
            const next = prof
              ? {
                  ...prev,
                  color: picked,
                  ...prof,
                }
              : {
                  ...prev,
                  color: picked,
                };
            brushSettingsRef.current = next;
            return next;
          });
          setActiveTool(returnTool);
        }
      }
      showToast(`${picked.toUpperCase()} を取得しました`, picked);
    },
    [showToast]
  );

  const performInstantEyedropperAtCursor = useCallback(() => {
    const cursor = lastCursorRef.current;
    if (cursor.insideCanvas) {
      performEyedropperPick(cursor.x, cursor.y, true);
    } else {
      handleSelectTool('eyedropper');
      showToast('キャンバス上で押すとクリック不要で色を即取得できます');
    }
  }, [handleSelectTool, performEyedropperPick, showToast]);

  const handleUpdateShortcut = useCallback(
    (actionId: ShortcutActionId, binding: KeyBinding) => {
      setShortcuts((prev) => {
        const next: ShortcutMap = {...prev};
        const conflictId = findConflictingAction(prev, binding, actionId);
        if (conflictId) {
          // Swap bindings cleanly so no action becomes unreachable
          next[conflictId] = {...prev[actionId]};
        }
        next[actionId] = binding;
        saveShortcuts(next);
        return next;
      });
    },
    []
  );

  const handleResetShortcuts = useCallback(() => {
    const defaults = createDefaultShortcuts();
    setShortcuts(defaults);
    saveShortcuts(defaults);
  }, []);

  const handleChangeGlobalPressure = useCallback(
    (next: GlobalPressureSettings) => {
      globalPressureRef.current = next;
      setGlobalPressure(next);
      saveGlobalPressureToStorage(next);
    },
    []
  );

  const handleUpdateBrushSettings = useCallback(
    (partial: Partial<BrushSettings>) => {
      setBrushSettings((prev) => {
        const currentTool = activeToolRef.current;

        // Switching between pencil and ink recalls each pen variant's tailored profile
        if (
          currentTool === 'pen' &&
          partial.penVariant !== undefined &&
          partial.penVariant !== prev.penVariant
        ) {
          const nextKey = getBrushProfileKey('pen', partial.penVariant);
          const nextProf = nextKey ? toolProfilesRef.current[nextKey] : null;
          const next: BrushSettings = nextProf
            ? {
                ...prev,
                ...partial,
                size: nextProf.size,
                opacity: nextProf.opacity,
                smoothing: nextProf.smoothing,
                pressureEnabled: nextProf.pressureEnabled,
                pressureSizeEnabled: nextProf.pressureSizeEnabled,
                pressureMinSize: nextProf.pressureMinSize,
                pressureOpacityEnabled: nextProf.pressureOpacityEnabled,
                pressureMinOpacity: nextProf.pressureMinOpacity,
                taperEnabled: nextProf.taperEnabled,
                taperStrength: nextProf.taperStrength,
                ...(nextProf.pencilHardness !== undefined
                  ? {pencilHardness: nextProf.pencilHardness}
                  : {}),
                ...(nextProf.pencilGrain !== undefined
                  ? {pencilGrain: nextProf.pencilGrain}
                  : {}),
                ...(nextProf.pencilTiltEnabled !== undefined
                  ? {pencilTiltEnabled: nextProf.pencilTiltEnabled}
                  : {}),
              }
            : {...prev, ...partial};
          brushSettingsRef.current = next;
          return next;
        }

        const next = {...prev, ...partial};
        brushSettingsRef.current = next;

        const activeCustomId = activeCustomBrushIdRef.current;
        if (
          activeCustomId &&
          (partial.size !== undefined ||
            partial.opacity !== undefined ||
            partial.smoothing !== undefined ||
            partial.pressureEnabled !== undefined ||
            partial.pressureSizeEnabled !== undefined ||
            partial.pressureMinSize !== undefined ||
            partial.pressureOpacityEnabled !== undefined ||
            partial.pressureMinOpacity !== undefined ||
            partial.taperEnabled !== undefined ||
            partial.taperStrength !== undefined ||
            partial.pencilHardness !== undefined ||
            partial.pencilGrain !== undefined ||
            partial.pencilTiltEnabled !== undefined ||
            partial.oilMix !== undefined ||
            partial.oilLoad !== undefined ||
            partial.airbrushHardness !== undefined ||
            partial.airbrushGrain !== undefined)
        ) {
          const target = customBrushesRef.current.find(
            (b) => b.id === activeCustomId
          );
          if (target) {
            const updatedBrush: CustomBrushRecord = {
              ...target,
              size: next.size,
              opacity: next.opacity,
              smoothing: next.smoothing,
              pressureEnabled: next.pressureEnabled,
              pressureSizeEnabled: next.pressureSizeEnabled,
              pressureMinSize: next.pressureMinSize,
              pressureOpacityEnabled: next.pressureOpacityEnabled,
              pressureMinOpacity: next.pressureMinOpacity,
              taperEnabled: next.taperEnabled,
              taperStrength: next.taperStrength,
              pencilHardness: next.pencilHardness,
              pencilGrain: next.pencilGrain,
              pencilTiltEnabled: next.pencilTiltEnabled,
              oilMix: next.oilMix,
              oilLoad: next.oilLoad,
              airbrushHardness: next.airbrushHardness,
              airbrushGrain: next.airbrushGrain,
              updatedAt: Date.now(),
            };
            setCustomBrushes((list) =>
              list.map((b) => (b.id === activeCustomId ? updatedBrush : b))
            );
            if (customBrushSaveTimerRef.current !== null) {
              window.clearTimeout(customBrushSaveTimerRef.current);
            }
            customBrushSaveTimerRef.current = window.setTimeout(() => {
              customBrushSaveTimerRef.current = null;
              void saveCustomBrush(updatedBrush);
            }, 260);
          }
          return next;
        }

        const profileKey = getBrushProfileKey(currentTool, next.penVariant);
        if (
          profileKey &&
          (partial.size !== undefined ||
            partial.opacity !== undefined ||
            partial.smoothing !== undefined ||
            partial.pressureEnabled !== undefined ||
            partial.pressureSizeEnabled !== undefined ||
            partial.pressureMinSize !== undefined ||
            partial.pressureOpacityEnabled !== undefined ||
            partial.pressureMinOpacity !== undefined ||
            partial.taperEnabled !== undefined ||
            partial.taperStrength !== undefined ||
            partial.pencilHardness !== undefined ||
            partial.pencilGrain !== undefined ||
            partial.pencilTiltEnabled !== undefined ||
            partial.airbrushMode !== undefined ||
            partial.airbrushHardness !== undefined ||
            partial.airbrushGrain !== undefined ||
            partial.airbrushBlurStrength !== undefined)
        ) {
          toolProfilesRef.current = {
            ...toolProfilesRef.current,
            [profileKey]: {
              ...toolProfilesRef.current[profileKey],
              size: next.size,
              opacity: next.opacity,
              smoothing: next.smoothing,
              pressureEnabled: next.pressureEnabled,
              pressureSizeEnabled: next.pressureSizeEnabled,
              pressureMinSize: next.pressureMinSize,
              pressureOpacityEnabled: next.pressureOpacityEnabled,
              pressureMinOpacity: next.pressureMinOpacity,
              taperEnabled: next.taperEnabled,
              taperStrength: next.taperStrength,
              ...(profileKey === 'pen-pencil'
                ? {
                    pencilHardness: next.pencilHardness,
                    pencilGrain: next.pencilGrain,
                    pencilTiltEnabled: next.pencilTiltEnabled,
                  }
                : {}),
              ...(profileKey === 'spray'
                ? {
                    airbrushMode: next.airbrushMode,
                    airbrushHardness: next.airbrushHardness,
                    airbrushGrain: next.airbrushGrain,
                    airbrushBlurStrength: next.airbrushBlurStrength,
                  }
                : {}),
            },
          };
          saveToolProfilesToStorage(toolProfilesRef.current);
        }
        if (
          partial.fillTolerance !== undefined ||
          partial.fillGapClose !== undefined ||
          partial.fillExpand !== undefined
        ) {
          saveFillSettingsToStorage({
            fillTolerance: next.fillTolerance,
            fillGapClose: next.fillGapClose,
            fillExpand: next.fillExpand,
          });
        }
        return next;
      });
    },
    []
  );

  // Reset current built-in tool's parameters back to defaults while preserving drawing color
  const handleResetCurrentToolToDefault = useCallback(() => {
    const currentTool = activeToolRef.current;
    const defaults = createDefaultToolBrushProfiles();

    if (currentTool === 'fill') {
      const resetFill: PersistedFillSettings = {
        fillTolerance: 28,
        fillGapClose: 0,
        fillExpand: 1,
      };
      saveFillSettingsToStorage(resetFill);
      setBrushSettings((prev) => {
        const next: BrushSettings = {
          ...prev,
          fillMode: 'bucket',
          fillTolerance: resetFill.fillTolerance,
          fillGapClose: resetFill.fillGapClose,
          fillExpand: resetFill.fillExpand,
          opacity: 1,
        };
        brushSettingsRef.current = next;
        return next;
      });
      showToast('塗りつぶし設定を初期値に戻しました');
      return;
    }

    if (currentTool === 'eyedropper') {
      setBrushSettings((prev) => {
        const next: BrushSettings = {
          ...prev,
          eyedropperSource: 'all',
        };
        brushSettingsRef.current = next;
        return next;
      });
      showToast('スポイト設定を初期値に戻しました');
      return;
    }

    if (currentTool === 'select') {
      setBrushSettings((prev) => {
        const next: BrushSettings = {
          ...prev,
          selectionShape: 'lasso',
        };
        brushSettingsRef.current = next;
        return next;
      });
      showToast('選択設定を初期値に戻しました');
      return;
    }

    if (currentTool === 'gradient') {
      setGradientSettings((prev) => {
        const next: GradientSettings = {
          ...prev,
          shape: 'linear',
          opacity: 1,
          scope: 'area',
          regionReference: 'all',
          regionTolerance: 28,
          angleSnap15: false,
        };
        gradientSettingsRef.current = next;
        return next;
      });
      showToast('グラデーション設定を初期値に戻しました');
      return;
    }

    const profileKey = getBrushProfileKey(
      currentTool,
      brushSettingsRef.current.penVariant
    );
    if (!profileKey) return;
    const defProf = defaults[profileKey];
    toolProfilesRef.current = {
      ...toolProfilesRef.current,
      [profileKey]: {...defProf},
    };
    saveToolProfilesToStorage(toolProfilesRef.current);

    setBrushSettings((prev) => {
      const next: BrushSettings = {
        ...prev,
        // Strictly preserve current drawing color
        size: defProf.size,
        opacity: defProf.opacity,
        smoothing: defProf.smoothing,
        pressureEnabled: defProf.pressureEnabled,
        pressureSizeEnabled: defProf.pressureSizeEnabled,
        pressureMinSize: defProf.pressureMinSize,
        pressureOpacityEnabled: defProf.pressureOpacityEnabled,
        pressureMinOpacity: defProf.pressureMinOpacity,
        taperEnabled: defProf.taperEnabled,
        taperStrength: defProf.taperStrength,
        ...(profileKey === 'pen-pencil'
          ? {
              pencilHardness: defProf.pencilHardness ?? 'HB',
              pencilGrain: defProf.pencilGrain ?? 0.55,
              pencilTiltEnabled: defProf.pencilTiltEnabled ?? true,
            }
          : {}),
        ...(profileKey === 'oil'
          ? {
              oilMix: 0.58,
              oilLoad: 0.72,
            }
          : {}),
        ...(profileKey === 'spray'
          ? {
              airbrushMode: defProf.airbrushMode ?? 'paint',
              airbrushHardness: defProf.airbrushHardness ?? 0.15,
              airbrushGrain: defProf.airbrushGrain ?? 0,
              airbrushBlurStrength: defProf.airbrushBlurStrength ?? 0.55,
            }
          : {}),
      };
      brushSettingsRef.current = next;
      return next;
    });
    showToast('ブラシ設定を初期値に戻しました');
  }, [showToast]);

  const handleStepBrushSize = useCallback(
    (direction: -1 | 1) => {
      const currentTool = activeToolRef.current;
      const targetTool: ToolType =
        currentTool === 'hand' ||
        currentTool === 'fill' ||
        currentTool === 'select' ||
        currentTool === 'eyedropper'
          ? lastColorToolRef.current
          : currentTool;

      setBrushSettings((prev) => {
        const step =
          direction > 0
            ? prev.size < 10
              ? 1
              : prev.size < 24
                ? 2
                : prev.size < 60
                  ? 4
                  : prev.size < 120
                    ? 8
                    : prev.size < 240
                      ? 16
                      : 25
            : prev.size <= 10
              ? 1
              : prev.size <= 24
                ? 2
                : prev.size <= 60
                  ? 4
                  : prev.size <= 120
                    ? 8
                    : prev.size <= 240
                      ? 16
                      : 25;
        const nextSize = clamp(
          prev.size + direction * step,
          MIN_BRUSH_SIZE,
          MAX_BRUSH_SIZE
        );
        const next = {...prev, size: nextSize};
        brushSettingsRef.current = next;
        const activeCustomId = activeCustomBrushIdRef.current;
        if (
          activeCustomId &&
          currentTool !== 'hand' &&
          currentTool !== 'fill' &&
          currentTool !== 'select' &&
          currentTool !== 'eyedropper'
        ) {
          const target = customBrushesRef.current.find(
            (b) => b.id === activeCustomId
          );
          if (target) {
            const updatedBrush: CustomBrushRecord = {
              ...target,
              size: nextSize,
              updatedAt: Date.now(),
            };
            setCustomBrushes((list) =>
              list.map((b) => (b.id === activeCustomId ? updatedBrush : b))
            );
            if (customBrushSaveTimerRef.current !== null) {
              window.clearTimeout(customBrushSaveTimerRef.current);
            }
            customBrushSaveTimerRef.current = window.setTimeout(() => {
              customBrushSaveTimerRef.current = null;
              void saveCustomBrush(updatedBrush);
            }, 260);
          }
        } else {
          const profileKey = getBrushProfileKey(targetTool, next.penVariant);
          if (profileKey) {
            toolProfilesRef.current = {
              ...toolProfilesRef.current,
              [profileKey]: {
                ...toolProfilesRef.current[profileKey],
                size: nextSize,
              },
            };
            saveToolProfilesToStorage(toolProfilesRef.current);
          }
        }
        showBrushSizeHud(nextSize, next.color, targetTool === 'eraser');
        return next;
      });
    },
    [showBrushSizeHud]
  );

  // Fill entire current visible viewport on active layer
  const handleFillWholeViewport = useCallback(() => {
    const board = activeBoardRef.current;
    const engine = engineRef.current;
    if (!board || !engine) return;
    const activeLayer = board.layers.find((l) => l.id === activeLayerIdRef.current);
    if (!activeLayer) return;
    if (activeLayer.isFolder) {
      showToast(
        'フォルダには直接描画できません（中のレイヤーを選択してください）'
      );
      return;
    }
    if (!isLayerEffectivelyVisible(activeLayer, board.layers)) {
      showToast('選択中のレイヤーは非表示です');
      return;
    }
    if (isLayerEffectivelyLocked(activeLayer, board.layers)) {
      showToast(`${activeLayer.name} はロック中です`);
      return;
    }

    const corners = getScreenRectWorldCorners(
      0,
      0,
      viewportRef.current.vw,
      viewportRef.current.vh,
      viewportRef.current.vw,
      viewportRef.current.vh,
      cameraRef.current
    );
    engine.fillPolygon(
      activeLayerIdRef.current,
      corners,
      brushSettingsRef.current.color,
      brushSettingsRef.current.opacity
    );
    recordRecentColor(brushSettingsRef.current.color);
    requestRender();
    showToast('表示範囲を塗りつぶしました');
  }, [recordRecentColor, requestRender, showToast]);

  // Camera HUD helpers
  const updateCamera = useCallback(
    (next: CameraState) => {
      let resolved = next;
      if (activeBookRef.current) {
        const dims = resolvePageDimensions(
          activeBookRef.current,
          activePageRef.current
        );
        resolved = clampCameraToPageBounds(
          next,
          {
            width: dims.width,
            height: dims.height,
          },
          viewportRef.current.vw,
          viewportRef.current.vh
        );
      }
      cameraRef.current = resolved;
      setCamera(resolved);
      requestRender();
    },
    [requestRender]
  );

  const handlePanCameraToWorld = useCallback(
    (worldX: number, worldY: number) => {
      const cur = cameraRef.current;
      updateCamera({
        ...cur,
        x: worldX,
        y: worldY,
      });
    },
    [updateCamera]
  );

  const handleZoomStep = useCallback(
    (factor: number) => {
      const cur = cameraRef.current;
      updateCamera({
        ...cur,
        zoom: clamp(cur.zoom * factor, MIN_ZOOM, MAX_ZOOM),
      });
    },
    [updateCamera]
  );

  const handleRotateStep = useCallback(
    (deltaDeg: number) => {
      const cur = cameraRef.current;
      const flipSign = cur.flipHorizontal ? -1 : 1;
      updateCamera({
        ...cur,
        rotation: normalizeAngleRad(cur.rotation + flipSign * degToRad(deltaDeg)),
      });
    },
    [updateCamera]
  );

  const handleToggleFlipHorizontal = useCallback(() => {
    const cur = cameraRef.current;
    const nextFlipped = !cur.flipHorizontal;
    updateCamera({
      ...cur,
      flipHorizontal: nextFlipped,
    });
    showToast(
      nextFlipped ? '左右反転プレビュー ON' : '左右反転プレビュー OFF'
    );
  }, [showToast, updateCamera]);

  const handleFlipCanvasDataHorizontal = useCallback(() => {
    const board = activeBoardRef.current;
    const engine = engineRef.current;
    if (!board || !engine) return;
    if (transformSessionRef.current) {
      commitActiveTransform(true);
    }
    if (activeGradientDraftRef.current) {
      commitActiveGradientDraft(true);
    }
    const targetIds = board.layers
      .filter((l) => !l.isFolder && !isLayerEffectivelyLocked(l, board.layers))
      .map((l) => l.id);
    if (targetIds.length === 0) {
      showToast('左右反転できるロック解除済みレイヤーがありません');
      return;
    }
    const canvasWidth = activeBookRef.current
      ? resolvePageDimensions(activeBookRef.current, activePageRef.current).width
      : Math.max(1, Math.round(viewportRef.current.vw));
    const flipped = engine.flipLayersHorizontalWithHistory(
      targetIds,
      canvasWidth
    );
    if (!flipped) {
      showToast('反転対象の描画がありません');
      return;
    }
    setLayerThumbVersion((v) => v + 1);
    scheduleTimelapseCommitCapture(board.id);
    requestRender();
    showToast('キャンバス全体の描画データを左右反転しました');
  }, [
    commitActiveGradientDraft,
    commitActiveTransform,
    requestRender,
    scheduleTimelapseCommitCapture,
    showToast,
  ]);

  const handleFlipLayerDataHorizontal = useCallback(() => {
    const board = activeBoardRef.current;
    const engine = engineRef.current;
    if (!board || !engine) return;
    if (transformSessionRef.current) {
      commitActiveTransform(true);
    }
    if (activeGradientDraftRef.current) {
      commitActiveGradientDraft(true);
    }
    const selIds =
      selectedLayerIdsRef.current.length > 0
        ? selectedLayerIdsRef.current
        : [activeLayerIdRef.current];
    const expanded = collectSelectedSubtreeIds(selIds, board.layers);
    const targetIds = board.layers
      .filter(
        (l) =>
          expanded.has(l.id) &&
          !l.isFolder &&
          !isLayerEffectivelyLocked(l, board.layers)
      )
      .map((l) => l.id);
    if (targetIds.length === 0) {
      showToast('左右反転できるロック解除済みレイヤーがありません');
      return;
    }
    const canvasWidth = activeBookRef.current
      ? resolvePageDimensions(activeBookRef.current, activePageRef.current).width
      : Math.max(1, Math.round(viewportRef.current.vw));
    const flipped = engine.flipLayersHorizontalWithHistory(
      targetIds,
      canvasWidth
    );
    if (!flipped) {
      showToast('選択レイヤーに反転対象の描画がありません');
      return;
    }
    setLayerThumbVersion((v) => v + 1);
    scheduleTimelapseCommitCapture(board.id);
    requestRender();
    showToast(
      targetIds.length > 1
        ? `${targetIds.length}枚のレイヤーを左右反転しました`
        : '選択レイヤーの描画データを左右反転しました'
    );
  }, [
    commitActiveGradientDraft,
    commitActiveTransform,
    requestRender,
    scheduleTimelapseCommitCapture,
    showToast,
  ]);

  const performAutoSelectLayerAtWorld = useCallback(
    (
      worldX: number,
      worldY: number,
      options?: {quiet?: boolean}
    ): LayerId | null => {
      const board = activeBoardRef.current;
      const engine = engineRef.current;
      if (!board || !engine) return null;
      const pickedId = engine.pickTopVisibleLayerAtWorld(
        worldX,
        worldY,
        board.layers,
        4
      );
      if (!pickedId) {
        if (!options?.quiet) {
          showToast('タッチ位置に描画のある可視レイヤーが見つかりません');
        }
        return null;
      }
      const pickedLayer = board.layers.find((l) => l.id === pickedId);
      if (!pickedLayer) return null;

      let resolvedId = pickedLayer.id;
      let resolvedName = pickedLayer.name;
      if (
        moveLayerSettingsRef.current.selectParentFolder &&
        pickedLayer.parentFolderId
      ) {
        const parentFolder = board.layers.find(
          (l) => l.id === pickedLayer.parentFolderId && l.isFolder
        );
        if (parentFolder) {
          resolvedId = parentFolder.id;
          resolvedName = parentFolder.name;
        }
      }

      handleSelectLayer(resolvedId, 'single');
      if (!options?.quiet) {
        showToast(`選択: ${resolvedName}`);
      }
      return resolvedId;
    },
    [handleSelectLayer, showToast]
  );

  const nudgeSelectedLayersByKey = useCallback(
    (dx: number, dy: number) => {
      const board = activeBoardRef.current;
      const engine = engineRef.current;
      if (!board || !engine) return;
      const selIds =
        selectedLayerIdsRef.current.length > 0
          ? selectedLayerIdsRef.current
          : [activeLayerIdRef.current];
      const targets = collectEditableRasterLayerIdsFromSelection(
        selIds,
        board.layers
      );
      if (targets.length === 0) {
        showToast('移動できる表示中・ロック解除済みのレイヤーがありません');
        return;
      }
      const moved = engine.translateLayersWithHistory(targets, dx, dy);
      if (!moved) return;
      setLayerThumbVersion((v) => v + 1);
      scheduleTimelapseCommitCapture(board.id);
      requestRender();
      flashLayerMoveHud(dx, dy, targets.length, dx !== 0 && dy === 0 ? 'x' : dy !== 0 && dx === 0 ? 'y' : null);
    },
    [flashLayerMoveHud, requestRender, scheduleTimelapseCommitCapture, showToast]
  );

  const handleResetRotation = useCallback(() => {
    updateCamera({...cameraRef.current, rotation: 0});
  }, [updateCamera]);

  const handleResetView = useCallback(() => {
    if (activeBookRef.current) {
      const liveVw = Math.max(
        1,
        Math.round(canvasRef.current?.clientWidth || viewportRef.current.vw)
      );
      const liveVh = Math.max(
        1,
        Math.round(canvasRef.current?.clientHeight || viewportRef.current.vh)
      );
      updateCamera(
        computeBookFitCamera(
          activeBookRef.current,
          liveVw,
          liveVh,
          activePageRef.current
        )
      );
      return;
    }
    updateCamera(createDefaultCamera());
  }, [updateCamera]);

  // Undo / Redo actions + Progressive Auto-Repeat (Keyboard & Dock Buttons)
  const historyRepeatRef = useRef<{
    timerId: number | null;
    direction: 'undo' | 'redo' | null;
    source: 'keyboard' | 'button' | null;
    keyCode: string | null;
    stepsExecuted: number;
    didStepDuringRepeat: boolean;
    didLayerChangeDuringRepeat: boolean;
  }>({
    timerId: null,
    direction: null,
    source: null,
    keyCode: null,
    stepsExecuted: 0,
    didStepDuringRepeat: false,
    didLayerChangeDuringRepeat: false,
  });

  const applyRestoredLayerState = useCallback(
    (restored: LayerStructureSnapshot, deferPersist: boolean) => {
      const board = activeBoardRef.current;
      if (!board) return;

      // Preserve non-structural attributes (visibility/lock/opacity/name) for layers that
      // stayed alive, while restoring full metadata for layers revived from deletion/merge.
      const currentById = new Map(board.layers.map((l) => [l.id, l]));
      const nextLayers = canonicalizeLayerTreeOrder(
        restored.layers.map((snapLayer) => {
          const live = currentById.get(snapLayer.id);
          if (!live) {
            return {...snapLayer};
          }
          return {
            ...snapLayer,
            name: live.name,
            visible: live.visible,
            locked: live.locked,
            opacity: live.opacity,
            blendMode: live.blendMode,
            clipToBelow: live.clipToBelow,
            alphaLock: live.alphaLock,
            folderExpanded: live.folderExpanded,
            colorTag: live.colorTag,
          };
        })
      );
      if (nextLayers.length === 0) return;

      const nextActiveLayerId = nextLayers.some(
        (l) => l.id === restored.activeLayerId
      )
        ? restored.activeLayerId
        : nextLayers[0].id;

      const updated: BoardRecord = {
        ...board,
        layers: nextLayers,
        updatedAt: Date.now(),
      };
      activeBoardRef.current = updated;
      setActiveBoard(updated);

      activeLayerIdRef.current = nextActiveLayerId;
      setActiveLayerId(nextActiveLayerId);

      if (!nextLayers.some((l) => l.id === pasteTargetLayerIdRef.current)) {
        pasteTargetManuallySetRef.current = false;
        const nextPaste =
          nextLayers.find(
            (l) => l.id === nextActiveLayerId && isLayerEditable(l, nextLayers)
          ) ??
          nextLayers.find((l) => isLayerEditable(l, nextLayers)) ??
          nextLayers[0];
        pasteTargetLayerIdRef.current = nextPaste.id;
        setPasteTargetLayerId(nextPaste.id);
      }

      const validIdSet = new Set(nextLayers.map((l) => l.id));
      const revivedIds = nextLayers
        .filter((l) => !currentById.has(l.id))
        .map((l) => l.id);
      setSelectionCustomLayerIds((prev) => {
        const filtered = prev.filter((id) => validIdSet.has(id));
        for (const rid of revivedIds) {
          if (!filtered.includes(rid)) filtered.push(rid);
        }
        return filtered.length > 0 ? filtered : [nextActiveLayerId];
      });

      if (activeBookRef.current && engineRef.current) {
        setMemoryAdvisory(
          computeSketchbookMemoryAdvisory({
            pageWidth: activeBookRef.current.pageWidth,
            pageHeight: activeBookRef.current.pageHeight,
            layerCount: nextLayers.length,
            activeTileCount: engineRef.current.getTotalActiveTileCount(),
            isTouchDevice,
          })
        );
      }

      engineRef.current?.syncLayerMetadata(nextLayers);
      engineRef.current?.invalidateCompositeCache();
      if (deferPersist) {
        historyRepeatRef.current.didLayerChangeDuringRepeat = true;
      } else {
        scheduleBoardSave(updated, true);
      }
    },
    [isTouchDevice, scheduleBoardSave]
  );

  const stopHistoryRepeat = useCallback(() => {
    const state = historyRepeatRef.current;
    if (state.timerId !== null) {
      window.clearTimeout(state.timerId);
      state.timerId = null;
    }
    const shouldPersistTiles = state.didStepDuringRepeat;
    const shouldPersistLayers = state.didLayerChangeDuringRepeat;
    state.direction = null;
    state.source = null;
    state.keyCode = null;
    state.stepsExecuted = 0;
    state.didStepDuringRepeat = false;
    state.didLayerChangeDuringRepeat = false;
    if (shouldPersistTiles) {
      engineRef.current?.schedulePersistNow();
    }
    if (shouldPersistLayers && activeBoardRef.current) {
      scheduleBoardSave(activeBoardRef.current, true);
    }
  }, [scheduleBoardSave]);

  const hasMoreHistoryStep = useCallback(
    (direction: 'undo' | 'redo'): boolean => {
      if (transformSessionRef.current) {
        // While holding Undo during floating transform, stop cleanly at initial state
        // so continuous repeat never accidentally cancels the whole placement.
        return direction === 'undo'
          ? transformHistoryRef.current.undo.length > 0
          : transformHistoryRef.current.redo.length > 0;
      }
      return direction === 'undo'
        ? (engineRef.current?.canUndo() ?? false)
        : (engineRef.current?.canRedo() ?? false);
    },
    []
  );

  const runHistoryStep = useCallback(
    (direction: 'undo' | 'redo', deferPersist: boolean): boolean => {
      finalizeCanvasInteractionsRef.current?.(true);
      if (transformSessionRef.current) {
        const stack = transformHistoryRef.current;
        if (direction === 'undo') {
          const prevSnap = stack.undo.pop();
          if (prevSnap) {
            const curSnap = captureTransformSnapshot();
            if (curSnap) {
              stack.redo.push(curSnap);
            }
            applyTransformHistorySnapshot(prevSnap);
            syncTransformHistoryCounts();
            return true;
          }
          cancelActiveTransform();
          // Return false so cancelling a placement never cascades into continuous undo
          return false;
        }
        const nextSnap = stack.redo.pop();
        if (!nextSnap) return false;
        const curSnap = captureTransformSnapshot();
        if (curSnap) {
          stack.undo.push(curSnap);
        }
        applyTransformHistorySnapshot(nextSnap);
        syncTransformHistoryCounts();
        return true;
      }

      const res =
        direction === 'undo'
          ? engineRef.current?.undo({deferPersist})
          : engineRef.current?.redo({deferPersist});
      if (!res?.applied) return false;
      if (res.layerState) {
        applyRestoredLayerState(res.layerState, deferPersist);
      }
      requestRender();
      return true;
    },
    [
      applyRestoredLayerState,
      applyTransformHistorySnapshot,
      cancelActiveTransform,
      captureTransformSnapshot,
      requestRender,
      syncTransformHistoryCounts,
    ]
  );

  const startHistoryRepeat = useCallback(
    (
      direction: 'undo' | 'redo',
      source: 'keyboard' | 'button',
      keyCode: string | null = null
    ) => {
      stopHistoryRepeat();
      const steppedFirst = runHistoryStep(direction, false);
      if (!steppedFirst) return;

      if (!hasMoreHistoryStep(direction)) return;

      const state = historyRepeatRef.current;
      state.direction = direction;
      state.source = source;
      state.keyCode = keyCode;
      state.stepsExecuted = 0;
      state.didStepDuringRepeat = false;
      state.didLayerChangeDuringRepeat = false;

      const scheduleTick = (delayMs: number) => {
        historyRepeatRef.current.timerId = window.setTimeout(() => {
          const cur = historyRepeatRef.current;
          if (!cur.direction) return;
          const stepped = runHistoryStep(cur.direction, true);
          if (!stepped) {
            stopHistoryRepeat();
            return;
          }
          cur.stepsExecuted += 1;
          cur.didStepDuringRepeat = true;
          if (!hasMoreHistoryStep(cur.direction)) {
            stopHistoryRepeat();
            return;
          }
          scheduleTick(80);
        }, delayMs);
      };

      // Initial 320ms hold delay, then smooth 80ms continuous Undo/Redo interval
      scheduleTick(320);
    },
    [hasMoreHistoryStep, runHistoryStep, stopHistoryRepeat]
  );

  useEffect(() => {
    const onVisibilityStop = () => {
      if (document.visibilityState === 'hidden') {
        stopHistoryRepeat();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityStop);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityStop);
      stopHistoryRepeat();
    };
  }, [stopHistoryRepeat]);

  const handleUndo = useCallback(() => {
    stopHistoryRepeat();
    runHistoryStep('undo', false);
  }, [runHistoryStep, stopHistoryRepeat]);

  const handleRedo = useCallback(() => {
    stopHistoryRepeat();
    runHistoryStep('redo', false);
  }, [runHistoryStep, stopHistoryRepeat]);

  const handleChangeHistoryLimit = useCallback((limit: number) => {
    const normalized = normalizeHistoryLimit(limit);
    historyLimitRef.current = normalized;
    setHistoryLimit(normalized);
    saveHistoryLimitToStorage(normalized);
    engineRef.current?.setHistoryLimit(normalized);
  }, []);

  // Customizable Keyboard Shortcuts & Clickless Instant Eyedropper
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Never intercept while editing shortcuts, transferring backups, or typing inside form inputs
      if (
        showShortcutModalRef.current ||
        showDataTransferModalRef.current ||
        showBrushStudioModalRef.current ||
        showImageTrimModalRef.current
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (
        e.code === 'Escape' &&
        interactionRef.current.mode === 'straight-preview'
      ) {
        e.preventDefault();
        straightLineDraftRef.current = null;
        setStraightPreview(null);
        finalizeCanvasInteractionsRef.current?.(false);
        return;
      }

      const map = shortcutsRef.current;

      // Hold-key straight-line drawing activation (default: standalone Shift; customizable)
      if (matchesKeyBinding(e, map.straightLineHold)) {
        straightLineKeyHeldRef.current = true;
        if (map.straightLineHold.code !== 'Shift') {
          e.preventDefault();
          return;
        }
      }

      if (matchesKeyBinding(e, map.toggleDock)) {
        e.preventDefault();
        if (!e.repeat) {
          setActivePopover(null);
          setIsDockCollapsed((v) => !v);
        }
        return;
      }

      // 1) Clickless instant eyedropper at current cursor position (default: Alt / Option)
      if (matchesKeyBinding(e, map.eyedropperInstant)) {
        e.preventDefault();
        if (!e.repeat) {
          performInstantEyedropperAtCursor();
        }
        return;
      }

      // 2) History (app-managed auto-repeat: 320ms initial delay, 80ms interval; skipped while modals are open)
      if (!isOverlayBlockingRef.current) {
        const isRedoShortcut =
          matchesKeyBinding(e, map.redo) ||
          ((e.metaKey || e.ctrlKey) && e.code === 'KeyY' && !e.shiftKey);
        if (isRedoShortcut) {
          e.preventDefault();
          const rep = historyRepeatRef.current;
          if (
            rep.source === 'keyboard' &&
            rep.direction === 'redo' &&
            (e.repeat || rep.keyCode === e.code)
          ) {
            return;
          }
          startHistoryRepeat('redo', 'keyboard', e.code);
          return;
        }
        if (matchesKeyBinding(e, map.undo)) {
          e.preventDefault();
          const rep = historyRepeatRef.current;
          if (
            rep.source === 'keyboard' &&
            rep.direction === 'undo' &&
            (e.repeat || rep.keyCode === e.code)
          ) {
            return;
          }
          startHistoryRepeat('undo', 'keyboard', e.code);
          return;
        }
      }

      if (
        historyRepeatRef.current.source === 'keyboard' &&
        !isModifierKeyCode(e.code)
      ) {
        stopHistoryRepeat();
      }

      // 2b) Layer Move tool arrow-key nudging (1px / Shift+Arrow 10px, supports smooth key repeat)
      if (
        !isOverlayBlockingRef.current &&
        activeToolRef.current === 'moveLayer' &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        !transformSessionRef.current &&
        !layerAdjustmentStateRef.current &&
        (e.code === 'ArrowLeft' ||
          e.code === 'ArrowRight' ||
          e.code === 'ArrowUp' ||
          e.code === 'ArrowDown')
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx =
          e.code === 'ArrowLeft' ? -step : e.code === 'ArrowRight' ? step : 0;
        const dy =
          e.code === 'ArrowUp' ? -step : e.code === 'ArrowDown' ? step : 0;
        nudgeSelectedLayersByKey(dx, dy);
        return;
      }

      // 3) Brush sizing (allow smooth repeat while holding key)
      if (matchesKeyBinding(e, map.brushSmaller)) {
        e.preventDefault();
        handleStepBrushSize(-1);
        return;
      }
      if (matchesKeyBinding(e, map.brushLarger)) {
        e.preventDefault();
        handleStepBrushSize(1);
        return;
      }

      // 4) Canvas zoom & rotation
      if (matchesKeyBinding(e, map.zoomIn)) {
        e.preventDefault();
        handleZoomStep(1.25);
        return;
      }
      if (matchesKeyBinding(e, map.zoomOut)) {
        e.preventDefault();
        handleZoomStep(1 / 1.25);
        return;
      }
      if (matchesKeyBinding(e, map.rotateLeft)) {
        e.preventDefault();
        handleRotateStep(-15);
        return;
      }
      if (matchesKeyBinding(e, map.rotateRight)) {
        e.preventDefault();
        handleRotateStep(15);
        return;
      }

      if (e.repeat) {
        if (
          (e.code === 'Tab' || e.code === 'Space') &&
          Object.values(map).some((binding) => matchesKeyBinding(e, binding))
        ) {
          e.preventDefault();
        }
        return;
      }

      // 5) Modals & panels
      if (matchesKeyBinding(e, map.toggleShortcuts)) {
        e.preventDefault();
        setShowShortcutModal((v) => !v);
        return;
      }
      if (matchesKeyBinding(e, map.exportImage)) {
        e.preventDefault();
        setActivePopover(null);
        setExportScope('viewport');
        setShowExportModal(true);
        return;
      }
      if (matchesKeyBinding(e, map.toggleLayers)) {
        e.preventDefault();
        setIsDockCollapsed(false);
        setActivePopover((prev) => (prev === 'layers' ? null : 'layers'));
        return;
      }
      if (matchesKeyBinding(e, map.toggleColorWindow)) {
        e.preventDefault();
        setIsColorWindowOpen((v) => !v);
        return;
      }
      if (matchesKeyBinding(e, map.toggleNavigator)) {
        e.preventDefault();
        setIsNavigatorOpen((v) => !v);
        return;
      }
      if (matchesKeyBinding(e, map.toggleReferenceWindow)) {
        e.preventDefault();
        setIsReferenceWindowOpen((v) => !v);
        return;
      }
      if (matchesKeyBinding(e, map.openPageOverview)) {
        e.preventDefault();
        if (activeBoardRef.current) {
          persistBoardMetadata(activeBoardRef.current, true);
        }
        setShowPageOverview(true);
        return;
      }
      if (matchesKeyBinding(e, map.openTextInsert)) {
        e.preventDefault();
        setActivePopover(null);
        setShowTextInsertModal(true);
        return;
      }
      if (matchesKeyBinding(e, map.openTimelapseModal)) {
        e.preventDefault();
        if (activeGradientDraftRef.current) {
          commitActiveGradientDraft(true);
        }
        void flushTimelapseQueue().then(() => {
          setShowTimelapseModal(true);
        });
        return;
      }

      // Layer Adjustment, Gradient, Selection & Transform quick keys (Enter / Escape / Delete / Backspace)
      if (e.key === 'Enter' && layerAdjustmentStateRef.current) {
        e.preventDefault();
        handleApplyLayerAdjustment();
        return;
      }
      if (
        e.key === 'Enter' &&
        activeGradientDraftRef.current &&
        !activeGradientDraftRef.current.isDraggingInitial
      ) {
        e.preventDefault();
        commitActiveGradientDraft();
        return;
      }
      if (e.key === 'Enter' && transformSessionRef.current) {
        e.preventDefault();
        commitActiveTransform();
        return;
      }
      if (e.key === 'Escape') {
        if (layerAdjustmentStateRef.current) {
          e.preventDefault();
          handleCancelLayerAdjustment();
          return;
        }
        if (activeGradientDraftRef.current) {
          e.preventDefault();
          cancelActiveGradientDraft();
          return;
        }
        if (transformSessionRef.current) {
          e.preventDefault();
          cancelActiveTransform();
          return;
        }
        if (activeSelectionRef.current) {
          e.preventDefault();
          clearActiveSelection();
          return;
        }
      }
      if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        activeSelectionRef.current
      ) {
        e.preventDefault();
        handleClearSelectionPixels();
        return;
      }

      if (!isOverlayBlockingRef.current) {
        if (matchesKeyBinding(e, map.addLayer)) {
          e.preventDefault();
          handleAddLayer();
          return;
        }
        if (matchesKeyBinding(e, map.deleteLayer)) {
          e.preventDefault();
          handleDeleteLayer(activeLayerIdRef.current);
          return;
        }
        if (matchesKeyBinding(e, map.mergeLayer)) {
          e.preventDefault();
          handleMergeLayerDown(activeLayerIdRef.current);
          return;
        }
        if (matchesKeyBinding(e, map.clearLayer)) {
          e.preventDefault();
          handleClearLayer(activeLayerIdRef.current);
          return;
        }
        if (matchesKeyBinding(e, map.duplicateLayer)) {
          e.preventDefault();
          handleDuplicateLayer(activeLayerIdRef.current);
          return;
        }
        if (matchesKeyBinding(e, map.openLayerAdjustment)) {
          e.preventDefault();
          handleOpenLayerAdjustment('color');
          return;
        }
        if (matchesKeyBinding(e, map.openLayerFilter)) {
          e.preventDefault();
          handleOpenLayerAdjustment('filter');
          return;
        }
        if (matchesKeyBinding(e, map.flipLayerDataHorizontal)) {
          e.preventDefault();
          handleFlipLayerDataHorizontal();
          return;
        }
        if (matchesKeyBinding(e, map.flipCanvasDataHorizontal)) {
          e.preventDefault();
          handleFlipCanvasDataHorizontal();
          return;
        }
        if (matchesKeyBinding(e, map.copySelection)) {
          e.preventDefault();
          handleCopySelection();
          return;
        }
        if (matchesKeyBinding(e, map.cutSelection)) {
          e.preventDefault();
          handleCutSelection();
          return;
        }
        if (matchesKeyBinding(e, map.pasteSelection)) {
          if (!activeSelectionRef.current && tryPasteCopiedFolder()) {
            e.preventDefault();
            return;
          }
          const isStandardModV =
            map.pasteSelection.code === 'KeyV' &&
            map.pasteSelection.mod &&
            !map.pasteSelection.shift &&
            !map.pasteSelection.alt;
          if (isStandardModV) {
            // Allow browser native `paste` event to fire (zero-prompt OS clipboard PNG support
            // across standalone PWAs and external apps), with a short fallback if native paste doesn't fire.
            if (pasteFallbackTimerRef.current !== null) {
              window.clearTimeout(pasteFallbackTimerRef.current);
            }
            const triggeredAt = Date.now();
            pasteFallbackTimerRef.current = window.setTimeout(() => {
              pasteFallbackTimerRef.current = null;
              if (nativePasteHandledAtRef.current >= triggeredAt - 20) return;
              if (clipboardRef.current) {
                handlePasteFromClipboard();
              } else {
                void handlePasteFromOsClipboard();
              }
            }, 70);
          } else {
            e.preventDefault();
            if (clipboardRef.current) {
              handlePasteFromClipboard();
            } else {
              void handlePasteFromOsClipboard();
            }
          }
          return;
        }
      }

      if (matchesKeyBinding(e, map.deselect)) {
        e.preventDefault();
        clearActiveSelection();
        return;
      }

      // 5b) Sketchbook Page Flip Shortcuts (customizable; default PageUp / PageDown)
      if (matchesKeyBinding(e, map.nextPage)) {
        e.preventDefault();
        void handleNextSketchbookPage();
        return;
      }
      if (matchesKeyBinding(e, map.prevPage)) {
        e.preventDefault();
        void handlePrevSketchbookPage();
        return;
      }

      // 6) View resets & horizontal flip preview (customizable; default Shift+H)
      if (matchesKeyBinding(e, map.flipCanvasViewHorizontal)) {
        e.preventDefault();
        handleToggleFlipHorizontal();
        return;
      }
      if (matchesKeyBinding(e, map.resetRotation)) {
        e.preventDefault();
        handleResetRotation();
        return;
      }
      if (matchesKeyBinding(e, map.resetView)) {
        e.preventDefault();
        handleResetView();
        return;
      }

      // 7) Direct layer selection (1st-4th layer in stack order)
      if (matchesKeyBinding(e, map.layer1)) {
        e.preventDefault();
        const target = activeBoardRef.current?.layers[0];
        if (target) handleSelectLayer(target.id);
        return;
      }
      if (matchesKeyBinding(e, map.layer2)) {
        e.preventDefault();
        const target = activeBoardRef.current?.layers[1];
        if (target) handleSelectLayer(target.id);
        return;
      }
      if (matchesKeyBinding(e, map.layer3)) {
        e.preventDefault();
        const target = activeBoardRef.current?.layers[2];
        if (target) handleSelectLayer(target.id);
        return;
      }
      if (matchesKeyBinding(e, map.layer4)) {
        e.preventDefault();
        const target = activeBoardRef.current?.layers[3];
        if (target) handleSelectLayer(target.id);
        return;
      }

      // 8) Drawing & Selection tools
      if (matchesKeyBinding(e, map.toolPen)) {
        e.preventDefault();
        handlePenShortcut();
      } else if (matchesKeyBinding(e, map.toolWatercolor)) {
        e.preventDefault();
        handleSelectTool('watercolor');
      } else if (matchesKeyBinding(e, map.toolOil)) {
        e.preventDefault();
        handleSelectTool('oil');
      } else if (matchesKeyBinding(e, map.toolSpray)) {
        e.preventDefault();
        handleSelectTool('spray');
      } else if (matchesKeyBinding(e, map.toolFill)) {
        e.preventDefault();
        handleSelectTool('fill');
      } else if (matchesKeyBinding(e, map.toolGradient)) {
        e.preventDefault();
        handleSelectTool('gradient');
      } else if (matchesKeyBinding(e, map.toolSelect)) {
        e.preventDefault();
        handleSelectTool('select');
      } else if (matchesKeyBinding(e, map.toolEraser)) {
        e.preventDefault();
        handleSelectTool('eraser', false, {preferRememberedCustom: true});
      } else if (matchesKeyBinding(e, map.toolHand)) {
        e.preventDefault();
        handleSelectTool('hand');
      } else if (matchesKeyBinding(e, map.toolMoveLayer)) {
        e.preventDefault();
        handleSelectTool('moveLayer');
      } else if (matchesKeyBinding(e, map.toolAutoSelectLayer)) {
        e.preventDefault();
        handleSelectTool('autoSelectLayer');
      }
    };

    const onNativePaste = (e: ClipboardEvent) => {
      if (
        isOverlayBlockingRef.current ||
        showShortcutModalRef.current ||
        showDataTransferModalRef.current ||
        showBrushStudioModalRef.current ||
        showImageTrimModalRef.current
      ) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      nativePasteHandledAtRef.current = Date.now();
      if (pasteFallbackTimerRef.current !== null) {
        window.clearTimeout(pasteFallbackTimerRef.current);
        pasteFallbackTimerRef.current = null;
      }

      const items = e.clipboardData?.items;
      let imageFile: File | null = null;
      if (items) {
        for (let i = 0; i < items.length; i++) {
          const item = items[i];
          if (item.type.startsWith('image/')) {
            const file = item.getAsFile();
            if (file && file.size > 0) {
              imageFile = file;
              break;
            }
          }
        }
      }

      if (
        imageFile &&
        !isLikelySelfWrittenOsClipboardImage(
          imageFile.size,
          clipboardRef.current?.copiedAt
        )
      ) {
        e.preventDefault();
        const fileToDecode = imageFile;
        void decodeImageBlobToClipboardData(
          fileToDecode,
          'OSクリップボード'
        ).then((decoded) => {
          if (!decoded) {
            if (clipboardRef.current) {
              handlePasteFromClipboard();
            } else {
              showToast('クリップボード画像の読み込みに失敗しました');
            }
            return;
          }
          clipboardRef.current = decoded;
          setClipboard(decoded);
          void saveSharedClipboard(decoded, {writeToOsClipboard: false});
          handlePasteFromClipboard(undefined, decoded);
        });
        return;
      }

      if (clipboardRef.current) {
        e.preventDefault();
        handlePasteFromClipboard();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (
        straightLineKeyHeldRef.current &&
        matchesKeyBindingRelease(e, shortcutsRef.current.straightLineHold)
      ) {
        straightLineKeyHeldRef.current = false;
      }
      const rep = historyRepeatRef.current;
      if (
        rep.source === 'keyboard' &&
        (e.code === rep.keyCode || isModifierKeyCode(e.code))
      ) {
        stopHistoryRepeat();
      }
    };

    const onBlur = () => {
      straightLineKeyHeldRef.current = false;
      stopHistoryRepeat();
      finalizeCanvasInteractionsRef.current?.(true);
      lastCursorRef.current.insideCanvas = false;
      setCanvasHoverPointer(false);
      syncBrushCursorElement();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('paste', onNativePaste);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      if (pasteFallbackTimerRef.current !== null) {
        window.clearTimeout(pasteFallbackTimerRef.current);
        pasteFallbackTimerRef.current = null;
      }
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('paste', onNativePaste);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    cancelActiveTransform,
    clearActiveSelection,
    cancelActiveGradientDraft,
    commitActiveGradientDraft,
    commitActiveTransform,
    flushTimelapseQueue,
    handleAddLayer,
    handleApplyLayerAdjustment,
    handleCancelLayerAdjustment,
    handleClearLayer,
    handleClearSelectionPixels,
    handleCopySelection,
    handleCutSelection,
    handleDeleteLayer,
    handleDuplicateLayer,
    handleFlipCanvasDataHorizontal,
    handleFlipLayerDataHorizontal,
    handleMergeLayerDown,
    handleNextSketchbookPage,
    handleOpenLayerAdjustment,
    handlePasteFromClipboard,
    handlePasteFromOsClipboard,
    handlePenShortcut,
    handlePrevSketchbookPage,
    handleResetRotation,
    handleResetView,
    handleRotateStep,
    handleSelectLayer,
    handleSelectTool,
    handleStepBrushSize,
    handleToggleFlipHorizontal,
    handleZoomStep,
    nudgeSelectedLayersByKey,
    performInstantEyedropperAtCursor,
    persistBoardMetadata,
    setCanvasHoverPointer,
    showToast,
    startHistoryRepeat,
    stopHistoryRepeat,
    syncBrushCursorElement,
    tryPasteCopiedFolder,
  ]);

  // =========================================================================
  // Pointer State Machine (Stylus Palm Rejection + 2-Finger Pan/Zoom/Rotate)
  // =========================================================================
  const activePointersRef = useRef<Map<number, TrackedPointer>>(new Map());
  const interactionRef = useRef<{
    mode:
      | 'idle'
      | 'draw'
      | 'straight-preview'
      | 'pan'
      | 'move-layer'
      | 'auto-select-tap'
      | 'gesture'
      | 'fill-rect'
      | 'fill-lasso'
      | 'gradient-draft'
      | 'select-draft'
      | 'eyedropper-tap'
      | 'touch-ignored';
    primaryPointerId: number | null;
    primaryPointerType: string | null;
    strokeStartedAt: number;
    lastPanScreen: Point2D | null;
    moveLayerStartWorld: Point2D | null;
    moveLayerTargetIds: LayerId[];
    moveLayerDelta: Point2D;
    autoSelectStartScreen: Point2D | null;
    eyedropperStartScreen: Point2D | null;
    ignoredTouchStartScreen: Point2D | null;
    ignoredTouchMaxDist: number;
    gesturePrevMid: Point2D | null;
    gesturePrevDist: number;
    gesturePrevAngle: number;
    fillScreenPoints: Point2D[];
    gradientStartScreen: Point2D | null;
    selectStartScreen: Point2D | null;
    selectLastValidScreen: Point2D | null;
    selectLastShiftKey: boolean;
    selectScreenPoints: Point2D[];
    selectShape: 'lasso' | 'rect' | 'ellipse';
  }>({
    mode: 'idle',
    primaryPointerId: null,
    primaryPointerType: null,
    strokeStartedAt: 0,
    lastPanScreen: null,
    moveLayerStartWorld: null,
    moveLayerTargetIds: [],
    moveLayerDelta: {x: 0, y: 0},
    autoSelectStartScreen: null,
    eyedropperStartScreen: null,
    ignoredTouchStartScreen: null,
    ignoredTouchMaxDist: 0,
    gesturePrevMid: null,
    gesturePrevDist: 0,
    gesturePrevAngle: 0,
    fillScreenPoints: [],
    gradientStartScreen: null,
    selectStartScreen: null,
    selectLastValidScreen: null,
    selectLastShiftKey: false,
    selectScreenPoints: [],
    selectShape: 'lasso',
  });
  const lostCaptureFallbackTimerRef = useRef<number | null>(null);

  const clearLostCaptureFallbackTimer = () => {
    if (lostCaptureFallbackTimerRef.current !== null) {
      window.clearTimeout(lostCaptureFallbackTimerRef.current);
      lostCaptureFallbackTimerRef.current = null;
    }
  };

  const getCanvasLocalScreenPoint = (
    clientX: number,
    clientY: number
  ): Point2D => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect || (rect.left === 0 && rect.top === 0)) {
      return {x: clientX, y: clientY};
    }
    return {x: clientX - rect.left, y: clientY - rect.top};
  };

  const getActiveTouchPointers = () =>
    Array.from(activePointersRef.current.values()).filter(
      (p) => p.pointerType === 'touch'
    );

  const getTwoTouchMetrics = () => {
    const pts = getActiveTouchPointers();
    if (pts.length < 2) return null;
    const [a, b] = pts;
    const mid = {x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5};
    const dist = Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    return {mid, dist, angle};
  };

  const handleCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const statePre = interactionRef.current;
    const isPalmDuringPen =
      e.pointerType === 'touch' &&
      statePre.primaryPointerId !== null &&
      statePre.primaryPointerType === 'pen';
    if (!isPalmDuringPen) {
      const isHoverablePointer = e.pointerType !== 'touch';
      lastCursorRef.current = {
        x: e.clientX,
        y: e.clientY,
        insideCanvas: isHoverablePointer,
        pointerType: e.pointerType,
      };
      setCanvasHoverPointer(isHoverablePointer);
      syncBrushCursorElement();
    }
    if (isOverlayBlocking) {
      return;
    }
    if (e.button === 2) return; // ignore right click

    // Promote to touch-capable dynamically if touch or stylus input is observed
    if (
      (e.pointerType === 'touch' || e.pointerType === 'pen') &&
      !isTouchDeviceRef.current
    ) {
      isTouchDeviceRef.current = true;
      setIsTouchDevice(true);
      if (e.pointerType === 'pen' && !hasSavedStylusPreference()) {
        stylusOnlyModeRef.current = true;
        setStylusOnlyMode(true);
      }
    }

    const state = interactionRef.current;

    // True Palm Rejection: never let a resting palm/finger interrupt an active stylus stroke
    const isPenActionActive =
      state.primaryPointerId !== null &&
      state.primaryPointerType === 'pen' &&
      state.mode !== 'idle' &&
      state.mode !== 'gesture' &&
      state.mode !== 'touch-ignored';
    if (e.pointerType === 'touch' && isPenActionActive) {
      return;
    }

    // If a previous single-pointer interaction was left lingering (missed up/cancel),
    // cleanly finalize it before beginning a new independent action.
    if (
      state.mode !== 'idle' &&
      state.mode !== 'gesture' &&
      state.primaryPointerId !== null &&
      state.primaryPointerId !== e.pointerId &&
      !(e.pointerType === 'touch' && state.primaryPointerType === 'touch')
    ) {
      finalizeAllCanvasInteractions(true);
    }

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if browser/OS rejects capture (e.g. near system edge gesture zone)
    }

    // Auto-close any open popover as soon as user interacts with canvas
    if (activePopover !== null) {
      setActivePopover(null);
    }

    activePointersRef.current.set(e.pointerId, {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      pressure: e.pressure || 0.5,
      pointerType: e.pointerType,
    });

    // 2nd finger touched down -> seamlessly switch to 2-finger Pan + Pinch + Rotate!
    const activeTouches = getActiveTouchPointers();
    if (e.pointerType === 'touch' && activeTouches.length >= 2) {
      if (state.mode === 'draw') {
        // Cancel any accidental first-finger dot if within gesture entry window
        if (performance.now() - state.strokeStartedAt < 260) {
          engineRef.current?.abortStroke();
        } else {
          engineRef.current?.endStroke();
        }
        setIsActivelyDrawing(false);
        requestRender();
      }
      if (state.mode === 'straight-preview') {
        straightLineDraftRef.current = null;
        setStraightPreview(null);
        setIsActivelyDrawing(false);
      }
      if (state.mode === 'fill-rect' || state.mode === 'fill-lasso') {
        state.fillScreenPoints = [];
        setFillOverlay(null);
        setIsActivelyDrawing(false);
      }
      if (state.mode === 'select-draft') {
        state.selectScreenPoints = [];
        state.selectStartScreen = null;
        setSelectionDraftScreenPoints(null);
        setIsActivelyDrawing(false);
      }
      if (state.mode === 'move-layer') {
        engineRef.current?.clearLayerMovePreview();
        state.moveLayerStartWorld = null;
        state.moveLayerTargetIds = [];
        state.moveLayerDelta = {x: 0, y: 0};
        setLayerMoveHud(null);
        setIsActivelyDrawing(false);
        requestRender();
      }

      if (activeTouches.length === 3) {
        const avgX =
          activeTouches.reduce((sum, p) => sum + p.x, 0) / activeTouches.length;
        const avgY =
          activeTouches.reduce((sum, p) => sum + p.y, 0) / activeTouches.length;
        threeFingerSwipeRef.current = {
          startX: avgX,
          startY: avgY,
          triggered: false,
        };
      }

      const metrics = getTwoTouchMetrics();
      if (metrics) {
        state.mode = 'gesture';
        state.primaryPointerId = null;
        state.primaryPointerType = null;
        state.ignoredTouchStartScreen = null;
        state.ignoredTouchMaxDist = 0;
        state.gesturePrevMid = metrics.mid;
        state.gesturePrevDist = metrics.dist;
        state.gesturePrevAngle = metrics.angle;
      }
      return;
    }

    // Stylus-Only Mode: ignore 1-finger touch on canvas (keep tracking so a 2nd finger enters 2-finger gesture)
    if (e.pointerType === 'touch' && stylusOnlyModeRef.current) {
      if (state.mode === 'gesture') return;
      state.mode = 'touch-ignored';
      state.primaryPointerId = e.pointerId;
      state.primaryPointerType = 'touch';
      state.ignoredTouchStartScreen = {x: e.clientX, y: e.clientY};
      state.ignoredTouchMaxDist = 0;
      return;
    }

    // If a stylus/mouse starts while a single palm was resting in touch-ignored, override cleanly
    if (state.mode === 'touch-ignored' && e.pointerType !== 'touch') {
      state.ignoredTouchStartScreen = null;
      state.ignoredTouchMaxDist = 0;
    }

    // Single pointer interaction
    const tool = activeToolRef.current;
    const isMiddleClick = e.button === 1;
    if (tool === 'hand' || isMiddleClick) {
      state.mode = 'pan';
      state.primaryPointerId = e.pointerId;
      state.primaryPointerType = e.pointerType;
      state.lastPanScreen = {x: e.clientX, y: e.clientY};
      return;
    }

    // During live color/filter adjustment preview, block drawing strokes while permitting zoom/pan
    if (layerAdjustmentStateRef.current) {
      return;
    }

    // Clicking outside the floating transform box commits the transform cleanly
    if (transformSessionRef.current) {
      const wasImageMode = transformSessionRef.current.mode === 'image';
      commitActiveTransform();
      if (tool !== 'select' || wasImageMode) {
        return;
      }
    }

    if (tool === 'eyedropper') {
      if (e.pointerType === 'touch') {
        // Defer pick until single-finger release so 2-finger pinch/rotate never accidentally picks
        state.mode = 'eyedropper-tap';
        state.primaryPointerId = e.pointerId;
        state.primaryPointerType = e.pointerType;
        state.eyedropperStartScreen = {x: e.clientX, y: e.clientY};
      } else {
        performEyedropperPick(e.clientX, e.clientY);
      }
      return;
    }

    const board = activeBoardRef.current;
    const engine = engineRef.current;
    if (!board || !engine) return;

    const localDown = getCanvasLocalScreenPoint(e.clientX, e.clientY);
    const worldPos = screenToWorld(
      localDown.x,
      localDown.y,
      viewportRef.current.vw,
      viewportRef.current.vh,
      cameraRef.current
    );

    if (tool === 'autoSelectLayer') {
      if (e.pointerType === 'touch') {
        state.mode = 'auto-select-tap';
        state.primaryPointerId = e.pointerId;
        state.primaryPointerType = e.pointerType;
        state.autoSelectStartScreen = {x: e.clientX, y: e.clientY};
      } else {
        performAutoSelectLayerAtWorld(worldPos.x, worldPos.y);
      }
      return;
    }

    if (tool === 'moveLayer') {
      if (moveLayerSettingsRef.current.autoSelectOnTouch) {
        performAutoSelectLayerAtWorld(worldPos.x, worldPos.y, {quiet: true});
      }
      const selIds =
        selectedLayerIdsRef.current.length > 0
          ? selectedLayerIdsRef.current
          : [activeLayerIdRef.current];
      const targets = collectEditableRasterLayerIdsFromSelection(
        selIds,
        board.layers
      );
      if (targets.length === 0) {
        showToast('移動できる表示中・ロック解除済みのレイヤーがありません');
        return;
      }
      if (layerMoveHudTimerRef.current !== null) {
        window.clearTimeout(layerMoveHudTimerRef.current);
        layerMoveHudTimerRef.current = null;
      }
      state.mode = 'move-layer';
      state.primaryPointerId = e.pointerId;
      state.primaryPointerType = e.pointerType;
      state.moveLayerStartWorld = worldPos;
      state.moveLayerTargetIds = targets;
      state.moveLayerDelta = {x: 0, y: 0};
      engine.setLayerMovePreview(targets, 0, 0);
      setLayerMoveHud({dx: 0, dy: 0, count: targets.length, axisLocked: null});
      setIsActivelyDrawing(true);
      requestRender();
      return;
    }

    if (tool === 'select') {
      // Dragging inside an existing selection seamlessly lifts & moves its pixels
      if (
        activeSelectionRef.current &&
        pointInPolygon(worldPos, activeSelectionRef.current.worldPoints)
      ) {
        activePointersRef.current.delete(e.pointerId);
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          // ignore if not captured
        }
        const session = handleEnterTransform('move');
        if (session) {
          handleStartTransformHandle('move', e, session);
        }
        return;
      }

      const shape = brushSettingsRef.current.selectionShape;
      state.mode = 'select-draft';
      state.primaryPointerId = e.pointerId;
      state.primaryPointerType = e.pointerType;
      state.selectShape = shape;
      state.selectStartScreen = localDown;
      state.selectLastValidScreen = localDown;
      state.selectLastShiftKey = e.shiftKey;
      state.selectScreenPoints = [localDown];
      setIsActivelyDrawing(true);
      setSelectionDraftScreenPoints([localDown]);
      return;
    }

    const currentLayer = board.layers.find(
      (l) => l.id === activeLayerIdRef.current
    );
    if (!currentLayer) return;
    if (currentLayer.isFolder) {
      showToast(
        'フォルダには直接描画できません（中のレイヤーを選択してください）'
      );
      return;
    }
    if (!isLayerEffectivelyVisible(currentLayer, board.layers)) {
      showToast(`${currentLayer.name} は非表示です（表示ONで描画できます）`);
      return;
    }
    if (isLayerEffectivelyLocked(currentLayer, board.layers)) {
      showToast(`${currentLayer.name} はロック中です（ロック解除で描画できます）`);
      return;
    }

    if (tool === 'fill') {
      const mode = brushSettingsRef.current.fillMode;
      if (mode === 'all') {
        handleFillWholeViewport();
        return;
      }
      if (mode === 'bucket') {
        const filled = engine.floodFill(
          activeLayerIdRef.current,
          worldPos,
          viewportRef.current.vw,
          viewportRef.current.vh,
          cameraRef.current,
          brushSettingsRef.current.color,
          brushSettingsRef.current.opacity,
          brushSettingsRef.current.fillTolerance,
          {
            gapClosePx: brushSettingsRef.current.fillGapClose,
            expandPx: brushSettingsRef.current.fillExpand,
          }
        );
        if (filled) {
          recordRecentColor(brushSettingsRef.current.color);
          requestRender();
        }
        return;
      }
      if (mode === 'rect' || mode === 'lasso') {
        state.mode = mode === 'rect' ? 'fill-rect' : 'fill-lasso';
        state.primaryPointerId = e.pointerId;
        state.primaryPointerType = e.pointerType;
        state.fillScreenPoints = [{x: e.clientX, y: e.clientY}];
        setIsActivelyDrawing(true);
        setFillOverlay({mode, points: [{x: e.clientX, y: e.clientY}]});
        return;
      }
    }

    if (tool === 'gradient') {
      if (
        activeGradientDraftRef.current &&
        !activeGradientDraftRef.current.isDraggingInitial
      ) {
        commitActiveGradientDraft(true);
      }
      const gs = gradientSettingsRef.current;
      const viewportWorldBounds = getVisibleWorldBounds(
        viewportRef.current.vw,
        viewportRef.current.vh,
        cameraRef.current,
        64
      );
      const started = engine.beginGradientSession({
        layerId: activeLayerIdRef.current,
        startWorld: worldPos,
        endWorld: worldPos,
        shape: gs.shape,
        stops: gs.stops,
        opacity: gs.opacity,
        scope: gs.scope,
        viewportWorldBounds,
        layers: board.layers,
        regionReference: gs.regionReference,
        regionTolerance: gs.regionTolerance,
      });
      if (!started.ok) {
        showToast(started.reason ?? 'グラデーションを適用できませんでした');
        return;
      }

      state.mode = 'gradient-draft';
      state.primaryPointerId = e.pointerId;
      state.primaryPointerType = e.pointerType;
      state.gradientStartScreen = {x: e.clientX, y: e.clientY};
      setIsActivelyDrawing(true);

      const nextDraft: ActiveGradientDraft = {
        layerId: activeLayerIdRef.current,
        startWorld: {...worldPos},
        endWorld: {...worldPos},
        shape: gs.shape,
        stops: sortGradientStops(gs.stops),
        resolvedScope: started.resolvedScope ?? 'area',
        isDraggingInitial: true,
      };
      activeGradientDraftRef.current = nextDraft;
      setActiveGradientDraft(nextDraft);
      requestRender();
      return;
    }

    // Standard drawing stroke (pen / watercolor / oil / spray / eraser)
    if (
      tool !== 'eraser' &&
      !(tool === 'spray' && brushSettingsRef.current.airbrushMode === 'blur')
    ) {
      recordRecentColor(brushSettingsRef.current.color);
    }
    state.mode = 'draw';
    state.primaryPointerId = e.pointerId;
    state.primaryPointerType = e.pointerType;
    state.strokeStartedAt = performance.now();
    setIsActivelyDrawing(true);

    const hasRealPressure =
      e.pointerType === 'pen' ||
      (e.pointerType === 'touch' && e.pressure > 0 && e.pressure !== 0.5);
    const pressure = hasRealPressure ? e.pressure : 0.72;
    const nativeDown = e.nativeEvent as PointerEvent;
    const downTimestamp =
      typeof nativeDown.timeStamp === 'number' &&
      Number.isFinite(nativeDown.timeStamp) &&
      nativeDown.timeStamp > 0
        ? nativeDown.timeStamp
        : performance.now();
    lastDrawEventTimeStampRef.current = downTimestamp;
    lastDrawEventSourceRef.current = 'down';
    const downTilt = extractStylusTilt(nativeDown, cameraRef.current.rotation);

    const activeCustomBrushObj = activeCustomBrushIdRef.current
      ? customBrushesRef.current.find(
          (b) => b.id === activeCustomBrushIdRef.current
        ) ?? null
      : null;

    const straightHeld = isStraightLineKeyHeld(e);
    const currentRuler = rulerSettingsRef.current;

    // Straight-Line Preview Commit Mode (rubber-band preview -> full brush commit on release)
    if (straightHeld && currentRuler.straightLineMode === 'preview') {
      state.mode = 'straight-preview';
      strokeGuideSessionRef.current = null;
      straightLineDraftRef.current = {
        startWorld: {...worldPos},
        endWorld: {...worldPos},
        tool,
        layerId: activeLayerIdRef.current,
        startPressure: pressure,
        peakPressure: pressure,
        lastPressure: pressure,
        hasRealPressure,
        tilt: downTilt,
        customBrushId: activeCustomBrushIdRef.current,
        angleSnap15: currentRuler.straightLineAngleSnap15,
      };
      setStraightPreview({
        startWorld: {...worldPos},
        endWorld: {...worldPos},
        angleDeg: 0,
        lengthWorld: 0,
        snapped: currentRuler.straightLineAngleSnap15,
      });
      return;
    }

    const {session: guideSession, initialWorld} = createStrokeGuideSession(
      worldPos,
      currentRuler,
      straightHeld && currentRuler.straightLineMode === 'realtime',
      cameraRef.current.zoom
    );
    strokeGuideSessionRef.current = guideSession;
    const symmetryTransforms = getActiveSymmetryTransforms(currentRuler);

    cancelDeferredThumbnailUpdate();
    engine.beginStroke(
      activeLayerIdRef.current,
      tool,
      brushSettingsRef.current,
      initialWorld,
      pressure,
      {
        globalPressure: globalPressureRef.current,
        hasRealPressure,
        zoom: cameraRef.current.zoom,
        timestamp: downTimestamp,
        tilt: downTilt,
        customBrush: activeCustomBrushObj
          ? {
              brush: activeCustomBrushObj,
              assets: brushAssetCacheRef.current.getSync(
                activeCustomBrushObj.id
              ),
            }
          : null,
        symmetryTransforms,
      }
    );
    scheduleDrawViewportRender('down');
  };

  const processDrawPointerEvent = useCallback(
    (nativeEvent: PointerEvent, source: 'raw' | 'move') => {
      const engine = engineRef.current;
      if (!engine) return;
      const events =
        typeof nativeEvent.getCoalescedEvents === 'function'
          ? nativeEvent.getCoalescedEvents()
          : [nativeEvent];
      const list = events.length > 0 ? events : [nativeEvent];

      const activeGuide = strokeGuideSessionRef.current;
      const isGuideConstrained =
        activeGuide !== null && activeGuide.mode !== 'none';

      let predictedWorldPoints: Point2D[] | undefined;
      if (
        !isGuideConstrained &&
        globalPressureRef.current.lowLatencyPreview &&
        typeof nativeEvent.getPredictedEvents === 'function'
      ) {
        const predicted = nativeEvent.getPredictedEvents();
        if (predicted.length > 0) {
          predictedWorldPoints = predicted.slice(0, 2).map((pev) =>
            screenToWorld(
              pev.clientX,
              pev.clientY,
              viewportRef.current.vw,
              viewportRef.current.vh,
              cameraRef.current
            )
          );
        }
      }

      let didAppend = false;
      const cam = cameraRef.current;
      const vw = viewportRef.current.vw;
      const vh = viewportRef.current.vh;

      for (let i = 0; i < list.length; i++) {
        const ev = list[i];
        const rawTs =
          typeof ev.timeStamp === 'number' &&
          Number.isFinite(ev.timeStamp) &&
          ev.timeStamp > 0
            ? ev.timeStamp
            : performance.now();

        const prevTs = lastDrawEventTimeStampRef.current;
        if (prevTs >= 0) {
          // Deduplicate sub-events already delivered by pointerrawupdate before VSync pointermove
          if (
            rawTs < prevTs ||
            (rawTs === prevTs &&
              source === 'move' &&
              lastDrawEventSourceRef.current === 'raw')
          ) {
            continue;
          }
        }
        const effectiveTs =
          prevTs >= 0 && rawTs <= prevTs ? prevTs + 0.25 : rawTs;
        lastDrawEventTimeStampRef.current = effectiveTs;
        lastDrawEventSourceRef.current = source;

        const worldPos = screenToWorld(ev.clientX, ev.clientY, vw, vh, cam);
        const hasRealPressure =
          ev.pointerType === 'pen' ||
          (ev.pointerType === 'touch' && ev.pressure > 0 && ev.pressure !== 0.5);
        const pressure = hasRealPressure ? ev.pressure : 0.72;
        const tilt = extractStylusTilt(ev, cam.rotation);
        const isLast = i === list.length - 1;

        if (isGuideConstrained && activeGuide) {
          const constrainedPts = constrainStrokePoint(
            activeGuide,
            worldPos,
            cam.zoom,
            brushSettingsRef.current.size
          );
          for (let k = 0; k < constrainedPts.length; k++) {
            engine.continueStroke(constrainedPts[k], pressure, {
              zoom: cam.zoom,
              timestamp: effectiveTs + k * 0.25,
              tilt,
            });
            didAppend = true;
          }
        } else {
          engine.continueStroke(worldPos, pressure, {
            zoom: cam.zoom,
            timestamp: effectiveTs,
            tilt,
            predictedWorldPoints: isLast ? predictedWorldPoints : undefined,
          });
          didAppend = true;
        }
      }

      if (didAppend) {
        scheduleDrawViewportRender(source);
      }
    },
    [scheduleDrawViewportRender]
  );

  // Native pointerrawupdate listener for immediate sub-VSync pen tablet input
  useEffect(() => {
    const canvasEl = canvasRef.current;
    if (!canvasEl) return;

    const handleRawUpdate = (event: Event) => {
      if (globalPressureRef.current.responsePriority !== 'low-latency') return;
      const pe = event as PointerEvent;
      const state = interactionRef.current;
      if (state.mode !== 'draw' || state.primaryPointerId !== pe.pointerId) {
        return;
      }

      if (pe.pointerType !== 'touch' && pe.buttons === 0) {
        finalizeSinglePointerRef.current?.(
          pe.pointerId,
          pe.pointerType,
          'buttons-released',
          pe.clientX,
          pe.clientY,
          pe.shiftKey
        );
        return;
      }

      const tracked = activePointersRef.current.get(pe.pointerId);
      if (tracked) {
        tracked.x = pe.clientX;
        tracked.y = pe.clientY;
        tracked.pressure = pe.pressure || 0.5;
      }

      if (pe.pointerType !== 'touch') {
        lastCursorRef.current = {
          x: pe.clientX,
          y: pe.clientY,
          insideCanvas: true,
          pointerType: pe.pointerType,
        };
        syncBrushCursorElement();
      }

      processDrawPointerEvent(pe, 'raw');
    };

    canvasEl.addEventListener('pointerrawupdate', handleRawUpdate, {
      passive: true,
    });
    return () => {
      canvasEl.removeEventListener('pointerrawupdate', handleRawUpdate);
    };
  }, [globalPressure.desynchronizedCanvas, processDrawPointerEvent, syncBrushCursorElement]);

  const handleCanvasPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const statePre = interactionRef.current;
    const isPalmDuringPen =
      e.pointerType === 'touch' &&
      statePre.primaryPointerId !== null &&
      statePre.primaryPointerType === 'pen';
    if (!isPalmDuringPen) {
      const isHoverablePointer = e.pointerType !== 'touch';
      lastCursorRef.current = {
        x: e.clientX,
        y: e.clientY,
        insideCanvas: isHoverablePointer,
        pointerType: e.pointerType,
      };
      setCanvasHoverPointer(isHoverablePointer);
      syncBrushCursorElement();
    }
    const state = interactionRef.current;

    // If mouse/stylus returned to the canvas after being released outside the viewport,
    // immediately finalize the active interaction instead of continuing phantom drawing.
    if (
      e.pointerType !== 'touch' &&
      e.buttons === 0 &&
      state.mode !== 'idle' &&
      state.primaryPointerId === e.pointerId
    ) {
      finalizeSinglePointer(
        e.pointerId,
        e.pointerType,
        'buttons-released',
        e.clientX,
        e.clientY,
        e.shiftKey
      );
      return;
    }

    const tracked = activePointersRef.current.get(e.pointerId);
    if (!tracked) return;

    if (
      lostCaptureFallbackTimerRef.current !== null &&
      state.primaryPointerId === e.pointerId &&
      (e.pointerType === 'touch' || e.buttons !== 0)
    ) {
      clearLostCaptureFallbackTimer();
    }

    tracked.x = e.clientX;
    tracked.y = e.clientY;
    tracked.pressure = e.pressure || 0.5;

    if (state.mode === 'touch-ignored' && state.primaryPointerId === e.pointerId) {
      if (state.ignoredTouchStartScreen) {
        const dist = Math.hypot(
          e.clientX - state.ignoredTouchStartScreen.x,
          e.clientY - state.ignoredTouchStartScreen.y
        );
        if (dist > state.ignoredTouchMaxDist) {
          state.ignoredTouchMaxDist = dist;
        }
      }
      return;
    }

    if (state.mode === 'gesture') {
      if (threeFingerSwipeRef.current) {
        const activeTouches = getActiveTouchPointers();
        if (activeTouches.length >= 3) {
          const avgX =
            activeTouches.reduce((sum, p) => sum + p.x, 0) /
            activeTouches.length;
          const avgY =
            activeTouches.reduce((sum, p) => sum + p.y, 0) /
            activeTouches.length;
          const dx = avgX - threeFingerSwipeRef.current.startX;
          const dy = avgY - threeFingerSwipeRef.current.startY;
          if (
            !threeFingerSwipeRef.current.triggered &&
            Math.abs(dx) > 90 &&
            Math.abs(dx) > Math.abs(dy) * 1.5
          ) {
            threeFingerSwipeRef.current.triggered = true;
            if (dx < 0) {
              void handleNextSketchbookPage();
            } else {
              void handlePrevSketchbookPage();
            }
          }
          return;
        } else {
          threeFingerSwipeRef.current = null;
        }
      }

      const metrics = getTwoTouchMetrics();
      if (!metrics || !state.gesturePrevMid) return;

      const cur = cameraRef.current;
      const vw = viewportRef.current.vw;
      const vh = viewportRef.current.vh;

      // World anchor point under the previous midpoint
      const anchorWorld = screenToWorld(
        state.gesturePrevMid.x,
        state.gesturePrevMid.y,
        vw,
        vh,
        cur
      );

      const scaleDelta = metrics.dist / Math.max(1, state.gesturePrevDist);
      const newZoom = clamp(cur.zoom * scaleDelta, MIN_ZOOM, MAX_ZOOM);
      const flipX = cur.flipHorizontal ? -1 : 1;

      let angleDelta = metrics.angle - state.gesturePrevAngle;
      if (angleDelta > Math.PI) angleDelta -= Math.PI * 2;
      if (angleDelta < -Math.PI) angleDelta += Math.PI * 2;
      const newRotation = normalizeAngleRad(cur.rotation + flipX * angleDelta);

      // Keep anchorWorld pinned directly under the new midpoint
      const dx = ((metrics.mid.x - vw / 2) * flipX) / newZoom;
      const dy = (metrics.mid.y - vh / 2) / newZoom;
      const cos = Math.cos(-newRotation);
      const sin = Math.sin(-newRotation);
      const newX = anchorWorld.x - (dx * cos - dy * sin);
      const newY = anchorWorld.y - (dx * sin + dy * cos);

      state.gesturePrevMid = metrics.mid;
      state.gesturePrevDist = metrics.dist;
      state.gesturePrevAngle = metrics.angle;

      updateCamera({
        x: newX,
        y: newY,
        zoom: newZoom,
        rotation: newRotation,
        flipHorizontal: cur.flipHorizontal,
      });
      return;
    }

    if (state.mode === 'pan' && state.primaryPointerId === e.pointerId) {
      if (!state.lastPanScreen) return;
      const cur = cameraRef.current;
      const flipX = cur.flipHorizontal ? -1 : 1;
      const dxScreen = (e.clientX - state.lastPanScreen.x) * flipX;
      const dyScreen = e.clientY - state.lastPanScreen.y;
      const cos = Math.cos(-cur.rotation);
      const sin = Math.sin(-cur.rotation);
      const dxWorld = (dxScreen * cos - dyScreen * sin) / cur.zoom;
      const dyWorld = (dxScreen * sin + dyScreen * cos) / cur.zoom;

      state.lastPanScreen = {x: e.clientX, y: e.clientY};
      updateCamera({
        ...cur,
        x: cur.x - dxWorld,
        y: cur.y - dyWorld,
      });
      return;
    }

    if (state.mode === 'move-layer' && state.primaryPointerId === e.pointerId) {
      if (!state.moveLayerStartWorld) return;
      const localCur = getCanvasLocalScreenPoint(e.clientX, e.clientY);
      const curWorld = screenToWorld(
        localCur.x,
        localCur.y,
        viewportRef.current.vw,
        viewportRef.current.vh,
        cameraRef.current
      );
      let dx = curWorld.x - state.moveLayerStartWorld.x;
      let dy = curWorld.y - state.moveLayerStartWorld.y;
      let axisLocked: 'x' | 'y' | null = null;
      if (e.shiftKey) {
        if (Math.abs(dx) >= Math.abs(dy)) {
          dy = 0;
          axisLocked = 'x';
        } else {
          dx = 0;
          axisLocked = 'y';
        }
      }
      const ix = Math.round(dx);
      const iy = Math.round(dy);
      state.moveLayerDelta = {x: ix, y: iy};
      engineRef.current?.setLayerMovePreview(state.moveLayerTargetIds, ix, iy);
      setLayerMoveHud({
        dx: ix,
        dy: iy,
        count: state.moveLayerTargetIds.length,
        axisLocked,
      });
      requestRender();
      return;
    }

    if (
      (state.mode === 'fill-rect' || state.mode === 'fill-lasso') &&
      state.primaryPointerId === e.pointerId
    ) {
      if (state.mode === 'fill-rect') {
        const start = state.fillScreenPoints[0];
        const nextPts = [start, {x: e.clientX, y: e.clientY}];
        state.fillScreenPoints = nextPts;
        setFillOverlay({mode: 'rect', points: nextPts});
      } else {
        const last =
          state.fillScreenPoints[state.fillScreenPoints.length - 1];
        if (!last || Math.hypot(e.clientX - last.x, e.clientY - last.y) >= 4) {
          state.fillScreenPoints.push({x: e.clientX, y: e.clientY});
          setFillOverlay({
            mode: 'lasso',
            points: [...state.fillScreenPoints],
          });
        }
      }
      return;
    }

    if (
      state.mode === 'gradient-draft' &&
      state.primaryPointerId === e.pointerId
    ) {
      const draft = activeGradientDraftRef.current;
      if (draft) {
        const rawWorld = screenToWorld(
          e.clientX,
          e.clientY,
          viewportRef.current.vw,
          viewportRef.current.vh,
          cameraRef.current
        );
        const shouldSnap =
          gradientSettingsRef.current.angleSnap15 || e.shiftKey;
        let nextEnd = rawWorld;
        if (shouldSnap) {
          const dx = rawWorld.x - draft.startWorld.x;
          const dy = rawWorld.y - draft.startWorld.y;
          const dist = Math.hypot(dx, dy);
          if (dist > 1e-4) {
            const step = Math.PI / 12;
            const snapped = Math.round(Math.atan2(dy, dx) / step) * step;
            nextEnd = {
              x: draft.startWorld.x + Math.cos(snapped) * dist,
              y: draft.startWorld.y + Math.sin(snapped) * dist,
            };
          }
        }
        engineRef.current?.updateGradientSession({endWorld: nextEnd});
        const updatedDraft: ActiveGradientDraft = {
          ...draft,
          endWorld: nextEnd,
        };
        activeGradientDraftRef.current = updatedDraft;
        setActiveGradientDraft(updatedDraft);
        requestRender();
      }
      return;
    }

    if (
      state.mode === 'select-draft' &&
      state.primaryPointerId === e.pointerId &&
      state.selectStartScreen
    ) {
      const start = state.selectStartScreen;
      const cur = getCanvasLocalScreenPoint(e.clientX, e.clientY);
      state.selectLastValidScreen = cur;
      state.selectLastShiftKey = e.shiftKey;
      if (state.selectShape === 'lasso') {
        const last =
          state.selectScreenPoints[state.selectScreenPoints.length - 1];
        if (!last || Math.hypot(cur.x - last.x, cur.y - last.y) >= 3) {
          state.selectScreenPoints.push(cur);
          setSelectionDraftScreenPoints([...state.selectScreenPoints]);
        }
      } else if (state.selectShape === 'rect') {
        const r = getConstrainedScreenRect(start, cur, e.shiftKey);
        const corners = [
          {x: r.x, y: r.y},
          {x: r.x + r.w, y: r.y},
          {x: r.x + r.w, y: r.y + r.h},
          {x: r.x, y: r.y + r.h},
        ];
        state.selectScreenPoints = [start, cur];
        setSelectionDraftScreenPoints(corners);
      } else {
        const r = getConstrainedScreenRect(start, cur, e.shiftKey);
        const cx = r.x + r.w * 0.5;
        const cy = r.y + r.h * 0.5;
        const rx = r.w * 0.5;
        const ry = r.h * 0.5;
        const segs = 64;
        const ellipsePts: Point2D[] = new Array(segs);
        for (let i = 0; i < segs; i++) {
          const theta = (i / segs) * Math.PI * 2;
          ellipsePts[i] = {
            x: cx + Math.cos(theta) * rx,
            y: cy + Math.sin(theta) * ry,
          };
        }
        state.selectScreenPoints = [start, cur];
        setSelectionDraftScreenPoints(ellipsePts);
      }
      return;
    }

    if (
      state.mode === 'straight-preview' &&
      state.primaryPointerId === e.pointerId
    ) {
      const draft = straightLineDraftRef.current;
      if (draft) {
        const rawWorld = screenToWorld(
          e.clientX,
          e.clientY,
          viewportRef.current.vw,
          viewportRef.current.vh,
          cameraRef.current
        );
        const res = computeStraightLineEndpoint(
          draft.startWorld,
          rawWorld,
          draft.angleSnap15
        );
        draft.endWorld = res.end;
        if (draft.hasRealPressure && e.pressure > 0) {
          draft.lastPressure = e.pressure;
          if (e.pressure > draft.peakPressure) {
            draft.peakPressure = e.pressure;
          }
        }
        draft.tilt = extractStylusTilt(
          e.nativeEvent as PointerEvent,
          cameraRef.current.rotation
        );
        setStraightPreview({
          startWorld: draft.startWorld,
          endWorld: res.end,
          angleDeg: res.angleDeg,
          lengthWorld: res.lengthWorld,
          snapped: res.snapped,
        });
      }
      return;
    }

    if (state.mode === 'draw' && state.primaryPointerId === e.pointerId) {
      processDrawPointerEvent(e.nativeEvent as PointerEvent, 'move');
    }
  };

  const commitSelectDraft = (
    releasePoint: Point2D | null,
    shiftKey: boolean,
    allowTinyClickDeselect: boolean
  ) => {
    const state = interactionRef.current;
    setSelectionDraftScreenPoints(null);
    const start = state.selectStartScreen;
    if (!start) return;
    const end = releasePoint ?? state.selectLastValidScreen ?? start;
    const vwCur = viewportRef.current.vw;
    const vhCur = viewportRef.current.vh;
    const camCur = cameraRef.current;

    let worldPts: Point2D[] = [];
    let isLargeEnough = false;

    if (state.selectShape === 'lasso') {
      const pts = [...state.selectScreenPoints];
      const last = pts[pts.length - 1];
      if (
        releasePoint &&
        (!last || Math.hypot(releasePoint.x - last.x, releasePoint.y - last.y) >= 1)
      ) {
        pts.push(releasePoint);
      }
      if (pts.length >= 3) {
        let minX = Infinity;
        let minY = Infinity;
        let maxX = -Infinity;
        let maxY = -Infinity;
        for (const p of pts) {
          if (p.x < minX) minX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.x > maxX) maxX = p.x;
          if (p.y > maxY) maxY = p.y;
        }
        if (maxX - minX >= 6 && maxY - minY >= 6) {
          isLargeEnough = true;
          worldPts = pts.map((pt) =>
            screenToWorld(pt.x, pt.y, vwCur, vhCur, camCur)
          );
        }
      }
    } else if (state.selectShape === 'rect') {
      const r = getConstrainedScreenRect(start, end, shiftKey);
      if (r.w >= 6 && r.h >= 6) {
        isLargeEnough = true;
        worldPts = buildRectWorldPolygon(
          start,
          end,
          vwCur,
          vhCur,
          camCur,
          shiftKey
        );
      }
    } else {
      const r = getConstrainedScreenRect(start, end, shiftKey);
      if (r.w >= 6 && r.h >= 6) {
        isLargeEnough = true;
        worldPts = buildEllipseWorldPolygon(
          start,
          end,
          vwCur,
          vhCur,
          camCur,
          shiftKey,
          96
        );
      }
    }

    if (isLargeEnough) {
      const region = createSelectionRegion(state.selectShape, worldPts);
      applySelectionState(region);
    } else if (allowTinyClickDeselect) {
      // Tiny click outside clears existing selection cleanly
      applySelectionState(null);
    }
  };

  const resetInteractionToIdle = () => {
    clearLostCaptureFallbackTimer();
    const state = interactionRef.current;
    state.mode = 'idle';
    state.primaryPointerId = null;
    state.primaryPointerType = null;
    state.lastPanScreen = null;
    state.moveLayerStartWorld = null;
    state.moveLayerTargetIds = [];
    state.moveLayerDelta = {x: 0, y: 0};
    state.autoSelectStartScreen = null;
    state.eyedropperStartScreen = null;
    state.ignoredTouchStartScreen = null;
    state.ignoredTouchMaxDist = 0;
    state.gesturePrevMid = null;
    state.gesturePrevDist = 0;
    state.gesturePrevAngle = 0;
    state.fillScreenPoints = [];
    state.selectStartScreen = null;
    state.selectLastValidScreen = null;
    state.selectLastShiftKey = false;
    state.selectScreenPoints = [];
    strokeGuideSessionRef.current = null;
    straightLineDraftRef.current = null;
    lastDrawEventTimeStampRef.current = -1;
    lastDrawEventSourceRef.current = 'down';
    setIsActivelyDrawing(false);
  };

  const finalizeAllCanvasInteractions = (commitDraw = true) => {
    clearLostCaptureFallbackTimer();
    const state = interactionRef.current;
    const hasEngineStroke = engineRef.current?.hasActiveStroke() ?? false;
    const hasTrackedPointers = activePointersRef.current.size > 0;
    if (state.mode === 'idle' && !hasEngineStroke && !hasTrackedPointers) {
      setIsActivelyDrawing(false);
      return;
    }

    const canvasEl = canvasRef.current;
    if (canvasEl) {
      for (const pid of Array.from(activePointersRef.current.keys())) {
        try {
          if (canvasEl.hasPointerCapture(pid)) {
            canvasEl.releasePointerCapture(pid);
          }
        } catch {
          // Ignore if capture was already revoked
        }
      }
    }
    activePointersRef.current.clear();

    if (state.mode === 'draw' || hasEngineStroke) {
      if (commitDraw) {
        engineRef.current?.endStroke();
      } else {
        engineRef.current?.abortStroke();
      }
      requestRender();
    }
    if (state.mode === 'move-layer') {
      engineRef.current?.clearLayerMovePreview();
      setLayerMoveHud(null);
      if (
        commitDraw &&
        (state.moveLayerDelta.x !== 0 || state.moveLayerDelta.y !== 0) &&
        state.moveLayerTargetIds.length > 0
      ) {
        const moved = engineRef.current?.translateLayersWithHistory(
          state.moveLayerTargetIds,
          state.moveLayerDelta.x,
          state.moveLayerDelta.y
        );
        if (moved) {
          setLayerThumbVersion((v) => v + 1);
          if (activeBoardRef.current) {
            scheduleTimelapseCommitCapture(activeBoardRef.current.id);
          }
        }
      }
      requestRender();
    }
    if (state.mode === 'straight-preview') {
      straightLineDraftRef.current = null;
      setStraightPreview(null);
    }
    if (state.mode === 'fill-rect' || state.mode === 'fill-lasso') {
      setFillOverlay(null);
    }
    if (state.mode === 'select-draft') {
      if (commitDraw) {
        commitSelectDraft(
          state.selectLastValidScreen,
          state.selectLastShiftKey,
          false
        );
      } else {
        setSelectionDraftScreenPoints(null);
      }
    }
    if (state.mode === 'gradient-draft' || activeGradientDraftRef.current) {
      const draft = activeGradientDraftRef.current;
      if (commitDraw && draft && !draft.isDraggingInitial) {
        commitActiveGradientDraft(true);
      } else {
        cancelActiveGradientDraft();
      }
    }
    resetInteractionToIdle();
  };

  const finalizeSinglePointer = (
    pointerId: number,
    pointerType: string,
    eventKind:
      | 'pointerup'
      | 'pointercancel'
      | 'lostpointercapture'
      | 'buttons-released',
    clientX: number,
    clientY: number,
    shiftKey: boolean
  ) => {
    clearLostCaptureFallbackTimer();
    const state = interactionRef.current;
    const wasTracked = activePointersRef.current.delete(pointerId);

    // Strictly idempotent: skip duplicate completion signals (e.g. pointerup -> lostpointercapture -> window pointerup)
    if (!wasTracked && state.primaryPointerId !== pointerId) {
      if (
        state.mode === 'idle' &&
        activePointersRef.current.size === 0 &&
        engineRef.current?.hasActiveStroke()
      ) {
        engineRef.current.endStroke();
        requestRender();
      }
      return;
    }

    const canvasEl = canvasRef.current;
    if (canvasEl) {
      try {
        if (canvasEl.hasPointerCapture(pointerId)) {
          canvasEl.releasePointerCapture(pointerId);
        }
      } catch {
        // Ignore if capture was already released
      }
    }

    const isPalmDuringPen =
      pointerType === 'touch' &&
      state.primaryPointerId !== null &&
      state.primaryPointerType === 'pen';
    if (!isPalmDuringPen) {
      if (pointerType === 'touch') {
        lastCursorRef.current.insideCanvas = false;
        lastCursorRef.current.pointerType = 'touch';
        setCanvasHoverPointer(false);
        syncBrushCursorElement();
      } else {
        const insideViewport =
          clientX >= 0 &&
          clientY >= 0 &&
          clientX <= viewportRef.current.vw &&
          clientY <= viewportRef.current.vh;
        lastCursorRef.current = {
          x: clientX,
          y: clientY,
          insideCanvas: insideViewport,
          pointerType,
        };
        setCanvasHoverPointer(insideViewport);
        syncBrushCursorElement();
      }
    }

    if (state.mode === 'gesture') {
      if (getActiveTouchPointers().length < 2) {
        resetInteractionToIdle();
      } else {
        const metrics = getTwoTouchMetrics();
        if (metrics) {
          state.gesturePrevMid = metrics.mid;
          state.gesturePrevDist = metrics.dist;
          state.gesturePrevAngle = metrics.angle;
        }
      }
      return;
    }

    if (state.primaryPointerId !== pointerId) return;

    const isExplicitRelease =
      eventKind === 'pointerup' || eventKind === 'buttons-released';

    if (state.mode === 'touch-ignored') {
      // Quietly hint once per 12s only when a deliberate 1-finger drag finishes without becoming a 2-finger gesture
      if (
        eventKind === 'pointerup' &&
        state.ignoredTouchMaxDist >= 14 &&
        performance.now() - lastStylusHintAtRef.current > 12000
      ) {
        lastStylusHintAtRef.current = performance.now();
        showToast('ペン専用中（指描きはドックのペンボタンをOFF）');
      }
      resetInteractionToIdle();
      return;
    }

    if (state.mode === 'draw') {
      // Commit drawn stroke cleanly up to the last valid coordinate on release or capture loss
      engineRef.current?.endStroke();
      requestRender();
    } else if (state.mode === 'straight-preview') {
      const draft = straightLineDraftRef.current;
      straightLineDraftRef.current = null;
      setStraightPreview(null);
      if (isExplicitRelease && draft) {
        const finalRaw = screenToWorld(
          clientX,
          clientY,
          viewportRef.current.vw,
          viewportRef.current.vh,
          cameraRef.current
        );
        const finalRes = computeStraightLineEndpoint(
          draft.startWorld,
          finalRaw,
          draft.angleSnap15
        );
        const draftCustomBrush = draft.customBrushId
          ? customBrushesRef.current.find((b) => b.id === draft.customBrushId) ??
            null
          : null;
        const symTransforms = getActiveSymmetryTransforms(
          rulerSettingsRef.current
        );
        engineRef.current?.commitStraightLineStroke(
          draft.layerId,
          draft.tool,
          brushSettingsRef.current,
          draft.startWorld,
          finalRes.end,
          {
            startPressure: draft.startPressure,
            peakPressure: draft.peakPressure,
            endPressure: draft.lastPressure,
            globalPressure: globalPressureRef.current,
            hasRealPressure: draft.hasRealPressure,
            zoom: cameraRef.current.zoom,
            tilt: draft.tilt,
            customBrush: draftCustomBrush
              ? {
                  brush: draftCustomBrush,
                  assets: brushAssetCacheRef.current.getSync(
                    draftCustomBrush.id
                  ),
                }
              : null,
            symmetryTransforms: symTransforms,
          }
        );
        requestRender();
      }
    } else if (state.mode === 'move-layer') {
      engineRef.current?.clearLayerMovePreview();
      setLayerMoveHud(null);
      const {x: ix, y: iy} = state.moveLayerDelta;
      if (
        (isExplicitRelease || eventKind === 'lostpointercapture') &&
        (ix !== 0 || iy !== 0) &&
        state.moveLayerTargetIds.length > 0
      ) {
        const moved = engineRef.current?.translateLayersWithHistory(
          state.moveLayerTargetIds,
          ix,
          iy
        );
        if (moved) {
          setLayerThumbVersion((v) => v + 1);
          if (activeBoardRef.current) {
            scheduleTimelapseCommitCapture(activeBoardRef.current.id);
          }
        }
      }
      requestRender();
    } else if (state.mode === 'auto-select-tap') {
      if (eventKind === 'pointerup') {
        const start = state.autoSelectStartScreen;
        const moved = start
          ? Math.hypot(clientX - start.x, clientY - start.y)
          : 0;
        if (moved < 18) {
          const localUp = getCanvasLocalScreenPoint(clientX, clientY);
          const worldUp = screenToWorld(
            localUp.x,
            localUp.y,
            viewportRef.current.vw,
            viewportRef.current.vh,
            cameraRef.current
          );
          performAutoSelectLayerAtWorld(worldUp.x, worldUp.y);
        }
      }
    } else if (state.mode === 'eyedropper-tap') {
      if (eventKind === 'pointerup') {
        const start = state.eyedropperStartScreen;
        const moved = start
          ? Math.hypot(clientX - start.x, clientY - start.y)
          : 0;
        if (moved < 18) {
          performEyedropperPick(clientX, clientY);
        }
      }
    } else if (state.mode === 'fill-rect') {
      if (
        (isExplicitRelease || eventKind === 'lostpointercapture') &&
        state.fillScreenPoints.length >= 2
      ) {
        const [a, b] = state.fillScreenPoints;
        const rx = Math.min(a.x, b.x);
        const ry = Math.min(a.y, b.y);
        const rw = Math.abs(b.x - a.x);
        const rh = Math.abs(b.y - a.y);
        if (rw > 3 && rh > 3) {
          const corners = getScreenRectWorldCorners(
            rx,
            ry,
            rw,
            rh,
            viewportRef.current.vw,
            viewportRef.current.vh,
            cameraRef.current
          );
          engineRef.current?.fillPolygon(
            activeLayerIdRef.current,
            corners,
            brushSettingsRef.current.color,
            brushSettingsRef.current.opacity
          );
          recordRecentColor(brushSettingsRef.current.color);
          requestRender();
        }
      }
      setFillOverlay(null);
    } else if (state.mode === 'fill-lasso') {
      if (
        (isExplicitRelease || eventKind === 'lostpointercapture') &&
        state.fillScreenPoints.length >= 3
      ) {
        const worldPts = state.fillScreenPoints.map((pt) =>
          screenToWorld(
            pt.x,
            pt.y,
            viewportRef.current.vw,
            viewportRef.current.vh,
            cameraRef.current
          )
        );
        engineRef.current?.fillPolygon(
          activeLayerIdRef.current,
          worldPts,
          brushSettingsRef.current.color,
          brushSettingsRef.current.opacity
        );
        recordRecentColor(brushSettingsRef.current.color);
        requestRender();
      }
      setFillOverlay(null);
    } else if (state.mode === 'select-draft') {
      if (isExplicitRelease) {
        const localEnd = getCanvasLocalScreenPoint(clientX, clientY);
        commitSelectDraft(localEnd, shiftKey, true);
      } else if (eventKind === 'lostpointercapture') {
        commitSelectDraft(
          state.selectLastValidScreen,
          state.selectLastShiftKey,
          false
        );
      } else {
        setSelectionDraftScreenPoints(null);
      }
    } else if (state.mode === 'gradient-draft') {
      const startScreen = state.gradientStartScreen;
      const distScreen = startScreen
        ? Math.hypot(clientX - startScreen.x, clientY - startScreen.y)
        : 0;
      const canFinalizeGradient =
        isExplicitRelease || eventKind === 'lostpointercapture';
      if (!canFinalizeGradient || distScreen < 6) {
        cancelActiveGradientDraft();
      } else {
        setActiveGradientDraft((prev) => {
          if (!prev) return null;
          const next = {...prev, isDraggingInitial: false};
          activeGradientDraftRef.current = next;
          return next;
        });
      }
    }

    resetInteractionToIdle();
  };

  finalizeCanvasInteractionsRef.current = finalizeAllCanvasInteractions;
  finalizeSinglePointerRef.current = finalizeSinglePointer;

  // Window-level capture-phase pointerup / pointercancel safety net for releases outside viewport/PWA edges
  useEffect(() => {
    const onWindowPointerEnd = (ev: PointerEvent) => {
      if (
        !activePointersRef.current.has(ev.pointerId) &&
        interactionRef.current.primaryPointerId !== ev.pointerId
      ) {
        return;
      }
      finalizeSinglePointerRef.current?.(
        ev.pointerId,
        ev.pointerType,
        ev.type === 'pointercancel' ? 'pointercancel' : 'pointerup',
        ev.clientX,
        ev.clientY,
        ev.shiftKey
      );
    };
    window.addEventListener('pointerup', onWindowPointerEnd, true);
    window.addEventListener('pointercancel', onWindowPointerEnd, true);
    return () => {
      window.removeEventListener('pointerup', onWindowPointerEnd, true);
      window.removeEventListener('pointercancel', onWindowPointerEnd, true);
      clearLostCaptureFallbackTimer();
    };
  }, []);

  const finishPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    finalizeSinglePointer(
      e.pointerId,
      e.pointerType,
      e.type === 'pointercancel' ? 'pointercancel' : 'pointerup',
      e.clientX,
      e.clientY,
      e.shiftKey
    );
  };

  const handleCanvasLostPointerCapture = (
    e: React.PointerEvent<HTMLCanvasElement>
  ) => {
    const state = interactionRef.current;
    if (
      state.mode === 'idle' ||
      (state.primaryPointerId !== e.pointerId &&
        !activePointersRef.current.has(e.pointerId))
    ) {
      return;
    }

    // Defer lostpointercapture slightly so a real pointerup on window (e.g. macOS Chrome PWA
    // where lostpointercapture can precede pointerup) wins cleanly without dropping the selection.
    const capturedPointerId = e.pointerId;
    const capturedPointerType = e.pointerType;
    const capturedShiftKey = state.selectLastShiftKey || e.shiftKey;
    const tracked = activePointersRef.current.get(capturedPointerId);
    const fallbackX =
      state.selectLastValidScreen?.x ?? tracked?.x ?? e.clientX;
    const fallbackY =
      state.selectLastValidScreen?.y ?? tracked?.y ?? e.clientY;

    clearLostCaptureFallbackTimer();
    lostCaptureFallbackTimerRef.current = window.setTimeout(() => {
      lostCaptureFallbackTimerRef.current = null;
      const live = interactionRef.current;
      if (
        live.mode === 'idle' ||
        (live.primaryPointerId !== capturedPointerId &&
          !activePointersRef.current.has(capturedPointerId))
      ) {
        return;
      }
      finalizeSinglePointerRef.current?.(
        capturedPointerId,
        capturedPointerType,
        'lostpointercapture',
        fallbackX,
        fallbackY,
        capturedShiftKey
      );
    }, 48);
  };

  // PC Mouse Wheel Zoom (cursor-anchored) & Shift+Wheel Rotation
  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    if (isOverlayBlocking || activePopover !== null) {
      return;
    }
    if (e.target !== canvasRef.current) {
      return;
    }
    const hitEl = document.elementFromPoint(e.clientX, e.clientY);
    if (hitEl && hitEl.closest('[data-ui-overlay="true"]')) {
      return;
    }
    e.preventDefault();
    const cur = cameraRef.current;

    const flipX = cur.flipHorizontal ? -1 : 1;
    if (e.shiftKey) {
      const deltaRad = (e.deltaY > 0 ? 1 : -1) * degToRad(6) * flipX;
      updateCamera({
        ...cur,
        rotation: normalizeAngleRad(cur.rotation + deltaRad),
      });
      return;
    }

    const vw = viewportRef.current.vw;
    const vh = viewportRef.current.vh;
    const factor = Math.exp(-e.deltaY * 0.0014);
    const newZoom = clamp(cur.zoom * factor, MIN_ZOOM, MAX_ZOOM);

    // Zoom smoothly toward mouse cursor position
    const anchor = screenToWorld(e.clientX, e.clientY, vw, vh, cur);
    const dx = ((e.clientX - vw / 2) * flipX) / newZoom;
    const dy = (e.clientY - vh / 2) / newZoom;
    const cos = Math.cos(-cur.rotation);
    const sin = Math.sin(-cur.rotation);

    updateCamera({
      x: anchor.x - (dx * cos - dy * sin),
      y: anchor.y - (dx * sin + dy * cos),
      zoom: newZoom,
      rotation: cur.rotation,
      flipHorizontal: cur.flipHorizontal,
    });
    lastCursorRef.current = {
      x: e.clientX,
      y: e.clientY,
      insideCanvas: true,
      pointerType: lastCursorRef.current.pointerType || 'mouse',
    };
    setCanvasHoverPointer(true);
    syncBrushCursorElement();
  };

  // Start crop selection flow
  const handleStartCropSelection = () => {
    setShowExportModal(false);
    setActivePopover(null);
    if (!cropRect) {
      const marginX = Math.round(viewport.vw * 0.16);
      const marginY = Math.round(viewport.vh * 0.18);
      setCropRect({
        x: marginX,
        y: marginY,
        width: Math.max(120, viewport.vw - marginX * 2),
        height: Math.max(120, viewport.vh - marginY * 2),
      });
    }
    setExportScope('selection');
    setIsSelectingCrop(true);
  };

  const dockShortcutHints = useMemo(
    () => ({
      tools: {
        pen: formatKeyBinding(shortcuts.toolPen, isMac),
        watercolor: formatKeyBinding(shortcuts.toolWatercolor, isMac),
        oil: formatKeyBinding(shortcuts.toolOil, isMac),
        spray: formatKeyBinding(shortcuts.toolSpray, isMac),
        fill: formatKeyBinding(shortcuts.toolFill, isMac),
        gradient: formatKeyBinding(shortcuts.toolGradient, isMac),
        select: formatKeyBinding(shortcuts.toolSelect, isMac),
        eyedropper: formatKeyBinding(shortcuts.eyedropperInstant, isMac),
        eraser: formatKeyBinding(shortcuts.toolEraser, isMac),
        hand: formatKeyBinding(shortcuts.toolHand, isMac),
        moveLayer: formatKeyBinding(shortcuts.toolMoveLayer, isMac),
        autoSelectLayer: formatKeyBinding(shortcuts.toolAutoSelectLayer, isMac),
      },
      undo: formatKeyBinding(shortcuts.undo, isMac),
      redo: formatKeyBinding(shortcuts.redo, isMac),
      exportImage: formatKeyBinding(shortcuts.exportImage, isMac),
      toggleShortcuts: formatKeyBinding(shortcuts.toggleShortcuts, isMac),
      toggleLayers: formatKeyBinding(shortcuts.toggleLayers, isMac),
      toggleColorWindow: formatKeyBinding(shortcuts.toggleColorWindow, isMac),
      flipCanvasViewHorizontal: formatKeyBinding(
        shortcuts.flipCanvasViewHorizontal,
        isMac
      ),
      flipCanvasDataHorizontal: formatKeyBinding(
        shortcuts.flipCanvasDataHorizontal,
        isMac
      ),
      flipLayerDataHorizontal: formatKeyBinding(
        shortcuts.flipLayerDataHorizontal,
        isMac
      ),
    }),
    [shortcuts, isMac]
  );

  const showBrushCursorRing =
    isCanvasHoverPointer &&
    isSizedBrushTool(activeTool) &&
    !isOverlayBlocking &&
    !transformSession;

  const canvasCursorClass =
    activeTool === 'hand'
      ? 'cursor-grab active:cursor-grabbing'
      : activeTool === 'moveLayer'
        ? 'cursor-move'
        : activeTool === 'autoSelectLayer'
          ? 'cursor-pointer'
          : showBrushCursorRing
            ? 'cursor-none'
            : 'cursor-crosshair';

  const activeLayerObj = useMemo(
    () => activeBoard?.layers.find((l) => l.id === activeLayerId) ?? null,
    [activeBoard, activeLayerId]
  );
  const isActiveLayerEditableForDrop =
    activeLayerObj && activeBoard
      ? isLayerEditable(activeLayerObj, activeBoard.layers)
      : false;

  return (
    <div
      className="relative w-screen h-[100dvh] overflow-hidden select-none"
      style={{backgroundColor: activeBoard?.backgroundColor ?? '#FFFFFF'}}
      onDragEnter={handleCanvasDragEnter}
      onDragOver={handleCanvasDragOver}
      onDragLeave={handleCanvasDragLeave}
      onDrop={handleCanvasDrop}
    >
      {/* Hidden Multi-Image Picker Input for Per-Layer Image Insertion */}
      <input
        ref={imageFileInputRef}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={handleImageFileInputChange}
      />
      {/* Infinite Canvas Viewport */}
      <canvas
        key={globalPressure.desynchronizedCanvas ? 'canvas-desync' : 'canvas-sync'}
        ref={canvasRef}
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerEnter={(e) => {
          const state = interactionRef.current;
          if (
            e.pointerType !== 'touch' &&
            e.buttons === 0 &&
            state.mode !== 'idle' &&
            state.primaryPointerId === e.pointerId
          ) {
            finalizeSinglePointer(
              e.pointerId,
              e.pointerType,
              'buttons-released',
              e.clientX,
              e.clientY,
              e.shiftKey
            );
          }
          const isHoverablePointer = e.pointerType !== 'touch';
          lastCursorRef.current = {
            x: e.clientX,
            y: e.clientY,
            insideCanvas: isHoverablePointer,
            pointerType: e.pointerType,
          };
          setCanvasHoverPointer(isHoverablePointer);
          syncBrushCursorElement();
        }}
        onPointerLeave={() => {
          lastCursorRef.current.insideCanvas = false;
          setCanvasHoverPointer(false);
          syncBrushCursorElement();
        }}
        onPointerUp={finishPointer}
        onPointerCancel={finishPointer}
        onLostPointerCapture={handleCanvasLostPointerCapture}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
        className={`relative z-0 block w-full h-full touch-canvas ${canvasCursorClass}`}
      />

      {/* Real-scale Brush Size Cursor Ring (outer ring only, zero center dot) */}
      <div
        ref={brushCursorRef}
        aria-hidden="true"
        className="fixed top-0 left-0 z-[15] rounded-full pointer-events-none border border-zinc-900/85 shadow-[0_0_0_1px_rgba(255,255,255,0.92),inset_0_0_0_0.5px_rgba(255,255,255,0.55)] will-change-[transform,width,height]"
        style={{
          opacity: 0,
          width: 0,
          height: 0,
          transform: 'translate3d(-9999px, -9999px, 0)',
        }}
      />

      {/* Live Overlay for Rect / Lasso Fill Selection */}
      {fillOverlay && (
        <svg className="fixed inset-0 z-10 pointer-events-none w-full h-full">
          {fillOverlay.mode === 'rect' && fillOverlay.points.length >= 2 && (
            <rect
              x={Math.min(fillOverlay.points[0].x, fillOverlay.points[1].x)}
              y={Math.min(fillOverlay.points[0].y, fillOverlay.points[1].y)}
              width={Math.abs(
                fillOverlay.points[1].x - fillOverlay.points[0].x
              )}
              height={Math.abs(
                fillOverlay.points[1].y - fillOverlay.points[0].y
              )}
              fill={brushSettings.color}
              fillOpacity={Math.min(0.22, brushSettings.opacity * 0.35)}
              stroke="#2563EB"
              strokeWidth={1.75}
              strokeDasharray="6 4"
            />
          )}
          {fillOverlay.mode === 'lasso' && fillOverlay.points.length >= 2 && (
            <polygon
              points={fillOverlay.points.map((p) => `${p.x},${p.y}`).join(' ')}
              fill={brushSettings.color}
              fillOpacity={Math.min(0.22, brushSettings.opacity * 0.35)}
              stroke="#2563EB"
              strokeWidth={1.75}
              strokeDasharray="6 4"
            />
          )}
        </svg>
      )}

      {/* Interactive Canvas Rulers & Straight-Line Preview Overlay */}
      {!isSelectingCrop && activeBoard && (
        <RulerOverlay
          ruler={rulerSettings}
          camera={camera}
          vw={viewport.vw}
          vh={viewport.vh}
          isActivelyDrawing={isActivelyDrawing}
          straightPreview={straightPreview}
          onChangeRuler={handleUpdateRulerSettings}
        />
      )}

      {/* Selection Outline, Transform Handles & Floating Edit Menu Bar */}
      {!isSelectingCrop && activeBoard && (
        <SelectionOverlay
          vw={viewport.vw}
          vh={viewport.vh}
          camera={camera}
          dockPosition={dockPosition}
          isDockCollapsed={isDockCollapsed}
          hasClipboard={Boolean(clipboard)}
          copyShortcutHint={formatKeyBinding(shortcuts.copySelection, isMac)}
          cutShortcutHint={formatKeyBinding(shortcuts.cutSelection, isMac)}
          layers={activeBoard.layers}
          activeLayerId={activeLayerId}
          selectionLayerScope={selectionLayerScope}
          selectionCustomLayerIds={selectionCustomLayerIds}
          resolvedTargetLayerIds={resolvedSelectionTargetLayerIds}
          draftScreenPoints={selectionDraftScreenPoints}
          draftShape={brushSettings.selectionShape}
          activeSelection={activeSelection}
          transformSession={transformSession}
          activeTransformHandle={activeTransformHandle}
          isInteracting={isActivelyDrawing || Boolean(activeGradientDraft)}
          onChangeSelectionLayerScope={handleChangeSelectionLayerScope}
          onToggleSelectionCustomLayer={handleToggleSelectionCustomLayer}
          onStartTransformHandle={(handle, ev) =>
            handleStartTransformHandle(handle, ev)
          }
          onEnterTransform={() => {
            handleEnterTransform('move');
          }}
          onCopySelection={handleCopySelection}
          onCutSelection={handleCutSelection}
          onFillSelection={handleFillSelection}
          onDuplicateSelection={() => {
            handleEnterTransform('duplicate');
          }}
          onFlipHorizontalInstant={handleFlipHorizontalInstant}
          onClearSelectionPixels={handleClearSelectionPixels}
          onDeselect={clearActiveSelection}
          onFlipHorizontal={() => handleFlipTransformAxis('x')}
          onFlipVertical={() => handleFlipTransformAxis('y')}
          onTogglePerspectiveMode={handleTogglePerspectiveMode}
          onResetTransform={handleResetTransform}
          onCancelTransform={cancelActiveTransform}
          onCommitTransform={() => {
            commitActiveTransform();
          }}
          onAbortImageQueue={handleAbortImageQueue}
          isImageTrimmed={Boolean(
            activeImageSource && isImageTrimActive(activeImageSource.trimSpec)
          )}
          onOpenImageTrim={() => {
            if (activeImageSourceRef.current) {
              setShowImageTrimModal(true);
            }
          }}
        />
      )}

      {/* Interactive On-Canvas Gradient Handle & Confirmation Overlay */}
      {activeGradientDraft && !isOverlayBlocking && (
        <GradientOverlay
          vw={viewport.vw}
          vh={viewport.vh}
          camera={camera}
          dockPosition={dockPosition}
          draft={activeGradientDraft}
          angleSnap15={gradientSettings.angleSnap15}
          onChangeEndpoints={handleUpdateGradientEndpoints}
          onReverse={handleReverseActiveGradient}
          onCommit={() => void commitActiveGradientDraft()}
          onCancel={cancelActiveGradientDraft}
        />
      )}

      {/* Full-Canvas Drag & Drop Visual Feedback Overlay (stays below LayerPanel z-30 so layer rows remain directly droppable) */}
      {isCanvasDragOver && !isOverlayBlocking && activeBoard && activeLayerObj && (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-[28] pointer-events-none flex items-center justify-center p-6 bg-zinc-950/12 backdrop-blur-[1.5px]"
        >
          <div
            className={`w-full max-w-md rounded-2xl border-2 border-dashed px-6 py-7 text-center shadow-2xl transition-colors ${
              isActiveLayerEditableForDrop
                ? 'border-blue-500 bg-white/95 text-zinc-900'
                : 'border-amber-500 bg-white/95 text-zinc-900'
            }`}
          >
            <div
              className={`mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl ${
                isActiveLayerEditableForDrop
                  ? 'bg-blue-50 text-blue-600'
                  : 'bg-amber-50 text-amber-600'
              }`}
            >
              {isActiveLayerEditableForDrop ? (
                <ImagePlus className="w-6 h-6" />
              ) : activeLayerObj.isFolder ? (
                <Lock className="w-6 h-6" />
              ) : !isLayerEffectivelyVisible(
                  activeLayerObj,
                  activeBoard.layers
                ) ? (
                <EyeOff className="w-6 h-6" />
              ) : (
                <Lock className="w-6 h-6" />
              )}
            </div>
            {isActiveLayerEditableForDrop ? (
              <>
                <p className="text-sm font-semibold text-zinc-900">
                  {activeLayerObj.name} へ画像をドロップして挿入
                </p>
                <p className="mt-1.5 text-xs text-zinc-500 leading-relaxed">
                  ドロップした位置に配置し、サイズ・回転を調整して確定できます
                </p>
              </>
            ) : (
              <>
                <p className="text-sm font-semibold text-amber-800">
                  {activeLayerObj.name} は
                  {activeLayerObj.isFolder
                    ? 'フォルダ'
                    : !isLayerEffectivelyVisible(
                          activeLayerObj,
                          activeBoard.layers
                        )
                      ? '非表示'
                      : 'ロック中'}
                  です
                </p>
                <p className="mt-1.5 text-xs text-zinc-600 leading-relaxed">
                  {activePopover === 'layers'
                    ? 'レイヤーパネルの他のレイヤー行へ直接ドロップして挿入できます'
                    : '別のレイヤーを選択するか、表示・ロックを解除してからドロップしてください'}
                </p>
              </>
            )}
          </div>
        </div>
      )}

      {/* Floating Clipboard Paste Bar (persists across deselect & board switches) */}
      {clipboard && !transformSession && !isOverlayBlocking && activeBoard && (
        <ClipboardPasteBar
          clipboard={clipboard}
          layers={activeBoard.layers}
          activeLayerId={activeLayerId}
          targetLayerId={pasteTargetLayerId}
          dockPosition={dockPosition}
          isInteracting={isActivelyDrawing}
          pasteShortcutHint={formatKeyBinding(shortcuts.pasteSelection, isMac)}
          onChangeTargetLayer={handleChangePasteTargetLayer}
          onPaste={(layerId) => handlePasteFromClipboard(layerId)}
          onClearClipboard={handleClearClipboard}
        />
      )}

      {/* Floating Horizontal Flip Preview Indicator (click to restore) */}
      {camera.flipHorizontal && !isSelectingCrop && (
        <button
          type="button"
          onClick={handleToggleFlipHorizontal}
          title="クリックまたは Shift+H で左右反転プレビューを解除"
          className={`fixed z-30 flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-zinc-900/90 text-white text-[11px] font-medium shadow-md border border-zinc-700/60 backdrop-blur-sm hover:bg-zinc-800 transition-opacity cursor-pointer ${
            isActivelyDrawing
              ? 'opacity-30 pointer-events-none'
              : 'opacity-95'
          } ${
            dockPosition === 'top'
              ? 'bottom-3.5 left-1/2 -translate-x-1/2'
              : 'top-3.5 left-1/2 -translate-x-1/2'
          }`}>
          <FlipHorizontal2 className="w-3.5 h-3.5 text-amber-300" />
          <span>左右反転中</span>
          <span className="text-[10px] text-zinc-400 ml-0.5">
            {dockShortcutHints.flipCanvasViewHorizontal || 'Shift+H'}
          </span>
        </button>
      )}

      {/* Floating ΔX / ΔY px HUD Badge during Layer Move drag or arrow-key nudge */}
      {layerMoveHud && !isSelectingCrop && (
        <div
          aria-live="polite"
          className={`fixed z-30 pointer-events-none flex items-center gap-2 px-3 py-1.5 rounded-lg bg-zinc-900/92 text-white text-[11px] font-mono tabular-nums shadow-md border border-zinc-700/60 backdrop-blur-sm ${
            dockPosition === 'top'
              ? camera.flipHorizontal
                ? 'bottom-14 left-1/2 -translate-x-1/2'
                : 'bottom-3.5 left-1/2 -translate-x-1/2'
              : camera.flipHorizontal
                ? 'top-14 left-1/2 -translate-x-1/2'
                : 'top-3.5 left-1/2 -translate-x-1/2'
          }`}
        >
          <span className="text-sky-300 font-sans font-semibold">
            {layerMoveHud.count > 1
              ? `レイヤー移動 (${layerMoveHud.count}枚)`
              : 'レイヤー移動'}
          </span>
          <span>
            ΔX {layerMoveHud.dx >= 0 ? `+${layerMoveHud.dx}` : layerMoveHud.dx}{' '}
            / ΔY {layerMoveHud.dy >= 0 ? `+${layerMoveHud.dy}` : layerMoveHud.dy}{' '}
            px
          </span>
          {layerMoveHud.axisLocked && (
            <span className="px-1.5 py-0.5 rounded bg-sky-500/25 text-sky-200 text-[10px] font-sans">
              {layerMoveHud.axisLocked === 'x' ? '水平固定' : '垂直固定'}
            </span>
          )}
        </div>
      )}

      {/* Modeless Real-Canvas Live Preview Panel for Layer Color Adjustment & Finishing Filters */}
      {layerAdjustmentState && !isSelectingCrop && (
        <LayerAdjustmentPanel
          kind={layerAdjustmentState.kind}
          layerName={layerAdjustmentState.layerName}
          histogram={layerAdjustmentState.histogram}
          rawHistogramBins={layerAdjustmentState.rawHistogramBins}
          hasSelection={layerAdjustmentState.hasSelection}
          dockPosition={dockPosition}
          onUpdatePreview={handleUpdateLayerAdjustmentPreview}
          onToggleCompareOriginal={handleToggleLayerAdjustmentCompare}
          onApply={handleApplyLayerAdjustment}
          onCancel={handleCancelLayerAdjustment}
        />
      )}

      {/* Unified Single-Edge Studio Dock (Other 3 Edges Completely Open) */}
      {!isSelectingCrop && activeBoard && (
        <UnifiedEdgeDock
          maxLayers={effectiveMaxLayers}
          memoryAdvisory={memoryAdvisory}
          storageLabel={storageStatus.label}
          sketchbookPager={
            activeBook && activePage
              ? (() => {
                  const activeDims = resolvePageDimensions(
                    activeBook,
                    activePage
                  );
                  return {
                    bookTitle: activeBook.title,
                    pageWidth: activeDims.width,
                    pageHeight: activeDims.height,
                    dpi: resolveBookDpi(activeBook),
                    currentPageNumber: Math.min(
                      Math.max(1, activeBook.pageIds.length),
                      Math.max(1, activeBook.pageIds.indexOf(activePage.id) + 1)
                    ),
                    totalPages: Math.max(1, activeBook.pageIds.length),
                    isTransitioning: isPageTransitioning,
                    needsOsReconnect: storageStatus.needsPermissionReconnect,
                    savedDirectoryName: storageStatus.savedDirectoryName,
                    onPrevPage: () => void handlePrevSketchbookPage(),
                    onNextPage: () => void handleNextSketchbookPage(),
                    onOpenOverview: () => {
                      if (activeBoardRef.current) {
                        persistBoardMetadata(activeBoardRef.current, true);
                      }
                      setShowPageOverview(true);
                    },
                    onOpenResizeModal: () =>
                      void handleOpenResizeSketchbook(activeBook.id),
                    onReconnectOsFolder: () => void handleReconnectOsFolder(),
                  };
                })()
              : undefined
          }
          onMergeLayerDown={handleMergeLayerDown}
          onPasteFromOsClipboard={() => void handlePasteFromOsClipboard()}
          dockPosition={dockPosition}
          isCollapsed={isDockCollapsed}
          isActivelyDrawing={isActivelyDrawing}
          isTouchDevice={isTouchDevice}
          stylusOnlyMode={stylusOnlyMode}
          activePopover={activePopover}
          board={activeBoard}
          activeLayerId={activeLayerId}
          selectedLayerIds={selectedLayerIds}
          activeTool={activeTool}
          lastCreativeTool={lastCreativeTool}
          brushSettings={brushSettings}
          recentColors={recentColors}
          gradientSettings={gradientSettings}
          customGradientPresets={customGradientPresets}
          hasActiveSelection={Boolean(activeSelection)}
          rulerSettings={rulerSettings}
          straightLineShortcutLabel={formatKeyBinding(
            shortcuts.straightLineHold,
            isMac
          )}
          customBrushes={customBrushes}
          customBrushFolders={customBrushFolders}
          activeCustomBrushId={activeCustomBrushId}
          lastCreativeCustomBrushId={lastCreativeCustomBrushId}
          lastEraserCustomBrushId={lastEraserCustomBrushId}
          lastCreativeWasCustom={lastCreativeWasCustom}
          lastEraserWasCustom={lastEraserWasCustom}
          activeDockFolderId={activeDockFolderId}
          globalPressure={globalPressure}
          selectionLayerScope={selectionLayerScope}
          selectionCustomLayerIds={selectionCustomLayerIds}
          resolvedSelectionTargetLayerIds={resolvedSelectionTargetLayerIds}
          camera={camera}
          canUndo={transformSession !== null ? true : canUndo}
          canRedo={
            transformSession !== null
              ? transformHistoryCounts.redo > 0
              : canRedo
          }
          undoCount={undoCount}
          redoCount={redoCount}
          historyLimit={historyLimit}
          shortcutHints={dockShortcutHints}
          onChangeDockPosition={handleChangeDockPosition}
          onToggleCollapse={() => {
            setActivePopover(null);
            setIsDockCollapsed((v) => !v);
          }}
          onToggleStylusOnly={handleToggleStylusOnly}
          onSetActivePopover={setActivePopover}
          onSelectTool={handleSelectTool}
          onSelectCustomBrush={handleSelectCustomBrush}
          onSelectCustomCreativeSlot={handleSelectCustomCreativeSlot}
          onSelectCustomEraserTab={handleSelectCustomEraserTab}
          onSelectDockFolder={handleSelectDockFolder}
          onOpenBrushStudio={(mode = 'editor') => {
            setBrushStudioInitialMode(mode);
            setShowBrushStudioModal(true);
            setActivePopover(null);
          }}
          onUpdateBrushSettings={handleUpdateBrushSettings}
          onResetCurrentTool={handleResetCurrentToolToDefault}
          onBrushSizePreviewChange={handleBrushSizePreviewChange}
          onUpdateGradientSettings={handleUpdateGradientSettings}
          onSaveCustomGradientPreset={handleSaveCustomGradientPreset}
          onDeleteCustomGradientPreset={handleDeleteCustomGradientPreset}
          onUpdateRulerSettings={handleUpdateRulerSettings}
          onCenterRulerOnViewport={handleCenterRulerOnViewport}
          onChangeSelectionLayerScope={handleChangeSelectionLayerScope}
          onToggleSelectionCustomLayer={handleToggleSelectionCustomLayer}
          onFillWholeViewport={handleFillWholeViewport}
          onSelectLayer={handleSelectLayer}
          onAddLayer={handleAddLayer}
          onAddFolder={handleAddFolder}
          onDuplicateLayer={handleDuplicateLayer}
          onOpenLayerAdjustment={handleOpenLayerAdjustment}
          getLayerThumbnail={handleGetLayerThumbnail}
          layerThumbVersion={layerThumbVersion}
          onDeleteLayer={handleDeleteLayer}
          onMoveLayer={handleMoveLayer}
          onReorderLayer={handleReorderLayer}
          onMoveLayerByDrop={handleMoveLayerByDrop}
          onMoveLayersByDrop={handleMoveLayersByDrop}
          hasLayerPixels={handleHasLayerPixels}
          onToggleLayerVisibility={handleToggleLayerVisibility}
          onToggleLayerLock={handleToggleLayerLock}
          onChangeLayerOpacity={handleChangeLayerOpacity}
          onChangeLayerBlendMode={handleChangeLayerBlendMode}
          onToggleLayerClip={handleToggleLayerClip}
          onToggleLayerAlphaLock={handleToggleLayerAlphaLock}
          onToggleFolderExpanded={handleToggleFolderExpanded}
          onChangeLayerColorTag={handleChangeLayerColorTag}
          onRenameLayer={handleRenameLayer}
          onClearLayer={handleClearLayer}
          onRequestInsertImage={handleRequestInsertImage}
          onDropImagesOnLayer={handleDropImagesOnLayer}
          onChangeBackgroundColor={handleChangeBackgroundColor}
          onUpdateBoardGrid={handleUpdateBoardGrid}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onStartHistoryRepeat={(dir) => startHistoryRepeat(dir, 'button')}
          onStopHistoryRepeat={stopHistoryRepeat}
          onChangeHistoryLimit={handleChangeHistoryLimit}
          onZoomStep={handleZoomStep}
          onRotateStep={handleRotateStep}
          onToggleFlipHorizontal={handleToggleFlipHorizontal}
          onFlipCanvasDataHorizontal={handleFlipCanvasDataHorizontal}
          onFlipLayerDataHorizontal={handleFlipLayerDataHorizontal}
          lastMoveSlotTool={lastMoveSlotTool}
          moveLayerSettings={moveLayerSettings}
          onUpdateMoveLayerSettings={handleUpdateMoveLayerSettings}
          onResetRotation={handleResetRotation}
          onResetView={handleResetView}
          onOpenBoardDrawer={() => setShowBoardDrawer(true)}
          onOpenDataTransfer={() => {
            setPendingImportFile(null);
            setShowDataTransferModal(true);
          }}
          onOpenExportModal={() => {
            if (activeGradientDraftRef.current) {
              commitActiveGradientDraft(true);
            }
            setExportScope('viewport');
            setShowExportModal(true);
          }}
          onOpenShortcutModal={() => setShowShortcutModal(true)}
          onOpenPressureCurveModal={() => setShowPressureCurveModal(true)}
          isTextModalOpen={showTextInsertModal}
          onOpenTextModal={() => {
            setActivePopover(null);
            setShowTextInsertModal(true);
          }}
          isReferenceWindowOpen={isReferenceWindowOpen}
          onToggleReferenceWindow={() => setIsReferenceWindowOpen((v) => !v)}
          isColorWindowOpen={isColorWindowOpen}
          onToggleColorWindow={() => setIsColorWindowOpen((v) => !v)}
          isNavigatorOpen={isNavigatorOpen}
          onToggleNavigator={() => setIsNavigatorOpen((v) => !v)}
          isTimelapseRecording={Boolean(activePage?.timelapseEnabled)}
          timelapseFrameCount={timelapseFrameCount}
          onOpenTimelapseModal={() => {
            if (activeGradientDraftRef.current) {
              commitActiveGradientDraft(true);
            }
            void flushTimelapseQueue().then(() => {
              setShowTimelapseModal(true);
            });
          }}
          mangaControls={
            activeBook && activePage
              ? {
                  isSpread: Boolean(activePage.isSpread),
                  tomboEnabled: resolvePageTombo(activeBook, activePage).enabled,
                  bindingDirection: normalizeMangaBindingDirection(
                    activeBook.bindingDirection
                  ),
                  onToggleTombo: () => void handleTogglePageTombo(),
                  onOpenTomboModal: () => {
                    setActivePopover(null);
                    setShowMangaTomboModal(true);
                  },
                  onToggleSpread: () => void handleTogglePageSpread(),
                  onOpenPanelTemplateModal: () => {
                    setActivePopover(null);
                    setShowMangaPanelModal(true);
                  },
                  onCreateNameThreeLayers: handleCreateMangaNameThreeLayers,
                }
              : undefined
          }
          onOpenDrawingGuideModal={(mode) => {
            setActivePopover(null);
            setDrawingGuideModalMode(mode);
          }}
          onNotify={showToast}
        />
      )}

      {/* Floating Draggable/Resizable Canvas Navigator Sub-View */}
      {activeBook && activeBoard && (
        <CanvasNavigatorWindow
          isOpen={isNavigatorOpen}
          engine={engineRef.current}
          layers={activeBoard.layers}
          backgroundColor={activeBoard.backgroundColor}
          grid={resolveBoardGridSettings(activeBoard.grid)}
          pageWidth={resolvePageDimensions(activeBook, activePage).width}
          pageHeight={resolvePageDimensions(activeBook, activePage).height}
          vw={viewport.vw}
          vh={viewport.vh}
          camera={camera}
          refreshVersion={layerThumbVersion}
          onPanCameraToWorld={handlePanCameraToWorld}
          onFitView={handleResetView}
          onClose={() => setIsNavigatorOpen(false)}
        />
      )}

      {/* Floating Draggable/Resizable Reference Image Sub-View */}
      <ReferenceImageWindow
        isOpen={isReferenceWindowOpen}
        vw={viewport.vw}
        vh={viewport.vh}
        onPickColor={handlePickReferenceColor}
        onNotify={showToast}
        onClose={() => setIsReferenceWindowOpen(false)}
      />

      {/* Independent Draggable Floating Color Picker Window */}
      <ColorPickerWindow
        isOpen={isColorWindowOpen}
        color={brushSettings.color}
        recentColors={recentColors}
        dockPosition={dockPosition}
        shortcutHint={dockShortcutHints.toggleColorWindow}
        onChangeColor={(hex) => handleUpdateBrushSettings({color: hex})}
        onClose={() => setIsColorWindowOpen(false)}
      />

      {/* Horizontal / Vertical Text Insert Modal */}
      <TextInsertModal
        isOpen={showTextInsertModal}
        defaultColor={brushSettings.color}
        activeLayerName={activeLayerObj?.name ?? '現在のレイヤー'}
        onPlaceText={handlePlaceTextCanvas}
        onClose={() => setShowTextInsertModal(false)}
      />

      {/* Multi-Book Drawer + OS Storage, Resize Modal & Page Overview */}
      <SketchbookDrawer
        isOpen={showBoardDrawer}
        books={sketchbooks}
        activeBookId={activeBook?.id ?? ''}
        viewportWidth={viewport.vw}
        viewportHeight={viewport.vh}
        storageStatus={storageStatus}
        storageBusyMessage={storageBusyMessage}
        onClose={() => setShowBoardDrawer(false)}
        onSelectBook={(id) => void handleSelectSketchbook(id)}
        onCreateBook={(params) => void handleCreateSketchbook(params)}
        onRequestResizeBook={(id) => void handleOpenResizeSketchbook(id)}
        onRenameBook={(id, title) => void handleRenameSketchbook(id, title)}
        onDeleteBook={(id) => void handleDeleteSketchbook(id)}
        onConnectOsFolder={() => void handleConnectOsFolder()}
        onReconnectOsFolder={() => void handleReconnectOsFolder()}
        onDisconnectOsFolder={() => void handleDisconnectOsFolder()}
        onExportBookArchive={(bookId) => void handleExportBookArchive(bookId)}
        onImportBookArchive={(file) => void handleImportBookArchive(file)}
        onExportCurrentPagePsd={() => void handleOpenPsdExportModal()}
        onImportPsdFile={(file) => void handleImportPsdFile(file)}
        onPrintBookPdf={() => void handlePrintBookPdf()}
        onOpenSettingsMigration={() => {
          setPendingImportFile(null);
          setShowDataTransferModal(true);
        }}
      />

      <SketchbookResizeModal
        isOpen={Boolean(resizeTargetBookId)}
        book={
          resizeTargetBookId
            ? sketchbooks.find((b) => b.id === resizeTargetBookId) ?? null
            : null
        }
        viewportWidth={viewport.vw}
        viewportHeight={viewport.vh}
        isProcessing={isResizingBook}
        progressLabel={resizeProgressLabel}
        errorMessage={resizeErrorMessage}
        onClose={() => {
          if (!isResizingBook) {
            setResizeTargetBookId(null);
            setResizeErrorMessage(null);
          }
        }}
        onConfirmResize={(params) =>
          void handleConfirmResizeSketchbook(params)
        }
      />

      {activeBook && activePage && (
        <PageOverviewModal
          isOpen={showPageOverview}
          book={activeBook}
          activePageId={activePage.id}
          activePageThumbnail={activePage.thumbnailDataUrl}
          adapter={storageAdapterRef.current}
          onClose={() => setShowPageOverview(false)}
          onSelectPage={(pid) => void handleGoToSketchbookPage(pid)}
          onAddPageAtEnd={() => void handleAddSketchbookPageAtEnd()}
          onInsertPageAfter={(pid) =>
            void handleInsertSketchbookPageAfter(pid)
          }
          onDuplicatePage={(pid) => void handleDuplicateSketchbookPage(pid)}
          onDeletePage={(pid) => void handleDeleteSketchbookPage(pid)}
          onReorderPages={(fromIdx, toIdx) =>
            void handleReorderSketchbookPages(fromIdx, toIdx)
          }
          onTogglePageSpread={(pid) => void handleTogglePageSpread(pid)}
          onTogglePageTombo={(pid) => void handleTogglePageTombo(pid)}
        />
      )}

      {/* Settings & Custom Brush Migration Modal (.shiroboard compatible / .shirobrush) */}
      <DataTransferModal
        isOpen={showDataTransferModal}
        initialFile={pendingImportFile}
        existingCustomBrushCount={customBrushes.length}
        existingCustomBrushFolderCount={customBrushFolders.length}
        isExporting={isExportingBackup}
        isExportingBrushes={isExportingMigrationBrushes}
        onClose={() => {
          setShowDataTransferModal(false);
          setPendingImportFile(null);
        }}
        onExportSettingsBackup={handleExportSettingsBackup}
        onExportCustomBrushes={handleExportAllCustomBrushesForMigration}
        onImportShirobrushFile={handleImportShirobrushFile}
        onConfirmImport={handleConfirmImportMigration}
      />

      {/* Custom Brush Studio & Multi-Format Importer Modal */}
      <BrushStudioModal
        isOpen={showBrushStudioModal}
        brushes={customBrushes}
        folders={customBrushFolders}
        activeBrushId={activeCustomBrushId}
        initialFolderId={activeDockFolderId}
        assetCache={brushAssetCacheRef.current}
        globalPressure={globalPressure}
        defaultColor={brushSettings.color}
        initialMode={brushStudioInitialMode}
        onClose={() => setShowBrushStudioModal(false)}
        onSelectBrush={handleSelectCustomBrush}
        onSaveBrush={handleSaveCustomBrush}
        onAddBrushesBatch={handleAddCustomBrushesBatch}
        onDeleteBrush={handleDeleteCustomBrush}
        onDeleteBrushesBatch={handleDeleteCustomBrushesBatch}
        onUpdateBrushesBatch={handleUpdateCustomBrushesBatch}
        onReorderBrushes={handleReorderCustomBrushes}
        onSaveFolder={handleSaveCustomBrushFolder}
        onSaveFoldersBatch={handleSaveCustomBrushFoldersBatch}
        onDeleteFolder={handleDeleteCustomBrushFolder}
        onMoveBrushesToFolder={handleMoveCustomBrushesToFolder}
      />

      {/* Interactive Crop Selection Overlay */}
      {isSelectingCrop && cropRect && (
        <CropSelectionOverlay
          vw={viewport.vw}
          vh={viewport.vh}
          initialRect={cropRect}
          onConfirm={(confirmed) => {
            setCropRect(confirmed);
            setIsSelectingCrop(false);
            setExportScope('selection');
            setShowExportModal(true);
          }}
          onCancel={() => {
            setIsSelectingCrop(false);
            setShowExportModal(true);
          }}
        />
      )}

      {/* Viewport / Selection / Full-Page Export Modal */}
      {activeBoard && engineRef.current && (
        <ExportModal
          isOpen={showExportModal}
          boardTitle={activeBoard.title}
          backgroundColor={activeBoard.backgroundColor}
          grid={resolveBoardGridSettings(activeBoard.grid)}
          scope={exportScope}
          cropRect={cropRect}
          vw={viewport.vw}
          vh={viewport.vh}
          camera={camera}
          layers={activeBoard.layers}
          engine={engineRef.current}
          isBoundedPage={true}
          pageDpi={activeBook ? resolveBookDpi(activeBook) : undefined}
          totalPages={activeBook?.pageIds.length ?? 1}
          defaultExportScale={2}
          tomboOverlay={
            activeBook && activePage
              ? {
                  tombo: resolvePageTombo(activeBook, activePage),
                  dpi: resolveBookDpi(activeBook),
                  isSpread: Boolean(activePage.isSpread),
                }
              : undefined
          }
          onChangeScope={setExportScope}
          onStartCropSelection={handleStartCropSelection}
          onExportAllPagesSequential={handleExportAllPagesSequential}
          onClose={() => setShowExportModal(false)}
          onExportComplete={showToast}
        />
      )}

      {/* Manga Manuscript Tombo Settings Modal (Phase S-1) */}
      {activeBook && activePage && (
        <MangaTomboModal
          isOpen={showMangaTomboModal}
          tombo={resolvePageTombo(activeBook, activePage)}
          bindingDirection={normalizeMangaBindingDirection(
            activeBook.bindingDirection
          )}
          pageWidth={resolvePageDimensions(activeBook, activePage).width}
          pageHeight={resolvePageDimensions(activeBook, activePage).height}
          dpi={resolveBookDpi(activeBook)}
          isSpread={Boolean(activePage.isSpread)}
          onClose={() => setShowMangaTomboModal(false)}
          onSave={(nextTombo, nextBinding, applyAsDefault) =>
            void handleSaveMangaTombo(nextTombo, nextBinding, applyAsDefault)
          }
        />
      )}

      {/* Manga 10 Panel Templates Modal (Phase S-2) */}
      {activeBook && activePage && (
        <MangaPanelTemplateModal
          isOpen={showMangaPanelModal}
          pageWidth={resolvePageDimensions(activeBook, activePage).width}
          pageHeight={resolvePageDimensions(activeBook, activePage).height}
          dpi={resolveBookDpi(activeBook)}
          isSpread={Boolean(activePage.isSpread)}
          bindingDirection={normalizeMangaBindingDirection(
            activeBook.bindingDirection
          )}
          tombo={resolvePageTombo(activeBook, activePage)}
          onClose={() => setShowMangaPanelModal(false)}
          onInsert={handleInsertMangaPanelTemplate}
        />
      )}

      {/* Step 11: Drawing Auxiliary Guide Template Modal (Planar/Spatial Grids & Head Proportions) */}
      {activeBook && activePage && (
        <DrawingGuideTemplateModal
          isOpen={Boolean(drawingGuideModalMode)}
          initialMode={drawingGuideModalMode ?? 'grid'}
          pageWidth={resolvePageDimensions(activeBook, activePage).width}
          pageHeight={resolvePageDimensions(activeBook, activePage).height}
          onClose={() => setDrawingGuideModalMode(null)}
          onInsert={handleInsertDrawingGuide}
        />
      )}

      {/* Enhanced PSD Export Modal for CLIP STUDIO PAINT Migration (Phase S-3) */}
      {activeBook && (
        <PsdExportModal
          isOpen={showPsdExportModal}
          book={activeBook}
          activePageIndex={
            activePage
              ? Math.max(0, activeBook.pageIds.indexOf(activePage.id))
              : 0
          }
          activePage={activePage}
          spreadPageCount={psdModalMeta.spreadPageCount}
          anyTomboEnabled={psdModalMeta.anyTomboEnabled}
          activeTomboEnabled={
            activePage
              ? resolvePageTombo(activeBook, activePage).enabled
              : false
          }
          onClose={() => setShowPsdExportModal(false)}
          onExport={handleExportPsdModal}
        />
      )}

      {/* Per-Page Lightweight Timelapse Player & Exporter */}
      {activeBook && activePage && (
        <TimelapseModal
          isOpen={showTimelapseModal}
          pageId={activePage.id}
          pageLabel={`P.${Math.max(1, activeBook.pageIds.indexOf(activePage.id) + 1)}`}
          bookTitle={activeBook.title}
          isRecordingEnabled={Boolean(activePage.timelapseEnabled)}
          frameVersion={timelapseFrameVersion}
          onToggleRecording={handleToggleTimelapseRecording}
          onFramesCleared={() => {
            clearTimelapseQueue();
            setTimelapseFrameCount(0);
            setTimelapseFrameVersion((v) => v + 1);
          }}
          onNotify={showToast}
          onClose={() => setShowTimelapseModal(false)}
        />
      )}

      {/* Live Actual-Size Brush Preview Circle (while adjusting brush size slider / presets) */}
      {isPreviewingBrushSize &&
        isSizedBrushTool(activeTool) &&
        !isOverlayBlocking &&
        !transformSession &&
        (() => {
          const rawDiameter =
            brushSettings.size *
            camera.zoom *
            getBrushCursorDiameterScale(activeTool);
          const maxVisualDiameter = Math.max(
            120,
            Math.min(viewport.vw, viewport.vh) * 0.84
          );
          const displayDiameter = clamp(rawDiameter, 3, maxVisualDiameter);
          const isEraserPreview = activeTool === 'eraser';
          const isBlurPreview =
            activeTool === 'spray' &&
            brushSettings.airbrushMode === 'blur' &&
            !activeCustomBrushId;
          return (
            <div
              aria-hidden="true"
              className="fixed inset-0 z-40 pointer-events-none flex items-center justify-center"
            >
              <div className="relative flex flex-col items-center justify-center">
                <div
                  className="rounded-full"
                  style={{
                    width: `${displayDiameter}px`,
                    height: `${displayDiameter}px`,
                    border: '1.5px solid rgba(24, 24, 27, 0.85)',
                    boxShadow:
                      '0 0 0 1.5px rgba(255, 255, 255, 0.9), inset 0 0 0 1px rgba(255, 255, 255, 0.75)',
                    backgroundColor: isEraserPreview
                      ? 'rgba(244, 244, 245, 0.28)'
                      : isBlurPreview
                        ? 'rgba(39, 39, 42, 0.12)'
                        : `${brushSettings.color}1c`,
                  }}
                />
                <div className="mt-2.5 rounded-lg bg-zinc-900/90 text-white px-2.5 py-1 text-[11px] font-mono tabular-nums shadow-md">
                  {brushSettings.size}px
                  {rawDiameter > maxVisualDiameter ? ' (画面外大)' : ''}
                </div>
              </div>
            </div>
          );
        })()}

      {/* Transient Brush Size HUD (Keyboard Shortcut Feedback) */}
      {brushSizeHud && !toastState && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed ${
            (dockPosition === 'top' && !isDockCollapsed) ||
            (dockPosition === 'bottom' &&
              Boolean(clipboard) &&
              !transformSession &&
              !isOverlayBlocking)
              ? 'top-[74px]'
              : 'top-4'
          } left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 rounded-xl bg-zinc-900/92 text-white px-3.5 py-2 text-xs font-medium shadow-lg pointer-events-none`}
        >
          <span
            className="inline-block rounded-full border border-white/70 shrink-0"
            style={{
              width: `${brushSizeToPreviewDotPx(brushSizeHud.size, 26)}px`,
              height: `${brushSizeToPreviewDotPx(brushSizeHud.size, 26)}px`,
              backgroundColor: brushSizeHud.isEraser
                ? '#f4f4f5'
                : brushSizeHud.color,
            }}
          />
          <span className="font-mono tabular-nums tracking-tight">
            {brushSizeHud.size}px
          </span>
        </div>
      )}

      {/* Transient Feedback Toast */}
      {toastState && (
        <div
          role="status"
          className={`fixed ${
            (dockPosition === 'top' && !isDockCollapsed) ||
            (dockPosition === 'bottom' &&
              Boolean(clipboard) &&
              !transformSession &&
              !isOverlayBlocking)
              ? 'top-[74px]'
              : 'top-4'
          } left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-24px)] flex items-center gap-2 rounded-xl bg-zinc-900/95 text-white px-3.5 py-2 text-xs font-medium shadow-lg pointer-events-none`}
        >
          {toastState.swatch && (
            <span
              className="w-3.5 h-3.5 rounded-full border border-white/60 shrink-0"
              style={{backgroundColor: toastState.swatch}}
            />
          )}
          <span className={toastState.swatch ? 'font-mono' : 'leading-snug'}>
            {toastState.message}
          </span>
        </div>
      )}

      {/* Keyboard Shortcut Guide & Customizer Modal */}
      <ShortcutSettingsModal
        isOpen={showShortcutModal}
        shortcuts={shortcuts}
        isMac={isMac}
        onUpdateShortcut={handleUpdateShortcut}
        onResetDefaults={handleResetShortcuts}
        onClose={() => setShowShortcutModal(false)}
      />

      {/* Global Pressure Curve & Low-Latency Preview Editor Modal */}
      <PressureCurveModal
        isOpen={showPressureCurveModal}
        globalPressure={globalPressure}
        activeBrush={brushSettings}
        onChangeGlobalPressure={handleChangeGlobalPressure}
        onClose={() => setShowPressureCurveModal(false)}
      />

      {/* Non-Destructive Inserted Image Trim Modal */}
      <ImageTrimModal
        isOpen={showImageTrimModal && Boolean(activeImageSource)}
        originalCanvas={activeImageSource?.originalCanvas ?? null}
        initialSpec={activeImageSource?.trimSpec ?? DEFAULT_IMAGE_TRIM_SPEC}
        onApply={handleApplyImageTrim}
        onClose={() => setShowImageTrimModal(false)}
      />

      {/* Offline Status Indicator */}
      <OfflineIndicator />
    </div>
  );
}
