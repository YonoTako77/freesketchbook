import {Point2D, WorldBounds, getBoundsOfPoints} from './cameraMath';

/**
 * 3x3 Projective Homography & 4-Corner Perspective Warp utilities.
 *
 * - Real-time 60fps Canvas 2D preview via projectively subdivided triangle mesh
 *   (eliminates affine diagonal "bowtie" artifacts while staying GPU-accelerated).
 * - Pixel-exact commit rendering via inverse homography (H^-1) + bilinear sampling
 *   for razor-sharp typography and line art with zero mesh seams.
 */

export interface PerspectiveQuad {
  nw: Point2D;
  ne: Point2D;
  se: Point2D;
  sw: Point2D;
}

/** Row-major 3x3 homography matrix: [h0..h8] with h8 = 1 */
export type HomographyMatrix = readonly [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

/**
 * Solves an 8x8 linear system Ax = b via Gaussian elimination with partial pivoting.
 */
function solveLinearSystem8(A: number[][], b: number[]): number[] | null {
  const n = 8;
  const M = A.map((row, i) => [...row, b[i]]);

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let r = col + 1; r < n; r++) {
      const v = Math.abs(M[r][col]);
      if (v > maxAbs) {
        maxAbs = v;
        pivotRow = r;
      }
    }
    if (maxAbs < 1e-10) return null;
    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }
    const pivot = M[col][col];
    for (let c = col; c <= n; c++) {
      M[col][c] /= pivot;
    }
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = M[r][col];
      if (Math.abs(factor) < 1e-14) continue;
      for (let c = col; c <= n; c++) {
        M[r][c] -= factor * M[col][c];
      }
    }
  }

  return M.map((row) => row[n]);
}

/**
 * Computes the 3x3 projective homography H mapping 4 source points -> 4 destination points.
 */
export function computeHomography(
  src: readonly [Point2D, Point2D, Point2D, Point2D],
  dst: readonly [Point2D, Point2D, Point2D, Point2D]
): HomographyMatrix | null {
  const A: number[][] = [];
  const b: number[] = [];

  for (let i = 0; i < 4; i++) {
    const sx = src[i].x;
    const sy = src[i].y;
    const dx = dst[i].x;
    const dy = dst[i].y;

    A.push([sx, sy, 1, 0, 0, 0, -dx * sx, -dx * sy]);
    b.push(dx);

    A.push([0, 0, 0, sx, sy, 1, -dy * sx, -dy * sy]);
    b.push(dy);
  }

  const sol = solveLinearSystem8(A, b);
  if (!sol) return null;
  return [sol[0], sol[1], sol[2], sol[3], sol[4], sol[5], sol[6], sol[7], 1];
}

export function applyHomography(H: HomographyMatrix, pt: Point2D): Point2D {
  const denom = H[6] * pt.x + H[7] * pt.y + H[8];
  const safeDenom = Math.abs(denom) < 1e-9 ? (denom < 0 ? -1e-9 : 1e-9) : denom;
  return {
    x: (H[0] * pt.x + H[1] * pt.y + H[2]) / safeDenom,
    y: (H[3] * pt.x + H[4] * pt.y + H[5]) / safeDenom,
  };
}

/**
 * Computes source-corner array respecting optional horizontal/vertical flip flags.
 */
function getSourceRectCorners(
  w: number,
  h: number,
  flipX: boolean,
  flipY: boolean
): [Point2D, Point2D, Point2D, Point2D] {
  const x0 = flipX ? w : 0;
  const x1 = flipX ? 0 : w;
  const y0 = flipY ? h : 0;
  const y1 = flipY ? 0 : h;
  return [
    {x: x0, y: y0},
    {x: x1, y: y0},
    {x: x1, y: y1},
    {x: x0, y: y1},
  ];
}

/**
 * Draws a textured triangle from sourceCanvas (s0,s1,s2) onto ctx (d0,d1,d2)
 * using an exact affine transform with subtle 0.45px outward edge expansion to
 * prevent hairline anti-aliasing cracks between adjacent triangles.
 */
function drawTexturedTriangle(
  ctx: CanvasRenderingContext2D,
  src: HTMLCanvasElement,
  s0: Point2D,
  s1: Point2D,
  s2: Point2D,
  d0: Point2D,
  d1: Point2D,
  d2: Point2D
): void {
  const denom =
    s0.x * (s1.y - s2.y) + s1.x * (s2.y - s0.y) + s2.x * (s0.y - s1.y);
  if (Math.abs(denom) < 1e-6) return;

  const inv = 1 / denom;
  const m11 =
    (d0.x * (s1.y - s2.y) + d1.x * (s2.y - s0.y) + d2.x * (s0.y - s1.y)) * inv;
  const m12 =
    (d0.x * (s2.x - s1.x) + d1.x * (s0.x - s2.x) + d2.x * (s1.x - s0.x)) * inv;
  const m13 =
    (d0.x * (s1.x * s2.y - s2.x * s1.y) +
      d1.x * (s2.x * s0.y - s0.x * s2.y) +
      d2.x * (s0.x * s1.y - s1.x * s0.y)) *
    inv;

  const m21 =
    (d0.y * (s1.y - s2.y) + d1.y * (s2.y - s0.y) + d2.y * (s0.y - s1.y)) * inv;
  const m22 =
    (d0.y * (s2.x - s1.x) + d1.y * (s0.x - s2.x) + d2.y * (s1.x - s0.x)) * inv;
  const m23 =
    (d0.y * (s1.x * s2.y - s2.x * s1.y) +
      d1.y * (s2.x * s0.y - s0.x * s2.y) +
      d2.y * (s0.x * s1.y - s1.x * s0.y)) *
    inv;

  // Slightly expand clip triangle outward from centroid to seal subpixel seams
  const cx = (d0.x + d1.x + d2.x) / 3;
  const cy = (d0.y + d1.y + d2.y) / 3;
  const expand = (p: Point2D): Point2D => {
    const vx = p.x - cx;
    const vy = p.y - cy;
    const len = Math.hypot(vx, vy);
    if (len < 1e-4) return p;
    const pad = Math.min(0.65, len * 0.08);
    return {x: p.x + (vx / len) * pad, y: p.y + (vy / len) * pad};
  };
  const e0 = expand(d0);
  const e1 = expand(d1);
  const e2 = expand(d2);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(e0.x, e0.y);
  ctx.lineTo(e1.x, e1.y);
  ctx.lineTo(e2.x, e2.y);
  ctx.closePath();
  ctx.clip();

  ctx.transform(m11, m21, m12, m22, m13, m23);
  ctx.drawImage(src, 0, 0);
  ctx.restore();
}

/**
 * Fast GPU-accelerated projective quad preview using a projectively mapped NxN grid.
 * Draws directly in world coordinates onto an already camera-transformed ctx.
 */
export function drawPerspectiveQuadPreview(
  ctx: CanvasRenderingContext2D,
  sourceCanvas: HTMLCanvasElement,
  quad: PerspectiveQuad,
  flipX = false,
  flipY = false,
  subdivisions = 10
): void {
  const sw = sourceCanvas.width;
  const sh = sourceCanvas.height;
  if (sw <= 0 || sh <= 0) return;

  const srcCorners = getSourceRectCorners(sw, sh, flipX, flipY);
  const dstCorners: [Point2D, Point2D, Point2D, Point2D] = [
    quad.nw,
    quad.ne,
    quad.se,
    quad.sw,
  ];
  const H = computeHomography(srcCorners, dstCorners);
  if (!H) return;

  const N = Math.max(2, Math.min(20, subdivisions));
  const gridS: Point2D[][] = [];
  const gridD: Point2D[][] = [];

  for (let iy = 0; iy <= N; iy++) {
    const v = iy / N;
    const sy = flipY ? (1 - v) * sh : v * sh;
    const rowS: Point2D[] = [];
    const rowD: Point2D[] = [];
    for (let ix = 0; ix <= N; ix++) {
      const u = ix / N;
      const sx = flipX ? (1 - u) * sw : u * sw;
      const sPt = {x: sx, y: sy};
      rowS.push(sPt);
      rowD.push(applyHomography(H, sPt));
    }
    gridS.push(rowS);
    gridD.push(rowD);
  }

  for (let iy = 0; iy < N; iy++) {
    for (let ix = 0; ix < N; ix++) {
      const s00 = gridS[iy][ix];
      const s10 = gridS[iy][ix + 1];
      const s11 = gridS[iy + 1][ix + 1];
      const s01 = gridS[iy + 1][ix];

      const d00 = gridD[iy][ix];
      const d10 = gridD[iy][ix + 1];
      const d11 = gridD[iy + 1][ix + 1];
      const d01 = gridD[iy + 1][ix];

      drawTexturedTriangle(ctx, sourceCanvas, s00, s10, s11, d00, d10, d11);
      drawTexturedTriangle(ctx, sourceCanvas, s00, s11, s01, d00, d11, d01);
    }
  }
}

/**
 * Pixel-exact perspective warp into a tight world-aligned offscreen canvas
 * using inverse homography (H^-1) + premultiplied-safe bilinear interpolation.
 * Used when committing a 4-corner Free Transform onto tiles so output is seam-free and crisp.
 */
export function renderPerspectiveQuadToCanvas(
  sourceCanvas: HTMLCanvasElement,
  quad: PerspectiveQuad,
  flipX = false,
  flipY = false,
  maxDim = 4096
): {canvas: HTMLCanvasElement; bounds: WorldBounds} | null {
  const sw = sourceCanvas.width;
  const sh = sourceCanvas.height;
  if (sw <= 0 || sh <= 0) return null;

  const rawBounds = getBoundsOfPoints([quad.nw, quad.ne, quad.se, quad.sw]);
  const minX = Math.floor(rawBounds.minX) - 1;
  const minY = Math.floor(rawBounds.minY) - 1;
  const maxX = Math.ceil(rawBounds.maxX) + 1;
  const maxY = Math.ceil(rawBounds.maxY) + 1;
  const worldW = maxX - minX;
  const worldH = maxY - minY;
  if (worldW <= 0 || worldH <= 0) return null;

  // Keep pixel buffer bounded safely if user drags corners extremely far
  const scale = Math.min(1, maxDim / Math.max(worldW, worldH));
  const outW = Math.max(1, Math.round(worldW * scale));
  const outH = Math.max(1, Math.round(worldH * scale));

  // Inverse homography: destination canvas pixels -> source canvas pixels
  const dstPixelCorners: [Point2D, Point2D, Point2D, Point2D] = [
    {x: (quad.nw.x - minX) * scale, y: (quad.nw.y - minY) * scale},
    {x: (quad.ne.x - minX) * scale, y: (quad.ne.y - minY) * scale},
    {x: (quad.se.x - minX) * scale, y: (quad.se.y - minY) * scale},
    {x: (quad.sw.x - minX) * scale, y: (quad.sw.y - minY) * scale},
  ];
  const srcCorners = getSourceRectCorners(sw, sh, flipX, flipY);
  const invH = computeHomography(dstPixelCorners, srcCorners);
  if (!invH) return null;

  const srcCtx = sourceCanvas.getContext('2d', {willReadFrequently: true});
  if (!srcCtx) return null;
  const srcData = srcCtx.getImageData(0, 0, sw, sh).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) return null;
  const outImg = outCtx.createImageData(outW, outH);
  const dst = outImg.data;

  const h0 = invH[0];
  const h1 = invH[1];
  const h2 = invH[2];
  const h3 = invH[3];
  const h4 = invH[4];
  const h5 = invH[5];
  const h6 = invH[6];
  const h7 = invH[7];
  const h8 = invH[8];

  const swMax = sw - 1;
  const shMax = sh - 1;

  for (let y = 0; y < outH; y++) {
    const py = y + 0.5;
    let numX = h1 * py + h2 + h0 * 0.5;
    let numY = h4 * py + h5 + h3 * 0.5;
    let den = h7 * py + h8 + h6 * 0.5;
    let outIdx = y * outW * 4;

    for (let x = 0; x < outW; x++) {
      if (Math.abs(den) > 1e-9) {
        const sx = numX / den - 0.5;
        const sy = numY / den - 0.5;

        if (sx >= -0.5 && sx <= sw - 0.5 && sy >= -0.5 && sy <= sh - 0.5) {
          const x0 = Math.floor(sx);
          const y0 = Math.floor(sy);
          const fx = sx - x0;
          const fy = sy - y0;
          const x1 = x0 + 1;
          const y1 = y0 + 1;

          const cx0 = x0 < 0 ? 0 : x0 > swMax ? swMax : x0;
          const cx1 = x1 < 0 ? 0 : x1 > swMax ? swMax : x1;
          const cy0 = y0 < 0 ? 0 : y0 > shMax ? shMax : y0;
          const cy1 = y1 < 0 ? 0 : y1 > shMax ? shMax : y1;

          const i00 = (cy0 * sw + cx0) * 4;
          const i10 = (cy0 * sw + cx1) * 4;
          const i01 = (cy1 * sw + cx0) * 4;
          const i11 = (cy1 * sw + cx1) * 4;

          // Edge fade for clean anti-aliased borders
          const edgeX =
            sx < 0 ? Math.max(0, 1 + sx) : sx > swMax ? Math.max(0, sw - sx) : 1;
          const edgeY =
            sy < 0 ? Math.max(0, 1 + sy) : sy > shMax ? Math.max(0, sh - sy) : 1;
          const edgeAlpha = edgeX * edgeY;

          const w00 = (1 - fx) * (1 - fy);
          const w10 = fx * (1 - fy);
          const w01 = (1 - fx) * fy;
          const w11 = fx * fy;

          // Premultiplied bilinear interpolation avoids dark fringing around transparent edges
          const a00 = srcData[i00 + 3];
          const a10 = srcData[i10 + 3];
          const a01 = srcData[i01 + 3];
          const a11 = srcData[i11 + 3];

          const a = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11;
          if (a > 0.5) {
            const invA = 1 / a;
            const r =
              (srcData[i00] * a00 * w00 +
                srcData[i10] * a10 * w10 +
                srcData[i01] * a01 * w01 +
                srcData[i11] * a11 * w11) *
              invA;
            const g =
              (srcData[i00 + 1] * a00 * w00 +
                srcData[i10 + 1] * a10 * w10 +
                srcData[i01 + 1] * a01 * w01 +
                srcData[i11 + 1] * a11 * w11) *
              invA;
            const b =
              (srcData[i00 + 2] * a00 * w00 +
                srcData[i10 + 2] * a10 * w10 +
                srcData[i01 + 2] * a01 * w01 +
                srcData[i11 + 2] * a11 * w11) *
              invA;
            dst[outIdx] = r + 0.5;
            dst[outIdx + 1] = g + 0.5;
            dst[outIdx + 2] = b + 0.5;
            dst[outIdx + 3] = a * edgeAlpha + 0.5;
          }
        }
      }

      numX += h0;
      numY += h3;
      den += h6;
      outIdx += 4;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return {
    canvas: outCanvas,
    bounds: {minX, minY, maxX, maxY},
  };
}
