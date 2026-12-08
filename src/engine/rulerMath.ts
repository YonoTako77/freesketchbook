import {
  RulerInstance,
  RulerSettings,
  SymmetryCount,
  getActiveRulerInstance,
  isRulerEffectivelyVisible,
  normalizeSymmetryCount,
} from '../types/board';
import {Point2D} from './cameraMath';
import {StylusTiltInput} from './strokeDynamics';

export const SNAP_STEP_RAD = (15 * Math.PI) / 180;
export const RULER_PROXIMITY_SNAP_PX = 36;
export const PERSPECTIVE_EL_MAGNET_PX = 14;

export interface SymmetryTransform {
  kind: 'rotate' | 'reflect';
  center: Point2D;
  /** For 'rotate': rotation angle in radians. For 'reflect': reflection axis angle in radians. */
  angleRad: number;
}

export interface StraightLineEndpointResult {
  end: Point2D;
  angleRad: number;
  angleDeg: number;
  lengthWorld: number;
  snapped: boolean;
}

export interface StrokeGuideSession {
  mode:
    | 'none'
    | 'straight-realtime'
    | 'line'
    | 'parallel'
    | 'ellipse'
    | 'multi-directional';
  origin: Point2D;
  angleRad: number;
  angleSnap15: boolean;
  /** True once direction ray has been locked after movement threshold */
  directionLocked: boolean;
  /** Candidate bidirectional angles for multi-ruler parallel/perspective auto-lock */
  candidateAngles: number[];
  /** Ellipse guide params */
  ellipseRx: number;
  ellipseRy: number;
  ellipseLastTheta: number | null;
}

export interface PerspectiveELInfo {
  rulerId: string;
  origin: Point2D;
  angleRad: number;
  perpAngleRad: number;
  hasDualVP: boolean;
  midpoint: Point2D | null;
}

export interface ELMagnetResult {
  point: Point2D;
  snappedKind: 'none' | 'intersection' | 'el' | 'center-perp';
  snapLineOrigin?: Point2D;
  snapLineAngleRad?: number;
}

export function snapAngleRad(
  angleRad: number,
  stepRad = SNAP_STEP_RAD
): number {
  return Math.round(angleRad / stepRad) * stepRad;
}

export function normalizeAngleDeg(angleRad: number): number {
  const deg = ((angleRad * 180) / Math.PI) % 360;
  return deg < 0 ? deg + 360 : deg;
}

export function projectPointOntoLine(
  point: Point2D,
  origin: Point2D,
  angleRad: number
): Point2D {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  const t = dx * cos + dy * sin;
  return {
    x: origin.x + t * cos,
    y: origin.y + t * sin,
  };
}

export function distancePointToLine(
  point: Point2D,
  origin: Point2D,
  angleRad: number
): number {
  const cos = Math.cos(angleRad);
  const sin = Math.sin(angleRad);
  const dx = point.x - origin.x;
  const dy = point.y - origin.y;
  return Math.abs(-dx * sin + dy * cos);
}

export function intersectTwoLines(
  p1: Point2D,
  a1: number,
  p2: Point2D,
  a2: number
): Point2D | null {
  const d1x = Math.cos(a1);
  const d1y = Math.sin(a1);
  const d2x = Math.cos(a2);
  const d2y = Math.sin(a2);
  const det = d1x * d2y - d1y * d2x;
  if (Math.abs(det) < 1e-4) return null;
  const rx = p2.x - p1.x;
  const ry = p2.y - p1.y;
  const t = (rx * d2y - ry * d2x) / det;
  return {
    x: p1.x + t * d1x,
    y: p1.y + t * d1y,
  };
}

/**
 * Locks a drag delta along either `axisAngleRad` (e.g. EL parallel / horizontal)
 * or `axisAngleRad + PI/2` (e.g. EL perpendicular / vertical), whichever is larger.
 */
export function constrainDragWithShift(
  startWorld: Point2D,
  currentWorld: Point2D,
  axisAngleRad = 0
): Point2D {
  const dx = currentWorld.x - startWorld.x;
  const dy = currentWorld.y - startWorld.y;
  const cos = Math.cos(axisAngleRad);
  const sin = Math.sin(axisAngleRad);
  const along = dx * cos + dy * sin;
  const across = -dx * sin + dy * cos;
  if (Math.abs(along) >= Math.abs(across)) {
    return {
      x: startWorld.x + along * cos,
      y: startWorld.y + along * sin,
    };
  }
  return {
    x: startWorld.x - across * sin,
    y: startWorld.y + across * cos,
  };
}

export function getPerspectiveELInfo(r: RulerInstance): PerspectiveELInfo {
  const hasDualVP =
    typeof r.vp2X === 'number' &&
    Number.isFinite(r.vp2X) &&
    typeof r.vp2Y === 'number' &&
    Number.isFinite(r.vp2Y);
  if (hasDualVP) {
    const dx = r.vp2X! - r.vp1X;
    const dy = r.vp2Y! - r.vp1Y;
    const angleRad =
      Math.hypot(dx, dy) > 1e-3 ? Math.atan2(dy, dx) : r.angleRad;
    const midpoint = {
      x: (r.vp1X + r.vp2X!) * 0.5,
      y: (r.vp1Y + r.vp2Y!) * 0.5,
    };
    return {
      rulerId: r.id,
      origin: midpoint,
      angleRad,
      perpAngleRad: angleRad + Math.PI * 0.5,
      hasDualVP: true,
      midpoint,
    };
  }
  return {
    rulerId: r.id,
    origin: {x: r.vp1X, y: r.vp1Y},
    angleRad: r.angleRad,
    perpAngleRad: r.angleRad + Math.PI * 0.5,
    hasDualVP: false,
    midpoint: null,
  };
}

export interface PerspectiveCenterPerpGuide {
  midpoint: Point2D;
  angleRad: number;
  perpAngleRad: number;
  sourceIds: string[];
}

/**
 * Collects center-perpendicular lines (through midpoint of 2 horizontal VPs,
 * perpendicular to their EL) from both dual-VP rulers and pairs of single-VP
 * perspective rulers sharing an EL.
 */
export function collectPerspectiveCenterPerpGuides(
  allRulers: readonly RulerInstance[],
  excludeRulerId?: string
): PerspectiveCenterPerpGuide[] {
  const guides: PerspectiveCenterPerpGuide[] = [];
  const visiblePersp = allRulers.filter(
    (r) =>
      !r.isFolder &&
      r.type === 4 &&
      r.id !== excludeRulerId &&
      isRulerEffectivelyVisible(r, allRulers)
  );

  const singleVPs: Array<{r: RulerInstance; el: PerspectiveELInfo}> = [];
  for (const r of visiblePersp) {
    const el = getPerspectiveELInfo(r);
    if (el.hasDualVP && el.midpoint) {
      guides.push({
        midpoint: el.midpoint,
        angleRad: el.angleRad,
        perpAngleRad: el.perpAngleRad,
        sourceIds: [r.id],
      });
    } else {
      singleVPs.push({r, el});
    }
  }

  // Pair up single-VP rulers that lie on the same EL
  for (let i = 0; i < singleVPs.length; i++) {
    for (let j = i + 1; j < singleVPs.length; j++) {
      const a = singleVPs[i];
      const b = singleVPs[j];
      const distBetween = Math.hypot(
        b.r.vp1X - a.r.vp1X,
        b.r.vp1Y - a.r.vp1Y
      );
      if (distBetween < 24) continue;
      const dToEl = distancePointToLine(
        {x: b.r.vp1X, y: b.r.vp1Y},
        a.el.origin,
        a.el.angleRad
      );
      if (dToEl <= 16) {
        const elAngle = Math.atan2(b.r.vp1Y - a.r.vp1Y, b.r.vp1X - a.r.vp1X);
        guides.push({
          midpoint: {
            x: (a.r.vp1X + b.r.vp1X) * 0.5,
            y: (a.r.vp1Y + b.r.vp1Y) * 0.5,
          },
          angleRad: elAngle,
          perpAngleRad: elAngle + Math.PI * 0.5,
          sourceIds: [a.r.id, b.r.id],
        });
      }
    }
  }
  return guides;
}

/**
 * Magnet-snaps a dragged vanishing point to:
 * 1) Intersections between EL lines and EL center-perpendicular lines (highest priority)
 * 2) Other perspective rulers' EL lines
 * 3) Center perpendicular lines (midpoint of L/R vanishing points, perpendicular to EL)
 * Within `thresholdScreenPx` (default 14px).
 */
export function snapPointToPerspectiveELMagnet(
  rawWorld: Point2D,
  allRulers: readonly RulerInstance[],
  excludeRulerId: string,
  zoom: number,
  thresholdScreenPx = PERSPECTIVE_EL_MAGNET_PX
): ELMagnetResult {
  const safeZoom = Math.max(0.06, zoom);
  const maxWorldDist = thresholdScreenPx / safeZoom;

  const otherPersp = allRulers.filter(
    (r) =>
      !r.isFolder &&
      r.type === 4 &&
      r.id !== excludeRulerId &&
      isRulerEffectivelyVisible(r, allRulers)
  );
  if (otherPersp.length === 0) {
    return {point: rawWorld, snappedKind: 'none'};
  }

  const elLines: Array<{origin: Point2D; angleRad: number}> = otherPersp.map(
    (r) => {
      const info = getPerspectiveELInfo(r);
      return {origin: info.origin, angleRad: info.angleRad};
    }
  );
  const perpGuides = collectPerspectiveCenterPerpGuides(
    allRulers,
    excludeRulerId
  );
  const perpLines: Array<{origin: Point2D; angleRad: number}> = perpGuides.map(
    (g) => ({origin: g.midpoint, angleRad: g.perpAngleRad})
  );

  // 1. Check intersections (EL x Perp, EL x EL) first
  let bestInter: {pt: Point2D; dist: number} | null = null;
  for (const el of elLines) {
    for (const pl of perpLines) {
      const inter = intersectTwoLines(
        el.origin,
        el.angleRad,
        pl.origin,
        pl.angleRad
      );
      if (!inter) continue;
      const d = Math.hypot(rawWorld.x - inter.x, rawWorld.y - inter.y);
      if (d <= maxWorldDist && (!bestInter || d < bestInter.dist)) {
        bestInter = {pt: inter, dist: d};
      }
    }
  }
  for (let i = 0; i < elLines.length; i++) {
    for (let j = i + 1; j < elLines.length; j++) {
      const inter = intersectTwoLines(
        elLines[i].origin,
        elLines[i].angleRad,
        elLines[j].origin,
        elLines[j].angleRad
      );
      if (!inter) continue;
      const d = Math.hypot(rawWorld.x - inter.x, rawWorld.y - inter.y);
      if (d <= maxWorldDist && (!bestInter || d < bestInter.dist)) {
        bestInter = {pt: inter, dist: d};
      }
    }
  }
  if (bestInter) {
    return {
      point: bestInter.pt,
      snappedKind: 'intersection',
    };
  }

  // 2. Check EL lines & Center Perpendicular lines
  let bestLine: {
    pt: Point2D;
    dist: number;
    kind: 'el' | 'center-perp';
    origin: Point2D;
    angleRad: number;
  } | null = null;

  for (const el of elLines) {
    const d = distancePointToLine(rawWorld, el.origin, el.angleRad);
    if (d <= maxWorldDist && (!bestLine || d < bestLine.dist)) {
      bestLine = {
        pt: projectPointOntoLine(rawWorld, el.origin, el.angleRad),
        dist: d,
        kind: 'el',
        origin: el.origin,
        angleRad: el.angleRad,
      };
    }
  }

  for (const pl of perpLines) {
    const d = distancePointToLine(rawWorld, pl.origin, pl.angleRad);
    if (d <= maxWorldDist && (!bestLine || d < bestLine.dist)) {
      bestLine = {
        pt: projectPointOntoLine(rawWorld, pl.origin, pl.angleRad),
        dist: d,
        kind: 'center-perp',
        origin: pl.origin,
        angleRad: pl.angleRad,
      };
    }
  }

  if (bestLine) {
    return {
      point: bestLine.pt,
      snappedKind: bestLine.kind,
      snapLineOrigin: bestLine.origin,
      snapLineAngleRad: bestLine.angleRad,
    };
  }

  return {point: rawWorld, snappedKind: 'none'};
}

/**
 * Computes initial position for a newly created perspective ruler:
 * if an existing visible perspective ruler exists, places the new VP directly
 * on that existing perspective ruler's EL line (offset from existing VPs).
 */
export function computeNewPerspectivePlacement(
  existingRulers: readonly RulerInstance[],
  fallbackCenter: Point2D,
  offsetWorld = 320
): {
  centerX: number;
  centerY: number;
  angleRad: number;
  vp1X: number;
  vp1Y: number;
} {
  const existingPersp = existingRulers.filter(
    (r) => !r.isFolder && r.type === 4 && isRulerEffectivelyVisible(r, existingRulers)
  );
  if (existingPersp.length === 0) {
    return {
      centerX: fallbackCenter.x,
      centerY: fallbackCenter.y,
      angleRad: 0,
      vp1X: fallbackCenter.x,
      vp1Y: fallbackCenter.y,
    };
  }

  const refEl = getPerspectiveELInfo(existingPersp[0]);
  const cos = Math.cos(refEl.angleRad);
  const sin = Math.sin(refEl.angleRad);
  // Project fallbackCenter onto existing EL
  const baseOnEl = projectPointOntoLine(
    fallbackCenter,
    refEl.origin,
    refEl.angleRad
  );

  // Pick a clear position along EL (try +offset, -offset, +2*offset, baseOnEl)
  const existingVPs: Point2D[] = [];
  for (const r of existingPersp) {
    existingVPs.push({x: r.vp1X, y: r.vp1Y});
    if (typeof r.vp2X === 'number' && typeof r.vp2Y === 'number') {
      existingVPs.push({x: r.vp2X, y: r.vp2Y});
    }
  }
  const candidates: Point2D[] = [
    {x: baseOnEl.x + cos * offsetWorld, y: baseOnEl.y + sin * offsetWorld},
    {x: baseOnEl.x - cos * offsetWorld, y: baseOnEl.y - sin * offsetWorld},
    {x: baseOnEl.x, y: baseOnEl.y},
    {
      x: baseOnEl.x + cos * offsetWorld * 1.8,
      y: baseOnEl.y + sin * offsetWorld * 1.8,
    },
  ];
  let best = candidates[0];
  let bestMinDist = -1;
  for (const cand of candidates) {
    let minDist = Infinity;
    for (const vp of existingVPs) {
      const d = Math.hypot(cand.x - vp.x, cand.y - vp.y);
      if (d < minDist) minDist = d;
    }
    if (minDist > bestMinDist) {
      bestMinDist = minDist;
      best = cand;
    }
  }

  return {
    centerX: best.x,
    centerY: best.y,
    angleRad: refEl.angleRad,
    vp1X: best.x,
    vp1Y: best.y,
  };
}

export function computeStraightLineEndpoint(
  start: Point2D,
  current: Point2D,
  angleSnap15: boolean
): StraightLineEndpointResult {
  const dx = current.x - start.x;
  const dy = current.y - start.y;
  const rawDist = Math.hypot(dx, dy);
  if (rawDist < 1e-4) {
    return {
      end: {...start},
      angleRad: 0,
      angleDeg: 0,
      lengthWorld: 0,
      snapped: false,
    };
  }
  const rawAngle = Math.atan2(dy, dx);
  const angleRad = angleSnap15 ? snapAngleRad(rawAngle) : rawAngle;
  const projLen = angleSnap15
    ? Math.max(0, dx * Math.cos(angleRad) + dy * Math.sin(angleRad))
    : rawDist;
  return {
    end: {
      x: start.x + Math.cos(angleRad) * projLen,
      y: start.y + Math.sin(angleRad) * projLen,
    },
    angleRad,
    angleDeg: normalizeAngleDeg(angleRad),
    lengthWorld: projLen,
    snapped: angleSnap15,
  };
}

export function evaluateEllipsePoint(
  center: Point2D,
  rx: number,
  ry: number,
  angleRad: number,
  theta: number
): Point2D {
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);
  const lx = rx * Math.cos(theta);
  const ly = ry * Math.sin(theta);
  return {
    x: center.x + lx * cosA - ly * sinA,
    y: center.y + lx * sinA + ly * cosA,
  };
}

export function projectPointOntoEllipse(
  point: Point2D,
  center: Point2D,
  rx: number,
  ry: number,
  angleRad: number
): {point: Point2D; theta: number} {
  const safeRx = Math.max(4, rx);
  const safeRy = Math.max(4, ry);
  const cosA = Math.cos(angleRad);
  const sinA = Math.sin(angleRad);
  const dx = point.x - center.x;
  const dy = point.y - center.y;
  const lx = dx * cosA + dy * sinA;
  const ly = -dx * sinA + dy * cosA;
  const theta = Math.atan2(ly / safeRy, lx / safeRx);
  return {
    point: evaluateEllipsePoint(center, safeRx, safeRy, angleRad, theta),
    theta,
  };
}

export function sampleEllipseArcPoints(
  center: Point2D,
  rx: number,
  ry: number,
  angleRad: number,
  fromTheta: number,
  toTheta: number,
  maxStepWorld: number
): Point2D[] {
  let delta = toTheta - fromTheta;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  const approxArcLen = Math.abs(delta) * Math.max(rx, ry, 4);
  const safeStep = Math.max(2, maxStepWorld);
  const steps = Math.max(1, Math.min(48, Math.ceil(approxArcLen / safeStep)));
  const out: Point2D[] = [];
  for (let i = 1; i <= steps; i++) {
    const theta = fromTheta + (delta * i) / steps;
    out.push(evaluateEllipsePoint(center, rx, ry, angleRad, theta));
  }
  return out;
}

/**
 * Generates the secondary symmetry transforms (excluding the identity primary stroke)
 * for a symmetry ruler centered at `center` with primary axis `angleRad`.
 */
export function computeSymmetryTransforms(
  center: Point2D,
  angleRad: number,
  count: SymmetryCount,
  mirror: boolean
): SymmetryTransform[] {
  const transforms: SymmetryTransform[] = [];
  if (count === 2) {
    transforms.push({
      kind: 'reflect',
      center: {...center},
      angleRad,
    });
    return transforms;
  }

  for (let k = 1; k < count; k++) {
    transforms.push({
      kind: 'rotate',
      center: {...center},
      angleRad: (k * Math.PI * 2) / count,
    });
  }

  if (mirror) {
    for (let k = 0; k < count; k++) {
      transforms.push({
        kind: 'reflect',
        center: {...center},
        angleRad: angleRad + (k * Math.PI) / count,
      });
    }
  }

  return transforms;
}

export function applySymmetryToPoint(
  point: Point2D,
  transform: SymmetryTransform
): Point2D {
  const dx = point.x - transform.center.x;
  const dy = point.y - transform.center.y;
  if (transform.kind === 'rotate') {
    const c = Math.cos(transform.angleRad);
    const s = Math.sin(transform.angleRad);
    return {
      x: transform.center.x + dx * c - dy * s,
      y: transform.center.y + dx * s + dy * c,
    };
  }
  const twoA = transform.angleRad * 2;
  const c2 = Math.cos(twoA);
  const s2 = Math.sin(twoA);
  return {
    x: transform.center.x + dx * c2 + dy * s2,
    y: transform.center.y + dx * s2 - dy * c2,
  };
}

export function applySymmetryToTilt(
  tilt: StylusTiltInput,
  transform: SymmetryTransform
): StylusTiltInput {
  if (!tilt.hasTilt) return tilt;
  const nextAzimuth =
    transform.kind === 'rotate'
      ? tilt.azimuthRad + transform.angleRad
      : transform.angleRad * 2 - tilt.azimuthRad;
  return {
    ...tilt,
    azimuthRad: nextAzimuth,
  };
}

export function getEffectiveSnapRulers(
  ruler: RulerSettings
): RulerInstance[] {
  if (!ruler.enabled) return [];
  if (ruler.rulers.length === 0) return [];
  if (ruler.snapActiveRulerOnly) {
    const active = getActiveRulerInstance(ruler);
    if (active && isRulerEffectivelyVisible(active, ruler.rulers)) {
      return [active];
    }
    return [];
  }
  return ruler.rulers.filter(
    (r) => !r.isFolder && isRulerEffectivelyVisible(r, ruler.rulers)
  );
}

export function getActiveSymmetryTransforms(
  ruler: RulerSettings
): SymmetryTransform[] {
  if (!ruler.enabled) return [];
  const candidates = getEffectiveSnapRulers(ruler);
  const active = getActiveRulerInstance(ruler);
  // Prefer active ruler if it is a visible symmetry ruler; otherwise pick first visible symmetry ruler
  const symRuler =
    active && active.type === 3 && candidates.some((c) => c.id === active.id)
      ? active
      : candidates.find((c) => c.type === 3) ?? null;
  if (!symRuler) return [];
  return computeSymmetryTransforms(
    {x: symRuler.centerX, y: symRuler.centerY},
    symRuler.angleRad,
    normalizeSymmetryCount(symRuler.symmetryCount),
    symRuler.symmetryMirror
  );
}

function buildEllipseGuideFromInstance(
  startWorld: Point2D,
  r: RulerInstance
): {session: StrokeGuideSession; initialWorld: Point2D} {
  const center = {x: r.centerX, y: r.centerY};
  let rx = r.ellipseRx;
  let ry = r.ellipseLockCircle ? r.ellipseRx : r.ellipseRy;

  if (r.ellipseConcentric) {
    const cosA = Math.cos(r.angleRad);
    const sinA = Math.sin(r.angleRad);
    const dx = startWorld.x - center.x;
    const dy = startWorld.y - center.y;
    const lx = dx * cosA + dy * sinA;
    const ly = -dx * sinA + dy * cosA;
    const normR = Math.hypot(lx / Math.max(4, rx), ly / Math.max(4, ry));
    const scale = Math.max(0.08, normR);
    rx = Math.max(6, rx * scale);
    ry = Math.max(6, ry * scale);
  }

  const proj = projectPointOntoEllipse(startWorld, center, rx, ry, r.angleRad);
  return {
    session: {
      mode: 'ellipse',
      origin: center,
      angleRad: r.angleRad,
      angleSnap15: false,
      directionLocked: true,
      candidateAngles: [],
      ellipseRx: rx,
      ellipseRy: ry,
      ellipseLastTheta: proj.theta,
    },
    initialWorld: proj.point,
  };
}

/**
 * Initializes per-stroke geometric guide state on pointerdown using
 * Multi-Ruler Hybrid Auto-Snap:
 * 1) Hold-key straight-line realtime takes top priority.
 * 2) Line (0) and Ellipse (2) rulers within 36 screen px of startWorld win first
 *    (or immediately if a single Line/Ellipse ruler is the only geometric ruler).
 * 3) Otherwise, collect all directional rays from visible Parallel (1) and
 *    Perspective (4) rulers and auto-lock to the best-aligned angle as the stroke begins.
 */
export function createStrokeGuideSession(
  startWorld: Point2D,
  ruler: RulerSettings,
  straightLineRealtimeActive: boolean,
  zoom = 1
): {session: StrokeGuideSession; initialWorld: Point2D} {
  const emptySession: StrokeGuideSession = {
    mode: 'none',
    origin: {...startWorld},
    angleRad: 0,
    angleSnap15: false,
    directionLocked: false,
    candidateAngles: [],
    ellipseRx: 0,
    ellipseRy: 0,
    ellipseLastTheta: null,
  };

  if (straightLineRealtimeActive) {
    return {
      session: {
        ...emptySession,
        mode: 'straight-realtime',
        angleSnap15: ruler.straightLineAngleSnap15,
      },
      initialWorld: {...startWorld},
    };
  }

  if (!ruler.enabled) {
    return {session: emptySession, initialWorld: {...startWorld}};
  }

  const geometricCandidates = getEffectiveSnapRulers(ruler).filter(
    (r) => r.type !== 3
  );
  if (geometricCandidates.length === 0) {
    return {session: emptySession, initialWorld: {...startWorld}};
  }

  const safeZoom = Math.max(0.06, zoom);
  const lineOrEllipse = geometricCandidates.filter(
    (r) => r.type === 0 || r.type === 2
  );
  const directional = geometricCandidates.filter(
    (r) => r.type === 1 || r.type === 4
  );

  // Single-ruler fast path when only one Line or Ellipse ruler is active
  if (geometricCandidates.length === 1 && lineOrEllipse.length === 1) {
    const sole = lineOrEllipse[0];
    if (sole.type === 0) {
      const origin = {x: sole.centerX, y: sole.centerY};
      return {
        session: {
          ...emptySession,
          mode: 'line',
          origin,
          angleRad: sole.angleRad,
          directionLocked: true,
        },
        initialWorld: projectPointOntoLine(startWorld, origin, sole.angleRad),
      };
    }
    return buildEllipseGuideFromInstance(startWorld, sole);
  }

  // Hybrid Step 1: Nearest Line or Ellipse within 36 screen px
  let closestLocal: {r: RulerInstance; screenDist: number} | null = null;
  for (const r of lineOrEllipse) {
    let worldDist = Infinity;
    if (r.type === 0) {
      worldDist = distancePointToLine(
        startWorld,
        {x: r.centerX, y: r.centerY},
        r.angleRad
      );
    } else if (r.type === 2) {
      const rx = r.ellipseRx;
      const ry = r.ellipseLockCircle ? r.ellipseRx : r.ellipseRy;
      const proj = projectPointOntoEllipse(
        startWorld,
        {x: r.centerX, y: r.centerY},
        rx,
        ry,
        r.angleRad
      );
      worldDist = Math.hypot(
        startWorld.x - proj.point.x,
        startWorld.y - proj.point.y
      );
    }
    const screenDist = worldDist * safeZoom;
    if (
      screenDist <= RULER_PROXIMITY_SNAP_PX &&
      (!closestLocal || screenDist < closestLocal.screenDist)
    ) {
      closestLocal = {r, screenDist};
    }
  }

  if (closestLocal) {
    const r = closestLocal.r;
    if (r.type === 0) {
      const origin = {x: r.centerX, y: r.centerY};
      return {
        session: {
          ...emptySession,
          mode: 'line',
          origin,
          angleRad: r.angleRad,
          directionLocked: true,
        },
        initialWorld: projectPointOntoLine(startWorld, origin, r.angleRad),
      };
    }
    return buildEllipseGuideFromInstance(startWorld, r);
  }

  // Hybrid Step 2: Parallel & Perspective directional rays
  const candidateAngles: number[] = [];
  for (const r of directional) {
    if (r.type === 1) {
      candidateAngles.push(r.angleRad);
    } else if (r.type === 4) {
      const d1x = r.vp1X - startWorld.x;
      const d1y = r.vp1Y - startWorld.y;
      if (Math.hypot(d1x, d1y) > 2) {
        candidateAngles.push(Math.atan2(d1y, d1x));
      }
      if (
        typeof r.vp2X === 'number' &&
        Number.isFinite(r.vp2X) &&
        typeof r.vp2Y === 'number' &&
        Number.isFinite(r.vp2Y)
      ) {
        const d2x = r.vp2X - startWorld.x;
        const d2y = r.vp2Y - startWorld.y;
        if (Math.hypot(d2x, d2y) > 2) {
          candidateAngles.push(Math.atan2(d2y, d2x));
        }
      }
    }
  }

  if (candidateAngles.length === 1) {
    return {
      session: {
        ...emptySession,
        mode: 'parallel',
        origin: {...startWorld},
        angleRad: candidateAngles[0],
        directionLocked: true,
      },
      initialWorld: {...startWorld},
    };
  }

  if (candidateAngles.length >= 2) {
    return {
      session: {
        ...emptySession,
        mode: 'multi-directional',
        origin: {...startWorld},
        directionLocked: false,
        candidateAngles,
      },
      initialWorld: {...startWorld},
    };
  }

  // Fallback if only concentric ellipse exists outside 36px
  const concentricEllipse = lineOrEllipse.find(
    (r) => r.type === 2 && r.ellipseConcentric
  );
  if (concentricEllipse) {
    return buildEllipseGuideFromInstance(startWorld, concentricEllipse);
  }

  return {session: emptySession, initialWorld: {...startWorld}};
}

/**
 * Constrains an incoming raw world sample using the active StrokeGuideSession.
 */
export function constrainStrokePoint(
  session: StrokeGuideSession,
  rawWorld: Point2D,
  zoom: number,
  brushSizeWorld: number
): Point2D[] {
  if (session.mode === 'none') {
    return [rawWorld];
  }

  if (session.mode === 'line' || session.mode === 'parallel') {
    return [projectPointOntoLine(rawWorld, session.origin, session.angleRad)];
  }

  if (session.mode === 'multi-directional') {
    if (!session.directionLocked) {
      const dx = rawWorld.x - session.origin.x;
      const dy = rawWorld.y - session.origin.y;
      const screenDist = Math.hypot(dx, dy) * Math.max(0.1, zoom);
      if (screenDist < 5) {
        return [];
      }
      const strokeAngle = Math.atan2(dy, dx);
      let bestAngle = session.candidateAngles[0] ?? strokeAngle;
      let bestAlignment = -1;
      for (const cand of session.candidateAngles) {
        const align = Math.abs(Math.cos(cand - strokeAngle));
        if (align > bestAlignment) {
          bestAlignment = align;
          bestAngle = cand;
        }
      }
      session.angleRad = bestAngle;
      session.directionLocked = true;
    }
    return [projectPointOntoLine(rawWorld, session.origin, session.angleRad)];
  }

  if (session.mode === 'straight-realtime') {
    if (!session.directionLocked) {
      const dx = rawWorld.x - session.origin.x;
      const dy = rawWorld.y - session.origin.y;
      const screenDist = Math.hypot(dx, dy) * Math.max(0.1, zoom);
      if (screenDist < 6) {
        return [];
      }
      const rawAngle = Math.atan2(dy, dx);
      session.angleRad = session.angleSnap15
        ? snapAngleRad(rawAngle)
        : rawAngle;
      session.directionLocked = true;
    }
    return [projectPointOntoLine(rawWorld, session.origin, session.angleRad)];
  }

  // Ellipse mode with smooth arc interpolation
  const proj = projectPointOntoEllipse(
    rawWorld,
    session.origin,
    session.ellipseRx,
    session.ellipseRy,
    session.angleRad
  );
  const prevTheta = session.ellipseLastTheta;
  session.ellipseLastTheta = proj.theta;
  if (prevTheta === null) {
    return [proj.point];
  }
  const maxStep = Math.max(3, Math.min(18, brushSizeWorld * 0.65));
  return sampleEllipseArcPoints(
    session.origin,
    session.ellipseRx,
    session.ellipseRy,
    session.angleRad,
    prevTheta,
    proj.theta,
    maxStep
  );
}
