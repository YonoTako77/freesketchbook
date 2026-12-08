import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  Italic,
  Pipette,
  Type,
  X,
} from 'lucide-react';
import {
  DEFAULT_TEXT_RENDER_SETTINGS,
  TEXT_FONT_PRESETS,
  TextAlign,
  TextRenderSettings,
  renderTextToCanvas,
} from '../engine/textRenderer';

interface TextInsertModalProps {
  isOpen: boolean;
  defaultColor: string;
  activeLayerName: string;
  onPlaceText: (
    canvas: HTMLCanvasElement,
    logicalWidth: number,
    logicalHeight: number,
    label: string
  ) => void;
  onClose: () => void;
}

export const TextInsertModal: React.FC<TextInsertModalProps> = ({
  isOpen,
  defaultColor,
  activeLayerName,
  onPlaceText,
  onClose,
}) => {
  const [settings, setSettings] = useState<TextRenderSettings>(() => ({
    ...DEFAULT_TEXT_RENDER_SETTINGS,
    color: defaultColor,
  }));
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Sync brush color when opening fresh if text is currently empty
  useEffect(() => {
    if (!isOpen) return;
    setSettings((prev) =>
      prev.text.trim().length === 0 ? {...prev, color: defaultColor} : prev
    );
    const id = window.setTimeout(() => {
      textareaRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(id);
  }, [isOpen, defaultColor]);

  const rendered = useMemo(() => {
    if (!isOpen) return null;
    return renderTextToCanvas(settings);
  }, [isOpen, settings]);

  // Draw crisp aspect-fitted live preview
  useEffect(() => {
    if (!isOpen) return;
    const dst = previewCanvasRef.current;
    if (!dst) return;
    const boxW = 360;
    const boxH = 260;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    dst.width = Math.round(boxW * dpr);
    dst.height = Math.round(boxH * dpr);
    const ctx = dst.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, boxW, boxH);

    // Subtle studio checkerboard background
    const cell = 12;
    for (let y = 0; y < boxH; y += cell) {
      for (let x = 0; x < boxW; x += cell) {
        ctx.fillStyle =
          ((Math.floor(x / cell) + Math.floor(y / cell)) & 1) === 0
            ? '#ffffff'
            : '#f1f5f9';
        ctx.fillRect(x, y, cell, cell);
      }
    }

    if (!rendered) return;

    const pad = 16;
    const maxW = boxW - pad * 2;
    const maxH = boxH - pad * 2;
    const scale = Math.min(
      1,
      maxW / Math.max(1, rendered.logicalWidth),
      maxH / Math.max(1, rendered.logicalHeight)
    );
    const drawW = rendered.logicalWidth * scale;
    const drawH = rendered.logicalHeight * scale;
    const dx = (boxW - drawW) * 0.5;
    const dy = (boxH - drawH) * 0.5;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(rendered.canvas, dx, dy, drawW, drawH);
  }, [isOpen, rendered]);

  const handleConfirm = () => {
    const result = renderTextToCanvas(settings);
    if (!result) return;
    const singleLine = settings.text.trim().replace(/\s+/g, ' ').slice(0, 16);
    onPlaceText(
      result.canvas,
      result.logicalWidth,
      result.logicalHeight,
      singleLine
    );
  };

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        const result = renderTextToCanvas(settings);
        if (result) {
          const singleLine = settings.text.trim().replace(/\s+/g, ' ').slice(0, 16);
          onPlaceText(
            result.canvas,
            result.logicalWidth,
            result.logicalHeight,
            singleLine
          );
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, onPlaceText, settings]);

  if (!isOpen) return null;

  const canPlace = settings.text.trim().length > 0;
  const isVertical = settings.writingMode === 'vertical';

  const alignLabels: Record<TextAlign, string> = isVertical
    ? {left: '上揃え', center: '中央揃え', right: '下揃え'}
    : {left: '左揃え', center: '中央揃え', right: '右揃え'};

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-zinc-950/45 backdrop-blur-[2px] p-3 sm:p-5"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="テキストを挿入"
        className="w-full max-w-[780px] max-h-[92vh] bg-white rounded-2xl border border-zinc-200 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-100 bg-zinc-50/70">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-lg bg-zinc-900 text-white flex items-center justify-center shrink-0">
              <Type className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[14px] font-bold text-zinc-900 leading-tight">
                テキストを挿入
              </h2>
              <p className="text-[11px] text-zinc-500 truncate">
                配置先: {activeLayerName}（配置後に位置・サイズ・回転・自由変形が可能）
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="閉じる"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/70 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 grid grid-cols-1 md:grid-cols-[1.05fr_1fr] gap-4">
          {/* Left: Live Preview & Text Input */}
          <div className="flex flex-col gap-3 min-w-0">
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[11px] font-semibold text-zinc-600">
                  プレビュー
                </span>
                <span className="text-[11px] text-zinc-400 tabular-nums">
                  {rendered
                    ? `${rendered.logicalWidth} × ${rendered.logicalHeight} px`
                    : '文字を入力してください'}
                </span>
              </div>
              <div className="relative rounded-xl border border-zinc-200 overflow-hidden bg-zinc-100 aspect-[360/260] w-full flex items-center justify-center">
                <canvas
                  ref={previewCanvasRef}
                  className="w-full h-full block object-contain"
                />
                {!rendered && (
                  <span className="pointer-events-none absolute text-[12px] text-zinc-400 font-medium">
                    ここにプレビューが表示されます
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label
                htmlFor="text-insert-input"
                className="text-[11px] font-semibold text-zinc-600"
              >
                テキスト内容（改行で複数行・複数列）
              </label>
              <textarea
                id="text-insert-input"
                ref={textareaRef}
                value={settings.text}
                onChange={(e) =>
                  setSettings((prev) => ({...prev, text: e.target.value}))
                }
                rows={4}
                placeholder="セリフやタイトルを入力..."
                className="w-full rounded-xl border border-zinc-300 bg-white px-3 py-2 text-[13px] text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 resize-y"
              />
            </div>
          </div>

          {/* Right: Typography Controls */}
          <div className="flex flex-col gap-3 min-w-0">
            {/* Writing Mode */}
            <div>
              <span className="block text-[11px] font-semibold text-zinc-600 mb-1.5">
                書字方向
              </span>
              <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-zinc-100">
                <button
                  type="button"
                  onClick={() =>
                    setSettings((prev) => ({...prev, writingMode: 'horizontal'}))
                  }
                  className={`h-8 rounded-lg text-[12px] font-semibold transition-colors ${
                    !isVertical
                      ? 'bg-white text-zinc-900 shadow-xs'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  横書き
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setSettings((prev) => ({...prev, writingMode: 'vertical'}))
                  }
                  className={`h-8 rounded-lg text-[12px] font-semibold transition-colors ${
                    isVertical
                      ? 'bg-white text-zinc-900 shadow-xs'
                      : 'text-zinc-600 hover:text-zinc-900'
                  }`}
                >
                  縦書き（縦組み補正）
                </button>
              </div>
            </div>

            {/* Font Family & Weight/Style/Align */}
            <div className="grid grid-cols-1 gap-2">
              <div>
                <label
                  htmlFor="text-font-select"
                  className="block text-[11px] font-semibold text-zinc-600 mb-1"
                >
                  書体
                </label>
                <select
                  id="text-font-select"
                  value={settings.fontFamily}
                  onChange={(e) =>
                    setSettings((prev) => ({...prev, fontFamily: e.target.value}))
                  }
                  className="w-full h-9 rounded-xl border border-zinc-300 bg-white px-2.5 text-[12px] text-zinc-900 focus:outline-none focus:border-blue-500"
                >
                  {TEXT_FONT_PRESETS.map((preset) => (
                    <option key={preset.id} value={preset.family}>
                      {preset.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setSettings((prev) => ({...prev, bold: !prev.bold}))
                    }
                    title="太字"
                    aria-pressed={settings.bold}
                    className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-colors ${
                      settings.bold
                        ? 'bg-zinc-900 text-white border-zinc-900'
                        : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                    }`}
                  >
                    <Bold className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSettings((prev) => ({...prev, italic: !prev.italic}))
                    }
                    title="斜体"
                    aria-pressed={settings.italic}
                    className={`w-8 h-8 rounded-lg border flex items-center justify-center transition-colors ${
                      settings.italic
                        ? 'bg-zinc-900 text-white border-zinc-900'
                        : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-100'
                    }`}
                  >
                    <Italic className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-1 bg-zinc-100 p-0.5 rounded-lg">
                  {(
                    [
                      {id: 'left', icon: AlignLeft},
                      {id: 'center', icon: AlignCenter},
                      {id: 'right', icon: AlignRight},
                    ] as const
                  ).map(({id, icon: Icon}) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() =>
                        setSettings((prev) => ({...prev, align: id}))
                      }
                      title={alignLabels[id]}
                      aria-label={alignLabels[id]}
                      aria-pressed={settings.align === id}
                      className={`w-8 h-7 rounded-md flex items-center justify-center transition-colors ${
                        settings.align === id
                          ? 'bg-white text-zinc-900 shadow-xs'
                          : 'text-zinc-500 hover:text-zinc-900'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Sliders: Size, Line Height, Letter Spacing */}
            <div className="space-y-2.5 rounded-xl border border-zinc-200/80 bg-zinc-50/60 p-3">
              <div>
                <div className="flex items-center justify-between text-[11px] mb-1">
                  <span className="font-semibold text-zinc-600">文字サイズ</span>
                  <span className="font-mono text-zinc-800 tabular-nums">
                    {settings.fontSize} px
                  </span>
                </div>
                <input
                  type="range"
                  min={16}
                  max={260}
                  step={2}
                  value={settings.fontSize}
                  onChange={(e) =>
                    setSettings((prev) => ({
                      ...prev,
                      fontSize: Number(e.target.value),
                    }))
                  }
                  className="w-full accent-blue-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="font-semibold text-zinc-600">
                      {isVertical ? '列間' : '行間'}
                    </span>
                    <span className="font-mono text-zinc-800 tabular-nums">
                      {settings.lineHeight.toFixed(2)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1.0}
                    max={2.4}
                    step={0.05}
                    value={settings.lineHeight}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        lineHeight: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-blue-600"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-[11px] mb-1">
                    <span className="font-semibold text-zinc-600">字間</span>
                    <span className="font-mono text-zinc-800 tabular-nums">
                      {settings.letterSpacing > 0
                        ? `+${settings.letterSpacing}`
                        : settings.letterSpacing}{' '}
                      px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-8}
                    max={40}
                    step={1}
                    value={settings.letterSpacing}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        letterSpacing: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-blue-600"
                  />
                </div>
              </div>
            </div>

            {/* Color & Outline */}
            <div className="space-y-2.5 rounded-xl border border-zinc-200/80 bg-zinc-50/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-[11px] font-semibold text-zinc-700 cursor-pointer">
                  <span>文字色</span>
                  <input
                    type="color"
                    value={settings.color}
                    onChange={(e) =>
                      setSettings((prev) => ({...prev, color: e.target.value}))
                    }
                    className="w-7 h-7 rounded-md border border-zinc-300 bg-white cursor-pointer"
                  />
                  <span className="font-mono text-[10px] text-zinc-500 uppercase">
                    {settings.color}
                  </span>
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setSettings((prev) => ({...prev, color: defaultColor}))
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold text-zinc-700 bg-white border border-zinc-200 hover:bg-zinc-100 transition-colors"
                >
                  <Pipette className="w-3 h-3" />
                  描画色を使用
                </button>
              </div>

              <div className="pt-2 border-t border-zinc-200/70 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="flex items-center gap-2 text-[11px] font-semibold text-zinc-700 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={settings.outlineEnabled}
                      onChange={(e) =>
                        setSettings((prev) => ({
                          ...prev,
                          outlineEnabled: e.target.checked,
                        }))
                      }
                      className="rounded border-zinc-300 accent-blue-600"
                    />
                    <span>縁取り（袋文字）</span>
                  </label>
                  {settings.outlineEnabled && (
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={settings.outlineColor}
                        onChange={(e) =>
                          setSettings((prev) => ({
                            ...prev,
                            outlineColor: e.target.value,
                          }))
                        }
                        className="w-6 h-6 rounded border border-zinc-300 bg-white cursor-pointer"
                      />
                      <span className="font-mono text-[10px] text-zinc-600 tabular-nums">
                        {settings.outlineWidth}px
                      </span>
                    </div>
                  )}
                </div>
                {settings.outlineEnabled && (
                  <input
                    type="range"
                    min={1}
                    max={20}
                    step={1}
                    value={settings.outlineWidth}
                    onChange={(e) =>
                      setSettings((prev) => ({
                        ...prev,
                        outlineWidth: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-blue-600"
                  />
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-t border-zinc-100 bg-zinc-50/70">
          <span className="text-[11px] text-zinc-400 hidden sm:inline">
            Ctrl / Cmd + Enter で即座に配置
          </span>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-xl text-[12px] font-semibold text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/70 transition-colors"
            >
              キャンセル
            </button>
            <button
              type="button"
              disabled={!canPlace}
              onClick={handleConfirm}
              className="h-9 px-4 rounded-xl text-[12px] font-semibold bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-40 disabled:pointer-events-none flex items-center gap-1.5 shadow-xs transition-colors"
            >
              <Check className="w-3.5 h-3.5" />
              キャンバスに配置
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
