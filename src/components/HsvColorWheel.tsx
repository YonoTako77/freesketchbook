import React, {useCallback, useEffect, useRef, useState} from 'react';

interface HsvColorWheelProps {
  color: string;
  onChange: (hex: string) => void;
  size?: number;
}

interface HsvTuple {
  h: number; // 0..360
  s: number; // 0..1
  v: number; // 0..1
}

function clamp01(n: number): number {
  return n < 0 ? 0 : n > 1 ? 1 : n;
}

function normalizeHex(hex: string): string {
  const trimmed = (hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) {
    return `#${trimmed.toLowerCase()}`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(trimmed)) {
    return `#${trimmed[0]}${trimmed[0]}${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}`.toLowerCase();
  }
  return '#18181b';
}

function hexToHsv(hex: string, fallbackHue = 0): HsvTuple {
  const norm = normalizeHex(hex);
  const r = parseInt(norm.slice(1, 3), 16) / 255;
  const g = parseInt(norm.slice(3, 5), 16) / 255;
  const b = parseInt(norm.slice(5, 7), 16) / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;

  let h = fallbackHue;
  if (delta > 1e-6) {
    if (max === r) {
      h = 60 * (((g - b) / delta) % 6);
    } else if (max === g) {
      h = 60 * ((b - r) / delta + 2);
    } else {
      h = 60 * ((r - g) / delta + 4);
    }
    if (h < 0) h += 360;
  }
  const s = max <= 1e-6 ? 0 : delta / max;
  const v = max;
  return {h, s, v};
}

function hsvToHex(h: number, s: number, v: number): string {
  const hh = ((h % 360) + 360) % 360;
  const ss = clamp01(s);
  const vv = clamp01(v);
  const c = vv * ss;
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
  const m = vv - c;

  let r1 = 0;
  let g1 = 0;
  let b1 = 0;
  if (hh < 60) {
    r1 = c;
    g1 = x;
  } else if (hh < 120) {
    r1 = x;
    g1 = c;
  } else if (hh < 180) {
    g1 = c;
    b1 = x;
  } else if (hh < 240) {
    g1 = x;
    b1 = c;
  } else if (hh < 300) {
    r1 = x;
    b1 = c;
  } else {
    r1 = c;
    b1 = x;
  }

  const toByte = (val: number) =>
    Math.max(0, Math.min(255, Math.round((val + m) * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(r1)}${toByte(g1)}${toByte(b1)}`;
}

export const HsvColorWheel: React.FC<HsvColorWheelProps> = ({
  color,
  onChange,
  size = 172,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ringCacheRef = useRef<{
    size: number;
    dpr: number;
    canvas: HTMLCanvasElement;
  } | null>(null);
  const dragModeRef = useRef<'ring' | 'square' | null>(null);

  const [hsv, setHsv] = useState<HsvTuple>(() => hexToHsv(color, 210));
  const hsvRef = useRef<HsvTuple>(hsv);
  hsvRef.current = hsv;

  // Sync when external color prop changes (e.g. swatch click, eyedropper, hex input)
  useEffect(() => {
    const curHex = hsvToHex(hsvRef.current.h, hsvRef.current.s, hsvRef.current.v);
    const nextNorm = normalizeHex(color);
    if (curHex !== nextNorm) {
      const next = hexToHsv(nextNorm, hsvRef.current.h);
      hsvRef.current = next;
      setHsv(next);
    }
  }, [color]);

  // Geometry metrics (in CSS pixels)
  const cx = size * 0.5;
  const cy = size * 0.5;
  const outerR = size * 0.5 - 3;
  const ringThickness = Math.max(14, Math.round(size * 0.115));
  const innerR = outerR - ringThickness;
  const svMargin = 5;
  const svHalf = Math.floor((innerR - svMargin) * Math.SQRT1_2);
  const svLeft = cx - svHalf;
  const svTop = cy - svHalf;
  const svSize = svHalf * 2;

  // Render static Hue ring cache + dynamic SV square + handles
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const pixelW = Math.round(size * dpr);
    const pixelH = Math.round(size * dpr);
    if (canvas.width !== pixelW || canvas.height !== pixelH) {
      canvas.width = pixelW;
      canvas.height = pixelH;
    }

    // Build / reuse cached outer Hue ring offscreen canvas
    let ringCache = ringCacheRef.current;
    if (!ringCache || ringCache.size !== size || ringCache.dpr !== dpr) {
      const off = document.createElement('canvas');
      off.width = pixelW;
      off.height = pixelH;
      const oCtx = off.getContext('2d');
      if (oCtx) {
        const img = oCtx.createImageData(pixelW, pixelH);
        const data = img.data;
        const pCx = cx * dpr;
        const pCy = cy * dpr;
        const pOuter = outerR * dpr;
        const pInner = innerR * dpr;

        for (let py = 0; py < pixelH; py++) {
          const dy = py + 0.5 - pCy;
          const dy2 = dy * dy;
          const row = py * pixelW * 4;
          for (let px = 0; px < pixelW; px++) {
            const dx = px + 0.5 - pCx;
            const dist = Math.sqrt(dx * dx + dy2);
            if (dist < pInner - 1 || dist > pOuter + 1) continue;

            // Smooth 1px anti-aliasing on both edges of the hue ring
            let alpha = 1;
            if (dist > pOuter - 0.5) {
              alpha = Math.max(0, Math.min(1, pOuter + 0.5 - dist));
            } else if (dist < pInner + 0.5) {
              alpha = Math.max(0, Math.min(1, dist - (pInner - 0.5)));
            }
            if (alpha <= 0) continue;

            let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
            if (deg < 0) deg += 360;
            const sector = deg / 60;
            const i = Math.floor(sector) % 6;
            const f = sector - Math.floor(sector);
            let r = 0;
            let g = 0;
            let b = 0;
            if (i === 0) {
              r = 1;
              g = f;
            } else if (i === 1) {
              r = 1 - f;
              g = 1;
            } else if (i === 2) {
              g = 1;
              b = f;
            } else if (i === 3) {
              g = 1 - f;
              b = 1;
            } else if (i === 4) {
              r = f;
              b = 1;
            } else {
              r = 1;
              b = 1 - f;
            }
            const idx = row + px * 4;
            data[idx] = Math.round(r * 255);
            data[idx + 1] = Math.round(g * 255);
            data[idx + 2] = Math.round(b * 255);
            data[idx + 3] = Math.round(alpha * 255);
          }
        }
        oCtx.putImageData(img, 0, 0);
      }
      ringCache = {size, dpr, canvas: off};
      ringCacheRef.current = ringCache;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, pixelW, pixelH);
    ctx.drawImage(ringCache.canvas, 0, 0);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Subtle crisp border around Hue ring
    ctx.strokeStyle = 'rgba(24, 24, 27, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2);
    ctx.stroke();

    // Inner SV square: white -> pure hue horizontally, transparent -> black vertically
    const pureHueHex = hsvToHex(hsv.h, 1, 1);
    ctx.save();
    ctx.beginPath();
    ctx.rect(svLeft, svTop, svSize, svSize);
    ctx.clip();

    ctx.fillStyle = pureHueHex;
    ctx.fillRect(svLeft, svTop, svSize, svSize);

    const satGrad = ctx.createLinearGradient(svLeft, svTop, svLeft + svSize, svTop);
    satGrad.addColorStop(0, '#ffffff');
    satGrad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = satGrad;
    ctx.fillRect(svLeft, svTop, svSize, svSize);

    const valGrad = ctx.createLinearGradient(svLeft, svTop, svLeft, svTop + svSize);
    valGrad.addColorStop(0, 'rgba(0,0,0,0)');
    valGrad.addColorStop(1, '#000000');
    ctx.fillStyle = valGrad;
    ctx.fillRect(svLeft, svTop, svSize, svSize);
    ctx.restore();

    // Subtle SV square border
    ctx.strokeStyle = 'rgba(24, 24, 27, 0.16)';
    ctx.lineWidth = 1;
    ctx.strokeRect(svLeft + 0.5, svTop + 0.5, svSize - 1, svSize - 1);

    // Hue ring handle
    const hueRad = (hsv.h * Math.PI) / 180;
    const midR = (innerR + outerR) * 0.5;
    const hx = cx + Math.cos(hueRad) * midR;
    const hy = cy + Math.sin(hueRad) * midR;

    ctx.save();
    ctx.beginPath();
    ctx.arc(hx, hy, ringThickness * 0.38, 0, Math.PI * 2);
    ctx.fillStyle = pureHueHex;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(24, 24, 27, 0.55)';
    ctx.stroke();
    ctx.restore();

    // SV square handle
    const sx = svLeft + clamp01(hsv.s) * svSize;
    const sy = svTop + (1 - clamp01(hsv.v)) * svSize;
    const activeHex = hsvToHex(hsv.h, hsv.s, hsv.v);

    ctx.save();
    ctx.beginPath();
    ctx.arc(sx, sy, 6, 0, Math.PI * 2);
    ctx.fillStyle = activeHex;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(24, 24, 27, 0.65)';
    ctx.stroke();
    ctx.restore();
  }, [hsv, size, cx, cy, outerR, innerR, ringThickness, svLeft, svTop, svSize]);

  const applyPointer = useCallback(
    (clientX: number, clientY: number, mode: 'ring' | 'square') => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      const y = clientY - rect.top;

      let next: HsvTuple;
      if (mode === 'ring') {
        let deg = (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
        if (deg < 0) deg += 360;
        next = {h: deg, s: hsvRef.current.s, v: hsvRef.current.v};
      } else {
        const s = clamp01((x - svLeft) / svSize);
        const v = clamp01(1 - (y - svTop) / svSize);
        next = {h: hsvRef.current.h, s, v};
      }
      hsvRef.current = next;
      setHsv(next);
      onChange(hsvToHex(next.h, next.s, next.v));
    },
    [cx, cy, onChange, svLeft, svTop, svSize]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const dist = Math.hypot(x - cx, y - cy);

    let mode: 'ring' | 'square' | null = null;
    if (dist >= innerR - 3 && dist <= outerR + 6) {
      mode = 'ring';
    } else if (
      x >= svLeft - 4 &&
      x <= svLeft + svSize + 4 &&
      y >= svTop - 4 &&
      y <= svTop + svSize + 4
    ) {
      mode = 'square';
    }
    if (!mode) return;

    dragModeRef.current = mode;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic capture failures
    }
    applyPointer(e.clientX, e.clientY, mode);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const mode = dragModeRef.current;
    if (!mode) return;
    e.preventDefault();
    applyPointer(e.clientX, e.clientY, mode);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragModeRef.current) return;
    dragModeRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore
    }
  };

  return (
    <div className="flex flex-col items-center">
      <canvas
        ref={canvasRef}
        style={{width: size, height: size}}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        aria-label="HSVカラーホイール"
        className="touch-none select-none cursor-crosshair block"
      />
    </div>
  );
};
