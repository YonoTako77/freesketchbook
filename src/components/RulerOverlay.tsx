import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  CameraState,
  RulerInstance,
  RulerSettings,
  getActiveRulerInstance,
  isRulerEffectivelyLocked,
  isRulerEffectivelyVisible,
  normalizeSymmetryCount,
  syncRulerSettingsFromActive,
} from '../types/board';
import {
  Point2D,
  clamp,
  screenToWorld,
  worldToScreen,
} from '../engine/cameraMath';
import {
  ELMagnetResult,
  applySymmetryToPoint,
  collectPerspectiveCenterPerpGuides,
  constrainDragWithShift,
  getActiveSymmetryTransforms,
  getPerspectiveELInfo,
  normalizeAngleDeg,
  snapAngleRad,
  snapPointToPerspectiveELMagnet,
} from '../engine/rulerMath';

export interface StraightLinePreviewState {
  startWorld: Point2D;
  endWorld: Point2D;
  angleDeg: number;
  lengthWorld: number;
  snapped: boolean;
}

interface RulerOverlayProps {
  ruler: RulerSettings;
  camera: CameraState;
  vw: number;
  vh: number;
  isActivelyDrawing: boolean;
  straightPreview: StraightLinePreviewState | null;
  onChangeRuler: (updater: (prev: RulerSettings) => RulerSettings) => void;
}

type HandleDragKind =
  | 'move'
  | 'rotate-pos'
  | 'rotate-neg'
  | 'ellipse-rx'
  | 'ellipse-ry'
  | 'ellipse-rotate'
  | 'persp-vp1'
  | 'persp-vp2'
  | 'persp-move'
  | 'persp-el-rotate';

interface ActiveHandleDrag {
  rulerId: string;
  kind: HandleDragKind;
  pointerId: number;
  startWorld: Point2D;
  initialCenterX: number;
  initialCenterY: number;
  initialAngleRad: number;
  initialRx: number;
  initialRy: number;
  initialVp1X: number;
  initialVp1Y: number;
  initialVp2X?: number;
  initialVp2Y?: number;
  initialElAngleRad: number;
}

function chooseTickStepWorld(zoom: number): number {
  const targetWorld = 16 / Math.max(0.08, zoom);
  const candidates = [2, 5, 10, 20, 25, 50, 100, 200, 500, 1000];
  for (const step of candidates) {
    if (step >= targetWorld) return step;
  }
  return 1000;
}

export const RulerOverlay: React.FC<RulerOverlayProps> = ({
  ruler,
  camera,
  vw,
  vh,
  isActivelyDrawing,
  straightPreview,
  onChangeRuler,
}) => {
  const [activeDragKind, setActiveDragKind] = useState<HandleDragKind | null>(
    null
  );
  const [magnetFeedback, setMagnetFeedback] = useState<ELMagnetResult | null>(
    null
  );
  const dragRef = useRef<ActiveHandleDrag | null>(null);
  const rulerRef = useRef(ruler);
  rulerRef.current = ruler;
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const viewportRef = useRef({vw, vh});
  viewportRef.current = {vw, vh};

  useEffect(() => {
    if (!activeDragKind) {
      setMagnetFeedback(null);
      return;
    }

    const patchInstance = (
      rulerId: string,
      patchFn: (item: RulerInstance) => RulerInstance
    ) => {
      onChangeRuler((prev) => {
        const nextRulers = prev.rulers.map((item) =>
          item.id === rulerId ? patchFn(item) : item
        );
        return syncRulerSettingsFromActive({
          ...prev,
          rulers: nextRulers,
        });
      });
    };

    const handlePointerMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || e.pointerId !== drag.pointerId) return;
      e.preventDefault();

      const cam = cameraRef.current;
      const vp = viewportRef.current;
      const worldPt = screenToWorld(e.clientX, e.clientY, vp.vw, vp.vh, cam);
      const currentRuler = rulerRef.current;

      if (drag.kind === 'move') {
        const targetPt = e.shiftKey
          ? constrainDragWithShift(drag.startWorld, worldPt, 0)
          : worldPt;
        const dx = targetPt.x - drag.startWorld.x;
        const dy = targetPt.y - drag.startWorld.y;
        setMagnetFeedback(null);
        patchInstance(drag.rulerId, (item) => ({
          ...item,
          centerX: drag.initialCenterX + dx,
          centerY: drag.initialCenterY + dy,
        }));
        return;
      }

      if (drag.kind === 'persp-move') {
        const targetPt = e.shiftKey
          ? constrainDragWithShift(
              drag.startWorld,
              worldPt,
              drag.initialElAngleRad
            )
          : worldPt;
        const dx = targetPt.x - drag.startWorld.x;
        const dy = targetPt.y - drag.startWorld.y;
        setMagnetFeedback(null);
        patchInstance(drag.rulerId, (item) => ({
          ...item,
          centerX: drag.initialCenterX + dx,
          centerY: drag.initialCenterY + dy,
          vp1X: drag.initialVp1X + dx,
          vp1Y: drag.initialVp1Y + dy,
          ...(drag.initialVp2X !== undefined && drag.initialVp2Y !== undefined
            ? {
                vp2X: drag.initialVp2X + dx,
                vp2Y: drag.initialVp2Y + dy,
              }
            : {}),
        }));
        return;
      }

      if (drag.kind === 'persp-vp1' || drag.kind === 'persp-vp2') {
        const originPt: Point2D =
          drag.kind === 'persp-vp1'
            ? {x: drag.initialVp1X, y: drag.initialVp1Y}
            : {x: drag.initialVp2X ?? drag.initialVp1X, y: drag.initialVp2Y ?? drag.initialVp1Y};
        const rawTarget: Point2D = {
          x: originPt.x + (worldPt.x - drag.startWorld.x),
          y: originPt.y + (worldPt.y - drag.startWorld.y),
        };
        const constrained = e.shiftKey
          ? constrainDragWithShift(originPt, rawTarget, drag.initialElAngleRad)
          : rawTarget;

        // EL Magnet snap against other perspective rulers (Alt temporarily disables)
        let finalPt = constrained;
        if (currentRuler.perspectiveEyeLevelMagnet && !e.altKey) {
          const magnet = snapPointToPerspectiveELMagnet(
            constrained,
            currentRuler.rulers,
            drag.rulerId,
            cam.zoom
          );
          finalPt = magnet.point;
          setMagnetFeedback(magnet.snappedKind !== 'none' ? magnet : null);
        } else {
          setMagnetFeedback(null);
        }

        patchInstance(drag.rulerId, (item) => {
          if (drag.kind === 'persp-vp1') {
            const hasVp2 =
              typeof item.vp2X === 'number' && typeof item.vp2Y === 'number';
            const nextCenterX = hasVp2
              ? (finalPt.x + item.vp2X!) * 0.5
              : finalPt.x;
            const nextCenterY = hasVp2
              ? (finalPt.y + item.vp2Y!) * 0.5
              : finalPt.y;
            const nextAngle = hasVp2
              ? Math.atan2(item.vp2Y! - finalPt.y, item.vp2X! - finalPt.x)
              : item.angleRad;
            return {
              ...item,
              vp1X: finalPt.x,
              vp1Y: finalPt.y,
              centerX: nextCenterX,
              centerY: nextCenterY,
              angleRad: nextAngle,
            };
          } else {
            const nextCenterX = (item.vp1X + finalPt.x) * 0.5;
            const nextCenterY = (item.vp1Y + finalPt.y) * 0.5;
            const nextAngle = Math.atan2(
              finalPt.y - item.vp1Y,
              finalPt.x - item.vp1X
            );
            return {
              ...item,
              vp2X: finalPt.x,
              vp2Y: finalPt.y,
              centerX: nextCenterX,
              centerY: nextCenterY,
              angleRad: nextAngle,
            };
          }
        });
        return;
      }

      if (drag.kind === 'persp-el-rotate') {
        const dx = worldPt.x - drag.initialVp1X;
        const dy = worldPt.y - drag.initialVp1Y;
        if (Math.hypot(dx, dy) < 1e-3) return;
        let nextAngle = Math.atan2(dy, dx);
        if (currentRuler.angleSnap15 || e.shiftKey) {
          nextAngle = snapAngleRad(nextAngle);
        }
        setMagnetFeedback(null);
        patchInstance(drag.rulerId, (item) => ({
          ...item,
          angleRad: nextAngle,
        }));
        return;
      }

      if (
        drag.kind === 'rotate-pos' ||
        drag.kind === 'rotate-neg' ||
        drag.kind === 'ellipse-rotate'
      ) {
        const dx = worldPt.x - drag.initialCenterX;
        const dy = worldPt.y - drag.initialCenterY;
        if (Math.hypot(dx, dy) < 1e-3) return;
        let nextAngle = Math.atan2(dy, dx);
        if (drag.kind === 'rotate-neg') {
          nextAngle += Math.PI;
        } else if (drag.kind === 'ellipse-rotate') {
          nextAngle += Math.PI * 0.5;
        }
        const shouldSnap = currentRuler.angleSnap15 || e.shiftKey;
        if (shouldSnap) {
          nextAngle = snapAngleRad(nextAngle);
        }
        setMagnetFeedback(null);
        patchInstance(drag.rulerId, (item) => ({
          ...item,
          angleRad: nextAngle,
        }));
        return;
      }

      if (drag.kind === 'ellipse-rx' || drag.kind === 'ellipse-ry') {
        const dx = worldPt.x - drag.initialCenterX;
        const dy = worldPt.y - drag.initialCenterY;
        const cosA = Math.cos(drag.initialAngleRad);
        const sinA = Math.sin(drag.initialAngleRad);
        const lx = Math.abs(dx * cosA + dy * sinA);
        const ly = Math.abs(-dx * sinA + dy * cosA);
        const targetInst = currentRuler.rulers.find(
          (r) => r.id === drag.rulerId
        );
        const lockCircle =
          Boolean(targetInst?.ellipseLockCircle) || e.shiftKey;
        setMagnetFeedback(null);

        if (drag.kind === 'ellipse-rx') {
          const nextRx = clamp(lx, 16, 20000);
          patchInstance(drag.rulerId, (item) => ({
            ...item,
            ellipseRx: nextRx,
            ellipseRy: lockCircle ? nextRx : item.ellipseRy,
          }));
        } else {
          const nextRy = clamp(ly, 16, 20000);
          patchInstance(drag.rulerId, (item) => ({
            ...item,
            ellipseRy: nextRy,
            ellipseRx: lockCircle ? nextRy : item.ellipseRx,
          }));
        }
      }
    };

    const finishDrag = (e: PointerEvent) => {
      if (!dragRef.current || e.pointerId !== dragRef.current.pointerId) return;
      dragRef.current = null;
      setActiveDragKind(null);
      setMagnetFeedback(null);
    };

    window.addEventListener('pointermove', handlePointerMove, {passive: false});
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
    };
  }, [activeDragKind, onChangeRuler]);

  const startHandleDrag = (
    inst: RulerInstance,
    kind: HandleDragKind,
    e: React.PointerEvent<SVGGElement>
  ) => {
    if (isRulerEffectivelyLocked(inst, ruler.rulers) || isActivelyDrawing) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    const worldPt = screenToWorld(e.clientX, e.clientY, vw, vh, camera);
    const elInfo = getPerspectiveELInfo(inst);
    dragRef.current = {
      rulerId: inst.id,
      kind,
      pointerId: e.pointerId,
      startWorld: worldPt,
      initialCenterX: inst.centerX,
      initialCenterY: inst.centerY,
      initialAngleRad: inst.angleRad,
      initialRx: inst.ellipseRx,
      initialRy: inst.ellipseLockCircle ? inst.ellipseRx : inst.ellipseRy,
      initialVp1X: inst.vp1X,
      initialVp1Y: inst.vp1Y,
      initialVp2X: inst.vp2X,
      initialVp2Y: inst.vp2Y,
      initialElAngleRad: elInfo.angleRad,
    };
    setActiveDragKind(kind);
  };

  const activateRulerById = (
    rulerId: string,
    e: React.PointerEvent<SVGGElement>
  ) => {
    if (isActivelyDrawing) return;
    e.preventDefault();
    e.stopPropagation();
    onChangeRuler((prev) =>
      syncRulerSettingsFromActive({
        ...prev,
        activeRulerId: rulerId,
      })
    );
  };

  const symmetryTransforms = useMemo(
    () => getActiveSymmetryTransforms(ruler),
    [ruler]
  );

  const visibleRulers = useMemo(
    () =>
      ruler.enabled
        ? ruler.rulers.filter(
            (r) => !r.isFolder && isRulerEffectivelyVisible(r, ruler.rulers)
          )
        : [],
    [ruler.enabled, ruler.rulers]
  );

  const centerPerpGuides = useMemo(
    () =>
      ruler.enabled ? collectPerspectiveCenterPerpGuides(ruler.rulers) : [],
    [ruler.enabled, ruler.rulers]
  );

  if (!ruler.enabled && !straightPreview) return null;

  const activeInst = getActiveRulerInstance(ruler);
  const activeId = activeInst?.id ?? '';
  const zoom = Math.max(0.08, camera.zoom);
  const diagScreen = Math.hypot(vw, vh);
  const spanWorld = (diagScreen / zoom) * 1.45;
  const guideOpacity = isActivelyDrawing ? 0.62 : 0.92;

  const getLineScreenEndpoints = (
    originX: number,
    originY: number,
    angleRad: number
  ) => {
    const ux = Math.cos(angleRad);
    const uy = Math.sin(angleRad);
    const a = worldToScreen(
      originX - ux * spanWorld,
      originY - uy * spanWorld,
      vw,
      vh,
      camera
    );
    const b = worldToScreen(
      originX + ux * spanWorld,
      originY + uy * spanWorld,
      vw,
      vh,
      camera
    );
    return {a, b};
  };

  // Compute an EL badge screen position along the EL line clipped neatly inside the viewport
  const computeELBadgePos = (originX: number, originY: number, angleRad: number) => {
    const ux = Math.cos(angleRad);
    const uy = Math.sin(angleRad);
    // Project camera center onto EL line so badge stays visible even when VP is off-screen
    const camDx = camera.x - originX;
    const camDy = camera.y - originY;
    const tCenter = camDx * ux + camDy * uy;
    const offset = (Math.min(vw, vh) * 0.32) / zoom;
    const cand = worldToScreen(
      originX + ux * (tCenter + offset),
      originY + uy * (tCenter + offset),
      vw,
      vh,
      camera
    );
    return {
      x: clamp(cand.x, 38, Math.max(38, vw - 42)),
      y: clamp(cand.y, 26, Math.max(26, vh - 26)),
    };
  };

  // Render inactive rulers first so the active ruler & handles sit crisply on top
  const orderedRulers = [
    ...visibleRulers.filter((r) => r.id !== activeId),
    ...visibleRulers.filter((r) => r.id === activeId),
  ];

  // Live numeric readout during handle drag
  let dragReadout: {x: number; y: number; text: string} | null = null;
  if (activeDragKind && activeInst) {
    const angleText = `${normalizeAngleDeg(activeInst.angleRad).toFixed(1)}°`;
    const cScr = worldToScreen(
      activeInst.centerX,
      activeInst.centerY,
      vw,
      vh,
      camera
    );
    if (activeDragKind === 'move' || activeDragKind === 'persp-move') {
      dragReadout = {
        x: cScr.x,
        y: cScr.y - 30,
        text: `${Math.round(activeInst.centerX)}, ${Math.round(activeInst.centerY)}`,
      };
    } else if (activeDragKind === 'persp-vp1' || activeDragKind === 'persp-vp2') {
      const vpX =
        activeDragKind === 'persp-vp1'
          ? activeInst.vp1X
          : activeInst.vp2X ?? activeInst.vp1X;
      const vpY =
        activeDragKind === 'persp-vp1'
          ? activeInst.vp1Y
          : activeInst.vp2Y ?? activeInst.vp1Y;
      const vpScr = worldToScreen(vpX, vpY, vw, vh, camera);
      const snapLabel =
        magnetFeedback?.snappedKind === 'intersection'
          ? ' · 交点吸着'
          : magnetFeedback?.snappedKind === 'el'
            ? ' · EL吸着'
            : magnetFeedback?.snappedKind === 'center-perp'
              ? ' · 中心上下線吸着'
              : '';
      dragReadout = {
        x: vpScr.x,
        y: vpScr.y - 30,
        text: `${activeDragKind === 'persp-vp1' ? 'VP1' : 'VP2'} ${Math.round(vpX)}, ${Math.round(vpY)}${snapLabel}`,
      };
    } else if (
      activeDragKind === 'rotate-pos' ||
      activeDragKind === 'rotate-neg' ||
      activeDragKind === 'ellipse-rotate' ||
      activeDragKind === 'persp-el-rotate'
    ) {
      dragReadout = {
        x: cScr.x,
        y: cScr.y - 34,
        text: angleText,
      };
    } else if (
      activeDragKind === 'ellipse-rx' ||
      activeDragKind === 'ellipse-ry'
    ) {
      const effRx = activeInst.ellipseRx;
      const effRy = activeInst.ellipseLockCircle
        ? activeInst.ellipseRx
        : activeInst.ellipseRy;
      dragReadout = {
        x: cScr.x,
        y: cScr.y - 34,
        text: `${Math.round(effRx)} × ${Math.round(effRy)} px`,
      };
    }
  }

  // Straight-line rubber-band preview projection
  const previewStartScreen = straightPreview
    ? worldToScreen(
        straightPreview.startWorld.x,
        straightPreview.startWorld.y,
        vw,
        vh,
        camera
      )
    : null;
  const previewEndScreen = straightPreview
    ? worldToScreen(
        straightPreview.endWorld.x,
        straightPreview.endWorld.y,
        vw,
        vh,
        camera
      )
    : null;
  const mirroredPreviewLines =
    straightPreview && symmetryTransforms.length > 0
      ? symmetryTransforms.map((tr) => {
          const ms = applySymmetryToPoint(straightPreview.startWorld, tr);
          const me = applySymmetryToPoint(straightPreview.endWorld, tr);
          return {
            a: worldToScreen(ms.x, ms.y, vw, vh, camera),
            b: worldToScreen(me.x, me.y, vw, vh, camera),
          };
        })
      : [];

  return (
    <div
      className="fixed inset-0 z-20 pointer-events-none select-none overflow-hidden"
      aria-hidden="true"
    >
      <svg
        width={vw}
        height={vh}
        viewBox={`0 0 ${vw} ${vh}`}
        className="w-full h-full block"
      >
        {/* Perspective Center Perpendicular Guides (midpoint of L/R vanishing points) */}
        {ruler.enabled &&
          centerPerpGuides.map((guide, idx) => {
            const {a, b} = getLineScreenEndpoints(
              guide.midpoint.x,
              guide.midpoint.y,
              guide.perpAngleRad
            );
            const isMagnetHighlighted =
              magnetFeedback?.snappedKind === 'center-perp' ||
              magnetFeedback?.snappedKind === 'intersection';
            return (
              <g key={`cperp-${idx}`} opacity={isMagnetHighlighted ? 0.95 : 0.48}>
                <line
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  stroke="#06B6D4"
                  strokeWidth={isMagnetHighlighted ? 1.8 : 1.1}
                  strokeDasharray="4 6"
                />
              </g>
            );
          })}

        {/* Render all visible rulers (inactive = slate + center activation marker; active = blue + full handles) */}
        {orderedRulers.map((inst) => {
          const isActive = inst.id === activeId;
          const isLocked = isRulerEffectivelyLocked(inst, ruler.rulers);
          const showHandles = isActive && !isLocked && !isActivelyDrawing;
          const strokeMain = isActive ? '#2563EB' : '#64748B';
          const strokeSoft = isActive
            ? 'rgba(37, 99, 235, 0.45)'
            : 'rgba(100, 116, 139, 0.36)';
          const strokeSubtle = isActive
            ? 'rgba(37, 99, 235, 0.25)'
            : 'rgba(100, 116, 139, 0.22)';
          const itemOpacity = isActive
            ? guideOpacity
            : isActivelyDrawing
              ? 0.42
              : 0.72;

          const centerScreen = worldToScreen(
            inst.centerX,
            inst.centerY,
            vw,
            vh,
            camera
          );
          const cosA = Math.cos(inst.angleRad);
          const sinA = Math.sin(inst.angleRad);
          const handleDistWorld = 120 / zoom;
          const rotHandlePos = worldToScreen(
            inst.centerX + cosA * handleDistWorld,
            inst.centerY + sinA * handleDistWorld,
            vw,
            vh,
            camera
          );
          const rotHandleNeg = worldToScreen(
            inst.centerX - cosA * handleDistWorld,
            inst.centerY - sinA * handleDistWorld,
            vw,
            vh,
            camera
          );

          // 1. STRAIGHT LINE RULER (type 0)
          if (inst.type === 0) {
            const {a, b} = getLineScreenEndpoints(
              inst.centerX,
              inst.centerY,
              inst.angleRad
            );
            const nx = -sinA;
            const ny = cosA;
            const bodyWidthWorld = 24 / zoom;
            const a2 = worldToScreen(
              inst.centerX - cosA * spanWorld + nx * bodyWidthWorld,
              inst.centerY - sinA * spanWorld + ny * bodyWidthWorld,
              vw,
              vh,
              camera
            );
            const b2 = worldToScreen(
              inst.centerX + cosA * spanWorld + nx * bodyWidthWorld,
              inst.centerY + sinA * spanWorld + ny * bodyWidthWorld,
              vw,
              vh,
              camera
            );

            const ticks: Array<{
              x1: number;
              y1: number;
              x2: number;
              y2: number;
              major: boolean;
            }> = [];
            if (isActive) {
              const stepWorld = chooseTickStepWorld(zoom);
              const minorLen = 7 / zoom;
              const majorLen = 13 / zoom;
              const camProj =
                (camera.x - inst.centerX) * cosA +
                (camera.y - inst.centerY) * sinA;
              const halfVisible = (diagScreen / zoom) * 0.65;
              const startIndex = Math.floor(
                (camProj - halfVisible) / stepWorld
              );
              const endIndex = Math.ceil((camProj + halfVisible) / stepWorld);
              const stride = Math.max(
                1,
                Math.ceil((endIndex - startIndex) / 150)
              );
              for (let idx = startIndex; idx <= endIndex; idx += stride) {
                const dist = idx * stepWorld;
                const major = idx % 5 === 0;
                const len = major ? majorLen : minorLen;
                const bx = inst.centerX + cosA * dist;
                const by = inst.centerY + sinA * dist;
                const p1 = worldToScreen(bx, by, vw, vh, camera);
                const p2 = worldToScreen(
                  bx + nx * len,
                  by + ny * len,
                  vw,
                  vh,
                  camera
                );
                ticks.push({x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, major});
              }
            }

            return (
              <g key={inst.id}>
                <g opacity={itemOpacity}>
                  {isActive && (
                    <>
                      <polygon
                        points={`${a.x},${a.y} ${b.x},${b.y} ${b2.x},${b2.y} ${a2.x},${a2.y}`}
                        fill="rgba(24, 24, 27, 0.05)"
                      />
                      <line
                        x1={a2.x}
                        y1={a2.y}
                        x2={b2.x}
                        y2={b2.y}
                        stroke="rgba(24, 24, 27, 0.16)"
                        strokeWidth={1}
                      />
                      {ticks.map((t, idx) => (
                        <line
                          key={idx}
                          x1={t.x1}
                          y1={t.y1}
                          x2={t.x2}
                          y2={t.y2}
                          stroke={
                            t.major
                              ? 'rgba(37, 99, 235, 0.62)'
                              : 'rgba(24, 24, 27, 0.26)'
                          }
                          strokeWidth={t.major ? 1.25 : 1}
                        />
                      ))}
                    </>
                  )}
                  <line
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke="rgba(255,255,255,0.84)"
                    strokeWidth={isActive ? 3.2 : 2.4}
                  />
                  <line
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke={strokeMain}
                    strokeWidth={isActive ? 1.5 : 1.2}
                  />
                </g>

                {/* Inactive center activation marker */}
                {!isActive && !isActivelyDrawing && (
                  <g
                    className="pointer-events-auto cursor-pointer"
                    onPointerDown={(e) => activateRulerById(inst.id, e)}
                  >
                    <circle
                      cx={centerScreen.x}
                      cy={centerScreen.y}
                      r={18}
                      fill="transparent"
                    />
                    <circle
                      cx={centerScreen.x}
                      cy={centerScreen.y}
                      r={5.5}
                      fill="#FFFFFF"
                      stroke="#64748B"
                      strokeWidth={1.8}
                    />
                    <circle
                      cx={centerScreen.x}
                      cy={centerScreen.y}
                      r={2}
                      fill="#64748B"
                    />
                  </g>
                )}

                {showHandles && (
                  <g>
                    <g
                      className="pointer-events-auto cursor-move"
                      onPointerDown={(e) => startHandleDrag(inst, 'move', e)}
                    >
                      <circle
                        cx={centerScreen.x}
                        cy={centerScreen.y}
                        r={22}
                        fill="transparent"
                      />
                      <circle
                        cx={centerScreen.x}
                        cy={centerScreen.y}
                        r={8}
                        fill="#FFFFFF"
                        stroke={
                          activeDragKind === 'move' ? '#2563EB' : '#18181B'
                        }
                        strokeWidth={2}
                      />
                      <circle
                        cx={centerScreen.x}
                        cy={centerScreen.y}
                        r={2.4}
                        fill={activeDragKind === 'move' ? '#2563EB' : '#18181B'}
                      />
                    </g>
                    <g
                      className="pointer-events-auto cursor-grab active:cursor-grabbing"
                      onPointerDown={(e) =>
                        startHandleDrag(inst, 'rotate-pos', e)
                      }
                    >
                      <circle
                        cx={rotHandlePos.x}
                        cy={rotHandlePos.y}
                        r={22}
                        fill="transparent"
                      />
                      <circle
                        cx={rotHandlePos.x}
                        cy={rotHandlePos.y}
                        r={6.5}
                        fill="#FFFFFF"
                        stroke="#2563EB"
                        strokeWidth={2}
                      />
                    </g>
                    <g
                      className="pointer-events-auto cursor-grab active:cursor-grabbing"
                      onPointerDown={(e) =>
                        startHandleDrag(inst, 'rotate-neg', e)
                      }
                    >
                      <circle
                        cx={rotHandleNeg.x}
                        cy={rotHandleNeg.y}
                        r={22}
                        fill="transparent"
                      />
                      <circle
                        cx={rotHandleNeg.x}
                        cy={rotHandleNeg.y}
                        r={6.5}
                        fill="#FFFFFF"
                        stroke="#2563EB"
                        strokeWidth={2}
                      />
                    </g>
                  </g>
                )}
              </g>
            );
          }

          // 2. PARALLEL LINES RULER (type 1)
          if (inst.type === 1) {
            const {a, b} = getLineScreenEndpoints(
              inst.centerX,
              inst.centerY,
              inst.angleRad
            );
            const nx = -sinA;
            const ny = cosA;
            const spacingWorld = 64 / zoom;
            const offsets = isActive ? [-2, -1, 1, 2] : [-1, 1];

            return (
              <g key={inst.id}>
                <g opacity={itemOpacity}>
                  {offsets.map((mult) => {
                    const line = getLineScreenEndpoints(
                      inst.centerX + nx * spacingWorld * mult,
                      inst.centerY + ny * spacingWorld * mult,
                      inst.angleRad
                    );
                    return (
                      <g key={mult}>
                        <line
                          x1={line.a.x}
                          y1={line.a.y}
                          x2={line.b.x}
                          y2={line.b.y}
                          stroke="rgba(255,255,255,0.58)"
                          strokeWidth={2}
                          strokeDasharray="6 6"
                        />
                        <line
                          x1={line.a.x}
                          y1={line.a.y}
                          x2={line.b.x}
                          y2={line.b.y}
                          stroke={strokeSoft}
                          strokeWidth={1.1}
                          strokeDasharray="6 6"
                        />
                      </g>
                    );
                  })}
                  <line
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke="rgba(255,255,255,0.84)"
                    strokeWidth={isActive ? 3.2 : 2.2}
                  />
                  <line
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke={strokeMain}
                    strokeWidth={isActive ? 1.5 : 1.2}
                  />
                </g>

                {!isActive && !isActivelyDrawing && (
                  <g
                    className="pointer-events-auto cursor-pointer"
                    onPointerDown={(e) => activateRulerById(inst.id, e)}
                  >
                    <circle
                      cx={centerScreen.x}
                      cy={centerScreen.y}
                      r={18}
                      fill="transparent"
                    />
                    <circle
                      cx={centerScreen.x}
                      cy={centerScreen.y}
                      r={5.5}
                      fill="#FFFFFF"
                      stroke="#64748B"
                      strokeWidth={1.8}
                    />
                    <circle
                      cx={centerScreen.x}
                      cy={centerScreen.y}
                      r={2}
                      fill="#64748B"
                    />
                  </g>
                )}

                {showHandles && (
                  <g>
                    <g
                      className="pointer-events-auto cursor-move"
                      onPointerDown={(e) => startHandleDrag(inst, 'move', e)}
                    >
                      <circle
                        cx={centerScreen.x}
                        cy={centerScreen.y}
                        r={22}
                        fill="transparent"
                      />
                      <circle
                        cx={centerScreen.x}
                        cy={centerScreen.y}
                        r={8}
                        fill="#FFFFFF"
                        stroke={
                          activeDragKind === 'move' ? '#2563EB' : '#18181B'
                        }
                        strokeWidth={2}
                      />
                      <circle
                        cx={centerScreen.x}
                        cy={centerScreen.y}
                        r={2.4}
                        fill={activeDragKind === 'move' ? '#2563EB' : '#18181B'}
                      />
                    </g>
                    <g
                      className="pointer-events-auto cursor-grab active:cursor-grabbing"
                      onPointerDown={(e) =>
                        startHandleDrag(inst, 'rotate-pos', e)
                      }
                    >
                      <circle
                        cx={rotHandlePos.x}
                        cy={rotHandlePos.y}
                        r={22}
                        fill="transparent"
                      />
                      <circle
                        cx={rotHandlePos.x}
                        cy={rotHandlePos.y}
                        r={6.5}
                        fill="#FFFFFF"
                        stroke="#2563EB"
                        strokeWidth={2}
                      />
                    </g>
                    <g
                      className="pointer-events-auto cursor-grab active:cursor-grabbing"
                      onPointerDown={(e) =>
                        startHandleDrag(inst, 'rotate-neg', e)
                      }
                    >
                      <circle
                        cx={rotHandleNeg.x}
                        cy={rotHandleNeg.y}
                        r={22}
                        fill="transparent"
                      />
                      <circle
                        cx={rotHandleNeg.x}
                        cy={rotHandleNeg.y}
                        r={6.5}
                        fill="#FFFFFF"
                        stroke="#2563EB"
                        strokeWidth={2}
                      />
                    </g>
                  </g>
                )}
              </g>
            );
          }

          // 3. ELLIPSE / CIRCLE RULER (type 2)
          if (inst.type === 2) {
            const effRx = inst.ellipseRx;
            const effRy = inst.ellipseLockCircle
              ? inst.ellipseRx
              : inst.ellipseRy;
            const screenRx = effRx * zoom;
            const screenRy = effRy * zoom;
            const screenAngleRad = camera.flipHorizontal
              ? -(inst.angleRad + camera.rotation)
              : inst.angleRad + camera.rotation;
            const screenAngleDeg = (screenAngleRad * 180) / Math.PI;
            const ellipseRxHandle = worldToScreen(
              inst.centerX + cosA * effRx,
              inst.centerY + sinA * effRx,
              vw,
              vh,
              camera
            );
            const ellipseRyHandle = worldToScreen(
              inst.centerX - sinA * effRy,
              inst.centerY + cosA * effRy,
              vw,
              vh,
              camera
            );
            const ellipseRotHandle = worldToScreen(
              inst.centerX + sinA * (effRy + 32 / zoom),
              inst.centerY - cosA * (effRy + 32 / zoom),
              vw,
              vh,
              camera
            );

            return (
              <g key={inst.id}>
                <g opacity={itemOpacity}>
                  <line
                    x1={ellipseRxHandle.x}
                    y1={ellipseRxHandle.y}
                    x2={centerScreen.x * 2 - ellipseRxHandle.x}
                    y2={centerScreen.y * 2 - ellipseRxHandle.y}
                    stroke={strokeSubtle}
                    strokeWidth={1}
                    strokeDasharray="4 4"
                  />
                  <line
                    x1={ellipseRyHandle.x}
                    y1={ellipseRyHandle.y}
                    x2={centerScreen.x * 2 - ellipseRyHandle.x}
                    y2={centerScreen.y * 2 - ellipseRyHandle.y}
                    stroke={strokeSubtle}
                    strokeWidth={1}
                    strokeDasharray="4 4"
                  />
                  {inst.ellipseConcentric &&
                    [0.5, 1.5].map((scale) => (
                      <ellipse
                        key={scale}
                        cx={centerScreen.x}
                        cy={centerScreen.y}
                        rx={screenRx * scale}
                        ry={screenRy * scale}
                        transform={`rotate(${screenAngleDeg} ${centerScreen.x} ${centerScreen.y})`}
                        fill="none"
                        stroke={strokeSubtle}
                        strokeWidth={1}
                        strokeDasharray="5 5"
                      />
                    ))}
                  <ellipse
                    cx={centerScreen.x}
                    cy={centerScreen.y}
                    rx={screenRx}
                    ry={screenRy}
                    transform={`rotate(${screenAngleDeg} ${centerScreen.x} ${centerScreen.y})`}
                    fill="none"
                    stroke="rgba(255,255,255,0.85)"
                    strokeWidth={isActive ? 3.2 : 2.2}
                  />
                  <ellipse
                    cx={centerScreen.x}
                    cy={centerScreen.y}
                    rx={screenRx}
                    ry={screenRy}
                    transform={`rotate(${screenAngleDeg} ${centerScreen.x} ${centerScreen.y})`}
                    fill="none"
                    stroke={strokeMain}
                    strokeWidth={isActive ? 1.5 : 1.2}
                  />
                  {showHandles && (
                    <line
                      x1={
                        centerScreen.x +
                        (ellipseRotHandle.x - centerScreen.x) *
                          (screenRy / Math.max(1, screenRy + 32))
                      }
                      y1={
                        centerScreen.y +
                        (ellipseRotHandle.y - centerScreen.y) *
                          (screenRy / Math.max(1, screenRy + 32))
                      }
                      x2={ellipseRotHandle.x}
                      y2={ellipseRotHandle.y}
                      stroke="rgba(37, 99, 235, 0.55)"
                      strokeWidth={1.2}
                    />
                  )}
                </g>

                {!isActive && !isActivelyDrawing && (
                  <g
                    className="pointer-events-auto cursor-pointer"
                    onPointerDown={(e) => activateRulerById(inst.id, e)}
                  >
                    <circle
                      cx={centerScreen.x}
                      cy={centerScreen.y}
                      r={18}
                      fill="transparent"
                    />
                    <circle
                      cx={centerScreen.x}
                      cy={centerScreen.y}
                      r={5.5}
                      fill="#FFFFFF"
                      stroke="#64748B"
                      strokeWidth={1.8}
                    />
                    <circle
                      cx={centerScreen.x}
                      cy={centerScreen.y}
                      r={2}
                      fill="#64748B"
                    />
                  </g>
                )}

                {showHandles && (
                  <g>
                    <g
                      className="pointer-events-auto cursor-move"
                      onPointerDown={(e) => startHandleDrag(inst, 'move', e)}
                    >
                      <circle
                        cx={centerScreen.x}
                        cy={centerScreen.y}
                        r={22}
                        fill="transparent"
                      />
                      <circle
                        cx={centerScreen.x}
                        cy={centerScreen.y}
                        r={8}
                        fill="#FFFFFF"
                        stroke={
                          activeDragKind === 'move' ? '#2563EB' : '#18181B'
                        }
                        strokeWidth={2}
                      />
                      <circle
                        cx={centerScreen.x}
                        cy={centerScreen.y}
                        r={2.4}
                        fill={activeDragKind === 'move' ? '#2563EB' : '#18181B'}
                      />
                    </g>
                    <g
                      className="pointer-events-auto cursor-ew-resize"
                      onPointerDown={(e) =>
                        startHandleDrag(inst, 'ellipse-rx', e)
                      }
                    >
                      <circle
                        cx={ellipseRxHandle.x}
                        cy={ellipseRxHandle.y}
                        r={22}
                        fill="transparent"
                      />
                      <rect
                        x={ellipseRxHandle.x - 5.5}
                        y={ellipseRxHandle.y - 5.5}
                        width={11}
                        height={11}
                        rx={2.5}
                        fill="#FFFFFF"
                        stroke={
                          activeDragKind === 'ellipse-rx'
                            ? '#2563EB'
                            : '#18181B'
                        }
                        strokeWidth={2}
                      />
                    </g>
                    <g
                      className="pointer-events-auto cursor-ns-resize"
                      onPointerDown={(e) =>
                        startHandleDrag(inst, 'ellipse-ry', e)
                      }
                    >
                      <circle
                        cx={ellipseRyHandle.x}
                        cy={ellipseRyHandle.y}
                        r={22}
                        fill="transparent"
                      />
                      <rect
                        x={ellipseRyHandle.x - 5.5}
                        y={ellipseRyHandle.y - 5.5}
                        width={11}
                        height={11}
                        rx={2.5}
                        fill="#FFFFFF"
                        stroke={
                          activeDragKind === 'ellipse-ry'
                            ? '#2563EB'
                            : '#18181B'
                        }
                        strokeWidth={2}
                      />
                    </g>
                    <g
                      className="pointer-events-auto cursor-grab active:cursor-grabbing"
                      onPointerDown={(e) =>
                        startHandleDrag(inst, 'ellipse-rotate', e)
                      }
                    >
                      <circle
                        cx={ellipseRotHandle.x}
                        cy={ellipseRotHandle.y}
                        r={22}
                        fill="transparent"
                      />
                      <circle
                        cx={ellipseRotHandle.x}
                        cy={ellipseRotHandle.y}
                        r={6.5}
                        fill="#FFFFFF"
                        stroke="#2563EB"
                        strokeWidth={2}
                      />
                    </g>
                  </g>
                )}
              </g>
            );
          }

          // 4. SYMMETRY RULER (type 3)
          if (inst.type === 3) {
            const symCount = normalizeSymmetryCount(inst.symmetryCount);
            const lines: Array<{
              x1: number;
              y1: number;
              x2: number;
              y2: number;
              primary: boolean;
            }> = [];
            if (symCount === 2) {
              const {a, b} = getLineScreenEndpoints(
                inst.centerX,
                inst.centerY,
                inst.angleRad
              );
              lines.push({x1: a.x, y1: a.y, x2: b.x, y2: b.y, primary: true});
            } else if (inst.symmetryMirror) {
              for (let k = 0; k < symCount; k++) {
                const ang = inst.angleRad + (k * Math.PI) / symCount;
                const {a, b} = getLineScreenEndpoints(
                  inst.centerX,
                  inst.centerY,
                  ang
                );
                lines.push({
                  x1: a.x,
                  y1: a.y,
                  x2: b.x,
                  y2: b.y,
                  primary: k === 0,
                });
              }
            } else {
              for (let k = 0; k < symCount; k++) {
                const ang = inst.angleRad + (k * Math.PI * 2) / symCount;
                const end = worldToScreen(
                  inst.centerX + Math.cos(ang) * spanWorld,
                  inst.centerY + Math.sin(ang) * spanWorld,
                  vw,
                  vh,
                  camera
                );
                lines.push({
                  x1: centerScreen.x,
                  y1: centerScreen.y,
                  x2: end.x,
                  y2: end.y,
                  primary: k === 0,
                });
              }
            }

            return (
              <g key={inst.id}>
                <g opacity={itemOpacity}>
                  {lines.map((l, idx) => (
                    <g key={idx}>
                      <line
                        x1={l.x1}
                        y1={l.y1}
                        x2={l.x2}
                        y2={l.y2}
                        stroke="rgba(255,255,255,0.82)"
                        strokeWidth={l.primary ? 3 : 2.1}
                        strokeDasharray={l.primary ? '8 5' : '5 6'}
                      />
                      <line
                        x1={l.x1}
                        y1={l.y1}
                        x2={l.x2}
                        y2={l.y2}
                        stroke={l.primary ? strokeMain : strokeSoft}
                        strokeWidth={l.primary ? 1.5 : 1.1}
                        strokeDasharray={l.primary ? '8 5' : '5 6'}
                      />
                    </g>
                  ))}
                  <circle
                    cx={centerScreen.x}
                    cy={centerScreen.y}
                    r={4}
                    fill="#FFFFFF"
                    stroke={strokeMain}
                    strokeWidth={1.5}
                  />
                </g>

                {!isActive && !isActivelyDrawing && (
                  <g
                    className="pointer-events-auto cursor-pointer"
                    onPointerDown={(e) => activateRulerById(inst.id, e)}
                  >
                    <circle
                      cx={centerScreen.x}
                      cy={centerScreen.y}
                      r={18}
                      fill="transparent"
                    />
                    <circle
                      cx={centerScreen.x}
                      cy={centerScreen.y}
                      r={5.5}
                      fill="#FFFFFF"
                      stroke="#64748B"
                      strokeWidth={1.8}
                    />
                  </g>
                )}

                {showHandles && (
                  <g>
                    <g
                      className="pointer-events-auto cursor-move"
                      onPointerDown={(e) => startHandleDrag(inst, 'move', e)}
                    >
                      <circle
                        cx={centerScreen.x}
                        cy={centerScreen.y}
                        r={22}
                        fill="transparent"
                      />
                      <circle
                        cx={centerScreen.x}
                        cy={centerScreen.y}
                        r={8}
                        fill="#FFFFFF"
                        stroke={
                          activeDragKind === 'move' ? '#2563EB' : '#18181B'
                        }
                        strokeWidth={2}
                      />
                      <circle
                        cx={centerScreen.x}
                        cy={centerScreen.y}
                        r={2.4}
                        fill={activeDragKind === 'move' ? '#2563EB' : '#18181B'}
                      />
                    </g>
                    <g
                      className="pointer-events-auto cursor-grab active:cursor-grabbing"
                      onPointerDown={(e) =>
                        startHandleDrag(inst, 'rotate-pos', e)
                      }
                    >
                      <circle
                        cx={rotHandlePos.x}
                        cy={rotHandlePos.y}
                        r={22}
                        fill="transparent"
                      />
                      <circle
                        cx={rotHandlePos.x}
                        cy={rotHandlePos.y}
                        r={6.5}
                        fill="#FFFFFF"
                        stroke="#2563EB"
                        strokeWidth={2}
                      />
                    </g>
                  </g>
                )}
              </g>
            );
          }

          // 5. PERSPECTIVE RULER (type 4) with Cyan Dash-Dot EL + EL Badge + Ray Fans + VP1/VP2 Handles
          const elInfo = getPerspectiveELInfo(inst);
          const elLine = getLineScreenEndpoints(
            elInfo.origin.x,
            elInfo.origin.y,
            elInfo.angleRad
          );
          const elBadgePos = computeELBadgePos(
            elInfo.origin.x,
            elInfo.origin.y,
            elInfo.angleRad
          );
          const vp1Screen = worldToScreen(
            inst.vp1X,
            inst.vp1Y,
            vw,
            vh,
            camera
          );
          const hasVp2 =
            typeof inst.vp2X === 'number' && typeof inst.vp2Y === 'number';
          const vp2Screen = hasVp2
            ? worldToScreen(inst.vp2X!, inst.vp2Y!, vw, vh, camera)
            : null;
          const midScreen =
            elInfo.midpoint !== null
              ? worldToScreen(
                  elInfo.midpoint.x,
                  elInfo.midpoint.y,
                  vw,
                  vh,
                  camera
                )
              : vp1Screen;

          // Perspective guide rays from VP1 (and VP2 if dual-VP)
          const rayStep = Math.PI / 8;
          const buildRays = (vpX: number, vpY: number) => {
            const rays: Array<{x1: number; y1: number; x2: number; y2: number}> =
              [];
            const originScr = worldToScreen(vpX, vpY, vw, vh, camera);
            for (let k = 0; k < 16; k++) {
              const ang = elInfo.angleRad + k * rayStep;
              // Skip exact EL angles (0 and PI) since EL is drawn in cyan dash-dot
              if (k === 0 || k === 8) continue;
              const end = worldToScreen(
                vpX + Math.cos(ang) * spanWorld,
                vpY + Math.sin(ang) * spanWorld,
                vw,
                vh,
                camera
              );
              rays.push({
                x1: originScr.x,
                y1: originScr.y,
                x2: end.x,
                y2: end.y,
              });
            }
            return rays;
          };

          const vp1Rays = buildRays(inst.vp1X, inst.vp1Y);
          const vp2Rays = hasVp2 ? buildRays(inst.vp2X!, inst.vp2Y!) : [];
          const elRotHandleWorld = {
            x: inst.vp1X + Math.cos(elInfo.angleRad) * (110 / zoom),
            y: inst.vp1Y + Math.sin(elInfo.angleRad) * (110 / zoom),
          };
          const elRotHandleScreen = worldToScreen(
            elRotHandleWorld.x,
            elRotHandleWorld.y,
            vw,
            vh,
            camera
          );

          return (
            <g key={inst.id}>
              <g opacity={itemOpacity}>
                {/* Vanishing point guide fans */}
                {vp1Rays.map((ray, idx) => (
                  <line
                    key={`vp1-${idx}`}
                    x1={ray.x1}
                    y1={ray.y1}
                    x2={ray.x2}
                    y2={ray.y2}
                    stroke={
                      isActive
                        ? 'rgba(37, 99, 235, 0.24)'
                        : 'rgba(100, 116, 139, 0.2)'
                    }
                    strokeWidth={1}
                  />
                ))}
                {vp2Rays.map((ray, idx) => (
                  <line
                    key={`vp2-${idx}`}
                    x1={ray.x1}
                    y1={ray.y1}
                    x2={ray.x2}
                    y2={ray.y2}
                    stroke={
                      isActive
                        ? 'rgba(79, 70, 229, 0.24)'
                        : 'rgba(100, 116, 139, 0.2)'
                    }
                    strokeWidth={1}
                  />
                ))}

                {/* Cyan Eye Level (EL) Dash-Dot Line */}
                <line
                  x1={elLine.a.x}
                  y1={elLine.a.y}
                  x2={elLine.b.x}
                  y2={elLine.b.y}
                  stroke="rgba(255,255,255,0.78)"
                  strokeWidth={isActive ? 3 : 2.2}
                  strokeDasharray="12 5 2 5"
                />
                <line
                  x1={elLine.a.x}
                  y1={elLine.a.y}
                  x2={elLine.b.x}
                  y2={elLine.b.y}
                  stroke={isActive ? '#06B6D4' : 'rgba(6, 182, 212, 0.65)'}
                  strokeWidth={isActive ? 1.6 : 1.2}
                  strokeDasharray="12 5 2 5"
                />

                {/* EL Badge */}
                <g
                  transform={`translate(${elBadgePos.x}, ${elBadgePos.y})`}
                >
                  <rect
                    x={-13}
                    y={-9}
                    width={26}
                    height={18}
                    rx={4}
                    fill={isActive ? '#0891B2' : '#475569'}
                    fillOpacity={0.92}
                  />
                  <text
                    x={0}
                    y={3.5}
                    textAnchor="middle"
                    fontSize={10}
                    fontWeight={700}
                    fontFamily="ui-monospace, SFMono-Regular, Menlo, monospace"
                    fill="#FFFFFF"
                  >
                    EL
                  </text>
                </g>

                {/* VP markers (always drawn even when locked) */}
                <g>
                  <circle
                    cx={vp1Screen.x}
                    cy={vp1Screen.y}
                    r={6}
                    fill="#FFFFFF"
                    stroke={strokeMain}
                    strokeWidth={1.8}
                  />
                  <circle
                    cx={vp1Screen.x}
                    cy={vp1Screen.y}
                    r={2.2}
                    fill={strokeMain}
                  />
                </g>
                {vp2Screen && (
                  <g>
                    <circle
                      cx={vp2Screen.x}
                      cy={vp2Screen.y}
                      r={6}
                      fill="#FFFFFF"
                      stroke={isActive ? '#4F46E5' : '#64748B'}
                      strokeWidth={1.8}
                    />
                    <circle
                      cx={vp2Screen.x}
                      cy={vp2Screen.y}
                      r={2.2}
                      fill={isActive ? '#4F46E5' : '#64748B'}
                    />
                  </g>
                )}
              </g>

              {/* Inactive Perspective Click-to-Activate Markers */}
              {!isActive && !isActivelyDrawing && (
                <>
                  <g
                    className="pointer-events-auto cursor-pointer"
                    onPointerDown={(e) => activateRulerById(inst.id, e)}
                  >
                    <circle
                      cx={midScreen.x}
                      cy={midScreen.y}
                      r={18}
                      fill="transparent"
                    />
                    <circle
                      cx={midScreen.x}
                      cy={midScreen.y}
                      r={5.5}
                      fill="#FFFFFF"
                      stroke="#0891B2"
                      strokeWidth={1.8}
                    />
                  </g>
                  <g
                    className="pointer-events-auto cursor-pointer"
                    onPointerDown={(e) => activateRulerById(inst.id, e)}
                  >
                    <circle
                      cx={vp1Screen.x}
                      cy={vp1Screen.y}
                      r={18}
                      fill="transparent"
                    />
                  </g>
                  {vp2Screen && (
                    <g
                      className="pointer-events-auto cursor-pointer"
                      onPointerDown={(e) => activateRulerById(inst.id, e)}
                    >
                      <circle
                        cx={vp2Screen.x}
                        cy={vp2Screen.y}
                        r={18}
                        fill="transparent"
                      />
                    </g>
                  )}
                </>
              )}

              {/* Active Perspective Interactive Handles */}
              {showHandles && (
                <g>
                  {/* VP1 drag handle */}
                  <g
                    className="pointer-events-auto cursor-move"
                    onPointerDown={(e) =>
                      startHandleDrag(inst, 'persp-vp1', e)
                    }
                  >
                    <circle
                      cx={vp1Screen.x}
                      cy={vp1Screen.y}
                      r={24}
                      fill="transparent"
                    />
                    <circle
                      cx={vp1Screen.x}
                      cy={vp1Screen.y}
                      r={9}
                      fill="#FFFFFF"
                      stroke={
                        activeDragKind === 'persp-vp1' ? '#06B6D4' : '#2563EB'
                      }
                      strokeWidth={2.2}
                    />
                    <line
                      x1={vp1Screen.x - 5}
                      y1={vp1Screen.y}
                      x2={vp1Screen.x + 5}
                      y2={vp1Screen.y}
                      stroke="#2563EB"
                      strokeWidth={1.4}
                    />
                    <line
                      x1={vp1Screen.x}
                      y1={vp1Screen.y - 5}
                      x2={vp1Screen.x}
                      y2={vp1Screen.y + 5}
                      stroke="#2563EB"
                      strokeWidth={1.4}
                    />
                  </g>

                  {/* VP2 drag handle (dual-VP mode) */}
                  {vp2Screen && (
                    <g
                      className="pointer-events-auto cursor-move"
                      onPointerDown={(e) =>
                        startHandleDrag(inst, 'persp-vp2', e)
                      }
                    >
                      <circle
                        cx={vp2Screen.x}
                        cy={vp2Screen.y}
                        r={24}
                        fill="transparent"
                      />
                      <circle
                        cx={vp2Screen.x}
                        cy={vp2Screen.y}
                        r={9}
                        fill="#FFFFFF"
                        stroke={
                          activeDragKind === 'persp-vp2' ? '#06B6D4' : '#4F46E5'
                        }
                        strokeWidth={2.2}
                      />
                      <line
                        x1={vp2Screen.x - 5}
                        y1={vp2Screen.y}
                        x2={vp2Screen.x + 5}
                        y2={vp2Screen.y}
                        stroke="#4F46E5"
                        strokeWidth={1.4}
                      />
                      <line
                        x1={vp2Screen.x}
                        y1={vp2Screen.y - 5}
                        x2={vp2Screen.x}
                        y2={vp2Screen.y + 5}
                        stroke="#4F46E5"
                        strokeWidth={1.4}
                      />
                    </g>
                  )}

                  {/* Dual-VP Midpoint Move Handle (translates entire EL + both VPs) */}
                  {hasVp2 ? (
                    <g
                      className="pointer-events-auto cursor-move"
                      onPointerDown={(e) =>
                        startHandleDrag(inst, 'persp-move', e)
                      }
                    >
                      <circle
                        cx={midScreen.x}
                        cy={midScreen.y}
                        r={22}
                        fill="transparent"
                      />
                      <rect
                        x={midScreen.x - 6}
                        y={midScreen.y - 6}
                        width={12}
                        height={12}
                        rx={3}
                        fill="#FFFFFF"
                        stroke="#0891B2"
                        strokeWidth={2}
                      />
                    </g>
                  ) : (
                    /* Single-VP EL Tilt Handle */
                    <g
                      className="pointer-events-auto cursor-grab active:cursor-grabbing"
                      onPointerDown={(e) =>
                        startHandleDrag(inst, 'persp-el-rotate', e)
                      }
                    >
                      <circle
                        cx={elRotHandleScreen.x}
                        cy={elRotHandleScreen.y}
                        r={22}
                        fill="transparent"
                      />
                      <circle
                        cx={elRotHandleScreen.x}
                        cy={elRotHandleScreen.y}
                        r={6}
                        fill="#FFFFFF"
                        stroke="#0891B2"
                        strokeWidth={2}
                      />
                    </g>
                  )}
                </g>
              )}
            </g>
          );
        })}

        {/* Active Magnet Snap Highlight Ring */}
        {magnetFeedback && magnetFeedback.snappedKind !== 'none' && (() => {
          const ptScr = worldToScreen(
            magnetFeedback.point.x,
            magnetFeedback.point.y,
            vw,
            vh,
            camera
          );
          return (
            <g>
              <circle
                cx={ptScr.x}
                cy={ptScr.y}
                r={14}
                fill="rgba(6, 182, 212, 0.16)"
                stroke="#06B6D4"
                strokeWidth={2}
              />
            </g>
          );
        })()}

        {/* STRAIGHT-LINE RUBBER-BAND PREVIEW */}
        {straightPreview && previewStartScreen && previewEndScreen && (
          <g>
            {mirroredPreviewLines.map((ml, idx) => (
              <g key={idx}>
                <line
                  x1={ml.a.x}
                  y1={ml.a.y}
                  x2={ml.b.x}
                  y2={ml.b.y}
                  stroke="rgba(255,255,255,0.75)"
                  strokeWidth={3}
                />
                <line
                  x1={ml.a.x}
                  y1={ml.a.y}
                  x2={ml.b.x}
                  y2={ml.b.y}
                  stroke="rgba(37, 99, 235, 0.58)"
                  strokeWidth={1.5}
                  strokeDasharray="6 4"
                />
              </g>
            ))}

            <line
              x1={previewStartScreen.x}
              y1={previewStartScreen.y}
              x2={previewEndScreen.x}
              y2={previewEndScreen.y}
              stroke="rgba(255,255,255,0.92)"
              strokeWidth={3.5}
            />
            <line
              x1={previewStartScreen.x}
              y1={previewStartScreen.y}
              x2={previewEndScreen.x}
              y2={previewEndScreen.y}
              stroke="#2563EB"
              strokeWidth={1.75}
            />
            <circle
              cx={previewStartScreen.x}
              cy={previewStartScreen.y}
              r={4}
              fill="#FFFFFF"
              stroke="#2563EB"
              strokeWidth={2}
            />
            <circle
              cx={previewEndScreen.x}
              cy={previewEndScreen.y}
              r={4}
              fill="#2563EB"
              stroke="#FFFFFF"
              strokeWidth={1.5}
            />
          </g>
        )}
      </svg>

      {/* Live Numeric Readout for Handle Drag */}
      {dragReadout && (
        <div
          style={{
            left: clamp(dragReadout.x, 86, Math.max(86, vw - 86)),
            top: clamp(dragReadout.y, 28, Math.max(28, vh - 28)),
          }}
          className="fixed -translate-x-1/2 -translate-y-1/2 px-2 py-1 rounded-md bg-zinc-900/90 text-white text-[11px] font-mono tabular-nums whitespace-nowrap shadow-sm"
        >
          {dragReadout.text}
        </div>
      )}

      {/* Live Numeric Readout for Straight-Line Preview */}
      {straightPreview && previewEndScreen && (
        <div
          style={{
            left: clamp(previewEndScreen.x + 16, 16, Math.max(16, vw - 150)),
            top: clamp(previewEndScreen.y - 32, 16, Math.max(16, vh - 40)),
          }}
          className="fixed px-2.5 py-1 rounded-md bg-zinc-900/90 text-white text-[11px] font-mono tabular-nums whitespace-nowrap shadow-sm flex items-center gap-1.5"
        >
          <span>{Math.round(straightPreview.lengthWorld)}px</span>
          <span className="text-zinc-500">·</span>
          <span
            className={
              straightPreview.snapped ? 'text-blue-300 font-semibold' : ''
            }
          >
            {straightPreview.angleDeg.toFixed(1)}°
          </span>
        </div>
      )}
    </div>
  );
};
