/**
 * Lightweight per-page timelapse frame storage backed by IndexedDB.
 * Stores scaled JPEG Blobs (long edge <= 1080px) per pageId and
 * automatically prunes the oldest frames once count exceeds 1800.
 */

export const TIMELAPSE_DB_NAME = 'shirobook_timelapse_v1';
export const TIMELAPSE_DB_VERSION = 1;
export const TIMELAPSE_FRAMES_STORE = 'frames';

export const TIMELAPSE_MAX_FRAMES = 1800;
export const TIMELAPSE_MAX_LONG_SIDE = 1080;
export const TIMELAPSE_JPEG_QUALITY = 0.82;
export const TIMELAPSE_DEBOUNCE_MS = 350;

export interface TimelapseFrameRecord {
  id: number;
  pageId: string;
  createdAt: number;
  width: number;
  height: number;
  blob: Blob;
  byteLength: number;
}

export interface TimelapsePageStats {
  count: number;
  totalBytes: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openTimelapseDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is unavailable'));
  }
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(TIMELAPSE_DB_NAME, TIMELAPSE_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(TIMELAPSE_FRAMES_STORE)) {
        const store = db.createObjectStore(TIMELAPSE_FRAMES_STORE, {
          keyPath: 'id',
          autoIncrement: true,
        });
        store.createIndex('by_page', 'pageId', {unique: false});
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    req.onerror = () => {
      dbPromise = null;
      reject(req.error ?? new Error('Failed to open timelapse IndexedDB'));
    };
  });
  return dbPromise;
}

export async function appendTimelapseFrame(
  pageId: string,
  blob: Blob,
  width: number,
  height: number,
  maxFrames = TIMELAPSE_MAX_FRAMES
): Promise<{count: number; pruned: number}> {
  if (!pageId || !blob || blob.size === 0) {
    return {count: 0, pruned: 0};
  }
  try {
    const db = await openTimelapseDb();
    return await new Promise<{count: number; pruned: number}>((resolve, reject) => {
      const tx = db.transaction(TIMELAPSE_FRAMES_STORE, 'readwrite');
      const store = tx.objectStore(TIMELAPSE_FRAMES_STORE);
      const index = store.index('by_page');

      let finalCount = 0;
      let pruned = 0;

      const addReq = store.add({
        pageId,
        createdAt: Date.now(),
        width: Math.max(2, Math.round(width)),
        height: Math.max(2, Math.round(height)),
        blob,
        byteLength: blob.size,
      });

      addReq.onsuccess = () => {
        const keysReq = index.getAllKeys(IDBKeyRange.only(pageId));
        keysReq.onsuccess = () => {
          const keys = (keysReq.result as number[]).slice().sort((a, b) => a - b);
          if (keys.length > maxFrames) {
            const excess = keys.length - maxFrames;
            pruned = excess;
            for (let i = 0; i < excess; i++) {
              store.delete(keys[i]);
            }
            finalCount = maxFrames;
          } else {
            finalCount = keys.length;
          }
        };
      };

      tx.oncomplete = () => resolve({count: finalCount, pruned});
      tx.onerror = () =>
        reject(tx.error ?? new Error('Failed to append timelapse frame'));
      tx.onabort = () =>
        reject(tx.error ?? new Error('Timelapse append transaction aborted'));
    });
  } catch (err) {
    console.warn('appendTimelapseFrame failed:', err);
    return {count: 0, pruned: 0};
  }
}

export async function listTimelapseFrames(
  pageId: string
): Promise<TimelapseFrameRecord[]> {
  if (!pageId) return [];
  try {
    const db = await openTimelapseDb();
    return await new Promise<TimelapseFrameRecord[]>((resolve, reject) => {
      const tx = db.transaction(TIMELAPSE_FRAMES_STORE, 'readonly');
      const index = tx.objectStore(TIMELAPSE_FRAMES_STORE).index('by_page');
      const req = index.getAll(IDBKeyRange.only(pageId));
      req.onsuccess = () => {
        const rows = (req.result as TimelapseFrameRecord[] | undefined) ?? [];
        rows.sort((a, b) => a.id - b.id);
        resolve(rows);
      };
      req.onerror = () =>
        reject(req.error ?? new Error('Failed to list timelapse frames'));
    });
  } catch (err) {
    console.warn('listTimelapseFrames failed:', err);
    return [];
  }
}

export async function getTimelapseStats(
  pageId: string
): Promise<TimelapsePageStats> {
  if (!pageId) return {count: 0, totalBytes: 0};
  try {
    const db = await openTimelapseDb();
    return await new Promise<TimelapsePageStats>((resolve, reject) => {
      const tx = db.transaction(TIMELAPSE_FRAMES_STORE, 'readonly');
      const index = tx.objectStore(TIMELAPSE_FRAMES_STORE).index('by_page');
      let count = 0;
      let totalBytes = 0;
      const cursorReq = index.openCursor(IDBKeyRange.only(pageId));
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) {
          resolve({count, totalBytes});
          return;
        }
        const rec = cursor.value as Partial<TimelapseFrameRecord>;
        count += 1;
        totalBytes +=
          typeof rec.byteLength === 'number'
            ? rec.byteLength
            : rec.blob?.size ?? 0;
        cursor.continue();
      };
      cursorReq.onerror = () =>
        reject(cursorReq.error ?? new Error('Failed to read timelapse stats'));
    });
  } catch (err) {
    console.warn('getTimelapseStats failed:', err);
    return {count: 0, totalBytes: 0};
  }
}

export async function clearTimelapseFrames(pageId: string): Promise<void> {
  if (!pageId) return;
  await clearTimelapseFramesForPages([pageId]);
}

export async function clearTimelapseFramesForPages(
  pageIds: readonly string[]
): Promise<void> {
  const uniqueIds = Array.from(new Set(pageIds.filter(Boolean)));
  if (uniqueIds.length === 0) return;
  try {
    const db = await openTimelapseDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(TIMELAPSE_FRAMES_STORE, 'readwrite');
      const store = tx.objectStore(TIMELAPSE_FRAMES_STORE);
      const index = store.index('by_page');

      for (const pageId of uniqueIds) {
        const keysReq = index.getAllKeys(IDBKeyRange.only(pageId));
        keysReq.onsuccess = () => {
          const keys = (keysReq.result as IDBValidKey[] | undefined) ?? [];
          for (const key of keys) {
            store.delete(key);
          }
        };
      }

      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error('Failed to clear timelapse frames'));
      tx.onabort = () =>
        reject(tx.error ?? new Error('Timelapse clear transaction aborted'));
    });
  } catch (err) {
    console.warn('clearTimelapseFramesForPages failed:', err);
  }
}
