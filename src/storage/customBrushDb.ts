import {
  CustomBrushFolder,
  CustomBrushRecord,
  sanitizeCustomBrushFolder,
  sanitizeCustomBrushRecord,
} from '../types/customBrush';

const DB_NAME = 'shirobook-app-db';
const DB_VERSION = 1;
const STORE_CUSTOM_BRUSHES = 'customBrushes';
const STORE_CUSTOM_BRUSH_FOLDERS = 'customBrushFolders';

// Fallback memory store if IndexedDB is blocked in a restricted environment
const memoryCustomBrushes = new Map<string, CustomBrushRecord>();
const memoryCustomBrushFolders = new Map<string, CustomBrushFolder>();

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  if (typeof indexedDB === 'undefined') {
    dbPromise = Promise.resolve(null);
    return dbPromise;
  }

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_CUSTOM_BRUSHES)) {
          const brushStore = db.createObjectStore(STORE_CUSTOM_BRUSHES, {
            keyPath: 'id',
          });
          brushStore.createIndex('sortOrder', 'sortOrder', {unique: false});
        }
        if (!db.objectStoreNames.contains(STORE_CUSTOM_BRUSH_FOLDERS)) {
          const folderStore = db.createObjectStore(STORE_CUSTOM_BRUSH_FOLDERS, {
            keyPath: 'id',
          });
          folderStore.createIndex('sortOrder', 'sortOrder', {unique: false});
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

export async function listCustomBrushes(): Promise<CustomBrushRecord[]> {
  const db = await openDb();
  if (!db) {
    return Array.from(memoryCustomBrushes.values()).sort(
      (a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt
    );
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CUSTOM_BRUSHES, 'readonly');
      const req = tx.objectStore(STORE_CUSTOM_BRUSHES).getAll();
      req.onsuccess = () => {
        const items = (req.result as unknown[]).map((r, idx) =>
          sanitizeCustomBrushRecord(r, idx)
        );
        items.sort(
          (a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt
        );
        resolve(items);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function saveCustomBrush(brush: CustomBrushRecord): Promise<void> {
  const sanitized = sanitizeCustomBrushRecord(brush);
  const db = await openDb();
  if (!db) {
    memoryCustomBrushes.set(sanitized.id, sanitized);
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CUSTOM_BRUSHES, 'readwrite');
    tx.objectStore(STORE_CUSTOM_BRUSHES).put(sanitized);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveCustomBrushesBatch(
  brushes: readonly CustomBrushRecord[]
): Promise<void> {
  if (brushes.length === 0) return;
  const sanitized = brushes.map((b, idx) => sanitizeCustomBrushRecord(b, idx));
  const db = await openDb();
  if (!db) {
    for (const b of sanitized) {
      memoryCustomBrushes.set(b.id, b);
    }
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CUSTOM_BRUSHES, 'readwrite');
    const store = tx.objectStore(STORE_CUSTOM_BRUSHES);
    for (const b of sanitized) {
      store.put(b);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteCustomBrush(brushId: string): Promise<void> {
  const db = await openDb();
  if (!db) {
    memoryCustomBrushes.delete(brushId);
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CUSTOM_BRUSHES, 'readwrite');
    tx.objectStore(STORE_CUSTOM_BRUSHES).delete(brushId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteCustomBrushesBatch(
  brushIds: readonly string[]
): Promise<void> {
  if (brushIds.length === 0) return;
  const uniqueIds = Array.from(new Set(brushIds));
  const db = await openDb();
  if (!db) {
    for (const id of uniqueIds) {
      memoryCustomBrushes.delete(id);
    }
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CUSTOM_BRUSHES, 'readwrite');
    const store = tx.objectStore(STORE_CUSTOM_BRUSHES);
    for (const id of uniqueIds) {
      store.delete(id);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB delete failed'));
  });
}

export async function importCustomBrushesToDb(
  brushes: readonly CustomBrushRecord[],
  mode: 'merge' | 'replace'
): Promise<void> {
  const sanitized = brushes.map((b, idx) => sanitizeCustomBrushRecord(b, idx));
  const db = await openDb();
  if (!db) {
    if (mode === 'replace') {
      memoryCustomBrushes.clear();
    }
    for (const b of sanitized) {
      memoryCustomBrushes.set(b.id, b);
    }
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CUSTOM_BRUSHES, 'readwrite');
    const store = tx.objectStore(STORE_CUSTOM_BRUSHES);
    if (mode === 'replace') {
      store.clear();
    }
    for (const b of sanitized) {
      store.put(b);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
  });
}

export async function listCustomBrushFolders(): Promise<CustomBrushFolder[]> {
  const db = await openDb();
  if (!db) {
    return Array.from(memoryCustomBrushFolders.values()).sort(
      (a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt
    );
  }

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_CUSTOM_BRUSH_FOLDERS, 'readonly');
      const req = tx.objectStore(STORE_CUSTOM_BRUSH_FOLDERS).getAll();
      req.onsuccess = () => {
        const items = (req.result as unknown[]).map((r, idx) =>
          sanitizeCustomBrushFolder(r, idx)
        );
        items.sort(
          (a, b) => a.sortOrder - b.sortOrder || a.createdAt - b.createdAt
        );
        resolve(items);
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function saveCustomBrushFolder(
  folder: CustomBrushFolder
): Promise<void> {
  const sanitized = sanitizeCustomBrushFolder(folder);
  const db = await openDb();
  if (!db) {
    memoryCustomBrushFolders.set(sanitized.id, sanitized);
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CUSTOM_BRUSH_FOLDERS, 'readwrite');
    tx.objectStore(STORE_CUSTOM_BRUSH_FOLDERS).put(sanitized);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveCustomBrushFoldersBatch(
  folders: readonly CustomBrushFolder[]
): Promise<void> {
  if (folders.length === 0) return;
  const sanitized = folders.map((f, idx) => sanitizeCustomBrushFolder(f, idx));
  const db = await openDb();
  if (!db) {
    for (const f of sanitized) {
      memoryCustomBrushFolders.set(f.id, f);
    }
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CUSTOM_BRUSH_FOLDERS, 'readwrite');
    const store = tx.objectStore(STORE_CUSTOM_BRUSH_FOLDERS);
    for (const f of sanitized) {
      store.put(f);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteCustomBrushFolder(
  folderId: string,
  mode: 'keep-brushes' | 'delete-brushes' = 'keep-brushes'
): Promise<void> {
  const db = await openDb();
  if (!db) {
    memoryCustomBrushFolders.delete(folderId);
    for (const [id, brush] of memoryCustomBrushes.entries()) {
      if (brush.folderId === folderId) {
        if (mode === 'delete-brushes') {
          memoryCustomBrushes.delete(id);
        } else {
          memoryCustomBrushes.set(id, {
            ...brush,
            folderId: null,
            updatedAt: Date.now(),
          });
        }
      }
    }
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      [STORE_CUSTOM_BRUSH_FOLDERS, STORE_CUSTOM_BRUSHES],
      'readwrite'
    );
    const folderStore = tx.objectStore(STORE_CUSTOM_BRUSH_FOLDERS);
    const brushStore = tx.objectStore(STORE_CUSTOM_BRUSHES);
    folderStore.delete(folderId);

    const req = brushStore.getAll();
    req.onsuccess = () => {
      const now = Date.now();
      for (const raw of req.result as unknown[]) {
        const brush = sanitizeCustomBrushRecord(raw);
        if (brush.folderId === folderId) {
          if (mode === 'delete-brushes') {
            brushStore.delete(brush.id);
          } else {
            brushStore.put({
              ...brush,
              folderId: null,
              updatedAt: now,
            });
          }
        }
      }
    };

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
  });
}

export async function importCustomBrushFoldersToDb(
  folders: readonly CustomBrushFolder[],
  mode: 'merge' | 'replace'
): Promise<void> {
  const sanitized = folders.map((f, idx) => sanitizeCustomBrushFolder(f, idx));
  const db = await openDb();
  if (!db) {
    if (mode === 'replace') {
      memoryCustomBrushFolders.clear();
    }
    for (const f of sanitized) {
      memoryCustomBrushFolders.set(f.id, f);
    }
    return;
  }

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_CUSTOM_BRUSH_FOLDERS, 'readwrite');
    const store = tx.objectStore(STORE_CUSTOM_BRUSH_FOLDERS);
    if (mode === 'replace') {
      store.clear();
    }
    for (const f of sanitized) {
      store.put(f);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB write failed'));
  });
}
