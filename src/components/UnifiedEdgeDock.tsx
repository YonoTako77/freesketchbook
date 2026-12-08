import React, {useEffect, useRef, useState} from 'react';
import {
  BookOpen,
  Brush,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Circle,
  CircleDashed,
  ClipboardPaste,
  Compass,
  Crosshair,
  Download,
  Droplets,
  Eraser,
  FileArchive,
  Film,
  FlipHorizontal2,
  FolderSync,
  Hand,
  Image as ImageIcon,
  Keyboard,
  Lasso,
  Layers,
  Lock,
  Maximize2,
  Minus,
  MoreHorizontal,
  MousePointerClick,
  Move,
  PaintBucket,
  PanelBottom,
  PanelLeft,
  PanelRight,
  PanelTop,
  PenTool,
  Pencil,
  Pipette,
  Plus,
  Pointer,
  Redo2,
  RotateCcw,
  RotateCw,
  Ruler,
  Scaling,
  SquareDashed,
  Type,
  Undo2,
  Unlock,
  X,
} from 'lucide-react';
import {
  AIRBRUSH_HARDNESS_PRESETS,
  AirbrushMode,
  BRUSH_QUICK_SIZE_PRESETS,
  BRUSH_SIZE_SLIDER_MAX,
  BoardGridSettings,
  BoardRecord,
  BrushSettings,
  CameraState,
  CreativeToolType,
  DockPopover,
  DockPosition,
  EyedropperSource,
  FillMode,
  GlobalPressureSettings,
  HISTORY_LIMIT_PRESETS,
  LayerId,
  MAX_BRUSH_SIZE,
  MAX_HISTORY_LIMIT,
  MIN_BRUSH_SIZE,
  MIN_HISTORY_LIMIT,
  MoveLayerSettings,
  MoveSlotTool,
  PRESET_SWATCHES,
  brushSizeToPreviewDotPx,
  brushSizeToSliderPos,
  sliderPosToBrushSize,
  LayerBlendMode,
  LayerDropPlacement,
  PenVariant,
  RulerSettings,
  RulerType,
  SYMMETRY_COUNT_OPTIONS,
  SelectionLayerScope,
  SelectionShape,
  ToolType,
  isLayerEditable,
  isLayerEffectivelyLocked,
  isLayerEffectivelyVisible,
  isMoveSlotTool,
  resolveBoardGridSettings,
} from '../types/board';
import {radToDeg} from '../engine/cameraMath';
import {
  PRESSURE_CURVE_PRESETS,
  buildPressureCurveSvgPath,
} from '../engine/strokeDynamics';
import {
  PENCIL_HARDNESS_ORDER,
  PENCIL_HARDNESS_SPECS,
} from '../engine/pencilEngine';
import {LayerPanel, LayerPanelMangaControls} from './LayerPanel';
import {GradientToolPanel} from './GradientToolPanel';
import {HsvColorWheel} from './HsvColorWheel';
import {PWAInstallButton} from './PWAInstallButton';
import {RulerManagerPanel} from './RulerManagerPanel';
import {
  CUSTOM_BRUSH_ENGINE_META,
  CustomBrushFolder,
  CustomBrushRecord,
  usesCustomStampEngine,
} from '../types/customBrush';
import {
  CustomGradientPreset,
  GradientSettings,
} from '../types/gradient';

export interface SketchbookDockPager {
  bookTitle: string;
  pageWidth: number;
  pageHeight: number;
  dpi: number;
  currentPageNumber: number;
  totalPages: number;
  isTransitioning: boolean;
  needsOsReconnect: boolean;
  savedDirectoryName: string | null;
  onPrevPage: () => void;
  onNextPage: () => void;
  onOpenOverview: () => void;
  onOpenResizeModal: () => void;
  onReconnectOsFolder: () => void;
}

interface UnifiedEdgeDockProps {
  maxLayers?: number;
  memoryAdvisory?: string | null;
  storageLabel?: string;
  sketchbookPager?: SketchbookDockPager;
  onMergeLayerDown?: (id: LayerId) => void;
  onPasteFromOsClipboard?: () => void;
  dockPosition: DockPosition;
  isCollapsed: boolean;
  isActivelyDrawing: boolean;
  isTouchDevice: boolean;
  stylusOnlyMode: boolean;
  activePopover: DockPopover;
  board: BoardRecord;
  activeLayerId: LayerId;
  selectedLayerIds?: readonly LayerId[];
  activeTool: ToolType;
  lastCreativeTool: CreativeToolType;
  brushSettings: BrushSettings;
  recentColors?: readonly string[];
  gradientSettings: GradientSettings;
  customGradientPresets: readonly CustomGradientPreset[];
  hasActiveSelection: boolean;
  rulerSettings: RulerSettings;
  straightLineShortcutLabel: string;
  customBrushes: readonly CustomBrushRecord[];
  customBrushFolders: readonly CustomBrushFolder[];
  activeCustomBrushId: string | null;
  lastCreativeCustomBrushId: string | null;
  lastEraserCustomBrushId: string | null;
  lastCreativeWasCustom: boolean;
  lastEraserWasCustom: boolean;
  activeDockFolderId: string;
  globalPressure: GlobalPressureSettings;
  selectionLayerScope: SelectionLayerScope;
  selectionCustomLayerIds: readonly LayerId[];
  resolvedSelectionTargetLayerIds: readonly LayerId[];
  camera: CameraState;
  canUndo: boolean;
  canRedo: boolean;
  undoCount: number;
  redoCount: number;
  historyLimit: number;
  shortcutHints: {
    tools: Partial<Record<ToolType, string>>;
    undo: string;
    redo: string;
    exportImage: string;
    toggleShortcuts: string;
    toggleLayers: string;
    toggleColorWindow?: string;
    flipCanvasViewHorizontal?: string;
    flipCanvasDataHorizontal?: string;
    flipLayerDataHorizontal?: string;
  };
  lastMoveSlotTool?: MoveSlotTool;
  moveLayerSettings?: MoveLayerSettings;
  onUpdateMoveLayerSettings?: (partial: Partial<MoveLayerSettings>) => void;
  onChangeDockPosition: (pos: DockPosition) => void;
  onToggleCollapse: () => void;
  onToggleStylusOnly: () => void;
  onSetActivePopover: (popover: DockPopover) => void;
  onSelectTool: (
    tool: ToolType,
    keepPopoverOpen?: boolean,
    options?: {preferRememberedCustom?: boolean}
  ) => void;
  onSelectCustomBrush: (brushId: string) => void;
  onSelectCustomCreativeSlot: () => void;
  onSelectCustomEraserTab: () => void;
  onSelectDockFolder: (folderId: string) => void;
  onOpenBrushStudio: (mode?: 'editor' | 'organize' | 'import') => void;
  onUpdateBrushSettings: (partial: Partial<BrushSettings>) => void;
  onResetCurrentTool?: () => void;
  onBrushSizePreviewChange?: (active: boolean | 'pulse') => void;
  onUpdateGradientSettings: (patch: Partial<GradientSettings>) => void;
  onSaveCustomGradientPreset: (name: string) => void;
  onDeleteCustomGradientPreset: (presetId: string) => void;
  onUpdateRulerSettings: (
    updater: (prev: RulerSettings) => RulerSettings
  ) => void;
  onCenterRulerOnViewport: () => void;
  onChangeSelectionLayerScope: (scope: SelectionLayerScope) => void;
  onToggleSelectionCustomLayer: (id: LayerId) => void;
  onFillWholeViewport: () => void;
  onSelectLayer: (
    id: LayerId,
    mode?: 'single' | 'toggle' | 'range',
    orderedDisplayIds?: readonly LayerId[]
  ) => void;
  onAddLayer: () => void;
  onAddFolder?: () => void;
  onDuplicateLayer?: (id?: LayerId) => void;
  onOpenLayerAdjustment?: (kind: 'color' | 'filter') => void;
  getLayerThumbnail?: (id: LayerId) => string | null;
  layerThumbVersion?: number;
  onDeleteLayer: (
    id: LayerId,
    mode?: 'delete-subtree' | 'ungroup'
  ) => void;
  onMoveLayer: (id: LayerId, direction: 'up' | 'down') => void;
  onReorderLayer: (sourceId: LayerId, targetIndex: number) => void;
  onMoveLayerByDrop?: (
    movedId: LayerId,
    targetId: LayerId | null,
    placement: LayerDropPlacement
  ) => void;
  onMoveLayersByDrop?: (
    movedIds: readonly LayerId[],
    targetId: LayerId | null,
    placement: LayerDropPlacement
  ) => void;
  hasLayerPixels: (id: LayerId) => boolean;
  onToggleLayerVisibility: (id: LayerId) => void;
  onToggleLayerLock: (id: LayerId) => void;
  onChangeLayerOpacity: (id: LayerId, opacity: number) => void;
  onChangeLayerBlendMode?: (id: LayerId, blendMode: LayerBlendMode) => void;
  onToggleLayerClip?: (id: LayerId) => void;
  onToggleLayerAlphaLock?: (id: LayerId) => void;
  onToggleFolderExpanded?: (id: LayerId) => void;
  onChangeLayerColorTag?: (id: LayerId, colorTag: string) => void;
  onRenameLayer: (id: LayerId, name: string) => void;
  onClearLayer: (id: LayerId) => void;
  onRequestInsertImage: (id: LayerId) => void;
  onDropImagesOnLayer: (id: LayerId, files: FileList) => void;
  onChangeBackgroundColor: (color: string) => void;
  onUpdateBoardGrid: (partial: Partial<BoardGridSettings>) => void;
  onUndo: () => void;
  onRedo: () => void;
  onStartHistoryRepeat: (direction: 'undo' | 'redo') => void;
  onStopHistoryRepeat: () => void;
  onChangeHistoryLimit: (limit: number) => void;
  onZoomStep: (factor: number) => void;
  onRotateStep: (deltaDeg: number) => void;
  onToggleFlipHorizontal?: () => void;
  onFlipCanvasDataHorizontal?: () => void;
  onFlipLayerDataHorizontal?: () => void;
  onResetRotation: () => void;
  onResetView: () => void;
  onOpenBoardDrawer: () => void;
  onOpenDataTransfer: () => void;
  onOpenExportModal: () => void;
  onOpenShortcutModal: () => void;
  onOpenPressureCurveModal: () => void;
  isColorWindowOpen?: boolean;
  onToggleColorWindow?: () => void;
  isTextModalOpen?: boolean;
  onOpenTextModal?: () => void;
  isReferenceWindowOpen?: boolean;
  onToggleReferenceWindow?: () => void;
  isNavigatorOpen?: boolean;
  onToggleNavigator?: () => void;
  isTimelapseRecording?: boolean;
  timelapseFrameCount?: number;
  onOpenTimelapseModal?: () => void;
  mangaControls?: LayerPanelMangaControls;
  onOpenDrawingGuideModal?: (initialMode: 'grid' | 'proportion') => void;
  onNotify?: (message: string) => void;
}

const AirbrushIcon: React.FC<{className?: string}> = ({className}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M13 11l7.5-7.5" />
    <path d="M10.5 13.5L13 11l2 2-2.5 2.5a1.4 1.4 0 0 1-2 0v0a1.4 1.4 0 0 1 0-2Z" />
    <path d="M15 9l-2-2" />
    <circle cx="7" cy="17" r="1" fill="currentColor" stroke="none" />
    <circle cx="4.5" cy="14.5" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="9.5" cy="19.5" r="0.9" fill="currentColor" stroke="none" />
    <circle cx="4" cy="19.5" r="1.1" fill="currentColor" stroke="none" />
    <circle cx="7.5" cy="12.5" r="0.75" fill="currentColor" stroke="none" />
  </svg>
);

const AIRBRUSH_MODES: ReadonlyArray<{
  id: AirbrushMode;
  label: string;
  desc: string;
}> = [
  {
    id: 'paint',
    label: '描画',
    desc: '重ねるほど濃くなる滑らかなエアブラシ着色（硬さ・粒子感を調整可）',
  },
  {
    id: 'blur',
    label: 'ぼかし',
    desc: '選択レイヤー上の既存ピクセルを硬さに応じて滑らかにぼかします',
  },
];

const GradientToolIcon: React.FC<{className?: string}> = ({className}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
    <path d="M5 17.5L17.5 5" strokeOpacity="0.35" />
    <path d="M5 13L13 5" strokeOpacity="0.6" />
    <path d="M5 8.5L8.5 5" strokeOpacity="0.95" />
    <path d="M9.5 19L19 9.5" strokeOpacity="0.2" />
    <circle cx="8" cy="16" r="1.5" fill="currentColor" stroke="none" />
    <circle cx="16" cy="8" r="1.5" fill="none" stroke="currentColor" strokeWidth="1.7" />
  </svg>
);

const CustomBrushToolIcon: React.FC<{className?: string}> = ({className}) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <path d="M18.5 3.5a2.1 2.1 0 0 1 2 3.5L12 15.5l-3.5-3.5L17 3.5a2.1 2.1 0 0 1 1.5 0Z" />
    <path d="M8.5 12c-2.2 0-3.7 1.4-4 3.6-.2 1.3-.8 2.2-1.5 2.9 1.6.5 4.2.5 5.8-.7 1.2-.9 1.7-2.2 1.7-3.3" />
    <line x1="15.5" y1="18.5" x2="21" y2="18.5" />
    <line x1="18.25" y1="15.75" x2="18.25" y2="21.25" />
  </svg>
);

const CREATIVE_TOOLS: Array<{
  id: CreativeToolType;
  label: string;
  icon: React.FC<{className?: string}>;
}> = [
  {id: 'pen', label: 'ペン', icon: Pencil},
  {id: 'watercolor', label: '水彩', icon: Droplets},
  {id: 'oil', label: '油彩', icon: Brush},
  {id: 'spray', label: 'エアブラシ', icon: AirbrushIcon},
  {id: 'fill', label: '塗り', icon: PaintBucket},
  {id: 'gradient', label: 'グラデ', icon: GradientToolIcon},
  {id: 'select', label: '選択', icon: SquareDashed},
];

const SELECTION_SHAPES: Array<{
  id: SelectionShape;
  label: string;
  desc: string;
  icon: React.FC<{className?: string}>;
}> = [
  {
    id: 'lasso',
    label: '自由',
    desc: 'なぞって自由に選択範囲を作成',
    icon: Lasso,
  },
  {
    id: 'rect',
    label: '矩形',
    desc: 'ドラッグで四角形を選択（Shiftで正方形）',
    icon: SquareDashed,
  },
  {
    id: 'ellipse',
    label: '円・楕円',
    desc: 'ドラッグで楕円を選択（Shiftで真円）',
    icon: CircleDashed,
  },
];

const SELECTION_LAYER_SCOPES: ReadonlyArray<{
  id: SelectionLayerScope;
  label: string;
}> = [
  {id: 'active', label: '現在'},
  {id: 'visible', label: '表示中'},
  {id: 'custom', label: '個別'},
];

const PEN_VARIANTS: Array<{
  id: PenVariant;
  label: string;
  icon: React.FC<{className?: string}>;
}> = [
  {id: 'pencil', label: '鉛筆', icon: Pencil},
  {id: 'ink', label: 'インクペン', icon: PenTool},
];

const FILL_MODES: Array<{
  id: FillMode;
  label: string;
  desc: string;
  icon: React.FC<{className?: string}>;
}> = [
  {
    id: 'bucket',
    label: '閉領域',
    desc: 'タップした囲み内を塗りつぶし',
    icon: PaintBucket,
  },
  {
    id: 'rect',
    label: '矩形範囲',
    desc: 'ドラッグした四角形を塗りつぶし',
    icon: SquareDashed,
  },
  {
    id: 'lasso',
    label: '自由範囲',
    desc: 'なぞって囲んだ範囲を塗りつぶし',
    icon: Lasso,
  },
  {
    id: 'all',
    label: '全体塗り',
    desc: '現在の表示範囲を一括塗りつぶし',
    icon: Maximize2,
  },
];

const EYEDROPPER_SOURCES: Array<{
  id: EyedropperSource;
  label: string;
  desc: string;
}> = [
  {
    id: 'all',
    label: '全レイヤー',
    desc: '表示されている全レイヤーの見た目通りの色を取得',
  },
  {
    id: 'active',
    label: '選択レイヤー',
    desc: '現在選択中のレイヤーに描かれた色のみを取得',
  },
];

const DOCK_POSITIONS: Array<{
  id: DockPosition;
  label: string;
  icon: React.FC<{className?: string}>;
}> = [
  {id: 'top', label: '上', icon: PanelTop},
  {id: 'bottom', label: '下', icon: PanelBottom},
  {id: 'left', label: '左', icon: PanelLeft},
  {id: 'right', label: '右', icon: PanelRight},
];

function isCreativeTool(tool: ToolType): tool is CreativeToolType {
  return (
    tool === 'pen' ||
    tool === 'watercolor' ||
    tool === 'oil' ||
    tool === 'spray' ||
    tool === 'fill' ||
    tool === 'gradient' ||
    tool === 'select'
  );
}

export const UnifiedEdgeDock: React.FC<UnifiedEdgeDockProps> = ({
  maxLayers,
  memoryAdvisory,
  storageLabel,
  sketchbookPager,
  onMergeLayerDown,
  onPasteFromOsClipboard,
  isTextModalOpen = false,
  onOpenTextModal,
  isReferenceWindowOpen = false,
  onToggleReferenceWindow,
  isNavigatorOpen = false,
  onToggleNavigator,
  onNotify,
  dockPosition,
  isCollapsed,
  isActivelyDrawing,
  isTouchDevice,
  stylusOnlyMode,
  activePopover,
  board,
  activeLayerId,
  selectedLayerIds,
  activeTool,
  lastCreativeTool,
  brushSettings,
  recentColors = [],
  gradientSettings,
  customGradientPresets,
  hasActiveSelection,
  rulerSettings,
  straightLineShortcutLabel,
  customBrushes,
  customBrushFolders,
  activeCustomBrushId,
  lastCreativeCustomBrushId,
  lastEraserCustomBrushId,
  lastCreativeWasCustom,
  lastEraserWasCustom,
  activeDockFolderId,
  globalPressure,
  selectionLayerScope,
  selectionCustomLayerIds,
  resolvedSelectionTargetLayerIds,
  camera,
  canUndo,
  canRedo,
  undoCount,
  redoCount,
  historyLimit,
  shortcutHints,
  onChangeDockPosition,
  onToggleCollapse,
  onToggleStylusOnly,
  onSetActivePopover,
  onSelectTool,
  onSelectCustomBrush,
  onSelectCustomCreativeSlot,
  onSelectCustomEraserTab,
  onSelectDockFolder,
  onOpenBrushStudio,
  onUpdateBrushSettings,
  onResetCurrentTool,
  onBrushSizePreviewChange,
  onUpdateGradientSettings,
  onSaveCustomGradientPreset,
  onDeleteCustomGradientPreset,
  onUpdateRulerSettings,
  onCenterRulerOnViewport,
  onChangeSelectionLayerScope,
  onToggleSelectionCustomLayer,
  onFillWholeViewport,
  onSelectLayer,
  onAddLayer,
  onAddFolder,
  onDuplicateLayer,
  onOpenLayerAdjustment,
  getLayerThumbnail,
  layerThumbVersion,
  onDeleteLayer,
  onMoveLayer,
  onReorderLayer,
  onMoveLayerByDrop,
  onMoveLayersByDrop,
  hasLayerPixels,
  onToggleLayerVisibility,
  onToggleLayerLock,
  onChangeLayerOpacity,
  onChangeLayerBlendMode,
  onToggleLayerClip,
  onToggleLayerAlphaLock,
  onToggleFolderExpanded,
  onChangeLayerColorTag,
  onRenameLayer,
  onClearLayer,
  onRequestInsertImage,
  onDropImagesOnLayer,
  onChangeBackgroundColor,
  onUpdateBoardGrid,
  onUndo,
  onRedo,
  onStartHistoryRepeat,
  onStopHistoryRepeat,
  onChangeHistoryLimit,
  onZoomStep,
  onRotateStep,
  onToggleFlipHorizontal,
  onFlipCanvasDataHorizontal,
  onFlipLayerDataHorizontal,
  onResetRotation,
  onResetView,
  onOpenBoardDrawer,
  onOpenDataTransfer,
  onOpenExportModal,
  onOpenShortcutModal,
  onOpenPressureCurveModal,
  isColorWindowOpen = false,
  onToggleColorWindow,
  isTimelapseRecording,
  timelapseFrameCount,
  onOpenTimelapseModal,
  mangaControls,
  onOpenDrawingGuideModal,
  lastMoveSlotTool = 'hand',
  moveLayerSettings = {autoSelectOnTouch: false, selectParentFolder: false},
  onUpdateMoveLayerSettings,
}) => {
  const pointerTriggeredHistoryRef = useRef<'undo' | 'redo' | null>(null);
  const isVertical = dockPosition === 'left' || dockPosition === 'right';
  const zoomPercent = Math.round(camera.zoom * 100);
  const rawDeg = Math.round(radToDeg(camera.rotation));
  const displayDeg = rawDeg === -0 ? 0 : rawDeg;

  const currentCreativeId: CreativeToolType = isCreativeTool(activeTool)
    ? activeTool
    : lastCreativeTool;
  const activeCreativeMeta =
    CREATIVE_TOOLS.find((t) => t.id === currentCreativeId) ?? CREATIVE_TOOLS[0];
  const ActiveCreativeIcon = activeCreativeMeta.icon;
  const creativeIsActive = isCreativeTool(activeTool);

  const activeCustomBrush = activeCustomBrushId
    ? customBrushes.find((b) => b.id === activeCustomBrushId) ?? null
    : null;
  const activeCustomUsesStamp =
    activeCustomBrush !== null && usesCustomStampEngine(activeCustomBrush);
  const creativeCustomBrushes = customBrushes.filter(
    (b) => b.engineKind !== 'eraser'
  );
  const eraserCustomBrushes = customBrushes.filter(
    (b) => b.engineKind === 'eraser'
  );

  const isEyedropper = activeTool === 'eyedropper';
  const isEraser = activeTool === 'eraser';
  const isSelectTool = activeTool === 'select';
  const isMoveTool = isMoveSlotTool(activeTool);
  const displayedMoveSlotTool: MoveSlotTool = isMoveTool
    ? activeTool
    : lastMoveSlotTool;

  // Local empty-state view flags when the user opens the Custom slot/tab with 0 registered brushes
  const [customCreativeEmptyView, setCustomCreativeEmptyView] = useState(false);
  const [customEraserEmptyView, setCustomEraserEmptyView] = useState(false);

  useEffect(() => {
    if (
      activePopover !== 'tool' ||
      !creativeIsActive ||
      activeCustomBrushId !== null ||
      creativeCustomBrushes.length > 0
    ) {
      setCustomCreativeEmptyView(false);
    }
  }, [
    activeCustomBrushId,
    activePopover,
    creativeCustomBrushes.length,
    creativeIsActive,
  ]);

  useEffect(() => {
    if (
      activePopover !== 'tool' ||
      !isEraser ||
      activeCustomBrushId !== null ||
      eraserCustomBrushes.length > 0
    ) {
      setCustomEraserEmptyView(false);
    }
  }, [activeCustomBrushId, activePopover, eraserCustomBrushes.length, isEraser]);

  const rememberedCreativeCustomBrush =
    lastCreativeWasCustom && lastCreativeCustomBrushId
      ? creativeCustomBrushes.find((b) => b.id === lastCreativeCustomBrushId) ??
        null
      : null;
  const displayedCreativeCustomBrush = creativeIsActive
    ? activeCustomBrush && activeCustomBrush.engineKind !== 'eraser'
      ? activeCustomBrush
      : null
    : rememberedCreativeCustomBrush;

  const rememberedEraserCustomBrush =
    lastEraserWasCustom && lastEraserCustomBrushId
      ? eraserCustomBrushes.find((b) => b.id === lastEraserCustomBrushId) ??
        null
      : null;
  const displayedEraserCustomBrush = isEraser
    ? activeCustomBrush && activeCustomBrush.engineKind === 'eraser'
      ? activeCustomBrush
      : null
    : rememberedEraserCustomBrush;

  const isCustomCreativeActive =
    creativeIsActive &&
    ((activeCustomBrush !== null && activeCustomBrush.engineKind !== 'eraser') ||
      customCreativeEmptyView);
  const isCustomEraserActive =
    isEraser &&
    ((activeCustomBrush !== null && activeCustomBrush.engineKind === 'eraser') ||
      customEraserEmptyView);
  const isCustomEmptyView =
    (isCustomCreativeActive && creativeCustomBrushes.length === 0) ||
    (isCustomEraserActive && eraserCustomBrushes.length === 0);

  const domainCustomBrushes = isEraser
    ? eraserCustomBrushes
    : creativeCustomBrushes;
  const validFolderIds = new Set(customBrushFolders.map((f) => f.id));
  const dockRelevantFolders = customBrushFolders.filter((f) =>
    domainCustomBrushes.some((b) => b.folderId === f.id)
  );
  const dockUncategorizedCount = domainCustomBrushes.filter(
    (b) => !b.folderId || !validFolderIds.has(b.folderId)
  ).length;
  const effectiveDockFolderId =
    activeDockFolderId === 'all'
      ? 'all'
      : activeDockFolderId === 'uncategorized'
        ? dockUncategorizedCount > 0 && dockRelevantFolders.length > 0
          ? 'uncategorized'
          : 'all'
        : dockRelevantFolders.some((f) => f.id === activeDockFolderId)
          ? activeDockFolderId
          : 'all';
  const filteredDomainCustomBrushes =
    effectiveDockFolderId === 'all'
      ? domainCustomBrushes
      : effectiveDockFolderId === 'uncategorized'
        ? domainCustomBrushes.filter(
            (b) => !b.folderId || !validFolderIds.has(b.folderId)
          )
        : domainCustomBrushes.filter(
            (b) => b.folderId === effectiveDockFolderId
          );
  const isAirbrushBlur =
    activeTool === 'spray' &&
    !activeCustomUsesStamp &&
    !isCustomEmptyView &&
    brushSettings.airbrushMode === 'blur';
  const isGradientTool = activeTool === 'gradient' && !isCustomCreativeActive;
  const showBrushSize =
    !isCustomEmptyView &&
    activeTool !== 'fill' &&
    !isGradientTool &&
    !isMoveTool &&
    !isEyedropper &&
    !isSelectTool;
  const showOpacity =
    !isCustomEmptyView &&
    !isMoveTool &&
    !isGradientTool &&
    !isEyedropper &&
    !isSelectTool;
  const showColor =
    !isCustomEmptyView &&
    activeTool !== 'eraser' &&
    !isMoveTool &&
    !isEyedropper &&
    !isSelectTool &&
    !isAirbrushBlur;

  const fadeClass = isActivelyDrawing
    ? 'opacity-20 pointer-events-none'
    : 'opacity-100';

  const togglePopover = (target: Exclude<DockPopover, null>) => {
    onSetActivePopover(activePopover === target ? null : target);
  };

  const isCompactLayerMode = board.layers.length > 4;
  const activeLayerPos = Math.max(
    0,
    board.layers.findIndex((l) => l.id === activeLayerId)
  );
  const activeLayerObj = board.layers[activeLayerPos] ?? board.layers[0];
  const canStepLayerUp = activeLayerPos < board.layers.length - 1;
  const canStepLayerDown = activeLayerPos > 0;
  const stepActiveLayer = (delta: 1 | -1) => {
    const next = board.layers[activeLayerPos + delta];
    if (next) {
      if (activePopover && activePopover !== 'layers') {
        onSetActivePopover(null);
      }
      onSelectLayer(next.id);
    }
  };

  // Collapsed single expand chip on chosen edge
  if (isCollapsed) {
    const collapsedPosClass: Record<DockPosition, string> = {
      top: 'top-2.5 left-1/2 -translate-x-1/2 pt-safe',
      bottom: 'bottom-2.5 left-1/2 -translate-x-1/2 pb-safe',
      left: 'left-2.5 top-1/2 -translate-y-1/2',
      right: 'right-2.5 top-1/2 -translate-y-1/2',
    };

    const ExpandIcon =
      dockPosition === 'top'
        ? ChevronDown
        : dockPosition === 'bottom'
          ? ChevronUp
          : dockPosition === 'left'
            ? ChevronRight
            : ChevronLeft;

    return (
      <div
        data-ui-overlay="true"
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        className={`fixed z-[34] transition-opacity duration-150 ${collapsedPosClass[dockPosition]} ${fadeClass}`}
      >
        <button
          type="button"
          onClick={onToggleCollapse}
          title={
            sketchbookPager
              ? `ツールバーを展開 (Tab) · P.${sketchbookPager.currentPageNumber}/${sketchbookPager.totalPages}`
              : 'ツールバーを展開 (Tab)'
          }
          aria-label={
            sketchbookPager
              ? `ツールバーを展開（現在 ${sketchbookPager.currentPageNumber}/${sketchbookPager.totalPages} ページ）`
              : 'ツールバーを展開'
          }
          className="min-w-[44px] min-h-[44px] px-2.5 flex items-center justify-center gap-1.5 rounded-2xl bg-white/92 backdrop-blur-md border border-zinc-200/90 shadow-lg shadow-zinc-900/8 text-zinc-700 hover:text-zinc-900 hover:bg-white transition-colors"
        >
          <span
            className="w-3.5 h-3.5 rounded-full border border-zinc-300 shrink-0"
            style={{backgroundColor: brushSettings.color}}
          />
          {isTouchDevice && stylusOnlyMode && (
            <PenTool
              className="w-3.5 h-3.5 text-blue-600 shrink-0"
              aria-hidden="true"
            />
          )}
          {sketchbookPager && (
            <span className="font-mono text-[11px] font-semibold tabular-nums text-zinc-700 whitespace-nowrap">
              P.{sketchbookPager.currentPageNumber}/{sketchbookPager.totalPages}
            </span>
          )}
          <ExpandIcon className="w-4 h-4 shrink-0" />
        </button>
      </div>
    );
  }

  // Dock container positioning per edge (zero-scroll 9-slot geometry)
  const dockAnchorClass: Record<DockPosition, string> = {
    top: 'top-2 left-1/2 -translate-x-1/2 pt-safe',
    bottom: 'bottom-2 left-1/2 -translate-x-1/2 pb-safe',
    left: 'left-[calc(env(safe-area-inset-left,0px)+10px)] top-1/2 -translate-y-1/2',
    right: 'right-[calc(env(safe-area-inset-right,0px)+10px)] top-1/2 -translate-y-1/2',
  };

  // Contextual popover positioning anchored cleanly adjacent to active edge (safe-area aware, never overlaps dock)
  const popoverAnchorClass: Record<DockPosition, string> = {
    top: 'top-[calc(env(safe-area-inset-top,0px)+72px)] left-1/2 -translate-x-1/2',
    bottom: 'bottom-[calc(env(safe-area-inset-bottom,0px)+72px)] left-1/2 -translate-x-1/2',
    left: 'left-[calc(env(safe-area-inset-left,0px)+72px)] top-1/2 -translate-y-1/2',
    right: 'right-[calc(env(safe-area-inset-right,0px)+72px)] top-1/2 -translate-y-1/2',
  };

  const CollapseIcon =
    dockPosition === 'top'
      ? ChevronUp
      : dockPosition === 'bottom'
        ? ChevronDown
        : dockPosition === 'left'
          ? ChevronLeft
          : ChevronRight;

  const dividerClass = isVertical
    ? 'w-7 h-px bg-zinc-200/90 my-0.5 shrink-0'
    : isTouchDevice
      ? 'w-px h-5 sm:h-6 bg-zinc-200/90 mx-0 sm:mx-0.5 shrink-0'
      : 'w-px h-6 bg-zinc-200/90 mx-0.5 shrink-0';

  const eyedropperTooltip = shortcutHints.tools.eyedropper
    ? `スポイト (${shortcutHints.tools.eyedropper} でカーソル下を即取得)`
    : 'スポイト';

  const hasVisiblePopover = !isActivelyDrawing && activePopover !== null;

  return (
    <>
      {/* Transparent Outside-Click Dismiss Backdrop (prevents accidental canvas draw/fill/zoom on dismiss) */}
      {hasVisiblePopover && (
        <div
          aria-hidden="true"
          data-ui-overlay="true"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onSetActivePopover(null);
          }}
          onWheel={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            onSetActivePopover(null);
          }}
          className="fixed inset-0 z-[31] bg-transparent"
        />
      )}

      {/* Single Contextual Popover (At Most 1 Open Adjacent to Active Edge) */}
      {hasVisiblePopover && (
        <div
          data-ui-overlay="true"
          onPointerDown={(e) => e.stopPropagation()}
          onWheel={(e) => e.stopPropagation()}
          className={`fixed z-[32] ${popoverAnchorClass[dockPosition]}`}
        >
          {/* 1a) Move / Layer Move / Auto-Select Layer Slot Popover */}
          {activePopover === 'tool' && isMoveTool && (
            <div className="w-[min(308px,calc(100vw-24px))] max-h-[calc(100dvh-112px)] flex flex-col overflow-hidden rounded-2xl bg-white/96 backdrop-blur-md border border-zinc-200/90 shadow-xl shadow-zinc-900/10 text-zinc-900">
              <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-2.5 border-b border-zinc-100 bg-white/96">
                <span className="text-xs font-semibold text-zinc-900">
                  移動・自動選択ツール
                </span>
                <button
                  type="button"
                  onClick={() => onSetActivePopover(null)}
                  aria-label="閉じる"
                  className="w-7 h-7 flex items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="p-3 space-y-2.5 overflow-y-auto">
                <div className="grid grid-cols-1 gap-1.5">
                  {(
                    [
                      {
                        id: 'hand' as MoveSlotTool,
                        label: 'キャンバス移動',
                        desc: '表示位置をパン移動（描画データは変更しません）',
                        icon: Hand,
                        hint: shortcutHints.tools.hand,
                      },
                      {
                        id: 'moveLayer' as MoveSlotTool,
                        label: 'レイヤー移動',
                        desc: '選択レイヤー／複数／フォルダ配下を移動（Shift軸固定・矢印1px/10px）',
                        icon: Move,
                        hint: shortcutHints.tools.moveLayer,
                      },
                      {
                        id: 'autoSelectLayer' as MoveSlotTool,
                        label: 'レイヤー自動選択',
                        desc: 'タッチ位置の可視レイヤーを自動アクティブ化（細線4px近傍対応）',
                        icon: MousePointerClick,
                        hint: shortcutHints.tools.autoSelectLayer,
                      },
                    ] as const
                  ).map((item) => {
                    const Icon = item.icon;
                    const active = activeTool === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onSelectTool(item.id, true)}
                        className={`w-full text-left px-3 py-2.5 rounded-xl border transition-colors flex items-start gap-2.5 ${
                          active
                            ? 'bg-zinc-900 text-white border-zinc-900 shadow-xs'
                            : 'bg-white text-zinc-800 border-zinc-200 hover:bg-zinc-50 hover:border-zinc-300'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0 mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold">
                              {item.label}
                            </span>
                            {item.hint && (
                              <span
                                className={`font-mono text-[10px] px-1.5 py-0.5 rounded ${
                                  active
                                    ? 'bg-white/15 text-zinc-200'
                                    : 'bg-zinc-100 text-zinc-500'
                                }`}
                              >
                                {item.hint}
                              </span>
                            )}
                          </div>
                          <p
                            className={`text-[10.5px] mt-0.5 leading-snug ${
                              active ? 'text-zinc-300' : 'text-zinc-500'
                            }`}
                          >
                            {item.desc}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Options for Layer Move & Auto-Select */}
                {(activeTool === 'moveLayer' ||
                  activeTool === 'autoSelectLayer') &&
                  onUpdateMoveLayerSettings && (
                    <div className="pt-2 border-t border-zinc-100 space-y-1.5">
                      <div className="text-[11px] font-semibold text-zinc-500">
                        選択・移動オプション
                      </div>
                      {activeTool === 'moveLayer' && (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateMoveLayerSettings({
                              autoSelectOnTouch:
                                !moveLayerSettings.autoSelectOnTouch,
                            })
                          }
                          aria-pressed={moveLayerSettings.autoSelectOnTouch}
                          className={`w-full min-h-[36px] px-3 py-1.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors ${
                            moveLayerSettings.autoSelectOnTouch
                              ? 'bg-sky-50 border-sky-300 text-sky-900'
                              : 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-[11.5px] font-medium">
                              タッチで自動選択
                            </div>
                            <div className="text-[10px] text-zinc-500 leading-tight">
                              ドラッグ開始位置の可視レイヤーを選んで移動
                            </div>
                          </div>
                          <span
                            className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                              moveLayerSettings.autoSelectOnTouch
                                ? 'bg-sky-600 border-sky-600 text-white'
                                : 'border-zinc-300 bg-white'
                            }`}
                          >
                            {moveLayerSettings.autoSelectOnTouch && (
                              <Check className="w-3 h-3" />
                            )}
                          </span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          onUpdateMoveLayerSettings({
                            selectParentFolder:
                              !moveLayerSettings.selectParentFolder,
                          })
                        }
                        aria-pressed={moveLayerSettings.selectParentFolder}
                        className={`w-full min-h-[36px] px-3 py-1.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors ${
                          moveLayerSettings.selectParentFolder
                            ? 'bg-sky-50 border-sky-300 text-sky-900'
                            : 'bg-white border-zinc-200 text-zinc-700 hover:bg-zinc-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-[11.5px] font-medium">
                            親フォルダごと選択
                          </div>
                          <div className="text-[10px] text-zinc-500 leading-tight">
                            フォルダ内の線に触れたとき親フォルダを選択
                          </div>
                        </div>
                        <span
                          className={`w-4 h-4 rounded flex items-center justify-center shrink-0 border ${
                            moveLayerSettings.selectParentFolder
                              ? 'bg-sky-600 border-sky-600 text-white'
                              : 'border-zinc-300 bg-white'
                          }`}
                        >
                          {moveLayerSettings.selectParentFolder && (
                            <Check className="w-3 h-3" />
                          )}
                        </span>
                      </button>
                    </div>
                  )}
              </div>
            </div>
          )}

          {/* 1) Unified Brush / Color / Fill / Eraser / Eyedropper Settings */}
          {activePopover === 'tool' && !isMoveTool && (
            <div className="w-[min(316px,calc(100vw-24px))] max-h-[calc(100dvh-112px)] flex flex-col overflow-hidden rounded-2xl bg-white/96 backdrop-blur-md border border-zinc-200/90 shadow-xl shadow-zinc-900/10 text-zinc-900">
              <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-2.5 border-b border-zinc-100 bg-white/96">
                <span className="text-xs font-semibold text-zinc-900 truncate">
                  {activeCustomBrush
                    ? isEraser
                      ? `消しゴム（カスタム: ${activeCustomBrush.name}）`
                      : `画材・カラー（カスタム: ${activeCustomBrush.name}）`
                    : isCustomCreativeActive
                      ? 'カスタムブラシ'
                      : isCustomEraserActive
                        ? 'カスタム消しゴム'
                        : isEraser
                          ? '消しゴムの設定'
                          : isEyedropper
                            ? 'スポイトの設定'
                            : `画材・カラー（${activeCreativeMeta.label}）`}
                </span>
                <div className="flex items-center gap-1 shrink-0 -mr-1.5">
                  {onResetCurrentTool &&
                    !activeCustomBrush &&
                    !isCustomCreativeActive &&
                    !isCustomEraserActive && (
                      <button
                        type="button"
                        onClick={onResetCurrentTool}
                        title="このツールの設定を初期値に戻す（描画色は維持）"
                        className="min-h-[30px] px-2 flex items-center gap-1 rounded-lg border border-zinc-200 bg-zinc-50 text-[11px] font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 transition-colors"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>初期値</span>
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={() => onSetActivePopover(null)}
                    aria-label="設定を閉じる"
                    className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 transition-colors shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pt-3 pb-4 space-y-3.5">
                {/* 8-Slot Creative Tool Grid (7 Standard Tools + 8th Custom Brush Slot) */}
                {creativeIsActive && (
                  <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-zinc-100">
                    {CREATIVE_TOOLS.map((tool) => {
                      const Icon = tool.icon;
                      const active =
                        !isCustomCreativeActive && activeTool === tool.id;
                      const hint = shortcutHints.tools[tool.id];
                      return (
                        <button
                          key={tool.id}
                          type="button"
                          onClick={() => {
                            setCustomCreativeEmptyView(false);
                            onSelectTool(tool.id, true);
                          }}
                          title={hint ? `${tool.label} (${hint})` : tool.label}
                          aria-pressed={active}
                          className={`min-h-[44px] flex flex-col items-center justify-center rounded-lg transition-colors ${
                            active
                              ? 'bg-zinc-900 text-white shadow-xs'
                              : 'text-zinc-600 hover:text-zinc-900 hover:bg-white/80'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                          <span className="text-[10px] leading-none mt-1 font-medium whitespace-nowrap">
                            {tool.label}
                          </span>
                        </button>
                      );
                    })}

                    {/* 8th Slot: Dedicated Custom Brush Button */}
                    <button
                      type="button"
                      onClick={() => {
                        if (creativeCustomBrushes.length > 0) {
                          setCustomCreativeEmptyView(false);
                          onSelectCustomCreativeSlot();
                        } else {
                          onSelectCustomCreativeSlot();
                          setCustomCreativeEmptyView(true);
                        }
                      }}
                      title={
                        creativeCustomBrushes.length > 0
                          ? `カスタムブラシ (${creativeCustomBrushes.length}件 · 前回のブラシを自動選択)`
                          : 'カスタムブラシ（作成・ファイル読込）'
                      }
                      aria-pressed={isCustomCreativeActive}
                      className={`min-h-[44px] flex flex-col items-center justify-center rounded-lg transition-colors ${
                        isCustomCreativeActive
                          ? 'bg-zinc-900 text-white shadow-xs'
                          : 'text-zinc-600 hover:text-zinc-900 hover:bg-white/80'
                      }`}
                    >
                      <CustomBrushToolIcon className="w-4 h-4" />
                      <span className="text-[10px] leading-none mt-1 font-medium whitespace-nowrap">
                        カスタム
                      </span>
                    </button>
                  </div>
                )}

                {/* Eraser Popover: Clean 2-Segment Standard / Custom Switcher */}
                {isEraser && (
                  <div
                    role="group"
                    aria-label="消しゴムの切替"
                    className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-zinc-100"
                  >
                    <button
                      type="button"
                      aria-pressed={!isCustomEraserActive}
                      onClick={() => {
                        setCustomEraserEmptyView(false);
                        onSelectTool('eraser', true);
                      }}
                      className={`min-h-[40px] px-2.5 flex items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        !isCustomEraserActive
                          ? 'bg-zinc-900 text-white shadow-xs'
                          : 'text-zinc-600 hover:text-zinc-900 hover:bg-white/80'
                      }`}
                    >
                      <Eraser className="w-3.5 h-3.5 shrink-0" />
                      <span>標準</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={isCustomEraserActive}
                      onClick={() => {
                        if (eraserCustomBrushes.length > 0) {
                          setCustomEraserEmptyView(false);
                          onSelectCustomEraserTab();
                        } else {
                          setCustomEraserEmptyView(true);
                        }
                      }}
                      className={`min-h-[40px] px-2.5 flex items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                        isCustomEraserActive
                          ? 'bg-zinc-900 text-white shadow-xs'
                          : 'text-zinc-600 hover:text-zinc-900 hover:bg-white/80'
                      }`}
                    >
                      <CustomBrushToolIcon className="w-3.5 h-3.5 shrink-0" />
                      <span>カスタム</span>
                      {eraserCustomBrushes.length > 0 && (
                        <span className="font-mono tabular-nums text-[11px] opacity-75">
                          ({eraserCustomBrushes.length})
                        </span>
                      )}
                    </button>
                  </div>
                )}

                {/* Dedicated Custom Brush / Custom Eraser Panel (Only rendered inside Custom view) */}
                {(isCustomCreativeActive || isCustomEraserActive) && (
                  <div className="pt-2.5 border-t border-zinc-100 space-y-2.5">
                    {domainCustomBrushes.length === 0 ? (
                      <div className="rounded-xl bg-zinc-50 border border-zinc-200/80 p-3.5 space-y-3 text-center">
                        <div className="space-y-1">
                          <p className="text-xs font-semibold text-zinc-900">
                            {isEraser
                              ? 'カスタム消しゴムはまだありません'
                              : 'カスタムブラシはまだありません'}
                          </p>
                          <p className="text-[11px] text-zinc-500 leading-relaxed">
                            {isEraser
                              ? '好みの質感やスタンプ形状の消しゴムを作成・読込できます。'
                              : '自作のブラシ設定や外部ブラシファイル（.abr / .sut / .brush）を追加して使えます。'}
                          </p>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenBrushStudio('editor')}
                            className="min-h-[40px] px-3 rounded-xl bg-zinc-900 text-white text-xs font-medium hover:bg-zinc-800 transition-colors flex items-center justify-center gap-1 whitespace-nowrap"
                          >
                            <Plus className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {isEraser ? '消しゴムを作成' : 'ブラシを作成'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenBrushStudio('import')}
                            className="min-h-[40px] px-3 rounded-xl bg-white border border-zinc-200 text-zinc-700 text-xs font-medium hover:bg-zinc-100 hover:text-zinc-900 transition-colors flex items-center justify-center whitespace-nowrap"
                          >
                            ファイル読込
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-zinc-500 whitespace-nowrap">
                            {isEraser ? 'カスタム消しゴム' : 'カスタムブラシ'}
                            <span className="ml-1 font-mono tabular-nums text-zinc-400">
                              ({domainCustomBrushes.length})
                            </span>
                          </span>
                          <div className="flex items-center gap-1">
                            {domainCustomBrushes.length >= 2 && (
                              <button
                                type="button"
                                onClick={() => onOpenBrushStudio('organize')}
                                className="min-h-[30px] px-2 rounded-lg text-[11px] font-medium text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100 transition-colors whitespace-nowrap"
                              >
                                一括整理
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onOpenBrushStudio('editor')}
                              className="min-h-[30px] px-2 rounded-lg text-[11px] font-medium text-zinc-700 hover:text-zinc-900 hover:bg-zinc-100 transition-colors flex items-center gap-1 whitespace-nowrap"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>追加・管理</span>
                            </button>
                          </div>
                        </div>

                        {/* Horizontal Folder Tabs (only rendered when folders contain brushes in this domain) */}
                        {dockRelevantFolders.length > 0 && (
                          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
                            <button
                              type="button"
                              aria-pressed={effectiveDockFolderId === 'all'}
                              onClick={() => onSelectDockFolder('all')}
                              className={`min-h-[36px] px-2.5 rounded-lg text-[11px] font-medium transition-colors flex items-center gap-1 whitespace-nowrap shrink-0 ${
                                effectiveDockFolderId === 'all'
                                  ? 'bg-zinc-900 text-white'
                                  : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900'
                              }`}
                            >
                              <span>すべて</span>
                              <span className="font-mono tabular-nums opacity-75">
                                {domainCustomBrushes.length}
                              </span>
                            </button>

                            {dockRelevantFolders.map((folder) => {
                              const count = domainCustomBrushes.filter(
                                (b) => b.folderId === folder.id
                              ).length;
                              const isTabActive =
                                effectiveDockFolderId === folder.id;
                              return (
                                <button
                                  key={folder.id}
                                  type="button"
                                  aria-pressed={isTabActive}
                                  onClick={() => onSelectDockFolder(folder.id)}
                                  className={`min-h-[36px] max-w-[136px] px-2.5 rounded-lg text-[11px] font-medium transition-colors flex items-center gap-1 whitespace-nowrap shrink-0 ${
                                    isTabActive
                                      ? 'bg-zinc-900 text-white'
                                      : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900'
                                  }`}
                                >
                                  <span className="truncate">{folder.name}</span>
                                  <span className="font-mono tabular-nums opacity-75 shrink-0">
                                    {count}
                                  </span>
                                </button>
                              );
                            })}

                            {dockUncategorizedCount > 0 && (
                              <button
                                type="button"
                                aria-pressed={
                                  effectiveDockFolderId === 'uncategorized'
                                }
                                onClick={() =>
                                  onSelectDockFolder('uncategorized')
                                }
                                className={`min-h-[36px] px-2.5 rounded-lg text-[11px] font-medium transition-colors flex items-center gap-1 whitespace-nowrap shrink-0 ${
                                  effectiveDockFolderId === 'uncategorized'
                                    ? 'bg-zinc-900 text-white'
                                    : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900'
                                }`}
                              >
                                <span>未分類</span>
                                <span className="font-mono tabular-nums opacity-75">
                                  {dockUncategorizedCount}
                                </span>
                              </button>
                            )}
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-1.5 max-h-40 overflow-y-auto pr-0.5">
                          {filteredDomainCustomBrushes.map((cb) => {
                            const isSelected = activeCustomBrushId === cb.id;
                            return (
                              <button
                                key={cb.id}
                                type="button"
                                aria-pressed={isSelected}
                                onClick={() => onSelectCustomBrush(cb.id)}
                                className={`min-h-[48px] p-1.5 rounded-xl border text-left transition-colors flex flex-col justify-between ${
                                  isSelected
                                    ? 'border-zinc-900 bg-zinc-900 text-white'
                                    : 'border-zinc-200 bg-zinc-50/70 text-zinc-800 hover:bg-zinc-100/80'
                                }`}
                              >
                                <span className="text-[10px] font-medium truncate w-full leading-tight">
                                  {cb.name}
                                </span>
                                {cb.previewDataUrl && (
                                  <span
                                    className={`mt-1 h-4 w-full rounded flex items-center justify-center overflow-hidden ${
                                      isSelected ? 'bg-white/95' : 'bg-white'
                                    }`}
                                  >
                                    <img
                                      src={cb.previewDataUrl}
                                      alt=""
                                      className="h-3.5 w-full object-contain"
                                    />
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>

                        {activeCustomBrush && (
                          <div className="flex items-center justify-between gap-2 pt-1 text-[11px] text-zinc-500">
                            <span className="truncate">
                              {CUSTOM_BRUSH_ENGINE_META.find(
                                (m) => m.id === activeCustomBrush.engineKind
                              )?.label ?? activeCustomBrush.engineKind}
                              {activeCustomUsesStamp && (
                                <>
                                  {' · '}
                                  <span className="font-mono tabular-nums">
                                    間隔{' '}
                                    {Math.round(
                                      activeCustomBrush.stamp.spacing * 100
                                    )}
                                    %
                                  </span>
                                </>
                              )}
                            </span>
                            <button
                              type="button"
                              onClick={() => onOpenBrushStudio('editor')}
                              className="text-[11px] font-medium text-blue-600 hover:underline whitespace-nowrap shrink-0"
                            >
                              詳細調整
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}

                {activeTool === 'pen' &&
                  !activeCustomUsesStamp &&
                  !isCustomEmptyView && (
                  <div>
                    <span className="block text-[11px] font-medium text-zinc-500 mb-1.5">
                      ペン種別
                    </span>
                    <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-100">
                      {PEN_VARIANTS.map((v) => {
                        const Icon = v.icon;
                        const active = brushSettings.penVariant === v.id;
                        return (
                          <button
                            key={v.id}
                            type="button"
                            onClick={() =>
                              onUpdateBrushSettings({penVariant: v.id})
                            }
                            className={`min-h-[36px] flex items-center justify-center gap-1.5 rounded-lg text-xs font-medium transition-colors ${
                              active
                                ? 'bg-white text-zinc-900 shadow-xs'
                                : 'text-zinc-600 hover:text-zinc-900'
                            }`}
                          >
                            <Icon className="w-3.5 h-3.5" />
                            <span>{v.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {brushSettings.penVariant === 'pencil' && (
                      <div className="mt-3 pt-3 border-t border-zinc-100 space-y-3">
                        {/* Pencil Hardness Presets (2H - 6B) */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-zinc-600 font-medium">
                              芯の硬さ（濃淡）
                            </span>
                            <span className="font-mono tabular-nums text-[11px] font-medium text-zinc-900">
                              {
                                PENCIL_HARDNESS_SPECS[
                                  brushSettings.pencilHardness
                                ].label
                              }
                            </span>
                          </div>
                          <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-zinc-100">
                            {PENCIL_HARDNESS_ORDER.map((h) => {
                              const active = brushSettings.pencilHardness === h;
                              return (
                                <button
                                  key={h}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() =>
                                    onUpdateBrushSettings({pencilHardness: h})
                                  }
                                  className={`min-h-[38px] flex items-center justify-center rounded-lg font-mono text-xs font-semibold transition-colors whitespace-nowrap ${
                                    active
                                      ? 'bg-zinc-900 text-white shadow-xs'
                                      : 'text-zinc-600 hover:text-zinc-900 hover:bg-white/75'
                                  }`}
                                >
                                  {h}
                                </button>
                              );
                            })}
                          </div>
                          <p className="text-[11px] text-zinc-500 leading-relaxed">
                            {
                              PENCIL_HARDNESS_SPECS[
                                brushSettings.pencilHardness
                              ].desc
                            }
                          </p>
                        </div>

                        {/* Paper Grain Strength */}
                        <div>
                          <div className="flex items-center justify-between text-xs mb-1.5">
                            <span className="text-zinc-600 font-medium">
                              紙目の強さ
                            </span>
                            <span className="font-mono tabular-nums text-zinc-900 font-medium">
                              {Math.round(brushSettings.pencilGrain * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={5}
                            value={Math.round(brushSettings.pencilGrain * 100)}
                            onChange={(e) =>
                              onUpdateBrushSettings({
                                pencilGrain: Number(e.target.value) / 100,
                              })
                            }
                            className="studio-slider w-full"
                            aria-label="紙目の強さ"
                          />
                        </div>

                        {/* Stylus Tilt Side-Shading Toggle */}
                        <div className="space-y-1">
                          <div className="flex items-center justify-between">
                            <span className="text-xs text-zinc-700 font-medium">
                              傾きシェーディング
                            </span>
                            <button
                              type="button"
                              role="switch"
                              aria-label="傾きシェーディング"
                              aria-checked={brushSettings.pencilTiltEnabled}
                              onClick={() =>
                                onUpdateBrushSettings({
                                  pencilTiltEnabled:
                                    !brushSettings.pencilTiltEnabled,
                                })
                              }
                              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                                brushSettings.pencilTiltEnabled
                                  ? 'bg-zinc-900'
                                  : 'bg-zinc-200'
                              }`}
                            >
                              <span
                                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                                  brushSettings.pencilTiltEnabled
                                    ? 'translate-x-6'
                                    : 'translate-x-1'
                                }`}
                              />
                            </button>
                          </div>
                          <p className="text-[11px] text-zinc-400 leading-relaxed">
                            ペンを寝かせると芯の腹で広い面塗りができます
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {activeTool === 'spray' &&
                  !activeCustomUsesStamp &&
                  !isCustomEmptyView && (
                  <div className="space-y-3">
                    <div>
                      <span className="block text-[11px] font-medium text-zinc-500 mb-1.5">
                        エアブラシモード
                      </span>
                      <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-100">
                        {AIRBRUSH_MODES.map((m) => {
                          const active = brushSettings.airbrushMode === m.id;
                          return (
                            <button
                              key={m.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                onUpdateBrushSettings({airbrushMode: m.id})
                              }
                              className={`min-h-[38px] flex items-center justify-center rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                                active
                                  ? 'bg-white text-zinc-900 shadow-xs'
                                  : 'text-zinc-600 hover:text-zinc-900'
                              }`}
                            >
                              {m.label}
                            </button>
                          );
                        })}
                      </div>
                      <p className="mt-1.5 text-[11px] text-zinc-500 leading-relaxed">
                        {
                          AIRBRUSH_MODES.find(
                            (m) => m.id === brushSettings.airbrushMode
                          )?.desc
                        }
                      </p>
                    </div>

                    {/* Arbitrary Hardness Slider + Live Radial Tip Preview */}
                    <div className="pt-2.5 border-t border-zinc-100 space-y-3">
                      <div>
                        <div className="flex items-center justify-between text-xs mb-1.5">
                          <span className="text-zinc-600 font-medium">硬さ</span>
                          <div className="flex items-center gap-2">
                            <span
                              aria-hidden="true"
                              className="inline-block w-[22px] h-[22px] rounded-full border border-zinc-200 bg-zinc-50 shrink-0"
                              style={{
                                backgroundImage: `radial-gradient(circle, ${
                                  isAirbrushBlur ? '#27272a' : brushSettings.color
                                } ${Math.round(
                                  brushSettings.airbrushHardness * 84
                                )}%, transparent 100%)`,
                              }}
                            />
                            <span className="font-mono tabular-nums text-zinc-900 font-medium">
                              {Math.round(brushSettings.airbrushHardness * 100)}%
                            </span>
                          </div>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={100}
                          step={1}
                          value={Math.round(brushSettings.airbrushHardness * 100)}
                          onChange={(e) =>
                            onUpdateBrushSettings({
                              airbrushHardness: Number(e.target.value) / 100,
                            })
                          }
                          className="studio-slider w-full"
                          aria-label="エアブラシの硬さ"
                        />
                        <div className="grid grid-cols-4 gap-1 mt-2">
                          {AIRBRUSH_HARDNESS_PRESETS.map((preset) => {
                            const active =
                              Math.abs(
                                brushSettings.airbrushHardness - preset.value
                              ) <= 0.03;
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                onClick={() =>
                                  onUpdateBrushSettings({
                                    airbrushHardness: preset.value,
                                  })
                                }
                                title={`${preset.label}（硬さ ${Math.round(
                                  preset.value * 100
                                )}%）`}
                                className={`min-h-[30px] px-1 rounded-lg text-[10px] font-medium border transition-colors whitespace-nowrap ${
                                  active
                                    ? 'bg-zinc-900 text-white border-zinc-900'
                                    : 'bg-zinc-50 text-zinc-600 border-zinc-200/80 hover:bg-zinc-100 hover:text-zinc-900'
                                }`}
                              >
                                {preset.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {brushSettings.airbrushMode === 'paint' ? (
                        <div>
                          <div className="flex items-center justify-between text-xs mb-1.5">
                            <span className="text-zinc-600 font-medium">
                              粒子感（ノイズ）
                            </span>
                            <span className="font-mono tabular-nums text-zinc-900 font-medium">
                              {Math.round(brushSettings.airbrushGrain * 100) === 0
                                ? 'OFF'
                                : `${Math.round(brushSettings.airbrushGrain * 100)}%`}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={1}
                            value={Math.round(brushSettings.airbrushGrain * 100)}
                            onChange={(e) =>
                              onUpdateBrushSettings({
                                airbrushGrain: Number(e.target.value) / 100,
                              })
                            }
                            className="studio-slider w-full"
                            aria-label="エアブラシの粒子感"
                          />
                        </div>
                      ) : (
                        <div>
                          <div className="flex items-center justify-between text-xs mb-1.5">
                            <span className="text-zinc-600 font-medium">
                              ぼかし強さ
                            </span>
                            <span className="font-mono tabular-nums text-zinc-900 font-medium">
                              {Math.round(
                                brushSettings.airbrushBlurStrength * 100
                              )}
                              %
                            </span>
                          </div>
                          <input
                            type="range"
                            min={10}
                            max={100}
                            step={5}
                            value={Math.round(
                              brushSettings.airbrushBlurStrength * 100
                            )}
                            onChange={(e) =>
                              onUpdateBrushSettings({
                                airbrushBlurStrength:
                                  Number(e.target.value) / 100,
                              })
                            }
                            className="studio-slider w-full"
                            aria-label="ぼかしの強さ"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {activeTool === 'fill' && !isCustomCreativeActive && (
                  <div className="space-y-2.5">
                    <span className="block text-[11px] font-medium text-zinc-500">
                      塗りつぶしモード
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {FILL_MODES.map((m) => {
                        const Icon = m.icon;
                        const active = brushSettings.fillMode === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() =>
                              onUpdateBrushSettings({fillMode: m.id})
                            }
                            className={`min-h-[40px] flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left transition-colors ${
                              active
                                ? 'bg-zinc-900 text-white border-zinc-900'
                                : 'bg-zinc-50 text-zinc-700 border-zinc-200/80 hover:bg-zinc-100'
                            }`}
                          >
                            <Icon className="w-4 h-4 shrink-0" />
                            <span className="text-xs font-medium whitespace-nowrap">
                              {m.label}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[11px] text-zinc-500">
                      {
                        FILL_MODES.find((m) => m.id === brushSettings.fillMode)
                          ?.desc
                      }
                    </p>

                    {brushSettings.fillMode === 'bucket' && (
                      <div className="space-y-2.5 pt-1">
                        <div>
                          <div className="flex items-center justify-between text-xs mb-1">
                            <span className="text-zinc-600">色の許容値</span>
                            <span className="font-mono tabular-nums text-zinc-900">
                              {brushSettings.fillTolerance}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={90}
                            value={brushSettings.fillTolerance}
                            onChange={(e) =>
                              onUpdateBrushSettings({
                                fillTolerance: Number(e.target.value),
                              })
                            }
                            className="studio-slider w-full"
                            aria-label="色の許容値"
                          />
                        </div>

                        <div>
                          <div className="flex items-center justify-between text-xs mb-1">
                            <span className="text-zinc-600">隙間閉じ</span>
                            <span className="font-mono tabular-nums text-zinc-900">
                              {brushSettings.fillGapClose === 0
                                ? 'OFF'
                                : `${brushSettings.fillGapClose}px`}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={10}
                            step={1}
                            value={brushSettings.fillGapClose}
                            onChange={(e) =>
                              onUpdateBrushSettings({
                                fillGapClose: Number(e.target.value),
                              })
                            }
                            className="studio-slider w-full"
                            aria-label="隙間閉じ"
                          />
                        </div>

                        <div>
                          <div className="flex items-center justify-between text-xs mb-1">
                            <span className="text-zinc-600">領域拡張</span>
                            <span className="font-mono tabular-nums text-zinc-900">
                              {brushSettings.fillExpand > 0
                                ? `+${brushSettings.fillExpand}px`
                                : `${brushSettings.fillExpand}px`}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={-3}
                            max={5}
                            step={1}
                            value={brushSettings.fillExpand}
                            onChange={(e) =>
                              onUpdateBrushSettings({
                                fillExpand: Number(e.target.value),
                              })
                            }
                            className="studio-slider w-full"
                            aria-label="領域拡張"
                          />
                        </div>
                      </div>
                    )}

                    {brushSettings.fillMode === 'all' && (
                      <button
                        type="button"
                        onClick={() => {
                          onFillWholeViewport();
                          onSetActivePopover(null);
                        }}
                        className="w-full min-h-[40px] rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 transition-colors"
                      >
                        現在の表示範囲を今すぐ塗りつぶす
                      </button>
                    )}
                  </div>
                )}

                {isGradientTool && (
                  <GradientToolPanel
                    settings={gradientSettings}
                    foregroundColor={brushSettings.color}
                    hasActiveSelection={hasActiveSelection}
                    customPresets={customGradientPresets}
                    onUpdateSettings={onUpdateGradientSettings}
                    onSaveCustomPreset={onSaveCustomGradientPreset}
                    onDeleteCustomPreset={onDeleteCustomGradientPreset}
                  />
                )}

                {isSelectTool && !isCustomCreativeActive && (
                  <div className="space-y-3">
                    <div className="space-y-2">
                      <span className="block text-[11px] font-medium text-zinc-500">
                        選択範囲の形状
                      </span>
                      <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-zinc-100">
                        {SELECTION_SHAPES.map((shape) => {
                          const Icon = shape.icon;
                          const active =
                            brushSettings.selectionShape === shape.id;
                          return (
                            <button
                              key={shape.id}
                              type="button"
                              onClick={() =>
                                onUpdateBrushSettings({
                                  selectionShape: shape.id,
                                })
                              }
                              className={`min-h-[42px] flex flex-col items-center justify-center gap-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                                active
                                  ? 'bg-white text-zinc-900 shadow-xs'
                                  : 'text-zinc-600 hover:text-zinc-900'
                              }`}
                            >
                              <Icon className="w-4 h-4 shrink-0" />
                              <span>{shape.label}</span>
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-[11px] text-zinc-500 leading-relaxed">
                        {
                          SELECTION_SHAPES.find(
                            (s) => s.id === brushSettings.selectionShape
                          )?.desc
                        }
                      </p>
                    </div>

                    {/* Multi-Layer Reflection Scope */}
                    <div className="space-y-2 pt-2.5 border-t border-zinc-100">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-zinc-500">
                          反映先レイヤー
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-zinc-500">
                          {resolvedSelectionTargetLayerIds.length > 0
                            ? `有効 ${resolvedSelectionTargetLayerIds.length} / ${board.layers.length} 層`
                            : '編集対象なし'}
                        </span>
                      </div>

                      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-zinc-100">
                        {SELECTION_LAYER_SCOPES.map((opt) => {
                          const active = selectionLayerScope === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() => onChangeSelectionLayerScope(opt.id)}
                              className={`min-h-[38px] px-2 flex items-center justify-center rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                                active
                                  ? 'bg-white text-zinc-900 shadow-xs'
                                  : 'text-zinc-600 hover:text-zinc-900'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>

                      {selectionLayerScope === 'custom' && (
                        <div className="space-y-1 max-h-[220px] overflow-y-auto pr-0.5">
                          {[...board.layers].reverse().map((layer) => {
                            const editable = isLayerEditable(
                              layer,
                              board.layers
                            );
                            const checked =
                              editable &&
                              selectionCustomLayerIds.includes(layer.id);
                            const statusText = layer.isFolder
                              ? 'フォルダ'
                              : !isLayerEffectivelyVisible(layer, board.layers)
                                ? '非表示'
                                : isLayerEffectivelyLocked(layer, board.layers)
                                  ? 'ロック中'
                                  : null;
                            return (
                              <button
                                key={layer.id}
                                type="button"
                                disabled={!editable}
                                aria-pressed={checked}
                                onClick={() =>
                                  onToggleSelectionCustomLayer(layer.id)
                                }
                                className={`w-full min-h-[42px] px-2.5 flex items-center gap-2 rounded-xl text-left transition-colors ${
                                  !editable
                                    ? 'opacity-45 cursor-not-allowed bg-zinc-50 text-zinc-500'
                                    : checked
                                      ? 'bg-zinc-900 text-white'
                                      : 'bg-zinc-50 text-zinc-800 hover:bg-zinc-100'
                                }`}
                              >
                                <span
                                  className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                                    !editable
                                      ? 'border-zinc-300 bg-zinc-100'
                                      : checked
                                        ? 'border-white bg-white text-zinc-900'
                                        : 'border-zinc-300 bg-white'
                                  }`}
                                >
                                  {checked && <Check className="w-3 h-3" />}
                                  {!editable && layer.locked && (
                                    <Lock className="w-2.5 h-2.5 text-zinc-500" />
                                  )}
                                </span>
                                <span className="text-[11px] font-mono tabular-nums opacity-70 shrink-0">
                                  {layer.index}
                                </span>
                                <span className="flex-1 text-xs font-medium truncate">
                                  {layer.name}
                                </span>
                                {statusText && (
                                  <span className="text-[10px] text-zinc-500 shrink-0 whitespace-nowrap">
                                    {statusText}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      )}

                      <p className="text-[11px] text-zinc-400 leading-relaxed">
                        移動・変形・反転・複製・消去を対象レイヤーへ一括反映します（塗り・ブラシは現在レイヤーのみ、非表示/ロックは自動保護）。
                      </p>
                    </div>
                  </div>
                )}

                {isEyedropper && (
                  <div className="space-y-2.5">
                    <span className="block text-[11px] font-medium text-zinc-500">
                      色の吸い取り対象
                    </span>
                    <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-100">
                      {EYEDROPPER_SOURCES.map((src) => {
                        const active =
                          brushSettings.eyedropperSource === src.id;
                        return (
                          <button
                            key={src.id}
                            type="button"
                            onClick={() =>
                              onUpdateBrushSettings({eyedropperSource: src.id})
                            }
                            className={`min-h-[38px] px-2 flex items-center justify-center rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                              active
                                ? 'bg-white text-zinc-900 shadow-xs'
                                : 'text-zinc-600 hover:text-zinc-900'
                            }`}
                          >
                            {src.label}
                          </button>
                        );
                      })}
                    </div>
                    <p className="text-[11px] text-zinc-500 leading-relaxed">
                      {
                        EYEDROPPER_SOURCES.find(
                          (s) => s.id === brushSettings.eyedropperSource
                        )?.desc
                      }
                    </p>
                    <p className="text-[11px] text-zinc-400">
                      タップで色を取得すると直前の画材へ自動で戻ります。
                      {shortcutHints.tools.eyedropper && (
                        <>
                          {' '}
                          PCでは{' '}
                          <span className="font-mono text-zinc-600">
                            {shortcutHints.tools.eyedropper}
                          </span>{' '}
                          押下だけでカーソル下の色を即取得できます。
                        </>
                      )}
                    </p>
                  </div>
                )}

                {showBrushSize && (
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="text-zinc-600 font-medium">サイズ</span>
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-flex items-center justify-center w-7 h-7 shrink-0"
                          aria-hidden="true"
                        >
                          <span
                            className="inline-block rounded-full border border-zinc-300 transition-[width,height] duration-75"
                            style={{
                              width: `${brushSizeToPreviewDotPx(brushSettings.size, 26)}px`,
                              height: `${brushSizeToPreviewDotPx(brushSettings.size, 26)}px`,
                              ...(isAirbrushBlur
                                ? {
                                    backgroundImage:
                                      'radial-gradient(circle, rgba(39,39,42,0.55) 0%, rgba(39,39,42,0.08) 72%, transparent 100%)',
                                  }
                                : {
                                    backgroundColor: isEraser
                                      ? '#f4f4f5'
                                      : brushSettings.color,
                                  }),
                            }}
                          />
                        </span>
                        <span className="font-mono tabular-nums text-zinc-900 font-medium min-w-[44px] text-right">
                          {brushSettings.size}px
                        </span>
                      </div>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={BRUSH_SIZE_SLIDER_MAX}
                      step={1}
                      value={brushSizeToSliderPos(brushSettings.size)}
                      onPointerDown={() => onBrushSizePreviewChange?.(true)}
                      onPointerUp={() => onBrushSizePreviewChange?.(false)}
                      onPointerCancel={() => onBrushSizePreviewChange?.(false)}
                      onBlur={() => onBrushSizePreviewChange?.(false)}
                      onChange={(e) => {
                        const nextSize = sliderPosToBrushSize(
                          Number(e.target.value)
                        );
                        onUpdateBrushSettings({size: nextSize});
                        onBrushSizePreviewChange?.(true);
                      }}
                      className="studio-slider w-full"
                      aria-label="ブラシサイズ"
                      aria-valuemin={MIN_BRUSH_SIZE}
                      aria-valuemax={MAX_BRUSH_SIZE}
                      aria-valuenow={brushSettings.size}
                      aria-valuetext={`${brushSettings.size}px`}
                    />
                    <div className="mt-2 grid grid-cols-6 gap-1">
                      {BRUSH_QUICK_SIZE_PRESETS.map((presetPx) => {
                        const active = brushSettings.size === presetPx;
                        return (
                          <button
                            key={presetPx}
                            type="button"
                            onClick={() => {
                              onUpdateBrushSettings({size: presetPx});
                              onBrushSizePreviewChange?.('pulse');
                            }}
                            className={`h-6 rounded-md text-[10px] font-mono tabular-nums transition-colors ${
                              active
                                ? 'bg-zinc-900 text-white font-semibold'
                                : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200 hover:text-zinc-900'
                            }`}
                            title={`${presetPx}px に設定`}
                          >
                            {presetPx}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {showOpacity && (
                  <div>
                    <div className="flex items-center justify-between text-xs mb-1.5">
                      <span className="text-zinc-600 font-medium">
                        {activeTool === 'spray' && !activeCustomUsesStamp
                          ? isAirbrushBlur
                            ? '適用量'
                            : '濃さ（流量）'
                          : '不透明度'}
                      </span>
                      <span className="font-mono tabular-nums text-zinc-900 font-medium">
                        {Math.round(brushSettings.opacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={5}
                      max={100}
                      value={Math.round(brushSettings.opacity * 100)}
                      onChange={(e) =>
                        onUpdateBrushSettings({
                          opacity: Number(e.target.value) / 100,
                        })
                      }
                      className="studio-slider w-full"
                      aria-label="ツール不透明度"
                    />
                  </div>
                )}

                {activeTool === 'oil' && !isCustomEmptyView && (
                  <div className="space-y-3 pt-1 border-t border-zinc-100">
                    <div>
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="text-zinc-600 font-medium">混色</span>
                        <span className="font-mono tabular-nums text-zinc-900 font-medium">
                          {Math.round(brushSettings.oilMix * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={Math.round(brushSettings.oilMix * 100)}
                        onChange={(e) =>
                          onUpdateBrushSettings({
                            oilMix: Number(e.target.value) / 100,
                          })
                        }
                        className="studio-slider w-full"
                        aria-label="油彩の混色量"
                      />
                    </div>

                    <div>
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="text-zinc-600 font-medium">
                          絵具の伸び
                        </span>
                        <span className="font-mono tabular-nums text-zinc-900 font-medium">
                          {Math.round(brushSettings.oilLoad * 100)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={100}
                        value={Math.round(brushSettings.oilLoad * 100)}
                        onChange={(e) =>
                          onUpdateBrushSettings({
                            oilLoad: Number(e.target.value) / 100,
                          })
                        }
                        className="studio-slider w-full"
                        aria-label="油彩の絵具の伸び"
                      />
                    </div>
                  </div>
                )}

                {showBrushSize && (
                  <div className="space-y-3 pt-2 border-t border-zinc-100">
                    {/* Velocity-Adaptive Stabilizer */}
                    <div>
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="text-zinc-600 font-medium">
                          手ぶれ補正
                        </span>
                        <span className="font-mono tabular-nums text-zinc-900 font-medium">
                          {brushSettings.smoothing === 0
                            ? 'OFF'
                            : `${brushSettings.smoothing}%`}
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        value={brushSettings.smoothing}
                        onChange={(e) =>
                          onUpdateBrushSettings({
                            smoothing: Number(e.target.value),
                          })
                        }
                        className="studio-slider w-full"
                        aria-label="手ぶれ補正"
                      />
                    </div>

                    {/* Start & End Taper (入り抜き) */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-zinc-700 font-medium">
                          入り抜き（テーパー）
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={brushSettings.taperEnabled}
                          onClick={() =>
                            onUpdateBrushSettings({
                              taperEnabled: !brushSettings.taperEnabled,
                            })
                          }
                          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                            brushSettings.taperEnabled
                              ? 'bg-zinc-900'
                              : 'bg-zinc-200'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                              brushSettings.taperEnabled
                                ? 'translate-x-6'
                                : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>
                      {brushSettings.taperEnabled && (
                        <div>
                          <div className="flex items-center justify-between text-[11px] mb-1">
                            <span className="text-zinc-500">入り抜きの強さ</span>
                            <span className="font-mono tabular-nums text-zinc-800">
                              {Math.round(brushSettings.taperStrength * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={10}
                            max={100}
                            step={5}
                            value={Math.round(brushSettings.taperStrength * 100)}
                            onChange={(e) =>
                              onUpdateBrushSettings({
                                taperStrength: Number(e.target.value) / 100,
                              })
                            }
                            className="studio-slider w-full"
                            aria-label="入り抜きの強さ"
                          />
                        </div>
                      )}
                    </div>

                    {/* Pressure Dynamics & Shared Curve Launcher */}
                    <div className="space-y-2.5 pt-2 border-t border-zinc-100">
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-zinc-700 font-medium">
                          スタイラス筆圧感知
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={brushSettings.pressureEnabled}
                          onClick={() =>
                            onUpdateBrushSettings({
                              pressureEnabled: !brushSettings.pressureEnabled,
                            })
                          }
                          className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                            brushSettings.pressureEnabled
                              ? 'bg-zinc-900'
                              : 'bg-zinc-200'
                          }`}
                        >
                          <span
                            className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                              brushSettings.pressureEnabled
                                ? 'translate-x-6'
                                : 'translate-x-1'
                            }`}
                          />
                        </button>
                      </div>

                      {brushSettings.pressureEnabled && (
                        <div className="space-y-2.5">
                          {/* Pressure -> Size */}
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <span className="text-[11px] font-medium text-zinc-600">
                                太さに反映
                              </span>
                              <div className="flex items-center gap-2">
                                {brushSettings.pressureSizeEnabled && (
                                  <span className="text-[11px] font-mono tabular-nums text-zinc-500">
                                    最小{' '}
                                    {Math.round(
                                      brushSettings.pressureMinSize * 100
                                    )}
                                    %
                                  </span>
                                )}
                                <button
                                  type="button"
                                  role="switch"
                                  aria-label="筆圧を太さに反映"
                                  aria-checked={
                                    brushSettings.pressureSizeEnabled
                                  }
                                  onClick={() =>
                                    onUpdateBrushSettings({
                                      pressureSizeEnabled:
                                        !brushSettings.pressureSizeEnabled,
                                    })
                                  }
                                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                                    brushSettings.pressureSizeEnabled
                                      ? 'bg-zinc-900'
                                      : 'bg-zinc-200'
                                  }`}
                                >
                                  <span
                                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                                      brushSettings.pressureSizeEnabled
                                        ? 'translate-x-4.5'
                                        : 'translate-x-0.5'
                                    }`}
                                  />
                                </button>
                              </div>
                            </div>
                            {brushSettings.pressureSizeEnabled && (
                              <input
                                type="range"
                                min={5}
                                max={95}
                                step={5}
                                value={Math.round(
                                  brushSettings.pressureMinSize * 100
                                )}
                                onChange={(e) =>
                                  onUpdateBrushSettings({
                                    pressureMinSize:
                                      Number(e.target.value) / 100,
                                  })
                                }
                                className="studio-slider w-full"
                                aria-label="筆圧時の最小サイズ"
                              />
                            )}
                          </div>

                          {/* Pressure -> Opacity (applicable to pen, watercolor, spray, eraser) */}
                          {activeTool !== 'oil' && (
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between">
                                <span className="text-[11px] font-medium text-zinc-600">
                                  濃さ（不透明度）に反映
                                </span>
                                <div className="flex items-center gap-2">
                                  {brushSettings.pressureOpacityEnabled && (
                                    <span className="text-[11px] font-mono tabular-nums text-zinc-500">
                                      最小{' '}
                                      {Math.round(
                                        brushSettings.pressureMinOpacity * 100
                                      )}
                                      %
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    role="switch"
                                    aria-label="筆圧を濃さに反映"
                                    aria-checked={
                                      brushSettings.pressureOpacityEnabled
                                    }
                                    onClick={() =>
                                      onUpdateBrushSettings({
                                        pressureOpacityEnabled:
                                          !brushSettings.pressureOpacityEnabled,
                                      })
                                    }
                                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                                      brushSettings.pressureOpacityEnabled
                                        ? 'bg-zinc-900'
                                        : 'bg-zinc-200'
                                    }`}
                                  >
                                    <span
                                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                                        brushSettings.pressureOpacityEnabled
                                          ? 'translate-x-4.5'
                                          : 'translate-x-0.5'
                                      }`}
                                    />
                                  </button>
                                </div>
                              </div>
                              {brushSettings.pressureOpacityEnabled && (
                                <input
                                  type="range"
                                  min={2}
                                  max={95}
                                  step={1}
                                  value={Math.round(
                                    brushSettings.pressureMinOpacity * 100
                                  )}
                                  onChange={(e) =>
                                    onUpdateBrushSettings({
                                      pressureMinOpacity:
                                        Number(e.target.value) / 100,
                                    })
                                  }
                                  className="studio-slider w-full"
                                  aria-label="筆圧時の最小濃さ"
                                />
                              )}
                            </div>
                          )}

                          {/* Global Shared Pressure Curve Editor Launcher with Mini Live Curve */}
                          <button
                            type="button"
                            onClick={() => {
                              onSetActivePopover(null);
                              onOpenPressureCurveModal();
                            }}
                            className="w-full min-h-[42px] flex items-center justify-between gap-2.5 px-3 py-2 rounded-xl border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 text-left transition-colors"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <svg
                                viewBox="0 0 32 24"
                                className="w-8 h-6 shrink-0 rounded bg-white border border-zinc-200"
                                aria-hidden="true"
                              >
                                <line
                                  x1="3"
                                  y1="21"
                                  x2="29"
                                  y2="3"
                                  stroke="#E4E4E7"
                                  strokeWidth="1"
                                  strokeDasharray="2 2"
                                />
                                <path
                                  d={buildPressureCurveSvgPath(
                                    globalPressure.points,
                                    (x, y) => ({
                                      sx: 3 + x * 26,
                                      sy: 21 - y * 18,
                                    }),
                                    24
                                  )}
                                  fill="none"
                                  stroke="#18181B"
                                  strokeWidth="1.8"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                />
                              </svg>
                              <div className="min-w-0">
                                <div className="text-xs font-medium text-zinc-900 whitespace-nowrap">
                                  筆圧カーブを調整
                                </div>
                                <div className="text-[10px] text-zinc-500 truncate">
                                  全ツール共通 ·{' '}
                                  {globalPressure.preset === 'custom'
                                    ? `カスタム (${globalPressure.points.length}点)`
                                    : PRESSURE_CURVE_PRESETS[
                                        globalPressure.preset
                                      ].label}
                                </div>
                              </div>
                            </div>
                            <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {showColor && (
                  <div className="pt-2.5 border-t border-zinc-100 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-medium text-zinc-500">
                        カラーホイール
                      </span>
                      <label className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-600 cursor-pointer hover:text-zinc-900">
                        <span>{brushSettings.color.toUpperCase()}</span>
                        <input
                          type="color"
                          value={brushSettings.color}
                          onChange={(e) =>
                            onUpdateBrushSettings({color: e.target.value})
                          }
                          className="w-6 h-6 rounded-md border border-zinc-200 cursor-pointer bg-transparent p-0"
                          aria-label="カスタムカラーを選択"
                        />
                      </label>
                    </div>

                    <div className="flex justify-center py-1 rounded-xl bg-zinc-50/70 border border-zinc-200/60">
                      <HsvColorWheel
                        color={brushSettings.color}
                        onChange={(hex) => onUpdateBrushSettings({color: hex})}
                        size={168}
                      />
                    </div>

                    {recentColors.length > 0 && (
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-[10px] font-medium text-zinc-500">
                            最近使った色
                          </span>
                          <span className="text-[10px] font-mono text-zinc-400">
                            {recentColors.length}/12
                          </span>
                        </div>
                        <div className="grid grid-cols-6 gap-1.5">
                          {recentColors.map((swatch) => {
                            const selected =
                              brushSettings.color.toLowerCase() ===
                              swatch.toLowerCase();
                            return (
                              <button
                                key={swatch}
                                type="button"
                                onClick={() =>
                                  onUpdateBrushSettings({color: swatch})
                                }
                                title={swatch.toUpperCase()}
                                aria-label={`最近使った色 ${swatch}`}
                                className={`w-8 h-8 rounded-lg border transition-transform active:scale-95 ${
                                  selected
                                    ? 'ring-2 ring-offset-1 ring-zinc-900 border-zinc-400 scale-105'
                                    : 'border-zinc-200 hover:scale-105'
                                }`}
                                style={{backgroundColor: swatch}}
                              />
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <div>
                      <span className="block text-[10px] font-medium text-zinc-500 mb-1.5">
                        基本スウォッチ
                      </span>
                      <div className="grid grid-cols-6 gap-2">
                        {PRESET_SWATCHES.map((swatch) => {
                          const selected =
                            brushSettings.color.toLowerCase() ===
                            swatch.toLowerCase();
                          return (
                            <button
                              key={swatch}
                              type="button"
                              onClick={() =>
                                onUpdateBrushSettings({color: swatch})
                              }
                              aria-label={`色 ${swatch}`}
                              className={`w-9 h-9 rounded-full border transition-transform active:scale-95 ${
                                selected
                                  ? 'ring-2 ring-offset-2 ring-zinc-900 border-zinc-400 scale-105'
                                  : 'border-zinc-200 hover:scale-105'
                              }`}
                              style={{backgroundColor: swatch}}
                            />
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* 2) Dynamic Layers + Board Background Color & Ruling Lines Panel */}
          {activePopover === 'layers' && (
            <LayerPanel
              layers={board.layers}
              activeLayerId={activeLayerId}
              selectedLayerIds={selectedLayerIds}
              backgroundColor={board.backgroundColor}
              grid={resolveBoardGridSettings(board.grid)}
              onSelectLayer={onSelectLayer}
              onAddLayer={onAddLayer}
              onAddFolder={onAddFolder}
              onDuplicateLayer={onDuplicateLayer}
              onOpenAdjustment={onOpenLayerAdjustment}
              getLayerThumbnail={getLayerThumbnail}
              layerThumbVersion={layerThumbVersion}
              onDeleteLayer={onDeleteLayer}
              onMoveLayer={onMoveLayer}
              onReorderLayer={onReorderLayer}
              onMoveLayerByDrop={onMoveLayerByDrop}
              onMoveLayersByDrop={onMoveLayersByDrop}
              hasLayerPixels={hasLayerPixels}
              onToggleVisibility={onToggleLayerVisibility}
              onToggleLock={onToggleLayerLock}
              onChangeOpacity={onChangeLayerOpacity}
              onChangeBlendMode={onChangeLayerBlendMode}
              onToggleClip={onToggleLayerClip}
              onToggleAlphaLock={onToggleLayerAlphaLock}
              onToggleFolderExpanded={onToggleFolderExpanded}
              onChangeColorTag={onChangeLayerColorTag}
              onRenameLayer={onRenameLayer}
              onClearLayer={onClearLayer}
              onRequestInsertImage={onRequestInsertImage}
              onDropImagesOnLayer={onDropImagesOnLayer}
              onChangeBackgroundColor={onChangeBackgroundColor}
              onUpdateGrid={onUpdateBoardGrid}
              maxLayers={maxLayers}
              memoryAdvisory={memoryAdvisory}
              onMergeLayerDown={onMergeLayerDown}
              onFlipLayerHorizontal={onFlipLayerDataHorizontal}
              mangaControls={mangaControls}
              onOpenDrawingGuideModal={onOpenDrawingGuideModal}
              onClose={() => onSetActivePopover(null)}
            />
          )}

          {/* 2b) Multi-Ruler Manager, Folder Tree, Perspective EL & Templates */}
          {activePopover === 'ruler' && (
            <RulerManagerPanel
              rulerSettings={rulerSettings}
              pageWidth={sketchbookPager?.pageWidth ?? 1920}
              pageHeight={sketchbookPager?.pageHeight ?? 1080}
              viewportCenterWorld={{x: camera.x, y: camera.y}}
              viewportZoom={camera.zoom}
              straightLineShortcutLabel={straightLineShortcutLabel}
              onUpdateRulerSettings={onUpdateRulerSettings}
              onCenterRulerOnViewport={onCenterRulerOnViewport}
              onOpenShortcutModal={onOpenShortcutModal}
              onNotify={onNotify}
              onClose={() => onSetActivePopover(null)}
            />
          )}

          {/* 3) Integrated Menu: Camera Zoom/Rotate + Boards + Export + Dock Edge + Shortcuts + PWA */}
          {activePopover === 'more' && (
            <div className="w-[min(300px,calc(100vw-24px))] max-h-[calc(100dvh-112px)] flex flex-col overflow-hidden rounded-2xl bg-white/96 backdrop-blur-md border border-zinc-200/90 shadow-xl shadow-zinc-900/10 text-zinc-900">
              <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-2.5 border-b border-zinc-100 bg-white/96">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-zinc-900 truncate">
                    {sketchbookPager ? sketchbookPager.bookTitle : board.title}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-zinc-500 truncate">
                    {sketchbookPager
                      ? `P.${sketchbookPager.currentPageNumber}/${sketchbookPager.totalPages} · ${sketchbookPager.pageWidth}×${sketchbookPager.pageHeight} · ${sketchbookPager.dpi}dpi · ${zoomPercent}% · ${displayDeg}°`
                      : `${zoomPercent}% · ${displayDeg}°`}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSetActivePopover(null)}
                  aria-label="メニューを閉じる"
                  className="min-w-[40px] min-h-[40px] -mr-1.5 flex items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pt-3 pb-4 space-y-3.5">

              {sketchbookPager?.needsOsReconnect && (
                <button
                  type="button"
                  onClick={() => {
                    onSetActivePopover(null);
                    sketchbookPager.onReconnectOsFolder();
                  }}
                  className="w-full min-h-[40px] px-3 flex items-center justify-center gap-1.5 rounded-xl bg-zinc-900 text-white text-xs font-semibold hover:bg-zinc-800 transition-colors"
                >
                  <FolderSync className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">
                    OSフォルダ再接続
                    {sketchbookPager.savedDirectoryName
                      ? ` (${sketchbookPager.savedDirectoryName})`
                      : ''}
                  </span>
                </button>
              )}

              {/* Camera Zoom & Rotation Controls */}
              <div className="space-y-2">
                <span className="block text-[11px] font-medium text-zinc-500">
                  表示・回転
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onZoomStep(1 / 1.25)}
                    className="min-h-[36px] flex items-center justify-center rounded-xl border border-zinc-200 hover:bg-zinc-100"
                    aria-label="縮小"
                    title="縮小"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={onResetView}
                    className="min-h-[36px] flex items-center justify-center rounded-xl border border-zinc-200 text-xs font-mono tabular-nums hover:bg-zinc-100"
                    title="拡大・位置・回転をリセット"
                  >
                    {zoomPercent}%
                  </button>
                  <button
                    type="button"
                    onClick={() => onZoomStep(1.25)}
                    className="min-h-[36px] flex items-center justify-center rounded-xl border border-zinc-200 hover:bg-zinc-100"
                    aria-label="拡大"
                    title="拡大"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => onRotateStep(-15)}
                    className="min-h-[36px] flex items-center justify-center gap-1 rounded-xl border border-zinc-200 text-xs hover:bg-zinc-100"
                    aria-label="左に15度回転"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span className="font-mono">-15°</span>
                  </button>
                  <button
                    type="button"
                    onClick={onResetRotation}
                    className={`min-h-[36px] flex items-center justify-center rounded-xl border text-xs font-mono tabular-nums transition-colors ${
                      Math.abs(displayDeg) > 0
                        ? 'border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100'
                        : 'border-zinc-200 hover:bg-zinc-100'
                    }`}
                    title="角度を0°に戻す"
                  >
                    {displayDeg}°
                  </button>
                  <button
                    type="button"
                    onClick={() => onRotateStep(15)}
                    className="min-h-[36px] flex items-center justify-center gap-1 rounded-xl border border-zinc-200 text-xs hover:bg-zinc-100"
                    aria-label="右に15度回転"
                  >
                    <RotateCw className="w-3.5 h-3.5" />
                    <span className="font-mono">+15°</span>
                  </button>
                </div>

                {onToggleFlipHorizontal && (
                  <button
                    type="button"
                    onClick={onToggleFlipHorizontal}
                    aria-pressed={Boolean(camera.flipHorizontal)}
                    className={`w-full min-h-[36px] px-3 flex items-center justify-between rounded-xl text-[11px] font-medium border transition-colors ${
                      camera.flipHorizontal
                        ? 'bg-zinc-900 text-white border-zinc-900'
                        : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      <FlipHorizontal2 className="w-3.5 h-3.5" />
                      <span>
                        {camera.flipHorizontal
                          ? '左右反転プレビュー（ON）'
                          : '左右反転プレビュー'}
                      </span>
                    </span>
                    <span
                      className={`font-mono text-[10px] ${
                        camera.flipHorizontal
                          ? 'text-zinc-300'
                          : 'text-zinc-400'
                      }`}
                    >
                      {shortcutHints.flipCanvasViewHorizontal || 'Shift+H'}
                    </span>
                  </button>
                )}

                {(onFlipCanvasDataHorizontal || onFlipLayerDataHorizontal) && (
                  <div className="grid grid-cols-2 gap-1.5">
                    {onFlipCanvasDataHorizontal && (
                      <button
                        type="button"
                        onClick={() => {
                          onFlipCanvasDataHorizontal();
                          onSetActivePopover(null);
                        }}
                        title={
                          shortcutHints.flipCanvasDataHorizontal
                            ? `キャンバス全体の描画データを左右反転 (${shortcutHints.flipCanvasDataHorizontal})`
                            : 'キャンバス全体の描画データを左右反転（1ステップUndo対応）'
                        }
                        className="min-h-[34px] px-2 flex items-center justify-center gap-1 rounded-xl border border-zinc-200 bg-white text-[10.5px] font-medium text-zinc-700 hover:bg-zinc-100 transition-colors"
                      >
                        <FlipHorizontal2 className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">全体を左右反転</span>
                      </button>
                    )}
                    {onFlipLayerDataHorizontal && (
                      <button
                        type="button"
                        onClick={() => {
                          onFlipLayerDataHorizontal();
                          onSetActivePopover(null);
                        }}
                        title={
                          shortcutHints.flipLayerDataHorizontal
                            ? `選択レイヤー／フォルダの描画データを左右反転 (${shortcutHints.flipLayerDataHorizontal})`
                            : '選択レイヤー／フォルダの描画データを左右反転（1ステップUndo対応）'
                        }
                        className="min-h-[34px] px-2 flex items-center justify-center gap-1 rounded-xl border border-zinc-200 bg-white text-[10.5px] font-medium text-zinc-700 hover:bg-zinc-100 transition-colors"
                      >
                        <FlipHorizontal2 className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">選択層を反転</span>
                      </button>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  onClick={onResetView}
                  className="w-full min-h-[34px] flex items-center justify-center gap-1.5 rounded-xl bg-zinc-100 text-[11px] font-medium text-zinc-700 hover:bg-zinc-200/80 transition-colors"
                >
                  <Compass className="w-3.5 h-3.5" />
                  <span>用紙を画面にフィット</span>
                </button>
              </div>

              {/* Sketchbooks & Image Export */}
              <div className="space-y-1.5 pt-2.5 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => {
                    onSetActivePopover(null);
                    onOpenExportModal();
                  }}
                  className="w-full min-h-[40px] px-3 flex items-center justify-between rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 text-xs font-semibold transition-colors"
                >
                  <span className="flex items-center gap-2">
                    <Download className="w-4 h-4 shrink-0" />
                    <span>このページを画像保存</span>
                  </span>
                  <span className="font-mono text-[10px] text-zinc-300">
                    {shortcutHints.exportImage}
                  </span>
                </button>

                {onOpenTimelapseModal && (
                  <button
                    type="button"
                    onClick={() => {
                      onSetActivePopover(null);
                      onOpenTimelapseModal();
                    }}
                    className="w-full min-h-[38px] px-3 flex items-center justify-between gap-2 rounded-xl hover:bg-zinc-100 text-xs font-medium text-zinc-800 transition-colors"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Film
                        className={`w-4 h-4 shrink-0 ${
                          isTimelapseRecording ? 'text-red-600' : 'text-zinc-600'
                        }`}
                      />
                      <span className="truncate">タイムラプス</span>
                    </span>
                    <span
                      className={`text-[10px] font-medium tabular-nums shrink-0 ${
                        isTimelapseRecording ? 'text-red-600' : 'text-zinc-400'
                      }`}
                    >
                      {isTimelapseRecording
                        ? `記録中 · ${timelapseFrameCount ?? 0}枚`
                        : timelapseFrameCount && timelapseFrameCount > 0
                          ? `停止 · ${timelapseFrameCount}枚`
                          : 'OFF'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onSetActivePopover(null);
                    onOpenBoardDrawer();
                  }}
                  className="w-full min-h-[38px] px-3 flex items-center justify-between gap-2 rounded-xl hover:bg-zinc-100 text-xs font-medium text-zinc-800 transition-colors"
                >
                  <span className="flex items-center gap-2.5 min-w-0">
                    <BookOpen className="w-4 h-4 text-zinc-600 shrink-0" />
                    <span className="truncate">冊子一覧・OS保存先設定</span>
                  </span>
                  {storageLabel && (
                    <span className="text-[10px] font-mono text-zinc-400 truncate max-w-[90px]">
                      {storageLabel.replace('OSフォルダ直結: ', '')}
                    </span>
                  )}
                </button>

                {sketchbookPager && (
                  <button
                    type="button"
                    onClick={() => {
                      onSetActivePopover(null);
                      sketchbookPager.onOpenResizeModal();
                    }}
                    className="w-full min-h-[38px] px-3 flex items-center justify-between gap-2 rounded-xl hover:bg-zinc-100 text-xs font-medium text-zinc-800 transition-colors"
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Scaling className="w-4 h-4 text-zinc-600 shrink-0" />
                      <span className="truncate">用紙サイズ・解像度を変更</span>
                    </span>
                    <span className="text-[10px] font-mono tabular-nums text-zinc-400 shrink-0">
                      {sketchbookPager.dpi}dpi
                    </span>
                  </button>
                )}

                {onPasteFromOsClipboard && (
                  <button
                    type="button"
                    onClick={() => {
                      onSetActivePopover(null);
                      onPasteFromOsClipboard();
                    }}
                    className="w-full min-h-[38px] px-3 flex items-center gap-2.5 rounded-xl hover:bg-zinc-100 text-xs font-medium text-zinc-800 transition-colors"
                  >
                    <ClipboardPaste className="w-4 h-4 text-zinc-600 shrink-0" />
                    <span>クリップボードから貼付</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    onSetActivePopover(null);
                    onOpenDataTransfer();
                  }}
                  className="w-full min-h-[38px] px-3 flex items-center gap-2.5 rounded-xl hover:bg-zinc-100 text-xs font-medium text-zinc-800 transition-colors"
                >
                  <FileArchive className="w-4 h-4 text-zinc-600 shrink-0" />
                  <span>設定・ブラシ移行</span>
                </button>
              </div>

              {/* Touch Device Stylus-Only Mode Switch (synced with dock button) */}
              {isTouchDevice && (
                <div className="pt-2.5 border-t border-zinc-100">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-zinc-800">
                        ペン専用描画モード
                      </div>
                      <p className="text-[11px] text-zinc-500 leading-snug mt-0.5">
                        1本指の接触を無視し、2本指の移動・拡大・回転のみ有効
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={stylusOnlyMode}
                      aria-label="ペン専用描画モードを切り替え"
                      onClick={onToggleStylusOnly}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                        stylusOnlyMode ? 'bg-blue-600' : 'bg-zinc-200'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                          stylusOnlyMode ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  </div>
                </div>
              )}

              {/* 4-Edge Dock Position Switcher */}
              <div className="pt-2.5 border-t border-zinc-100">
                <span className="block text-[11px] font-medium text-zinc-500 mb-1.5">
                  ツールバーの配置辺
                </span>
                <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-zinc-100">
                  {DOCK_POSITIONS.map((pos) => {
                    const Icon = pos.icon;
                    const active = dockPosition === pos.id;
                    return (
                      <button
                        key={pos.id}
                        type="button"
                        onClick={() => onChangeDockPosition(pos.id)}
                        aria-pressed={active}
                        className={`min-h-[38px] flex flex-col items-center justify-center gap-0.5 rounded-lg text-[11px] font-medium transition-colors ${
                          active
                            ? 'bg-zinc-900 text-white shadow-xs'
                            : 'text-zinc-600 hover:text-zinc-900 hover:bg-white/80'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{pos.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Undo / Redo History Limit Settings */}
              <div className="pt-2.5 border-t border-zinc-100 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-zinc-500 whitespace-nowrap">
                    履歴上限（Undo / Redo）
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-zinc-700 whitespace-nowrap">
                    戻す {undoCount}/{historyLimit} · 進む {redoCount}
                  </span>
                </div>

                <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-zinc-100">
                  {HISTORY_LIMIT_PRESETS.map((preset) => {
                    const active = historyLimit === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onChangeHistoryLimit(preset)}
                        className={`min-h-[34px] flex items-center justify-center rounded-lg text-[11px] font-mono tabular-nums font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-zinc-900 text-white shadow-xs'
                            : 'text-zinc-600 hover:text-zinc-900 hover:bg-white/80'
                        }`}
                      >
                        {preset}
                      </button>
                    );
                  })}
                </div>

                <div>
                  <input
                    type="range"
                    min={MIN_HISTORY_LIMIT}
                    max={MAX_HISTORY_LIMIT}
                    step={10}
                    value={historyLimit}
                    onChange={(e) =>
                      onChangeHistoryLimit(Number(e.target.value))
                    }
                    className="studio-slider w-full"
                    aria-label="Undo/Redo履歴の保持上限"
                  />
                  <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-zinc-400 mt-1">
                    <span>{MIN_HISTORY_LIMIT}回</span>
                    <span className="text-zinc-600 font-medium">
                      上限 {historyLimit}回
                    </span>
                    <span>{MAX_HISTORY_LIMIT}回</span>
                  </div>
                </div>

                {historyLimit >= 200 && (
                  <p className="text-[11px] text-zinc-500 leading-snug">
                    上限を大きくするとメモリ使用量が増える場合があります。
                  </p>
                )}
              </div>

              {/* Shortcuts & PWA */}
              <div className="space-y-1.5 pt-2 border-t border-zinc-100">
                <button
                  type="button"
                  onClick={() => {
                    onSetActivePopover(null);
                    onOpenShortcutModal();
                  }}
                  className="w-full min-h-[38px] px-3 flex items-center justify-between rounded-xl hover:bg-zinc-100 text-xs font-medium text-zinc-800 transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <Keyboard className="w-4 h-4 text-zinc-600 shrink-0" />
                    <span>ショートカット一覧・設定</span>
                  </span>
                  <span className="font-mono text-[11px] text-zinc-400">
                    {shortcutHints.toggleShortcuts}
                  </span>
                </button>

                <PWAInstallButton variant="menu" />
              </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Zero-Scroll Unified Edge Dock (Top / Bottom / Left / Right) */}
      <nav
        aria-label="統合ツールバー"
        data-ui-overlay="true"
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
        className={`fixed z-[34] transition-opacity duration-150 ${dockAnchorClass[dockPosition]} ${fadeClass}`}
      >
        <div
          className={`flex ${
            isVertical
              ? 'flex-col py-1.5 px-1.5 gap-1 max-h-[calc(100dvh-16px)] overflow-y-auto'
              : 'flex-row px-1 sm:px-1.5 py-1 sm:py-1.5 gap-0.5 sm:gap-1 max-w-[calc(100vw-12px)] overflow-x-auto'
          } items-center rounded-2xl bg-white/95 backdrop-blur-md border border-zinc-200/90 shadow-lg shadow-zinc-900/8`}
        >
          {/* 1. One-tap Collapse (Zen Mode) */}
          <button
            type="button"
            onClick={onToggleCollapse}
            title="ツールバーを折りたたむ (Tab)"
            aria-label="ツールバーを折りたたむ"
            className={`${
              isVertical
                ? 'w-[38px] h-[34px]'
                : isTouchDevice
                  ? 'w-[28px] h-[40px] sm:w-[38px] sm:h-[40px]'
                  : 'w-[32px] h-[38px] sm:w-[38px] sm:h-[40px]'
            } flex items-center justify-center rounded-xl text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 transition-colors shrink-0`}
          >
            <CollapseIcon className="w-4 h-4" />
          </button>

          <div className={dividerClass} />

          {/* 2. Consolidated Creative Brush (Standard + Remembered Custom) + Active Color Indicator */}
          <button
            type="button"
            onClick={() => {
              if (creativeIsActive) {
                togglePopover('tool');
              } else {
                onSelectTool(lastCreativeTool, false, {
                  preferRememberedCustom: true,
                });
              }
            }}
            title={
              displayedCreativeCustomBrush
                ? `画材・色設定（カスタム: ${displayedCreativeCustomBrush.name} / タップで切替）`
                : `画材・色設定（現在: ${activeCreativeMeta.label} / タップで切替）`
            }
            aria-label={
              displayedCreativeCustomBrush
                ? `画材とカラー設定（カスタム: ${displayedCreativeCustomBrush.name}）`
                : `画材とカラー設定（現在: ${activeCreativeMeta.label}）`
            }
            aria-pressed={creativeIsActive}
            className={`relative ${
              isVertical
                ? 'w-[42px] h-[44px]'
                : isTouchDevice
                  ? 'w-[38px] h-[40px] sm:w-[44px] sm:h-[42px]'
                  : 'w-[40px] h-[40px] sm:w-[44px] sm:h-[42px]'
            } flex flex-col items-center justify-center rounded-xl transition-colors shrink-0 ${
              creativeIsActive
                ? 'bg-zinc-900 text-white shadow-xs'
                : 'text-zinc-700 hover:text-zinc-900 hover:bg-zinc-100'
            }`}
          >
            {displayedCreativeCustomBrush ? (
              <CustomBrushToolIcon className="w-[18px] h-[18px]" />
            ) : (
              <ActiveCreativeIcon className="w-[18px] h-[18px]" />
            )}
            <span className="text-[8.5px] leading-none mt-0.5 font-medium tracking-tighter max-w-full px-0.5 truncate">
              {displayedCreativeCustomBrush
                ? displayedCreativeCustomBrush.name
                : currentCreativeId === 'spray' &&
                    brushSettings.airbrushMode === 'blur'
                  ? 'ぼかし'
                  : activeCreativeMeta.label}
            </span>
            {/* Live Color Swatch / Blur Mode Indicator */}
            <span
              className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full border border-white shadow-xs"
              style={
                !displayedCreativeCustomBrush &&
                currentCreativeId === 'spray' &&
                brushSettings.airbrushMode === 'blur'
                  ? {
                      backgroundImage:
                        'radial-gradient(circle, #3f3f46 15%, #e4e4e7 100%)',
                    }
                  : {backgroundColor: brushSettings.color}
              }
            />
          </button>

          {/* 2b. Independent Floating Color Picker Window Toggle (between 画材 and スポイト) */}
          {onToggleColorWindow && (
            <button
              type="button"
              onClick={onToggleColorWindow}
              title={
                shortcutHints.toggleColorWindow
                  ? `カラー小窓を開閉 (${shortcutHints.toggleColorWindow})`
                  : 'カラー小窓を開閉 (Shift+Cmd/Ctrl+C)'
              }
              aria-label="カラー小窓を開閉"
              aria-pressed={isColorWindowOpen}
              className={`${
                isVertical
                  ? 'w-[42px] h-[40px]'
                  : isTouchDevice
                    ? 'w-[31px] h-[40px] sm:w-[42px] sm:h-[42px]'
                    : 'w-[35px] h-[40px] sm:w-[42px] sm:h-[42px]'
              } flex flex-col items-center justify-center rounded-xl transition-colors shrink-0 ${
                isColorWindowOpen
                  ? 'bg-blue-600 text-white shadow-xs hover:bg-blue-700'
                  : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
              }`}
            >
              <span
                aria-hidden="true"
                className={`w-[18px] h-[18px] rounded-full border-2 shadow-xs shrink-0 ${
                  isColorWindowOpen
                    ? 'border-white ring-1 ring-white/40'
                    : 'border-zinc-300 ring-1 ring-black/10'
                }`}
                style={{backgroundColor: brushSettings.color}}
              />
              <span className="hidden sm:block text-[9px] leading-none mt-1 font-medium whitespace-nowrap">
                カラー
              </span>
            </button>
          )}

          {/* 3. Eyedropper */}
          <button
            type="button"
            onClick={() => {
              if (isEyedropper) {
                togglePopover('tool');
              } else {
                onSelectTool('eyedropper');
              }
            }}
            title={eyedropperTooltip}
            aria-label="スポイト"
            aria-pressed={isEyedropper}
            className={`${
              isVertical
                ? 'w-[42px] h-[40px]'
                : isTouchDevice
                  ? 'w-[31px] h-[40px] sm:w-[42px] sm:h-[42px]'
                  : 'w-[35px] h-[40px] sm:w-[42px] sm:h-[42px]'
            } flex flex-col items-center justify-center rounded-xl transition-colors shrink-0 ${
              isEyedropper
                ? 'bg-zinc-900 text-white shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
            }`}
          >
            <Pipette className="w-[17px] h-[17px]" />
            <span className="hidden sm:block text-[9px] leading-none mt-1 font-medium whitespace-nowrap">
              スポイト
            </span>
          </button>

          {/* 4. Eraser (Standard + Remembered Custom Eraser) */}
          <button
            type="button"
            onClick={() => {
              if (isEraser) {
                togglePopover('tool');
              } else {
                onSelectTool('eraser', false, {preferRememberedCustom: true});
              }
            }}
            title={
              displayedEraserCustomBrush
                ? shortcutHints.tools.eraser
                  ? `消しゴム（カスタム: ${displayedEraserCustomBrush.name}）(${shortcutHints.tools.eraser})`
                  : `消しゴム（カスタム: ${displayedEraserCustomBrush.name}）`
                : shortcutHints.tools.eraser
                  ? `消しゴム (${shortcutHints.tools.eraser})`
                  : '消しゴム'
            }
            aria-label={
              displayedEraserCustomBrush
                ? `消しゴム（カスタム: ${displayedEraserCustomBrush.name}）`
                : '消しゴム'
            }
            aria-pressed={isEraser}
            className={`${
              isVertical
                ? 'w-[42px] h-[40px]'
                : isTouchDevice
                  ? 'w-[31px] h-[40px] sm:w-[42px] sm:h-[42px]'
                  : 'w-[35px] h-[40px] sm:w-[42px] sm:h-[42px]'
            } flex flex-col items-center justify-center rounded-xl transition-colors shrink-0 ${
              isEraser
                ? 'bg-zinc-900 text-white shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
            }`}
          >
            <Eraser className="w-[17px] h-[17px]" />
            <span className="hidden sm:block text-[9px] leading-none mt-1 font-medium max-w-full px-0.5 truncate">
              {displayedEraserCustomBrush
                ? displayedEraserCustomBrush.name
                : '消しゴム'}
            </span>
          </button>

          {/* 5. Move Slot (Canvas Pan H / Layer Move V / Auto-Select Layer K) */}
          {(() => {
            const MoveIcon =
              displayedMoveSlotTool === 'moveLayer'
                ? Move
                : displayedMoveSlotTool === 'autoSelectLayer'
                  ? MousePointerClick
                  : Hand;
            const moveLabel =
              displayedMoveSlotTool === 'moveLayer'
                ? '層移動'
                : displayedMoveSlotTool === 'autoSelectLayer'
                  ? '自動選択'
                  : '移動';
            const moveFullTitle =
              displayedMoveSlotTool === 'moveLayer'
                ? shortcutHints.tools.moveLayer
                  ? `レイヤー移動 (${shortcutHints.tools.moveLayer}) · 再タップで切替`
                  : 'レイヤー移動 · 再タップで切替'
                : displayedMoveSlotTool === 'autoSelectLayer'
                  ? shortcutHints.tools.autoSelectLayer
                    ? `レイヤー自動選択 (${shortcutHints.tools.autoSelectLayer}) · 再タップで切替`
                    : 'レイヤー自動選択 · 再タップで切替'
                  : shortcutHints.tools.hand
                    ? `キャンバス移動 (${shortcutHints.tools.hand}) · 再タップでレイヤー移動/自動選択へ切替`
                    : 'キャンバス移動 · 再タップでレイヤー移動/自動選択へ切替';

            return (
              <button
                type="button"
                onClick={() => {
                  if (isMoveTool) {
                    togglePopover('tool');
                  } else {
                    onSelectTool(displayedMoveSlotTool);
                  }
                }}
                title={moveFullTitle}
                aria-label={moveLabel}
                aria-pressed={isMoveTool}
                className={`relative ${
                  isVertical
                    ? 'w-[42px] h-[40px]'
                    : isTouchDevice
                      ? 'w-[30px] h-[40px] sm:w-[42px] sm:h-[42px]'
                      : 'w-[34px] h-[40px] sm:w-[42px] sm:h-[42px]'
                } flex flex-col items-center justify-center rounded-xl transition-colors shrink-0 ${
                  isMoveTool
                    ? 'bg-zinc-900 text-white shadow-xs'
                    : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
                }`}
              >
                <MoveIcon className="w-[17px] h-[17px]" />
                <span className="hidden sm:block text-[9px] leading-none mt-1 font-medium whitespace-nowrap">
                  {moveLabel}
                </span>
                <span
                  aria-hidden="true"
                  className={`absolute bottom-1 right-1 w-1 h-1 rounded-full ${
                    isMoveTool ? 'bg-white/70' : 'bg-zinc-400/70'
                  }`}
                />
              </button>
            );
          })()}

          {/* 5b. Touch-Device-Only Stylus-Only Mode One-Tap Toggle */}
          {isTouchDevice && (
            <button
              type="button"
              onClick={() => {
                if (activePopover !== null) onSetActivePopover(null);
                onToggleStylusOnly();
              }}
              title={
                stylusOnlyMode
                  ? 'ペン専用 ON（1本指を無視・2本指操作は有効 / タップで解除）'
                  : 'ペン専用 OFF（指・ペン両方で描画可能 / タップでペン専用へ）'
              }
              aria-label={
                stylusOnlyMode
                  ? 'ペン専用描画モード ON（タップで指描きを許可）'
                  : 'ペン専用描画モード OFF（タップでペン専用に切替）'
              }
              aria-pressed={stylusOnlyMode}
              className={`${
                isVertical
                  ? 'w-[42px] h-[40px]'
                  : 'w-[33px] h-[40px] sm:w-[44px] sm:h-[42px]'
              } flex flex-col items-center justify-center rounded-xl transition-colors shrink-0 ${
                stylusOnlyMode
                  ? 'bg-blue-600 text-white shadow-xs hover:bg-blue-700'
                  : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
              }`}
            >
              {stylusOnlyMode ? (
                <PenTool className="w-[16px] h-[16px]" />
              ) : (
                <Pointer className="w-[16px] h-[16px]" />
              )}
              <span
                className={`${
                  isVertical ? 'block' : 'hidden sm:block'
                } text-[9px] leading-none mt-1 font-medium whitespace-nowrap`}
              >
                {stylusOnlyMode ? 'ペン専' : '指＋ペン'}
              </span>
            </button>
          )}

          {/* 5c. Ruler & Hold-Key Straight-Line Popover Trigger */}
          <button
            type="button"
            onClick={() => togglePopover('ruler')}
            title={`定規・直線描画 (${straightLineShortcutLabel}長押しで直線)`}
            aria-label="定規・直線描画設定を開く"
            aria-expanded={activePopover === 'ruler'}
            className={`${
              isVertical
                ? 'w-[42px] h-[40px]'
                : isTouchDevice
                  ? 'w-[32px] h-[40px] sm:w-[42px] sm:h-[42px]'
                  : 'w-[34px] h-[40px] sm:w-[42px] sm:h-[42px]'
            } flex flex-col items-center justify-center rounded-xl transition-colors shrink-0 ${
              activePopover === 'ruler'
                ? 'bg-zinc-900 text-white shadow-xs'
                : rulerSettings.enabled
                  ? 'bg-blue-600 text-white shadow-xs hover:bg-blue-700'
                  : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
            }`}
          >
            <Ruler className="w-[17px] h-[17px]" />
            <span
              className={`${
                isVertical ? 'block' : 'hidden sm:block'
              } text-[9px] leading-none mt-1 font-medium whitespace-nowrap`}
            >
              定規
            </span>
          </button>

          {/* 5b. Text Insert Tool Button */}
          {onOpenTextModal && (
            <button
              type="button"
              onClick={onOpenTextModal}
              title="テキストを挿入（横書き・縦書き対応）"
              aria-label="テキストを挿入"
              aria-pressed={isTextModalOpen}
              className={`${
                isVertical
                  ? 'w-[42px] h-[40px]'
                  : isTouchDevice
                    ? 'w-[32px] h-[40px] sm:w-[42px] sm:h-[42px]'
                    : 'w-[34px] h-[40px] sm:w-[42px] sm:h-[42px]'
              } flex flex-col items-center justify-center rounded-xl transition-colors shrink-0 ${
                isTextModalOpen
                  ? 'bg-blue-600 text-white shadow-xs hover:bg-blue-700'
                  : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
              }`}
            >
              <Type className="w-[17px] h-[17px]" />
              <span
                className={`${
                  isVertical ? 'block' : 'hidden sm:block'
                } text-[9px] leading-none mt-1 font-medium whitespace-nowrap`}
              >
                テキスト
              </span>
            </button>
          )}

          {/* 5c. Floating Reference Image Sub-View Toggle */}
          {onToggleReferenceWindow && (
            <button
              type="button"
              onClick={onToggleReferenceWindow}
              title="参考画像小窓（ローカル・貼付・直接スポイト対応）"
              aria-label="参考画像小窓を開閉"
              aria-pressed={isReferenceWindowOpen}
              className={`${
                isVertical
                  ? 'w-[42px] h-[40px]'
                  : isTouchDevice
                    ? 'w-[32px] h-[40px] sm:w-[42px] sm:h-[42px]'
                    : 'w-[34px] h-[40px] sm:w-[42px] sm:h-[42px]'
              } flex flex-col items-center justify-center rounded-xl transition-colors shrink-0 ${
                isReferenceWindowOpen
                  ? 'bg-blue-600 text-white shadow-xs hover:bg-blue-700'
                  : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
              }`}
            >
              <ImageIcon className="w-[17px] h-[17px]" />
              <span
                className={`${
                  isVertical ? 'block' : 'hidden sm:block'
                } text-[9px] leading-none mt-1 font-medium whitespace-nowrap`}
              >
                参考
              </span>
            </button>
          )}

          {/* 5d. Floating Canvas Navigator Sub-View Toggle */}
          {onToggleNavigator && (
            <button
              type="button"
              onClick={onToggleNavigator}
              title="ナビゲーター小窓（全体確認・左右反転・明暗確認）"
              aria-label="ナビゲーター小窓を開閉"
              aria-pressed={isNavigatorOpen}
              className={`${
                isVertical
                  ? 'w-[42px] h-[40px]'
                  : isTouchDevice
                    ? 'w-[32px] h-[40px] sm:w-[42px] sm:h-[42px]'
                    : 'w-[34px] h-[40px] sm:w-[42px] sm:h-[42px]'
              } flex flex-col items-center justify-center rounded-xl transition-colors shrink-0 ${
                isNavigatorOpen
                  ? 'bg-blue-600 text-white shadow-xs hover:bg-blue-700'
                  : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
              }`}
            >
              <Compass className="w-[17px] h-[17px]" />
              <span
                className={`${
                  isVertical ? 'block' : 'hidden sm:block'
                } text-[9px] leading-none mt-1 font-medium whitespace-nowrap`}
              >
                ナビ
              </span>
            </button>
          )}

          <div className={dividerClass} />

          {/* 6. Layer Quick Switcher (1-4 direct buttons; 5+ compact switcher) */}
          {isVertical ? (
            <div
              className="flex flex-col items-center gap-1 shrink-0"
              aria-label="レイヤー切替"
            >
              {isCompactLayerMode ? (
                <div className="flex flex-col items-center gap-0.5 p-0.5 rounded-xl bg-zinc-100/90 w-[44px]">
                  <button
                    type="button"
                    disabled={!canStepLayerUp}
                    onClick={() => stepActiveLayer(1)}
                    title="1つ上のレイヤーへ"
                    aria-label="1つ上のレイヤーへ切替"
                    className="w-full h-[20px] flex items-center justify-center rounded-md text-zinc-700 hover:bg-white disabled:opacity-30 transition-colors"
                  >
                    <ChevronUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => togglePopover('layers')}
                    title={`${activeLayerObj?.name ?? 'レイヤー'} (${activeLayerObj?.index ?? 1}/${board.layers.length}) · タップでレイヤー一覧`}
                    aria-label="レイヤー一覧を開く"
                    aria-expanded={activePopover === 'layers'}
                    className={`w-full py-1 flex flex-col items-center justify-center rounded-lg transition-colors ${
                      activePopover === 'layers'
                        ? 'bg-zinc-900 text-white'
                        : 'bg-white text-zinc-900 shadow-xs hover:bg-zinc-50'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5 shrink-0" />
                    <span className="text-[10px] font-mono tabular-nums font-semibold leading-none mt-0.5">
                      {activeLayerObj?.index ?? 1}/{board.layers.length}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={!canStepLayerDown}
                    onClick={() => stepActiveLayer(-1)}
                    title="1つ下のレイヤーへ"
                    aria-label="1つ下のレイヤーへ切替"
                    className="w-full h-[20px] flex items-center justify-center rounded-md text-zinc-700 hover:bg-white disabled:opacity-30 transition-colors"
                  >
                    <ChevronDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <>
                  <div
                    className={`grid ${
                      board.layers.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                    } gap-0.5 p-0.5 rounded-xl bg-zinc-100/90`}
                  >
                    {board.layers.map((layer) => {
                      const selected = layer.id === activeLayerId;
                      return (
                        <button
                          key={layer.id}
                          type="button"
                          onClick={() => {
                            if (activePopover && activePopover !== 'layers') {
                              onSetActivePopover(null);
                            }
                            onSelectLayer(layer.id);
                          }}
                          title={`${layer.name}${layer.visible ? '' : '（非表示）'}`}
                          aria-label={`${layer.name}を選択`}
                          aria-pressed={selected}
                          className={`${
                            board.layers.length === 1
                              ? 'w-[36px] h-[22px]'
                              : 'w-[20px] h-[20px]'
                          } flex items-center justify-center rounded-md text-[10px] font-mono tabular-nums font-semibold transition-colors ${
                            selected
                              ? 'bg-zinc-900 text-white shadow-xs'
                              : layer.visible
                                ? 'text-zinc-700 hover:bg-white'
                                : 'text-zinc-400 line-through hover:bg-white/70'
                          }`}
                        >
                          {layer.index}
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    onClick={() => togglePopover('layers')}
                    title={`レイヤー詳細・背景カラー (${shortcutHints.toggleLayers})`}
                    aria-label="レイヤー詳細・背景カラーを開く"
                    aria-expanded={activePopover === 'layers'}
                    className={`w-[42px] h-[34px] flex items-center justify-center rounded-xl transition-colors ${
                      activePopover === 'layers'
                        ? 'bg-zinc-900 text-white'
                        : 'text-zinc-600 hover:text-zinc-900 hover:bg-zinc-100'
                    }`}
                  >
                    <Layers className="w-[17px] h-[17px]" />
                  </button>
                </>
              )}
            </div>
          ) : (
            <div
              className="flex items-center gap-0.5 shrink-0"
              aria-label="レイヤー切替"
            >
              {isCompactLayerMode ? (
                <>
                  {/* Compact mobile trigger (< sm) for 5+ layers */}
                  <button
                    type="button"
                    onClick={() => togglePopover('layers')}
                    title={`${activeLayerObj?.name ?? 'レイヤー'} (${activeLayerObj?.index ?? 1}/${board.layers.length}) · レイヤー一覧 (${shortcutHints.toggleLayers})`}
                    aria-label="レイヤー一覧を開く"
                    aria-expanded={activePopover === 'layers'}
                    className={`sm:hidden h-[38px] px-2 flex items-center justify-center gap-1 rounded-xl border transition-colors whitespace-nowrap shrink-0 ${
                      activePopover === 'layers'
                        ? 'bg-zinc-900 text-white border-zinc-900'
                        : 'bg-zinc-100/90 text-zinc-900 border-transparent hover:bg-zinc-200/70'
                    }`}
                  >
                    <Layers className="w-3.5 h-3.5 shrink-0" />
                    <span className="text-[11px] font-mono tabular-nums font-semibold">
                      L{activeLayerObj?.index ?? 1}/{board.layers.length}
                    </span>
                  </button>

                  {/* Compact desktop/tablet switcher (sm:+) for 5+ layers */}
                  <div className="hidden sm:flex items-center gap-0.5 bg-zinc-100/90 p-0.5 rounded-xl">
                    <button
                      type="button"
                      disabled={!canStepLayerDown}
                      onClick={() => stepActiveLayer(-1)}
                      title="1つ下のレイヤーへ"
                      aria-label="1つ下のレイヤーへ切替"
                      className="w-[26px] h-[34px] flex items-center justify-center rounded-lg text-zinc-700 hover:bg-white disabled:opacity-30 transition-colors"
                    >
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => togglePopover('layers')}
                      title={`${activeLayerObj?.name ?? 'レイヤー'} (${activeLayerObj?.index ?? 1}/${board.layers.length}) · レイヤー一覧 (${shortcutHints.toggleLayers})`}
                      aria-label="レイヤー一覧を開く"
                      aria-expanded={activePopover === 'layers'}
                      className={`h-[34px] px-2.5 flex items-center justify-center gap-1.5 rounded-lg transition-colors whitespace-nowrap ${
                        activePopover === 'layers'
                          ? 'bg-zinc-900 text-white shadow-xs'
                          : 'bg-white text-zinc-900 shadow-xs hover:bg-zinc-50'
                      }`}
                    >
                      <Layers className="w-3.5 h-3.5 shrink-0" />
                      <span
                        className={`text-xs font-mono tabular-nums font-semibold ${
                          activeLayerObj && !activeLayerObj.visible
                            ? 'line-through opacity-60'
                            : ''
                        }`}
                      >
                        L{activeLayerObj?.index ?? 1}/{board.layers.length}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={!canStepLayerUp}
                      onClick={() => stepActiveLayer(1)}
                      title="1つ上のレイヤーへ"
                      aria-label="1つ上のレイヤーへ切替"
                      className="w-[26px] h-[34px] flex items-center justify-center rounded-lg text-zinc-700 hover:bg-white disabled:opacity-30 transition-colors"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </>
              ) : (
                <>
                  {/* Compact 2x2 visual indicator on narrow mobile (< sm) for 1-4 layers */}
                  <button
                    type="button"
                    onClick={() => togglePopover('layers')}
                    title={`レイヤー・背景カラー (${shortcutHints.toggleLayers})`}
                    aria-label="レイヤー詳細を開く"
                    aria-expanded={activePopover === 'layers'}
                    className={`sm:hidden grid ${
                      board.layers.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                    } gap-0.5 p-1 rounded-xl border transition-colors ${
                      activePopover === 'layers'
                        ? 'bg-zinc-900 border-zinc-900'
                        : 'bg-zinc-100/90 border-transparent hover:bg-zinc-200/70'
                    }`}
                  >
                    {board.layers.map((layer) => {
                      const selected = layer.id === activeLayerId;
                      return (
                        <span
                          key={layer.id}
                          className={`${
                            board.layers.length === 1
                              ? 'w-[28px] h-[28px] text-[11px]'
                              : 'w-[16px] h-[16px] text-[9px]'
                          } flex items-center justify-center rounded-[4px] font-mono tabular-nums font-semibold ${
                            selected
                              ? activePopover === 'layers'
                                ? 'bg-white text-zinc-900'
                                : 'bg-zinc-900 text-white'
                              : activePopover === 'layers'
                                ? 'text-zinc-400'
                                : layer.visible
                                  ? 'text-zinc-700'
                                  : 'text-zinc-400 line-through'
                          }`}
                        >
                          {layer.index}
                        </span>
                      );
                    })}
                  </button>

                  {/* Direct 1-N buttons + detail button on tablet/desktop horizontal (sm:+) */}
                  <div className="hidden sm:flex items-center gap-0.5 bg-zinc-100/90 p-0.5 rounded-xl">
                    {board.layers.map((layer) => {
                      const selected = layer.id === activeLayerId;
                      return (
                        <button
                          key={layer.id}
                          type="button"
                          onClick={() => {
                            if (activePopover && activePopover !== 'layers') {
                              onSetActivePopover(null);
                            }
                            onSelectLayer(layer.id);
                          }}
                          title={`${layer.name}${layer.visible ? '' : '（非表示）'}`}
                          aria-label={`${layer.name}を選択`}
                          aria-pressed={selected}
                          className={`w-[28px] h-[34px] flex items-center justify-center rounded-lg text-xs font-mono tabular-nums font-semibold transition-colors ${
                            selected
                              ? 'bg-zinc-900 text-white shadow-xs'
                              : layer.visible
                                ? 'text-zinc-700 hover:bg-white'
                                : 'text-zinc-400 line-through hover:bg-white/70'
                          }`}
                        >
                          {layer.index}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => togglePopover('layers')}
                      title={`レイヤー詳細・背景カラー (${shortcutHints.toggleLayers})`}
                      aria-label="レイヤー詳細・背景カラーを開く"
                      aria-expanded={activePopover === 'layers'}
                      className={`w-[34px] h-[34px] flex items-center justify-center rounded-lg transition-colors ${
                        activePopover === 'layers'
                          ? 'bg-white text-zinc-900 shadow-xs'
                          : 'text-zinc-600 hover:text-zinc-900 hover:bg-white'
                      }`}
                    >
                      <Layers className="w-4 h-4" />
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          <div className={dividerClass} />

          {/* 7 & 8. Undo / Redo (Tap for 1 step, Press & Hold for progressive auto-repeat) */}
          <button
            type="button"
            onPointerDown={(e) => {
              if (!canUndo) return;
              if (e.pointerType === 'mouse' && e.button !== 0) return;
              e.preventDefault();
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // Ignore if capture is unsupported
              }
              pointerTriggeredHistoryRef.current = 'undo';
              onStartHistoryRepeat('undo');
            }}
            onPointerUp={() => onStopHistoryRepeat()}
            onPointerCancel={() => onStopHistoryRepeat()}
            onLostPointerCapture={() => onStopHistoryRepeat()}
            onPointerLeave={() => onStopHistoryRepeat()}
            onContextMenu={(e) => e.preventDefault()}
            onClick={() => {
              if (pointerTriggeredHistoryRef.current === 'undo') {
                pointerTriggeredHistoryRef.current = null;
                return;
              }
              onUndo();
            }}
            disabled={!canUndo}
            title={`元に戻す (${shortcutHints.undo} · 長押しで連続)`}
            aria-label="元に戻す"
            className={`${
              isVertical
                ? 'w-[38px] h-[36px]'
                : isTouchDevice
                  ? 'w-[30px] h-[40px] sm:w-[38px] sm:h-[40px]'
                  : 'w-[33px] h-[38px] sm:w-[38px] sm:h-[40px]'
            } flex items-center justify-center rounded-xl text-zinc-700 hover:bg-zinc-100 active:bg-zinc-200/80 disabled:opacity-30 transition-colors shrink-0 select-none touch-none`}
          >
            <Undo2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            onPointerDown={(e) => {
              if (!canRedo) return;
              if (e.pointerType === 'mouse' && e.button !== 0) return;
              e.preventDefault();
              try {
                e.currentTarget.setPointerCapture(e.pointerId);
              } catch {
                // Ignore if capture is unsupported
              }
              pointerTriggeredHistoryRef.current = 'redo';
              onStartHistoryRepeat('redo');
            }}
            onPointerUp={() => onStopHistoryRepeat()}
            onPointerCancel={() => onStopHistoryRepeat()}
            onLostPointerCapture={() => onStopHistoryRepeat()}
            onPointerLeave={() => onStopHistoryRepeat()}
            onContextMenu={(e) => e.preventDefault()}
            onClick={() => {
              if (pointerTriggeredHistoryRef.current === 'redo') {
                pointerTriggeredHistoryRef.current = null;
                return;
              }
              onRedo();
            }}
            disabled={!canRedo}
            title={`やり直す (${shortcutHints.redo} · 長押しで連続)`}
            aria-label="やり直す"
            className={`${
              isVertical
                ? 'w-[38px] h-[36px]'
                : isTouchDevice
                  ? 'w-[30px] h-[40px] sm:w-[38px] sm:h-[40px]'
                  : 'w-[33px] h-[38px] sm:w-[38px] sm:h-[40px]'
            } flex items-center justify-center rounded-xl text-zinc-700 hover:bg-zinc-100 active:bg-zinc-200/80 disabled:opacity-30 transition-colors shrink-0 select-none touch-none`}
          >
            <Redo2 className="w-4 h-4" />
          </button>

          {sketchbookPager && (() => {
            const isFirstPage = sketchbookPager.currentPageNumber <= 1;
            const isLastPage =
              sketchbookPager.currentPageNumber >= sketchbookPager.totalPages;
            const disabledNav = sketchbookPager.isTransitioning;
            const closePopoverIfOpen = () => {
              if (activePopover !== null) {
                onSetActivePopover(null);
              }
            };

            return (
              <>
                <div className={dividerClass} />
                {isVertical ? (
                  <div
                    role="group"
                    aria-label="ページ切替・一覧"
                    className="w-[44px] flex flex-col items-center gap-0.5 p-0.5 rounded-xl bg-zinc-100/90 shrink-0"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        closePopoverIfOpen();
                        sketchbookPager.onPrevPage();
                      }}
                      disabled={isFirstPage || disabledNav}
                      title="前のページへ (PageUp)"
                      aria-label="前のページへ"
                      className="w-full h-[22px] flex items-center justify-center rounded-lg text-zinc-700 hover:bg-white hover:text-zinc-900 disabled:opacity-30 transition-colors"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        closePopoverIfOpen();
                        sketchbookPager.onOpenOverview();
                      }}
                      disabled={disabledNav}
                      title={`ページ一覧を開く（${sketchbookPager.bookTitle} · P.${sketchbookPager.currentPageNumber}/${sketchbookPager.totalPages}）`}
                      aria-label={`現在 ${sketchbookPager.currentPageNumber} / ${sketchbookPager.totalPages} ページ。タップしてページ一覧を開く`}
                      className="w-full py-1 px-0.5 flex items-center justify-center rounded-lg bg-white text-zinc-900 shadow-xs hover:bg-zinc-50 disabled:opacity-50 font-mono text-[10px] font-semibold tabular-nums leading-tight transition-colors"
                    >
                      {sketchbookPager.currentPageNumber}/
                      {sketchbookPager.totalPages}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        closePopoverIfOpen();
                        sketchbookPager.onNextPage();
                      }}
                      disabled={disabledNav}
                      title={
                        isLastPage
                          ? '新しい白紙ページをめくって追加 (PageDown)'
                          : '次のページへ (PageDown)'
                      }
                      aria-label={
                        isLastPage
                          ? '新しい白紙ページを追加'
                          : '次のページへ'
                      }
                      className={`w-full h-[22px] flex items-center justify-center rounded-lg disabled:opacity-40 transition-colors ${
                        isLastPage
                          ? 'bg-zinc-900 text-white hover:bg-zinc-800'
                          : 'text-zinc-700 hover:bg-white hover:text-zinc-900'
                      }`}
                    >
                      {isLastPage ? (
                        <Plus className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                ) : (
                  <div
                    role="group"
                    aria-label="ページ切替・一覧"
                    className="flex items-center gap-0.5 p-0.5 rounded-xl bg-zinc-100/90 shrink-0"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        closePopoverIfOpen();
                        sketchbookPager.onPrevPage();
                      }}
                      disabled={isFirstPage || disabledNav}
                      title="前のページへ (PageUp)"
                      aria-label="前のページへ"
                      className="w-[22px] sm:w-[26px] h-[34px] flex items-center justify-center rounded-lg text-zinc-700 hover:bg-white hover:text-zinc-900 disabled:opacity-30 transition-colors shrink-0"
                    >
                      <ChevronLeft className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        closePopoverIfOpen();
                        sketchbookPager.onOpenOverview();
                      }}
                      disabled={disabledNav}
                      title={`ページ一覧を開く（${sketchbookPager.bookTitle} · P.${sketchbookPager.currentPageNumber}/${sketchbookPager.totalPages}）`}
                      aria-label={`現在 ${sketchbookPager.currentPageNumber} / ${sketchbookPager.totalPages} ページ。タップしてページ一覧を開く`}
                      className="h-[34px] px-1.5 sm:px-2 flex items-center justify-center rounded-lg bg-white text-zinc-900 shadow-xs hover:bg-zinc-50 disabled:opacity-50 font-mono text-[11px] sm:text-xs font-semibold tabular-nums whitespace-nowrap transition-colors shrink-0"
                    >
                      <span className="hidden sm:inline">P.</span>
                      {sketchbookPager.currentPageNumber}/
                      {sketchbookPager.totalPages}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        closePopoverIfOpen();
                        sketchbookPager.onNextPage();
                      }}
                      disabled={disabledNav}
                      title={
                        isLastPage
                          ? '新しい白紙ページをめくって追加 (PageDown)'
                          : '次のページへ (PageDown)'
                      }
                      aria-label={
                        isLastPage
                          ? '新しい白紙ページを追加'
                          : '次のページへ'
                      }
                      className={`w-[22px] sm:w-[26px] h-[34px] flex items-center justify-center rounded-lg disabled:opacity-40 transition-colors shrink-0 ${
                        isLastPage
                          ? 'bg-zinc-900 text-white hover:bg-zinc-800'
                          : 'text-zinc-700 hover:bg-white hover:text-zinc-900'
                      }`}
                    >
                      {isLastPage ? (
                        <Plus className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                )}
              </>
            );
          })()}

          <div className={dividerClass} />

          {/* 9. Integrated Menu (Zoom/Rotate, Boards, Export, Dock Edge, Shortcuts, PWA) */}
          <button
            type="button"
            onClick={() => togglePopover('more')}
            title={
              sketchbookPager?.needsOsReconnect
                ? 'メニュー（OSフォルダ再接続が必要です）'
                : 'メニュー（表示・回転・冊子一覧・保存・配置切替・設定）'
            }
            aria-label="メニューを開く"
            aria-expanded={activePopover === 'more'}
            className={`relative ${
              isVertical
                ? 'w-[42px] h-[38px]'
                : isTouchDevice
                  ? 'w-[31px] h-[40px] sm:w-[40px] sm:h-[40px]'
                  : 'w-[36px] h-[40px] sm:w-[40px] sm:h-[40px]'
            } flex items-center justify-center rounded-xl transition-colors shrink-0 ${
              activePopover === 'more'
                ? 'bg-zinc-900 text-white'
                : 'text-zinc-700 hover:text-zinc-900 hover:bg-zinc-100'
            }`}
          >
            <MoreHorizontal className="w-[18px] h-[18px]" />
            {sketchbookPager?.needsOsReconnect && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-blue-600 ring-2 ring-white"
              />
            )}
          </button>
        </div>
      </nav>
    </>
  );
};
