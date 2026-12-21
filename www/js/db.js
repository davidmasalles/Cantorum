// Almacenamiento local (IndexedDB) para los cantos que agrega el usuario.
// Los archivos se guardan como {type, name, data: ArrayBuffer} (más fiable que Blob en WKWebView).
const DB_NAME = 'coro-satb';
const DB_VERSION = 1;
let dbPromise;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('songs')) db.createObjectStore('songs', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('files')) db.createObjectStore('files');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function run(store, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transacción cancelada'));
  });
}

export const listSongs = () => run('songs', 'readonly', s => s.getAll());
export const getSong = id => run('songs', 'readonly', s => s.get(id));
export const saveSong = song => run('songs', 'readwrite', s => s.put(song));
export const deleteSong = id => run('songs', 'readwrite', s => s.delete(id));

export async function saveFile(key, file) {
  const data = await file.arrayBuffer();
  return run('files', 'readwrite', s => s.put({ type: file.type, name: file.name, size: file.size, data }, key));
}
export async function getFileBlob(key) {
  const rec = await run('files', 'readonly', s => s.get(key));
  if (!rec) return null;
  return new Blob([rec.data], { type: rec.type || 'application/octet-stream' });
}
export async function getFileInfo(key) {
  const rec = await run('files', 'readonly', s => s.get(key));
  return rec ? { name: rec.name, size: rec.size, type: rec.type } : null;
}
export const deleteFile = key => run('files', 'readwrite', s => s.delete(key));

// Pide al sistema que no borre los datos si falta espacio.
export function requestPersistence() {
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (_) {}
}
