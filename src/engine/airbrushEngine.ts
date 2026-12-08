/**
 * Smooth Airbrush Tip Renderer & Premultiplied-Alpha Gaussian Blur Processor
 *
 * Provides:
 * 1) C2-continuous Mach-band-free radial hardness falloff (0% ultra-soft .. 100% crisp)
 * 2) Cached offscreen airbrush tip canvases (with optional fine rotated grain variants)
 * 3) Flow-compensated cumulative buildup alpha independent of size & spacing
 * 4) Browser-independent premultiplied-alpha separable 3-pass Gaussian blur for Blur Mode
 */

export interface AirbrushDabSample {
  x: number;
  y: number;
  radius: number;
  alpha: number;
  variantIndex: number;
  rotationRad: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function hexToRgb(hex: string): {r: number; g: number; b: number} {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  if (Number.isNaN(num)) return {r: 17, g: 24, b: 39};
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

/**
 * C2-continuous radial falloff from 1 at center to 0 at normDist >= 1.
 * Zero derivative at both inner core edge and outer rim eliminates Mach banding.
 */
export function evaluateAirbrushFalloff(
  normDist: number,
  hardness: number
): number {
  if (normDist >= 1) return 0;
  if (normDist <= 0) return 1;

  const h = clamp(hardness, 0, 1);
  if (h >= 0.995) {
    // Crisp anti-aliased edge
    const edgeStart = 0.94;
    if (normDist <= edgeStart) return 1;
    const t = clamp((1 - normDist) / (1 - edgeStart), 0, 1);
    return t * t * (3 - 2 * t);
  }

  const inner = h * 0.92;
  if (normDist <= inner) return 1;

  const u = clamp((normDist - inner) / (1 - inner), 0, 1);
  // Gently shape soft brushes toward a natural Gaussian mist cone while keeping exact zero rim slope
  const shapedU = Math.pow(u, 0.72 + 0.28 * h);
  const t = 1 - shapedU;
  // Quintic smootherstep: C2 continuous at t=0 and t=1
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/**
 * Computes flow-compensated per-dab coverage for 32-bit Float32Array coverage accumulation.
 * Because accumulation occurs in full 32-bit floating point with zero 8-bit quantization,
 * even large 300-500px airbrushes smoothly accumulate ultra-fine mist without edge darkening,
 * missed outer fringes, or linear banding.
 */
export function computeAirbrushDabAlpha(
  opacity: number,
  opacityFactor: number,
  radius: number,
  stepDist: number,
  hardness: number
): number {
  const targetFlow = clamp(opacity * opacityFactor, 0.01, 1);
  const overlap = Math.max(1, (2 * radius) / Math.max(0.5, stepDist));
  const chordFactor = 0.44 + 0.48 * clamp(hardness, 0, 1);
  const effN = Math.max(1, overlap * chordFactor);

  // Smooth single-pass veil that builds organically on repeated passes
  const passCoverage =
    targetFlow >= 0.99
      ? 0.95
      : clamp(Math.pow(targetFlow, 1.12) * 0.72, 0.012, 0.92);
  const rawAlpha = 1 - Math.pow(1 - passCoverage, 1 / effN);
  // Full 32-bit float precision allows tiny per-dab coverage down to 0.0005 cleanly
  return clamp(rawAlpha, 0.0005, 1);
}

/**
 * Computes dense arc-length dab spacing for silky, bead-free airbrush paint strokes.
 */
export function computeAirbrushPaintStepDist(radius: number): number {
  const maxStep = Math.max(4.0, radius * 0.14);
  return clamp(radius * 0.12, 0.85, maxStep);
}

/**
 * Computes balanced dab spacing for smooth, 60fps cross-tile Gaussian blur strokes.
 */
export function computeAirbrushBlurStepDist(radius: number): number {
  const maxStep = Math.max(8.5, radius * 0.26);
  return clamp(radius * 0.26, 1.5, maxStep);
}

const FALLOFF_LUT_SIZE = 1024;
const falloffLutCache = new Map<number, Float32Array>();

export function getAirbrushFalloffLut(hardness: number): Float32Array {
  const hQ = Math.round(clamp(hardness, 0, 1) * 100);
  const cached = falloffLutCache.get(hQ);
  if (cached) return cached;
  const lut = new Float32Array(FALLOFF_LUT_SIZE);
  const hVal = hQ / 100;
  const invLast = 1 / (FALLOFF_LUT_SIZE - 1);
  for (let i = 0; i < FALLOFF_LUT_SIZE; i++) {
    lut[i] = evaluateAirbrushFalloff(i * invLast, hVal);
  }
  falloffLutCache.set(hQ, lut);
  return lut;
}

export interface AirbrushCoverageTile {
  tx: number;
  ty: number;
  coverage: Float32Array;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  imageData: ImageData | null;
}

/**
 * Fast deterministic integer hash returning [0, 1) for world-locked fine mist grain
 * and sub-LSB alpha dithering (eliminates 8-bit Mach banding on huge soft gradients).
 */
function hash2d01(x: number, y: number, seed: number): number {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) * (1 / 4294967296);
}

/**
 * Accumulates a batch of airbrush dabs directly into a single tile's 32-bit Float32Array
 * coverage buffer and composites the touched sub-rectangle onto `tile.canvas` using one
 * exact RGB color (zero 8-bit repeated-over darkening or streaking).
 */
export function accumulateAirbrushDabsIntoTile(
  tile: AirbrushCoverageTile,
  tileSize: number,
  color: string,
  hardness: number,
  grain: number,
  dabs: readonly AirbrushDabSample[]
): boolean {
  if (dabs.length === 0 || !tile.ctx) return false;

  const tileWorldX = tile.tx * tileSize;
  const tileWorldY = tile.ty * tileSize;
  const lut = getAirbrushFalloffLut(hardness);
  const lutMax = FALLOFF_LUT_SIZE - 1;
  const cov = tile.coverage;
  const gVal = clamp(grain, 0, 1);
  const hasGrain = gVal > 0.005;

  let dirtyMinX = tileSize;
  let dirtyMinY = tileSize;
  let dirtyMaxX = -1;
  let dirtyMaxY = -1;

  for (let dIdx = 0; dIdx < dabs.length; dIdx++) {
    const dab = dabs[dIdx];
    const r = dab.radius;
    const alpha = dab.alpha;
    if (r <= 0.1 || alpha <= 0.0001) continue;

    const localCx = dab.x - tileWorldX;
    const localCy = dab.y - tileWorldY;
    const x0 = Math.max(0, Math.floor(localCx - r));
    const y0 = Math.max(0, Math.floor(localCy - r));
    const x1 = Math.min(tileSize - 1, Math.ceil(localCx + r));
    const y1 = Math.min(tileSize - 1, Math.ceil(localCy + r));
    if (x0 > x1 || y0 > y1) continue;

    if (x0 < dirtyMinX) dirtyMinX = x0;
    if (y0 < dirtyMinY) dirtyMinY = y0;
    if (x1 > dirtyMaxX) dirtyMaxX = x1;
    if (y1 > dirtyMaxY) dirtyMaxY = y1;

    const r2 = r * r;
    const invRLut = lutMax / r;
    const invR = 1 / r;
    const dabSeed = (dab.variantIndex * 1664525 + 1013904223) | 0;

    if (!hasGrain) {
      for (let py = y0; py <= y1; py++) {
        const dy = py + 0.5 - localCy;
        const dy2 = dy * dy;
        if (dy2 >= r2) continue;
        const rowOff = py * tileSize;
        for (let px = x0; px <= x1; px++) {
          const dx = px + 0.5 - localCx;
          const dist2 = dx * dx + dy2;
          if (dist2 >= r2) continue;
          const lutIdx = Math.min(lutMax, (Math.sqrt(dist2) * invRLut) | 0);
          const dabCov = lut[lutIdx] * alpha;
          if (dabCov <= 1e-6) continue;
          const idx = rowOff + px;
          const prev = cov[idx];
          const next = prev + dabCov * (1 - prev);
          cov[idx] = next > 1 ? 1 : next;
        }
      }
    } else {
      for (let py = y0; py <= y1; py++) {
        const dy = py + 0.5 - localCy;
        const dy2 = dy * dy;
        if (dy2 >= r2) continue;
        const rowOff = py * tileSize;
        const wy = tileWorldY + py;
        for (let px = x0; px <= x1; px++) {
          const dx = px + 0.5 - localCx;
          const dist2 = dx * dx + dy2;
          if (dist2 >= r2) continue;
          const dist = Math.sqrt(dist2);
          const lutIdx = Math.min(lutMax, (dist * invRLut) | 0);
          const falloff = lut[lutIdx];
          if (falloff <= 1e-5) continue;

          const normDist = dist * invR;
          const n = hash2d01(tileWorldX + px, wy, dabSeed);
          const threshold = gVal * (0.32 + normDist * 0.44);
          let grainMask: number;
          if (n < threshold) {
            grainMask = 0;
          } else {
            const remapped = (n - threshold) / Math.max(0.05, 1 - threshold);
            grainMask = 0.45 + 0.55 * Math.pow(remapped, 0.7);
          }
          const dabCov = falloff * (1 - gVal + gVal * grainMask * 1.25) * alpha;
          if (dabCov <= 1e-6) continue;
          const idx = rowOff + px;
          const prev = cov[idx];
          const next = prev + dabCov * (1 - prev);
          cov[idx] = next > 1 ? 1 : next;
        }
      }
    }
  }

  if (dirtyMinX > dirtyMaxX || dirtyMinY > dirtyMaxY) return false;

  if (!tile.imageData) {
    tile.imageData = tile.ctx.createImageData(tileSize, tileSize);
  }
  const data = tile.imageData.data;
  const rgb = hexToRgb(color);
  const rByte = rgb.r;
  const gByte = rgb.g;
  const bByte = rgb.b;

  // Single-color precision rasterization with subtle triangular dithering on alpha
  // to prevent 8-bit Mach banding on ultra-soft 300-500px airbrush veils
  for (let py = dirtyMinY; py <= dirtyMaxY; py++) {
    const rowOff = py * tileSize;
    for (let px = dirtyMinX; px <= dirtyMaxX; px++) {
      const idx = rowOff + px;
      const c = cov[idx];
      const p = idx * 4;
      if (c <= 0.0005) {
        data[p + 3] = 0;
        continue;
      }
      // 4x4 Bayer-like micro-dither in [-0.35, +0.35] LSB
      const bayer = (((px & 3) * 5 + (py & 3) * 11) & 15) * (1 / 16) - 0.5;
      const aByte = Math.max(0, Math.min(255, Math.round(c * 255 + bayer * 0.7)));
      data[p] = rByte;
      data[p + 1] = gByte;
      data[p + 2] = bByte;
      data[p + 3] = aByte;
    }
  }

  tile.ctx.putImageData(
    tile.imageData,
    0,
    0,
    dirtyMinX,
    dirtyMinY,
    dirtyMaxX - dirtyMinX + 1,
    dirtyMaxY - dirtyMinY + 1
  );
  return true;
}

/**
 * Deterministic hash-based PRNG for reproducible fine mist grain across tip variants.
 */
function mulberry32(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TIP_RESOLUTION = 128;
const GRAIN_VARIANT_COUNT = 6;
const MAX_TIP_CACHE_ENTRIES = 28;

interface CachedTipSet {
  canvases: HTMLCanvasElement[];
}

export class AirbrushRenderer {
  private tipCache = new Map<string, CachedTipSet>();

  public clearCache(): void {
    this.tipCache.clear();
  }

  private getOrBuildTipSet(
    color: string,
    hardness: number,
    grain: number
  ): CachedTipSet {
    const hQ = Math.round(clamp(hardness, 0, 1) * 100);
    const gQ = Math.round(clamp(grain, 0, 1) * 50);
    const key = `${color.toLowerCase()}|${hQ}|${gQ}`;

    const cached = this.tipCache.get(key);
    if (cached) {
      // LRU touch
      this.tipCache.delete(key);
      this.tipCache.set(key, cached);
      return cached;
    }

    const rgb = hexToRgb(color);
    const hVal = hQ / 100;
    const gVal = gQ / 50;
    const variantCount = gQ === 0 ? 1 : GRAIN_VARIANT_COUNT;
    const canvases: HTMLCanvasElement[] = [];

    const size = TIP_RESOLUTION;
    const half = size * 0.5;
    const invRadius = 1 / (half - 1);

    for (let v = 0; v < variantCount; v++) {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        canvases.push(canvas);
        continue;
      }

      const img = ctx.createImageData(size, size);
      const data = img.data;
      const rng = gQ > 0 ? mulberry32(0x9e3779b9 ^ (v * 2654435761) ^ (hQ * 97)) : null;

      for (let py = 0; py < size; py++) {
        const dy = (py + 0.5 - half) * invRadius;
        const dy2 = dy * dy;
        const rowOffset = py * size * 4;
        for (let px = 0; px < size; px++) {
          const dx = (px + 0.5 - half) * invRadius;
          const dist2 = dx * dx + dy2;
          if (dist2 >= 1) continue;

          const normDist = Math.sqrt(dist2);
          let alpha = evaluateAirbrushFalloff(normDist, hVal);
          if (alpha <= 0.0005) continue;

          if (rng && gVal > 0) {
            // Fine organic airbrush atomization: preserve smoothness at low grain,
            // introduce crisp micro-stipple speckling as grain approaches 100%
            const n = rng();
            const threshold = gVal * (0.35 + normDist * 0.42);
            let grainMask: number;
            if (n < threshold) {
              grainMask = 0;
            } else {
              // Slight contrast lift on surviving micro-droplets keeps perceived density stable
              const remapped = (n - threshold) / Math.max(0.05, 1 - threshold);
              grainMask = 0.45 + 0.55 * Math.pow(remapped, 0.7);
            }
            alpha = alpha * (1 - gVal + gVal * grainMask * 1.28);
            alpha = clamp(alpha, 0, 1);
          }

          const outA = Math.round(alpha * 255);
          if (outA <= 0) continue;

          const i = rowOffset + px * 4;
          data[i] = rgb.r;
          data[i + 1] = rgb.g;
          data[i + 2] = rgb.b;
          data[i + 3] = outA;
        }
      }

      ctx.putImageData(img, 0, 0);
      canvases.push(canvas);
    }

    const entry: CachedTipSet = {canvases};
    this.tipCache.set(key, entry);
    if (this.tipCache.size > MAX_TIP_CACHE_ENTRIES) {
      const oldestKey = this.tipCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.tipCache.delete(oldestKey);
      }
    }
    return entry;
  }

  public renderDabBatch(
    ctx: CanvasRenderingContext2D,
    color: string,
    hardness: number,
    grain: number,
    dabs: readonly AirbrushDabSample[]
  ): void {
    if (dabs.length === 0) return;
    const tipSet = this.getOrBuildTipSet(color, hardness, grain);
    const hasGrain = tipSet.canvases.length > 1;
    const prevSmooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = true;

    for (let i = 0; i < dabs.length; i++) {
      const d = dabs[i];
      if (d.radius <= 0.1 || d.alpha <= 0.001) continue;
      const tip =
        tipSet.canvases[
          hasGrain ? Math.abs(d.variantIndex) % tipSet.canvases.length : 0
        ];
      const dia = d.radius * 2;
      ctx.globalAlpha = clamp(d.alpha, 0.005, 1);

      if (hasGrain) {
        ctx.save();
        ctx.translate(d.x, d.y);
        ctx.rotate(d.rotationRad);
        ctx.drawImage(tip, -d.radius, -d.radius, dia, dia);
        ctx.restore();
      } else {
        ctx.drawImage(tip, d.x - d.radius, d.y - d.radius, dia, dia);
      }
    }

    ctx.imageSmoothingEnabled = prevSmooth;
  }
}

// Reusable scratch buffers for zero-GC 60fps premultiplied Gaussian blur
let blurScratchCapacity = 0;
let bufPrA = new Float32Array(0);
let bufPgA = new Float32Array(0);
let bufPbA = new Float32Array(0);
let bufPaA = new Float32Array(0);
let bufPrB = new Float32Array(0);
let bufPgB = new Float32Array(0);
let bufPbB = new Float32Array(0);
let bufPaB = new Float32Array(0);

function ensureBlurScratch(pixelCount: number): void {
  if (pixelCount <= blurScratchCapacity) return;
  const nextCap = Math.max(pixelCount, 16384);
  bufPrA = new Float32Array(nextCap);
  bufPgA = new Float32Array(nextCap);
  bufPbA = new Float32Array(nextCap);
  bufPaA = new Float32Array(nextCap);
  bufPrB = new Float32Array(nextCap);
  bufPgB = new Float32Array(nextCap);
  bufPbB = new Float32Array(nextCap);
  bufPaB = new Float32Array(nextCap);
  blurScratchCapacity = nextCap;
}

function boxBlurHorizontal(
  srcR: Float32Array,
  srcG: Float32Array,
  srcB: Float32Array,
  srcA: Float32Array,
  dstR: Float32Array,
  dstG: Float32Array,
  dstB: Float32Array,
  dstA: Float32Array,
  w: number,
  h: number,
  k: number
): void {
  const invSpan = 1 / (k * 2 + 1);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let sumR = srcR[row] * (k + 1);
    let sumG = srcG[row] * (k + 1);
    let sumB = srcB[row] * (k + 1);
    let sumA = srcA[row] * (k + 1);

    for (let i = 1; i <= k; i++) {
      const idx = row + (i < w ? i : w - 1);
      sumR += srcR[idx];
      sumG += srcG[idx];
      sumB += srcB[idx];
      sumA += srcA[idx];
    }

    for (let x = 0; x < w; x++) {
      const outIdx = row + x;
      dstR[outIdx] = sumR * invSpan;
      dstG[outIdx] = sumG * invSpan;
      dstB[outIdx] = sumB * invSpan;
      dstA[outIdx] = sumA * invSpan;

      const addX = x + k + 1;
      const subX = x - k;
      const addIdx = row + (addX < w ? addX : w - 1);
      const subIdx = row + (subX > 0 ? subX : 0);

      sumR += srcR[addIdx] - srcR[subIdx];
      sumG += srcG[addIdx] - srcG[subIdx];
      sumB += srcB[addIdx] - srcB[subIdx];
      sumA += srcA[addIdx] - srcA[subIdx];
    }
  }
}

function boxBlurVertical(
  srcR: Float32Array,
  srcG: Float32Array,
  srcB: Float32Array,
  srcA: Float32Array,
  dstR: Float32Array,
  dstG: Float32Array,
  dstB: Float32Array,
  dstA: Float32Array,
  w: number,
  h: number,
  k: number
): void {
  const invSpan = 1 / (k * 2 + 1);
  const lastRow = (h - 1) * w;

  for (let x = 0; x < w; x++) {
    let sumR = srcR[x] * (k + 1);
    let sumG = srcG[x] * (k + 1);
    let sumB = srcB[x] * (k + 1);
    let sumA = srcA[x] * (k + 1);

    for (let i = 1; i <= k; i++) {
      const idx = (i < h ? i * w : lastRow) + x;
      sumR += srcR[idx];
      sumG += srcG[idx];
      sumB += srcB[idx];
      sumA += srcA[idx];
    }

    for (let y = 0; y < h; y++) {
      const outIdx = y * w + x;
      dstR[outIdx] = sumR * invSpan;
      dstG[outIdx] = sumG * invSpan;
      dstB[outIdx] = sumB * invSpan;
      dstA[outIdx] = sumA * invSpan;

      const addY = y + k + 1;
      const subY = y - k;
      const addIdx = (addY < h ? addY * w : lastRow) + x;
      const subIdx = (subY > 0 ? subY * w : 0) + x;

      sumR += srcR[addIdx] - srcR[subIdx];
      sumG += srcG[addIdx] - srcG[subIdx];
      sumB += srcB[addIdx] - srcB[subIdx];
      sumA += srcA[addIdx] - srcA[subIdx];
    }
  }
}

/**
 * Applies a browser-independent premultiplied-alpha 3-pass separable Gaussian blur
 * in-place on `data` inside the circular airbrush footprint, smoothly blended with
 * the exact radial hardness falloff mask.
 *
 * Returns `false` if the patch is completely transparent (no-op optimization).
 */
export function applyPremultipliedGaussianBlurPatch(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  centerX: number,
  centerY: number,
  radius: number,
  hardness: number,
  kernelRadius: number,
  blendAmount: number
): boolean {
  const pixelCount = w * h;
  if (pixelCount <= 0 || radius <= 0.25 || blendAmount <= 0.001) return false;

  // Quick scan to skip empty canvas patches cleanly
  let hasAlpha = false;
  for (let i = 3; i < data.length; i += 4) {
    if (data[i] !== 0) {
      hasAlpha = true;
      break;
    }
  }
  if (!hasAlpha) return false;

  ensureBlurScratch(pixelCount);

  // 1) Convert RGBA to premultiplied alpha space so transparent pixels never bleed black halos
  for (let p = 0; p < pixelCount; p++) {
    const i = p * 4;
    const a = data[i + 3];
    if (a === 0) {
      bufPrA[p] = 0;
      bufPgA[p] = 0;
      bufPbA[p] = 0;
      bufPaA[p] = 0;
    } else {
      const a01 = a * (1 / 255);
      bufPrA[p] = data[i] * a01;
      bufPgA[p] = data[i + 1] * a01;
      bufPbA[p] = data[i + 2] * a01;
      bufPaA[p] = a;
    }
  }

  // 2) 3-pass separable box blur approximates true Gaussian blur to <1% error in O(w*h)
  const k = Math.max(1, Math.min(18, Math.round(kernelRadius)));
  for (let pass = 0; pass < 3; pass++) {
    boxBlurHorizontal(
      bufPrA,
      bufPgA,
      bufPbA,
      bufPaA,
      bufPrB,
      bufPgB,
      bufPbB,
      bufPaB,
      w,
      h,
      k
    );
    boxBlurVertical(
      bufPrB,
      bufPgB,
      bufPbB,
      bufPaB,
      bufPrA,
      bufPgA,
      bufPbA,
      bufPaA,
      w,
      h,
      k
    );
  }

  // 3) Premultiplied linear interpolation between original & blurred pixel via radial hardness mask
  const invR = 1 / radius;
  const r2 = radius * radius;
  const effBlend = clamp(blendAmount, 0.01, 0.96);

  for (let py = 0; py < h; py++) {
    const dy = py + 0.5 - centerY;
    const dy2 = dy * dy;
    if (dy2 >= r2) continue;
    const rowP = py * w;

    for (let px = 0; px < w; px++) {
      const dx = px + 0.5 - centerX;
      const dist2 = dx * dx + dy2;
      if (dist2 >= r2) continue;

      const normDist = Math.sqrt(dist2) * invR;
      const falloff = evaluateAirbrushFalloff(normDist, hardness);
      const wMask = falloff * effBlend;
      if (wMask <= 0.0008) continue;

      const p = rowP + px;
      const i = p * 4;
      const origA = data[i + 3];
      const origA01 = origA * (1 / 255);
      const keep = 1 - wMask;

      const outPa = origA * keep + bufPaA[p] * wMask;
      if (outPa < 0.5) {
        data[i] = 0;
        data[i + 1] = 0;
        data[i + 2] = 0;
        data[i + 3] = 0;
        continue;
      }

      const outPr = data[i] * origA01 * keep + bufPrA[p] * wMask;
      const outPg = data[i + 1] * origA01 * keep + bufPgA[p] * wMask;
      const outPb = data[i + 2] * origA01 * keep + bufPbA[p] * wMask;
      const invOutA = 255 / outPa;

      data[i] = Math.round(clamp(outPr * invOutA, 0, 255));
      data[i + 1] = Math.round(clamp(outPg * invOutA, 0, 255));
      data[i + 2] = Math.round(clamp(outPb * invOutA, 0, 255));
      data[i + 3] = Math.round(clamp(outPa, 0, 255));
    }
  }

  return true;
}
