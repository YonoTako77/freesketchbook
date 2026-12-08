import React, {useMemo, useState} from 'react';
import {
  BookmarkPlus,
  ChevronDown,
  ChevronRight,
  Circle,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  FlipHorizontal2,
  Folder,
  FolderOpen,
  FolderPlus,
  Lock,
  Magnet,
  MoreHorizontal,
  Plus,
  Ruler,
  Trash2,
  Unlock,
  X,
} from 'lucide-react';
import {
  MAX_PAGE_RULERS,
  RulerInstance,
  RulerSettings,
  RulerType,
  SYMMETRY_COUNT_OPTIONS,
  createRulerInstance,
  generateRulerId,
  getActiveRulerInstance,
  getRulerDescendantIds,
  getRulerTypeLabel,
  isRulerEffectivelyLocked,
  isRulerEffectivelyVisible,
  normalizeSymmetryCount,
  rulerCodeToType,
  rulerTypeToCode,
  syncRulerSettingsFromActive,
} from '../types/board';
import {
  RulerTemplateRecord,
  buildBuiltInRulerTemplates,
  instantiateTemplateRulers,
  loadUserRulerTemplates,
  saveUserRulerTemplates,
} from '../types/rulerTemplates';
import {computeNewPerspectivePlacement} from '../engine/rulerMath';

interface RulerManagerPanelProps {
  rulerSettings: RulerSettings;
  pageWidth: number;
  pageHeight: number;
  viewportCenterWorld: {x: number; y: number};
  viewportZoom: number;
  straightLineShortcutLabel: string;
  onUpdateRulerSettings: (
    updater: (prev: RulerSettings) => RulerSettings
  ) => void;
  onCenterRulerOnViewport: () => void;
  onOpenShortcutModal: () => void;
  onNotify?: (message: string) => void;
  onClose: () => void;
}

interface TreeDisplayNode {
  item: RulerInstance;
  depth: number;
  effectiveVisible: boolean;
  effectiveLocked: boolean;
}

type DropZone = 'before' | 'inside' | 'after';

function buildRulerTreeRows(rulers: readonly RulerInstance[]): TreeDisplayNode[] {
  const childrenMap = new Map<string, RulerInstance[]>();
  for (const r of rulers) {
    const pid = r.parentFolderId || '';
    const arr = childrenMap.get(pid);
    if (arr) arr.push(r);
    else childrenMap.set(pid, [r]);
  }

  const rows: TreeDisplayNode[] = [];
  const visited = new Set<string>();

  const walk = (parentId: string, depth: number) => {
    const list = childrenMap.get(parentId) ?? [];
    for (const item of list) {
      if (visited.has(item.id)) continue;
      visited.add(item.id);
      rows.push({
        item,
        depth,
        effectiveVisible: isRulerEffectivelyVisible(item, rulers),
        effectiveLocked: isRulerEffectivelyLocked(item, rulers),
      });
      if (item.isFolder && item.folderExpanded !== false) {
        walk(item.id, depth + 1);
      }
    }
  };
  walk('', 0);
  return rows;
}

function reorderRulersWithDrop(
  rulers: readonly RulerInstance[],
  draggedId: string,
  targetId: string,
  zone: DropZone
): RulerInstance[] {
  if (draggedId === targetId) return [...rulers];
  const dragged = rulers.find((r) => r.id === draggedId);
  const target = rulers.find((r) => r.id === targetId);
  if (!dragged || !target) return [...rulers];

  const desc = dragged.isFolder
    ? getRulerDescendantIds(dragged.id, rulers)
    : new Set<string>();
  if (desc.has(targetId)) return [...rulers];

  const movingIds = new Set<string>([dragged.id, ...desc]);
  const movingBlock = rulers.filter((r) => movingIds.has(r.id));
  const remaining = rulers.filter((r) => !movingIds.has(r.id));

  const nextParentId =
    zone === 'inside' && target.isFolder
      ? target.id
      : target.parentFolderId || '';

  const patchedBlock = movingBlock.map((r) =>
    r.id === dragged.id ? {...r, parentFolderId: nextParentId} : r
  );

  // Find insertion index in `remaining`
  let insertIdx = remaining.findIndex((r) => r.id === targetId);
  if (insertIdx < 0) return [...remaining, ...patchedBlock];

  if (zone === 'inside' && target.isFolder) {
    // Expand target folder and insert right after target (or its last direct/nested descendant)
    const targetDesc = getRulerDescendantIds(target.id, remaining);
    let lastIdx = insertIdx;
    for (let i = insertIdx + 1; i < remaining.length; i++) {
      if (targetDesc.has(remaining[i].id)) lastIdx = i;
    }
    const nextRemaining = remaining.map((r) =>
      r.id === target.id ? {...r, folderExpanded: true} : r
    );
    return [
      ...nextRemaining.slice(0, lastIdx + 1),
      ...patchedBlock,
      ...nextRemaining.slice(lastIdx + 1),
    ];
  }

  if (zone === 'after') {
    let lastIdx = insertIdx;
    if (target.isFolder) {
      const targetDesc = getRulerDescendantIds(target.id, remaining);
      for (let i = insertIdx + 1; i < remaining.length; i++) {
        if (targetDesc.has(remaining[i].id)) lastIdx = i;
      }
    }
    insertIdx = lastIdx + 1;
  }

  return [
    ...remaining.slice(0, insertIdx),
    ...patchedBlock,
    ...remaining.slice(insertIdx),
  ];
}

export const RulerManagerPanel: React.FC<RulerManagerPanelProps> = ({
  rulerSettings,
  pageWidth,
  pageHeight,
  viewportCenterWorld,
  viewportZoom,
  straightLineShortcutLabel,
  onUpdateRulerSettings,
  onCenterRulerOnViewport,
  onOpenShortcutModal,
  onNotify,
  onClose,
}) => {
  const [activeTab, setActiveTab] = useState<'rulers' | 'templates'>('rulers');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropHint, setDropHint] = useState<{
    targetId: string;
    zone: DropZone;
  } | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    id: string;
    x: number;
    y: number;
  } | null>(null);

  // Templates state
  const [userTemplates, setUserTemplates] = useState<RulerTemplateRecord[]>(() =>
    loadUserRulerTemplates()
  );
  const [newTemplateName, setNewTemplateName] = useState('');
  const [autoFitTemplate, setAutoFitTemplate] = useState(true);

  const builtInTemplates = useMemo(
    () => buildBuiltInRulerTemplates(pageWidth, pageHeight),
    [pageWidth, pageHeight]
  );

  const treeRows = useMemo(
    () => buildRulerTreeRows(rulerSettings.rulers),
    [rulerSettings.rulers]
  );

  const activeInst = useMemo(
    () => getActiveRulerInstance(rulerSettings),
    [rulerSettings]
  );

  const selectedItem = useMemo(
    () =>
      rulerSettings.rulers.find((r) => r.id === rulerSettings.activeRulerId) ??
      null,
    [rulerSettings.activeRulerId, rulerSettings.rulers]
  );

  const canAddMore = rulerSettings.rulers.length < MAX_PAGE_RULERS;

  const patchActiveRuler = (patchFn: (inst: RulerInstance) => RulerInstance) => {
    onUpdateRulerSettings((prev) => {
      const target = getActiveRulerInstance(prev);
      if (!target) return prev;
      const nextRulers = prev.rulers.map((r) =>
        r.id === target.id ? patchFn(r) : r
      );
      return syncRulerSettingsFromActive({
        ...prev,
        rulers: nextRulers,
      });
    });
  };

  const handleAddRuler = (type: RulerType) => {
    if (!canAddMore) {
      onNotify?.(`定規は最大 ${MAX_PAGE_RULERS} 項目まで追加できます`);
      return;
    }
    const typeCode = rulerTypeToCode(type);
    const parentFolderId = selectedItem?.isFolder
      ? selectedItem.id
      : selectedItem?.parentFolderId || '';

    const countOfType =
      rulerSettings.rulers.filter((r) => !r.isFolder && r.type === typeCode)
        .length + 1;

    const offsetWorld = Math.max(200, 320 / Math.max(0.25, viewportZoom));
    const perspPlacement =
      type === 'perspective'
        ? computeNewPerspectivePlacement(
            rulerSettings.rulers,
            viewportCenterWorld,
            offsetWorld
          )
        : null;

    const newInst = createRulerInstance({
      name: `${getRulerTypeLabel(type)}定規 ${countOfType}`,
      type: typeCode,
      parentFolderId,
      centerX: perspPlacement ? perspPlacement.centerX : viewportCenterWorld.x,
      centerY: perspPlacement ? perspPlacement.centerY : viewportCenterWorld.y,
      angleRad:
        type === 'symmetry'
          ? Math.PI * 0.5
          : perspPlacement
            ? perspPlacement.angleRad
            : 0,
      vp1X: perspPlacement
        ? perspPlacement.vp1X
        : viewportCenterWorld.x - offsetWorld,
      vp1Y: perspPlacement ? perspPlacement.vp1Y : viewportCenterWorld.y,
    });

    onUpdateRulerSettings((prev) => {
      const nextRulers = prev.rulers.map((r) =>
        r.id === parentFolderId ? {...r, folderExpanded: true} : r
      );
      nextRulers.push(newInst);
      return syncRulerSettingsFromActive({
        ...prev,
        enabled: true,
        initializedOnCanvas: true,
        activeRulerId: newInst.id,
        rulers: nextRulers,
      });
    });
  };

  const handleAddFolder = () => {
    if (!canAddMore) {
      onNotify?.(`定規は最大 ${MAX_PAGE_RULERS} 項目まで追加できます`);
      return;
    }
    const folderCount =
      rulerSettings.rulers.filter((r) => r.isFolder).length + 1;
    const parentFolderId = selectedItem?.isFolder
      ? selectedItem.id
      : selectedItem?.parentFolderId || '';
    const folder = createRulerInstance({
      name: `定規フォルダ ${folderCount}`,
      isFolder: true,
      folderExpanded: true,
      parentFolderId,
      visible: true,
      locked: false,
    });

    onUpdateRulerSettings((prev) => ({
      ...prev,
      activeRulerId: folder.id,
      rulers: [...prev.rulers, folder],
    }));
  };

  const handleDuplicateItem = (id: string) => {
    const src = rulerSettings.rulers.find((r) => r.id === id);
    if (!src || src.isFolder) return;
    if (!canAddMore) {
      onNotify?.(`定規は最大 ${MAX_PAGE_RULERS} 項目まで追加できます`);
      return;
    }
    const shift = 28 / Math.max(0.2, viewportZoom);
    const dup = createRulerInstance({
      ...src,
      id: generateRulerId('ruler'),
      name: `${src.name} コピー`,
      centerX: src.centerX + shift,
      centerY: src.centerY + shift,
      vp1X: src.vp1X + shift,
      vp1Y: src.vp1Y + shift,
      ...(typeof src.vp2X === 'number' && typeof src.vp2Y === 'number'
        ? {vp2X: src.vp2X + shift, vp2Y: src.vp2Y + shift}
        : {}),
    });
    onUpdateRulerSettings((prev) =>
      syncRulerSettingsFromActive({
        ...prev,
        activeRulerId: dup.id,
        rulers: [...prev.rulers, dup],
      })
    );
  };

  const handleDeleteItem = (id: string, keepChildren = false) => {
    onUpdateRulerSettings((prev) => {
      const target = prev.rulers.find((r) => r.id === id);
      if (!target) return prev;
      let nextRulers: RulerInstance[];
      if (target.isFolder && !keepChildren) {
        const desc = getRulerDescendantIds(target.id, prev.rulers);
        nextRulers = prev.rulers.filter(
          (r) => r.id !== target.id && !desc.has(r.id)
        );
      } else if (target.isFolder && keepChildren) {
        nextRulers = prev.rulers
          .filter((r) => r.id !== target.id)
          .map((r) =>
            r.parentFolderId === target.id
              ? {...r, parentFolderId: target.parentFolderId || ''}
              : r
          );
      } else {
        nextRulers = prev.rulers.filter((r) => r.id !== target.id);
      }
      const nextActive = nextRulers.some((r) => r.id === prev.activeRulerId)
        ? prev.activeRulerId
        : nextRulers.find((r) => !r.isFolder)?.id ?? nextRulers[0]?.id ?? '';
      return syncRulerSettingsFromActive({
        ...prev,
        activeRulerId: nextActive,
        rulers: nextRulers,
      });
    });
  };

  const handleMoveToFolder = (itemId: string, folderId: string) => {
    onUpdateRulerSettings((prev) => {
      const item = prev.rulers.find((r) => r.id === itemId);
      if (!item) return prev;
      if (folderId) {
        const desc = item.isFolder
          ? getRulerDescendantIds(item.id, prev.rulers)
          : new Set<string>();
        if (folderId === item.id || desc.has(folderId)) return prev;
      }
      const nextRulers = prev.rulers.map((r) => {
        if (r.id === itemId) return {...r, parentFolderId: folderId};
        if (folderId && r.id === folderId) return {...r, folderExpanded: true};
        return r;
      });
      return syncRulerSettingsFromActive({
        ...prev,
        rulers: nextRulers,
      });
    });
  };

  const commitRename = () => {
    if (!renamingId) return;
    const trimmed = renameDraft.trim();
    if (trimmed) {
      onUpdateRulerSettings((prev) => ({
        ...prev,
        rulers: prev.rulers.map((r) =>
          r.id === renamingId ? {...r, name: trimmed} : r
        ),
      }));
    }
    setRenamingId(null);
  };

  const handleSaveTemplate = () => {
    if (rulerSettings.rulers.length === 0) {
      onNotify?.('保存できる定規がありません');
      return;
    }
    const name =
      newTemplateName.trim() || `定規セット ${userTemplates.length + 1}`;
    const tpl: RulerTemplateRecord = {
      id: generateRulerId('rtpl'),
      name,
      builtIn: false,
      refWidth: pageWidth,
      refHeight: pageHeight,
      createdAt: Date.now(),
      rulers: rulerSettings.rulers.map((r) => ({...r})),
    };
    const next = [tpl, ...userTemplates];
    setUserTemplates(next);
    saveUserRulerTemplates(next);
    setNewTemplateName('');
    onNotify?.(`定規テンプレート「${name}」を保存しました`);
  };

  const handleDeleteTemplate = (tplId: string) => {
    const next = userTemplates.filter((t) => t.id !== tplId);
    setUserTemplates(next);
    saveUserRulerTemplates(next);
  };

  const handleApplyTemplate = (
    template: RulerTemplateRecord,
    mode: 'replace' | 'append'
  ) => {
    const instantiated = instantiateTemplateRulers(template, {
      targetWidth: pageWidth,
      targetHeight: pageHeight,
      autoFit: template.builtIn ? true : autoFitTemplate,
      wrapInFolderName: mode === 'append' ? template.name : undefined,
    });
    if (instantiated.length === 0) return;

    onUpdateRulerSettings((prev) => {
      if (mode === 'replace') {
        const firstRuler =
          instantiated.find((r) => !r.isFolder)?.id ?? instantiated[0].id;
        return syncRulerSettingsFromActive({
          ...prev,
          enabled: true,
          initializedOnCanvas: true,
          activeRulerId: firstRuler,
          rulers: instantiated.slice(0, MAX_PAGE_RULERS),
        });
      }
      const combined = [...prev.rulers, ...instantiated];
      if (combined.length > MAX_PAGE_RULERS) {
        onNotify?.(
          `上限(${MAX_PAGE_RULERS}項目)を超えるため一部を省略しました`
        );
      }
      const clipped = combined.slice(0, MAX_PAGE_RULERS);
      const firstAdded =
        instantiated.find((r) => !r.isFolder)?.id ?? instantiated[0].id;
      return syncRulerSettingsFromActive({
        ...prev,
        enabled: true,
        initializedOnCanvas: true,
        activeRulerId: clipped.some((r) => r.id === firstAdded)
          ? firstAdded
          : prev.activeRulerId,
        rulers: clipped,
      });
    });
    onNotify?.(
      mode === 'replace'
        ? `テンプレート「${template.name}」を適用しました`
        : `テンプレート「${template.name}」をフォルダ追記しました`
    );
  };

  const activeType: RulerType = activeInst
    ? rulerCodeToType(activeInst.type)
    : rulerSettings.type;
  const activeHasVp2 =
    activeInst !== null &&
    typeof activeInst.vp2X === 'number' &&
    typeof activeInst.vp2Y === 'number';

  const contextTarget = contextMenu
    ? rulerSettings.rulers.find((r) => r.id === contextMenu.id) ?? null
    : null;
  const contextAvailableFolders = useMemo(() => {
    if (!contextTarget) return [];
    const desc = contextTarget.isFolder
      ? getRulerDescendantIds(contextTarget.id, rulerSettings.rulers)
      : new Set<string>();
    return rulerSettings.rulers.filter(
      (r) =>
        r.isFolder &&
        r.id !== contextTarget.id &&
        !desc.has(r.id) &&
        r.id !== (contextTarget.parentFolderId || '')
    );
  }, [contextTarget, rulerSettings.rulers]);

  return (
    <div
      className="relative w-[min(352px,calc(100vw-24px))] max-h-[calc(100dvh-108px)] flex flex-col overflow-hidden rounded-2xl bg-white/96 backdrop-blur-md border border-zinc-200/90 shadow-xl shadow-zinc-900/10 text-zinc-900"
      onClick={() => {
        if (contextMenu) setContextMenu(null);
      }}
    >
      {/* Header */}
      <div className="shrink-0 flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-zinc-100 bg-white/96">
        <div className="flex items-center gap-1.5 min-w-0">
          <Ruler className="w-4 h-4 text-blue-600 shrink-0" />
          <span className="text-xs font-semibold text-zinc-900 truncate">
            定規・パースガイド
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-pressed={rulerSettings.enabled}
            onClick={() =>
              onUpdateRulerSettings((prev) => ({
                ...prev,
                enabled: !prev.enabled,
              }))
            }
            className={`h-7 px-2.5 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
              rulerSettings.enabled
                ? 'bg-blue-600 text-white hover:bg-blue-700'
                : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200'
            }`}
          >
            {rulerSettings.enabled ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="w-7 h-7 rounded-lg flex items-center justify-center text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Mode Tabs */}
      <div className="shrink-0 px-3 pt-2 pb-1.5 border-b border-zinc-100 bg-zinc-50/50">
        <div className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-zinc-200/70">
          <button
            type="button"
            onClick={() => setActiveTab('rulers')}
            className={`h-7 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'rulers'
                ? 'bg-white text-zinc-900 shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            定規ツリー ({rulerSettings.rulers.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('templates')}
            className={`h-7 rounded-lg text-[11px] font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'templates'
                ? 'bg-white text-zinc-900 shadow-xs'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            テンプレート・直線
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 py-2.5 space-y-3">
        {activeTab === 'rulers' ? (
          <>
            {/* Quick Add Row + Snap Scope Toggle */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[11px] font-semibold text-zinc-600">
                  定規を追加
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    aria-pressed={rulerSettings.snapActiveRulerOnly}
                    onClick={() =>
                      onUpdateRulerSettings((prev) => ({
                        ...prev,
                        snapActiveRulerOnly: !prev.snapActiveRulerOnly,
                      }))
                    }
                    title="オフ時は表示中の全定規へハイブリッド自動スナップ"
                    className={`h-6 px-2 rounded-md border text-[10px] font-medium transition-colors whitespace-nowrap ${
                      rulerSettings.snapActiveRulerOnly
                        ? 'border-zinc-900 bg-zinc-900 text-white'
                        : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-100'
                    }`}
                  >
                    {rulerSettings.snapActiveRulerOnly
                      ? '吸着: 選択のみ'
                      : '吸着: 全表示(自動)'}
                  </button>
                  <button
                    type="button"
                    disabled={!canAddMore}
                    onClick={handleAddFolder}
                    title="定規フォルダを追加"
                    className="h-6 px-2 rounded-md border border-zinc-200 bg-white text-[10px] font-medium text-zinc-700 hover:bg-zinc-100 disabled:opacity-40 flex items-center gap-1 whitespace-nowrap"
                  >
                    <FolderPlus className="w-3 h-3" />
                    <span>フォルダ</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-5 gap-1">
                {(
                  [
                    {id: 'line', label: '直線'},
                    {id: 'parallel', label: '平行'},
                    {id: 'ellipse', label: '楕円'},
                    {id: 'symmetry', label: '対称'},
                    {id: 'perspective', label: 'パース'},
                  ] as ReadonlyArray<{id: RulerType; label: string}>
                ).map((btn) => (
                  <button
                    key={btn.id}
                    type="button"
                    disabled={!canAddMore}
                    onClick={() => handleAddRuler(btn.id)}
                    className="h-7 rounded-lg border border-zinc-200 bg-white hover:bg-blue-50 hover:border-blue-300 hover:text-blue-700 disabled:opacity-40 text-[10px] font-semibold text-zinc-700 flex items-center justify-center gap-0.5 transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-2.5 h-2.5 shrink-0" />
                    <span>{btn.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Multi-Ruler Folder Tree */}
            <div className="rounded-xl border border-zinc-200/90 bg-zinc-50/50 overflow-hidden">
              {treeRows.length === 0 ? (
                <div className="px-3 py-4 text-center text-[11px] text-zinc-400">
                  上のボタンから定規やフォルダを追加してください
                </div>
              ) : (
                <div className="divide-y divide-zinc-100 max-h-[196px] overflow-y-auto">
                  {treeRows.map(
                    ({item, depth, effectiveVisible, effectiveLocked}) => {
                      const isSelected = item.id === rulerSettings.activeRulerId;
                      const isDropBefore =
                        dropHint?.targetId === item.id &&
                        dropHint.zone === 'before';
                      const isDropInside =
                        dropHint?.targetId === item.id &&
                        dropHint.zone === 'inside';
                      const isDropAfter =
                        dropHint?.targetId === item.id &&
                        dropHint.zone === 'after';

                      return (
                        <div
                          key={item.id}
                          draggable={renamingId !== item.id}
                          onDragStart={(e) => {
                            setDraggedId(item.id);
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', item.id);
                          }}
                          onDragEnd={() => {
                            setDraggedId(null);
                            setDropHint(null);
                          }}
                          onDragOver={(e) => {
                            if (!draggedId || draggedId === item.id) return;
                            e.preventDefault();
                            const rect =
                              e.currentTarget.getBoundingClientRect();
                            const relY =
                              (e.clientY - rect.top) / Math.max(1, rect.height);
                            let zone: DropZone;
                            if (item.isFolder) {
                              zone =
                                relY < 0.25
                                  ? 'before'
                                  : relY > 0.75
                                    ? 'after'
                                    : 'inside';
                            } else {
                              zone = relY < 0.5 ? 'before' : 'after';
                            }
                            setDropHint({targetId: item.id, zone});
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            const srcId =
                              draggedId || e.dataTransfer.getData('text/plain');
                            if (srcId && dropHint && srcId !== item.id) {
                              onUpdateRulerSettings((prev) =>
                                syncRulerSettingsFromActive({
                                  ...prev,
                                  rulers: reorderRulersWithDrop(
                                    prev.rulers,
                                    srcId,
                                    item.id,
                                    dropHint.zone
                                  ),
                                })
                              );
                            }
                            setDraggedId(null);
                            setDropHint(null);
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setContextMenu({
                              id: item.id,
                              x: e.clientX,
                              y: e.clientY,
                            });
                          }}
                          onClick={() => {
                            onUpdateRulerSettings((prev) =>
                              syncRulerSettingsFromActive({
                                ...prev,
                                activeRulerId: item.id,
                              })
                            );
                          }}
                          style={{paddingLeft: 8 + depth * 14}}
                          className={`relative flex items-center gap-1 pr-1.5 py-1.5 text-[11px] cursor-pointer transition-colors ${
                            isDropInside
                              ? 'bg-blue-100/90 ring-1 ring-inset ring-blue-500'
                              : isSelected
                                ? 'bg-blue-50/90 text-blue-950'
                                : 'bg-white hover:bg-zinc-50 text-zinc-800'
                          } ${!effectiveVisible ? 'opacity-55' : ''}`}
                        >
                          {isDropBefore && (
                            <div className="pointer-events-none absolute top-0 left-1 right-1 h-0.5 bg-blue-600 rounded-full" />
                          )}
                          {isDropAfter && (
                            <div className="pointer-events-none absolute bottom-0 left-1 right-1 h-0.5 bg-blue-600 rounded-full" />
                          )}

                          {/* Folder Expand Chevron */}
                          {item.isFolder ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onUpdateRulerSettings((prev) => ({
                                  ...prev,
                                  rulers: prev.rulers.map((r) =>
                                    r.id === item.id
                                      ? {
                                          ...r,
                                          folderExpanded:
                                            r.folderExpanded === false,
                                        }
                                      : r
                                  ),
                                }));
                              }}
                              className="w-4 h-4 flex items-center justify-center text-zinc-500 hover:text-zinc-900 shrink-0"
                            >
                              {item.folderExpanded === false ? (
                                <ChevronRight className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          ) : (
                            <span className="w-3 shrink-0" />
                          )}

                          {/* Visibility Toggle */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateRulerSettings((prev) => ({
                                ...prev,
                                rulers: prev.rulers.map((r) =>
                                  r.id === item.id
                                    ? {...r, visible: !r.visible}
                                    : r
                                ),
                              }));
                            }}
                            title={
                              item.isFolder
                                ? 'フォルダ配下を一括表示/非表示'
                                : '表示/非表示切替'
                            }
                            className={`w-5 h-5 rounded flex items-center justify-center shrink-0 transition-colors ${
                              item.visible
                                ? 'text-blue-600 hover:bg-blue-100/70'
                                : 'text-zinc-400 hover:bg-zinc-200/70'
                            }`}
                          >
                            {item.visible ? (
                              <Eye className="w-3.5 h-3.5" />
                            ) : (
                              <EyeOff className="w-3.5 h-3.5" />
                            )}
                          </button>

                          {/* Folder Icon or Type Indicator */}
                          {item.isFolder ? (
                            item.folderExpanded === false ? (
                              <Folder className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                            ) : (
                              <FolderOpen className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                            )
                          ) : (
                            <span className="text-[10px] font-mono text-zinc-400 shrink-0 w-7 text-center">
                              {item.type === 0
                                ? '直線'
                                : item.type === 1
                                  ? '平行'
                                  : item.type === 2
                                    ? '楕円'
                                    : item.type === 3
                                      ? '対称'
                                      : 'PS'}
                            </span>
                          )}

                          {/* Name (double-click to rename) */}
                          <div
                            className="flex-1 min-w-0 truncate font-medium"
                            onDoubleClick={(e) => {
                              e.stopPropagation();
                              setRenamingId(item.id);
                              setRenameDraft(item.name);
                            }}
                            title="ダブルクリックで名前変更"
                          >
                            {renamingId === item.id ? (
                              <input
                                type="text"
                                autoFocus
                                value={renameDraft}
                                onChange={(e) => setRenameDraft(e.target.value)}
                                onBlur={commitRename}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') commitRename();
                                  if (e.key === 'Escape') setRenamingId(null);
                                }}
                                onClick={(e) => e.stopPropagation()}
                                className="w-full h-5 px-1 rounded border border-blue-500 bg-white text-[11px] text-zinc-900 outline-none"
                              />
                            ) : (
                              item.name
                            )}
                          </div>

                          {/* Lock Toggle */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onUpdateRulerSettings((prev) =>
                                syncRulerSettingsFromActive({
                                  ...prev,
                                  rulers: prev.rulers.map((r) =>
                                    r.id === item.id
                                      ? {...r, locked: !r.locked}
                                      : r
                                  ),
                                })
                              );
                            }}
                            title={
                              item.isFolder
                                ? 'フォルダ配下を一括ロック'
                                : '定規ハンドルをロック'
                            }
                            className={`w-5 h-5 rounded flex items-center justify-center shrink-0 transition-colors ${
                              effectiveLocked
                                ? 'text-zinc-900 bg-zinc-200/80'
                                : 'text-zinc-400 hover:text-zinc-700 hover:bg-zinc-200/50'
                            }`}
                          >
                            {effectiveLocked ? (
                              <Lock className="w-3 h-3" />
                            ) : (
                              <Unlock className="w-3 h-3" />
                            )}
                          </button>

                          {/* Row Actions Menu */}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              const rect =
                                e.currentTarget.getBoundingClientRect();
                              setContextMenu({
                                id: item.id,
                                x: rect.left,
                                y: rect.bottom + 2,
                              });
                            }}
                            title="操作メニュー"
                            className="w-5 h-5 rounded flex items-center justify-center text-zinc-400 hover:text-zinc-800 hover:bg-zinc-200/60 shrink-0"
                          >
                            <MoreHorizontal className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    }
                  )}
                </div>
              )}

              {/* Pull out to root drop zone when dragging a nested item */}
              {draggedId &&
                Boolean(
                  rulerSettings.rulers.find((r) => r.id === draggedId)
                    ?.parentFolderId
                ) && (
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDropHint(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (draggedId) handleMoveToFolder(draggedId, '');
                      setDraggedId(null);
                      setDropHint(null);
                    }}
                    className="px-2 py-1.5 text-center text-[10px] font-semibold text-blue-700 bg-blue-50 border-t border-blue-200"
                  >
                    ここへドロップしてフォルダから出す（ルート階層へ）
                  </div>
                )}
            </div>

            {/* Active Ruler Inspector */}
            {activeInst && (
              <div className="space-y-2.5 pt-2 border-t border-zinc-100">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-zinc-700 truncate">
                    選択中: {activeInst.name}
                  </span>
                  <span className="text-[10px] font-mono text-zinc-400 tabular-nums shrink-0">
                    {Math.round(activeInst.centerX)},{' '}
                    {Math.round(activeInst.centerY)}
                  </span>
                </div>

                {/* 5-Way Type Switcher for Active Ruler */}
                <div className="grid grid-cols-5 gap-0.5 p-0.5 rounded-xl bg-zinc-100">
                  {(
                    [
                      {id: 'line', label: '直線'},
                      {id: 'parallel', label: '平行'},
                      {id: 'ellipse', label: '楕円'},
                      {id: 'symmetry', label: '対称'},
                      {id: 'perspective', label: 'パース'},
                    ] as ReadonlyArray<{id: RulerType; label: string}>
                  ).map((item) => {
                    const isCur = activeType === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={isCur}
                        onClick={() => {
                          const nextCode = rulerTypeToCode(item.id);
                          patchActiveRuler((inst) => ({
                            ...inst,
                            type: nextCode,
                            angleRad:
                              item.id === 'symmetry' &&
                              inst.type !== 3 &&
                              Math.abs(inst.angleRad) < 0.001
                                ? Math.PI * 0.5
                                : inst.angleRad,
                          }));
                        }}
                        className={`h-7 rounded-lg text-[10px] font-medium transition-colors whitespace-nowrap ${
                          isCur
                            ? 'bg-white text-zinc-900 shadow-xs font-semibold'
                            : 'text-zinc-600 hover:text-zinc-900'
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>

                {/* Contextual Controls */}
                {(activeType === 'line' || activeType === 'parallel') && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-zinc-500">
                      <span>角度プリセット</span>
                      <span className="font-mono tabular-nums text-zinc-800 font-medium">
                        {(
                          (((activeInst.angleRad * 180) / Math.PI) % 360 +
                            360) %
                          360
                        ).toFixed(1)}
                        °
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {[0, 45, 90, 135].map((deg) => (
                        <button
                          key={deg}
                          type="button"
                          onClick={() =>
                            patchActiveRuler((inst) => ({
                              ...inst,
                              angleRad: (deg * Math.PI) / 180,
                            }))
                          }
                          className="h-7 rounded-lg border border-zinc-200 bg-white text-[11px] font-mono tabular-nums text-zinc-700 hover:bg-zinc-100 transition-colors"
                        >
                          {deg}°
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {activeType === 'ellipse' && (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      aria-pressed={activeInst.ellipseLockCircle}
                      onClick={() =>
                        patchActiveRuler((inst) => {
                          const nextLock = !inst.ellipseLockCircle;
                          return {
                            ...inst,
                            ellipseLockCircle: nextLock,
                            ellipseRy: nextLock ? inst.ellipseRx : inst.ellipseRy,
                          };
                        })
                      }
                      className={`h-8 px-2 rounded-lg border text-[11px] font-medium transition-colors flex items-center justify-center gap-1 whitespace-nowrap ${
                        activeInst.ellipseLockCircle
                          ? 'border-zinc-900 bg-zinc-900 text-white'
                          : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
                      }`}
                    >
                      <Circle className="w-3 h-3 shrink-0" />
                      <span>正円固定 (1:1)</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={activeInst.ellipseConcentric}
                      onClick={() =>
                        patchActiveRuler((inst) => ({
                          ...inst,
                          ellipseConcentric: !inst.ellipseConcentric,
                        }))
                      }
                      className={`h-8 px-2 rounded-lg border text-[11px] font-medium transition-colors flex items-center justify-center whitespace-nowrap ${
                        activeInst.ellipseConcentric
                          ? 'border-zinc-900 bg-zinc-900 text-white'
                          : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
                      }`}
                    >
                      同心円モード
                    </button>
                  </div>
                )}

                {activeType === 'symmetry' && (
                  <div className="space-y-1.5">
                    <div className="grid grid-cols-6 gap-1">
                      {SYMMETRY_COUNT_OPTIONS.map((cnt) => {
                        const curSym = normalizeSymmetryCount(
                          activeInst.symmetryCount
                        );
                        return (
                          <button
                            key={cnt}
                            type="button"
                            aria-pressed={curSym === cnt}
                            onClick={() =>
                              patchActiveRuler((inst) => ({
                                ...inst,
                                symmetryCount: cnt,
                              }))
                            }
                            className={`h-7 rounded-lg border text-[11px] font-mono tabular-nums font-medium transition-colors ${
                              curSym === cnt
                                ? 'border-zinc-900 bg-zinc-900 text-white'
                                : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
                            }`}
                          >
                            {cnt}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex items-center gap-1">
                      {normalizeSymmetryCount(activeInst.symmetryCount) >= 3 && (
                        <button
                          type="button"
                          aria-pressed={activeInst.symmetryMirror}
                          onClick={() =>
                            patchActiveRuler((inst) => ({
                              ...inst,
                              symmetryMirror: !inst.symmetryMirror,
                            }))
                          }
                          className={`flex-1 h-7 px-2 rounded-lg border text-[10px] font-medium transition-colors flex items-center justify-center gap-1 whitespace-nowrap ${
                            activeInst.symmetryMirror
                              ? 'border-zinc-900 bg-zinc-900 text-white'
                              : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
                          }`}
                        >
                          <FlipHorizontal2 className="w-3 h-3 shrink-0" />
                          <span>鏡像反転</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          patchActiveRuler((inst) => ({
                            ...inst,
                            angleRad: Math.PI * 0.5,
                          }))
                        }
                        className="h-7 px-2.5 rounded-lg border border-zinc-200 bg-white text-[10px] font-medium text-zinc-700 hover:bg-zinc-100 whitespace-nowrap"
                      >
                        垂直
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          patchActiveRuler((inst) => ({...inst, angleRad: 0}))
                        }
                        className="h-7 px-2.5 rounded-lg border border-zinc-200 bg-white text-[10px] font-medium text-zinc-700 hover:bg-zinc-100 whitespace-nowrap"
                      >
                        水平
                      </button>
                    </div>
                  </div>
                )}

                {activeType === 'perspective' && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        aria-pressed={!activeHasVp2}
                        onClick={() => {
                          if (!activeHasVp2) return;
                          patchActiveRuler((inst) => {
                            const next = {...inst};
                            delete next.vp2X;
                            delete next.vp2Y;
                            next.centerX = next.vp1X;
                            next.centerY = next.vp1Y;
                            return next;
                          });
                        }}
                        className={`h-7 rounded-lg border text-[10px] font-semibold transition-colors whitespace-nowrap ${
                          !activeHasVp2
                            ? 'border-zinc-900 bg-zinc-900 text-white'
                            : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
                        }`}
                      >
                        1消失点 (単VP)
                      </button>
                      <button
                        type="button"
                        aria-pressed={activeHasVp2}
                        onClick={() => {
                          if (activeHasVp2) return;
                          const span = Math.max(
                            260,
                            360 / Math.max(0.25, viewportZoom)
                          );
                          patchActiveRuler((inst) => {
                            const cos = Math.cos(inst.angleRad);
                            const sin = Math.sin(inst.angleRad);
                            const vp2X = inst.vp1X + cos * span;
                            const vp2Y = inst.vp1Y + sin * span;
                            return {
                              ...inst,
                              vp2X,
                              vp2Y,
                              centerX: (inst.vp1X + vp2X) * 0.5,
                              centerY: (inst.vp1Y + vp2Y) * 0.5,
                            };
                          });
                        }}
                        className={`h-7 rounded-lg border text-[10px] font-semibold transition-colors whitespace-nowrap ${
                          activeHasVp2
                            ? 'border-zinc-900 bg-zinc-900 text-white'
                            : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
                        }`}
                      >
                        2消失点 (EL連動)
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-pressed={rulerSettings.perspectiveEyeLevelMagnet}
                        onClick={() =>
                          onUpdateRulerSettings((prev) => ({
                            ...prev,
                            perspectiveEyeLevelMagnet:
                              !prev.perspectiveEyeLevelMagnet,
                          }))
                        }
                        className={`flex-1 h-7 px-2 rounded-lg border text-[10px] font-semibold transition-colors flex items-center justify-center gap-1 whitespace-nowrap ${
                          rulerSettings.perspectiveEyeLevelMagnet
                            ? 'border-cyan-600 bg-cyan-600 text-white'
                            : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
                        }`}
                      >
                        <Magnet className="w-3 h-3 shrink-0" />
                        <span>
                          ELマグネット{' '}
                          {rulerSettings.perspectiveEyeLevelMagnet
                            ? 'ON'
                            : 'OFF'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          patchActiveRuler((inst) => {
                            if (
                              typeof inst.vp2X === 'number' &&
                              typeof inst.vp2Y === 'number'
                            ) {
                              const midY = (inst.vp1Y + inst.vp2Y) * 0.5;
                              return {
                                ...inst,
                                vp1Y: midY,
                                vp2Y: midY,
                                centerY: midY,
                                angleRad: 0,
                              };
                            }
                            return {...inst, angleRad: 0};
                          })
                        }
                        className="h-7 px-2.5 rounded-lg border border-zinc-200 bg-white text-[10px] font-medium text-zinc-700 hover:bg-zinc-100 whitespace-nowrap"
                      >
                        EL水平化
                      </button>
                    </div>
                    <p className="text-[10px] text-zinc-500 leading-relaxed">
                      VPドラッグで他EL・中心上下線・交点へ吸着（Altで一時解除 / ShiftでEL平行・垂直移動）
                    </p>
                  </div>
                )}

                {/* Common 15° Snap + Center Button */}
                <div className="flex items-center gap-1.5 pt-0.5">
                  <button
                    type="button"
                    aria-pressed={rulerSettings.angleSnap15}
                    onClick={() =>
                      onUpdateRulerSettings((prev) => ({
                        ...prev,
                        angleSnap15: !prev.angleSnap15,
                      }))
                    }
                    className={`flex-1 h-7 px-2 rounded-lg border text-[10px] font-medium transition-colors whitespace-nowrap ${
                      rulerSettings.angleSnap15
                        ? 'border-zinc-900 bg-zinc-900 text-white'
                        : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
                    }`}
                  >
                    回転15°スナップ {rulerSettings.angleSnap15 ? 'ON' : 'OFF'}
                  </button>
                  <button
                    type="button"
                    onClick={onCenterRulerOnViewport}
                    className="h-7 px-2.5 rounded-lg border border-zinc-200 bg-white text-[10px] font-medium text-zinc-700 hover:bg-zinc-100 transition-colors flex items-center gap-1 whitespace-nowrap shrink-0"
                  >
                    <Crosshair className="w-3 h-3 shrink-0" />
                    <span>中央へ戻す</span>
                  </button>
                </div>
              </div>
            )}
          </>
        ) : (
          /* TAB 2: TEMPLATES + HOLD-KEY STRAIGHT LINE */
          <>
            {/* Built-in Presets */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold text-zinc-700">
                組み込みプリセット（1クリック呼出）
              </div>
              <div className="space-y-1">
                {builtInTemplates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl border border-zinc-200/80 bg-zinc-50/70"
                  >
                    <span className="text-[11px] font-medium text-zinc-800 truncate">
                      {tpl.name}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleApplyTemplate(tpl, 'replace')}
                        className="h-6 px-2 rounded-md bg-zinc-900 text-white text-[10px] font-semibold hover:bg-zinc-800 transition-colors whitespace-nowrap"
                      >
                        置換
                      </button>
                      <button
                        type="button"
                        onClick={() => handleApplyTemplate(tpl, 'append')}
                        className="h-6 px-2 rounded-md border border-zinc-300 bg-white text-zinc-700 text-[10px] font-semibold hover:bg-zinc-100 transition-colors whitespace-nowrap"
                      >
                        追記
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Save Current Page Ruler Tree as Template */}
            <div className="space-y-2 pt-2.5 border-t border-zinc-100">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-zinc-700">
                  マイテンプレート保存
                </span>
                <span className="text-[10px] text-zinc-400 font-mono tabular-nums">
                  基準 {pageWidth}×{pageHeight}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newTemplateName}
                  onChange={(e) => setNewTemplateName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSaveTemplate();
                  }}
                  placeholder="テンプレート名（例: 街並み2点透視）"
                  className="flex-1 min-w-0 h-8 px-2.5 rounded-lg border border-zinc-300 bg-white text-[11px] text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-blue-500"
                />
                <button
                  type="button"
                  disabled={rulerSettings.rulers.length === 0}
                  onClick={handleSaveTemplate}
                  className="h-8 px-2.5 rounded-lg bg-blue-600 text-white text-[11px] font-semibold hover:bg-blue-700 disabled:opacity-40 flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  <span>保存</span>
                </button>
              </div>

              <button
                type="button"
                aria-pressed={autoFitTemplate}
                onClick={() => setAutoFitTemplate((v) => !v)}
                className={`w-full h-7 px-2.5 rounded-lg border text-[10px] font-medium transition-colors flex items-center justify-between whitespace-nowrap ${
                  autoFitTemplate
                    ? 'border-zinc-900 bg-zinc-900 text-white'
                    : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
                }`}
              >
                <span>異サイズ用紙の相対位置自動フィット</span>
                <span className="font-mono">
                  {autoFitTemplate ? 'ON' : 'OFF(記憶位置)'}
                </span>
              </button>

              {userTemplates.length === 0 ? (
                <div className="text-[10px] text-zinc-400 py-1.5 text-center">
                  現在のページの定規・フォルダ配置を名前付きで保存できます
                </div>
              ) : (
                <div className="space-y-1 max-h-[140px] overflow-y-auto">
                  {userTemplates.map((tpl) => (
                    <div
                      key={tpl.id}
                      className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-xl border border-zinc-200 bg-white"
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold text-zinc-800 truncate">
                          {tpl.name}
                        </div>
                        <div className="text-[10px] text-zinc-400 font-mono tabular-nums">
                          {tpl.rulers.length}項目 · {tpl.refWidth}×
                          {tpl.refHeight}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleApplyTemplate(tpl, 'replace')}
                          className="h-6 px-2 rounded-md bg-zinc-900 text-white text-[10px] font-semibold hover:bg-zinc-800 whitespace-nowrap"
                        >
                          置換
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyTemplate(tpl, 'append')}
                          className="h-6 px-2 rounded-md border border-zinc-300 bg-white text-zinc-700 text-[10px] font-semibold hover:bg-zinc-100 whitespace-nowrap"
                        >
                          追記
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteTemplate(tpl.id)}
                          title="テンプレートを削除"
                          className="w-6 h-6 rounded-md flex items-center justify-center text-zinc-400 hover:text-red-600 hover:bg-red-50"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Hold-Key Straight-Line Drawing Settings */}
            <div className="pt-2.5 border-t border-zinc-100 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-zinc-900">
                    キー長押し直線描画
                  </div>
                  <div className="text-[11px] text-zinc-500 mt-0.5">
                    現在キー:{' '}
                    <span className="font-mono text-zinc-800 font-medium">
                      {straightLineShortcutLabel}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenShortcutModal();
                  }}
                  className="h-7 px-2.5 rounded-lg border border-zinc-200 bg-white text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 transition-colors whitespace-nowrap shrink-0"
                >
                  キー変更
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-zinc-100">
                <button
                  type="button"
                  aria-pressed={rulerSettings.straightLineMode === 'preview'}
                  onClick={() =>
                    onUpdateRulerSettings((prev) => ({
                      ...prev,
                      straightLineMode: 'preview',
                    }))
                  }
                  className={`h-7 px-2 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                    rulerSettings.straightLineMode === 'preview'
                      ? 'bg-white text-zinc-900 shadow-xs font-semibold'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  プレビュー確定
                </button>
                <button
                  type="button"
                  aria-pressed={rulerSettings.straightLineMode === 'realtime'}
                  onClick={() =>
                    onUpdateRulerSettings((prev) => ({
                      ...prev,
                      straightLineMode: 'realtime',
                    }))
                  }
                  className={`h-7 px-2 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                    rulerSettings.straightLineMode === 'realtime'
                      ? 'bg-white text-zinc-900 shadow-xs font-semibold'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  リアルタイムなぞり
                </button>
              </div>

              <button
                type="button"
                aria-pressed={rulerSettings.straightLineAngleSnap15}
                onClick={() =>
                  onUpdateRulerSettings((prev) => ({
                    ...prev,
                    straightLineAngleSnap15: !prev.straightLineAngleSnap15,
                  }))
                }
                className={`w-full h-8 px-3 rounded-lg border text-[11px] font-medium transition-colors flex items-center justify-between whitespace-nowrap ${
                  rulerSettings.straightLineAngleSnap15
                    ? 'border-zinc-900 bg-zinc-900 text-white'
                    : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-100'
                }`}
              >
                <span>長押し直線の15°角度スナップ</span>
                <span className="font-mono">
                  {rulerSettings.straightLineAngleSnap15 ? 'ON' : 'OFF'}
                </span>
              </button>
            </div>
          </>
        )}
      </div>

      {/* Floating Context Menu for Ruler Tree Row */}
      {contextMenu && contextTarget && (
        <div
          style={{
            left: Math.min(contextMenu.x, window.innerWidth - 180),
            top: Math.min(contextMenu.y, window.innerHeight - 210),
          }}
          onClick={(e) => e.stopPropagation()}
          className="fixed z-50 w-44 rounded-xl bg-white border border-zinc-200 shadow-xl py-1 text-[11px] text-zinc-800"
        >
          <button
            type="button"
            onClick={() => {
              setRenamingId(contextTarget.id);
              setRenameDraft(contextTarget.name);
              setContextMenu(null);
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-zinc-100 flex items-center gap-2"
          >
            <span>名前を変更</span>
          </button>

          {!contextTarget.isFolder && (
            <button
              type="button"
              disabled={!canAddMore}
              onClick={() => {
                handleDuplicateItem(contextTarget.id);
                setContextMenu(null);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-zinc-100 disabled:opacity-40 flex items-center gap-2"
            >
              <Copy className="w-3 h-3 text-zinc-500" />
              <span>複製</span>
            </button>
          )}

          {Boolean(contextTarget.parentFolderId) && (
            <button
              type="button"
              onClick={() => {
                handleMoveToFolder(contextTarget.id, '');
                setContextMenu(null);
              }}
              className="w-full px-3 py-1.5 text-left hover:bg-zinc-100"
            >
              フォルダから出す
            </button>
          )}

          {contextAvailableFolders.length > 0 && (
            <div className="border-t border-zinc-100 mt-1 pt-1">
              <div className="px-3 py-0.5 text-[10px] text-zinc-400">
                フォルダへ移動
              </div>
              {contextAvailableFolders.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => {
                    handleMoveToFolder(contextTarget.id, f.id);
                    setContextMenu(null);
                  }}
                  className="w-full px-3 py-1 text-left hover:bg-zinc-100 truncate flex items-center gap-1.5"
                >
                  <Folder className="w-3 h-3 text-amber-500 shrink-0" />
                  <span className="truncate">{f.name}</span>
                </button>
              ))}
            </div>
          )}

          <div className="border-t border-zinc-100 mt-1 pt-1">
            {contextTarget.isFolder && (
              <button
                type="button"
                onClick={() => {
                  handleDeleteItem(contextTarget.id, true);
                  setContextMenu(null);
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-zinc-100"
              >
                フォルダ解除（中身を残す）
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                handleDeleteItem(contextTarget.id, false);
                setContextMenu(null);
              }}
              className="w-full px-3 py-1.5 text-left text-red-600 hover:bg-red-50 flex items-center gap-2"
            >
              <Trash2 className="w-3 h-3" />
              <span>{contextTarget.isFolder ? 'フォルダごと削除' : '削除'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
