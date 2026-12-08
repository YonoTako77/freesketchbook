import {
  MangaBindingDirection,
  MangaTomboSettings,
  clampDpi,
} from '../types/sketchbook';

export interface Rect2D {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MangaTomboGeometry {
  pageWidth: number;
  pageHeight: number;
  dpi: number;
  isSpread: boolean;
  pxPerMm: number;
  bleedPx: number;
  innerMarginXPx: number;
  innerMarginYPx: number;
  /** Full bleed rect [0, 0, pageWidth, pageHeight] */
  bleedRect: Rect2D;
  /** Trim / Finish frame (仕上がり枠) */
  finishRect: Rect2D;
  /** Basic / Inner frame (基本枠). On spread pages, represents combined outer span */
  innerRect: Rect2D;
  /** Left half finish & inner frames (only meaningful when isSpread = true) */
  leftFinishRect: Rect2D;
  leftInnerRect: Rect2D;
  /** Right half finish & inner frames (only meaningful when isSpread = true) */
  rightFinishRect: Rect2D;
  rightInnerRect: Rect2D;
  /** Center X of spread spine (ノド) */
  centerX: number;
}

export function computeMangaTomboGeometry(
  pageWidth: number,
  pageHeight: number,
  dpi: number,
  isSpread: boolean,
  tombo: MangaTomboSettings
): MangaTomboGeometry {
  const w = Math.max(32, Math.round(pageWidth));
  const h = Math.max(32, Math.round(pageHeight));
  const safeDpi = clampDpi(dpi);
  const pxPerMm = safeDpi / 25.4;

  const rawBleedPx = Math.max(0, tombo.bleedMm) * pxPerMm;
  const maxBleedX = Math.max(0, (isSpread ? w * 0.25 : w * 0.5) - 16);
  const maxBleedY = Math.max(0, h * 0.5 - 16);
  const bleedPx = Math.min(rawBleedPx, maxBleedX, maxBleedY);

  const finishRect: Rect2D = {
    x: bleedPx,
    y: bleedPx,
    w: Math.max(16, w - bleedPx * 2),
    h: Math.max(16, h - bleedPx * 2),
  };

  const centerX = w * 0.5;
  const rawMarginX = Math.max(0, tombo.innerMarginXMm) * pxPerMm;
  const rawMarginY = Math.max(0, tombo.innerMarginYMm) * pxPerMm;

  const maxSingleInnerX = Math.max(
    0,
    (isSpread ? centerX - bleedPx : finishRect.w) * 0.5 - 8
  );
  const maxInnerY = Math.max(0, finishRect.h * 0.5 - 8);
  const innerMarginXPx = Math.min(rawMarginX, maxSingleInnerX);
  const innerMarginYPx = Math.min(rawMarginY, maxInnerY);

  const innerRect: Rect2D = {
    x: finishRect.x + innerMarginXPx,
    y: finishRect.y + innerMarginYPx,
    w: Math.max(16, finishRect.w - innerMarginXPx * 2),
    h: Math.max(16, finishRect.h - innerMarginYPx * 2),
  };

  const leftFinishRect: Rect2D = isSpread
    ? {
        x: finishRect.x,
        y: finishRect.y,
        w: Math.max(16, centerX - finishRect.x),
        h: finishRect.h,
      }
    : finishRect;

  const rightFinishRect: Rect2D = isSpread
    ? {
        x: centerX,
        y: finishRect.y,
        w: Math.max(16, finishRect.x + finishRect.w - centerX),
        h: finishRect.h,
      }
    : finishRect;

  const leftInnerRect: Rect2D = isSpread
    ? {
        x: leftFinishRect.x + innerMarginXPx,
        y: leftFinishRect.y + innerMarginYPx,
        w: Math.max(16, leftFinishRect.w - innerMarginXPx * 2),
        h: Math.max(16, leftFinishRect.h - innerMarginYPx * 2),
      }
    : innerRect;

  const rightInnerRect: Rect2D = isSpread
    ? {
        x: rightFinishRect.x + innerMarginXPx,
        y: rightFinishRect.y + innerMarginYPx,
        w: Math.max(16, rightFinishRect.w - innerMarginXPx * 2),
        h: Math.max(16, rightFinishRect.h - innerMarginYPx * 2),
      }
    : innerRect;

  return {
    pageWidth: w,
    pageHeight: h,
    dpi: safeDpi,
    isSpread,
    pxPerMm,
    bleedPx,
    innerMarginXPx,
    innerMarginYPx,
    bleedRect: {x: 0, y: 0, w, h},
    finishRect,
    innerRect,
    leftFinishRect,
    leftInnerRect,
    rightFinishRect,
    rightInnerRect,
    centerX,
  };
}

export interface DrawMangaTomboOptions {
  pageWidth: number;
  pageHeight: number;
  dpi: number;
  isSpread: boolean;
  tombo: MangaTomboSettings;
  /** Viewport zoom (for screen-space crisp hairlines). Omit or pass 1 for 1:1 export */
  zoom?: number;
  /** Optional stroke color override (defaults to classic non-photo-blue cyan) */
  color?: string;
}

/**
 * Draws authentic Japanese manga manuscript tombo marks (断ち切り線・仕上がり枠・
 * 基本枠・二重L字コーナートンボ・十字センタートンボ・見開き中央ノド線) in world page space.
 */
export function drawMangaTombo(
  ctx: CanvasRenderingContext2D,
  options: DrawMangaTomboOptions
): void {
  const {pageWidth, pageHeight, dpi, isSpread, tombo} = options;
  if (!tombo.enabled) return;

  const geom = computeMangaTomboGeometry(
    pageWidth,
    pageHeight,
    dpi,
    isSpread,
    tombo
  );

  const zoom = options.zoom && options.zoom > 0 ? options.zoom : 1;
  const isExportMode = options.zoom === undefined;
  const baseLineW = isExportMode
    ? Math.max(1.25, Math.round((geom.dpi / 150) * 10) / 10)
    : Math.max(0.75, 1.15 / zoom);
  const thinLineW = baseLineW * 0.85;
  const strongLineW = baseLineW * 1.25;

  const primaryColor = options.color ?? 'rgba(14, 165, 233, 0.78)';
  const subtleColor = options.color ?? 'rgba(14, 165, 233, 0.45)';
  const nodonColor = options.color ?? 'rgba(2, 132, 199, 0.72)';

  const {finishRect: f, innerRect: inner, bleedPx, centerX} = geom;
  const fRight = f.x + f.w;
  const fBottom = f.y + f.h;

  ctx.save();
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';

  // 1. Outer Bleed Boundary (断ち切り線 - subtle dashed line along page edge inset by half stroke)
  ctx.save();
  ctx.strokeStyle = subtleColor;
  ctx.lineWidth = thinLineW;
  const dash = baseLineW * 5;
  ctx.setLineDash([dash, dash * 0.75]);
  ctx.strokeRect(
    thinLineW * 0.5,
    thinLineW * 0.5,
    Math.max(1, geom.pageWidth - thinLineW),
    Math.max(1, geom.pageHeight - thinLineW)
  );
  ctx.restore();

  // 2. Finish / Trim Frame (仕上がり枠)
  ctx.strokeStyle = primaryColor;
  ctx.lineWidth = baseLineW;
  ctx.strokeRect(f.x, f.y, f.w, f.h);

  // 3. Basic / Inner Frame (基本枠)
  ctx.strokeStyle = primaryColor;
  ctx.lineWidth = baseLineW;
  if (isSpread) {
    ctx.strokeRect(
      geom.leftInnerRect.x,
      geom.leftInnerRect.y,
      geom.leftInnerRect.w,
      geom.leftInnerRect.h
    );
    ctx.strokeRect(
      geom.rightInnerRect.x,
      geom.rightInnerRect.y,
      geom.rightInnerRect.w,
      geom.rightInnerRect.h
    );
  } else {
    ctx.strokeRect(inner.x, inner.y, inner.w, inner.h);
  }

  // 4. Japanese Corner Tombo Marks (二重L字コーナートンボ)
  // Positioned around the 4 corners of the finish/bleed zone
  const armLen = Math.max(
    bleedPx * 2.2,
    Math.min(Math.min(f.w, f.h) * 0.08, 8 * geom.pxPerMm)
  );
  const gap = Math.max(2, bleedPx * 0.35);

  const drawCornerTombo = (
    fx: number,
    fy: number,
    dirX: 1 | -1,
    dirY: 1 | -1
  ) => {
    const bx = fx - dirX * bleedPx;
    const by = fy - dirY * bleedPx;

    ctx.beginPath();
    // Finish-aligned outer ticks (extending from bleed edge along finish line)
    ctx.moveTo(fx, by);
    ctx.lineTo(fx, fy - dirY * (bleedPx + armLen * 0.45));
    ctx.moveTo(bx, fy);
    ctx.lineTo(fx - dirX * (bleedPx + armLen * 0.45), fy);

    // Classic Japanese double-L corner registration marks
    // Inner L on finish line corner (extending slightly into margin along bleed/finish)
    ctx.moveTo(fx, fy - dirY * bleedPx);
    ctx.lineTo(fx, fy + dirY * Math.min(armLen * 0.65, geom.innerMarginYPx * 0.45));
    ctx.moveTo(fx - dirX * bleedPx, fy);
    ctx.lineTo(fx + dirX * Math.min(armLen * 0.65, geom.innerMarginXPx * 0.45), fy);

    // Outer L at bleed corner (when bleedPx > 1)
    if (bleedPx >= 1.5) {
      const outerArm = Math.min(armLen * 0.75, Math.max(bleedPx * 1.8, 12));
      ctx.moveTo(bx + dirX * gap, by);
      ctx.lineTo(bx + dirX * outerArm, by);
      ctx.moveTo(bx, by + dirY * gap);
      ctx.lineTo(bx, by + dirY * outerArm);
    }
    ctx.stroke();
  };

  ctx.strokeStyle = primaryColor;
  ctx.lineWidth = strongLineW;
  drawCornerTombo(f.x, f.y, 1, 1); // Top-Left
  drawCornerTombo(fRight, f.y, -1, 1); // Top-Right
  drawCornerTombo(f.x, fBottom, 1, -1); // Bottom-Left
  drawCornerTombo(fRight, fBottom, -1, -1); // Bottom-Right

  // 5. Center Cross Tombo Marks (センタートンボ at top/bottom/left/right midpoints)
  const crossHalf = Math.max(
    4,
    Math.min(5 * geom.pxPerMm, Math.min(f.w, f.h) * 0.035)
  );
  const midX = f.x + f.w * 0.5;
  const midY = f.y + f.h * 0.5;

  const drawCenterCross = (cx: number, cy: number) => {
    ctx.beginPath();
    ctx.moveTo(cx - crossHalf, cy);
    ctx.lineTo(cx + crossHalf, cy);
    ctx.moveTo(cx, cy - crossHalf);
    ctx.lineTo(cx, cy + crossHalf);
    ctx.stroke();
  };

  ctx.lineWidth = strongLineW;
  drawCenterCross(midX, Math.max(crossHalf * 0.5, f.y * 0.5));
  drawCenterCross(midX, Math.min(geom.pageHeight - crossHalf * 0.5, fBottom + (geom.pageHeight - fBottom) * 0.5));
  drawCenterCross(Math.max(crossHalf * 0.5, f.x * 0.5), midY);
  drawCenterCross(Math.min(geom.pageWidth - crossHalf * 0.5, fRight + (geom.pageWidth - fRight) * 0.5), midY);

  // 6. Spread Center Nodon Line (見開き中央ノド線)
  if (isSpread && tombo.includeCenterNodon) {
    ctx.save();
    ctx.strokeStyle = nodonColor;
    ctx.lineWidth = strongLineW;
    ctx.setLineDash([baseLineW * 6, baseLineW * 4]);
    ctx.beginPath();
    ctx.moveTo(centerX, 0);
    ctx.lineTo(centerX, geom.pageHeight);
    ctx.stroke();

    // Solid top/bottom spine registration ticks
    ctx.setLineDash([]);
    const tickH = Math.max(bleedPx + 10, geom.innerMarginYPx * 0.6);
    ctx.beginPath();
    ctx.moveTo(centerX, 0);
    ctx.lineTo(centerX, tickH);
    ctx.moveTo(centerX, geom.pageHeight - tickH);
    ctx.lineTo(centerX, geom.pageHeight);
    ctx.stroke();
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Renders the tombo guide onto an offscreen transparent canvas (used for PSD `トンボガイド` layer).
 * Supports optional `'left'` or `'right'` half cropping when auto-splitting spread pages.
 */
export function renderTomboLayerCanvas(params: {
  pageWidth: number;
  pageHeight: number;
  dpi: number;
  isSpread: boolean;
  tombo: MangaTomboSettings;
  slice?: 'full' | 'left' | 'right';
}): HTMLCanvasElement | null {
  if (!params.tombo.enabled) return null;
  const fullW = Math.max(1, Math.round(params.pageWidth));
  const fullH = Math.max(1, Math.round(params.pageHeight));
  const slice = params.slice ?? 'full';

  if (slice === 'full' || !params.isSpread) {
    const c = document.createElement('canvas');
    c.width = fullW;
    c.height = fullH;
    const ctx = c.getContext('2d');
    if (!ctx) return null;
    drawMangaTombo(ctx, {
      pageWidth: fullW,
      pageHeight: fullH,
      dpi: params.dpi,
      isSpread: params.isSpread,
      tombo: params.tombo,
    });
    return c;
  }

  const halfW = Math.max(1, Math.floor(fullW * 0.5));
  const outW = slice === 'left' ? halfW : fullW - halfW;
  const offsetX = slice === 'left' ? 0 : halfW;

  const c = document.createElement('canvas');
  c.width = outW;
  c.height = fullH;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  ctx.save();
  ctx.translate(-offsetX, 0);
  drawMangaTombo(ctx, {
    pageWidth: fullW,
    pageHeight: fullH,
    dpi: params.dpi,
    isSpread: true,
    tombo: params.tombo,
  });
  ctx.restore();
  return c;
}

// ============================================================================
// Phase S-2: 12 Manga Panel Templates
// ============================================================================

export type MangaPanelTemplateId =
  | 'yonkoma'
  | 'yonkoma-2col'
  | 'yonkoma-2col-titled'
  | 'grid-2x2'
  | 'grid-2x3'
  | 'grid-3x2'
  | 'grid-3x3'
  | 'asym-intro'
  | 'asym-vertical'
  | 'asym-climax'
  | 'spread-panoramic'
  | 'spread-dynamic';

export type MangaPanelCategory = '4コマ' | '均等割り' | 'アシンメトリー' | '見開き専用';

export type MangaPanelFrameBasis = 'inner' | 'finish';

export type MangaSpreadPanelTarget = 'right' | 'left' | 'both';

export interface MangaPanelTemplateDef {
  id: MangaPanelTemplateId;
  name: string;
  shortName: string;
  category: MangaPanelCategory;
  desc: string;
  spreadOnly?: boolean;
  supportsTitleBox?: boolean;
}

export const MANGA_PANEL_TEMPLATES: readonly MangaPanelTemplateDef[] = [
  {
    id: 'yonkoma',
    name: '基本 4 コマ',
    shortName: '4コマ',
    category: '4コマ',
    desc: '縦 4 段の基本構成（タイトル枠の ON/OFF 切替対応）',
    supportsTitleBox: true,
  },
  {
    id: 'yonkoma-2col',
    name: '4 コマ 2 列（2×4・タイトルなし）',
    shortName: '2列4コマ',
    category: '4コマ',
    desc: '1 ページに 2 本の 4 コマを並列配置（上部タイトル枠なし・計 8 コマ）',
  },
  {
    id: 'yonkoma-2col-titled',
    name: '4 コマ 2 列（2×4・タイトルあり）',
    shortName: '2列4コマ+題',
    category: '4コマ',
    desc: '各列の上部にタイトル枠を備えた 2 本 4 コマ配置（計 10 枠）',
  },
  {
    id: 'grid-2x2',
    name: '均等割り 2×2',
    shortName: '2×2',
    category: '均等割り',
    desc: '見やすい 4 コマ均等グリッド',
  },
  {
    id: 'grid-2x3',
    name: '均等割り 2×3',
    shortName: '2×3',
    category: '均等割り',
    desc: '2 列 × 3 段（6 コマ）の標準構成',
  },
  {
    id: 'grid-3x2',
    name: '均等割り 3×2',
    shortName: '3×2',
    category: '均等割り',
    desc: '3 列 × 2 段（6 コマ）のテンポ重視構成',
  },
  {
    id: 'grid-3x3',
    name: '均等割り 3×3',
    shortName: '3×3',
    category: '均等割り',
    desc: '3 列 × 3 段（9 コマ）の細密・ネーム向け構成',
  },
  {
    id: 'asym-intro',
    name: 'アシンメトリー（導入・大ゴマ）',
    shortName: '導入大ゴマ',
    category: 'アシンメトリー',
    desc: '上段ワイド 1 コマ＋中下段の緩急ある 5 コマ割り',
  },
  {
    id: 'asym-vertical',
    name: 'アシンメトリー（縦長リズム）',
    shortName: '縦長リズム',
    category: 'アシンメトリー',
    desc: '縦長アクセントコマ＋会話 2 段＋下段ワイドの 5 コマ割り',
  },
  {
    id: 'asym-climax',
    name: 'アシンメトリー（中段大ゴマ）',
    shortName: '中段見せ場',
    category: 'アシンメトリー',
    desc: '導入 2 コマ＋中央大見せ場＋締め 3 コマの 6 コマ割り',
  },
  {
    id: 'spread-panoramic',
    name: '見開き専用（パノラマ大ゴマ）',
    shortName: 'パノラマ',
    category: '見開き専用',
    desc: '中央ノドを跨ぐ上段パノラマ大ゴマ＋下段左右コマ',
    spreadOnly: true,
  },
  {
    id: 'spread-dynamic',
    name: '見開き専用（大胆見開き＋連コマ）',
    shortName: 'ダイナミック',
    category: '見開き専用',
    desc: '見開きワイドの大ゴマ＋左右バランスの取れた迫力構成',
    spreadOnly: true,
  },
] as const;

export interface MangaPanelInsertOptions {
  templateId: MangaPanelTemplateId;
  lineWidthPx: number;
  gutterXMm: number;
  gutterYMm: number;
  frameBasis: MangaPanelFrameBasis;
  includeYonkomaTitle: boolean;
  mirrorForBinding: boolean;
  spreadTarget: MangaSpreadPanelTarget;
}

export function createDefaultMangaPanelOptions(
  bindingDirection: MangaBindingDirection = 'rtl'
): MangaPanelInsertOptions {
  return {
    templateId: 'grid-2x3',
    lineWidthPx: 4,
    gutterXMm: 4.0,
    gutterYMm: 6.0,
    frameBasis: 'inner',
    includeYonkomaTitle: true,
    mirrorForBinding: bindingDirection === 'ltr',
    spreadTarget: 'both',
  };
}

/**
 * Helper to lay out rows with weighted heights and per-row weighted column widths,
 * respecting exact horizontal/vertical pixel gutters inside `area`.
 */
function layoutWeightedRows(
  area: Rect2D,
  rowDefs: Array<{weight: number; cols: number[]}>,
  gutterX: number,
  gutterY: number
): Rect2D[] {
  const rows = rowDefs.length;
  if (rows === 0) return [];
  const safeGy = Math.min(gutterY, Math.max(0, (area.h - rows * 12) / Math.max(1, rows - 1)));
  const totalWeightY = rowDefs.reduce((s, r) => s + r.weight, 0);
  const availH = Math.max(16, area.h - safeGy * (rows - 1));
  const out: Rect2D[] = [];

  let curY = area.y;
  for (let r = 0; r < rows; r++) {
    const def = rowDefs[r];
    const rowH =
      r === rows - 1
        ? area.y + area.h - curY
        : (availH * def.weight) / totalWeightY;
    const cols = def.cols.length;
    const safeGx = Math.min(
      gutterX,
      Math.max(0, (area.w - cols * 12) / Math.max(1, cols - 1))
    );
    const totalWeightX = def.cols.reduce((s, w) => s + w, 0);
    const availW = Math.max(16, area.w - safeGx * (cols - 1));

    let curX = area.x;
    for (let c = 0; c < cols; c++) {
      const colW =
        c === cols - 1
          ? area.x + area.w - curX
          : (availW * def.cols[c]) / totalWeightX;
      out.push({x: curX, y: curY, w: Math.max(4, colW), h: Math.max(4, rowH)});
      curX += colW + safeGx;
    }
    curY += rowH + safeGy;
  }
  return out;
}

function mirrorRectsWithinArea(rects: Rect2D[], area: Rect2D): Rect2D[] {
  return rects.map((r) => ({
    x: area.x + (area.x + area.w - (r.x + r.w)),
    y: r.y,
    w: r.w,
    h: r.h,
  }));
}

function generateSingleAreaPanels(
  templateId: MangaPanelTemplateId,
  area: Rect2D,
  gutterX: number,
  gutterY: number,
  includeYonkomaTitle: boolean,
  mirrorX: boolean
): Rect2D[] {
  let rects: Rect2D[] = [];

  switch (templateId) {
    case 'yonkoma': {
      // Classic Japanese 4-koma strip centered horizontally (~58% width)
      const stripW = Math.max(32, area.w * 0.58);
      const stripX = area.x + (area.w - stripW) * 0.5;
      const titleH = includeYonkomaTitle ? area.h * 0.14 : 0;
      const bodyTop = area.y + (includeYonkomaTitle ? titleH + gutterY : 0);
      const bodyH = Math.max(32, area.y + area.h - bodyTop);

      if (includeYonkomaTitle) {
        rects.push({
          x: stripX,
          y: area.y,
          w: stripW,
          h: Math.max(16, titleH),
        });
      }
      const stripArea: Rect2D = {x: stripX, y: bodyTop, w: stripW, h: bodyH};
      rects.push(
        ...layoutWeightedRows(
          stripArea,
          [
            {weight: 1, cols: [1]},
            {weight: 1, cols: [1]},
            {weight: 1, cols: [1]},
            {weight: 1, cols: [1]},
          ],
          gutterX,
          gutterY
        )
      );
      break;
    }

    case 'yonkoma-2col':
    case 'yonkoma-2col-titled': {
      // Two side-by-side 4-koma strips on one page (magazine 2x4 layout), with or without top title boxes
      const withTitle = templateId === 'yonkoma-2col-titled';
      const minStripW = 24;
      const desiredColGap = Math.max(gutterX * 2.2, area.w * 0.065);
      const colGap = Math.min(
        desiredColGap,
        Math.max(0, area.w - minStripW * 2)
      );
      const stripW = Math.max(minStripW, (area.w - colGap) * 0.5);
      const colXs = [area.x, area.x + stripW + colGap];

      const titleH = withTitle ? area.h * 0.13 : 0;
      const titleGap = withTitle ? Math.min(gutterY, Math.max(0, area.h - titleH - 48)) : 0;
      const bodyTop = area.y + (withTitle ? titleH + titleGap : 0);
      const bodyH = Math.max(32, area.y + area.h - bodyTop);

      for (const sx of colXs) {
        if (withTitle) {
          rects.push({
            x: sx,
            y: area.y,
            w: stripW,
            h: Math.max(14, titleH),
          });
        }
        const stripArea: Rect2D = {x: sx, y: bodyTop, w: stripW, h: bodyH};
        rects.push(
          ...layoutWeightedRows(
            stripArea,
            [
              {weight: 1, cols: [1]},
              {weight: 1, cols: [1]},
              {weight: 1, cols: [1]},
              {weight: 1, cols: [1]},
            ],
            gutterX,
            gutterY
          )
        );
      }
      break;
    }

    case 'grid-2x2':
      rects = layoutWeightedRows(
        area,
        [
          {weight: 1, cols: [1, 1]},
          {weight: 1, cols: [1, 1]},
        ],
        gutterX,
        gutterY
      );
      break;

    case 'grid-2x3':
      rects = layoutWeightedRows(
        area,
        [
          {weight: 1, cols: [1, 1]},
          {weight: 1, cols: [1, 1]},
          {weight: 1, cols: [1, 1]},
        ],
        gutterX,
        gutterY
      );
      break;

    case 'grid-3x2':
      rects = layoutWeightedRows(
        area,
        [
          {weight: 1, cols: [1, 1, 1]},
          {weight: 1, cols: [1, 1, 1]},
        ],
        gutterX,
        gutterY
      );
      break;

    case 'grid-3x3':
      rects = layoutWeightedRows(
        area,
        [
          {weight: 1, cols: [1, 1, 1]},
          {weight: 1, cols: [1, 1, 1]},
          {weight: 1, cols: [1, 1, 1]},
        ],
        gutterX,
        gutterY
      );
      break;

    case 'asym-intro':
      // RTL default: top wide establishing panel, mid 2 (left 40%, right 60%), bottom 2 (left 62%, right 38%)
      rects = layoutWeightedRows(
        area,
        [
          {weight: 1.35, cols: [1]},
          {weight: 0.95, cols: [0.42, 0.58]},
          {weight: 1.0, cols: [0.62, 0.38]},
        ],
        gutterX,
        gutterY
      );
      break;

    case 'asym-vertical': {
      // Top row (2 uneven), Middle split vertically: right tall accent + left 2 stacked, Bottom wide
      const safeGy = Math.min(gutterY, Math.max(0, (area.h - 48) / 2));
      const availH = Math.max(32, area.h - safeGy * 2);
      const topH = availH * 0.27;
      const midH = availH * 0.45;
      const botH = availH - topH - midH;

      const safeGx = Math.min(gutterX, Math.max(0, area.w - 32));
      const topLeftW = (area.w - safeGx) * 0.45;
      const topRightW = area.w - safeGx - topLeftW;

      rects.push(
        {x: area.x, y: area.y, w: topLeftW, h: topH},
        {x: area.x + topLeftW + safeGx, y: area.y, w: topRightW, h: topH}
      );

      const midY = area.y + topH + safeGy;
      const midLeftW = (area.w - safeGx) * 0.58;
      const midRightW = area.w - safeGx - midLeftW;
      const innerGy = Math.min(gutterY, Math.max(0, midH - 24));
      const stackTopH = (midH - innerGy) * 0.5;
      const stackBotH = midH - innerGy - stackTopH;

      // Left stacked 2 panels + Right 1 tall panel (natural RTL reading: right tall -> left top -> left bottom)
      rects.push(
        {x: area.x, y: midY, w: midLeftW, h: stackTopH},
        {x: area.x, y: midY + stackTopH + innerGy, w: midLeftW, h: stackBotH},
        {x: area.x + midLeftW + safeGx, y: midY, w: midRightW, h: midH}
      );

      const botY = midY + midH + safeGy;
      rects.push({x: area.x, y: botY, w: area.w, h: botH});
      break;
    }

    case 'asym-climax':
      // Top 2 (narrow lead-in), Middle giant climax panel, Bottom 3 rhythmic beat panels
      rects = layoutWeightedRows(
        area,
        [
          {weight: 0.78, cols: [0.44, 0.56]},
          {weight: 1.55, cols: [1]},
          {weight: 0.92, cols: [1.1, 0.95, 0.95]},
        ],
        gutterX,
        gutterY
      );
      break;

    case 'spread-panoramic':
      // Full-width panoramic hero panel across the gutter + bottom 4 balanced panels
      rects = layoutWeightedRows(
        area,
        [
          {weight: 1.55, cols: [1]},
          {weight: 1.0, cols: [1, 1.15, 1.15, 1]},
        ],
        gutterX,
        gutterY
      );
      break;

    case 'spread-dynamic': {
      // Top row: right lead-in + wide left-to-center hero; Bottom row: left wide + right 2
      rects = layoutWeightedRows(
        area,
        [
          {weight: 1.45, cols: [0.68, 0.32]},
          {weight: 0.95, cols: [0.35, 0.3, 0.35]},
        ],
        gutterX,
        gutterY
      );
      break;
    }
  }

  return mirrorX ? mirrorRectsWithinArea(rects, area) : rects;
}

/**
 * Computes world-pixel panel rectangles for any of the 10 templates, respecting
 * single vs spread pages, frame basis (基本枠/仕上がり枠), mm gutters, binding mirror,
 * and spread single-page targeting (right / left / both — never crossing center nodon).
 */
export function computeMangaPanelRects(params: {
  pageWidth: number;
  pageHeight: number;
  dpi: number;
  isSpread: boolean;
  tombo: MangaTomboSettings;
  options: MangaPanelInsertOptions;
}): Rect2D[] {
  const {pageWidth, pageHeight, dpi, isSpread, tombo, options} = params;
  const geom = computeMangaTomboGeometry(
    pageWidth,
    pageHeight,
    dpi,
    isSpread,
    tombo
  );
  const gutterX = Math.max(0, options.gutterXMm) * geom.pxPerMm;
  const gutterY = Math.max(0, options.gutterYMm) * geom.pxPerMm;

  const tpl = MANGA_PANEL_TEMPLATES.find((t) => t.id === options.templateId);
  const isSpreadOnlyTemplate = Boolean(tpl?.spreadOnly);

  if (isSpread && !isSpreadOnlyTemplate) {
    // Strictly confine panels to right / left / both half-pages so they never cross the center nodon (width * 0.5)
    const leftArea =
      options.frameBasis === 'finish' ? geom.leftFinishRect : geom.leftInnerRect;
    const rightArea =
      options.frameBasis === 'finish'
        ? geom.rightFinishRect
        : geom.rightInnerRect;

    const results: Rect2D[] = [];
    if (options.spreadTarget === 'right' || options.spreadTarget === 'both') {
      results.push(
        ...generateSingleAreaPanels(
          options.templateId,
          rightArea,
          gutterX,
          gutterY,
          options.includeYonkomaTitle,
          options.mirrorForBinding
        )
      );
    }
    if (options.spreadTarget === 'left' || options.spreadTarget === 'both') {
      results.push(
        ...generateSingleAreaPanels(
          options.templateId,
          leftArea,
          gutterX,
          gutterY,
          options.includeYonkomaTitle,
          options.mirrorForBinding
        )
      );
    }
    return results;
  }

  const targetArea =
    options.frameBasis === 'finish' ? geom.finishRect : geom.innerRect;
  return generateSingleAreaPanels(
    options.templateId,
    targetArea,
    gutterX,
    gutterY,
    options.includeYonkomaTitle,
    options.mirrorForBinding
  );
}

/**
 * Renders crisp manga panel rectangles onto a transparent page-sized canvas ready to be
 * stamped onto a newly created「コマ枠」layer.
 */
export function renderMangaPanelsToCanvas(params: {
  pageWidth: number;
  pageHeight: number;
  rects: readonly Rect2D[];
  lineWidthPx: number;
  strokeColor?: string;
}): HTMLCanvasElement | null {
  const w = Math.max(1, Math.round(params.pageWidth));
  const h = Math.max(1, Math.round(params.pageHeight));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const lw = Math.max(1, Math.min(32, params.lineWidthPx));
  ctx.strokeStyle = params.strokeColor ?? '#18181B';
  ctx.lineWidth = lw;
  ctx.lineJoin = 'miter';
  ctx.lineCap = 'square';

  const half = lw * 0.5;
  for (const r of params.rects) {
    const rx = Math.round(r.x) + half;
    const ry = Math.round(r.y) + half;
    const rw = Math.max(1, Math.round(r.w) - lw);
    const rh = Math.max(1, Math.round(r.h) - lw);
    ctx.strokeRect(rx, ry, rw, rh);
  }

  return canvas;
}
