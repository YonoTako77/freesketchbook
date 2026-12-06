import {
  DockPosition,
  GlobalPressureSettings,
  ToolBrushProfileMap,
  normalizeHistoryLimit,
  resolveToolBrushProfileMap,
} from '../types/board';
import {
  CustomGradientPreset,
  sanitizeCustomGradientPresets,
} from '../types/gradient';
import {resolveGlobalPressureSettings} from '../engine/strokeDynamics';
import {
  ShortcutMap,
  sanitizeShortcutMap,
} from '../shortcuts/shortcutRegistry';
import {
  CustomBrushFolder,
  CustomBrushRecord,
  MAX_CUSTOM_BRUSHES,
  MAX_CUSTOM_BRUSH_FOLDERS,
  generateCustomBrushFolderId,
  generateCustomBrushId,
  sanitizeCustomBrushFolder,
  sanitizeCustomBrushRecord,
} from '../types/customBrush';

const ARCHIVE_MAGIC = 'SHIROBRD';
const ARCHIVE_HEADER_BYTES = 16; // 8 magic + 4 version + 4 manifestLength
const ARCHIVE_FORMAT_VERSION = 3;
const MIN_SUPPORTED_FORMAT_VERSION = 1;
const MAX_MANIFEST_BYTES = 16 * 1024 * 1024; // 16 MiB safety cap
const MAX_TILES_PER_ARCHIVE = 100_000;
const MAX_SINGLE_TILE_BYTES = 20 * 1024 * 1024; // 20 MiB safety cap per tile
const MAX_SINGLE_BRUSH_ASSET_BYTES = 10 * 1024 * 1024; // 10 MiB safety cap per brush asset

export type BackupImportMode = 'merge' | 'replace';

export interface BackupAppSettings {
  shortcuts: ShortcutMap;
  dockPosition: DockPosition;
  stylusOnlyMode: boolean;
  globalPressure?: GlobalPressureSettings;
  toolBrushProfiles?: ToolBrushProfileMap;
  historyLimit?: number;
  customGradients?: CustomGradientPreset[];
}

export interface SettingsMigrationSelection {
  importBrushes: boolean;
  brushMode: BackupImportMode;
  shortcuts: boolean;
  globalPressure: boolean;
  customGradients: boolean;
  toolBrushProfiles: boolean;
  dockPosition: boolean;
  stylusOnlyMode: boolean;
  historyLimit: boolean;
}

interface ManifestCustomBrushEntry {
  brush: Omit<CustomBrushRecord, 'tipBlob' | 'grainBlob'>;
  tipByteLength: number;
  tipMimeType: string;
  grainByteLength: number;
  grainMimeType: string;
}

interface SettingsBackupManifest {
  formatVersion: 3;
  scope: 'full';
  exportedAt: number;
  boards: [];
  tileEntries: [];
  settings?: BackupAppSettings;
  customBrushEntries?: ManifestCustomBrushEntry[];
  customBrushFolders?: CustomBrushFolder[];
}

export interface BackupPreview {
  exportedAt: number;
  ignoredBoardCount: number;
  customBrushCount: number;
  customBrushFolderCount: number;
  fileSizeBytes: number;
  hasSettings: boolean;
  settings?: BackupAppSettings;
  /** Internal validated custom brush index + byte offset for lazy File.slice extraction */
  _customBrushEntries: ManifestCustomBrushEntry[];
  _customBrushFolders: CustomBrushFolder[];
  _brushDataOffset: number;
}

const VALID_DOCK_POSITIONS: ReadonlySet<DockPosition> = new Set([
  'top',
  'bottom',
  'left',
  'right',
]);

function clampFinite(
  value: unknown,
  min: number,
  max: number,
  fallback: number
): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function sanitizeSettings(raw: unknown): BackupAppSettings | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const obj = raw as Record<string, unknown>;
  const dockPos =
    typeof obj.dockPosition === 'string' &&
    VALID_DOCK_POSITIONS.has(obj.dockPosition as DockPosition)
      ? (obj.dockPosition as DockPosition)
      : 'bottom';

  const settings: BackupAppSettings = {
    shortcuts: sanitizeShortcutMap(obj.shortcuts),
    dockPosition: dockPos,
    stylusOnlyMode: Boolean(obj.stylusOnlyMode),
  };
  if (obj.globalPressure && typeof obj.globalPressure === 'object') {
    settings.globalPressure = resolveGlobalPressureSettings(
      obj.globalPressure as Partial<GlobalPressureSettings>
    );
  }
  if (obj.toolBrushProfiles && typeof obj.toolBrushProfiles === 'object') {
    settings.toolBrushProfiles = resolveToolBrushProfileMap(
      obj.toolBrushProfiles as Partial<ToolBrushProfileMap>
    );
  }
  if (
    typeof obj.historyLimit === 'number' &&
    Number.isFinite(obj.historyLimit)
  ) {
    settings.historyLimit = normalizeHistoryLimit(obj.historyLimit);
  }
  if (Array.isArray(obj.customGradients)) {
    const cleanGrads = sanitizeCustomGradientPresets(obj.customGradients);
    if (cleanGrads.length > 0) {
      settings.customGradients = cleanGrads;
    }
  }
  return settings;
}

/**
 * Pack ShiroBook app settings and custom brush assets (without infinite boards)
 * into a compact binary archive compatible with ShiroBook's settings migration importer.
 */
export function packSettingsBackupArchive(options: {
  settings: BackupAppSettings;
  customBrushes?: readonly CustomBrushRecord[];
  customBrushFolders?: readonly CustomBrushFolder[];
}): Blob {
  const {settings, customBrushes, customBrushFolders} = options;

  const sanitizedFolders: CustomBrushFolder[] =
    customBrushFolders && customBrushFolders.length > 0
      ? customBrushFolders
          .slice(0, MAX_CUSTOM_BRUSH_FOLDERS)
          .map((f, idx) => sanitizeCustomBrushFolder(f, idx))
      : [];

  const customBrushEntries: ManifestCustomBrushEntry[] = [];
  const brushAssetBlobs: Blob[] = [];

  if (customBrushes && customBrushes.length > 0) {
    for (const rawBrush of customBrushes.slice(0, MAX_CUSTOM_BRUSHES)) {
      const sanitized = sanitizeCustomBrushRecord(rawBrush);
      const {tipBlob, grainBlob, ...meta} = sanitized;
      const validTip = tipBlob && tipBlob.size > 0 ? tipBlob : undefined;
      const validGrain =
        grainBlob && grainBlob.size > 0 ? grainBlob : undefined;

      customBrushEntries.push({
        brush: meta,
        tipByteLength: validTip ? validTip.size : 0,
        tipMimeType: validTip?.type || 'image/png',
        grainByteLength: validGrain ? validGrain.size : 0,
        grainMimeType: validGrain?.type || 'image/png',
      });
      if (validTip) brushAssetBlobs.push(validTip);
      if (validGrain) brushAssetBlobs.push(validGrain);
    }
  }

  const manifest: SettingsBackupManifest = {
    formatVersion: ARCHIVE_FORMAT_VERSION,
    scope: 'full',
    exportedAt: Date.now(),
    boards: [],
    tileEntries: [],
    settings,
    ...(customBrushEntries.length > 0 ? {customBrushEntries} : {}),
    ...(sanitizedFolders.length > 0
      ? {customBrushFolders: sanitizedFolders}
      : {}),
  };

  const encoder = new TextEncoder();
  const manifestBytes = encoder.encode(JSON.stringify(manifest));

  const header = new Uint8Array(ARCHIVE_HEADER_BYTES);
  for (let i = 0; i < ARCHIVE_MAGIC.length; i++) {
    header[i] = ARCHIVE_MAGIC.charCodeAt(i);
  }
  const view = new DataView(header.buffer);
  view.setUint32(8, ARCHIVE_FORMAT_VERSION, true);
  view.setUint32(12, manifestBytes.byteLength, true);

  return new Blob([header, manifestBytes, ...brushAssetBlobs], {
    type: 'application/octet-stream',
  });
}

/**
 * Inspect and validate a legacy `.shiroboard` or ShiroBook settings backup archive.
 * Infinite board records and tile payloads are skipped safely while computing the exact
 * byte offset to the custom brush asset blobs.
 */
export async function inspectBackupArchive(file: File): Promise<BackupPreview> {
  if (!file || file.size < ARCHIVE_HEADER_BYTES) {
    throw new Error(
      '対応するバックアップファイルではありません（ファイルサイズが不足しています）'
    );
  }

  const headerBuf = await file.slice(0, ARCHIVE_HEADER_BYTES).arrayBuffer();
  const headerBytes = new Uint8Array(headerBuf);
  let magic = '';
  for (let i = 0; i < ARCHIVE_MAGIC.length; i++) {
    magic += String.fromCharCode(headerBytes[i]);
  }
  if (magic !== ARCHIVE_MAGIC) {
    throw new Error(
      '非対応のファイル形式です。旧ShiroBoard の .shiroboard バックアップ、または ShiroBook 設定バックアップを選択してください'
    );
  }

  const headerView = new DataView(headerBuf);
  const version = headerView.getUint32(8, true);
  if (
    version < MIN_SUPPORTED_FORMAT_VERSION ||
    version > ARCHIVE_FORMAT_VERSION
  ) {
    throw new Error(
      `このバックアップの形式バージョン（v${version}）は現在のアプリでは読み込めません`
    );
  }

  const manifestLen = headerView.getUint32(12, true);
  if (
    manifestLen <= 0 ||
    manifestLen > MAX_MANIFEST_BYTES ||
    ARCHIVE_HEADER_BYTES + manifestLen > file.size
  ) {
    throw new Error(
      'バックアップファイルのヘッダ情報が破損しているか、途中で途切れています'
    );
  }

  const manifestBuf = await file
    .slice(ARCHIVE_HEADER_BYTES, ARCHIVE_HEADER_BYTES + manifestLen)
    .arrayBuffer();
  const manifestText = new TextDecoder('utf-8', {fatal: true}).decode(
    manifestBuf
  );

  let parsed: unknown;
  try {
    parsed = JSON.parse(manifestText);
  } catch {
    throw new Error('バックアップ内のメタデータを解析できませんでした');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('バックアップの構造が不正です');
  }

  const rawManifest = parsed as Record<string, unknown>;
  if (rawManifest.formatVersion !== version) {
    throw new Error('バックアップの形式バージョンが一致しません');
  }

  const scope = rawManifest.scope === 'board' ? 'board' : 'full';
  if (scope === 'board') {
    throw new Error(
      '個別ボードの書き出しファイルには設定・カスタムブラシが含まれていません。全データバックアップ（.shiroboard）を選択してください'
    );
  }

  const ignoredBoardCount = Array.isArray(rawManifest.boards)
    ? rawManifest.boards.length
    : 0;

  // Skip tile payloads by summing their byte lengths to locate brush asset blobs accurately
  let totalTileBytes = 0;
  if (Array.isArray(rawManifest.tileEntries)) {
    if (rawManifest.tileEntries.length > MAX_TILES_PER_ARCHIVE) {
      throw new Error('バックアップ内のタイル索引が上限を超えています');
    }
    for (const rawEntry of rawManifest.tileEntries) {
      if (!rawEntry || typeof rawEntry !== 'object') {
        throw new Error('バックアップ内のデータ構造が破損しています');
      }
      const byteLength = (rawEntry as Record<string, unknown>).byteLength;
      if (
        typeof byteLength !== 'number' ||
        !Number.isInteger(byteLength) ||
        byteLength <= 0 ||
        byteLength > MAX_SINGLE_TILE_BYTES
      ) {
        throw new Error('バックアップ内のデータサイズが不正です');
      }
      totalTileBytes += byteLength;
    }
  }

  let totalBrushBytes = 0;
  const validatedCustomBrushes: ManifestCustomBrushEntry[] = [];
  if (version >= 2 && Array.isArray(rawManifest.customBrushEntries)) {
    if (rawManifest.customBrushEntries.length > MAX_CUSTOM_BRUSHES) {
      throw new Error('バックアップ内のカスタムブラシ数が上限を超えています');
    }
    rawManifest.customBrushEntries.forEach((rawEntry, idx) => {
      if (!rawEntry || typeof rawEntry !== 'object') {
        throw new Error('カスタムブラシ索引に破損した項目が含まれています');
      }
      const entry = rawEntry as Record<string, unknown>;
      const tipByteLength = entry.tipByteLength;
      const grainByteLength = entry.grainByteLength;
      if (
        typeof tipByteLength !== 'number' ||
        !Number.isInteger(tipByteLength) ||
        tipByteLength < 0 ||
        tipByteLength > MAX_SINGLE_BRUSH_ASSET_BYTES ||
        typeof grainByteLength !== 'number' ||
        !Number.isInteger(grainByteLength) ||
        grainByteLength < 0 ||
        grainByteLength > MAX_SINGLE_BRUSH_ASSET_BYTES
      ) {
        throw new Error('カスタムブラシ画像データサイズが不正です');
      }
      const sanitizedBrush = sanitizeCustomBrushRecord(entry.brush, idx);
      const {tipBlob: _t, grainBlob: _g, ...brushMeta} = sanitizedBrush;
      const tipMimeType =
        typeof entry.tipMimeType === 'string' &&
        /^image\/(png|webp|jpeg)$/.test(entry.tipMimeType)
          ? entry.tipMimeType
          : 'image/png';
      const grainMimeType =
        typeof entry.grainMimeType === 'string' &&
        /^image\/(png|webp|jpeg)$/.test(entry.grainMimeType)
          ? entry.grainMimeType
          : 'image/png';

      totalBrushBytes += tipByteLength + grainByteLength;
      validatedCustomBrushes.push({
        brush: brushMeta,
        tipByteLength,
        tipMimeType,
        grainByteLength,
        grainMimeType,
      });
    });
  }

  const validatedCustomFolders: CustomBrushFolder[] = [];
  if (version >= 3 && Array.isArray(rawManifest.customBrushFolders)) {
    if (rawManifest.customBrushFolders.length > MAX_CUSTOM_BRUSH_FOLDERS) {
      throw new Error('バックアップ内のブラシフォルダ数が上限を超えています');
    }
    rawManifest.customBrushFolders.forEach((rawFolder, idx) => {
      validatedCustomFolders.push(sanitizeCustomBrushFolder(rawFolder, idx));
    });
  }

  const expectedFileSize =
    ARCHIVE_HEADER_BYTES + manifestLen + totalTileBytes + totalBrushBytes;
  if (expectedFileSize !== file.size) {
    throw new Error(
      'バックアップファイルのサイズが一致しません（転送中に破損した可能性があります）'
    );
  }

  const exportedAt = clampFinite(
    rawManifest.exportedAt,
    0,
    Date.now() + 86_400_000 * 365,
    file.lastModified || Date.now()
  );

  const settings = sanitizeSettings(rawManifest.settings);

  if (
    !settings &&
    validatedCustomBrushes.length === 0 &&
    validatedCustomFolders.length === 0
  ) {
    throw new Error(
      'このファイルには取り込める設定やカスタムブラシが含まれていません'
    );
  }

  return {
    exportedAt,
    ignoredBoardCount,
    customBrushCount: validatedCustomBrushes.length,
    customBrushFolderCount: validatedCustomFolders.length,
    fileSizeBytes: file.size,
    hasSettings: Boolean(settings),
    settings,
    _customBrushEntries: validatedCustomBrushes,
    _customBrushFolders: validatedCustomFolders,
    _brushDataOffset: ARCHIVE_HEADER_BYTES + manifestLen + totalTileBytes,
  };
}

/**
 * Lazily slice custom brush tip/grain PNG blobs from the File into IndexedDB-ready arrays.
 * Infinite board records & tile blobs are completely ignored.
 */
export function prepareBrushImportRecords(
  file: File,
  preview: BackupPreview,
  mode: BackupImportMode
): {
  customBrushes: CustomBrushRecord[];
  customBrushFolders: CustomBrushFolder[];
} {
  let cursor = preview._brushDataOffset;

  const seenFolderIds = new Set<string>();
  const folderIdMap = new Map<string, string>();
  const finalCustomBrushFolders: CustomBrushFolder[] =
    preview._customBrushFolders.map((folder, idx) => {
      let targetFolderId =
        mode === 'merge' ? generateCustomBrushFolderId() : folder.id;
      if (seenFolderIds.has(targetFolderId)) {
        targetFolderId = generateCustomBrushFolderId();
      }
      seenFolderIds.add(targetFolderId);
      folderIdMap.set(folder.id, targetFolderId);
      return sanitizeCustomBrushFolder(
        {
          ...folder,
          id: targetFolderId,
        },
        idx
      );
    });

  const seenBrushIds = new Set<string>();
  const finalCustomBrushes: CustomBrushRecord[] = [];

  for (const entry of preview._customBrushEntries) {
    let tipBlob: Blob | undefined;
    if (entry.tipByteLength > 0) {
      const end = cursor + entry.tipByteLength;
      tipBlob = file.slice(cursor, end, entry.tipMimeType);
      cursor = end;
    }
    let grainBlob: Blob | undefined;
    if (entry.grainByteLength > 0) {
      const end = cursor + entry.grainByteLength;
      grainBlob = file.slice(cursor, end, entry.grainMimeType);
      cursor = end;
    }

    let brushId =
      mode === 'merge' ? generateCustomBrushId() : entry.brush.id;
    if (seenBrushIds.has(brushId)) {
      brushId = generateCustomBrushId();
    }
    seenBrushIds.add(brushId);

    const mappedFolderId =
      entry.brush.folderId && folderIdMap.has(entry.brush.folderId)
        ? folderIdMap.get(entry.brush.folderId)!
        : null;

    finalCustomBrushes.push(
      sanitizeCustomBrushRecord({
        ...entry.brush,
        id: brushId,
        folderId: mappedFolderId,
        ...(tipBlob ? {tipBlob} : {}),
        ...(grainBlob ? {grainBlob} : {}),
      })
    );
  }

  return {
    customBrushes: finalCustomBrushes,
    customBrushFolders: finalCustomBrushFolders,
  };
}

export function buildSettingsBackupFilename(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `shirobook-settings-${yyyy}${mm}${dd}-${hh}${min}.shiroboard`;
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
