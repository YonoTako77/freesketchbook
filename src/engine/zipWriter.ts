/**
 * Zero-dependency Store-mode ZIP archive builder (PKZIP 2.0 compatible, UTF-8 names).
 * Ideal for bundling already-compressed binary assets like PNG / JPEG sequences
 * with minimal CPU overhead and zero external dependencies.
 */

export interface ZipEntryInput {
  name: string;
  data: Uint8Array;
  mtime?: Date;
}

const CRC32_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function toDosTimeDate(date: Date): {dosTime: number; dosDate: number} {
  const year = Math.max(1980, Math.min(2107, date.getFullYear()));
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);
  const dosTime = (hours << 11) | (minutes << 5) | seconds;
  const dosDate = ((year - 1980) << 9) | (month << 5) | day;
  return {dosTime, dosDate};
}

export function createZipBlob(entries: ZipEntryInput[]): Blob {
  const encoder = new TextEncoder();
  const prepared = entries.map((entry) => {
    const cleanName = entry.name.replace(/^\/+/, '');
    const nameBytes = encoder.encode(cleanName);
    const crc = computeCrc32(entry.data);
    const {dosTime, dosDate} = toDosTimeDate(entry.mtime ?? new Date());
    return {
      nameBytes,
      data: entry.data,
      crc,
      dosTime,
      dosDate,
      localHeaderOffset: 0,
    };
  });

  const localParts: Uint8Array[] = [];
  let offset = 0;

  for (const item of prepared) {
    item.localHeaderOffset = offset;
    const header = new Uint8Array(30 + item.nameBytes.length);
    const view = new DataView(header.buffer);
    view.setUint32(0, 0x04034b50, true); // Local file header signature
    view.setUint16(4, 20, true); // Version needed to extract (2.0)
    view.setUint16(6, 0x0800, true); // General purpose bit flag: UTF-8 filename
    view.setUint16(8, 0, true); // Compression method: 0 = Store
    view.setUint16(10, item.dosTime, true);
    view.setUint16(12, item.dosDate, true);
    view.setUint32(14, item.crc, true);
    view.setUint32(18, item.data.byteLength, true); // Compressed size
    view.setUint32(22, item.data.byteLength, true); // Uncompressed size
    view.setUint16(26, item.nameBytes.length, true);
    view.setUint16(28, 0, true); // Extra field length
    header.set(item.nameBytes, 30);

    localParts.push(header, item.data);
    offset += header.byteLength + item.data.byteLength;
  }

  const centralDirStart = offset;
  const centralParts: Uint8Array[] = [];
  let centralDirSize = 0;

  for (const item of prepared) {
    const cd = new Uint8Array(46 + item.nameBytes.length);
    const view = new DataView(cd.buffer);
    view.setUint32(0, 0x02014b50, true); // Central file header signature
    view.setUint16(4, 20, true); // Version made by
    view.setUint16(6, 20, true); // Version needed to extract
    view.setUint16(8, 0x0800, true); // UTF-8 filename flag
    view.setUint16(10, 0, true); // Store
    view.setUint16(12, item.dosTime, true);
    view.setUint16(14, item.dosDate, true);
    view.setUint32(16, item.crc, true);
    view.setUint32(20, item.data.byteLength, true);
    view.setUint32(24, item.data.byteLength, true);
    view.setUint16(28, item.nameBytes.length, true);
    view.setUint16(30, 0, true); // Extra length
    view.setUint16(32, 0, true); // Comment length
    view.setUint16(34, 0, true); // Disk number
    view.setUint16(36, 0, true); // Internal file attributes
    view.setUint32(38, 0, true); // External file attributes
    view.setUint32(42, item.localHeaderOffset, true);
    cd.set(item.nameBytes, 46);

    centralParts.push(cd);
    centralDirSize += cd.byteLength;
  }

  const eocd = new Uint8Array(22);
  const eocdView = new DataView(eocd.buffer);
  eocdView.setUint32(0, 0x06054b50, true); // End of central directory signature
  eocdView.setUint16(4, 0, true); // Number of this disk
  eocdView.setUint16(6, 0, true); // Disk where central directory starts
  eocdView.setUint16(8, prepared.length, true);
  eocdView.setUint16(10, prepared.length, true);
  eocdView.setUint32(12, centralDirSize, true);
  eocdView.setUint32(16, centralDirStart, true);
  eocdView.setUint16(20, 0, true); // Comment length

  return new Blob(
    [
      ...(localParts as BlobPart[]),
      ...(centralParts as BlobPart[]),
      eocd as BlobPart,
    ],
    {type: 'application/zip'}
  );
}
