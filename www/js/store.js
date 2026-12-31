// Cantos descargables (solo en la app instalada, Android/iOS).
//
// El APK no lleva los cantos: el catálogo y los archivos (PDF y audios) se descargan desde la
// versión publicada en GitHub Pages y quedan guardados en el teléfono (Cache Storage), así
// funcionan sin internet. Cada archivo tiene una huella (manifest.json): si cambia, se vuelve a
// bajar; si un canto es nuevo en una sección descargada, se baja solo al abrir la app con internet.
//
// En la versión web (navegador / ícono de inicio) no se usa: los archivos se sirven tal cual.

const DEFAULT_REMOTE = 'https://davidmasalles.github.io/Cantorum/';
// Para pruebas se puede apuntar a otra copia: localStorage['cantorum:remote'] = 'http://…/'
export const REMOTE = (() => { try { return localStorage.getItem('cantorum:remote') || DEFAULT_REMOTE; } catch (_) { return DEFAULT_REMOTE; } })();
const CACHE = 'cantorum-cantos-v1';
const LS_CATALOG = 'cantorum:catalog';
const LS_FILES = 'cantorum:files';        // ruta → huella de la copia guardada
const LS_SECTIONS = 'cantorum:sections';  // secciones que el usuario descargó
const LS_ASKED = 'cantorum:askedDownload';

export const isNative = () => !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());

const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (_) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };

const withTimeout = (p, ms) => Promise.race([p, new Promise((_, r) => setTimeout(() => r(new Error('tiempo agotado')), ms))]);
async function getJSON(url, ms = 12000) {
  const r = await withTimeout(fetch(url, { cache: 'no-store' }), ms);
  if (!r.ok) throw new Error(r.status + ' ' + url);
  return r.json();
}

// ---------- catálogo ----------
/** Descarga el catálogo completo (todas las secciones) desde GitHub Pages. */
async function fetchRemoteCatalog() {
  const base = REMOTE + 'songs/';
  const [entries, manifest] = await Promise.all([getJSON(base + 'index.json'), getJSON(base + 'manifest.json')]);
  const lists = await Promise.all(entries.map(async e => {
    if (typeof e === 'string') { const s = await getJSON(`${base}${e}/song.json`); return [{ ...s, id: e }]; }
    if (e && e.catalog) { const c = await getJSON(`${base}${e.catalog}/catalog.json`); return (c.songs || []).map(s => ({ base: e.catalog + '/', ...s })); }
    return [];
  }));
  return { songs: lists.flat(), manifest: manifest.files || {}, fetchedAt: Date.now() };
}

let memCatalog = null;
/** Catálogo guardado (sin red). */
export function cachedCatalog() { return memCatalog || (memCatalog = lsGet(LS_CATALOG, null)); }

/** Intenta actualizar el catálogo desde internet; si no hay conexión, usa el guardado. */
export async function refreshCatalog() {
  try {
    const c = await fetchRemoteCatalog();
    memCatalog = c; lsSet(LS_CATALOG, c);
    return { catalog: c, online: true };
  } catch (e) {
    console.warn('Sin conexión al catálogo; se usa el guardado', e);
    return { catalog: cachedCatalog(), online: false };
  }
}

// ---------- archivos de cada canto ----------
export const pathOf = (song, ref) => `${song.base || song.id + '/'}${ref}`;
export function filesOfSong(song) {
  const refs = [song.score, ...(song.versions || []).flatMap(v => Object.values(v.tracks || {}))].filter(Boolean);
  return [...new Set(refs.map(r => pathOf(song, r)))];
}
const sizeOf = (manifest, p) => (manifest[p] && manifest[p].size) || 0;

let cachePromise = null;
const cache = () => cachePromise || (cachePromise = caches.open(CACHE));
const keyOf = p => REMOTE + 'songs/' + p;

/** URL para reproducir o mostrar un archivo: copia guardada, o la de internet si aún no está. */
const urlCache = new Map();
export async function mediaUrl(path) {
  const saved = lsGet(LS_FILES, {});
  if (saved[path]) {
    if (urlCache.has(path)) return urlCache.get(path);
    try {
      const r = await (await cache()).match(keyOf(path));
      if (r) { const u = URL.createObjectURL(await r.blob()); urlCache.set(path, u); return u; }
    } catch (e) { console.warn(e); }
  }
  return keyOf(path) + (saved[path] ? '' : '');   // sin copia: directo desde internet
}

/** Contenido de un archivo (para el PDF). */
export async function mediaBytes(path) {
  const saved = lsGet(LS_FILES, {});
  if (saved[path]) {
    const r = await (await cache()).match(keyOf(path));
    if (r) return new Uint8Array(await r.arrayBuffer());
  }
  const r = await fetch(keyOf(path));
  if (!r.ok) throw new Error('No se pudo descargar ' + path);
  return new Uint8Array(await r.arrayBuffer());
}

export function isSongDownloaded(song) {
  const c = cachedCatalog(); const saved = lsGet(LS_FILES, {});
  return filesOfSong(song).every(p => saved[p] && (!c || !c.manifest[p] || saved[p] === c.manifest[p].hash));
}

/** Estado de una sección: cuánto ocupa, cuánto falta, si el usuario la descargó. */
export function sectionStatus(songs) {
  const c = cachedCatalog() || { manifest: {} };
  const saved = lsGet(LS_FILES, {});
  let total = 0, missing = 0, missingFiles = 0;
  for (const s of songs) for (const p of filesOfSong(s)) {
    const sz = sizeOf(c.manifest, p); total += sz;
    const ok = saved[p] && (!c.manifest[p] || saved[p] === c.manifest[p].hash);
    if (!ok) { missing += sz; missingFiles++; }
  }
  return { total, missing, missingFiles, complete: missingFiles === 0 };
}

export const downloadedSections = () => lsGet(LS_SECTIONS, []);
export function setSectionDownloaded(id, on) {
  const s = new Set(downloadedSections()); on ? s.add(id) : s.delete(id); lsSet(LS_SECTIONS, [...s]);
}
export const askedDownload = () => lsGet(LS_ASKED, false);
export const setAskedDownload = () => lsSet(LS_ASKED, true);

/** Descarga (o actualiza) los archivos de estos cantos. onProgress(bytesHechos, bytesTotales). */
let running = Promise.resolve();
export function downloadSongs(songs, onProgress = () => {}) {
  const job = running.then(() => doDownload(songs, onProgress));
  running = job.catch(() => {});
  return job;
}
async function doDownload(songs, onProgress) {
  const c = cachedCatalog() || { manifest: {} };
  const saved = lsGet(LS_FILES, {});
  const todo = [...new Set(songs.flatMap(filesOfSong))]
    .filter(p => !(saved[p] && (!c.manifest[p] || saved[p] === c.manifest[p].hash)));
  const total = todo.reduce((a, p) => a + sizeOf(c.manifest, p), 0);
  let done = 0, failed = 0;
  onProgress(0, total);
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (_) {}
  const ch = await cache();
  for (const p of todo) {
    try {
      const r = await fetch(keyOf(p), { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      await ch.put(keyOf(p), r);
      saved[p] = (c.manifest[p] && c.manifest[p].hash) || 'x';
      lsSet(LS_FILES, saved);
      if (urlCache.has(p)) { URL.revokeObjectURL(urlCache.get(p)); urlCache.delete(p); }
    } catch (e) { console.warn('Falló', p, e); failed++; }
    done += sizeOf(c.manifest, p);
    onProgress(done, total);
  }
  return { files: todo.length, failed, bytes: total };
}

/** Borra del teléfono los archivos de estos cantos. */
export async function removeSongs(songs) {
  const saved = lsGet(LS_FILES, {});
  const ch = await cache();
  for (const p of new Set(songs.flatMap(filesOfSong))) {
    await ch.delete(keyOf(p)).catch(() => {});
    delete saved[p];
    if (urlCache.has(p)) { URL.revokeObjectURL(urlCache.get(p)); urlCache.delete(p); }
  }
  lsSet(LS_FILES, saved);
}

/** Archivos guardados que ya no están en el catálogo (cantos retirados): se borran. */
export async function pruneOrphans() {
  const c = cachedCatalog(); if (!c) return;
  const saved = lsGet(LS_FILES, {}); const ch = await cache();
  for (const p of Object.keys(saved)) if (!c.manifest[p]) { await ch.delete(keyOf(p)).catch(() => {}); delete saved[p]; }
  lsSet(LS_FILES, saved);
}

export const fmtMB = b => b >= 1e6 ? (b / 1e6).toFixed(b >= 1e8 ? 0 : 1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1e3)) + ' KB';
