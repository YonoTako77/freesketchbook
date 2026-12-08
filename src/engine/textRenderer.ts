export type TextWritingMode = 'horizontal' | 'vertical';
export type TextAlign = 'left' | 'center' | 'right';

export interface TextRenderSettings {
  text: string;
  writingMode: TextWritingMode;
  fontFamily: string;
  fontSize: number;
  color: string;
  bold: boolean;
  italic: boolean;
  lineHeight: number;
  letterSpacing: number;
  align: TextAlign;
  outlineEnabled: boolean;
  outlineColor: string;
  outlineWidth: number;
}

export interface TextFontPreset {
  id: string;
  label: string;
  family: string;
}

export const TEXT_FONT_PRESETS: readonly TextFontPreset[] = [
  {
    id: 'gothic',
    label: 'ゴシック',
    family:
      '"Hiragino Kaku Gothic ProN", "Yu Gothic", "Meiryo", "Noto Sans JP", sans-serif',
  },
  {
    id: 'mincho',
    label: '明朝',
    family:
      '"Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", "Times New Roman", serif',
  },
  {
    id: 'rounded',
    label: '丸ゴシック',
    family:
      '"Hiragino Maru Gothic ProN", "Rounded Mplus 1c", "Yu Gothic", sans-serif',
  },
  {
    id: 'mono',
    label: '等幅',
    family:
      '"SFMono-Regular", "Consolas", "Osaka-Mono", "Menlo", monospace',
  },
  {
    id: 'handwriting',
    label: '手書き風',
    family:
      '"Klee One", "Hiragino Mincho ProN", "Segoe Script", "Comic Sans MS", cursive',
  },
];

export const DEFAULT_TEXT_RENDER_SETTINGS: TextRenderSettings = {
  text: '',
  writingMode: 'horizontal',
  fontFamily: TEXT_FONT_PRESETS[0].family,
  fontSize: 64,
  color: '#18181b',
  bold: false,
  italic: false,
  lineHeight: 1.4,
  letterSpacing: 0,
  align: 'left',
  outlineEnabled: false,
  outlineColor: '#ffffff',
  outlineWidth: 6,
};

/** Characters rotated 90° clockwise in Japanese vertical typesetting */
const VERTICAL_ROTATE_CHARS = new Set(
  Array.from(
    '「」『』（）()【】〈〉《》〔〕［］[]｛｝{}ー－—―〜～…‥=＝:：;；→←↑↓ｰ-~─━/／\\＼|｜<>＜＞'
  )
);

/** Punctuation shifted to the upper-right quadrant in vertical typesetting */
const VERTICAL_PUNCTUATION_CHARS = new Set(Array.from('、。，．'));

/** Small kana given a subtle upper-right optical offset in vertical typesetting */
const VERTICAL_SMALL_KANA_CHARS = new Set(
  Array.from('ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮヵヶ')
);

export interface RenderedTextResult {
  canvas: HTMLCanvasElement;
  logicalWidth: number;
  logicalHeight: number;
}

function buildFontString(settings: TextRenderSettings): string {
  const style = settings.italic ? 'italic ' : '';
  const weight = settings.bold ? '700 ' : '400 ';
  return `${style}${weight}${Math.max(8, settings.fontSize)}px ${settings.fontFamily}`;
}

function measureHorizontalLineWidth(
  ctx: CanvasRenderingContext2D,
  line: string,
  letterSpacing: number
): number {
  const chars = Array.from(line);
  if (chars.length === 0) return 0;
  if (Math.abs(letterSpacing) < 0.01) {
    return ctx.measureText(line).width;
  }
  let width = 0;
  for (let i = 0; i < chars.length; i++) {
    width += ctx.measureText(chars[i]).width;
    if (i < chars.length - 1) width += letterSpacing;
  }
  return Math.max(0, width);
}

function drawHorizontalLine(
  ctx: CanvasRenderingContext2D,
  line: string,
  x: number,
  y: number,
  letterSpacing: number,
  mode: 'fill' | 'stroke'
): void {
  if (Math.abs(letterSpacing) < 0.01) {
    if (mode === 'stroke') {
      ctx.strokeText(line, x, y);
    } else {
      ctx.fillText(line, x, y);
    }
    return;
  }
  const chars = Array.from(line);
  let cursorX = x;
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    if (mode === 'stroke') {
      ctx.strokeText(ch, cursorX, y);
    } else {
      ctx.fillText(ch, cursorX, y);
    }
    cursorX += ctx.measureText(ch).width + letterSpacing;
  }
}

/**
 * Renders horizontal or authentic Japanese vertical text (with glyph rotation,
 * punctuation shift, small-kana optical offset, and optional round stroke outline)
 * onto an offscreen canvas ready for live preview or floating canvas placement.
 */
export function renderTextToCanvas(
  settings: TextRenderSettings
): RenderedTextResult | null {
  const rawText = settings.text.replace(/\r\n/g, '\n');
  if (rawText.trim().length === 0) return null;

  const lines = rawText.split('\n');
  const fontSize = Math.max(10, Math.min(360, settings.fontSize));
  const lineHeight = Math.max(0.9, Math.min(3.0, settings.lineHeight));
  const letterSpacing = Math.max(-20, Math.min(80, settings.letterSpacing));
  const outlinePad =
    settings.outlineEnabled && settings.outlineWidth > 0
      ? Math.ceil(settings.outlineWidth) + 2
      : 0;
  const italicPad = settings.italic ? Math.ceil(fontSize * 0.22) : 0;
  const basePad = Math.max(10, Math.ceil(fontSize * 0.22)) + outlinePad + italicPad;

  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) return null;
  const fontStr = buildFontString({...settings, fontSize});
  mCtx.font = fontStr;

  let logicalWidth = 0;
  let logicalHeight = 0;

  if (settings.writingMode === 'horizontal') {
    const lineWidths = lines.map((line) =>
      measureHorizontalLineWidth(mCtx, line, letterSpacing)
    );
    const maxLineW = Math.max(fontSize * 0.5, ...lineWidths);
    const lineStep = fontSize * lineHeight;
    const totalTextH =
      lines.length === 1
        ? fontSize * 1.15
        : (lines.length - 1) * lineStep + fontSize * 1.15;

    logicalWidth = Math.ceil(maxLineW + basePad * 2);
    logicalHeight = Math.ceil(totalTextH + basePad * 2);

    const maxDim = 2400;
    const dpr = Math.min(
      2,
      maxDim / Math.max(1, logicalWidth),
      maxDim / Math.max(1, logicalHeight)
    );
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(logicalWidth * dpr));
    canvas.height = Math.max(1, Math.round(logicalHeight * dpr));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.scale(dpr, dpr);
    ctx.font = fontStr;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    const drawPass = (mode: 'fill' | 'stroke') => {
      if (mode === 'stroke') {
        ctx.strokeStyle = settings.outlineColor;
        ctx.lineWidth = settings.outlineWidth * 2;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        ctx.miterLimit = 2;
      } else {
        ctx.fillStyle = settings.color;
      }

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.length === 0) continue;
        const lw = lineWidths[i];
        let x = basePad;
        if (settings.align === 'center') {
          x = basePad + (maxLineW - lw) * 0.5;
        } else if (settings.align === 'right') {
          x = basePad + (maxLineW - lw);
        }
        const y = basePad + fontSize * 0.58 + i * lineStep;
        drawHorizontalLine(ctx, line, x, y, letterSpacing, mode);
      }
    };

    if (settings.outlineEnabled && settings.outlineWidth > 0) {
      drawPass('stroke');
    }
    drawPass('fill');

    return {canvas, logicalWidth, logicalHeight};
  }

  // Authentic vertical typesetting (columns right-to-left, glyphs top-to-bottom)
  const columns = lines.map((line) => Array.from(line));
  const charStep = Math.max(fontSize * 0.5, fontSize + letterSpacing);
  const colStep = fontSize * lineHeight;

  const colHeights = columns.map((chars) =>
    chars.length === 0 ? 0 : (chars.length - 1) * charStep + fontSize
  );
  const maxColH = Math.max(fontSize, ...colHeights);
  const totalColsW =
    columns.length === 1
      ? fontSize
      : (columns.length - 1) * colStep + fontSize;

  logicalWidth = Math.ceil(totalColsW + basePad * 2);
  logicalHeight = Math.ceil(maxColH + basePad * 2);

  const maxDim = 2400;
  const dpr = Math.min(
    2,
    maxDim / Math.max(1, logicalWidth),
    maxDim / Math.max(1, logicalHeight)
  );
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(logicalWidth * dpr));
  canvas.height = Math.max(1, Math.round(logicalHeight * dpr));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.scale(dpr, dpr);
  ctx.font = fontStr;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const drawVerticalPass = (mode: 'fill' | 'stroke') => {
    if (mode === 'stroke') {
      ctx.strokeStyle = settings.outlineColor;
      ctx.lineWidth = settings.outlineWidth * 2;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.miterLimit = 2;
    } else {
      ctx.fillStyle = settings.color;
    }

    const colCount = columns.length;
    for (let colIdx = 0; colIdx < colCount; colIdx++) {
      const chars = columns[colIdx];
      if (chars.length === 0) continue;

      const cx =
        basePad + (colCount - 1 - colIdx) * colStep + fontSize * 0.5;
      const colH = colHeights[colIdx];
      let startY = basePad + fontSize * 0.5;
      if (settings.align === 'center') {
        startY += (maxColH - colH) * 0.5;
      } else if (settings.align === 'right') {
        startY += maxColH - colH;
      }

      for (let rowIdx = 0; rowIdx < chars.length; rowIdx++) {
        const ch = chars[rowIdx];
        if (ch === ' ' || ch === '　') continue;
        const cy = startY + rowIdx * charStep;

        ctx.save();
        if (VERTICAL_ROTATE_CHARS.has(ch)) {
          ctx.translate(cx, cy);
          ctx.rotate(Math.PI * 0.5);
          if (mode === 'stroke') {
            ctx.strokeText(ch, 0, 0);
          } else {
            ctx.fillText(ch, 0, 0);
          }
        } else if (VERTICAL_PUNCTUATION_CHARS.has(ch)) {
          // Shift commas and periods to upper-right of the character box
          const ox = fontSize * 0.34;
          const oy = -fontSize * 0.34;
          if (mode === 'stroke') {
            ctx.strokeText(ch, cx + ox, cy + oy);
          } else {
            ctx.fillText(ch, cx + ox, cy + oy);
          }
        } else if (VERTICAL_SMALL_KANA_CHARS.has(ch)) {
          const ox = fontSize * 0.09;
          const oy = -fontSize * 0.08;
          if (mode === 'stroke') {
            ctx.strokeText(ch, cx + ox, cy + oy);
          } else {
            ctx.fillText(ch, cx + ox, cy + oy);
          }
        } else {
          if (mode === 'stroke') {
            ctx.strokeText(ch, cx, cy);
          } else {
            ctx.fillText(ch, cx, cy);
          }
        }
        ctx.restore();
      }
    }
  };

  if (settings.outlineEnabled && settings.outlineWidth > 0) {
    drawVerticalPass('stroke');
  }
  drawVerticalPass('fill');

  return {canvas, logicalWidth, logicalHeight};
}
