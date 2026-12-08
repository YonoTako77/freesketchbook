import {
  MAX_PAGE_RULERS,
  RulerInstance,
  createRulerInstance,
  generateRulerId,
  normalizeRulerInstancesList,
} from './board';

export interface RulerTemplateRecord {
  id: string;
  name: string;
  builtIn?: boolean;
  refWidth: number;
  refHeight: number;
  createdAt: number;
  rulers: RulerInstance[];
}

const RULER_TEMPLATES_STORAGE_KEY = 'shirobook_ruler_templates_v1';

/**
 * Generates built-in 1-click ruler presets sized naturally to the current page dimensions.
 */
export function buildBuiltInRulerTemplates(
  pageWidth: number,
  pageHeight: number
): RulerTemplateRecord[] {
  const w = Math.max(200, pageWidth);
  const h = Math.max(200, pageHeight);
  const cx = w * 0.5;
  const elY = h * 0.48;
  const vpOffset = Math.max(w * 0.55, 420);

  // 1. 2-Point Perspective (Dual VP on horizontal EL + Vertical Parallel guide)
  const f2p = 'builtin-2pt-folder';
  const twoPoint: RulerTemplateRecord = {
    id: 'builtin-2pt',
    name: '2点透視（標準）',
    builtIn: true,
    refWidth: w,
    refHeight: h,
    createdAt: 0,
    rulers: [
      createRulerInstance({
        id: f2p,
        name: '2点透視',
        isFolder: true,
        folderExpanded: true,
        visible: true,
        locked: false,
      }),
      createRulerInstance({
        id: 'builtin-2pt-persp',
        name: '2点パース (EL)',
        type: 4,
        parentFolderId: f2p,
        centerX: cx,
        centerY: elY,
        angleRad: 0,
        vp1X: cx - vpOffset,
        vp1Y: elY,
        vp2X: cx + vpOffset,
        vp2Y: elY,
      }),
      createRulerInstance({
        id: 'builtin-2pt-vert',
        name: '垂直ガイド (90°)',
        type: 1,
        parentFolderId: f2p,
        centerX: cx,
        centerY: h * 0.5,
        angleRad: Math.PI * 0.5,
      }),
    ],
  };

  // 2. 3-Point Perspective (Low-angle / あおり: 2 VPs on low EL + 3rd zenith VP on center perpendicular)
  const f3p = 'builtin-3pt-folder';
  const lowElY = h * 0.68;
  const threePointLow: RulerTemplateRecord = {
    id: 'builtin-3pt-low',
    name: '3点透視（あおり）',
    builtIn: true,
    refWidth: w,
    refHeight: h,
    createdAt: 0,
    rulers: [
      createRulerInstance({
        id: f3p,
        name: '3点透視あおり',
        isFolder: true,
        folderExpanded: true,
        visible: true,
        locked: false,
      }),
      createRulerInstance({
        id: 'builtin-3pt-el',
        name: '左右消失点 (EL)',
        type: 4,
        parentFolderId: f3p,
        centerX: cx,
        centerY: lowElY,
        angleRad: 0,
        vp1X: cx - vpOffset * 1.05,
        vp1Y: lowElY,
        vp2X: cx + vpOffset * 1.05,
        vp2Y: lowElY,
      }),
      createRulerInstance({
        id: 'builtin-3pt-zenith',
        name: '第3消失点（あおり）',
        type: 4,
        parentFolderId: f3p,
        centerX: cx,
        centerY: -h * 0.45,
        angleRad: 0,
        vp1X: cx,
        vp1Y: -h * 0.45,
      }),
    ],
  };

  // 3. Horizontal + Vertical Parallel Guides
  const fHv = 'builtin-hv-folder';
  const hvGuides: RulerTemplateRecord = {
    id: 'builtin-hv',
    name: '水平・垂直平行ガイド',
    builtIn: true,
    refWidth: w,
    refHeight: h,
    createdAt: 0,
    rulers: [
      createRulerInstance({
        id: fHv,
        name: '水平・垂直ガイド',
        isFolder: true,
        folderExpanded: true,
        visible: true,
        locked: false,
      }),
      createRulerInstance({
        id: 'builtin-hv-h',
        name: '水平平行線 (0°)',
        type: 1,
        parentFolderId: fHv,
        centerX: cx,
        centerY: h * 0.5,
        angleRad: 0,
      }),
      createRulerInstance({
        id: 'builtin-hv-v',
        name: '垂直平行線 (90°)',
        type: 1,
        parentFolderId: fHv,
        centerX: cx,
        centerY: h * 0.5,
        angleRad: Math.PI * 0.5,
      }),
    ],
  };

  return [twoPoint, threePointLow, hvGuides];
}

export function loadUserRulerTemplates(): RulerTemplateRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RULER_TEMPLATES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: RulerTemplateRecord[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== 'object') continue;
      const t = item as Partial<RulerTemplateRecord>;
      const rulers = normalizeRulerInstancesList(t.rulers);
      if (rulers.length === 0) continue;
      out.push({
        id:
          typeof t.id === 'string' && t.id
            ? t.id
            : generateRulerId('rtpl'),
        name:
          typeof t.name === 'string' && t.name.trim()
            ? t.name.trim()
            : '定規テンプレート',
        builtIn: false,
        refWidth:
          typeof t.refWidth === 'number' && t.refWidth > 0 ? t.refWidth : 1920,
        refHeight:
          typeof t.refHeight === 'number' && t.refHeight > 0
            ? t.refHeight
            : 1080,
        createdAt:
          typeof t.createdAt === 'number' && Number.isFinite(t.createdAt)
            ? t.createdAt
            : Date.now(),
        rulers,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function saveUserRulerTemplates(
  templates: readonly RulerTemplateRecord[]
): void {
  if (typeof window === 'undefined') return;
  try {
    const onlyUser = templates.filter((t) => !t.builtIn);
    window.localStorage.setItem(
      RULER_TEMPLATES_STORAGE_KEY,
      JSON.stringify(onlyUser)
    );
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Clones a template's ruler tree with fresh unique IDs, optionally auto-fitting
 * coordinates proportionally from (refWidth, refHeight) to (targetWidth, targetHeight).
 */
export function instantiateTemplateRulers(
  template: RulerTemplateRecord,
  options: {
    targetWidth: number;
    targetHeight: number;
    autoFit: boolean;
    wrapInFolderName?: string;
  }
): RulerInstance[] {
  const sx =
    options.autoFit && template.refWidth > 0
      ? options.targetWidth / template.refWidth
      : 1;
  const sy =
    options.autoFit && template.refHeight > 0
      ? options.targetHeight / template.refHeight
      : 1;
  const sMin = Math.min(sx, sy);

  const idMap = new Map<string, string>();
  for (const r of template.rulers) {
    idMap.set(r.id, generateRulerId(r.isFolder ? 'rfolder' : 'ruler'));
  }

  let wrapperFolderId: string | null = null;
  const result: RulerInstance[] = [];

  // When appending as folder: if template doesn't already have a single root folder containing all items, create a wrapper folder
  if (options.wrapInFolderName) {
    const roots = template.rulers.filter((r) => !r.parentFolderId);
    const alreadySingleRootFolder =
      roots.length === 1 && Boolean(roots[0].isFolder);
    if (!alreadySingleRootFolder) {
      wrapperFolderId = generateRulerId('rfolder');
      result.push(
        createRulerInstance({
          id: wrapperFolderId,
          name: options.wrapInFolderName,
          isFolder: true,
          folderExpanded: true,
          visible: true,
          locked: false,
        })
      );
    }
  }

  for (const r of template.rulers) {
    const newId = idMap.get(r.id)!;
    const mappedParent = r.parentFolderId
      ? idMap.get(r.parentFolderId) ?? ''
      : wrapperFolderId ?? '';

    const nextRx = r.ellipseLockCircle
      ? Math.max(16, r.ellipseRx * sMin)
      : Math.max(16, r.ellipseRx * sx);
    const nextRy = r.ellipseLockCircle
      ? nextRx
      : Math.max(16, r.ellipseRy * sy);

    // Adjust angleRad if aspect scaling changed (only for line/parallel)
    let nextAngle = r.angleRad;
    if (
      options.autoFit &&
      Math.abs(sx - sy) > 1e-4 &&
      (r.type === 0 || r.type === 1)
    ) {
      nextAngle = Math.atan2(Math.sin(r.angleRad) * sy, Math.cos(r.angleRad) * sx);
    }

    result.push(
      createRulerInstance({
        ...r,
        id: newId,
        parentFolderId: mappedParent,
        centerX: r.centerX * sx,
        centerY: r.centerY * sy,
        angleRad: nextAngle,
        ellipseRx: nextRx,
        ellipseRy: nextRy,
        vp1X: r.vp1X * sx,
        vp1Y: r.vp1Y * sy,
        ...(typeof r.vp2X === 'number' && typeof r.vp2Y === 'number'
          ? {vp2X: r.vp2X * sx, vp2Y: r.vp2Y * sy}
          : {}),
      })
    );
  }

  return result.slice(0, MAX_PAGE_RULERS);
}
