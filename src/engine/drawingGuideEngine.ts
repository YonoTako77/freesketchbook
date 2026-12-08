export type DrawingGuideMode = 'grid' | 'proportion';

export type DrawingGridTemplateId =
  | 'square-grid'
  | 'composition'
  | 'isometric'
  | 'persp-1pt'
  | 'persp-2pt';

export type HeadProportionStyle = 'circles' | 'scale' | 'combined';

export type DrawingGuideInsertMode = 'layer' | 'floating';

export interface DrawingGridTemplateDef {
  id: DrawingGridTemplateId;
  name: string;
  shortName: string;
  category: '平面' | '空間';
  desc: string;
}

export const DRAWING_GRID_TEMPLATES: readonly DrawingGridTemplateDef[] = [
  {
    id: 'square-grid',
    name: '方眼グリッド',
    shortName: '方眼',
    category: '平面',
    desc: '等間隔の正方形方眼（分割数指定・5マス強調線付）',
  },
  {
    id: 'composition',
    name: '構図ガイド',
    shortName: '構図',
    category: '平面',
    desc: '三分割法・黄金比（1:1.618）・対角線・中央十字を一括描画',
  },
  {
    id: 'isometric',
    name: 'アイソメトリック',
    shortName: 'アイソメ',
    category: '平面',
    desc: '30° / 150° 斜線と垂直線による等角投影グリッド',
  },
  {
    id: 'persp-1pt',
    name: '1 点透視グリッド',
    shortName: '1点透視',
    category: '空間',
    desc: 'アイレベル・中央消失点からの放射線と奥行き水平線',
  },
  {
    id: 'persp-2pt',
    name: '2 点透視グリッド',
    shortName: '2点透視',
    category: '空間',
    desc: 'アイレベル上の左右2消失点（画面外対応）＋垂直補助線',
  },
] as const;

export const HEAD_PROPORTION_PRESETS = [2, 3, 5, 6.5, 7.5, 8] as const;

export const GUIDE_COLOR_PRESETS: ReadonlyArray<{name: string; hex: string}> = [
  {name: 'シアン', hex: '#0284C7'},
  {name: 'ブルー', hex: '#2563EB'},
  {name: 'スレート', hex: '#52525B'},
  {name: 'ピンク', hex: '#DB2777'},
  {name: 'グリーン', hex: '#059669'},
];

export interface DrawingGuideOptions {
  mode: DrawingGuideMode;
  // Grid options
  gridTemplate: DrawingGridTemplateId;
  divisions: number; // 2..32 (square-grid / isometric)
  emphasizeEvery5: boolean;
  eyeLevelRatio: number; // 0.1..0.9 (from top)
  vp1XRatio: number; // 0.05..0.95 (for 1-pt perspective)
  vp2Spread: number; // 0.15..1.4 (half-distance from center in width units; >0.5 puts VPs outside page)
  rayCount: number; // 8..48
  showDepthLines: boolean;
  // Head proportion options
  headCount: number; // 2.0..9.0 (step 0.5)
  proportionStyle: HeadProportionStyle;
  showAnatomyLandmarks: boolean;
  // Shared visual & placement
  color: string;
  lineWidthPx: number; // 1..6
  layerOpacity: number; // 0.1..1.0 (default 0.55)
  insertMode: DrawingGuideInsertMode;
}

export function createDefaultDrawingGuideOptions(
  mode: DrawingGuideMode = 'grid'
): DrawingGuideOptions {
  return {
    mode,
    gridTemplate: 'square-grid',
    divisions: 12,
    emphasizeEvery5: true,
    eyeLevelRatio: 0.45,
    vp1XRatio: 0.5,
    vp2Spread: 0.72,
    rayCount: 20,
    showDepthLines: true,
    headCount: 6.5,
    proportionStyle: 'combined',
    showAnatomyLandmarks: true,
    color: '#0284C7',
    lineWidthPx: 2,
    layerOpacity: 0.55,
    insertMode: 'layer',
  };
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
      return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1)})`;
    }
  }
  return `rgba(2, 132, 199, ${clamp(alpha, 0, 1)})`;
}

function drawSquareGrid(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  options: DrawingGuideOptions,
  lw: number
): void {
  const divs = Math.max(2, Math.min(32, Math.round(options.divisions)));
  const step = Math.max(2, Math.min(w, h) / divs);

  const cols = Math.ceil(w / step);
  const rows = Math.ceil(h / step);

  ctx.save();
  for (let i = 1; i < cols; i++) {
    const x = i * step;
    const isMajor = options.emphasizeEvery5 && i % 5 === 0;
    ctx.strokeStyle = hexToRgba(options.color, isMajor ? 0.92 : 0.48);
    ctx.lineWidth = isMajor ? lw * 1.45 : lw * 0.85;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }
  for (let j = 1; j < rows; j++) {
    const y = j * step;
    const isMajor = options.emphasizeEvery5 && j % 5 === 0;
    ctx.strokeStyle = hexToRgba(options.color, isMajor ? 0.92 : 0.48);
    ctx.lineWidth = isMajor ? lw * 1.45 : lw * 0.85;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }

  // Crisp outer border
  ctx.strokeStyle = hexToRgba(options.color, 0.85);
  ctx.lineWidth = lw;
  ctx.strokeRect(lw * 0.5, lw * 0.5, Math.max(1, w - lw), Math.max(1, h - lw));
  ctx.restore();
}

function drawCompositionGuide(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  options: DrawingGuideOptions,
  lw: number
): void {
  ctx.save();

  // 1. Diagonals (subtle dashed)
  ctx.save();
  ctx.strokeStyle = hexToRgba(options.color, 0.38);
  ctx.lineWidth = lw * 0.85;
  ctx.setLineDash([lw * 5, lw * 4]);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(w, h);
  ctx.moveTo(w, 0);
  ctx.lineTo(0, h);
  ctx.stroke();
  ctx.restore();

  // 2. Golden ratio lines (1 / 1.618 ≈ 0.382 and 0.618)
  const phiA = 0.381966;
  const phiB = 0.618034;
  ctx.save();
  ctx.strokeStyle = hexToRgba(options.color, 0.52);
  ctx.lineWidth = lw * 0.9;
  ctx.setLineDash([lw * 2.5, lw * 2.5]);
  ctx.beginPath();
  ctx.moveTo(w * phiA, 0);
  ctx.lineTo(w * phiA, h);
  ctx.moveTo(w * phiB, 0);
  ctx.lineTo(w * phiB, h);
  ctx.moveTo(0, h * phiA);
  ctx.lineTo(w, h * phiA);
  ctx.moveTo(0, h * phiB);
  ctx.lineTo(w, h * phiB);
  ctx.stroke();
  ctx.restore();

  // 3. Rule of thirds (solid primary)
  ctx.strokeStyle = hexToRgba(options.color, 0.92);
  ctx.lineWidth = lw * 1.15;
  ctx.beginPath();
  for (const r of [1 / 3, 2 / 3]) {
    ctx.moveTo(w * r, 0);
    ctx.lineTo(w * r, h);
    ctx.moveTo(0, h * r);
    ctx.lineTo(w, h * r);
  }
  ctx.stroke();

  // Power intersection dots
  ctx.fillStyle = hexToRgba(options.color, 0.95);
  const dotR = Math.max(2.5, lw * 1.8);
  for (const rx of [1 / 3, 2 / 3]) {
    for (const ry of [1 / 3, 2 / 3]) {
      ctx.beginPath();
      ctx.arc(w * rx, h * ry, dotR, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 4. Center crosshair
  const cx = w * 0.5;
  const cy = h * 0.5;
  const crossArm = Math.min(w, h) * 0.045;
  ctx.strokeStyle = hexToRgba(options.color, 0.85);
  ctx.lineWidth = lw * 1.1;
  ctx.beginPath();
  ctx.moveTo(cx - crossArm, cy);
  ctx.lineTo(cx + crossArm, cy);
  ctx.moveTo(cx, cy - crossArm);
  ctx.lineTo(cx, cy + crossArm);
  ctx.stroke();

  // Outer frame
  ctx.strokeStyle = hexToRgba(options.color, 0.7);
  ctx.lineWidth = lw;
  ctx.strokeRect(lw * 0.5, lw * 0.5, Math.max(1, w - lw), Math.max(1, h - lw));
  ctx.restore();
}

function drawIsometricGrid(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  options: DrawingGuideOptions,
  lw: number
): void {
  const divs = Math.max(4, Math.min(32, Math.round(options.divisions)));
  const stepX = Math.max(3, Math.min(w, h) / divs);
  const tan30 = Math.tan(Math.PI / 6); // ~0.57735
  const stepY = stepX * 2 * tan30;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();

  // Vertical lines
  ctx.strokeStyle = hexToRgba(options.color, 0.55);
  ctx.lineWidth = lw * 0.85;
  ctx.beginPath();
  for (let x = 0; x <= w + stepX; x += stepX) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
  }
  ctx.stroke();

  // +30 deg and -30 deg diagonal families
  ctx.strokeStyle = hexToRgba(options.color, 0.72);
  ctx.lineWidth = lw * 0.9;
  const diagSpanY = w * tan30;
  ctx.beginPath();
  for (let y0 = -diagSpanY - stepY; y0 <= h + diagSpanY + stepY; y0 += stepY) {
    // Down-right (+30 deg)
    ctx.moveTo(0, y0);
    ctx.lineTo(w, y0 + diagSpanY);
    // Up-right (-30 deg)
    ctx.moveTo(0, y0);
    ctx.lineTo(w, y0 - diagSpanY);
  }
  ctx.stroke();

  ctx.restore();
}

function drawPerspective1PtGrid(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  options: DrawingGuideOptions,
  lw: number
): void {
  const vpX = w * clamp(options.vp1XRatio, 0.05, 0.95);
  const elY = h * clamp(options.eyeLevelRatio, 0.1, 0.9);
  const rays = Math.max(8, Math.min(48, Math.round(options.rayCount)));
  const maxDist = Math.hypot(w, h) * 1.4;

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();

  // Depth horizontal lines (foreshortened spacing near eye level)
  if (options.showDepthLines) {
    ctx.strokeStyle = hexToRgba(options.color, 0.42);
    ctx.lineWidth = lw * 0.8;
    const steps = 8;
    ctx.beginPath();
    for (let i = 1; i <= steps; i++) {
      const t = Math.pow(i / steps, 2.0);
      const yDown = elY + (h - elY) * t;
      const yUp = elY - elY * t;
      if (yDown <= h) {
        ctx.moveTo(0, yDown);
        ctx.lineTo(w, yDown);
      }
      if (yUp >= 0) {
        ctx.moveTo(0, yUp);
        ctx.lineTo(w, yUp);
      }
    }
    ctx.stroke();
  }

  // Radial lines from VP
  ctx.strokeStyle = hexToRgba(options.color, 0.65);
  ctx.lineWidth = lw * 0.85;
  ctx.beginPath();
  for (let i = 0; i < rays; i++) {
    const angle = (i / rays) * Math.PI * 2;
    ctx.moveTo(vpX, elY);
    ctx.lineTo(vpX + Math.cos(angle) * maxDist, elY + Math.sin(angle) * maxDist);
  }
  ctx.stroke();

  // Eye Level (horizon) line
  ctx.strokeStyle = hexToRgba(options.color, 0.98);
  ctx.lineWidth = lw * 1.5;
  ctx.beginPath();
  ctx.moveTo(0, elY);
  ctx.lineTo(w, elY);
  ctx.stroke();

  // VP reticle
  const r = Math.max(3.5, lw * 2.6);
  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(vpX, elY, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

function drawPerspective2PtGrid(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  options: DrawingGuideOptions,
  lw: number
): void {
  const elY = h * clamp(options.eyeLevelRatio, 0.1, 0.9);
  const spread = clamp(options.vp2Spread, 0.15, 1.4);
  const vpLeftX = w * (0.5 - spread);
  const vpRightX = w * (0.5 + spread);
  const rays = Math.max(8, Math.min(40, Math.round(options.rayCount)));

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, w, h);
  ctx.clip();

  // Optional vertical reference lines
  if (options.showDepthLines) {
    const vCount = 8;
    ctx.strokeStyle = hexToRgba(options.color, 0.34);
    ctx.lineWidth = lw * 0.75;
    ctx.beginPath();
    for (let i = 1; i < vCount; i++) {
      const vx = (w * i) / vCount;
      ctx.moveTo(vx, 0);
      ctx.lineTo(vx, h);
    }
    ctx.stroke();
  }

  // Compute angular cone covering the canvas from each VP so rays fill the page evenly
  const drawVpFan = (vpX: number, isLeft: boolean) => {
    const targetX = isLeft ? w : 0;
    const dx = targetX - vpX;
    const topAngle = Math.atan2(0 - elY, dx);
    const botAngle = Math.atan2(h - elY, dx);
    const minA = Math.min(topAngle, botAngle);
    const maxA = Math.max(topAngle, botAngle);
    // For VPs inside canvas, expand fan across full half-plane
    const startA = isLeft ? Math.min(minA, -Math.PI * 0.44) : Math.min(minA, Math.PI * 0.56);
    const endA = isLeft ? Math.max(maxA, Math.PI * 0.44) : Math.max(maxA, Math.PI * 1.44);
    const span = endA - startA;
    const rayLen = Math.hypot(Math.abs(dx) + w, h) * 1.4;

    ctx.strokeStyle = hexToRgba(options.color, 0.62);
    ctx.lineWidth = lw * 0.85;
    ctx.beginPath();
    for (let i = 0; i <= rays; i++) {
      const a = startA + (span * i) / rays;
      ctx.moveTo(vpX, elY);
      ctx.lineTo(vpX + Math.cos(a) * rayLen, elY + Math.sin(a) * rayLen);
    }
    ctx.stroke();
  };

  drawVpFan(vpLeftX, true);
  drawVpFan(vpRightX, false);

  // Eye Level line
  ctx.strokeStyle = hexToRgba(options.color, 0.98);
  ctx.lineWidth = lw * 1.5;
  ctx.beginPath();
  ctx.moveTo(0, elY);
  ctx.lineTo(w, elY);
  ctx.stroke();

  // Draw VP circles if visible inside canvas
  const r = Math.max(3.5, lw * 2.4);
  for (const vx of [vpLeftX, vpRightX]) {
    if (vx >= -r && vx <= w + r) {
      ctx.fillStyle = '#FFFFFF';
      ctx.beginPath();
      ctx.arc(vx, elY, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawHeadProportionGuide(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  options: DrawingGuideOptions,
  lw: number
): void {
  const headCount =
    Math.round(clamp(options.headCount, 2.0, 9.0) * 2) / 2;
  const style = options.proportionStyle;

  // Vertical safe margins so top head crown & bottom sole stay cleanly inside the canvas
  const padY = Math.max(8, h * 0.06);
  const totalH = Math.max(32, h - padY * 2);
  const unitH = totalH / headCount;
  const radius = unitH * 0.5;
  const topY = padY;
  const bottomY = topY + totalH;
  const centerX = w * 0.5;

  // Horizontal span of scale bars (centered around figure with generous breathing room)
  const guideHalfW = Math.min(w * 0.42, Math.max(radius * 2.6, w * 0.24));
  const leftX = centerX - guideHalfW;
  const rightX = centerX + guideHalfW;

  const fontSize = Math.max(8, Math.min(28, Math.round(unitH * 0.34)));

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 1. Scale Lines & Numbers ('scale' or 'combined')
  if (style === 'scale' || style === 'combined') {
    const fullCount = Math.floor(headCount);
    const hasHalf = headCount - fullCount > 0.1;

    ctx.strokeStyle = hexToRgba(options.color, 0.78);
    ctx.lineWidth = lw;

    // Top 0 baseline
    ctx.beginPath();
    ctx.moveTo(leftX, topY);
    ctx.lineTo(rightX, topY);
    ctx.stroke();

    // Left vertical ruler rail
    ctx.strokeStyle = hexToRgba(options.color, 0.6);
    ctx.beginPath();
    ctx.moveTo(leftX, topY);
    ctx.lineTo(leftX, bottomY);
    ctx.stroke();

    ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    ctx.textBaseline = 'middle';

    for (let i = 1; i <= fullCount; i++) {
      const y = topY + i * unitH;
      ctx.strokeStyle = hexToRgba(options.color, 0.72);
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(leftX, y);
      ctx.lineTo(rightX, y);
      ctx.stroke();

      // Head index label centered in band on the left
      const bandCenterY = y - unitH * 0.5;
      ctx.fillStyle = hexToRgba(options.color, 0.95);
      ctx.textAlign = 'right';
      ctx.fillText(`${i}`, leftX - Math.max(6, lw * 3), bandCenterY);
    }

    if (hasHalf) {
      // Bottom sole line at .5 mark
      ctx.strokeStyle = hexToRgba(options.color, 0.9);
      ctx.lineWidth = lw * 1.15;
      ctx.beginPath();
      ctx.moveTo(leftX, bottomY);
      ctx.lineTo(rightX, bottomY);
      ctx.stroke();

      const bandCenterY = topY + fullCount * unitH + unitH * 0.25;
      ctx.fillStyle = hexToRgba(options.color, 0.95);
      ctx.textAlign = 'right';
      ctx.fillText(`${headCount}`, leftX - Math.max(6, lw * 3), bandCenterY);
    }

    // Center vertical midline in combined mode
    if (style === 'combined') {
      ctx.save();
      ctx.strokeStyle = hexToRgba(options.color, 0.55);
      ctx.lineWidth = lw * 0.9;
      ctx.setLineDash([lw * 4, lw * 3]);
      ctx.beginPath();
      ctx.moveTo(centerX, topY - unitH * 0.15);
      ctx.lineTo(centerX, bottomY + unitH * 0.15);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 2. Stacked True Circles ('circles' or 'combined') with exact bottom clip for .5 fractional heads
  if (style === 'circles' || style === 'combined') {
    const circleCount = Math.ceil(headCount);
    ctx.save();
    // Clip strictly to [topY .. bottomY] so any .5 fractional circle is cleanly clipped at bottom sole
    ctx.beginPath();
    ctx.rect(0, topY - lw * 2, w, totalH + lw * 2);
    ctx.clip();

    for (let i = 0; i < circleCount; i++) {
      const cy = topY + i * unitH + radius;
      const isTopHead = i === 0;
      ctx.fillStyle = hexToRgba(options.color, isTopHead ? 0.12 : 0.05);
      ctx.strokeStyle = hexToRgba(options.color, isTopHead ? 0.98 : 0.8);
      ctx.lineWidth = isTopHead ? lw * 1.4 : lw * 1.05;
      ctx.beginPath();
      // Exact true circle (rx === ry === radius)
      ctx.arc(centerX, cy, Math.max(2, radius), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();

    // Crisp horizontal bottom foot baseline when fractional .5 clips the last circle
    if (headCount - Math.floor(headCount) > 0.1) {
      ctx.strokeStyle = hexToRgba(options.color, 0.95);
      ctx.lineWidth = lw * 1.25;
      ctx.beginPath();
      ctx.moveTo(centerX - radius * 1.25, bottomY);
      ctx.lineTo(centerX + radius * 1.25, bottomY);
      ctx.stroke();
    }
  }

  // 3. Anatomical Landmark Guides in 'combined' mode (肩・腰・股・膝)
  if (style === 'combined' && options.showAnatomyLandmarks && headCount >= 3.0) {
    // Natural ratio positions measured from crown in total-height fraction (scales smoothly 3..9 heads)
    const t = clamp((headCount - 3) / 5, 0, 1);
    const landmarks: Array<{label: string; ratio: number}> = [
      {label: '肩', ratio: (1.2 + 0.15 * t) / headCount},
      {label: '腰', ratio: 0.38 + 0.02 * t},
      {label: '股', ratio: 0.49 + 0.02 * t},
      {label: '膝', ratio: 0.74 + 0.015 * t},
    ];

    const labelFont = Math.max(8, Math.min(22, Math.round(fontSize * 0.85)));
    ctx.font = `600 ${labelFont}px ui-sans-serif, system-ui, sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';

    for (const lm of landmarks) {
      const y = topY + totalH * clamp(lm.ratio, 0.05, 0.95);
      ctx.save();
      ctx.strokeStyle = hexToRgba(options.color, 0.85);
      ctx.lineWidth = lw * 0.95;
      ctx.setLineDash([lw * 2.5, lw * 2.5]);
      ctx.beginPath();
      ctx.moveTo(centerX - radius * 1.5, y);
      ctx.lineTo(rightX, y);
      ctx.stroke();
      ctx.restore();

      ctx.fillStyle = hexToRgba(options.color, 0.95);
      ctx.fillText(lm.label, rightX + Math.max(5, lw * 2.5), y);
    }
  }

  ctx.restore();
}

/**
 * Draws any Step 11 planar/spatial grid or head-proportion guide into a 2D context.
 */
export function drawDrawingGuideToContext(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  options: DrawingGuideOptions,
  previewScale = 1
): void {
  const w = Math.max(16, width);
  const h = Math.max(16, height);
  const lw = Math.max(1, options.lineWidthPx / Math.max(0.05, previewScale));

  if (options.mode === 'proportion') {
    drawHeadProportionGuide(ctx, w, h, options, lw);
    return;
  }

  switch (options.gridTemplate) {
    case 'square-grid':
      drawSquareGrid(ctx, w, h, options, lw);
      return;
    case 'composition':
      drawCompositionGuide(ctx, w, h, options, lw);
      return;
    case 'isometric':
      drawIsometricGrid(ctx, w, h, options, lw);
      return;
    case 'persp-1pt':
      drawPerspective1PtGrid(ctx, w, h, options, lw);
      return;
    case 'persp-2pt':
      drawPerspective2PtGrid(ctx, w, h, options, lw);
      return;
  }
}

/**
 * Renders the selected guide template onto a transparent canvas ready for either:
 * - Immediate insertion onto a new guide layer (`layerOpacity` applied at layer level, full page size)
 * - Floating placement (`insertMode === 'floating'`, pre-multiplied opacity so user can move/scale freely)
 */
export function renderDrawingGuideToCanvas(params: {
  pageWidth: number;
  pageHeight: number;
  options: DrawingGuideOptions;
}): {canvas: HTMLCanvasElement; width: number; height: number; suggestedName: string} | null {
  const {pageWidth, pageHeight, options} = params;
  const fullW = Math.max(32, Math.round(pageWidth));
  const fullH = Math.max(32, Math.round(pageHeight));

  // For floating placement of head-proportion guides, generate a focused portrait canvas
  // so users can freely drag & resize the figure anywhere on a page/spread without extra whitespace.
  const isFloatingProportion =
    options.mode === 'proportion' && options.insertMode === 'floating';
  const outH = isFloatingProportion ? Math.max(256, Math.round(fullH * 0.78)) : fullH;
  const outW = isFloatingProportion
    ? Math.max(220, Math.min(fullW, Math.round(outH * 0.56)))
    : fullW;

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.save();
  if (options.insertMode === 'floating') {
    ctx.globalAlpha = clamp(options.layerOpacity, 0.1, 1);
  }
  drawDrawingGuideToContext(ctx, outW, outH, options, 1);
  ctx.restore();

  const suggestedName =
    options.mode === 'proportion'
      ? `頭身ガイド (${options.headCount}頭身)`
      : `補助ガイド (${
          DRAWING_GRID_TEMPLATES.find((t) => t.id === options.gridTemplate)
            ?.shortName ?? 'グリッド'
        })`;

  return {canvas, width: outW, height: outH, suggestedName};
}
