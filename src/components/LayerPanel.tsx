import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {
  AlertTriangle,
  AlignJustify,
  ArrowDown,
  ArrowDownToLine,
  ArrowUp,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  CornerDownRight,
  Eraser,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Folder,
  FolderInput,
  FolderOpen,
  FolderOutput,
  FolderPlus,
  Grid3x3,
  Grip,
  GripVertical,
  ImagePlus,
  Layers,
  LayoutGrid,
  Lock,
  LockOpen,
  Pencil,
  Plus,
  Ruler,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {
  BoardGridSettings,
  BoardGridType,
  CANVAS_BG_PRESETS,
  GRID_COLOR_PRESETS,
  LAYER_BLEND_MODE_OPTIONS,
  LAYER_COLOR_TAGS,
  LayerBlendMode,
  LayerConfig,
  LayerDropPlacement,
  LayerId,
  MAX_LAYERS,
  MIN_LAYERS,
  collectEditableRasterLayerIdsFromSelection,
  collectLayerSubtreeRange,
  collectSelectedSubtreeIds,
  deduplicateSelectedLayerRoots,
  isLayerDescendantOf,
  isLayerEffectivelyLocked,
  isLayerEffectivelyVisible,
  layerNestingDepth,
  moveLayerBlockByDrop,
  moveLayerBlocksByDrop,
  normalizeLayerBlendMode,
} from '../types/board';

const INDENT_MARGIN_CLASSES = [
  'ml-0',
  'ml-3',
  'ml-6',
  'ml-9',
  'ml-12',
] as const;
const INDENT_LINE_LEFT_CLASSES = [
  'left-1',
  'left-4',
  'left-7',
  'left-10',
  'left-[52px]',
] as const;

function isHiddenByCollapsedAncestor(
  layer: LayerConfig,
  layers: readonly LayerConfig[]
): boolean {
  if (!layer.parentFolderId) return false;
  const byId = new Map<LayerId, LayerConfig>();
  for (const l of layers) byId.set(l.id, l);
  const visited = new Set<LayerId>([layer.id]);
  let curPid = layer.parentFolderId;
  while (curPid) {
    if (visited.has(curPid)) break;
    const parent = byId.get(curPid);
    if (!parent || !parent.isFolder) break;
    if (parent.folderExpanded === false) return true;
    visited.add(curPid);
    curPid = parent.parentFolderId ?? '';
  }
  return false;
}

const GRID_TYPE_OPTIONS: ReadonlyArray<{
  id: BoardGridType;
  label: string;
  icon: React.FC<{className?: string}>;
}> = [
  {id: 'grid', label: '方眼', icon: Grid3x3},
  {id: 'ruled', label: '横罫', icon: AlignJustify},
  {id: 'dot', label: 'ドット', icon: Grip},
];

const DRAG_ACTIVATION_DISTANCE_PX = 4;
const AUTO_SCROLL_EDGE_PX = 36;
const AUTO_SCROLL_MAX_SPEED_PX = 9;
const SPRING_EXPAND_DELAY_MS = 480;
const FOLDER_TOP_ZONE_RATIO = 0.25;
const FOLDER_BOTTOM_ZONE_RATIO = 0.75;
const DEPTH_SNAP_DEADZONE_PX = 10;
const DEPTH_SNAP_STEP_PX = 20;
const DEPTH_SNAP_HYSTERESIS_LEVELS = 0.65;

type LayerDropVisualKind =
  | 'lineBefore'
  | 'lineAfter'
  | 'intoFolder'
  | 'rootBottom';

interface ResolvedDropTarget {
  kind: LayerDropVisualKind;
  anchorRowId: LayerId | null;
  targetId: LayerId | null;
  placement: LayerDropPlacement;
  depth: number;
  hasMultiDepth?: boolean;
  targetLabel?: string;
  isCollapsedFolder?: boolean;
}

interface ActiveDragSession {
  pointerId: number;
  sourceId: LayerId;
  movedIds: LayerId[];
  sourceDisplayIdx: number;
  startX: number;
  startY: number;
  rowLeft: number;
  offsetY: number;
  rowWidth: number;
  currentX: number;
  currentY: number;
  activated: boolean;
  dropTarget: ResolvedDropTarget | null;
  lastBoundaryKey: string | null;
  lastChosenDepth: number | null;
  captureTarget: HTMLElement | null;
}

interface DragUiState {
  sourceId: LayerId;
  movedIds: LayerId[];
  dropTarget: ResolvedDropTarget | null;
  springExpandFolderId: LayerId | null;
  ghostLeft: number;
  ghostTop: number;
  ghostWidth: number;
}

interface LayerContextMenuState {
  layerId: LayerId;
  x: number;
  y: number;
}

function doesDropChangeLayers(
  layers: readonly LayerConfig[],
  movedIds: readonly LayerId[],
  targetId: LayerId | null,
  placement: LayerDropPlacement
): boolean {
  const next =
    movedIds.length > 1
      ? moveLayerBlocksByDrop(layers, movedIds, targetId, placement)
      : moveLayerBlockByDrop(layers, movedIds[0], targetId, placement);
  if (next.length !== layers.length) return true;
  for (let i = 0; i < layers.length; i++) {
    if (
      next[i].id !== layers[i].id ||
      (next[i].parentFolderId ?? '') !== (layers[i].parentFolderId ?? '')
    ) {
      return true;
    }
  }
  return false;
}

function isSameDropTarget(
  a: ResolvedDropTarget | null,
  b: ResolvedDropTarget | null
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.kind === b.kind &&
    a.anchorRowId === b.anchorRowId &&
    a.targetId === b.targetId &&
    a.placement === b.placement &&
    a.depth === b.depth &&
    Boolean(a.hasMultiDepth) === Boolean(b.hasMultiDepth)
  );
}

interface LayerPanelProps {
  layers: readonly LayerConfig[];
  activeLayerId: LayerId;
  selectedLayerIds?: readonly LayerId[];
  backgroundColor: string;
  grid: BoardGridSettings;
  onSelectLayer: (
    id: LayerId,
    mode?: 'single' | 'toggle' | 'range',
    orderedDisplayIds?: readonly LayerId[]
  ) => void;
  onAddLayer: () => void;
  onAddFolder?: () => void;
  onDuplicateLayer?: (id?: LayerId) => void;
  onOpenAdjustment?: (kind: 'color' | 'filter') => void;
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
  onToggleVisibility: (id: LayerId) => void;
  onToggleLock: (id: LayerId) => void;
  onChangeOpacity: (id: LayerId, opacity: number) => void;
  onChangeBlendMode?: (id: LayerId, blendMode: LayerBlendMode) => void;
  onToggleClip?: (id: LayerId) => void;
  onToggleAlphaLock?: (id: LayerId) => void;
  onToggleFolderExpanded?: (id: LayerId) => void;
  onChangeColorTag?: (id: LayerId, colorTag: string) => void;
  onRenameLayer: (id: LayerId, newName: string) => void;
  onClearLayer: (id: LayerId) => void;
  onRequestInsertImage: (id: LayerId) => void;
  onDropImagesOnLayer: (id: LayerId, files: FileList) => void;
  onChangeBackgroundColor: (color: string) => void;
  onUpdateGrid: (partial: Partial<BoardGridSettings>) => void;
  maxLayers?: number;
  memoryAdvisory?: string | null;
  onMergeLayerDown?: (id: LayerId) => void;
  onFlipLayerHorizontal?: () => void;
  mangaControls?: LayerPanelMangaControls;
  onOpenDrawingGuideModal?: (initialMode: 'grid' | 'proportion') => void;
  onClose?: () => void;
}

export interface LayerPanelMangaControls {
  isSpread: boolean;
  tomboEnabled: boolean;
  bindingDirection: 'rtl' | 'ltr';
  onToggleTombo: () => void;
  onOpenTomboModal: () => void;
  onToggleSpread: () => void;
  onOpenPanelTemplateModal: () => void;
  onCreateNameThreeLayers: () => void;
}

export const LayerPanel: React.FC<LayerPanelProps> = ({
  layers,
  activeLayerId,
  selectedLayerIds,
  backgroundColor,
  grid,
  onSelectLayer,
  onAddLayer,
  onAddFolder,
  onDuplicateLayer,
  onOpenAdjustment,
  getLayerThumbnail,
  layerThumbVersion = 0,
  onDeleteLayer,
  onMoveLayer,
  onReorderLayer,
  onMoveLayerByDrop,
  onMoveLayersByDrop,
  hasLayerPixels,
  onToggleVisibility,
  onToggleLock,
  onChangeOpacity,
  onChangeBlendMode,
  onToggleClip,
  onToggleAlphaLock,
  onToggleFolderExpanded,
  onChangeColorTag,
  onRenameLayer,
  onClearLayer,
  onRequestInsertImage,
  onDropImagesOnLayer,
  onChangeBackgroundColor,
  onUpdateGrid,
  maxLayers,
  memoryAdvisory,
  onMergeLayerDown,
  onFlipLayerHorizontal,
  mangaControls,
  onOpenDrawingGuideModal,
  onClose,
}) => {
  const [editingId, setEditingId] = useState<LayerId | null>(null);
  const [draftName, setDraftName] = useState('');
  const [confirmClearId, setConfirmClearId] = useState<LayerId | null>(null);
  const [deleteConfirmLayerId, setDeleteConfirmLayerId] =
    useState<LayerId | null>(null);
  const [dragOverLayerId, setDragOverLayerId] = useState<LayerId | null>(null);
  const [dragUi, setDragUi] = useState<DragUiState | null>(null);

  // Step 2: Collapsible search + color-tag filter, adjustment dropdown, context menu
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterColorTag, setFilterColorTag] = useState('');
  const [isAdjustMenuOpen, setIsAdjustMenuOpen] = useState(false);
  const [contextMenu, setContextMenu] = useState<LayerContextMenuState | null>(
    null
  );

  const adjustMenuRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const effectiveMaxLayers = maxLayers ?? MAX_LAYERS;

  const isFiltering =
    searchQuery.trim().length > 0 || filterColorTag.length > 0;

  // Base display order top-to-bottom: Top layer (N) -> ... -> Bottom layer (1)
  const visibleTreeLayers = useMemo(
    () =>
      [...layers]
        .reverse()
        .filter((l) => !isHiddenByCollapsedAncestor(l, layers)),
    [layers]
  );

  // Filtered display rows (includes ancestor folders of matched rows for tree context)
  const {orderedLayers, directMatchIds} = useMemo(() => {
    if (!isFiltering) {
      return {
        orderedLayers: visibleTreeLayers,
        directMatchIds: null as Set<LayerId> | null,
      };
    }
    const q = searchQuery.trim().toLowerCase();
    const byId = new Map<LayerId, LayerConfig>();
    for (const l of layers) byId.set(l.id, l);

    const matched = new Set<LayerId>();
    const include = new Set<LayerId>();
    for (const l of layers) {
      const nameOk = !q || l.name.toLowerCase().includes(q);
      const tagOk =
        !filterColorTag ||
        (l.colorTag ?? '').toLowerCase() === filterColorTag.toLowerCase();
      if (nameOk && tagOk) {
        matched.add(l.id);
        include.add(l.id);
        let pid = l.parentFolderId ?? '';
        const guard = new Set<LayerId>([l.id]);
        while (pid && !guard.has(pid)) {
          guard.add(pid);
          include.add(pid);
          pid = byId.get(pid)?.parentFolderId ?? '';
        }
      }
    }
    return {
      orderedLayers: [...layers].reverse().filter((l) => include.has(l.id)),
      directMatchIds: matched,
    };
  }, [filterColorTag, isFiltering, layers, searchQuery, visibleTreeLayers]);

  // Cached 32x24 (64x48 retina) raster thumbnails for visible normal layers
  const layerThumbnails = useMemo(() => {
    const map = new Map<LayerId, string | null>();
    if (!getLayerThumbnail) return map;
    for (const layer of orderedLayers) {
      if (layer.isFolder) continue;
      map.set(layer.id, getLayerThumbnail(layer.id));
    }
    return map;
    // layerThumbVersion intentionally invalidates thumbnails when pixels change
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [getLayerThumbnail, orderedLayers, layerThumbVersion]);

  const activeLayer =
    layers.find((l) => l.id === activeLayerId) ?? layers[0];
  const activeLayerIdx = layers.findIndex((l) => l.id === activeLayer.id);
  const isActiveFolder = Boolean(activeLayer.isFolder);
  const isActiveEffectivelyVisible = isLayerEffectivelyVisible(
    activeLayer,
    layers
  );
  const isActiveLocked = isLayerEffectivelyLocked(activeLayer, layers);

  // Multi-selection derived state (deduplicated roots + expanded subtrees)
  const effectiveSelectedIds = useMemo(() => {
    const validIds = new Set(layers.map((l) => l.id));
    const filtered = (selectedLayerIds ?? []).filter((id) => validIds.has(id));
    if (filtered.length === 0) return [activeLayer.id];
    if (!filtered.includes(activeLayer.id)) {
      return [...filtered, activeLayer.id];
    }
    return Array.from(new Set(filtered));
  }, [activeLayer.id, layers, selectedLayerIds]);

  const selectedIdSet = useMemo(
    () => new Set<LayerId>(effectiveSelectedIds),
    [effectiveSelectedIds]
  );
  const isMultiSelect = effectiveSelectedIds.length > 1;
  const selectedRoots = useMemo(
    () => deduplicateSelectedLayerRoots(effectiveSelectedIds, layers),
    [effectiveSelectedIds, layers]
  );
  const selectedSubtreeIds = useMemo(
    () => collectSelectedSubtreeIds(effectiveSelectedIds, layers),
    [effectiveSelectedIds, layers]
  );
  const editableAdjustmentRasterIds = useMemo(
    () =>
      collectEditableRasterLayerIdsFromSelection(effectiveSelectedIds, layers),
    [effectiveSelectedIds, layers]
  );
  const anySelectedSubtreeLocked = useMemo(() => {
    for (const l of layers) {
      if (
        selectedSubtreeIds.has(l.id) &&
        isLayerEffectivelyLocked(l, layers)
      ) {
        return true;
      }
    }
    return false;
  }, [layers, selectedSubtreeIds]);
  const unlockedSelectedRasterIds = useMemo(
    () =>
      layers
        .filter(
          (l) =>
            !l.isFolder &&
            selectedSubtreeIds.has(l.id) &&
            !isLayerEffectivelyLocked(l, layers)
        )
        .map((l) => l.id),
    [layers, selectedSubtreeIds]
  );

  const canAddLayer = layers.length < effectiveMaxLayers;
  const activeSubtree = collectLayerSubtreeRange(activeLayerIdx, layers);
  const duplicateNeededCount = isMultiSelect
    ? selectedSubtreeIds.size
    : Math.max(1, activeSubtree.end - activeSubtree.start);
  const canDuplicateActive =
    Boolean(onDuplicateLayer) &&
    layers.length + duplicateNeededCount <= effectiveMaxLayers;
  const canAdjustActive =
    Boolean(onOpenAdjustment) && editableAdjustmentRasterIds.length > 0;
  const canMoveUp = isMultiSelect
    ? !anySelectedSubtreeLocked && selectedRoots.length > 0
    : !isActiveLocked &&
      (activeLayerIdx < layers.length - 1 ||
        Boolean(activeLayer.parentFolderId));
  const canMoveDown = isMultiSelect
    ? !anySelectedSubtreeLocked && selectedRoots.length > 0
    : !isActiveLocked &&
      (activeSubtree.start > 0 || Boolean(activeLayer.parentFolderId));
  const lowerLayer =
    !isActiveFolder && activeLayerIdx > 0 ? layers[activeLayerIdx - 1] : null;
  const canMergeDown = isMultiSelect
    ? Boolean(onMergeLayerDown) &&
      !anySelectedSubtreeLocked &&
      selectedSubtreeIds.size >= 2
    : isActiveFolder
      ? Boolean(onMergeLayerDown) && !isActiveLocked
      : Boolean(onMergeLayerDown) &&
        !isActiveLocked &&
        lowerLayer !== null &&
        !lowerLayer.isFolder &&
        (lowerLayer.parentFolderId ?? '') ===
          (activeLayer.parentFolderId ?? '') &&
        !isLayerEffectivelyLocked(lowerLayer, layers);
  const canFlipActive =
    Boolean(onFlipLayerHorizontal) && unlockedSelectedRasterIds.length > 0;
  const canClearActive = unlockedSelectedRasterIds.length > 0;
  const canDeleteActive = isMultiSelect
    ? !anySelectedSubtreeLocked &&
      layers.length - selectedSubtreeIds.size >= MIN_LAYERS
    : layers.length > MIN_LAYERS && !isActiveLocked;

  const deleteTargetIdx = deleteConfirmLayerId
    ? layers.findIndex((l) => l.id === deleteConfirmLayerId)
    : -1;
  const deleteTargetLayer =
    deleteTargetIdx >= 0 ? layers[deleteTargetIdx] : null;
  const isMultiDeleteConfirm =
    Boolean(deleteTargetLayer) &&
    isMultiSelect &&
    selectedIdSet.has(deleteTargetLayer!.id);
  const deleteTargetSubtree =
    deleteTargetIdx >= 0
      ? collectLayerSubtreeRange(deleteTargetIdx, layers)
      : {start: 0, end: 0};
  const deleteTargetDescendantCount = deleteTargetLayer?.isFolder
    ? Math.max(0, deleteTargetSubtree.end - deleteTargetSubtree.start - 1)
    : 0;
  const canDeleteTargetSubtree = isMultiDeleteConfirm
    ? layers.length - selectedSubtreeIds.size >= MIN_LAYERS
    : layers.length - (deleteTargetDescendantCount + 1) >= MIN_LAYERS;
  const deleteTargetHasPixels = isMultiDeleteConfirm
    ? Array.from(selectedSubtreeIds).some((id) => hasLayerPixels(id))
    : deleteTargetLayer
      ? hasLayerPixels(deleteTargetLayer.id)
      : false;

  // Close adjustment dropdown when no editable raster layers remain in selection
  useEffect(() => {
    if (!canAdjustActive && isAdjustMenuOpen) {
      setIsAdjustMenuOpen(false);
    }
  }, [canAdjustActive, isAdjustMenuOpen]);

  useEffect(() => {
    if (!isAdjustMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        adjustMenuRef.current &&
        !adjustMenuRef.current.contains(e.target as Node)
      ) {
        setIsAdjustMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsAdjustMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isAdjustMenuOpen]);

  // Close context menu on outside click / scroll / Escape
  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setContextMenu(null);
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', close);
    };
  }, [contextMenu]);

  // Focus search input when toggled open
  useEffect(() => {
    if (isSearchOpen) {
      requestAnimationFrame(() => searchInputRef.current?.focus());
    }
  }, [isSearchOpen]);

  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const rootDropZoneRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef<Map<LayerId, HTMLDivElement>>(new Map());
  const orderedLayersRef = useRef<LayerConfig[]>(orderedLayers);
  orderedLayersRef.current = orderedLayers;
  const allLayersRef = useRef<readonly LayerConfig[]>(layers);
  allLayersRef.current = layers;
  const onReorderLayerRef = useRef(onReorderLayer);
  onReorderLayerRef.current = onReorderLayer;
  const onMoveLayerByDropRef = useRef(onMoveLayerByDrop);
  onMoveLayerByDropRef.current = onMoveLayerByDrop;
  const onMoveLayersByDropRef = useRef(onMoveLayersByDrop);
  onMoveLayersByDropRef.current = onMoveLayersByDrop;
  const selectedIdSetRef = useRef(selectedIdSet);
  selectedIdSetRef.current = selectedIdSet;
  const selectedRootsRef = useRef(selectedRoots);
  selectedRootsRef.current = selectedRoots;
  const onToggleFolderExpandedRef = useRef(onToggleFolderExpanded);
  onToggleFolderExpandedRef.current = onToggleFolderExpanded;

  const dragSessionRef = useRef<ActiveDragSession | null>(null);
  const autoScrollRafRef = useRef<number | null>(null);
  const springExpandRef = useRef<{
    folderId: LayerId;
    timerId: number;
  } | null>(null);
  const justDraggedRef = useRef(false);
  const cleanupListenersRef = useRef<(() => void) | null>(null);
  const bodyPrevStyleRef = useRef<{
    userSelect: string;
    cursor: string;
  } | null>(null);

  const clearSpringExpand = useCallback(() => {
    if (springExpandRef.current) {
      window.clearTimeout(springExpandRef.current.timerId);
      springExpandRef.current = null;
    }
  }, []);

  const computeDropTarget = useCallback(
    (
      clientX: number,
      clientY: number,
      session: ActiveDragSession
    ): ResolvedDropTarget | null => {
      const items = orderedLayersRef.current;
      const allLayers = allLayersRef.current;
      const movedIds = session.movedIds;
      if (items.length === 0 || movedIds.length === 0) return null;

      const byId = new Map<LayerId, LayerConfig>();
      for (const l of allLayers) byId.set(l.id, l);

      const movedSubtreeSet = collectSelectedSubtreeIds(movedIds, allLayers);
      const isSelfOrDescendant = (id: LayerId): boolean =>
        movedSubtreeSet.has(id);

      const parentLabelFor = (parentId: string): string => {
        if (!parentId) return 'ルート';
        return byId.get(parentId)?.name ?? 'フォルダ';
      };

      const listRect = listContainerRef.current?.getBoundingClientRect() ?? null;

      // Dedicated bottom root-escape drop strip
      const rootZoneEl = rootDropZoneRef.current;
      if (rootZoneEl) {
        const rzRect = rootZoneEl.getBoundingClientRect();
        if (clientY >= rzRect.top - 2) {
          session.lastBoundaryKey = 'rootBottom';
          session.lastChosenDepth = 0;
          if (
            !doesDropChangeLayers(allLayers, movedIds, null, 'toRootBottom')
          ) {
            return null;
          }
          return {
            kind: 'rootBottom',
            anchorRowId: null,
            targetId: null,
            placement: 'toRootBottom',
            depth: 0,
            targetLabel: 'ルート',
          };
        }
      }

      // Boundary gaps with horizontal X-snap across ending ancestor folders
      const resolveBoundaryGap = (
        prevIdx: number,
        nextIdx: number,
        baseDepth: number,
        anchorKind: 'lineBefore' | 'lineAfter',
        anchorRowId: LayerId
      ): ResolvedDropTarget | null => {
        const prevRow = prevIdx >= 0 ? items[prevIdx] : null;
        const nextRow =
          nextIdx >= 0 && nextIdx < items.length ? items[nextIdx] : null;

        let effectiveNextRow: LayerConfig | null = null;
        if (nextIdx >= 0) {
          for (let k = nextIdx; k < items.length; k++) {
            if (!isSelfOrDescendant(items[k].id)) {
              effectiveNextRow = items[k];
              break;
            }
          }
        }

        const rawCandidates: Array<{
          targetId: LayerId;
          placement: LayerDropPlacement;
          depth: number;
          parentLabel: string;
        }> = [];

        if (prevRow) {
          const prevDepth = layerNestingDepth(prevRow.id, allLayers);
          if (prevRow.isFolder && prevRow.folderExpanded !== false) {
            if (!isSelfOrDescendant(prevRow.id)) {
              rawCandidates.push({
                targetId: prevRow.id,
                placement: 'intoFolder',
                depth: prevDepth + 1,
                parentLabel: prevRow.name,
              });
            }
          } else if (!isSelfOrDescendant(prevRow.id)) {
            rawCandidates.push({
              targetId: prevRow.id,
              placement: 'belowTarget',
              depth: prevDepth,
              parentLabel: parentLabelFor(prevRow.parentFolderId ?? ''),
            });
          }

          let ancestor: LayerConfig | undefined =
            prevRow.isFolder && prevRow.folderExpanded !== false
              ? prevRow
              : prevRow.parentFolderId
                ? byId.get(prevRow.parentFolderId)
                : undefined;

          const visitedAnc = new Set<LayerId>();
          while (ancestor && ancestor.isFolder && !visitedAnc.has(ancestor.id)) {
            visitedAnc.add(ancestor.id);
            if (
              effectiveNextRow &&
              isLayerDescendantOf(effectiveNextRow.id, ancestor.id, allLayers)
            ) {
              break;
            }
            if (!isSelfOrDescendant(ancestor.id)) {
              rawCandidates.push({
                targetId: ancestor.id,
                placement: 'belowTarget',
                depth: layerNestingDepth(ancestor.id, allLayers),
                parentLabel: parentLabelFor(ancestor.parentFolderId ?? ''),
              });
            }
            const nextPid: string = ancestor.parentFolderId ?? '';
            ancestor = nextPid ? byId.get(nextPid) : undefined;
          }
        }

        if (nextRow && !isSelfOrDescendant(nextRow.id)) {
          const nextDepth = layerNestingDepth(nextRow.id, allLayers);
          if (!rawCandidates.some((c) => c.depth === nextDepth)) {
            rawCandidates.push({
              targetId: nextRow.id,
              placement: 'aboveTarget',
              depth: nextDepth,
              parentLabel: parentLabelFor(nextRow.parentFolderId ?? ''),
            });
          }
        }

        const byDepth = new Map<
          number,
          {
            targetId: LayerId;
            placement: LayerDropPlacement;
            depth: number;
            parentLabel: string;
          }
        >();
        for (const c of rawCandidates) {
          if (byDepth.has(c.depth)) continue;
          if (
            !doesDropChangeLayers(allLayers, movedIds, c.targetId, c.placement)
          ) {
            continue;
          }
          byDepth.set(c.depth, c);
        }

        const candidates = Array.from(byDepth.values()).sort(
          (a, b) => a.depth - b.depth
        );
        if (candidates.length === 0) {
          session.lastBoundaryKey = null;
          session.lastChosenDepth = null;
          return null;
        }

        const boundaryKey = `${prevRow?.id ?? 'TOP'}|${nextRow?.id ?? 'BOT'}`;

        if (candidates.length === 1) {
          const only = candidates[0];
          session.lastBoundaryKey = boundaryKey;
          session.lastChosenDepth = only.depth;
          return {
            kind: anchorKind,
            anchorRowId,
            targetId: only.targetId,
            placement: only.placement,
            depth: only.depth,
            hasMultiDepth: false,
            targetLabel: only.parentLabel,
          };
        }

        let desiredDepthFloat: number;
        if (listRect && clientX <= listRect.left + 10) {
          desiredDepthFloat = candidates[0].depth;
        } else {
          const dx = clientX - session.startX;
          const signedShift =
            dx > 0
              ? Math.max(0, dx - DEPTH_SNAP_DEADZONE_PX) / DEPTH_SNAP_STEP_PX
              : Math.min(0, dx + DEPTH_SNAP_DEADZONE_PX) / DEPTH_SNAP_STEP_PX;
          desiredDepthFloat = baseDepth + signedShift;
        }

        let targetDepth = Math.round(desiredDepthFloat);
        if (
          session.lastBoundaryKey === boundaryKey &&
          session.lastChosenDepth !== null &&
          byDepth.has(session.lastChosenDepth)
        ) {
          if (
            Math.abs(desiredDepthFloat - session.lastChosenDepth) <
            DEPTH_SNAP_HYSTERESIS_LEVELS
          ) {
            targetDepth = session.lastChosenDepth;
          }
        }

        let chosen = candidates[0];
        let bestDist = Math.abs(chosen.depth - targetDepth);
        for (let k = 1; k < candidates.length; k++) {
          const dist = Math.abs(candidates[k].depth - targetDepth);
          if (dist < bestDist) {
            chosen = candidates[k];
            bestDist = dist;
          }
        }

        session.lastBoundaryKey = boundaryKey;
        session.lastChosenDepth = chosen.depth;
        return {
          kind: anchorKind,
          anchorRowId,
          targetId: chosen.targetId,
          placement: chosen.placement,
          depth: chosen.depth,
          hasMultiDepth: true,
          targetLabel: chosen.parentLabel,
        };
      };

      const rects: Array<{idx: number; row: LayerConfig; rect: DOMRect}> = [];
      for (let i = 0; i < items.length; i++) {
        const el = rowRefs.current.get(items[i].id);
        if (!el) continue;
        rects.push({idx: i, row: items[i], rect: el.getBoundingClientRect()});
      }
      if (rects.length === 0) return null;

      if (clientY < rects[0].rect.top) {
        const first = rects[0];
        return resolveBoundaryGap(
          -1,
          first.idx,
          layerNestingDepth(first.row.id, allLayers),
          'lineBefore',
          first.row.id
        );
      }

      const last = rects[rects.length - 1];
      if (clientY > last.rect.bottom) {
        if (clientY > last.rect.bottom + 14) {
          session.lastBoundaryKey = 'rootBottom';
          session.lastChosenDepth = 0;
          if (
            !doesDropChangeLayers(allLayers, movedIds, null, 'toRootBottom')
          ) {
            return null;
          }
          return {
            kind: 'rootBottom',
            anchorRowId: null,
            targetId: null,
            placement: 'toRootBottom',
            depth: 0,
            targetLabel: 'ルート',
          };
        }
        const lastDepth = layerNestingDepth(last.row.id, allLayers);
        const baseDepth =
          last.row.isFolder && last.row.folderExpanded !== false
            ? lastDepth + 1
            : lastDepth;
        return resolveBoundaryGap(
          last.idx,
          items.length,
          baseDepth,
          'lineAfter',
          last.row.id
        );
      }

      for (let r = 0; r < rects.length; r++) {
        const entry = rects[r];
        const {idx, row, rect} = entry;

        if (clientY < rect.top && r > 0) {
          const prevEntry = rects[r - 1];
          const prevDepth = layerNestingDepth(prevEntry.row.id, allLayers);
          const baseDepth =
            prevEntry.row.isFolder && prevEntry.row.folderExpanded !== false
              ? prevDepth + 1
              : prevDepth;
          return resolveBoundaryGap(
            prevEntry.idx,
            idx,
            baseDepth,
            'lineAfter',
            prevEntry.row.id
          );
        }

        if (clientY <= rect.bottom) {
          const frac = (clientY - rect.top) / Math.max(1, rect.height);
          const rowDepth = layerNestingDepth(row.id, allLayers);

          if (row.isFolder) {
            if (frac < FOLDER_TOP_ZONE_RATIO) {
              return resolveBoundaryGap(
                idx - 1,
                idx,
                rowDepth,
                'lineBefore',
                row.id
              );
            }
            if (frac <= FOLDER_BOTTOM_ZONE_RATIO) {
              session.lastBoundaryKey = null;
              session.lastChosenDepth = null;
              if (isSelfOrDescendant(row.id)) return null;
              if (
                !doesDropChangeLayers(allLayers, movedIds, row.id, 'intoFolder')
              ) {
                return null;
              }
              return {
                kind: 'intoFolder',
                anchorRowId: row.id,
                targetId: row.id,
                placement: 'intoFolder',
                depth: rowDepth + 1,
                targetLabel: row.name,
                isCollapsedFolder: row.folderExpanded === false,
              };
            }
            const baseDepth =
              row.folderExpanded !== false ? rowDepth + 1 : rowDepth;
            return resolveBoundaryGap(
              idx,
              idx + 1,
              baseDepth,
              'lineAfter',
              row.id
            );
          }

          if (frac < 0.5) {
            return resolveBoundaryGap(
              idx - 1,
              idx,
              rowDepth,
              'lineBefore',
              row.id
            );
          }
          return resolveBoundaryGap(
            idx,
            idx + 1,
            rowDepth,
            'lineAfter',
            row.id
          );
        }
      }

      return null;
    },
    []
  );

  const syncSpringExpandTimer = useCallback(
    (dropTarget: ResolvedDropTarget | null) => {
      if (
        dropTarget?.kind === 'intoFolder' &&
        dropTarget.targetId &&
        dropTarget.isCollapsedFolder &&
        onToggleFolderExpandedRef.current
      ) {
        const folderId = dropTarget.targetId;
        if (springExpandRef.current?.folderId === folderId) {
          return;
        }
        clearSpringExpand();
        const timerId = window.setTimeout(() => {
          springExpandRef.current = null;
          const cur = dragSessionRef.current;
          if (!cur || !cur.activated) return;
          const liveFolder = allLayersRef.current.find(
            (l) => l.id === folderId
          );
          if (
            !liveFolder ||
            !liveFolder.isFolder ||
            liveFolder.folderExpanded !== false
          ) {
            return;
          }
          onToggleFolderExpandedRef.current?.(folderId);
          requestAnimationFrame(() => {
            const active = dragSessionRef.current;
            if (!active || !active.activated) return;
            const refreshed = computeDropTarget(
              active.currentX,
              active.currentY,
              active
            );
            active.dropTarget = refreshed;
            setDragUi((prev) =>
              prev
                ? {
                    ...prev,
                    dropTarget: refreshed,
                    springExpandFolderId: null,
                  }
                : prev
            );
          });
        }, SPRING_EXPAND_DELAY_MS);
        springExpandRef.current = {folderId, timerId};
        return;
      }
      clearSpringExpand();
    },
    [clearSpringExpand, computeDropTarget]
  );

  const stopAutoScroll = useCallback(() => {
    if (autoScrollRafRef.current !== null) {
      cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
  }, []);

  const restoreBodyDragStyles = useCallback(() => {
    if (bodyPrevStyleRef.current && typeof document !== 'undefined') {
      document.body.style.userSelect = bodyPrevStyleRef.current.userSelect;
      document.body.style.cursor = bodyPrevStyleRef.current.cursor;
      bodyPrevStyleRef.current = null;
    }
  }, []);

  const cancelLayerDrag = useCallback(() => {
    stopAutoScroll();
    clearSpringExpand();
    const session = dragSessionRef.current;
    if (session?.captureTarget) {
      try {
        if (session.captureTarget.hasPointerCapture(session.pointerId)) {
          session.captureTarget.releasePointerCapture(session.pointerId);
        }
      } catch {
        // Ignore if capture was already released or unsupported
      }
    }
    dragSessionRef.current = null;
    if (cleanupListenersRef.current) {
      const teardown = cleanupListenersRef.current;
      cleanupListenersRef.current = null;
      teardown();
    }
    restoreBodyDragStyles();
    setDragUi(null);
  }, [clearSpringExpand, restoreBodyDragStyles, stopAutoScroll]);

  useEffect(() => {
    return () => {
      cancelLayerDrag();
    };
  }, [cancelLayerDrag]);

  const startAutoScrollLoop = useCallback(() => {
    if (autoScrollRafRef.current !== null) return;
    const step = () => {
      const session = dragSessionRef.current;
      if (!session || !session.activated) {
        autoScrollRafRef.current = null;
        return;
      }
      const listEl = listContainerRef.current;
      if (listEl && listEl.scrollHeight > listEl.clientHeight + 1) {
        const rect = listEl.getBoundingClientRect();
        let delta = 0;
        if (session.currentY < rect.top + AUTO_SCROLL_EDGE_PX) {
          const intensity = Math.min(
            1,
            Math.max(
              0,
              (rect.top + AUTO_SCROLL_EDGE_PX - session.currentY) /
                AUTO_SCROLL_EDGE_PX
            )
          );
          if (listEl.scrollTop > 0) {
            delta = -Math.max(2, intensity * AUTO_SCROLL_MAX_SPEED_PX);
          }
        } else if (session.currentY > rect.bottom - AUTO_SCROLL_EDGE_PX) {
          const intensity = Math.min(
            1,
            Math.max(
              0,
              (session.currentY - (rect.bottom - AUTO_SCROLL_EDGE_PX)) /
                AUTO_SCROLL_EDGE_PX
            )
          );
          if (listEl.scrollTop < listEl.scrollHeight - listEl.clientHeight) {
            delta = Math.max(2, intensity * AUTO_SCROLL_MAX_SPEED_PX);
          }
        }
        if (delta !== 0) {
          listEl.scrollTop += delta;
          const nextTarget = computeDropTarget(
            session.currentX,
            session.currentY,
            session
          );
          if (!isSameDropTarget(nextTarget, session.dropTarget)) {
            session.dropTarget = nextTarget;
            syncSpringExpandTimer(nextTarget);
            setDragUi((prev) =>
              prev
                ? {
                    ...prev,
                    dropTarget: nextTarget,
                    springExpandFolderId:
                      springExpandRef.current?.folderId ?? null,
                  }
                : prev
            );
          }
        }
      }
      autoScrollRafRef.current = requestAnimationFrame(step);
    };
    autoScrollRafRef.current = requestAnimationFrame(step);
  }, [computeDropTarget, syncSpringExpandTimer]);

  const handleGripPointerDown = useCallback(
    (
      e: React.PointerEvent<HTMLDivElement>,
      layer: LayerConfig,
      displayIdx: number
    ) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (
        isFiltering ||
        isLayerEffectivelyLocked(layer, allLayersRef.current) ||
        editingId === layer.id ||
        allLayersRef.current.length <= 1
      ) {
        return;
      }
      e.stopPropagation();
      setContextMenu(null);
      cancelLayerDrag();

      const rowEl = rowRefs.current.get(layer.id);
      const rowRect = rowEl?.getBoundingClientRect();
      const gripTarget = e.currentTarget;

      try {
        gripTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable
      }

      const curSelectedSet = selectedIdSetRef.current;
      const curSelectedRoots = selectedRootsRef.current;
      const isDraggingMulti =
        curSelectedSet.has(layer.id) && curSelectedRoots.length > 1;
      const movedIds: LayerId[] = isDraggingMulti
        ? curSelectedRoots.filter((rid) => {
            const obj = allLayersRef.current.find((l) => l.id === rid);
            return obj && !isLayerEffectivelyLocked(obj, allLayersRef.current);
          })
        : [layer.id];
      if (movedIds.length === 0) return;

      const session: ActiveDragSession = {
        pointerId: e.pointerId,
        sourceId: layer.id,
        movedIds,
        sourceDisplayIdx: displayIdx,
        startX: e.clientX,
        startY: e.clientY,
        rowLeft: rowRect ? rowRect.left : e.clientX - 16,
        offsetY: rowRect ? e.clientY - rowRect.top : 22,
        rowWidth: rowRect ? rowRect.width : 268,
        currentX: e.clientX,
        currentY: e.clientY,
        activated: false,
        dropTarget: null,
        lastBoundaryKey: null,
        lastChosenDepth: null,
        captureTarget: gripTarget,
      };
      dragSessionRef.current = session;

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const cur = dragSessionRef.current;
        if (!cur || moveEvent.pointerId !== cur.pointerId) return;

        cur.currentX = moveEvent.clientX;
        cur.currentY = moveEvent.clientY;

        if (!cur.activated) {
          const dist = Math.hypot(
            moveEvent.clientX - cur.startX,
            moveEvent.clientY - cur.startY
          );
          if (dist < DRAG_ACTIVATION_DISTANCE_PX) return;
          cur.activated = true;
          if (typeof document !== 'undefined' && !bodyPrevStyleRef.current) {
            bodyPrevStyleRef.current = {
              userSelect: document.body.style.userSelect,
              cursor: document.body.style.cursor,
            };
            document.body.style.userSelect = 'none';
            document.body.style.cursor = 'grabbing';
          }
          startAutoScrollLoop();
        }

        const nextTarget = computeDropTarget(
          moveEvent.clientX,
          moveEvent.clientY,
          cur
        );
        cur.dropTarget = nextTarget;
        syncSpringExpandTimer(nextTarget);

        const subtleDx = Math.max(
          -36,
          Math.min(36, (moveEvent.clientX - cur.startX) * 0.35)
        );
        setDragUi({
          sourceId: cur.sourceId,
          movedIds: cur.movedIds,
          dropTarget: nextTarget,
          springExpandFolderId: springExpandRef.current?.folderId ?? null,
          ghostLeft: cur.rowLeft + subtleDx,
          ghostTop: moveEvent.clientY - cur.offsetY,
          ghostWidth: cur.rowWidth,
        });
      };

      const handlePointerUp = (upEvent: PointerEvent) => {
        const cur = dragSessionRef.current;
        if (!cur || upEvent.pointerId !== cur.pointerId) return;

        const wasActivated = cur.activated;
        const sourceId = cur.sourceId;
        const movedIdsForDrop = cur.movedIds;
        const finalTarget = wasActivated
          ? computeDropTarget(upEvent.clientX, upEvent.clientY, cur)
          : null;

        cancelLayerDrag();

        if (!wasActivated || !finalTarget) return;

        justDraggedRef.current = true;
        requestAnimationFrame(() => {
          justDraggedRef.current = false;
        });

        const sourceLayer = allLayersRef.current.find((l) => l.id === sourceId);
        if (
          !sourceLayer ||
          isLayerEffectivelyLocked(sourceLayer, allLayersRef.current)
        ) {
          return;
        }

        if (movedIdsForDrop.length > 1 && onMoveLayersByDropRef.current) {
          onMoveLayersByDropRef.current(
            movedIdsForDrop,
            finalTarget.targetId,
            finalTarget.placement
          );
          return;
        }

        if (onMoveLayerByDropRef.current) {
          onMoveLayerByDropRef.current(
            sourceId,
            finalTarget.targetId,
            finalTarget.placement
          );
          return;
        }

        if (finalTarget.targetId) {
          const idx = allLayersRef.current.findIndex(
            (l) => l.id === finalTarget.targetId
          );
          if (idx >= 0) {
            onReorderLayerRef.current(sourceId, idx);
          }
        }
      };

      const handlePointerCancel = (cancelEvent: PointerEvent) => {
        const cur = dragSessionRef.current;
        if (!cur || cancelEvent.pointerId !== cur.pointerId) return;
        cancelLayerDrag();
      };

      const handleKeyDown = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key === 'Escape') {
          keyEvent.preventDefault();
          cancelLayerDrag();
        }
      };

      const handleWindowBlur = () => {
        cancelLayerDrag();
      };

      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', handlePointerUp);
      window.addEventListener('pointercancel', handlePointerCancel);
      window.addEventListener('keydown', handleKeyDown);
      window.addEventListener('blur', handleWindowBlur);

      cleanupListenersRef.current = () => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', handlePointerUp);
        window.removeEventListener('pointercancel', handlePointerCancel);
        window.removeEventListener('keydown', handleKeyDown);
        window.removeEventListener('blur', handleWindowBlur);
      };
    },
    [
      cancelLayerDrag,
      computeDropTarget,
      editingId,
      isFiltering,
      startAutoScrollLoop,
      syncSpringExpandTimer,
    ]
  );

  const draggedLayer = dragUi
    ? (layers.find((l) => l.id === dragUi.sourceId) ?? null)
    : null;
  const draggedSubtreeCount = (() => {
    if (!draggedLayer || !draggedLayer.isFolder) return 0;
    const idx = layers.findIndex((l) => l.id === draggedLayer.id);
    if (idx < 0) return 0;
    const {start, end} = collectLayerSubtreeRange(idx, layers);
    return Math.max(0, end - start - 1);
  })();

  const startEditing = (layer: LayerConfig) => {
    setEditingId(layer.id);
    setDraftName(layer.name);
  };

  const commitEdit = () => {
    if (!editingId) return;
    const trimmed = draftName.trim();
    if (trimmed.length > 0) {
      onRenameLayer(editingId, trimmed.slice(0, 24));
    }
    setEditingId(null);
  };

  const openRowContextMenu = (
    e: React.MouseEvent<HTMLDivElement>,
    layer: LayerConfig
  ) => {
    e.preventDefault();
    e.stopPropagation();
    onSelectLayer(layer.id);
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1024;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 768;
    const menuW = 204;
    const menuH = 260;
    const clampedX = Math.max(8, Math.min(e.clientX, vw - menuW - 8));
    const clampedY = Math.max(8, Math.min(e.clientY, vh - menuH - 8));
    setContextMenu({layerId: layer.id, x: clampedX, y: clampedY});
  };

  // Context menu target resolution
  const contextTarget = contextMenu
    ? (layers.find((l) => l.id === contextMenu.layerId) ?? null)
    : null;
  const contextMeta = useMemo(() => {
    if (!contextTarget) return null;
    const idx = layers.findIndex((l) => l.id === contextTarget.id);
    if (idx < 0) return null;
    const locked = isLayerEffectivelyLocked(contextTarget, layers);
    const subtree = collectLayerSubtreeRange(idx, layers);
    const subtreeCount = Math.max(1, subtree.end - subtree.start);
    const canDup =
      Boolean(onDuplicateLayer) &&
      layers.length + subtreeCount <= effectiveMaxLayers;
    const canMoveOut =
      Boolean(onMoveLayerByDrop) &&
      !locked &&
      Boolean(contextTarget.parentFolderId);

    // Find a folder directly above in display order (higher stack index in same parent)
    let aboveFolder: LayerConfig | null = null;
    if (onMoveLayerByDrop && !locked) {
      const parentPid = contextTarget.parentFolderId ?? '';
      for (let i = idx + 1; i < layers.length; i++) {
        const cand = layers[i];
        if ((cand.parentFolderId ?? '') === parentPid) {
          if (
            cand.isFolder &&
            cand.id !== contextTarget.id &&
            !isLayerDescendantOf(cand.id, contextTarget.id, layers)
          ) {
            aboveFolder = cand;
          }
          break;
        }
      }
    }

    const below =
      !contextTarget.isFolder && idx > 0 ? layers[idx - 1] : null;
    const canMerge = contextTarget.isFolder
      ? Boolean(onMergeLayerDown) && !locked
      : Boolean(onMergeLayerDown) &&
        !locked &&
        below !== null &&
        !below.isFolder &&
        (below.parentFolderId ?? '') === (contextTarget.parentFolderId ?? '') &&
        !isLayerEffectivelyLocked(below, layers);

    return {
      locked,
      canDup,
      canMoveOut,
      aboveFolder,
      canMerge,
      canClear: !contextTarget.isFolder && !locked,
      canDelete: layers.length > MIN_LAYERS && !locked,
    };
  }, [
    contextTarget,
    effectiveMaxLayers,
    layers,
    onDuplicateLayer,
    onMergeLayerDown,
    onMoveLayerByDrop,
  ]);

  const canInsertImageOnActive =
    isActiveEffectivelyVisible &&
    !isActiveLocked &&
    (!isActiveFolder || layers.length < effectiveMaxLayers);

  return (
    <div className="w-[340px] sm:w-[396px] max-w-[calc(100vw-24px)] max-h-[calc(100dvh-112px)] flex flex-col overflow-hidden rounded-2xl bg-white/96 backdrop-blur-md border border-zinc-200/90 shadow-xl shadow-zinc-900/10 text-zinc-900">
      {/* Header: Title + N/50 + Multi-Select Count + Search Toggle + Close */}
      <div className="shrink-0 flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-zinc-100 bg-white/96">
        <div className="flex items-baseline gap-2 min-w-0">
          <h2 className="text-sm font-semibold tracking-tight text-zinc-900 whitespace-nowrap">
            レイヤー
          </h2>
          <span className="text-[11px] font-mono tabular-nums text-zinc-500 whitespace-nowrap">
            {layers.length} / {effectiveMaxLayers}
          </span>
          {isMultiSelect && (
            <span className="text-[11px] font-mono tabular-nums font-semibold text-sky-700 whitespace-nowrap">
              {effectiveSelectedIds.length}選択
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            aria-pressed={isSearchOpen}
            onClick={() => setIsSearchOpen((v) => !v)}
            title="レイヤー名・カラータグで絞り込み"
            className={`relative min-h-[34px] px-2.5 flex items-center justify-center gap-1 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              isSearchOpen || isFiltering
                ? 'border-zinc-900 bg-zinc-900 text-white'
                : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900'
            }`}
          >
            <Search className="w-3.5 h-3.5 shrink-0" />
            <span>検索</span>
            {isFiltering && !isSearchOpen && (
              <span
                aria-hidden="true"
                className="w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0"
              />
            )}
          </button>

          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="レイヤーパネルを閉じる"
              className="min-w-[36px] min-h-[36px] -mr-1 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3.5 pt-2.5 pb-4">
        {/* High-Resolution / High-Layer Memory Advisory */}
        {memoryAdvisory && (
          <div className="mb-2 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50/90 px-2.5 py-2 text-[11px] leading-snug text-amber-900">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
            <span>{memoryAdvisory}</span>
          </div>
        )}

        {/* Compact 1-Row Icon-Only Action Bar with Vertical Group Separators */}
        <div className="space-y-1.5 mb-2">
          <div
            role="toolbar"
            aria-label="レイヤー操作バー"
            className="flex items-center gap-0.5 rounded-xl border border-zinc-200/80 bg-zinc-50/70 p-1"
          >
            {/* Group 1: [+層] [+フォルダ] [複製] */}
            <button
              type="button"
              disabled={!canAddLayer}
              onClick={onAddLayer}
              aria-label="新しいレイヤーを追加"
              title={
                canAddLayer
                  ? '新しいレイヤーを追加'
                  : `レイヤーは最大 ${effectiveMaxLayers} 枚までです`
              }
              className={`flex-1 min-w-[26px] h-[30px] flex items-center justify-center rounded-lg transition-colors ${
                canAddLayer
                  ? 'bg-zinc-900 text-white hover:bg-zinc-800 active:scale-[0.97]'
                  : 'bg-zinc-100 text-zinc-400 cursor-not-allowed'
              }`}
            >
              <Plus className="w-4 h-4" />
            </button>

            <button
              type="button"
              disabled={!canAddLayer || !onAddFolder}
              onClick={() => onAddFolder?.()}
              aria-label={isMultiSelect ? '選択項目をフォルダ化' : '新しいフォルダを作成'}
              title={
                canAddLayer
                  ? isMultiSelect
                    ? `選択中の${effectiveSelectedIds.length}件を新規フォルダにまとめて格納`
                    : '新しいフォルダを作成'
                  : `最大 ${effectiveMaxLayers} 個までです`
              }
              className={`flex-1 min-w-[26px] h-[30px] flex items-center justify-center rounded-lg transition-colors ${
                canAddLayer && onAddFolder
                  ? isMultiSelect
                    ? 'bg-sky-100 text-sky-900 hover:bg-sky-200/80 active:scale-[0.97]'
                    : 'text-zinc-700 hover:bg-white hover:text-zinc-950 hover:shadow-2xs active:scale-[0.97]'
                  : 'text-zinc-300 cursor-not-allowed'
              }`}
            >
              <FolderPlus className="w-4 h-4" />
            </button>

            <button
              type="button"
              disabled={!canDuplicateActive}
              onClick={() => onDuplicateLayer?.(activeLayer.id)}
              aria-label="選択項目を複製"
              title={
                canDuplicateActive
                  ? isMultiSelect
                    ? `選択中の${effectiveSelectedIds.length}件を一括複製 (Cmd/Ctrl+J)`
                    : isActiveFolder
                      ? `${activeLayer.name} を中身ごと複製 (Cmd/Ctrl+J)`
                      : `${activeLayer.name} を複製 (Cmd/Ctrl+J)`
                  : `上限（${effectiveMaxLayers}個）を超えるため複製できません`
              }
              className={`flex-1 min-w-[26px] h-[30px] flex items-center justify-center rounded-lg transition-colors ${
                canDuplicateActive
                  ? 'text-zinc-700 hover:bg-white hover:text-zinc-950 hover:shadow-2xs active:scale-[0.97]'
                  : 'text-zinc-300 cursor-not-allowed'
              }`}
            >
              <Copy className="w-3.5 h-3.5" />
            </button>

            <span aria-hidden="true" className="w-px h-4 bg-zinc-200/90 mx-0.5 shrink-0" />

            {/* Group 2: [補正▾] [左右反転] */}
            <div ref={adjustMenuRef} className="relative flex-1 min-w-[30px]">
              <button
                type="button"
                disabled={!canAdjustActive}
                aria-label="色調補正・仕上げフィルタ"
                aria-expanded={isAdjustMenuOpen}
                aria-haspopup="menu"
                onClick={() => setIsAdjustMenuOpen((v) => !v)}
                title={
                  !canAdjustActive
                    ? '補正可能な表示中・未ロックのレイヤーが選択されていません'
                    : isMultiSelect || isActiveFolder
                      ? `対象 ${editableAdjustmentRasterIds.length}層 に一括で色調補正・仕上げフィルタ`
                      : '色調補正・仕上げフィルタ'
                }
                className={`w-full h-[30px] flex items-center justify-center gap-0.5 rounded-lg transition-colors ${
                  !canAdjustActive
                    ? 'text-zinc-300 cursor-not-allowed'
                    : isAdjustMenuOpen
                      ? 'bg-zinc-900 text-white'
                      : 'text-zinc-700 hover:bg-white hover:text-zinc-950 hover:shadow-2xs active:scale-[0.97]'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                <ChevronDown className="w-2.5 h-2.5 shrink-0 opacity-75" />
              </button>

              {isAdjustMenuOpen && canAdjustActive && (
                <div
                  role="menu"
                  className="absolute left-1/2 -translate-x-1/2 top-[calc(100%+6px)] z-30 w-[212px] rounded-xl border border-zinc-200 bg-white p-1 shadow-xl shadow-zinc-900/15"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsAdjustMenuOpen(false);
                      onOpenAdjustment?.('color');
                    }}
                    className="w-full flex items-start gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-zinc-100 transition-colors"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-700 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-zinc-900">
                        色調補正…
                      </div>
                      <div className="text-[10px] text-zinc-500">
                        HSL・トーンカーブ・レベル補正
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsAdjustMenuOpen(false);
                      onOpenAdjustment?.('filter');
                    }}
                    className="w-full flex items-start gap-2 rounded-lg px-2.5 py-2 text-left hover:bg-zinc-100 transition-colors"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-zinc-700 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-zinc-900">
                        仕上げフィルタ…
                      </div>
                      <div className="text-[10px] text-zinc-500">
                        ガウスぼかし・線画抽出
                      </div>
                    </div>
                  </button>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={!canFlipActive}
              onClick={() => onFlipLayerHorizontal?.()}
              aria-label="選択レイヤーの描画データを左右反転"
              title={
                canFlipActive
                  ? isMultiSelect || isActiveFolder
                    ? `選択中の${unlockedSelectedRasterIds.length}層を左右反転（描画データ・1ステップUndo）`
                    : `${activeLayer.name} の描画データを左右反転（1ステップUndo）`
                  : '左右反転できる未ロックのレイヤーがありません'
              }
              className={`flex-1 min-w-[26px] h-[30px] flex items-center justify-center rounded-lg transition-colors ${
                canFlipActive
                  ? 'text-zinc-700 hover:bg-white hover:text-zinc-950 hover:shadow-2xs active:scale-[0.97]'
                  : 'text-zinc-300 cursor-not-allowed'
              }`}
            >
              <FlipHorizontal2 className="w-3.5 h-3.5" />
            </button>

            <span aria-hidden="true" className="w-px h-4 bg-zinc-200/90 mx-0.5 shrink-0" />

            {/* Group 3: [↑] [↓] [結合] */}
            <button
              type="button"
              disabled={!canMoveUp}
              onClick={() => onMoveLayer(activeLayer.id, 'up')}
              aria-label="選択項目を1つ上に移動"
              title={
                !canMoveUp
                  ? '移動できません（ロック中または最上位）'
                  : isMultiSelect
                    ? `選択中の${effectiveSelectedIds.length}件を1つ上に移動`
                    : `${activeLayer.name} を1つ上に移動`
              }
              className={`flex-1 min-w-[26px] h-[30px] flex items-center justify-center rounded-lg transition-colors ${
                canMoveUp
                  ? 'text-zinc-700 hover:bg-white hover:text-zinc-950 hover:shadow-2xs active:scale-[0.97]'
                  : 'text-zinc-300 cursor-not-allowed'
              }`}
            >
              <ArrowUp className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              disabled={!canMoveDown}
              onClick={() => onMoveLayer(activeLayer.id, 'down')}
              aria-label="選択項目を1つ下に移動"
              title={
                !canMoveDown
                  ? '移動できません（ロック中または最下位）'
                  : isMultiSelect
                    ? `選択中の${effectiveSelectedIds.length}件を1つ下に移動`
                    : `${activeLayer.name} を1つ下に移動`
              }
              className={`flex-1 min-w-[26px] h-[30px] flex items-center justify-center rounded-lg transition-colors ${
                canMoveDown
                  ? 'text-zinc-700 hover:bg-white hover:text-zinc-950 hover:shadow-2xs active:scale-[0.97]'
                  : 'text-zinc-300 cursor-not-allowed'
              }`}
            >
              <ArrowDown className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              disabled={!canMergeDown}
              onClick={() => onMergeLayerDown?.(activeLayer.id)}
              aria-label={
                isMultiSelect
                  ? '選択結合'
                  : isActiveFolder
                    ? 'フォルダ結合'
                    : '下のレイヤーと結合'
              }
              title={
                isMultiSelect
                  ? anySelectedSubtreeLocked
                    ? '選択項目にロック中が含まれるため結合できません'
                    : `選択中の${effectiveSelectedIds.length}件を1枚のレイヤーに結合`
                  : isActiveLocked
                    ? 'ロック中のため結合できません'
                    : isActiveFolder
                      ? `${activeLayer.name} の中身を1枚のレイヤーに結合`
                      : !lowerLayer || lowerLayer.isFolder
                        ? '同じ階層の下に結合可能なレイヤーがありません'
                        : isLayerEffectivelyLocked(lowerLayer, layers)
                          ? '下のレイヤーがロック中のため結合できません'
                          : `${activeLayer.name} を下のレイヤー（${lowerLayer.name}）と結合`
              }
              className={`flex-1 min-w-[26px] h-[30px] flex items-center justify-center rounded-lg transition-colors ${
                canMergeDown
                  ? 'text-zinc-700 hover:bg-white hover:text-zinc-950 hover:shadow-2xs active:scale-[0.97]'
                  : 'text-zinc-300 cursor-not-allowed'
              }`}
            >
              <ArrowDownToLine className="w-3.5 h-3.5" />
            </button>

            <span aria-hidden="true" className="w-px h-4 bg-zinc-200/90 mx-0.5 shrink-0" />

            {/* Group 4: [クリア] [削除] */}
            <button
              type="button"
              disabled={!canClearActive}
              onClick={() =>
                setConfirmClearId((cur) =>
                  cur === activeLayer.id ? null : activeLayer.id
                )
              }
              aria-label="レイヤー内容をクリア"
              title={
                canClearActive
                  ? isMultiSelect || isActiveFolder
                    ? `対象${unlockedSelectedRasterIds.length}枚の描画をクリア（選択範囲がある場合は範囲内のみ）`
                    : `${activeLayer.name} の描画をクリア（選択範囲がある場合は範囲内のみ）`
                  : 'クリア可能な未ロックのレイヤーがありません'
              }
              className={`flex-1 min-w-[26px] h-[30px] flex items-center justify-center rounded-lg transition-colors ${
                !canClearActive
                  ? 'text-zinc-300 cursor-not-allowed'
                  : confirmClearId === activeLayer.id
                    ? 'bg-red-100 text-red-700'
                    : 'text-zinc-700 hover:text-red-600 hover:bg-red-50 active:scale-[0.97]'
              }`}
            >
              <Eraser className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              disabled={!canDeleteActive}
              onClick={() => setDeleteConfirmLayerId(activeLayer.id)}
              aria-label="選択項目を削除"
              title={
                isMultiSelect
                  ? !canDeleteActive
                    ? 'ロック中が含まれるか、最低1枚のレイヤーが残らないため削除できません'
                    : `選択中の${effectiveSelectedIds.length}件を削除`
                  : layers.length <= MIN_LAYERS
                    ? '最低1枚のレイヤーが必要です'
                    : isActiveLocked
                      ? 'ロック中のため削除できません'
                      : `${activeLayer.name} を削除`
              }
              className={`flex-1 min-w-[26px] h-[30px] flex items-center justify-center rounded-lg transition-colors ${
                canDeleteActive
                  ? 'text-zinc-700 hover:text-red-600 hover:bg-red-50 active:scale-[0.97]'
                  : 'text-zinc-300 cursor-not-allowed'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Inline Clear Confirmation Banner (triggered by クリア button) */}
          {confirmClearId === activeLayer.id && canClearActive && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-red-50 border border-red-200 px-2.5 py-2">
              <span className="text-[11px] font-medium text-red-700 truncate">
                {isMultiSelect || isActiveFolder
                  ? `対象${unlockedSelectedRasterIds.length}枚の描画を一括消去しますか？`
                  : `「${activeLayer.name}」の描画を消去しますか？`}
              </span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmClearId(null)}
                  className="px-2 py-1 text-[11px] font-medium text-zinc-700 rounded-md hover:bg-white transition-colors"
                >
                  戻る
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClearLayer(activeLayer.id);
                    setConfirmClearId(null);
                  }}
                  className="px-2.5 py-1 text-[11px] font-semibold text-white bg-red-600 rounded-md hover:bg-red-700 transition-colors"
                >
                  消去
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Collapsible Search & Color-Tag Filter Bar */}
        {isSearchOpen && (
          <div className="mb-2.5 rounded-xl border border-zinc-200/90 bg-zinc-50/90 p-2 space-y-2">
            <div className="relative flex items-center">
              <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-2.5 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="レイヤー名で絞り込み…"
                aria-label="レイヤー名で検索"
                className="w-full h-8 rounded-lg border border-zinc-200 bg-white pl-8 pr-7 text-xs text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900/15"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="検索文字をクリア"
                  className="absolute right-1.5 p-1 rounded text-zinc-400 hover:text-zinc-700"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <div className="flex items-center justify-between gap-1">
              <button
                type="button"
                aria-pressed={filterColorTag === ''}
                onClick={() => setFilterColorTag('')}
                className={`px-2 py-0.5 rounded-md text-[10px] font-medium border transition-colors whitespace-nowrap shrink-0 ${
                  filterColorTag === ''
                    ? 'border-zinc-900 bg-zinc-900 text-white'
                    : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100'
                }`}
              >
                すべて
              </button>
              <div className="flex items-center gap-1.5">
                {LAYER_COLOR_TAGS.map((tag) => {
                  const selected =
                    filterColorTag.toLowerCase() === tag.color.toLowerCase();
                  return (
                    <button
                      key={tag.color}
                      type="button"
                      title={`${tag.name}タグで絞り込み`}
                      aria-label={`${tag.name}タグで絞り込み`}
                      aria-pressed={selected}
                      onClick={() =>
                        setFilterColorTag((cur) =>
                          cur.toLowerCase() === tag.color.toLowerCase()
                            ? ''
                            : tag.color
                        )
                      }
                      className={`w-[18px] h-[18px] rounded-full border transition-transform active:scale-90 ${
                        selected
                          ? 'ring-2 ring-offset-1 ring-zinc-900 border-white scale-110'
                          : 'border-black/15 hover:scale-110'
                      }`}
                      style={{backgroundColor: tag.color}}
                    />
                  );
                })}
              </div>
            </div>

            {isFiltering && (
              <div className="flex items-center justify-between text-[10px] text-zinc-500 pt-0.5">
                <span className="tabular-nums">
                  該当 {directMatchIds?.size ?? 0} 件（絞り込み中はドラッグ並び替え停止）
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setFilterColorTag('');
                  }}
                  className="text-zinc-700 font-medium hover:underline shrink-0"
                >
                  解除
                </button>
              </div>
            )}
          </div>
        )}

        {/* Primary Focus: Multi-Level Layer Tree List */}
        <div
          ref={listContainerRef}
          className={`flex flex-col gap-1 py-1 max-h-[364px] sm:max-h-[404px] overflow-y-auto overscroll-contain pr-0.5 ${
            dragUi ? 'select-none' : ''
          }`}
        >
          {orderedLayers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-zinc-200 bg-zinc-50/70 px-3 py-6 text-center text-xs text-zinc-500">
              条件に一致するレイヤーがありません
            </div>
          ) : (
            orderedLayers.map((layer, displayIdx) => {
              const isActive = layer.id === activeLayerId;
              const isSelected = selectedIdSet.has(layer.id);
              const isEditing = editingId === layer.id;
              const isFolder = Boolean(layer.isFolder);
              const isExpanded = layer.folderExpanded !== false;
              const depth = layerNestingDepth(layer.id, layers);
              const indentClass =
                INDENT_MARGIN_CLASSES[
                  Math.min(depth, INDENT_MARGIN_CLASSES.length - 1)
                ];
              const effectivelyVisible = isLayerEffectivelyVisible(
                layer,
                layers
              );
              const effectivelyLocked = isLayerEffectivelyLocked(layer, layers);
              const canDropFilesOnRow =
                effectivelyVisible &&
                !effectivelyLocked &&
                (!isFolder || layers.length < effectiveMaxLayers);
              const blendMode = normalizeLayerBlendMode(layer.blendMode);
              const blendShortLabel =
                blendMode !== 'normal'
                  ? LAYER_BLEND_MODE_OPTIONS.find((o) => o.id === blendMode)
                      ?.label
                  : null;
              const colorTag = layer.colorTag?.trim() || '';
              const thumbUrl = isFolder
                ? null
                : (layerThumbnails.get(layer.id) ?? null);
              const isContextAncestorOnly =
                directMatchIds !== null && !directMatchIds.has(layer.id);
              const isDragOver = dragOverLayerId === layer.id;
              const isBeingDragged =
                dragUi !== null &&
                dragUi.movedIds.some(
                  (mid) =>
                    mid === layer.id ||
                    isLayerDescendantOf(layer.id, mid, layers)
                );
              const canDragRow =
                !isFiltering &&
                !effectivelyLocked &&
                !isEditing &&
                layers.length > 1;
              const activeDrop = dragUi?.dropTarget ?? null;
              const showTopInsertLine =
                activeDrop?.kind === 'lineBefore' &&
                activeDrop.anchorRowId === layer.id;
              const showBottomInsertLine =
                activeDrop?.kind === 'lineAfter' &&
                activeDrop.anchorRowId === layer.id;
              const isFolderDropTarget =
                activeDrop?.kind === 'intoFolder' &&
                activeDrop.anchorRowId === layer.id;
              const isSpringExpandingThis =
                isFolderDropTarget &&
                dragUi?.springExpandFolderId === layer.id;
              const dropLineLeftClass =
                INDENT_LINE_LEFT_CLASSES[
                  Math.min(
                    activeDrop?.depth ?? 0,
                    INDENT_LINE_LEFT_CLASSES.length - 1
                  )
                ];

              return (
                <div
                  key={layer.id}
                  ref={(el) => {
                    if (el) {
                      rowRefs.current.set(layer.id, el);
                    } else {
                      rowRefs.current.delete(layer.id);
                    }
                  }}
                  className="relative"
                >
                  {showTopInsertLine && (
                    <div
                      aria-hidden="true"
                      className={`pointer-events-none absolute -top-[3px] ${dropLineLeftClass} right-1 z-20 flex items-center gap-1`}
                    >
                      <span className="w-[7px] h-[7px] rounded-full bg-blue-600 ring-2 ring-white shrink-0 -ml-0.5" />
                      <span className="flex-1 h-[2px] rounded-full bg-blue-600" />
                      {activeDrop?.hasMultiDepth && activeDrop.targetLabel && (
                        <span className="px-1.5 py-[1px] rounded bg-blue-600 text-[9px] font-semibold text-white leading-tight shrink-0 shadow-xs">
                          {activeDrop.targetLabel}
                        </span>
                      )}
                    </div>
                  )}

                  <div
                    onClick={(e) => {
                      if (justDraggedRef.current || isEditing) return;
                      const displayIds = orderedLayers.map((l) => l.id);
                      if (e.shiftKey) {
                        e.preventDefault();
                        onSelectLayer(layer.id, 'range', displayIds);
                      } else if (e.metaKey || e.ctrlKey) {
                        e.preventDefault();
                        onSelectLayer(layer.id, 'toggle', displayIds);
                      } else {
                        onSelectLayer(layer.id, 'single', displayIds);
                      }
                    }}
                    onContextMenu={(e) => openRowContextMenu(e, layer)}
                    onDragOver={(e) => {
                      if (!e.dataTransfer?.types?.includes('Files')) return;
                      e.preventDefault();
                      e.stopPropagation();
                      e.dataTransfer.dropEffect = canDropFilesOnRow
                        ? 'copy'
                        : 'none';
                      if (dragOverLayerId !== layer.id) {
                        setDragOverLayerId(layer.id);
                      }
                    }}
                    onDragLeave={(e) => {
                      if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                        setDragOverLayerId((cur) =>
                          cur === layer.id ? null : cur
                        );
                      }
                    }}
                    onDrop={(e) => {
                      if (!e.dataTransfer?.files?.length) return;
                      e.preventDefault();
                      e.stopPropagation();
                      setDragOverLayerId(null);
                      onDropImagesOnLayer(layer.id, e.dataTransfer.files);
                    }}
                    className={`group relative flex items-center gap-1.5 rounded-xl pl-1 pr-1.5 py-1.5 ${
                      isFolder ? 'min-h-[42px]' : 'min-h-[44px]'
                    } border transition-colors cursor-pointer select-none ${indentClass} ${
                      isBeingDragged
                        ? 'opacity-35'
                        : isContextAncestorOnly
                          ? 'opacity-55'
                          : ''
                    } ${
                      isFolderDropTarget
                        ? 'bg-blue-50 text-blue-950 border-blue-500 ring-2 ring-blue-500/35'
                        : isDragOver
                          ? canDropFilesOnRow
                            ? 'bg-blue-50 text-blue-950 border-blue-500 ring-2 ring-blue-500/25'
                            : 'bg-amber-50 text-amber-950 border-amber-400 ring-2 ring-amber-400/25'
                          : isActive
                            ? 'bg-zinc-900 text-white border-zinc-900'
                            : isSelected
                              ? 'bg-sky-50 text-zinc-900 border-sky-400/90 ring-1 ring-sky-400/40'
                              : isFolder
                                ? depth > 0
                                  ? 'bg-[#ECEEF2] text-zinc-900 border-slate-200/90 hover:bg-slate-200/80'
                                  : 'bg-[#F4F4F5] text-zinc-900 border-zinc-200/85 hover:bg-zinc-200/75'
                                : 'bg-zinc-50/75 text-zinc-800 border-transparent hover:bg-zinc-100'
                    }`}
                  >
                    {/* Left-Edge 3px Color-Tag Bar */}
                    {colorTag && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-full"
                        style={{backgroundColor: colorTag}}
                      />
                    )}

                    {isFolderDropTarget && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute -top-2 right-2 z-30 px-1.5 py-[1px] rounded bg-blue-600 text-[9px] font-semibold text-white shadow-xs whitespace-nowrap"
                      >
                        {isSpringExpandingThis
                          ? '格納（そのまま待機で展開）'
                          : 'フォルダ内へ格納'}
                      </span>
                    )}

                    {/* Left-Edge Drag Reorder Grip Handle */}
                    <div
                      role="button"
                      tabIndex={canDragRow ? 0 : -1}
                      aria-disabled={!canDragRow}
                      aria-label={
                        isFiltering
                          ? '絞り込み中はドラッグ並び替え無効'
                          : effectivelyLocked
                            ? `${layer.name}はロック中のためドラッグ移動不可`
                            : `${layer.name}をドラッグして並び替え`
                      }
                      title={
                        isFiltering
                          ? '絞り込み中はドラッグ並び替え無効'
                          : effectivelyLocked
                            ? 'ロック中のためドラッグ移動不可'
                            : layers.length <= 1
                              ? 'レイヤーが1枚のため移動不可'
                              : 'ドラッグして並び替え・フォルダ移動'
                      }
                      onPointerDown={(e) =>
                        handleGripPointerDown(e, layer, displayIdx)
                      }
                      onKeyDown={(e) => {
                        if (!canDragRow) return;
                        if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          e.stopPropagation();
                          onMoveLayer(layer.id, 'up');
                        } else if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          e.stopPropagation();
                          onMoveLayer(layer.id, 'down');
                        }
                      }}
                      className={`w-4 self-stretch min-h-[30px] shrink-0 flex items-center justify-center rounded-md touch-none select-none transition-colors ${
                        colorTag ? 'ml-0.5' : ''
                      } ${
                        canDragRow
                          ? isActive
                            ? 'text-white/50 hover:text-white hover:bg-white/10 cursor-grab active:cursor-grabbing'
                            : 'text-zinc-400 hover:text-zinc-700 hover:bg-zinc-200/70 cursor-grab active:cursor-grabbing'
                          : isActive
                            ? 'text-white/25 cursor-not-allowed'
                            : 'text-zinc-300 opacity-50 cursor-not-allowed'
                      }`}
                    >
                      <GripVertical className="w-3.5 h-3.5 shrink-0" />
                    </div>

                    {/* Clip Indicator */}
                    {layer.clipToBelow && (
                      <span
                        title="下のレイヤーでクリッピング中"
                        className={`shrink-0 flex items-center justify-center -ml-0.5 ${
                          isActive ? 'text-sky-300' : 'text-sky-600'
                        }`}
                      >
                        <CornerDownRight className="w-3.5 h-3.5" />
                      </span>
                    )}

                    {/* Folder Icon OR 32x24 Raster Thumbnail */}
                    {isFolder ? (
                      <span
                        className={`w-[26px] h-[24px] shrink-0 rounded-md flex items-center justify-center ${
                          isActive
                            ? 'bg-white/15 text-amber-300'
                            : 'bg-amber-100/85 text-amber-700'
                        }`}
                      >
                        {isExpanded ? (
                          <FolderOpen className="w-4 h-4" />
                        ) : (
                          <Folder className="w-4 h-4" />
                        )}
                      </span>
                    ) : (
                      <div
                        className={`relative w-[32px] h-[24px] shrink-0 rounded-[5px] overflow-hidden border bg-[linear-gradient(45deg,#e4e4e7_25%,transparent_25%,transparent_75%,#e4e4e7_75%),linear-gradient(45deg,#e4e4e7_25%,#ffffff_25%,#ffffff_75%,#e4e4e7_75%)] [background-size:8px_8px] [background-position:0_0,4px_4px] flex items-center justify-center ${
                          isActive
                            ? 'border-white/35 ring-1 ring-white/15'
                            : 'border-zinc-300/90'
                        }`}
                      >
                        {thumbUrl && (
                          <img
                            src={thumbUrl}
                            alt=""
                            draggable={false}
                            className="w-full h-full object-contain pointer-events-none select-none"
                          />
                        )}
                      </div>
                    )}

                    {/* Layer/Folder Name + Subtle Metadata OR Inline Rename Input */}
                    <div className="flex-1 min-w-0">
                      {isEditing ? (
                        <div
                          className="flex items-center gap-1"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <input
                            type="text"
                            value={draftName}
                            onChange={(e) => setDraftName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitEdit();
                              if (e.key === 'Escape') setEditingId(null);
                            }}
                            onBlur={commitEdit}
                            autoFocus
                            maxLength={24}
                            className="w-full rounded-md bg-white px-2 py-0.5 text-xs text-zinc-900 border border-zinc-300 focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={commitEdit}
                            aria-label="名称を確定"
                            className="p-1 rounded-md bg-blue-600 text-white hover:bg-blue-700"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <div
                          className="min-w-0"
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            startEditing(layer);
                          }}
                        >
                          <div className="flex items-center gap-1 min-w-0">
                            <span
                              className={`text-xs font-medium truncate ${
                                !effectivelyVisible
                                  ? 'opacity-45 line-through'
                                  : ''
                              }`}
                            >
                              {layer.name}
                            </span>
                            {!isFolder && layer.alphaLock && (
                              <span
                                title="透明ピクセル保護中"
                                className={`shrink-0 ${
                                  isActive
                                    ? 'text-emerald-300'
                                    : 'text-emerald-600'
                                }`}
                              >
                                <Shield className="w-3 h-3" />
                              </span>
                            )}
                          </div>
                          <div
                            className={`flex items-center gap-1.5 text-[10px] leading-tight mt-0.5 ${
                              isActive ? 'text-zinc-300' : 'text-zinc-500'
                            }`}
                          >
                            <span className="font-mono tabular-nums">
                              {Math.round(layer.opacity * 100)}%
                            </span>
                            {blendShortLabel && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={`truncate font-medium ${
                                    isActive ? 'text-sky-300' : 'text-sky-700'
                                  }`}
                                >
                                  {blendShortLabel}
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Right-Side Row Controls */}
                    {!isEditing && (
                      <div className="flex items-center gap-0.5 shrink-0">
                        {/* Lock Indicator / Toggle */}
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleLock(layer.id);
                          }}
                          aria-label={
                            layer.locked
                              ? `${layer.name}のロックを解除`
                              : `${layer.name}をロック`
                          }
                          aria-pressed={Boolean(layer.locked)}
                          title={
                            layer.locked ? 'ロック中（タップで解除）' : 'ロック'
                          }
                          className={`min-w-[26px] min-h-[30px] flex items-center justify-center rounded-md transition-colors ${
                            layer.locked
                              ? isActive
                                ? 'text-amber-300 bg-white/10 hover:bg-white/15'
                                : 'text-amber-700 bg-amber-50 hover:bg-amber-100'
                              : isActive
                                ? 'text-zinc-400 hover:text-white hover:bg-white/10'
                                : 'text-zinc-400 hover:text-zinc-800 hover:bg-zinc-200/70'
                          }`}
                        >
                          {layer.locked ? (
                            <Lock className="w-3.5 h-3.5" />
                          ) : (
                            <LockOpen className="w-3.5 h-3.5 opacity-60" />
                          )}
                        </button>

                        {/* Visibility Toggle */}
                        <button
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleVisibility(layer.id);
                          }}
                          aria-label={
                            layer.visible
                              ? `${layer.name}を非表示`
                              : `${layer.name}を表示`
                          }
                          title={layer.visible ? '表示中' : '非表示'}
                          className={`min-w-[28px] min-h-[30px] flex items-center justify-center rounded-md transition-colors ${
                            isActive
                              ? layer.visible
                                ? 'text-white hover:bg-white/10'
                                : 'text-zinc-400 hover:bg-white/10'
                              : layer.visible
                                ? 'text-zinc-700 hover:bg-zinc-200/70'
                                : 'text-zinc-400 hover:bg-zinc-200/70'
                          }`}
                        >
                          {layer.visible ? (
                            <Eye className="w-4 h-4" />
                          ) : (
                            <EyeOff className="w-4 h-4" />
                          )}
                        </button>

                        {/* Independent Right-Aligned Icon-Only Folder Expand/Collapse Toggle (38x26px, dark-inverted when collapsed, no child count) */}
                        {isFolder && (
                          <button
                            type="button"
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleFolderExpanded?.(layer.id);
                            }}
                            aria-expanded={isExpanded}
                            aria-label={
                              isExpanded
                                ? `${layer.name}を折りたたむ`
                                : `${layer.name}を展開`
                            }
                            title={isExpanded ? '折りたたむ' : '展開する'}
                            className={`ml-0.5 w-[38px] h-[26px] shrink-0 rounded-md border flex items-center justify-center transition-colors ${
                              !isExpanded
                                ? isActive
                                  ? 'bg-white text-zinc-900 border-white hover:bg-zinc-100'
                                  : 'bg-zinc-900 text-white border-zinc-900 hover:bg-zinc-800'
                                : isActive
                                  ? 'bg-white/12 text-white border-white/25 hover:bg-white/20'
                                  : 'bg-white text-zinc-700 border-zinc-300/90 hover:bg-zinc-100'
                            }`}
                          >
                            {isExpanded ? (
                              <ChevronDown className="w-3.5 h-3.5" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" />
                            )}
                          </button>
                        )}
                      </div>
                    )}
                  </div>

                  {showBottomInsertLine && (
                    <div
                      aria-hidden="true"
                      className={`pointer-events-none absolute -bottom-[3px] ${dropLineLeftClass} right-1 z-20 flex items-center gap-1`}
                    >
                      <span className="w-[7px] h-[7px] rounded-full bg-blue-600 ring-2 ring-white shrink-0 -ml-0.5" />
                      <span className="flex-1 h-[2px] rounded-full bg-blue-600" />
                      {activeDrop?.hasMultiDepth && activeDrop.targetLabel && (
                        <span className="px-1.5 py-[1px] rounded bg-blue-600 text-[9px] font-semibold text-white leading-tight shrink-0 shadow-xs">
                          {activeDrop.targetLabel}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}

          {/* Dedicated Root-Escape Drop Zone at List Bottom during Active Drag */}
          {dragUi && (
            <div
              ref={rootDropZoneRef}
              aria-hidden="true"
              className={`mt-0.5 min-h-[34px] px-2.5 py-1.5 rounded-xl border border-dashed flex items-center justify-center text-[11px] transition-colors ${
                dragUi.dropTarget?.kind === 'rootBottom'
                  ? 'border-blue-500 bg-blue-50 text-blue-700 font-semibold ring-2 ring-blue-500/20'
                  : 'border-zinc-300/90 bg-zinc-50/75 text-zinc-500'
              }`}
            >
              フォルダ外（最下層）へ移動
            </div>
          )}
        </div>

        {/* Unified Selected Layer / Folder Attribute Card (Single Light Surface) */}
        <div className="mt-2.5 rounded-xl border border-zinc-200/85 bg-zinc-50/90 p-3 space-y-2.5">
          {/* Card Header: Selected Item Name + Type + Rename Trigger */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 min-w-0">
              {activeLayer.colorTag && (
                <span
                  aria-hidden="true"
                  className="w-2.5 h-2.5 rounded-full shrink-0 border border-black/10"
                  style={{backgroundColor: activeLayer.colorTag}}
                />
              )}
              <span className="text-xs font-semibold text-zinc-900 truncate">
                {activeLayer.name}
              </span>
              <span className="text-[10px] font-medium text-zinc-500 shrink-0">
                {isActiveFolder ? 'フォルダ' : `L${activeLayer.index}`}
              </span>
            </div>
            <button
              type="button"
              onClick={() => startEditing(activeLayer)}
              title="名称を変更"
              aria-label={`${activeLayer.name}の名称を変更`}
              className="min-w-[28px] min-h-[28px] flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/70 transition-colors shrink-0"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Blend Mode Select */}
          {onChangeBlendMode && (
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="layer-blend-mode-select"
                className="text-xs text-zinc-600 font-medium shrink-0"
              >
                合成モード
              </label>
              <select
                id="layer-blend-mode-select"
                value={normalizeLayerBlendMode(activeLayer.blendMode)}
                onChange={(e) =>
                  onChangeBlendMode(
                    activeLayer.id,
                    e.target.value as LayerBlendMode
                  )
                }
                className="flex-1 max-w-[172px] h-8 rounded-lg border border-zinc-200 bg-white px-2 text-xs font-medium text-zinc-800 focus:outline-none focus:ring-2 focus:ring-zinc-900/15"
              >
                {LAYER_BLEND_MODE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Opacity Slider */}
          <div>
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="text-zinc-600 font-medium">不透明度</span>
              <span className="font-mono tabular-nums text-zinc-900 font-medium">
                {Math.round(activeLayer.opacity * 100)}%
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={Math.round(activeLayer.opacity * 100)}
              onChange={(e) =>
                onChangeOpacity(activeLayer.id, Number(e.target.value) / 100)
              }
              className="studio-slider w-full"
              aria-label="選択レイヤーの不透明度"
            />
          </div>

          {/* 3 Toggle Chips in 1 Horizontal Row: 下の層でクリップ / 透明保護 / ロック */}
          <div className="grid grid-cols-3 gap-1">
            <button
              type="button"
              disabled={!onToggleClip}
              aria-pressed={Boolean(activeLayer.clipToBelow)}
              onClick={() => onToggleClip?.(activeLayer.id)}
              title="下の層でクリップ（下のレイヤーの不透明範囲で切り抜き）"
              className={`min-h-[34px] px-1.5 flex items-center justify-center gap-1 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap ${
                activeLayer.clipToBelow
                  ? 'border-zinc-900 bg-zinc-900 text-white'
                  : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
              }`}
            >
              <CornerDownRight className="w-3 h-3 shrink-0" />
              <span>クリップ</span>
            </button>

            <button
              type="button"
              disabled={isActiveFolder || !onToggleAlphaLock}
              aria-pressed={Boolean(!isActiveFolder && activeLayer.alphaLock)}
              onClick={() => onToggleAlphaLock?.(activeLayer.id)}
              title={
                isActiveFolder
                  ? 'フォルダには透明保護を設定できません'
                  : '透明ピクセルを保護（塗られた部分のみ描画）'
              }
              className={`min-h-[34px] px-1.5 flex items-center justify-center gap-1 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap ${
                isActiveFolder || !onToggleAlphaLock
                  ? 'border-zinc-200/60 bg-zinc-100 text-zinc-300 cursor-not-allowed'
                  : activeLayer.alphaLock
                    ? 'border-zinc-900 bg-zinc-900 text-white'
                    : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
              }`}
            >
              <Shield className="w-3 h-3 shrink-0" />
              <span>透明保護</span>
            </button>

            <button
              type="button"
              aria-pressed={Boolean(activeLayer.locked)}
              onClick={() => onToggleLock(activeLayer.id)}
              title={
                activeLayer.locked
                  ? 'ロックを解除'
                  : '編集・並び替えをロック'
              }
              className={`min-h-[34px] px-1.5 flex items-center justify-center gap-1 rounded-lg border text-[11px] font-medium transition-colors whitespace-nowrap ${
                activeLayer.locked
                  ? 'border-zinc-900 bg-zinc-900 text-white'
                  : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
              }`}
            >
              <Lock className="w-3 h-3 shrink-0" />
              <span>ロック</span>
            </button>
          </div>

          {/* Color Tag Swatch Row: なし + 7 Colors */}
          {onChangeColorTag && (
            <div className="flex items-center justify-between gap-1.5 pt-0.5">
              <button
                type="button"
                aria-pressed={!activeLayer.colorTag}
                onClick={() => onChangeColorTag(activeLayer.id, '')}
                title="カラータグを外す"
                className={`px-2 py-1 rounded-md border text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  !activeLayer.colorTag
                    ? 'border-zinc-900 bg-zinc-900 text-white'
                    : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100'
                }`}
              >
                なし
              </button>
              <div className="flex items-center justify-between flex-1 pl-1">
                {LAYER_COLOR_TAGS.map((tag) => {
                  const selected =
                    (activeLayer.colorTag ?? '').toLowerCase() ===
                    tag.color.toLowerCase();
                  return (
                    <button
                      key={tag.color}
                      type="button"
                      title={`カラータグ：${tag.name}`}
                      aria-label={`カラータグを${tag.name}に設定`}
                      aria-pressed={selected}
                      onClick={() =>
                        onChangeColorTag(
                          activeLayer.id,
                          selected ? '' : tag.color
                        )
                      }
                      className={`w-[20px] h-[20px] rounded-full border transition-transform active:scale-90 ${
                        selected
                          ? 'ring-2 ring-offset-1 ring-zinc-900 border-white scale-110'
                          : 'border-black/15 hover:scale-110'
                      }`}
                      style={{backgroundColor: tag.color}}
                    />
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Image Insertion CTA */}
        <div className="mt-2.5 space-y-1.5">
          <button
            type="button"
            disabled={!canInsertImageOnActive}
            onClick={() => onRequestInsertImage(activeLayer.id)}
            className={`w-full min-h-[38px] px-3 flex items-center justify-center gap-1.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap ${
              canInsertImageOnActive
                ? 'border-zinc-900 bg-zinc-900 text-white hover:bg-zinc-800 active:scale-[0.99]'
                : 'border-zinc-200 bg-zinc-50 text-zinc-400 cursor-not-allowed'
            }`}
          >
            <ImagePlus className="w-3.5 h-3.5 shrink-0" />
            <span>
              {!isActiveEffectivelyVisible
                ? '非表示のため画像挿入不可'
                : isActiveLocked
                  ? 'ロック中のため画像挿入不可'
                  : isActiveFolder
                    ? layers.length < effectiveMaxLayers
                      ? 'フォルダ内に画像レイヤーを挿入'
                      : '上限に達したため画像挿入不可'
                    : 'このレイヤーに画像を挿入'}
            </span>
          </button>
          <p className="text-[10px] text-zinc-400 leading-relaxed">
            左端ドラッグで階層移動・右クリックでメニュー・画像ドロップ可
          </p>
        </div>

        {/* Board Background Color (Paper Base — Non-Drawable) */}
        <div className="mt-3 pt-3 border-t border-zinc-100">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-zinc-700">
              背景カラー
            </span>
            <label
              className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-600 hover:text-zinc-900 cursor-pointer"
              title="自由な背景色を選択"
            >
              <span>{backgroundColor.toUpperCase()}</span>
              <input
                type="color"
                value={backgroundColor}
                onChange={(e) => onChangeBackgroundColor(e.target.value)}
                aria-label="自由な背景カラーを選択"
                className="w-6 h-6 rounded-md border border-zinc-200 cursor-pointer bg-transparent p-0"
              />
            </label>
          </div>

          <div className="flex items-center justify-between gap-1.5">
            {CANVAS_BG_PRESETS.map((preset) => {
              const selected =
                backgroundColor.toLowerCase() === preset.color.toLowerCase();
              return (
                <button
                  key={preset.color}
                  type="button"
                  onClick={() => onChangeBackgroundColor(preset.color)}
                  title={preset.name}
                  aria-label={`背景色を${preset.name}に変更`}
                  aria-pressed={selected}
                  className={`w-7 h-7 rounded-full border transition-transform active:scale-95 ${
                    selected
                      ? 'ring-2 ring-offset-2 ring-zinc-900 border-zinc-400 scale-105'
                      : 'border-zinc-300/90 hover:scale-105'
                  }`}
                  style={{backgroundColor: preset.color}}
                />
              );
            })}
          </div>
        </div>

        {/* Board Ruling Lines / Grid Guide (Per-Board, Non-Destructive) */}
        <div className="mt-3.5 pt-3 border-t border-zinc-100 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-xs font-semibold text-zinc-700">罫線</span>
              <span className="ml-2 text-[11px] text-zinc-400">
                {grid.visible ? '表示中' : '非表示'}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={grid.visible}
              aria-label="ボードの罫線表示を切り替え"
              onClick={() => onUpdateGrid({visible: !grid.visible})}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                grid.visible ? 'bg-zinc-900' : 'bg-zinc-200'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                  grid.visible ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {grid.visible && (
            <div className="space-y-3">
              {/* Pattern Type Selector */}
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-zinc-100">
                {GRID_TYPE_OPTIONS.map((opt) => {
                  const Icon = opt.icon;
                  const active = grid.type === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onUpdateGrid({type: opt.id})}
                      className={`min-h-[38px] px-1.5 flex items-center justify-center gap-1 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-white text-zinc-900 shadow-xs'
                          : 'text-zinc-600 hover:text-zinc-900'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              {/* Ruling Line Color */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[11px] font-medium text-zinc-500">
                    罫線カラー
                  </span>
                  <label
                    className="flex items-center gap-1.5 text-[11px] font-mono text-zinc-600 hover:text-zinc-900 cursor-pointer"
                    title="自由な罫線カラーを選択"
                  >
                    <span>{grid.color.toUpperCase()}</span>
                    <input
                      type="color"
                      value={grid.color}
                      onChange={(e) => onUpdateGrid({color: e.target.value})}
                      aria-label="自由な罫線カラーを選択"
                      className="w-6 h-6 rounded-md border border-zinc-200 cursor-pointer bg-transparent p-0"
                    />
                  </label>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  {GRID_COLOR_PRESETS.map((preset) => {
                    const selected =
                      grid.color.toLowerCase() === preset.color.toLowerCase();
                    return (
                      <button
                        key={preset.color}
                        type="button"
                        onClick={() => onUpdateGrid({color: preset.color})}
                        title={preset.name}
                        aria-label={`罫線カラーを${preset.name}に変更`}
                        aria-pressed={selected}
                        className={`w-7 h-7 rounded-full border transition-transform active:scale-95 ${
                          selected
                            ? 'ring-2 ring-offset-2 ring-zinc-900 border-zinc-400 scale-105'
                            : 'border-zinc-300/90 hover:scale-105'
                        }`}
                        style={{backgroundColor: preset.color}}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Ruling Line Opacity */}
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-zinc-600 font-medium">透明度</span>
                  <span className="font-mono tabular-nums text-zinc-900 font-medium">
                    {Math.round(grid.opacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={100}
                  value={Math.round(grid.opacity * 100)}
                  onChange={(e) =>
                    onUpdateGrid({opacity: Number(e.target.value) / 100})
                  }
                  className="studio-slider w-full"
                  aria-label="罫線の透明度"
                />
              </div>

              {/* Ruling Line Spacing */}
              <div>
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-zinc-600 font-medium">間隔</span>
                  <span className="font-mono tabular-nums text-zinc-900 font-medium">
                    {grid.spacing}px
                  </span>
                </div>
                <input
                  type="range"
                  min={16}
                  max={160}
                  step={4}
                  value={grid.spacing}
                  onChange={(e) =>
                    onUpdateGrid({spacing: Number(e.target.value)})
                  }
                  className="studio-slider w-full"
                  aria-label="罫線の間隔"
                />
              </div>
            </div>
          )}
        </div>

        {/* Manga Manuscript & Template Controls (Synced to Active Page) */}
        {mangaControls && (
          <div className="pt-3 border-t border-zinc-100 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-zinc-600">
                マンガ原稿・テンプレート
              </span>
              <span className="text-[10px] font-medium text-zinc-500 whitespace-nowrap">
                {mangaControls.isSpread ? '見開き' : '単ページ'} ·{' '}
                {mangaControls.bindingDirection === 'rtl' ? '右綴じ' : '左綴じ'}
              </span>
            </div>

            {/* Row 1: Tombo toggle + Tombo settings */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                aria-pressed={mangaControls.tomboEnabled}
                onClick={mangaControls.onToggleTombo}
                className={`min-h-[34px] px-2.5 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  mangaControls.tomboEnabled
                    ? 'bg-sky-50 border-sky-300 text-sky-800'
                    : 'bg-zinc-50 border-zinc-200 text-zinc-700 hover:bg-zinc-100'
                }`}
              >
                <Ruler className="w-3.5 h-3.5 shrink-0" />
                <span>トンボ {mangaControls.tomboEnabled ? 'ON' : 'OFF'}</span>
              </button>

              <button
                type="button"
                onClick={mangaControls.onOpenTomboModal}
                className="min-h-[34px] px-2.5 rounded-xl border border-zinc-200 bg-white text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 flex items-center justify-center gap-1.5 transition-colors"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0 text-zinc-500" />
                <span>トンボ設定...</span>
              </button>
            </div>

            {/* Row 2: Spread toggle + 1-click 3-layer manga rough set */}
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                aria-pressed={mangaControls.isSpread}
                onClick={mangaControls.onToggleSpread}
                className={`min-h-[34px] px-2.5 rounded-xl border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  mangaControls.isSpread
                    ? 'bg-zinc-900 border-zinc-900 text-white'
                    : 'bg-zinc-50 border-zinc-200 text-zinc-700 hover:bg-zinc-100'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5 shrink-0" />
                <span>{mangaControls.isSpread ? '見開き中' : '見開き切替'}</span>
              </button>

              <button
                type="button"
                onClick={mangaControls.onCreateNameThreeLayers}
                title="「コマ枠」「ラフ・ネーム（水色）」「メモ（アンバー）」を一括生成"
                className="min-h-[34px] px-2.5 rounded-xl border border-zinc-200 bg-white text-[11px] font-semibold text-zinc-800 hover:bg-zinc-50 flex items-center justify-center gap-1.5 transition-colors"
              >
                <Layers className="w-3.5 h-3.5 shrink-0 text-sky-600" />
                <span>ネーム用3層</span>
              </button>
            </div>

            {/* Row 3: Panel Template Modal trigger */}
            <button
              type="button"
              onClick={mangaControls.onOpenPanelTemplateModal}
              className="w-full min-h-[36px] px-3 rounded-xl bg-zinc-900 text-white text-[11px] font-semibold hover:bg-zinc-800 active:scale-[0.99] transition flex items-center justify-center gap-1.5"
            >
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
              <span>コマ枠テンプレートを挿入...</span>
            </button>
          </div>
        )}

        {/* Step 11: Drawing Auxiliary Guide Templates (Planar/Spatial Grids & Head Proportions) */}
        {onOpenDrawingGuideModal && (
          <div className="pt-3 border-t border-zinc-100 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-zinc-600">
                描画補助ガイド
              </span>
              <span className="text-[10px] font-medium text-zinc-400">
                平面・透視・頭身
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => onOpenDrawingGuideModal('grid')}
                className="min-h-[34px] px-2.5 rounded-xl border border-zinc-200 bg-white text-[11px] font-semibold text-zinc-800 hover:bg-zinc-50 flex items-center justify-center gap-1.5 transition-colors"
              >
                <Grid3x3 className="w-3.5 h-3.5 shrink-0 text-sky-600" />
                <span>補助グリッド...</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenDrawingGuideModal('proportion')}
                className="min-h-[34px] px-2.5 rounded-xl border border-zinc-200 bg-white text-[11px] font-semibold text-zinc-800 hover:bg-zinc-50 flex items-center justify-center gap-1.5 transition-colors"
              >
                <User className="w-3.5 h-3.5 shrink-0 text-sky-600" />
                <span>頭身テンプレート...</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Right-Click Context Menu (Portal to body) */}
      {contextMenu &&
        contextTarget &&
        contextMeta &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="menu"
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              left: `${contextMenu.x}px`,
              top: `${contextMenu.y}px`,
            }}
            className="fixed z-[80] w-[204px] rounded-xl border border-zinc-200 bg-white/98 backdrop-blur-md p-1 shadow-2xl shadow-zinc-950/15 text-zinc-900"
          >
            <div className="px-2.5 py-1.5 text-[11px] font-semibold text-zinc-500 truncate border-b border-zinc-100 mb-0.5">
              {contextTarget.name}
            </div>

            {onDuplicateLayer && (
              <button
                type="button"
                role="menuitem"
                disabled={!contextMeta.canDup}
                onClick={() => {
                  const id = contextTarget.id;
                  setContextMenu(null);
                  onDuplicateLayer(id);
                }}
                className={`w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors ${
                  contextMeta.canDup
                    ? 'text-zinc-800 hover:bg-zinc-100'
                    : 'text-zinc-300 cursor-not-allowed'
                }`}
              >
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {contextTarget.isFolder ? 'フォルダごと複製' : '複製'}
                </span>
              </button>
            )}

            {contextMeta.canMoveOut && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const id = contextTarget.id;
                  const pid = contextTarget.parentFolderId ?? '';
                  setContextMenu(null);
                  if (pid) {
                    onMoveLayerByDrop?.(id, pid, 'belowTarget');
                  }
                }}
                className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-100 transition-colors"
              >
                <FolderOutput className="w-3.5 h-3.5 shrink-0" />
                <span>親フォルダから出す</span>
              </button>
            )}

            {contextMeta.aboveFolder && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  const id = contextTarget.id;
                  const folderId = contextMeta.aboveFolder!.id;
                  setContextMenu(null);
                  onMoveLayerByDrop?.(id, folderId, 'intoFolder');
                }}
                className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-100 transition-colors"
              >
                <FolderInput className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  「{contextMeta.aboveFolder.name}」へ格納
                </span>
              </button>
            )}

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const target = contextTarget;
                setContextMenu(null);
                startEditing(target);
              }}
              className="w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-zinc-800 hover:bg-zinc-100 transition-colors"
            >
              <Pencil className="w-3.5 h-3.5 shrink-0" />
              <span>名称を変更</span>
            </button>

            {onMergeLayerDown && (
              <button
                type="button"
                role="menuitem"
                disabled={!contextMeta.canMerge}
                onClick={() => {
                  const id = contextTarget.id;
                  setContextMenu(null);
                  onMergeLayerDown(id);
                }}
                className={`w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors ${
                  contextMeta.canMerge
                    ? 'text-zinc-800 hover:bg-zinc-100'
                    : 'text-zinc-300 cursor-not-allowed'
                }`}
              >
                <ArrowDownToLine className="w-3.5 h-3.5 shrink-0" />
                <span>
                  {contextTarget.isFolder ? 'フォルダを結合' : '下のレイヤーと結合'}
                </span>
              </button>
            )}

            {!contextTarget.isFolder && (
              <button
                type="button"
                role="menuitem"
                disabled={!contextMeta.canClear}
                onClick={() => {
                  const id = contextTarget.id;
                  setContextMenu(null);
                  setConfirmClearId(id);
                }}
                className={`w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors ${
                  contextMeta.canClear
                    ? 'text-zinc-800 hover:bg-red-50 hover:text-red-700'
                    : 'text-zinc-300 cursor-not-allowed'
                }`}
              >
                <Eraser className="w-3.5 h-3.5 shrink-0" />
                <span>描画をクリア</span>
              </button>
            )}

            <div className="my-1 border-t border-zinc-100" />

            <button
              type="button"
              role="menuitem"
              disabled={!contextMeta.canDelete}
              onClick={() => {
                const id = contextTarget.id;
                setContextMenu(null);
                setDeleteConfirmLayerId(id);
              }}
              className={`w-full flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors ${
                contextMeta.canDelete
                  ? 'text-red-600 hover:bg-red-50'
                  : 'text-zinc-300 cursor-not-allowed'
              }`}
            >
              <Trash2 className="w-3.5 h-3.5 shrink-0" />
              <span>削除</span>
            </button>
          </div>,
          document.body
        )}

      {/* Delete Layer Confirmation Dialog (Portal to body to avoid popover clipping) */}
      {deleteTargetLayer &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-layer-dialog-title"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => setDeleteConfirmLayerId(null)}
            className="fixed inset-0 z-50 bg-zinc-950/40 backdrop-blur-[2px] flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[344px] rounded-2xl bg-white border border-zinc-200 shadow-2xl shadow-zinc-950/20 p-5 text-zinc-900 space-y-4"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <h3
                    id="delete-layer-dialog-title"
                    className="text-sm font-semibold text-zinc-900"
                  >
                    {isMultiDeleteConfirm
                      ? `選択中の${effectiveSelectedIds.length}件を削除しますか？`
                      : deleteTargetLayer.isFolder
                        ? 'フォルダを削除しますか？'
                        : 'レイヤーを削除しますか？'}
                  </h3>
                  <div className="flex items-center gap-1.5 text-xs text-zinc-600">
                    {isMultiDeleteConfirm ? (
                      <span className="text-[11px] font-mono tabular-nums text-zinc-600">
                        削除対象 合計 {selectedSubtreeIds.size}件（1ステップのUndoで復元可能）
                      </span>
                    ) : (
                      <>
                        <span className="px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-800 font-mono tabular-nums text-[11px] font-semibold shrink-0">
                          {deleteTargetLayer.isFolder
                            ? 'FOLDER'
                            : `L${deleteTargetLayer.index}`}
                        </span>
                        <span className="font-medium truncate">
                          {deleteTargetLayer.name}
                        </span>
                        {deleteTargetDescendantCount > 0 && (
                          <span className="text-[11px] text-zinc-500 shrink-0">
                            （子要素 {deleteTargetDescendantCount}件）
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDeleteConfirmLayerId(null)}
                  aria-label="閉じる"
                  className="min-w-[32px] min-h-[32px] flex items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {deleteTargetHasPixels ? (
                <div className="flex items-start gap-2.5 rounded-xl bg-red-50 border border-red-200/80 p-3 text-red-800">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <p className="text-xs leading-relaxed">
                    {isMultiDeleteConfirm
                      ? '選択されたレイヤーに描画データが含まれています。削除すると描画内容も消去されます（Undoで復元可能）。'
                      : deleteTargetLayer.isFolder
                        ? 'フォルダ内のレイヤーに描画データがあります。「フォルダのみ解除」を選ぶと子レイヤーを残せます（Undoでも復元可能）。'
                        : 'このレイヤーには描画データがあります。削除すると描画内容も消去されます（Undoで復元可能）。'}
                  </p>
                </div>
              ) : (
                <div className="rounded-xl bg-zinc-50 border border-zinc-200/80 p-3 text-zinc-600">
                  <p className="text-xs leading-relaxed">
                    {!isMultiDeleteConfirm &&
                    deleteTargetLayer.isFolder &&
                    deleteTargetDescendantCount > 0
                      ? 'フォルダのみを解除して子レイヤーを残すか、フォルダごと削除するかを選べます。'
                      : '対象項目には描画データがありません。削除しても他のレイヤーには影響しません。'}
                  </p>
                </div>
              )}

              {!isMultiDeleteConfirm &&
              deleteTargetLayer.isFolder &&
              deleteTargetDescendantCount > 0 ? (
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      const targetId = deleteTargetLayer.id;
                      setDeleteConfirmLayerId(null);
                      setConfirmClearId(null);
                      onDeleteLayer(targetId, 'ungroup');
                    }}
                    className="w-full min-h-[42px] px-3 rounded-xl bg-zinc-900 text-xs font-semibold text-white hover:bg-zinc-800 active:scale-[0.99] transition-colors"
                  >
                    フォルダのみ解除（子を残す）
                  </button>
                  <button
                    type="button"
                    disabled={!canDeleteTargetSubtree}
                    onClick={() => {
                      const targetId = deleteTargetLayer.id;
                      setDeleteConfirmLayerId(null);
                      setConfirmClearId(null);
                      onDeleteLayer(targetId, 'delete-subtree');
                    }}
                    className={`w-full min-h-[42px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                      canDeleteTargetSubtree
                        ? 'bg-red-600 text-white hover:bg-red-700 active:scale-[0.99]'
                        : 'bg-zinc-100 text-zinc-400 cursor-not-allowed'
                    }`}
                  >
                    {canDeleteTargetSubtree
                      ? 'フォルダごと削除'
                      : 'フォルダごと削除不可（最低1枚必要）'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteConfirmLayerId(null)}
                    className="w-full min-h-[38px] px-3 rounded-xl border border-zinc-200 bg-white text-xs font-medium text-zinc-700 hover:bg-zinc-50 transition-colors"
                  >
                    キャンセル
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setDeleteConfirmLayerId(null)}
                    className="min-h-[42px] px-3 rounded-xl border border-zinc-200 bg-white text-xs font-medium text-zinc-700 hover:bg-zinc-50 transition-colors"
                  >
                    キャンセル
                  </button>
                  <button
                    type="button"
                    disabled={!canDeleteTargetSubtree}
                    onClick={() => {
                      const targetId = deleteTargetLayer.id;
                      setDeleteConfirmLayerId(null);
                      setConfirmClearId(null);
                      onDeleteLayer(targetId, 'delete-subtree');
                    }}
                    className={`min-h-[42px] px-3 rounded-xl text-xs font-semibold transition-colors ${
                      canDeleteTargetSubtree
                        ? 'bg-red-600 text-white hover:bg-red-700 active:scale-[0.99]'
                        : 'bg-zinc-100 text-zinc-400 cursor-not-allowed'
                    }`}
                  >
                    {isMultiDeleteConfirm
                      ? `${effectiveSelectedIds.length}件を削除`
                      : deleteTargetLayer.isFolder
                        ? 'フォルダを削除'
                        : 'レイヤーを削除'}
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body
        )}

      {/* Floating Drag Ghost Preview (Portal to body so it is never clipped) */}
      {dragUi &&
        draggedLayer &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            aria-hidden="true"
            style={{
              width: `${dragUi.ghostWidth}px`,
              transform: `translate3d(${dragUi.ghostLeft}px, ${dragUi.ghostTop}px, 0)`,
            }}
            className={`fixed left-0 top-0 z-[70] pointer-events-none flex items-center gap-1.5 rounded-xl pl-1.5 pr-2.5 py-1.5 min-h-[44px] border shadow-xl shadow-zinc-950/15 backdrop-blur-md ${
              draggedLayer.id === activeLayerId
                ? 'bg-zinc-900/95 text-white border-zinc-800'
                : 'bg-white/95 text-zinc-900 border-zinc-300'
            }`}
          >
            <span
              className={`w-4 flex items-center justify-center shrink-0 ${
                draggedLayer.id === activeLayerId
                  ? 'text-white/75'
                  : 'text-zinc-500'
              }`}
            >
              <GripVertical className="w-3.5 h-3.5" />
            </span>
            {draggedLayer.isFolder ? (
              <span
                className={`w-[24px] h-[24px] shrink-0 rounded-md flex items-center justify-center ${
                  draggedLayer.id === activeLayerId
                    ? 'bg-white/15 text-amber-300'
                    : 'bg-amber-100/85 text-amber-700'
                }`}
              >
                <Folder className="w-3.5 h-3.5" />
              </span>
            ) : (
              <span
                className={`w-[24px] h-[22px] shrink-0 rounded-md flex items-center justify-center text-[10px] font-mono font-semibold tabular-nums ${
                  draggedLayer.id === activeLayerId
                    ? 'bg-white/15 text-white'
                    : 'bg-zinc-200/80 text-zinc-700'
                }`}
              >
                L{draggedLayer.index}
              </span>
            )}
            <span
              className={`flex-1 min-w-0 text-xs font-medium truncate ${
                !draggedLayer.visible ? 'opacity-45 line-through' : ''
              }`}
            >
              {draggedLayer.name}
            </span>
            {dragUi.movedIds.length > 1 ? (
              <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold tabular-nums shrink-0 bg-sky-500 text-white">
                {dragUi.movedIds.length}件移動
              </span>
            ) : (
              draggedSubtreeCount > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold tabular-nums shrink-0 ${
                    draggedLayer.id === activeLayerId
                      ? 'bg-white/15 text-amber-200'
                      : 'bg-amber-100 text-amber-800'
                  }`}
                >
                  +{draggedSubtreeCount}
                </span>
              )
            )}
            <span
              className={`text-[10px] font-mono tabular-nums shrink-0 ${
                draggedLayer.id === activeLayerId
                  ? 'text-zinc-300'
                  : 'text-zinc-500'
              }`}
            >
              {Math.round(draggedLayer.opacity * 100)}%
            </span>
            {!draggedLayer.visible && (
              <EyeOff className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
            )}
          </div>,
          document.body
        )}
    </div>
  );
};
