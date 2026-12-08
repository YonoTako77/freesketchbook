import React, {useCallback, useEffect, useRef, useState} from 'react';
import {GripHorizontal, X} from 'lucide-react';
import {DockPosition, PRESET_SWATCHES} from '../types/board';
import {HsvColorWheel} from './HsvColorWheel';

interface ColorPickerWindowProps {
  isOpen: boolean;
  color: string;
  recentColors: readonly string[];
  dockPosition: DockPosition;
  shortcutHint?: string;
  onChangeColor: (hex: string) => void;
  onClose: () => void;
}

const WINDOW_WIDTH = 248;
const WINDOW_APPROX_HEIGHT = 412;

function normalizeHexInput(raw: string): string | null {
  const cleaned = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toLowerCase()}`;
  }
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    return `#${cleaned[0]}${cleaned[0]}${cleaned[1]}${cleaned[1]}${cleaned[2]}${cleaned[2]}`.toLowerCase();
  }
  return null;
}

function clampPosition(
  x: number,
  y: number
): {
  x: number;
  y: number;
} {
  if (typeof window === 'undefined') return {x, y};
  const maxX = Math.max(8, window.innerWidth - WINDOW_WIDTH - 8);
  const maxY = Math.max(8, window.innerHeight - 120);
  return {
    x: Math.max(8, Math.min(maxX, x)),
    y: Math.max(8, Math.min(maxY, y)),
  };
}

export const ColorPickerWindow: React.FC<ColorPickerWindowProps> = ({
  isOpen,
  color,
  recentColors,
  dockPosition,
  shortcutHint,
  onChangeColor,
  onClose,
}) => {
  const [pos, setPos] = useState<{x: number; y: number}>(() => {
    if (typeof window === 'undefined') return {x: 20, y: 76};
    const preferLeft = dockPosition === 'right';
    const initX = preferLeft
      ? 20
      : Math.max(16, window.innerWidth - WINDOW_WIDTH - 20);
    const initY =
      dockPosition === 'top'
        ? 86
        : Math.max(
            20,
            Math.min(76, window.innerHeight - WINDOW_APPROX_HEIGHT - 24)
          );
    return clampPosition(initX, initY);
  });

  const [hexDraft, setHexDraft] = useState<string>(() => color.toUpperCase());
  const isEditingHexRef = useRef(false);

  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  } | null>(null);

  useEffect(() => {
    if (!isEditingHexRef.current) {
      setHexDraft(color.toUpperCase());
    }
  }, [color]);

  // Keep window inside viewport on resize
  useEffect(() => {
    const onResize = () => {
      setPos((prev) => clampPosition(prev.x, prev.y));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const handleHeaderPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button === 2) return;
      e.preventDefault();
      e.stopPropagation();
      dragRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        origX: pos.x,
        origY: pos.y,
      };
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    },
    [pos.x, pos.y]
  );

  const handleHeaderPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      e.preventDefault();
      const next = clampPosition(
        drag.origX + (e.clientX - drag.startX),
        drag.origY + (e.clientY - drag.startY)
      );
      setPos(next);
    },
    []
  );

  const handleHeaderPointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      dragRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
    },
    []
  );

  const commitHexDraft = useCallback(
    (raw: string) => {
      const normalized = normalizeHexInput(raw);
      if (normalized) {
        onChangeColor(normalized);
        setHexDraft(normalized.toUpperCase());
      } else {
        setHexDraft(color.toUpperCase());
      }
    },
    [color, onChangeColor]
  );

  if (!isOpen) return null;

  const trimmedRecents = recentColors.slice(0, 12);

  return (
    <section
      aria-label="カラー小窓"
      data-ui-overlay="true"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      style={{
        left: `${pos.x}px`,
        top: `${pos.y}px`,
        width: `${WINDOW_WIDTH}px`,
      }}
      className="fixed z-[33] rounded-2xl bg-white/96 backdrop-blur-md border border-zinc-200/90 shadow-xl shadow-zinc-900/12 text-zinc-900 select-none overflow-hidden"
    >
      {/* Draggable Header Bar */}
      <div
        onPointerDown={handleHeaderPointerDown}
        onPointerMove={handleHeaderPointerMove}
        onPointerUp={handleHeaderPointerUp}
        onPointerCancel={handleHeaderPointerUp}
        className="flex items-center justify-between gap-2 px-3 py-2 border-b border-zinc-100 bg-zinc-50/90 cursor-grab active:cursor-grabbing touch-none"
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <GripHorizontal className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
          <span
            className="w-3 h-3 rounded-full border border-black/15 shrink-0"
            style={{backgroundColor: color}}
            aria-hidden="true"
          />
          <span className="text-xs font-semibold text-zinc-800 truncate">
            カラー
          </span>
          {shortcutHint && (
            <span className="text-[10px] font-mono text-zinc-400 truncate">
              {shortcutHint}
            </span>
          )}
        </div>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onClose}
          aria-label="カラー小窓を閉じる"
          className="w-6 h-6 flex items-center justify-center rounded-md text-zinc-400 hover:text-zinc-900 hover:bg-zinc-200/70 transition-colors shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Body: HSV Wheel + Live Swatch / HEX Input + Presets + Recent Colors */}
      <div className="p-3 space-y-3">
        {/* HSV Hue Ring + SV Square */}
        <div className="flex justify-center">
          <HsvColorWheel color={color} onChange={onChangeColor} size={184} />
        </div>

        {/* Live Color Preview + Editable HEX Input */}
        <div className="flex items-center gap-2">
          <label
            className="relative w-8 h-8 rounded-lg border border-zinc-300/90 shadow-inner shrink-0 cursor-pointer overflow-hidden"
            style={{backgroundColor: color}}
            title="OSカラーピッカーを開く"
          >
            <input
              type="color"
              value={normalizeHexInput(color) ?? '#18181b'}
              onChange={(e) => onChangeColor(e.target.value)}
              aria-label="システムカラーピッカー"
              className="sr-only"
            />
          </label>
          <div className="flex-1 flex items-center rounded-lg border border-zinc-200 bg-zinc-50 px-2 h-8 focus-within:border-zinc-900 focus-within:bg-white transition-colors">
            <span className="text-[11px] font-mono text-zinc-400 mr-1 select-none">
              HEX
            </span>
            <input
              type="text"
              value={hexDraft}
              spellCheck={false}
              autoComplete="off"
              aria-label="HEXカラーコード"
              onFocus={() => {
                isEditingHexRef.current = true;
              }}
              onChange={(e) => {
                const v = e.target.value;
                setHexDraft(v);
                const norm = normalizeHexInput(v);
                if (norm) {
                  onChangeColor(norm);
                }
              }}
              onBlur={() => {
                isEditingHexRef.current = false;
                commitHexDraft(hexDraft);
              }}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === 'Enter') {
                  isEditingHexRef.current = false;
                  commitHexDraft(hexDraft);
                  (e.currentTarget as HTMLInputElement).blur();
                } else if (e.key === 'Escape') {
                  isEditingHexRef.current = false;
                  setHexDraft(color.toUpperCase());
                  (e.currentTarget as HTMLInputElement).blur();
                }
              }}
              className="w-full bg-transparent font-mono tabular-nums text-xs font-medium text-zinc-900 focus:outline-none uppercase"
            />
          </div>
        </div>

        {/* 12 Preset Swatches */}
        <div className="space-y-1.5">
          <div className="text-[10px] font-semibold text-zinc-500 tracking-wide">
            プリセット
          </div>
          <div className="grid grid-cols-6 gap-1.5">
            {PRESET_SWATCHES.map((swatch) => {
              const selected = color.toLowerCase() === swatch.toLowerCase();
              return (
                <button
                  key={swatch}
                  type="button"
                  onClick={() => onChangeColor(swatch)}
                  aria-label={`プリセット色 ${swatch}`}
                  title={swatch.toUpperCase()}
                  className={`w-7 h-7 rounded-full border transition-transform active:scale-90 ${
                    selected
                      ? 'ring-2 ring-offset-1 ring-zinc-900 border-zinc-400 scale-105'
                      : 'border-zinc-300/80 hover:scale-105'
                  }`}
                  style={{backgroundColor: swatch}}
                />
              );
            })}
          </div>
        </div>

        {/* Recent Colors (up to 12) */}
        {trimmedRecents.length > 0 && (
          <div className="space-y-1.5 pt-1 border-t border-zinc-100">
            <div className="flex items-center justify-between text-[10px] text-zinc-500">
              <span className="font-semibold tracking-wide">最近使った色</span>
              <span className="font-mono tabular-nums">
                {trimmedRecents.length}/12
              </span>
            </div>
            <div className="grid grid-cols-6 gap-1.5">
              {trimmedRecents.map((swatch, idx) => {
                const selected = color.toLowerCase() === swatch.toLowerCase();
                return (
                  <button
                    key={`${swatch}-${idx}`}
                    type="button"
                    onClick={() => onChangeColor(swatch)}
                    aria-label={`最近使った色 ${swatch}`}
                    title={swatch.toUpperCase()}
                    className={`w-7 h-7 rounded-full border transition-transform active:scale-90 ${
                      selected
                        ? 'ring-2 ring-offset-1 ring-zinc-900 border-zinc-400 scale-105'
                        : 'border-zinc-300/80 hover:scale-105'
                    }`}
                    style={{backgroundColor: swatch}}
                  />
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
};
