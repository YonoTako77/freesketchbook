import {PencilHardness} from '../types/board';
import {clamp, hexToRgb} from './cameraMath';

export interface PencilHardnessSpec {
  id: PencilHardness;
  label: PencilHardness;
  desc: string;
  /** Nonlinear pressure-to-tone exponent (>1 = lighter delicate midtones, <1 = richer darks) */
  densityGamma: number;
  /** Target single-pass effective density at full pressure (0..1) */
  maxPassDensity: number;
  /** Minimum pass density floor at feather-light touch (0..1) */
  minPassDensity: number;
  /** How strongly paper valleys resist graphite at light pressure */
  toothThreshold: number;
  /** Core radius multiplier (hard leads stay crisp; soft leads feel slightly fuller) */
  coreSpread: number;
  /** Maximum width expansion multiplier when tilted flat */
  tiltWidthMax: number;
}

export const PENCIL_HARDNESS_ORDER: readonly PencilHardness[] = [
  '2H',
  'HB',
  '2B',
  '6B',
] as const;

export const PENCIL_HARDNESS_SPECS: Record<PencilHardness, PencilHardnessSpec> =
  {
    '2H': {
      id: '2H',
      label: '2H',
      desc: '硬め・極淡 · 当たり線や繊細な下描きに最適',
      densityGamma: 1.68,
      maxPassDensity: 0.42,
      minPassDensity: 0.032,
      toothThreshold: 0.64,
      coreSpread: 0.92,
      tiltWidthMax: 2.1,
    },
    HB: {
      id: 'HB',
      label: 'HB',
      desc: '標準デッサン · 軽い筆圧で淡く重ね塗りで自然に濃くなる',
      densityGamma: 1.4,
      maxPassDensity: 0.62,
      minPassDensity: 0.045,
      toothThreshold: 0.54,
      coreSpread: 1.0,
      tiltWidthMax: 2.5,
    },
    '2B': {
      id: '2B',
      label: '2B',
      desc: '柔らか・濃淡豊か · 素描やクロッキーの強弱表現に',
      densityGamma: 1.12,
      maxPassDensity: 0.78,
      minPassDensity: 0.06,
      toothThreshold: 0.44,
      coreSpread: 1.1,
      tiltWidthMax: 2.85,
    },
    '6B': {
      id: '6B',
      label: '6B',
      desc: '極軟・深黒 · 豊かな陰影と力強い暗部表現に',
      densityGamma: 0.88,
      maxPassDensity: 0.92,
      minPassDensity: 0.085,
      toothThreshold: 0.34,
      coreSpread: 1.22,
      tiltWidthMax: 3.1,
    },
  };

export interface PencilDabSample {
  x: number;
  y: number;
  minorR: number;
  majorR: number;
  angle: number;
  dabAlpha: number;
  /** 0..1 effective graphite bite into paper valleys (low = peaks only, high = fills valleys) */
  bite: number;
}

const PAPER_TILE_SIZE = 128;

/**
 * Generates a tileable 128x128 procedural cold-press sketchbook paper heightmap (0..1)
 * using multi-octave periodic value noise + fine fiber anisotropy.
 */
function generateSeamlessPaperHeightmap(): Float32Array {
  const N = PAPER_TILE_SIZE;
  const out = new Float32Array(N * N);

  const hashGrid = (gx: number, gy: number, period: number, seed: number) => {
    const x = ((gx % period) + period) % period;
    const y = ((gy % period) + period) % period;
    const s = Math.sin(x * 127.1 + y * 311.7 + seed * 74.7) * 43758.5453123;
    return s - Math.floor(s);
  };

  const samplePeriodic = (
    u: number,
    v: number,
    period: number,
    seed: number
  ) => {
    const fx = u * period;
    const fy = v * period;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);

    const n00 = hashGrid(x0, y0, period, seed);
    const n10 = hashGrid(x0 + 1, y0, period, seed);
    const n01 = hashGrid(x0, y0 + 1, period, seed);
    const n11 = hashGrid(x0 + 1, y0 + 1, period, seed);

    const nx0 = n00 + (n10 - n00) * sx;
    const nx1 = n01 + (n11 - n01) * sx;
    return nx0 + (nx1 - nx0) * sy;
  };

  let minV = Infinity;
  let maxV = -Infinity;

  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const u = x / N;
      // Multi-scale paper tooth: broad paper undulation + medium cold-press tooth + crisp fine grain
      const o1 = samplePeriodic(u, v, 8, 1.3);
      const o2 = samplePeriodic(u, v, 20, 4.7);
      const o3 = samplePeriodic(u, v, 44, 11.1);
      const o4 = hashGrid(x, y, N, 29.3);
      const val = o1 * 0.22 + o2 * 0.36 + o3 * 0.28 + o4 * 0.14;
      out[y * N + x] = val;
      if (val < minV) minV = val;
      if (val > maxV) maxV = val;
    }
  }

  const invSpan = 1 / Math.max(1e-4, maxV - minV);
  for (let i = 0; i < out.length; i++) {
    out[i] = clamp((out[i] - minV) * invSpan, 0, 1);
  }
  return out;
}

/**
 * Generates a soft graphite core radial alpha mask (64x64) with organic micro-irregularity
 * at the rim so individual pencil dabs feather seamlessly without hard circular rings.
 */
function createGraphiteCoreMask(): HTMLCanvasElement {
  const size = 64;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const cx = (size - 1) * 0.5;
  const cy = (size - 1) * 0.5;
  const maxR = size * 0.5;

  let seed = 4219;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dist = Math.hypot(x - cx, y - cy) / maxR;
      const idx = (y * size + x) * 4;
      if (dist >= 1) {
        d[idx + 3] = 0;
        continue;
      }
      // Smooth dome profile with subtle organic graphite edge scatter
      const edgeNoise = 0.84 + rand() * 0.16;
      const radial = Math.pow(1 - dist * dist, 1.35);
      const alpha = clamp(radial * edgeNoise * 255, 0, 255);
      d[idx] = 255;
      d[idx + 1] = 255;
      d[idx + 2] = 255;
      d[idx + 3] = Math.round(alpha);
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/**
 * Computes flow-compensated dessin pencil dab parameters so light strokes stay
 * genuinely pale (8–20% density) instead of saturating to black from dab overlap,
 * while repeated hatching naturally builds rich graphite depth.
 */
export function computePencilDabSample(params: {
  x: number;
  y: number;
  baseRadius: number;
  stepDist: number;
  curvedPressure: number;
  hasRealPressure: boolean;
  pressureEnabled: boolean;
  pressureOpacityEnabled: boolean;
  pressureMinOpacity: number;
  toolOpacity: number;
  taperFactor: number;
  taperEnabled: boolean;
  hardness: PencilHardness;
  grainStrength: number;
  tiltEnabled: boolean;
  tiltAmount: number;
  azimuthRad: number;
  strokeAngle: number;
}): PencilDabSample {
  const {
    x,
    y,
    baseRadius,
    stepDist,
    curvedPressure,
    hasRealPressure,
    pressureEnabled,
    pressureOpacityEnabled,
    pressureMinOpacity,
    toolOpacity,
    taperFactor,
    taperEnabled,
    hardness,
    grainStrength,
    tiltEnabled,
    tiltAmount,
    azimuthRad,
    strokeAngle,
  } = params;

  const spec = PENCIL_HARDNESS_SPECS[hardness] ?? PENCIL_HARDNESS_SPECS.HB;
  const usePressure = pressureEnabled && hasRealPressure;

  // 1) Nonlinear graphite pressure-to-density response (dessin tonal curve)
  let tonalResponse: number;
  if (usePressure && pressureOpacityEnabled) {
    const p = clamp(curvedPressure, 0, 1);
    const shaped = Math.pow(p, spec.densityGamma);
    const minFloor = Math.max(
      spec.minPassDensity,
      clamp(pressureMinOpacity, 0.02, 1) * spec.maxPassDensity
    );
    tonalResponse = minFloor + (spec.maxPassDensity - minFloor) * shaped;
  } else if (usePressure) {
    // Pressure enabled for size only: gently modulate density slightly for realism
    const p = clamp(curvedPressure, 0, 1);
    tonalResponse = spec.maxPassDensity * (0.72 + 0.28 * Math.pow(p, 0.9));
  } else {
    // Mouse / non-pressure touch: responsive mid-rich sketching tone that layers cleanly
    tonalResponse = spec.maxPassDensity * 0.72;
  }

  let targetPassDensity = clamp(tonalResponse * clamp(toolOpacity, 0.05, 1), 0.03, 0.96);

  if (taperEnabled && taperFactor < 0.999) {
    const tf = clamp(taperFactor, 0.08, 1);
    targetPassDensity *= 0.3 + 0.7 * tf;
  }

  // 2) Stylus tilt side-shading (optional ON/OFF):
  //    Broadens contact along barrel azimuth while softening density so paper tooth shines
  const effTilt = tiltEnabled ? clamp(tiltAmount, 0, 1) : 0;
  const minorR = Math.max(0.55, baseRadius * spec.coreSpread * (1 + effTilt * 0.24));
  const majorR = Math.max(
    minorR,
    minorR * (1 + effTilt * (spec.tiltWidthMax - 1))
  );

  // Tilted side-shading is softer and airier (broad contact area spreads force)
  if (effTilt > 0.01) {
    targetPassDensity *= 1 - effTilt * 0.42;
  }

  const angle = effTilt > 0.02 ? azimuthRad : strokeAngle;

  // 3) Flow-compensated per-dab alpha from effective overlap count along stroke direction
  const cosRel = Math.cos(strokeAngle - angle);
  const sinRel = Math.sin(strokeAngle - angle);
  const projectedR = Math.hypot(majorR * cosRel, minorR * sinRel);
  // Radial dome has ~1.35 * projectedR effective integration width
  const effectiveOverlap = clamp(
    (projectedR * 1.38) / Math.max(0.35, stepDist),
    1.1,
    9.5
  );

  // Solve 1 - (1 - a)^n = targetPassDensity  =>  a = 1 - (1 - target)^(1/n)
  // Compensate slightly when paper tooth masks out valleys so perceived tone matches target
  const grainBoost = 1 + clamp(grainStrength, 0, 1) * 0.28;
  const rawDabAlpha =
    (1 - Math.pow(1 - clamp(targetPassDensity, 0.02, 0.96), 1 / effectiveOverlap)) *
    grainBoost;

  // Keep above 0.018 (~4.6/255) to prevent 8-bit canvas alpha quantization loss on feather-light passes
  const dabAlpha = clamp(rawDabAlpha, 0.018, 0.88);

  // 4) Graphite bite (0..1): determines how deeply graphite fills paper tooth valleys
  const pressureBite = usePressure ? clamp(curvedPressure, 0, 1) : 0.62;
  const bite = clamp(
    (1 - spec.toothThreshold) * 0.55 +
      pressureBite * 0.68 -
      effTilt * 0.34,
    0.08,
    1
  );

  return {
    x,
    y,
    minorR,
    majorR,
    angle,
    dabAlpha,
    bite,
  };
}

/**
 * Shared Dessin Pencil Graphite Renderer (used by both InfiniteCanvasEngine and
 * PressureCurveModal test pad so test strokes match the canvas 1:1).
 *
 * Uses a world-space locked 128x128 cold-press paper tooth texture quantized into
 * 4 tonal bite levels (peaks-only -> light -> mid -> deep valleys) per color,
 * rendered via fast CanvasPattern fills with zero per-pixel JS loops during strokes.
 */
export class PencilGraphiteRenderer {
  private readonly heightmap: Float32Array;
  private readonly coreMask: HTMLCanvasElement;
  /** Cache key: `${color}|${grainBucket}|${biteBucket}` -> tiled 128x128 Canvas */
  private patternTileCache = new Map<string, HTMLCanvasElement>();
  /** Tinted solid core mask cache key: `${color}` */
  private tintedCoreCache = new Map<string, HTMLCanvasElement>();
  /** Reusable dab scratch canvas for compositing core mask with world-locked paper tooth */
  private dabScratch: HTMLCanvasElement;
  private dabScratchCtx: CanvasRenderingContext2D;
  private patternCache = new WeakMap<HTMLCanvasElement, CanvasPattern | null>();

  constructor() {
    this.heightmap = generateSeamlessPaperHeightmap();
    this.coreMask = createGraphiteCoreMask();
    this.dabScratch = document.createElement('canvas');
    this.dabScratch.width = 256;
    this.dabScratch.height = 256;
    this.dabScratchCtx = this.dabScratch.getContext('2d')!;
  }

  private getTintedCore(color: string): HTMLCanvasElement {
    const cached = this.tintedCoreCache.get(color);
    if (cached) return cached;

    const c = document.createElement('canvas');
    c.width = this.coreMask.width;
    c.height = this.coreMask.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(this.coreMask, 0, 0);
    ctx.globalCompositeOperation = 'source-in';
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, c.width, c.height);

    if (this.tintedCoreCache.size > 24) {
      const first = this.tintedCoreCache.keys().next().value;
      if (first) this.tintedCoreCache.delete(first);
    }
    this.tintedCoreCache.set(color, c);
    return c;
  }

  /**
   * Builds (and caches) a 128x128 world-space paper tooth graphite tile for the given
   * color, grain strength bucket (0..5), and bite level bucket (0..3).
   * At low bite (light pressure/tilt), only high paper peaks receive graphite alpha;
   * at high bite (heavy press), both peaks and valleys fill smoothly.
   */
  private getPaperToothTile(
    color: string,
    grainBucket: number,
    biteBucket: number
  ): HTMLCanvasElement {
    const key = `${color}|${grainBucket}|${biteBucket}`;
    const cached = this.patternTileCache.get(key);
    if (cached) return cached;

    const rgb = hexToRgb(color);
    const grain = grainBucket / 5; // 0.2 .. 1.0
    const bite = 0.14 + (biteBucket / 3) * 0.82; // 0.14 .. 0.96

    const c = document.createElement('canvas');
    c.width = PAPER_TILE_SIZE;
    c.height = PAPER_TILE_SIZE;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(PAPER_TILE_SIZE, PAPER_TILE_SIZE);
    const d = img.data;

    // Higher bite lowers the elevation threshold so graphite fills deeper into paper valleys
    const valleyCutoff = (1 - bite) * 0.72 * grain;
    const transitionWidth = 0.28 + (1 - grain) * 0.35;

    for (let i = 0; i < this.heightmap.length; i++) {
      const h = this.heightmap[i];
      // Smooth tooth catch curve: peaks (h near 1) catch first; valleys (h near 0) catch under pressure
      const catchFrac = clamp((h - valleyCutoff) / transitionWidth, 0, 1);
      const shaped = catchFrac * catchFrac * (3 - 2 * catchFrac);
      // Blend between flat (1.0) and tooth-modulated according to grain strength
      const alphaNorm = (1 - grain) + grain * (0.08 + 0.92 * shaped);
      const p = i * 4;
      d[p] = rgb.r;
      d[p + 1] = rgb.g;
      d[p + 2] = rgb.b;
      d[p + 3] = Math.round(clamp(alphaNorm * 255, 0, 255));
    }

    ctx.putImageData(img, 0, 0);

    if (this.patternTileCache.size > 96) {
      const first = this.patternTileCache.keys().next().value;
      if (first) this.patternTileCache.delete(first);
    }
    this.patternTileCache.set(key, c);
    return c;
  }

  private getPaperToothPattern(
    color: string,
    grainBucket: number,
    biteBucket: number
  ): CanvasPattern | null {
    const tile = this.getPaperToothTile(color, grainBucket, biteBucket);
    const cached = this.patternCache.get(tile);
    if (cached !== undefined) return cached;
    const pattern = this.dabScratchCtx.createPattern(tile, 'repeat');
    this.patternCache.set(tile, pattern);
    return pattern;
  }

  private ensureScratchSize(reqW: number, reqH: number): void {
    if (reqW <= this.dabScratch.width && reqH <= this.dabScratch.height) {
      return;
    }
    const nextW = Math.max(this.dabScratch.width, Math.ceil(reqW / 64) * 64);
    const nextH = Math.max(this.dabScratch.height, Math.ceil(reqH / 64) * 64);
    this.dabScratch.width = nextW;
    this.dabScratch.height = nextH;
  }

  private flushGrainRun(
    ctx: CanvasRenderingContext2D,
    color: string,
    grainBucket: number,
    biteBucket: number,
    dabs: readonly PencilDabSample[],
    indices: readonly number[],
    runMinX: number,
    runMinY: number,
    runMaxX: number,
    runMaxY: number,
    tileBounds?: {minX: number; minY: number; maxX: number; maxY: number}
  ): void {
    if (indices.length === 0) return;

    const clipMinX = tileBounds
      ? Math.max(Math.floor(runMinX), Math.floor(tileBounds.minX))
      : Math.floor(runMinX);
    const clipMinY = tileBounds
      ? Math.max(Math.floor(runMinY), Math.floor(tileBounds.minY))
      : Math.floor(runMinY);
    const clipMaxX = tileBounds
      ? Math.min(Math.ceil(runMaxX), Math.ceil(tileBounds.maxX))
      : Math.ceil(runMaxX);
    const clipMaxY = tileBounds
      ? Math.min(Math.ceil(runMaxY), Math.ceil(tileBounds.maxY))
      : Math.ceil(runMaxY);

    const boxW = clipMaxX - clipMinX;
    const boxH = clipMaxY - clipMinY;
    if (boxW <= 0 || boxH <= 0) return;

    this.ensureScratchSize(boxW, boxH);
    const sCtx = this.dabScratchCtx;

    sCtx.setTransform(1, 0, 0, 1, 0, 0);
    sCtx.globalCompositeOperation = 'source-over';
    sCtx.globalAlpha = 1;
    sCtx.clearRect(0, 0, boxW, boxH);

    // Step 1: Accumulate all dab masks in this run onto the local scratch region
    for (let k = 0; k < indices.length; k++) {
      const dab = dabs[indices[k]];
      sCtx.globalAlpha = dab.dabAlpha;
      const localX = dab.x - clipMinX;
      const localY = dab.y - clipMinY;
      if (dab.majorR > dab.minorR * 1.03) {
        sCtx.save();
        sCtx.translate(localX, localY);
        sCtx.rotate(dab.angle);
        sCtx.drawImage(
          this.coreMask,
          -dab.majorR,
          -dab.minorR,
          dab.majorR * 2,
          dab.minorR * 2
        );
        sCtx.restore();
      } else {
        sCtx.drawImage(
          this.coreMask,
          localX - dab.majorR,
          localY - dab.minorR,
          dab.majorR * 2,
          dab.minorR * 2
        );
      }
    }

    // Step 2: Intersect the entire accumulated run ONCE with the world-locked paper tooth pattern
    const pattern = this.getPaperToothPattern(color, grainBucket, biteBucket);
    sCtx.globalAlpha = 1;
    sCtx.globalCompositeOperation = 'source-in';
    if (pattern) {
      const ox =
        -(((clipMinX % PAPER_TILE_SIZE) + PAPER_TILE_SIZE) % PAPER_TILE_SIZE);
      const oy =
        -(((clipMinY % PAPER_TILE_SIZE) + PAPER_TILE_SIZE) % PAPER_TILE_SIZE);
      sCtx.save();
      sCtx.translate(ox, oy);
      sCtx.fillStyle = pattern;
      sCtx.fillRect(-ox, -oy, boxW, boxH);
      sCtx.restore();
    } else {
      sCtx.fillStyle = color;
      sCtx.fillRect(0, 0, boxW, boxH);
    }

    // Step 3: Blit the textured run ONCE onto the destination tile canvas
    ctx.globalAlpha = 1;
    ctx.drawImage(
      this.dabScratch,
      0,
      0,
      boxW,
      boxH,
      clipMinX,
      clipMinY,
      boxW,
      boxH
    );
  }

  /**
   * Renders a batch of pencil dabs onto a target tile/canvas context already translated
   * into world space. Locks paper tooth strictly to world coordinates so overlapping
   * passes and hatching reinforce natural paper texture instead of muddying it.
   */
  public renderDabBatch(
    ctx: CanvasRenderingContext2D,
    color: string,
    grainStrength: number,
    dabs: readonly PencilDabSample[],
    tileBounds?: {minX: number; minY: number; maxX: number; maxY: number}
  ): void {
    if (dabs.length === 0) return;

    const clampedGrain = clamp(grainStrength, 0, 1);
    const grainBucket = Math.round(clampedGrain * 5);

    // Fast path when grain is disabled (0%): pure soft tinted graphite ellipse stamps
    if (grainBucket === 0) {
      const tinted = this.getTintedCore(color);
      for (let i = 0; i < dabs.length; i++) {
        const dab = dabs[i];
        const maxR = Math.max(dab.majorR, dab.minorR);
        if (
          tileBounds &&
          (dab.x + maxR < tileBounds.minX ||
            dab.x - maxR > tileBounds.maxX ||
            dab.y + maxR < tileBounds.minY ||
            dab.y - maxR > tileBounds.maxY)
        ) {
          continue;
        }
        ctx.globalAlpha = dab.dabAlpha;
        if (dab.majorR > dab.minorR * 1.03) {
          ctx.save();
          ctx.translate(dab.x, dab.y);
          ctx.rotate(dab.angle);
          ctx.drawImage(
            tinted,
            -dab.majorR,
            -dab.minorR,
            dab.majorR * 2,
            dab.minorR * 2
          );
          ctx.restore();
        } else {
          ctx.drawImage(
            tinted,
            dab.x - dab.majorR,
            dab.y - dab.minorR,
            dab.majorR * 2,
            dab.minorR * 2
          );
        }
      }
      return;
    }

    // World-locked paper tooth batched path:
    // Group contiguous visible dabs sharing the same bite bucket into a single
    // scratch-canvas mask + single source-in pattern pass + single tile blit.
    // This reduces thin-pencil (<=10px) offscreen source-in + blit calls by 10x-40x on tablets.
    const MAX_RUN_SPAN = 520;
    const pad = 2;
    let runBiteBucket = -1;
    let runMinX = Infinity;
    let runMinY = Infinity;
    let runMaxX = -Infinity;
    let runMaxY = -Infinity;
    const runIndices: number[] = [];

    for (let i = 0; i < dabs.length; i++) {
      const dab = dabs[i];
      const maxR = Math.max(dab.majorR, dab.minorR) + pad;
      const dMinX = dab.x - maxR;
      const dMinY = dab.y - maxR;
      const dMaxX = dab.x + maxR;
      const dMaxY = dab.y + maxR;

      if (
        tileBounds &&
        (dMaxX < tileBounds.minX ||
          dMinX > tileBounds.maxX ||
          dMaxY < tileBounds.minY ||
          dMinY > tileBounds.maxY)
      ) {
        continue;
      }

      const biteBucket = clamp(Math.round(dab.bite * 3), 0, 3);
      if (runIndices.length > 0) {
        const nextMinX = Math.min(runMinX, dMinX);
        const nextMinY = Math.min(runMinY, dMinY);
        const nextMaxX = Math.max(runMaxX, dMaxX);
        const nextMaxY = Math.max(runMaxY, dMaxY);
        const spanW = tileBounds
          ? Math.min(nextMaxX, tileBounds.maxX) -
            Math.max(nextMinX, tileBounds.minX)
          : nextMaxX - nextMinX;
        const spanH = tileBounds
          ? Math.min(nextMaxY, tileBounds.maxY) -
            Math.max(nextMinY, tileBounds.minY)
          : nextMaxY - nextMinY;

        if (
          biteBucket !== runBiteBucket ||
          spanW > MAX_RUN_SPAN ||
          spanH > MAX_RUN_SPAN
        ) {
          this.flushGrainRun(
            ctx,
            color,
            grainBucket,
            runBiteBucket,
            dabs,
            runIndices,
            runMinX,
            runMinY,
            runMaxX,
            runMaxY,
            tileBounds
          );
          runIndices.length = 0;
          runMinX = Infinity;
          runMinY = Infinity;
          runMaxX = -Infinity;
          runMaxY = -Infinity;
        }
      }

      runBiteBucket = biteBucket;
      runIndices.push(i);
      if (dMinX < runMinX) runMinX = dMinX;
      if (dMinY < runMinY) runMinY = dMinY;
      if (dMaxX > runMaxX) runMaxX = dMaxX;
      if (dMaxY > runMaxY) runMaxY = dMaxY;
    }

    if (runIndices.length > 0) {
      this.flushGrainRun(
        ctx,
        color,
        grainBucket,
        runBiteBucket,
        dabs,
        runIndices,
        runMinX,
        runMinY,
        runMaxX,
        runMaxY,
        tileBounds
      );
    }
  }
}
