import {
  DEFAULT_CANVAS_BG,
  LayerBlendMode,
  LayerConfig,
  LayerId,
  canonicalizeLayerTreeOrder,
} from '../types/board';
import {
  DEFAULT_PRINT_DPI,
  MAX_PAGE_DIM,
  MAX_SKETCHBOOK_LAYERS,
  MIN_PAGE_DIM,
  clampDpi,
  fitDimensionsWithinLimits,
} from '../types/sketchbook';

/**
 * Pure TypeScript Adobe Photoshop Document (PSD 8BPS v1, 8-bit RGB/RGBA)
 * encoder and decoder with full multi-level folder hierarchy round-trip:
 * - PackBits RLE compression (encode & decode) + raw uncompressed decode
 * - Image Resource 0x03ED DPI resolution metadata
 * - Unicode layer names (`luni`, UTF-16BE) with Shift-JIS / Latin-1 fallback
 * - Blend modes (`norm`, `mul `, `scrn`, `over`, `lddg`, `dark`, `lite`, etc.)
 * - Opacity, visibility, clipping (`clipToBelow`), alphaLock (`lspf` bit 0), lock (`lspf` bit 31)
 * - Multi-level nested folders via `lsct` / `lsdk` section divider tags
 */

// ---------------------------------------------------------------------------
// Blend mode conversion
// ---------------------------------------------------------------------------

function shiroBlendToPsdKey(mode?: LayerBlendMode): string {
  switch (mode) {
    case 'multiply':
      return 'mul ';
    case 'screen':
      return 'scrn';
    case 'overlay':
      return 'over';
    case 'plus':
      return 'lddg';
    case 'darken':
      return 'dark';
    case 'lighten':
      return 'lite';
    default:
      return 'norm';
  }
}

function psdKeyToShiroBlend(key: string): LayerBlendMode {
  switch (key) {
    case 'mul ':
    case 'lbrn':
    case 'idiv':
    case 'dkCl':
      return 'multiply';
    case 'scrn':
    case 'lgCl':
      return 'screen';
    case 'over':
    case 'sLit':
    case 'hLit':
    case 'vLit':
    case 'lLit':
    case 'pLit':
    case 'hMix':
      return 'overlay';
    case 'lddg':
    case 'div ':
      return 'plus';
    case 'dark':
      return 'darken';
    case 'lite':
      return 'lighten';
    default:
      return 'normal';
  }
}

// ---------------------------------------------------------------------------
// PackBits RLE (Apple / Adobe PSD compression method 1)
// ---------------------------------------------------------------------------

function encodePackBitsRow(src: Uint8Array, offset: number, length: number): Uint8Array {
  const out: number[] = [];
  let i = 0;

  while (i < length) {
    // Check for run of identical bytes (minimum 3 to be worthwhile, or 2 at end)
    let runLen = 1;
    const first = src[offset + i];
    while (
      i + runLen < length &&
      runLen < 128 &&
      src[offset + i + runLen] === first
    ) {
      runLen++;
    }

    if (runLen >= 3) {
      out.push((257 - runLen) & 0xff); // -(runLen - 1) as int8
      out.push(first);
      i += runLen;
      continue;
    }

    // Collect literal bytes until a run of >= 3 identical bytes or max 128
    const litStart = i;
    let litLen = 0;
    while (i < length && litLen < 128) {
      if (
        i + 2 < length &&
        src[offset + i] === src[offset + i + 1] &&
        src[offset + i] === src[offset + i + 2]
      ) {
        break;
      }
      i++;
      litLen++;
    }
    if (litLen === 0) {
      // Fallback single byte
      litLen = 1;
      i++;
    }
    out.push((litLen - 1) & 0xff);
    for (let k = 0; k < litLen; k++) {
      out.push(src[offset + litStart + k]);
    }
  }

  return new Uint8Array(out);
}

function decodePackBitsRow(
  src: Uint8Array,
  srcOffset: number,
  srcLen: number,
  dest: Uint8Array,
  destOffset: number,
  expectedWidth: number
): void {
  let si = srcOffset;
  const srcEnd = Math.min(src.length, srcOffset + srcLen);
  let di = destOffset;
  const destEnd = destOffset + expectedWidth;

  while (si < srcEnd && di < destEnd) {
    const header = src[si++];
    if (header === 128) {
      // No-op
      continue;
    }
    if (header < 128) {
      const count = header + 1;
      const copyCount = Math.min(count, srcEnd - si, destEnd - di);
      for (let k = 0; k < copyCount; k++) {
        dest[di++] = src[si++];
      }
      if (copyCount < count) {
        si += count - copyCount;
      }
    } else {
      const count = 257 - header;
      if (si >= srcEnd) break;
      const val = src[si++];
      const fillCount = Math.min(count, destEnd - di);
      for (let k = 0; k < fillCount; k++) {
        dest[di++] = val;
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Growable Big-Endian Binary Writer
// ---------------------------------------------------------------------------

class BinaryWriter {
  private chunks: Uint8Array[] = [];
  private totalLength = 0;

  public get length(): number {
    return this.totalLength;
  }

  public writeBytes(bytes: Uint8Array): void {
    if (bytes.byteLength === 0) return;
    this.chunks.push(bytes);
    this.totalLength += bytes.byteLength;
  }

  public writeAscii(str: string): void {
    const buf = new Uint8Array(str.length);
    for (let i = 0; i < str.length; i++) {
      buf[i] = str.charCodeAt(i) & 0xff;
    }
    this.writeBytes(buf);
  }

  public writeUint8(v: number): void {
    this.writeBytes(new Uint8Array([v & 0xff]));
  }

  public writeInt16(v: number): void {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setInt16(0, v, false);
    this.writeBytes(b);
  }

  public writeUint16(v: number): void {
    const b = new Uint8Array(2);
    new DataView(b.buffer).setUint16(0, v & 0xffff, false);
    this.writeBytes(b);
  }

  public writeInt32(v: number): void {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setInt32(0, v, false);
    this.writeBytes(b);
  }

  public writeUint32(v: number): void {
    const b = new Uint8Array(4);
    new DataView(b.buffer).setUint32(0, v >>> 0, false);
    this.writeBytes(b);
  }

  public writeZeros(count: number): void {
    if (count <= 0) return;
    this.writeBytes(new Uint8Array(count));
  }

  public toUint8Array(): Uint8Array {
    const out = new Uint8Array(this.totalLength);
    let pos = 0;
    for (const c of this.chunks) {
      out.set(c, pos);
      pos += c.byteLength;
    }
    return out;
  }
}

// ---------------------------------------------------------------------------
// Export: Page -> PSD Blob
// ---------------------------------------------------------------------------

interface PsdExportLayerEntry {
  kind: 'raster' | 'folder-open' | 'folder-closed' | 'folder-divider';
  name: string;
  opacity: number; // 0..255
  visible: boolean;
  blendKey: string;
  clipping: 0 | 1;
  alphaLock: boolean;
  locked: boolean;
  top: number;
  left: number;
  bottom: number;
  right: number;
  // Channel buffers in PSD order: [A (-1), R (0), G (1), B (2)]
  encodedChannels: Array<{id: number; bytes: Uint8Array}>;
}

function encodeChannelPackBits(
  plane: Uint8Array,
  width: number,
  height: number
): Uint8Array {
  if (width <= 0 || height <= 0) {
    // Compression 0 (raw), 0 bytes
    return new Uint8Array([0, 0]);
  }
  const encodedRows: Uint8Array[] = [];
  let payloadSize = 0;
  for (let y = 0; y < height; y++) {
    const row = encodePackBitsRow(plane, y * width, width);
    encodedRows.push(row);
    payloadSize += row.byteLength;
  }
  const total = 2 + height * 2 + payloadSize;
  const out = new Uint8Array(total);
  const view = new DataView(out.buffer);
  view.setUint16(0, 1, false); // Compression = 1 (PackBits RLE)
  let pos = 2;
  for (let y = 0; y < height; y++) {
    view.setUint16(pos, encodedRows[y].byteLength, false);
    pos += 2;
  }
  for (let y = 0; y < height; y++) {
    out.set(encodedRows[y], pos);
    pos += encodedRows[y].byteLength;
  }
  return out;
}

function encodeEmptyFourChannels(): Array<{id: number; bytes: Uint8Array}> {
  const empty = new Uint8Array([0, 0]);
  return [
    {id: -1, bytes: empty},
    {id: 0, bytes: empty},
    {id: 1, bytes: empty},
    {id: 2, bytes: empty},
  ];
}

function extractTightLayerChannels(
  canvas: HTMLCanvasElement | null,
  pageWidth: number,
  pageHeight: number
): {
  top: number;
  left: number;
  bottom: number;
  right: number;
  encodedChannels: Array<{id: number; bytes: Uint8Array}>;
} {
  if (!canvas || pageWidth <= 0 || pageHeight <= 0) {
    return {
      top: 0,
      left: 0,
      bottom: 0,
      right: 0,
      encodedChannels: encodeEmptyFourChannels(),
    };
  }

  const ctx = canvas.getContext('2d', {willReadFrequently: true});
  if (!ctx) {
    return {
      top: 0,
      left: 0,
      bottom: 0,
      right: 0,
      encodedChannels: encodeEmptyFourChannels(),
    };
  }

  const w = Math.min(pageWidth, canvas.width);
  const h = Math.min(pageHeight, canvas.height);
  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  // Find tight non-transparent bounding box
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < h; y++) {
    const rowOff = y * w * 4;
    for (let x = 0; x < w; x++) {
      if (data[rowOff + x * 4 + 3] !== 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return {
      top: 0,
      left: 0,
      bottom: 0,
      right: 0,
      encodedChannels: encodeEmptyFourChannels(),
    };
  }

  const bw = maxX - minX + 1;
  const bh = maxY - minY + 1;
  const planeLen = bw * bh;
  const aPlane = new Uint8Array(planeLen);
  const rPlane = new Uint8Array(planeLen);
  const gPlane = new Uint8Array(planeLen);
  const bPlane = new Uint8Array(planeLen);

  let p = 0;
  for (let y = minY; y <= maxY; y++) {
    let idx = (y * w + minX) * 4;
    for (let x = 0; x < bw; x++) {
      rPlane[p] = data[idx];
      gPlane[p] = data[idx + 1];
      bPlane[p] = data[idx + 2];
      aPlane[p] = data[idx + 3];
      p++;
      idx += 4;
    }
  }

  return {
    top: minY,
    left: minX,
    bottom: maxY + 1,
    right: maxX + 1,
    encodedChannels: [
      {id: -1, bytes: encodeChannelPackBits(aPlane, bw, bh)},
      {id: 0, bytes: encodeChannelPackBits(rPlane, bw, bh)},
      {id: 1, bytes: encodeChannelPackBits(gPlane, bw, bh)},
      {id: 2, bytes: encodeChannelPackBits(bPlane, bw, bh)},
    ],
  };
}

function buildAdditionalLayerInfoBlocks(entry: PsdExportLayerEntry): Uint8Array {
  const w = new BinaryWriter();

  const writeTaggedBlock = (key: string, payload: Uint8Array) => {
    w.writeAscii('8BIM');
    w.writeAscii(key);
    const paddedLen = (payload.byteLength + 3) & ~3;
    w.writeUint32(paddedLen);
    w.writeBytes(payload);
    if (paddedLen > payload.byteLength) {
      w.writeZeros(paddedLen - payload.byteLength);
    }
  };

  // 1. Unicode layer name ('luni')
  const name = entry.name || 'Layer';
  const luniPayload = new Uint8Array(4 + name.length * 2);
  const luniView = new DataView(luniPayload.buffer);
  luniView.setUint32(0, name.length, false);
  for (let i = 0; i < name.length; i++) {
    luniView.setUint16(4 + i * 2, name.charCodeAt(i), false);
  }
  writeTaggedBlock('luni', luniPayload);

  // 2. Protection flags ('lspf')
  let lspfFlags = 0;
  if (entry.alphaLock) lspfFlags |= 0x01;
  if (entry.locked) lspfFlags |= 0x80000000;
  if (lspfFlags !== 0) {
    const lspf = new Uint8Array(4);
    new DataView(lspf.buffer).setUint32(0, lspfFlags >>> 0, false);
    writeTaggedBlock('lspf', lspf);
  }

  // 3. Section divider setting ('lsct') for folders & bounding dividers
  if (entry.kind === 'folder-divider') {
    const lsct = new Uint8Array(4);
    new DataView(lsct.buffer).setUint32(0, 3, false); // 3 = bounding section divider
    writeTaggedBlock('lsct', lsct);
  } else if (entry.kind === 'folder-open' || entry.kind === 'folder-closed') {
    const lsct = new Uint8Array(12);
    const lsctView = new DataView(lsct.buffer);
    lsctView.setUint32(0, entry.kind === 'folder-open' ? 1 : 2, false);
    // '8BIM' + 4-char blend key
    lsct[4] = 0x38; // '8'
    lsct[5] = 0x42; // 'B'
    lsct[6] = 0x49; // 'I'
    lsct[7] = 0x4d; // 'M'
    for (let i = 0; i < 4; i++) {
      lsct[8 + i] = entry.blendKey.charCodeAt(i) & 0xff;
    }
    writeTaggedBlock('lsct', lsct);
  }

  return w.toUint8Array();
}

function writePascalNamePadded4(writer: BinaryWriter, name: string): void {
  // ASCII-safe fallback for legacy readers; Unicode readers use 'luni'
  const asciiBytes: number[] = [];
  for (let i = 0; i < name.length && asciiBytes.length < 255; i++) {
    const code = name.charCodeAt(i);
    asciiBytes.push(code >= 0x20 && code <= 0x7e ? code : 0x5f);
  }
  const len = asciiBytes.length;
  writer.writeUint8(len);
  if (len > 0) {
    writer.writeBytes(new Uint8Array(asciiBytes));
  }
  const total = 1 + len;
  const rem = total % 4;
  if (rem !== 0) {
    writer.writeZeros(4 - rem);
  }
}

function buildResolutionResource03ED(dpi: number): Uint8Array {
  const safeDpi = clampDpi(dpi);
  const w = new BinaryWriter();
  w.writeAscii('8BIM');
  w.writeUint16(0x03ed); // ResolutionInfo
  w.writeUint16(0); // Empty Pascal name (2 bytes)
  w.writeUint32(16); // Data length
  const fixedRes = Math.round(safeDpi * 65536) >>> 0;
  w.writeUint32(fixedRes); // hRes (16.16 fixed point)
  w.writeUint16(1); // hResUnit: 1 = pixels per inch
  w.writeUint16(2); // widthUnit: 2 = cm
  w.writeUint32(fixedRes); // vRes
  w.writeUint16(1); // vResUnit: 1 = pixels per inch
  w.writeUint16(2); // heightUnit: 2 = cm
  return w.toUint8Array();
}

function encodeCompositeRgbImage(
  compositeCanvas: HTMLCanvasElement,
  width: number,
  height: number
): Uint8Array {
  const ctx = compositeCanvas.getContext('2d', {willReadFrequently: true});
  const pixelCount = width * height;
  const rPlane = new Uint8Array(pixelCount);
  const gPlane = new Uint8Array(pixelCount);
  const bPlane = new Uint8Array(pixelCount);

  if (ctx) {
    const imgData = ctx.getImageData(0, 0, width, height);
    const data = imgData.data;
    for (let i = 0, p = 0; p < pixelCount; p++, i += 4) {
      rPlane[p] = data[i];
      gPlane[p] = data[i + 1];
      bPlane[p] = data[i + 2];
    }
  } else {
    rPlane.fill(255);
    gPlane.fill(255);
    bPlane.fill(255);
  }

  const planes = [rPlane, gPlane, bPlane];
  const encodedRows: Uint8Array[] = [];
  let payloadSize = 0;

  for (const plane of planes) {
    for (let y = 0; y < height; y++) {
      const row = encodePackBitsRow(plane, y * width, width);
      encodedRows.push(row);
      payloadSize += row.byteLength;
    }
  }

  const totalRows = height * 3;
  const out = new Uint8Array(2 + totalRows * 2 + payloadSize);
  const view = new DataView(out.buffer);
  view.setUint16(0, 1, false); // PackBits RLE
  let pos = 2;
  for (let i = 0; i < totalRows; i++) {
    view.setUint16(pos, encodedRows[i].byteLength, false);
    pos += 2;
  }
  for (let i = 0; i < totalRows; i++) {
    out.set(encodedRows[i], pos);
    pos += encodedRows[i].byteLength;
  }
  return out;
}

export interface PsdExtraTopLayer {
  name: string;
  canvas: HTMLCanvasElement;
  opacity?: number;
  visible?: boolean;
  locked?: boolean;
}

export interface ExportPsdParams {
  width: number;
  height: number;
  dpi: number;
  backgroundColor: string;
  layers: readonly LayerConfig[];
  renderLayerCanvas: (layerId: LayerId) => HTMLCanvasElement | null;
  compositeCanvas: HTMLCanvasElement;
  extraTopLayers?: readonly PsdExtraTopLayer[];
}

/**
 * Encodes the current page (including multi-level folders, blend modes, clipping,
 * alphaLock, Unicode names, DPI, and merged RGB preview) into a standard PSD Blob.
 */
export function exportPageToPsdBlob(params: ExportPsdParams): Blob {
  const width = Math.max(1, Math.round(params.width));
  const height = Math.max(1, Math.round(params.height));
  const dpi = clampDpi(params.dpi || DEFAULT_PRINT_DPI);
  const canonLayers = canonicalizeLayerTreeOrder(params.layers);

  // Group direct children by parentFolderId (preserving bottom-to-top sibling order)
  const childrenByParent = new Map<string, LayerConfig[]>();
  for (const l of canonLayers) {
    const pid = l.parentFolderId ?? '';
    let list = childrenByParent.get(pid);
    if (!list) {
      list = [];
      childrenByParent.set(pid, list);
    }
    list.push(l);
  }

  const psdEntries: PsdExportLayerEntry[] = [];

  // Optional opaque paper background layer at the very bottom if backgroundColor is set
  // Wait: keep user layers faithful 1:1 to ShiroBook layers (no phantom extra layers on round-trip!),
  // while the merged composite RGB image bakes the paper backgroundColor for OS previewers.
  const emitNode = (parentId: string) => {
    const children = childrenByParent.get(parentId);
    if (!children) return;
    for (const layer of children) {
      if (layer.isFolder) {
        // 1. Bounding section divider at the bottom of the group
        psdEntries.push({
          kind: 'folder-divider',
          name: '</Layer group>',
          opacity: 255,
          visible: false,
          blendKey: 'norm',
          clipping: 0,
          alphaLock: false,
          locked: false,
          top: 0,
          left: 0,
          bottom: 0,
          right: 0,
          encodedChannels: encodeEmptyFourChannels(),
        });
        // 2. Recursively emit nested children bottom-to-top
        emitNode(layer.id);
        // 3. Folder header at the top of the group
        psdEntries.push({
          kind: layer.folderExpanded === false ? 'folder-closed' : 'folder-open',
          name: layer.name,
          opacity: Math.max(0, Math.min(255, Math.round(layer.opacity * 255))),
          visible: layer.visible,
          blendKey: shiroBlendToPsdKey(layer.blendMode),
          clipping: layer.clipToBelow ? 1 : 0,
          alphaLock: false,
          locked: Boolean(layer.locked),
          top: 0,
          left: 0,
          bottom: 0,
          right: 0,
          encodedChannels: encodeEmptyFourChannels(),
        });
      } else {
        const layerCanvas = params.renderLayerCanvas(layer.id);
        const extracted = extractTightLayerChannels(layerCanvas, width, height);
        if (layerCanvas) {
          layerCanvas.width = 0;
          layerCanvas.height = 0;
        }
        psdEntries.push({
          kind: 'raster',
          name: layer.name,
          opacity: Math.max(0, Math.min(255, Math.round(layer.opacity * 255))),
          visible: layer.visible,
          blendKey: shiroBlendToPsdKey(layer.blendMode),
          clipping: layer.clipToBelow ? 1 : 0,
          alphaLock: Boolean(layer.alphaLock),
          locked: Boolean(layer.locked),
          top: extracted.top,
          left: extracted.left,
          bottom: extracted.bottom,
          right: extracted.right,
          encodedChannels: extracted.encodedChannels,
        });
      }
    }
  };

  emitNode('');

  if (params.extraTopLayers && params.extraTopLayers.length > 0) {
    for (const extra of params.extraTopLayers) {
      const extracted = extractTightLayerChannels(extra.canvas, width, height);
      psdEntries.push({
        kind: 'raster',
        name: extra.name || 'Guide',
        opacity: Math.max(
          0,
          Math.min(255, Math.round((extra.opacity ?? 1) * 255))
        ),
        visible: extra.visible !== false,
        blendKey: 'norm',
        clipping: 0,
        alphaLock: false,
        locked: Boolean(extra.locked),
        top: extracted.top,
        left: extracted.left,
        bottom: extracted.bottom,
        right: extracted.right,
        encodedChannels: extracted.encodedChannels,
      });
    }
  }

  // Build Layer Info body
  const layerInfoBody = new BinaryWriter();
  layerInfoBody.writeInt16(psdEntries.length);

  // Layer Records
  for (const entry of psdEntries) {
    layerInfoBody.writeInt32(entry.top);
    layerInfoBody.writeInt32(entry.left);
    layerInfoBody.writeInt32(entry.bottom);
    layerInfoBody.writeInt32(entry.right);
    layerInfoBody.writeUint16(entry.encodedChannels.length);
    for (const ch of entry.encodedChannels) {
      layerInfoBody.writeInt16(ch.id);
      layerInfoBody.writeUint32(ch.bytes.byteLength);
    }
    layerInfoBody.writeAscii('8BIM');
    layerInfoBody.writeAscii(entry.blendKey);
    layerInfoBody.writeUint8(entry.opacity);
    layerInfoBody.writeUint8(entry.clipping);

    let flags = 0;
    if (entry.alphaLock) flags |= 0x01;
    if (!entry.visible) flags |= 0x02;
    if (entry.kind !== 'raster') {
      flags |= 0x18; // Bit 3 + Bit 4: pixel data irrelevant to appearance
    }
    layerInfoBody.writeUint8(flags);
    layerInfoBody.writeUint8(0); // Filler

    const extra = new BinaryWriter();
    extra.writeUint32(0); // Layer mask data length = 0
    extra.writeUint32(0); // Layer blending ranges length = 0
    writePascalNamePadded4(extra, entry.name);
    const taggedBlocks = buildAdditionalLayerInfoBlocks(entry);
    extra.writeBytes(taggedBlocks);

    const extraBytes = extra.toUint8Array();
    layerInfoBody.writeUint32(extraBytes.byteLength);
    layerInfoBody.writeBytes(extraBytes);
  }

  // Channel Image Data (in same layer order & channel order)
  for (const entry of psdEntries) {
    for (const ch of entry.encodedChannels) {
      layerInfoBody.writeBytes(ch.bytes);
    }
  }

  // Pad Layer Info body to even length
  if (layerInfoBody.length % 2 !== 0) {
    layerInfoBody.writeUint8(0);
  }
  const layerInfoBytes = layerInfoBody.toUint8Array();

  // Layer and Mask Information Section
  const layerAndMaskSection = new BinaryWriter();
  layerAndMaskSection.writeUint32(layerInfoBytes.byteLength);
  layerAndMaskSection.writeBytes(layerInfoBytes);
  layerAndMaskSection.writeUint32(0); // Global layer mask info length = 0
  const layerAndMaskBytes = layerAndMaskSection.toUint8Array();

  // Image Resources Section (0x03ED DPI)
  const resourcesBytes = buildResolutionResource03ED(dpi);

  // Merged Composite RGB Image Data Section
  const compositeBytes = encodeCompositeRgbImage(
    params.compositeCanvas,
    width,
    height
  );

  // Assemble full PSD file
  const psd = new BinaryWriter();
  // 1. File Header (26 bytes)
  psd.writeAscii('8BPS');
  psd.writeUint16(1); // Version 1 (standard PSD)
  psd.writeZeros(6); // Reserved
  psd.writeUint16(3); // Channels = 3 (RGB composite)
  psd.writeUint32(height);
  psd.writeUint32(width);
  psd.writeUint16(8); // Depth = 8 bits/channel
  psd.writeUint16(3); // Color mode = 3 (RGB)

  // 2. Color Mode Data Section
  psd.writeUint32(0);

  // 3. Image Resources Section
  psd.writeUint32(resourcesBytes.byteLength);
  psd.writeBytes(resourcesBytes);

  // 4. Layer and Mask Information Section
  psd.writeUint32(layerAndMaskBytes.byteLength);
  psd.writeBytes(layerAndMaskBytes);

  // 5. Image Data Section
  psd.writeBytes(compositeBytes);

  const finalBytes = psd.toUint8Array();
  return new Blob([finalBytes as BlobPart], {
    type: 'image/vnd.adobe.photoshop',
  });
}

// ---------------------------------------------------------------------------
// Import: PSD File -> Layers + Canvases
// ---------------------------------------------------------------------------

export interface ImportedPsdDocument {
  title: string;
  width: number;
  height: number;
  originalWidth: number;
  originalHeight: number;
  wasRescaled: boolean;
  dpi: number;
  backgroundColor: string;
  layers: LayerConfig[];
  layerCanvases: Map<LayerId, HTMLCanvasElement>;
  truncatedLayerCount: number;
}

class BinaryReader {
  public offset = 0;
  public readonly view: DataView;
  public readonly bytes: Uint8Array;

  constructor(buffer: ArrayBuffer) {
    this.bytes = new Uint8Array(buffer);
    this.view = new DataView(buffer);
  }

  public get length(): number {
    return this.bytes.byteLength;
  }

  public remaining(): number {
    return Math.max(0, this.bytes.byteLength - this.offset);
  }

  public readUint8(): number {
    const v = this.view.getUint8(this.offset);
    this.offset += 1;
    return v;
  }

  public readInt16(): number {
    const v = this.view.getInt16(this.offset, false);
    this.offset += 2;
    return v;
  }

  public readUint16(): number {
    const v = this.view.getUint16(this.offset, false);
    this.offset += 2;
    return v;
  }

  public readInt32(): number {
    const v = this.view.getInt32(this.offset, false);
    this.offset += 4;
    return v;
  }

  public readUint32(): number {
    const v = this.view.getUint32(this.offset, false);
    this.offset += 4;
    return v;
  }

  public readAscii(len: number): string {
    let s = '';
    const end = Math.min(this.bytes.byteLength, this.offset + len);
    for (let i = this.offset; i < end; i++) {
      s += String.fromCharCode(this.bytes[i]);
    }
    this.offset = end;
    return s;
  }

  public skip(n: number): void {
    this.offset = Math.min(this.bytes.byteLength, this.offset + Math.max(0, n));
  }
}

function decodeLegacyLayerName(raw: Uint8Array): string {
  if (raw.byteLength === 0) return '';
  // Try Shift-JIS (common in Japanese Photoshop / CLIP STUDIO PAINT PSDs), fall back to UTF-8 / Latin-1
  try {
    const sjis = new TextDecoder('shift-jis', {fatal: true}).decode(raw);
    if (sjis.trim().length > 0) return sjis;
  } catch {
    // ignore
  }
  try {
    const utf8 = new TextDecoder('utf-8', {fatal: true}).decode(raw);
    if (utf8.trim().length > 0) return utf8;
  } catch {
    // ignore
  }
  let fallback = '';
  for (let i = 0; i < raw.byteLength; i++) {
    fallback += String.fromCharCode(raw[i]);
  }
  return fallback;
}

interface ParsedPsdLayerRecord {
  top: number;
  left: number;
  bottom: number;
  right: number;
  channels: Array<{id: number; dataLen: number}>;
  blendKey: string;
  opacity: number;
  clipping: boolean;
  visible: boolean;
  alphaLock: boolean;
  locked: boolean;
  name: string;
  sectionDividerType: number | null; // 1=open folder, 2=closed folder, 3=bounding divider
  sectionDividerBlendKey: string | null;
}

function decodeChannelData(
  reader: BinaryReader,
  dataLen: number,
  width: number,
  height: number
): Uint8Array | null {
  const startPos = reader.offset;
  const endPos = Math.min(reader.length, startPos + dataLen);

  if (dataLen < 2 || width <= 0 || height <= 0) {
    reader.offset = endPos;
    return null;
  }

  const compression = reader.readUint16();
  const out = new Uint8Array(width * height);

  if (compression === 0) {
    // Raw uncompressed
    const avail = Math.min(out.byteLength, endPos - reader.offset);
    out.set(reader.bytes.subarray(reader.offset, reader.offset + avail), 0);
    reader.offset = endPos;
    return out;
  }

  if (compression === 1) {
    // PackBits RLE
    if (reader.offset + height * 2 > endPos) {
      reader.offset = endPos;
      return null;
    }
    const rowLengths = new Uint16Array(height);
    for (let y = 0; y < height; y++) {
      rowLengths[y] = reader.readUint16();
    }
    for (let y = 0; y < height; y++) {
      const rLen = rowLengths[y];
      if (reader.offset + rLen > endPos) {
        decodePackBitsRow(
          reader.bytes,
          reader.offset,
          Math.max(0, endPos - reader.offset),
          out,
          y * width,
          width
        );
        break;
      }
      decodePackBitsRow(
        reader.bytes,
        reader.offset,
        rLen,
        out,
        y * width,
        width
      );
      reader.offset += rLen;
    }
    reader.offset = endPos;
    return out;
  }

  // Unsupported compression (e.g. ZIP 2/3) — skip cleanly
  reader.offset = endPos;
  return null;
}

function decodeMergedCompositeCanvas(
  reader: BinaryReader,
  width: number,
  height: number,
  channels: number,
  colorMode: number
): HTMLCanvasElement | null {
  if (reader.remaining() < 2 || width <= 0 || height <= 0) return null;
  const compression = reader.readUint16();
  const planeCount = Math.max(1, Math.min(channels, 4));
  const planes: Uint8Array[] = [];
  for (let c = 0; c < planeCount; c++) {
    planes.push(new Uint8Array(width * height));
  }

  if (compression === 0) {
    const planeBytes = width * height;
    for (let c = 0; c < planeCount; c++) {
      const avail = Math.min(planeBytes, reader.remaining());
      planes[c].set(
        reader.bytes.subarray(reader.offset, reader.offset + avail),
        0
      );
      reader.skip(planeBytes);
    }
  } else if (compression === 1) {
    const totalRows = height * channels;
    if (reader.remaining() < totalRows * 2) return null;
    const rowLengths = new Uint16Array(totalRows);
    for (let i = 0; i < totalRows; i++) {
      rowLengths[i] = reader.readUint16();
    }
    for (let c = 0; c < channels; c++) {
      for (let y = 0; y < height; y++) {
        const rLen = rowLengths[c * height + y];
        if (c < planeCount) {
          decodePackBitsRow(
            reader.bytes,
            reader.offset,
            rLen,
            planes[c],
            y * width,
            width
          );
        }
        reader.skip(rLen);
      }
    }
  } else {
    return null;
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const imgData = ctx.createImageData(width, height);
  const dst = imgData.data;
  const total = width * height;

  if (colorMode === 1) {
    // Grayscale
    const gPlane = planes[0];
    const aPlane = planeCount >= 2 ? planes[1] : null;
    for (let p = 0, i = 0; p < total; p++, i += 4) {
      const v = gPlane[p];
      dst[i] = v;
      dst[i + 1] = v;
      dst[i + 2] = v;
      dst[i + 3] = aPlane ? aPlane[p] : 255;
    }
  } else {
    const rPlane = planes[0];
    const gPlane = planeCount >= 2 ? planes[1] : rPlane;
    const bPlane = planeCount >= 3 ? planes[2] : rPlane;
    const aPlane = planeCount >= 4 ? planes[3] : null;
    for (let p = 0, i = 0; p < total; p++, i += 4) {
      dst[i] = rPlane[p];
      dst[i + 1] = gPlane[p];
      dst[i + 2] = bPlane[p];
      dst[i + 3] = aPlane ? aPlane[p] : 255;
    }
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

function rescaleCanvasIfNeeded(
  src: HTMLCanvasElement,
  targetW: number,
  targetH: number
): HTMLCanvasElement {
  if (src.width === targetW && src.height === targetH) return src;
  const out = document.createElement('canvas');
  out.width = targetW;
  out.height = targetH;
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, targetW, targetH);
  }
  src.width = 0;
  src.height = 0;
  return out;
}

/**
 * Decodes a standard 8-bit RGB/Grayscale PSD file into ShiroBook layers
 * (with full multi-level folder nesting) and per-layer HTMLCanvasElements.
 */
export async function importPsdFile(file: File): Promise<ImportedPsdDocument> {
  const buffer = await file.arrayBuffer();
  const reader = new BinaryReader(buffer);

  if (reader.length < 26) {
    throw new Error('PSDファイルが破損しているかサイズが小さすぎます');
  }

  // 1. File Header
  const sig = reader.readAscii(4);
  if (sig !== '8BPS') {
    throw new Error('有効なPSDファイルではありません（8BPSヘッダ不一致）');
  }
  const version = reader.readUint16();
  if (version !== 1) {
    throw new Error(
      version === 2
        ? 'PSB（ビッグドキュメント形式）は未対応です。標準PSD形式で保存してください。'
        : `未対応のPSDバージョンです (${version})`
    );
  }
  reader.skip(6); // Reserved
  const docChannels = reader.readUint16();
  const origHeight = reader.readUint32();
  const origWidth = reader.readUint32();
  const depth = reader.readUint16();
  const colorMode = reader.readUint16();

  if (origWidth <= 0 || origHeight <= 0 || origWidth > 30000 || origHeight > 30000) {
    throw new Error('PSDのキャンバスサイズが有効範囲外です');
  }
  if (depth !== 8) {
    throw new Error(
      `8bit以外の色深度 (${depth}bit) のPSDは未対応です。8bit RGBで書き出してください。`
    );
  }
  if (colorMode !== 3 && colorMode !== 1) {
    throw new Error(
      'RGBまたはグレースケール以外のカラーモード（CMYK等）のPSDは未対応です。RGBモードに変換してください。'
    );
  }

  // 2. Color Mode Data Section
  const colorModeDataLen = reader.readUint32();
  reader.skip(colorModeDataLen);

  // 3. Image Resources Section (parse 0x03ED DPI)
  let dpi = DEFAULT_PRINT_DPI;
  const resourcesLen = reader.readUint32();
  const resourcesEnd = Math.min(reader.length, reader.offset + resourcesLen);
  while (reader.offset + 12 <= resourcesEnd) {
    const resSig = reader.readAscii(4);
    if (resSig !== '8BIM') break;
    const resId = reader.readUint16();
    const nameLen = reader.readUint8();
    const paddedNameTotal = (1 + nameLen + 1) & ~1;
    reader.skip(paddedNameTotal - 1);
    if (reader.offset + 4 > resourcesEnd) break;
    const dataSize = reader.readUint32();
    const dataStart = reader.offset;
    if (resId === 0x03ed && dataSize >= 8 && dataStart + 8 <= resourcesEnd) {
      const hResFixed = reader.readUint32();
      const hResUnit = reader.readUint16();
      const rawDpi = hResFixed / 65536;
      const computedDpi = hResUnit === 2 ? rawDpi * 2.54 : rawDpi;
      if (Number.isFinite(computedDpi) && computedDpi >= 36 && computedDpi <= 1200) {
        dpi = clampDpi(computedDpi);
      }
    }
    const paddedDataSize = (dataSize + 1) & ~1;
    reader.offset = Math.min(resourcesEnd, dataStart + paddedDataSize);
  }
  reader.offset = resourcesEnd;

  // 4. Layer and Mask Information Section
  const layerAndMaskLen = reader.readUint32();
  const layerAndMaskEnd = Math.min(reader.length, reader.offset + layerAndMaskLen);

  const parsedRecords: ParsedPsdLayerRecord[] = [];
  const parsedCanvases: Array<HTMLCanvasElement | null> = [];

  if (layerAndMaskLen > 4 && reader.offset + 4 <= layerAndMaskEnd) {
    const layerInfoLen = reader.readUint32();
    const layerInfoEnd = Math.min(layerAndMaskEnd, reader.offset + layerInfoLen);

    if (layerInfoLen > 2 && reader.offset + 2 <= layerInfoEnd) {
      const rawLayerCount = reader.readInt16();
      const layerCount = Math.abs(rawLayerCount);

      for (let li = 0; li < layerCount && reader.offset + 18 <= layerInfoEnd; li++) {
        const top = reader.readInt32();
        const left = reader.readInt32();
        const bottom = reader.readInt32();
        const right = reader.readInt32();
        const numChannels = reader.readUint16();
        const channels: Array<{id: number; dataLen: number}> = [];
        for (let ci = 0; ci < numChannels; ci++) {
          const id = reader.readInt16();
          const dataLen = reader.readUint32();
          channels.push({id, dataLen});
        }
        const blendSig = reader.readAscii(4);
        if (blendSig !== '8BIM') {
          throw new Error('PSDレイヤーレコードの解析に失敗しました');
        }
        const blendKey = reader.readAscii(4);
        const opacity = reader.readUint8();
        const clipping = reader.readUint8() === 1;
        const flags = reader.readUint8();
        reader.skip(1); // Filler

        const extraLen = reader.readUint32();
        const extraEnd = Math.min(layerInfoEnd, reader.offset + extraLen);

        // Layer mask data
        if (reader.offset + 4 <= extraEnd) {
          const maskLen = reader.readUint32();
          reader.skip(maskLen);
        }
        // Layer blending ranges
        if (reader.offset + 4 <= extraEnd) {
          const rangesLen = reader.readUint32();
          reader.skip(rangesLen);
        }
        // Pascal layer name padded to multiple of 4 bytes
        let layerName = `レイヤー ${li + 1}`;
        if (reader.offset < extraEnd) {
          const pascalLen = reader.readUint8();
          const rawNameBytes = reader.bytes.subarray(
            reader.offset,
            Math.min(extraEnd, reader.offset + pascalLen)
          );
          const decoded = decodeLegacyLayerName(rawNameBytes).trim();
          if (decoded) layerName = decoded;
          const totalPascal = 1 + pascalLen;
          const pad = (4 - (totalPascal % 4)) % 4;
          reader.offset = Math.min(extraEnd, reader.offset + pascalLen + pad);
        }

        // Additional Layer Information tagged blocks
        let alphaLock = (flags & 0x01) !== 0;
        let locked = false;
        let sectionDividerType: number | null = null;
        let sectionDividerBlendKey: string | null = null;

        while (reader.offset + 12 <= extraEnd) {
          const blockSig = reader.readAscii(4);
          if (blockSig !== '8BIM' && blockSig !== '8B64') break;
          const key = reader.readAscii(4);
          const dataLen = reader.readUint32();
          const blockStart = reader.offset;
          const blockEnd = Math.min(extraEnd, blockStart + dataLen);

          if (key === 'luni' && dataLen >= 4) {
            const charCount = reader.readUint32();
            const safeChars = Math.min(
              charCount,
              Math.floor((blockEnd - reader.offset) / 2)
            );
            let uni = '';
            for (let c = 0; c < safeChars; c++) {
              const code = reader.readUint16();
              if (code !== 0) uni += String.fromCharCode(code);
            }
            if (uni.trim().length > 0) {
              layerName = uni.trim();
            }
          } else if (key === 'lspf' && dataLen >= 4) {
            const lspf = reader.readUint32();
            if ((lspf & 0x01) !== 0) alphaLock = true;
            if ((lspf & 0x80000000) !== 0) locked = true;
          } else if ((key === 'lsct' || key === 'lsdk') && dataLen >= 4) {
            sectionDividerType = reader.readUint32();
            if (dataLen >= 12) {
              const divSig = reader.readAscii(4);
              if (divSig === '8BIM') {
                sectionDividerBlendKey = reader.readAscii(4);
              }
            }
          }

          // Advance past block (PSD tagged blocks are padded to 2 or 4 bytes; handle both cleanly)
          let nextPos = blockStart + ((dataLen + 1) & ~1);
          if (
            nextPos + 4 <= extraEnd &&
            !(
              reader.bytes[nextPos] === 0x38 &&
              reader.bytes[nextPos + 1] === 0x42
            ) &&
            nextPos + 2 + 4 <= extraEnd &&
            reader.bytes[nextPos + 2] === 0x38 &&
            reader.bytes[nextPos + 3] === 0x42
          ) {
            nextPos += 2;
          }
          reader.offset = Math.min(extraEnd, nextPos);
        }

        reader.offset = extraEnd;

        parsedRecords.push({
          top,
          left,
          bottom,
          right,
          channels,
          blendKey,
          opacity,
          clipping,
          visible: (flags & 0x02) === 0,
          alphaLock,
          locked,
          name: layerName,
          sectionDividerType,
          sectionDividerBlendKey,
        });
      }

      // Decode Channel Image Data for every parsed layer
      for (const rec of parsedRecords) {
        const bw = Math.max(0, rec.right - rec.left);
        const bh = Math.max(0, rec.bottom - rec.top);
        const channelPlanes = new Map<number, Uint8Array>();

        for (const ch of rec.channels) {
          const decoded = decodeChannelData(reader, ch.dataLen, bw, bh);
          if (decoded) {
            channelPlanes.set(ch.id, decoded);
          }
        }

        const isDividerOrFolder =
          rec.sectionDividerType === 1 ||
          rec.sectionDividerType === 2 ||
          rec.sectionDividerType === 3;

        if (isDividerOrFolder || bw <= 0 || bh <= 0) {
          parsedCanvases.push(null);
          continue;
        }

        // Compose layer RGBA onto full original-size canvas positioned at (left, top)
        const layerCanvas = document.createElement('canvas');
        layerCanvas.width = origWidth;
        layerCanvas.height = origHeight;
        const ctx = layerCanvas.getContext('2d');
        if (!ctx) {
          parsedCanvases.push(null);
          continue;
        }

        const clipLeft = Math.max(0, rec.left);
        const clipTop = Math.max(0, rec.top);
        const clipRight = Math.min(origWidth, rec.right);
        const clipBottom = Math.min(origHeight, rec.bottom);

        if (clipRight <= clipLeft || clipBottom <= clipTop) {
          parsedCanvases.push(null);
          continue;
        }

        const cw = clipRight - clipLeft;
        const chH = clipBottom - clipTop;
        const imgData = ctx.createImageData(cw, chH);
        const dst = imgData.data;

        const rPlane = channelPlanes.get(0);
        const gPlane = colorMode === 1 ? rPlane : channelPlanes.get(1);
        const bPlane = colorMode === 1 ? rPlane : channelPlanes.get(2);
        const aPlane = channelPlanes.get(-1);

        let hasAnyAlpha = false;
        const offX = clipLeft - rec.left;
        const offY = clipTop - rec.top;

        for (let y = 0; y < chH; y++) {
          const srcRow = (y + offY) * bw + offX;
          let dstIdx = y * cw * 4;
          for (let x = 0; x < cw; x++) {
            const sp = srcRow + x;
            const a = aPlane ? aPlane[sp] : 255;
            if (a > 0) hasAnyAlpha = true;
            dst[dstIdx] = rPlane ? rPlane[sp] : 0;
            dst[dstIdx + 1] = gPlane ? gPlane[sp] : 0;
            dst[dstIdx + 2] = bPlane ? bPlane[sp] : 0;
            dst[dstIdx + 3] = a;
            dstIdx += 4;
          }
        }

        if (!hasAnyAlpha) {
          layerCanvas.width = 0;
          layerCanvas.height = 0;
          parsedCanvases.push(null);
        } else {
          ctx.putImageData(imgData, clipLeft, clipTop);
          parsedCanvases.push(layerCanvas);
        }
      }
    }
  }

  reader.offset = layerAndMaskEnd;

  // Fit target dimensions within ShiroBook limits (512..6144px)
  const fitted = fitDimensionsWithinLimits(
    origWidth,
    origHeight,
    MIN_PAGE_DIM,
    MAX_PAGE_DIM
  );
  const targetW = fitted.width;
  const targetH = fitted.height;
  const wasRescaled = targetW !== origWidth || targetH !== origHeight;

  // Reconstruct multi-level folder hierarchy from bottom-to-top PSD stream
  interface FolderFrame {
    directChildren: LayerConfig[];
    subtreeItems: LayerConfig[];
  }

  const rootItems: LayerConfig[] = [];
  const stack: FolderFrame[] = [];
  const layerCanvases = new Map<LayerId, HTMLCanvasElement>();
  let idSeq = 1;
  const stamp = Date.now().toString(36);

  const pushToCurrentFrame = (
    directNode: LayerConfig,
    subtree: LayerConfig[]
  ) => {
    if (stack.length > 0) {
      const top = stack[stack.length - 1];
      top.directChildren.push(directNode);
      top.subtreeItems.push(...subtree);
    } else {
      rootItems.push(...subtree);
    }
  };

  for (let i = 0; i < parsedRecords.length; i++) {
    const rec = parsedRecords[i];
    const divType = rec.sectionDividerType;

    if (divType === 3) {
      // Bottom bounding divider opens a new folder scope on the stack
      stack.push({directChildren: [], subtreeItems: []});
      continue;
    }

    if (divType === 1 || divType === 2) {
      // Folder header closes the top folder scope
      const frame = stack.pop() ?? {directChildren: [], subtreeItems: []};
      const folderId = `folder-psd-${stamp}-${idSeq++}`;
      const effectiveBlendKey =
        rec.sectionDividerBlendKey && rec.sectionDividerBlendKey !== 'pass'
          ? rec.sectionDividerBlendKey
          : rec.blendKey;

      const folderConfig: LayerConfig = {
        id: folderId,
        index: 1,
        name: rec.name.slice(0, 40) || `フォルダ ${idSeq}`,
        visible: rec.visible,
        locked: rec.locked,
        opacity: Math.max(0, Math.min(1, rec.opacity / 255)),
        blendMode: psdKeyToShiroBlend(effectiveBlendKey),
        clipToBelow: rec.clipping,
        alphaLock: false,
        isFolder: true,
        parentFolderId: '',
        folderExpanded: divType === 1,
        colorTag: '',
      };

      for (const child of frame.directChildren) {
        child.parentFolderId = folderId;
      }

      pushToCurrentFrame(folderConfig, [...frame.subtreeItems, folderConfig]);
      continue;
    }

    // Normal raster layer
    const layerId = `layer-psd-${stamp}-${idSeq++}`;
    const layerConfig: LayerConfig = {
      id: layerId,
      index: 1,
      name: rec.name.slice(0, 40) || `レイヤー ${idSeq}`,
      visible: rec.visible,
      locked: rec.locked,
      opacity: Math.max(0, Math.min(1, rec.opacity / 255)),
      blendMode: psdKeyToShiroBlend(rec.blendKey),
      clipToBelow: rec.clipping,
      alphaLock: rec.alphaLock,
      isFolder: false,
      parentFolderId: '',
      folderExpanded: true,
      colorTag: '',
    };

    const rawCanvas = parsedCanvases[i];
    if (rawCanvas) {
      layerCanvases.set(
        layerId,
        rescaleCanvasIfNeeded(rawCanvas, targetW, targetH)
      );
    }

    pushToCurrentFrame(layerConfig, [layerConfig]);
  }

  // Unwind any unclosed malformed folder frames cleanly to root
  while (stack.length > 0) {
    const leftover = stack.pop()!;
    rootItems.push(...leftover.subtreeItems);
  }

  // Fallback for flattened PSDs (0 layer records): decode merged composite image
  if (rootItems.length === 0) {
    const mergedCanvas = decodeMergedCompositeCanvas(
      reader,
      origWidth,
      origHeight,
      docChannels,
      colorMode
    );
    const layerId = `layer-psd-${stamp}-1`;
    rootItems.push({
      id: layerId,
      index: 1,
      name: 'レイヤー 1',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      clipToBelow: false,
      alphaLock: false,
      isFolder: false,
      parentFolderId: '',
      folderExpanded: true,
      colorTag: '',
    });
    if (mergedCanvas) {
      layerCanvases.set(
        layerId,
        rescaleCanvasIfNeeded(mergedCanvas, targetW, targetH)
      );
    }
  }

  let canonical = canonicalizeLayerTreeOrder(rootItems);
  let truncatedLayerCount = 0;

  if (canonical.length > MAX_SKETCHBOOK_LAYERS) {
    truncatedLayerCount = canonical.length - MAX_SKETCHBOOK_LAYERS;
    const kept = canonical.slice(0, MAX_SKETCHBOOK_LAYERS);
    const keptIds = new Set(kept.map((l) => l.id));
    for (const [lid, c] of Array.from(layerCanvases.entries())) {
      if (!keptIds.has(lid)) {
        c.width = 0;
        c.height = 0;
        layerCanvases.delete(lid);
      }
    }
    canonical = canonicalizeLayerTreeOrder(kept);
  }

  const baseTitle = file.name.replace(/\.psd$/i, '').trim() || 'PSDインポート';

  return {
    title: baseTitle.slice(0, 60),
    width: targetW,
    height: targetH,
    originalWidth: origWidth,
    originalHeight: origHeight,
    wasRescaled,
    dpi,
    backgroundColor: DEFAULT_CANVAS_BG,
    layers: canonical,
    layerCanvases,
    truncatedLayerCount,
  };
}
