export type LayerAdjustmentKind = 'color' | 'filter';
export type ColorAdjustmentTab = 'hsl' | 'tone-curve' | 'levels';
export type FilterAdjustmentTab = 'gaussian-blur' | 'line-extract';
export type ToneCurveChannel = 'rgb' | 'r' | 'g' | 'b';

export interface ToneCurvePoint {
  x: number; // 0..1
  y: number; // 0..1
}

export interface HslAdjustmentParams {
  hue: number; // -180..+180 deg
  saturation: number; // -100..+100 %
  lightness: number; // -100..+100 %
}

export interface ToneCurveParams {
  curves: Record<ToneCurveChannel, ToneCurvePoint[]>;
}

export interface LevelsParams {
  inputBlack: number; // 0..253
  gamma: number; // 0.10..9.99
  inputWhite: number; // 2..255
  outputBlack: number; // 0..255
  outputWhite: number; // 0..255
}

export interface ColorAdjustmentParams {
  hsl: HslAdjustmentParams;
  levels: LevelsParams;
  toneCurve: ToneCurveParams;
}

export interface GaussianBlurParams {
  radius: number; // 0.5..30 px
}

export interface LineExtractParams {
  threshold: number; // 0..255 (white cutoff)
  contrast: number; // 0.5..4.0
  preserveColor: boolean;
}

export type LayerAdjustmentSpec =
  | {type: 'hsl'; params: HslAdjustmentParams}
  | {type: 'tone-curve'; params: ToneCurveParams}
  | {type: 'levels'; params: LevelsParams}
  | {type: 'color-combined'; params: ColorAdjustmentParams}
  | {type: 'gaussian-blur'; params: GaussianBlurParams}
  | {type: 'line-extract'; params: LineExtractParams};

export function createDefaultHslParams(): HslAdjustmentParams {
  return {hue: 0, saturation: 0, lightness: 0};
}

export const MAX_TONE_CURVE_POINTS = 16;

export interface ToneCurvePreset {
  id: 'linear' | 's-curve' | 'brighter' | 'darker' | 'matte';
  label: string;
  points: readonly ToneCurvePoint[];
}

export const TONE_CURVE_PRESETS: readonly ToneCurvePreset[] = [
  {
    id: 'linear',
    label: 'リニア',
    points: [
      {x: 0, y: 0},
      {x: 1, y: 1},
    ],
  },
  {
    id: 's-curve',
    label: 'S字',
    points: [
      {x: 0, y: 0},
      {x: 0.25, y: 0.19},
      {x: 0.5, y: 0.5},
      {x: 0.75, y: 0.82},
      {x: 1, y: 1},
    ],
  },
  {
    id: 'brighter',
    label: '明るく',
    points: [
      {x: 0, y: 0},
      {x: 0.5, y: 0.64},
      {x: 1, y: 1},
    ],
  },
  {
    id: 'darker',
    label: '暗く',
    points: [
      {x: 0, y: 0},
      {x: 0.5, y: 0.36},
      {x: 1, y: 1},
    ],
  },
  {
    id: 'matte',
    label: 'マット',
    points: [
      {x: 0, y: 0.08},
      {x: 0.28, y: 0.26},
      {x: 0.75, y: 0.78},
      {x: 1, y: 0.94},
    ],
  },
];

export function createDefaultToneCurveParams(): ToneCurveParams {
  return {
    curves: {
      rgb: [
        {x: 0, y: 0},
        {x: 1, y: 1},
      ],
      r: [
        {x: 0, y: 0},
        {x: 1, y: 1},
      ],
      g: [
        {x: 0, y: 0},
        {x: 1, y: 1},
      ],
      b: [
        {x: 0, y: 0},
        {x: 1, y: 1},
      ],
    },
  };
}

export function createDefaultLevelsParams(): LevelsParams {
  return {
    inputBlack: 0,
    gamma: 1.0,
    inputWhite: 255,
    outputBlack: 0,
    outputWhite: 255,
  };
}

export function createDefaultGaussianBlurParams(): GaussianBlurParams {
  return {radius: 3.0};
}

export function createDefaultLineExtractParams(): LineExtractParams {
  return {threshold: 185, contrast: 1.6, preserveColor: false};
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Evaluates a sorted list of 0..1 control points into a 256-entry 0..255 LUT
 * using Fritsch-Carlson monotonic cubic Hermite interpolation (smooth, zero overshoot).
 */
export function buildToneCurveLut(points: readonly ToneCurvePoint[]): Uint8Array {
  const lut = new Uint8Array(256);
  const sorted = [...points]
    .map((p) => ({x: clamp(p.x, 0, 1), y: clamp(p.y, 0, 1)}))
    .sort((a, b) => a.x - b.x);

  // Deduplicate points with nearly identical x
  const pts: ToneCurvePoint[] = [];
  for (const p of sorted) {
    if (pts.length === 0 || p.x - pts[pts.length - 1].x > 1e-4) {
      pts.push(p);
    } else {
      pts[pts.length - 1] = p;
    }
  }

  if (pts.length === 0) {
    for (let i = 0; i < 256; i++) lut[i] = i;
    return lut;
  }
  if (pts.length === 1) {
    const val = Math.round(pts[0].y * 255);
    lut.fill(val);
    return lut;
  }

  const n = pts.length;
  const dx = new Float64Array(n - 1);
  const dy = new Float64Array(n - 1);
  const m = new Float64Array(n - 1);

  for (let i = 0; i < n - 1; i++) {
    dx[i] = Math.max(1e-6, pts[i + 1].x - pts[i].x);
    dy[i] = pts[i + 1].y - pts[i].y;
    m[i] = dy[i] / dx[i];
  }

  const tangents = new Float64Array(n);
  tangents[0] = m[0];
  tangents[n - 1] = m[n - 2];

  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) {
      tangents[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      tangents[i] = (w1 + w2) / (w1 / m[i - 1] + w2 / m[i]);
    }
  }

  // Fritsch-Carlson overshoot guard
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(m[i]) < 1e-6) {
      tangents[i] = 0;
      tangents[i + 1] = 0;
    } else {
      const a = tangents[i] / m[i];
      const b = tangents[i + 1] / m[i];
      const mag = a * a + b * b;
      if (mag > 9) {
        const tau = 3 / Math.sqrt(mag);
        tangents[i] = tau * a * m[i];
        tangents[i + 1] = tau * b * m[i];
      }
    }
  }

  let seg = 0;
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    if (x <= pts[0].x) {
      lut[i] = Math.round(clamp(pts[0].y, 0, 1) * 255);
      continue;
    }
    if (x >= pts[n - 1].x) {
      lut[i] = Math.round(clamp(pts[n - 1].y, 0, 1) * 255);
      continue;
    }
    while (seg < n - 2 && x > pts[seg + 1].x) {
      seg++;
    }
    const h = dx[seg];
    const t = clamp((x - pts[seg].x) / h, 0, 1);
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    const y =
      h00 * pts[seg].y +
      h10 * h * tangents[seg] +
      h01 * pts[seg + 1].y +
      h11 * h * tangents[seg + 1];
    lut[i] = Math.round(clamp(y, 0, 1) * 255);
  }

  return lut;
}

export const MIN_LEVEL_GAMMA = 0.1;
export const MAX_LEVEL_GAMMA = 9.99;

/**
 * Converts gamma (0.10..9.99) to normalized handle position rel in (0..1)
 * between inputBlack and inputWhite using rel = 0.5^gamma.
 */
export function gammaToHandleRel(gamma: number): number {
  const g = clamp(gamma, MIN_LEVEL_GAMMA, MAX_LEVEL_GAMMA);
  return clamp(Math.pow(0.5, g), 0.001, 0.999);
}

/**
 * Exact inverse of gammaToHandleRel: gamma = Math.log(rel) / Math.log(0.5),
 * guaranteeing the midtone handle tracks pointer position 1:1.
 */
export function handleRelToGamma(rel: number): number {
  const safeRel = clamp(rel, 0.001, 0.999);
  const g = Math.log(safeRel) / Math.log(0.5);
  return Math.round(clamp(g, MIN_LEVEL_GAMMA, MAX_LEVEL_GAMMA) * 100) / 100;
}

/**
 * Computes auto-levels from raw 256-bin luminance counts by clipping top & bottom `clipRatio` (default 0.5%).
 */
export function computeAutoLevelsFromHistogramBins(
  rawBins: readonly number[] | Uint32Array,
  clipRatio = 0.005
): LevelsParams {
  let total = 0;
  for (let i = 0; i < 256; i++) {
    total += Math.max(0, rawBins[i] ?? 0);
  }
  if (total <= 0) {
    return createDefaultLevelsParams();
  }
  const clipCount = total * clamp(clipRatio, 0, 0.2);

  let accLow = 0;
  let inBlack = 0;
  for (let i = 0; i < 256; i++) {
    accLow += Math.max(0, rawBins[i] ?? 0);
    if (accLow >= clipCount) {
      inBlack = i;
      break;
    }
  }

  let accHigh = 0;
  let inWhite = 255;
  for (let i = 255; i >= 0; i--) {
    accHigh += Math.max(0, rawBins[i] ?? 0);
    if (accHigh >= clipCount) {
      inWhite = i;
      break;
    }
  }

  const clampedBlack = clamp(inBlack, 0, 253);
  const clampedWhite = clamp(Math.max(inWhite, clampedBlack + 2), 2, 255);
  return {
    inputBlack: clampedBlack,
    gamma: 1.0,
    inputWhite: clampedWhite,
    outputBlack: 0,
    outputWhite: 255,
  };
}

/**
 * One-click preset for manga roughs / scanned linework: cleans off-white paper noise
 * and tightens dark lines.
 */
export function createLineTightenLevelsParams(): LevelsParams {
  return {
    inputBlack: 42,
    gamma: 0.85,
    inputWhite: 218,
    outputBlack: 0,
    outputWhite: 255,
  };
}

export function buildLevelsLut(params: LevelsParams): Uint8Array {
  const lut = new Uint8Array(256);
  const inBlack = clamp(params.inputBlack, 0, 253);
  const inWhite = clamp(params.inputWhite, inBlack + 2, 255);
  const invSpan = 1 / (inWhite - inBlack);
  const invGamma = 1 / clamp(params.gamma, MIN_LEVEL_GAMMA, MAX_LEVEL_GAMMA);
  const outBlack = clamp(params.outputBlack, 0, 255);
  const outWhite = clamp(params.outputWhite, 0, 255);
  const outSpan = outWhite - outBlack;

  for (let i = 0; i < 256; i++) {
    const t = clamp((i - inBlack) * invSpan, 0, 1);
    const g = Math.pow(t, invGamma);
    lut[i] = Math.round(clamp(outBlack + g * outSpan, 0, 255));
  }
  return lut;
}

/**
 * Computes a normalized (0..1) 256-bin luminance histogram over non-transparent pixels.
 */
export function accumulateLuminanceHistogram(
  rgba: Uint8ClampedArray,
  bins: Uint32Array
): void {
  const len = rgba.length;
  for (let i = 0; i < len; i += 4) {
    if (rgba[i + 3] === 0) continue;
    const lum = (rgba[i] * 54 + rgba[i + 1] * 183 + rgba[i + 2] * 19) >> 8;
    bins[lum < 256 ? lum : 255]++;
  }
}

export function normalizeHistogramBins(bins: Uint32Array): number[] {
  let maxVal = 0;
  for (let i = 0; i < 256; i++) {
    if (bins[i] > maxVal) maxVal = bins[i];
  }
  const out = new Array<number>(256);
  if (maxVal <= 0) {
    out.fill(0);
    return out;
  }
  // Mild log-damped scaling so both sparse highlights and dense fills remain readable
  const denom = Math.log1p(maxVal);
  for (let i = 0; i < 256; i++) {
    out[i] = Math.log1p(bins[i]) / denom;
  }
  return out;
}

/**
 * In-place HSL adjustment on RGBA pixel buffer (preserves alpha exactly).
 */
export function applyHslToRgba(
  data: Uint8ClampedArray,
  params: HslAdjustmentParams
): void {
  const hueShift = ((params.hue % 360) + 360) % 360;
  const satShift = clamp(params.saturation / 100, -1, 1);
  const litShift = clamp(params.lightness / 100, -1, 1);
  if (
    Math.abs(params.hue) < 1e-4 &&
    Math.abs(satShift) < 1e-4 &&
    Math.abs(litShift) < 1e-4
  ) {
    return;
  }

  const hueShiftNorm = hueShift / 360;
  const len = data.length;

  for (let i = 0; i < len; i += 4) {
    if (data[i + 3] === 0) continue;

    const r = data[i] / 255;
    const g = data[i + 1] / 255;
    const b = data[i + 2] / 255;

    const max = r > g ? (r > b ? r : b) : g > b ? g : b;
    const min = r < g ? (r < b ? r : b) : g < b ? g : b;
    const delta = max - min;
    let l = (max + min) * 0.5;
    let h = 0;
    let s = 0;

    if (delta > 1e-6) {
      s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
      if (max === r) {
        h = (g - b) / delta + (g < b ? 6 : 0);
      } else if (max === g) {
        h = (b - r) / delta + 2;
      } else {
        h = (r - g) / delta + 4;
      }
      h /= 6;
    }

    // Apply hue shift
    h = (h + hueShiftNorm) % 1;
    if (h < 0) h += 1;

    // Apply saturation shift smoothly without clipping mid-tones abruptly
    if (satShift >= 0) {
      s = s + (1 - s) * satShift;
    } else {
      s = s * (1 + satShift);
    }
    s = clamp(s, 0, 1);

    // Apply lightness shift
    if (litShift >= 0) {
      l = l + (1 - l) * litShift;
    } else {
      l = l * (1 + litShift);
    }
    l = clamp(l, 0, 1);

    // Convert back HSL -> RGB
    let outR: number;
    let outG: number;
    let outB: number;
    if (s <= 1e-6) {
      outR = l;
      outG = l;
      outB = l;
    } else {
      const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
      const p = 2 * l - q;
      outR = hue2rgb(p, q, h + 1 / 3);
      outG = hue2rgb(p, q, h);
      outB = hue2rgb(p, q, h - 1 / 3);
    }

    data[i] = Math.round(outR * 255);
    data[i + 1] = Math.round(outG * 255);
    data[i + 2] = Math.round(outB * 255);
  }
}

function hue2rgb(p: number, q: number, tIn: number): number {
  let t = tIn;
  if (t < 0) t += 1;
  if (t > 1) t -= 1;
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 1 / 2) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
}

/**
 * In-place Tone Curve adjustment via composed 256-entry LUTs (preserves alpha).
 */
export function applyToneCurveToRgba(
  data: Uint8ClampedArray,
  params: ToneCurveParams
): void {
  const rgbLut = buildToneCurveLut(params.curves.rgb);
  const rBase = buildToneCurveLut(params.curves.r);
  const gBase = buildToneCurveLut(params.curves.g);
  const bBase = buildToneCurveLut(params.curves.b);

  const rLut = new Uint8Array(256);
  const gLut = new Uint8Array(256);
  const bLut = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    rLut[i] = rBase[rgbLut[i]];
    gLut[i] = gBase[rgbLut[i]];
    bLut[i] = bBase[rgbLut[i]];
  }

  const len = data.length;
  for (let i = 0; i < len; i += 4) {
    if (data[i + 3] === 0) continue;
    data[i] = rLut[data[i]];
    data[i + 1] = gLut[data[i + 1]];
    data[i + 2] = bLut[data[i + 2]];
  }
}

/**
 * In-place Levels adjustment via 256-entry LUT (preserves alpha).
 */
export function applyLevelsToRgba(
  data: Uint8ClampedArray,
  params: LevelsParams
): void {
  const lut = buildLevelsLut(params);
  const len = data.length;
  for (let i = 0; i < len; i += 4) {
    if (data[i + 3] === 0) continue;
    data[i] = lut[data[i]];
    data[i + 1] = lut[data[i + 1]];
    data[i + 2] = lut[data[i + 2]];
  }
}

/**
 * In-place Line Art Extraction: turns white paper fully transparent and extracts
 * dark strokes with adjustable cutoff threshold and contrast curve.
 */
export function applyLineExtractToRgba(
  data: Uint8ClampedArray,
  params: LineExtractParams
): void {
  const threshold = clamp(params.threshold, 1, 255);
  const invThreshold = 1 / threshold;
  const contrast = clamp(params.contrast, 0.5, 4.0);
  const preserveColor = params.preserveColor;
  const len = data.length;

  for (let i = 0; i < len; i += 4) {
    const a = data[i + 3];
    if (a === 0) continue;

    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const aNorm = a / 255;

    // Composite luminance over white paper so semi-transparent gray lines extract cleanly
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const effLum = lum * aNorm + 255 * (1 - aNorm);

    if (effLum >= threshold) {
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
      data[i + 3] = 0;
      continue;
    }

    const t = clamp((threshold - effLum) * invThreshold, 0, 1);
    const ink = clamp(1 - Math.pow(1 - t, contrast), 0, 1);
    const outA = Math.round(ink * 255);

    if (outA <= 0) {
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
      data[i + 3] = 0;
      continue;
    }

    if (!preserveColor) {
      data[i] = 0;
      data[i + 1] = 0;
      data[i + 2] = 0;
    }
    data[i + 3] = outA;
  }
}

/**
 * Combined HSL + pre-composed Levels & ToneCurve LUT pass (combined[i] = toneLut[levelLut[i]]).
 */
export function applyCombinedColorAdjustmentToRgba(
  data: Uint8ClampedArray,
  params: ColorAdjustmentParams
): void {
  applyHslToRgba(data, params.hsl);

  const levelLut = buildLevelsLut(params.levels);
  const toneRgbLut = buildToneCurveLut(params.toneCurve.curves.rgb);
  const rBase = buildToneCurveLut(params.toneCurve.curves.r);
  const gBase = buildToneCurveLut(params.toneCurve.curves.g);
  const bBase = buildToneCurveLut(params.toneCurve.curves.b);

  const rLut = new Uint8Array(256);
  const gLut = new Uint8Array(256);
  const bLut = new Uint8Array(256);
  let isIdentity = true;
  for (let i = 0; i < 256; i++) {
    const master = toneRgbLut[levelLut[i]];
    const rOut = rBase[master];
    const gOut = gBase[master];
    const bOut = bBase[master];
    rLut[i] = rOut;
    gLut[i] = gOut;
    bLut[i] = bOut;
    if (rOut !== i || gOut !== i || bOut !== i) {
      isIdentity = false;
    }
  }
  if (isIdentity) return;

  const len = data.length;
  for (let i = 0; i < len; i += 4) {
    if (data[i + 3] === 0) continue;
    data[i] = rLut[data[i]];
    data[i + 1] = gLut[data[i + 1]];
    data[i + 2] = bLut[data[i + 2]];
  }
}

/**
 * Applies any point-wise (non-spatial) adjustment directly onto an RGBA buffer.
 */
export function applyPointAdjustmentToRgba(
  data: Uint8ClampedArray,
  spec: LayerAdjustmentSpec
): void {
  switch (spec.type) {
    case 'hsl':
      applyHslToRgba(data, spec.params);
      return;
    case 'tone-curve':
      applyToneCurveToRgba(data, spec.params);
      return;
    case 'levels':
      applyLevelsToRgba(data, spec.params);
      return;
    case 'color-combined':
      applyCombinedColorAdjustmentToRgba(data, spec.params);
      return;
    case 'line-extract':
      applyLineExtractToRgba(data, spec.params);
      return;
    case 'gaussian-blur':
      return;
  }
}

/**
 * Exact O(W*H) premultiplied-alpha 3-pass separable Gaussian blur.
 * Works directly in Float32 premultiplied RGBA so transparent fringes NEVER darken.
 */
export function applyPremultipliedSeparableGaussianBlur(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  radiusPx: number
): void {
  const sigma = clamp(radiusPx, 0.25, 40) * 0.55;
  if (width <= 1 || height <= 1 || sigma < 0.15) return;

  // Compute 3 integer box radii approximating a Gaussian of std-dev `sigma` (Peter Kovesi formula)
  const wIdeal = Math.sqrt((12 * sigma * sigma) / 3 + 1);
  let wl = Math.floor(wIdeal);
  if (wl % 2 === 0) wl--;
  const wu = wl + 2;
  const mIdeal =
    (12 * sigma * sigma - 3 * wl * wl - 12 * wl - 9) / (-4 * wl - 4);
  const m = Math.round(mIdeal);
  const radii = [
    Math.max(1, ((0 < m ? wl : wu) - 1) >> 1),
    Math.max(1, ((1 < m ? wl : wu) - 1) >> 1),
    Math.max(1, ((2 < m ? wl : wu) - 1) >> 1),
  ];

  const count = width * height;
  const srcR = new Float32Array(count);
  const srcG = new Float32Array(count);
  const srcB = new Float32Array(count);
  const srcA = new Float32Array(count);

  const tmpR = new Float32Array(count);
  const tmpG = new Float32Array(count);
  const tmpB = new Float32Array(count);
  const tmpA = new Float32Array(count);

  // Convert straight RGBA -> premultiplied Float32
  for (let i = 0; i < count; i++) {
    const p = i * 4;
    const a = data[p + 3] / 255;
    srcA[i] = a;
    if (a > 0) {
      srcR[i] = data[p] * a;
      srcG[i] = data[p + 1] * a;
      srcB[i] = data[p + 2] * a;
    }
  }

  const boxBlurH = (
    inR: Float32Array,
    inG: Float32Array,
    inB: Float32Array,
    inA: Float32Array,
    outR: Float32Array,
    outG: Float32Array,
    outB: Float32Array,
    outA: Float32Array,
    r: number
  ) => {
    const inv = 1 / (r + r + 1);
    for (let y = 0; y < height; y++) {
      const row = y * width;
      const firstR = inR[row];
      const firstG = inG[row];
      const firstB = inB[row];
      const firstA = inA[row];
      const lastIdx = row + width - 1;
      const lastR = inR[lastIdx];
      const lastG = inG[lastIdx];
      const lastB = inB[lastIdx];
      const lastA = inA[lastIdx];

      let accR = (r + 1) * firstR;
      let accG = (r + 1) * firstG;
      let accB = (r + 1) * firstB;
      let accA = (r + 1) * firstA;

      for (let x = 0; x < r; x++) {
        const idx = row + (x < width ? x : width - 1);
        accR += inR[idx];
        accG += inG[idx];
        accB += inB[idx];
        accA += inA[idx];
      }

      for (let x = 0; x < width; x++) {
        const addX = x + r;
        const subX = x - r - 1;
        const addIdx = addX < width ? row + addX : lastIdx;
        const subIdx = subX >= 0 ? row + subX : row;
        accR += (addX < width ? inR[addIdx] : lastR) - (subX >= 0 ? inR[subIdx] : firstR);
        accG += (addX < width ? inG[addIdx] : lastG) - (subX >= 0 ? inG[subIdx] : firstG);
        accB += (addX < width ? inB[addIdx] : lastB) - (subX >= 0 ? inB[subIdx] : firstB);
        accA += (addX < width ? inA[addIdx] : lastA) - (subX >= 0 ? inA[subIdx] : firstA);

        const outIdx = row + x;
        outR[outIdx] = accR * inv;
        outG[outIdx] = accG * inv;
        outB[outIdx] = accB * inv;
        outA[outIdx] = accA * inv;
      }
    }
  };

  const boxBlurV = (
    inR: Float32Array,
    inG: Float32Array,
    inB: Float32Array,
    inA: Float32Array,
    outR: Float32Array,
    outG: Float32Array,
    outB: Float32Array,
    outA: Float32Array,
    r: number
  ) => {
    const inv = 1 / (r + r + 1);
    const lastRowBase = (height - 1) * width;
    for (let x = 0; x < width; x++) {
      const firstR = inR[x];
      const firstG = inG[x];
      const firstB = inB[x];
      const firstA = inA[x];
      const lastIdx = lastRowBase + x;
      const lastR = inR[lastIdx];
      const lastG = inG[lastIdx];
      const lastB = inB[lastIdx];
      const lastA = inA[lastIdx];

      let accR = (r + 1) * firstR;
      let accG = (r + 1) * firstG;
      let accB = (r + 1) * firstB;
      let accA = (r + 1) * firstA;

      for (let y = 0; y < r; y++) {
        const idx = (y < height ? y : height - 1) * width + x;
        accR += inR[idx];
        accG += inG[idx];
        accB += inB[idx];
        accA += inA[idx];
      }

      for (let y = 0; y < height; y++) {
        const addY = y + r;
        const subY = y - r - 1;
        accR +=
          (addY < height ? inR[addY * width + x] : lastR) -
          (subY >= 0 ? inR[subY * width + x] : firstR);
        accG +=
          (addY < height ? inG[addY * width + x] : lastG) -
          (subY >= 0 ? inG[subY * width + x] : firstG);
        accB +=
          (addY < height ? inB[addY * width + x] : lastB) -
          (subY >= 0 ? inB[subY * width + x] : firstB);
        accA +=
          (addY < height ? inA[addY * width + x] : lastA) -
          (subY >= 0 ? inA[subY * width + x] : firstA);

        const outIdx = y * width + x;
        outR[outIdx] = accR * inv;
        outG[outIdx] = accG * inv;
        outB[outIdx] = accB * inv;
        outA[outIdx] = accA * inv;
      }
    }
  };

  for (let pass = 0; pass < 3; pass++) {
    const r = radii[pass];
    boxBlurH(srcR, srcG, srcB, srcA, tmpR, tmpG, tmpB, tmpA, r);
    boxBlurV(tmpR, tmpG, tmpB, tmpA, srcR, srcG, srcB, srcA, r);
  }

  // Unpremultiply back to straight RGBA
  for (let i = 0; i < count; i++) {
    const p = i * 4;
    const a = srcA[i];
    if (a <= 0.0015) {
      data[p] = 0;
      data[p + 1] = 0;
      data[p + 2] = 0;
      data[p + 3] = 0;
    } else {
      const invA = 1 / a;
      data[p] = Math.round(clamp(srcR[i] * invA, 0, 255));
      data[p + 1] = Math.round(clamp(srcG[i] * invA, 0, 255));
      data[p + 2] = Math.round(clamp(srcB[i] * invA, 0, 255));
      data[p + 3] = Math.round(clamp(a * 255, 0, 255));
    }
  }
}
