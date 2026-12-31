// Actualización interna del código de la app (sin Play Store), con el complemento
// @capgo/capacitor-updater en modo propio: sin servidor de Capgo ni estadísticas.
//
// Cada publicación en GitHub Pages deja en /app/ un paquete con la app (sin los cantos) y
// un version.json. Al abrirse, la app compara versiones; si hay una nueva, la descarga en
// segundo plano y la deja lista: se aplica al reabrir la app o al tocar "Reiniciar".
import { REMOTE, isNative } from './store.js';
import { APP_VERSION } from './version.js';

const plugin = () => window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.CapacitorUpdater;

export const appVersion = APP_VERSION;

/** Hay que avisar al complemento de que esta versión arrancó bien; si no, vuelve a la anterior. */
export async function markAppReady() {
  if (!isNative() || !plugin()) return;
  try { await plugin().notifyAppReady(); } catch (e) { console.warn('notifyAppReady', e); }
}

const parts = v => String(v || '0').split('.').map(n => parseInt(n, 10) || 0);
export function isNewer(a, b) {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  }
  return false;
}

let pending = null;   // {id, version} listo para aplicar

/** Busca una versión nueva; si la hay, la descarga y la deja preparada. Devuelve la versión o null. */
export async function checkForUpdate() {
  if (!isNative() || !plugin()) return null;
  try {
    const r = await fetch(REMOTE + 'app/version.json', { cache: 'no-store' });
    if (!r.ok) return null;
    const info = await r.json();
    if (!info.version || !info.url || !isNewer(info.version, APP_VERSION)) return null;
    const url = /^https?:/.test(info.url) ? info.url : REMOTE + 'app/' + info.url;
    const bundle = await plugin().download({ url, version: info.version });
    await plugin().next({ id: bundle.id });     // se aplica al reabrir la app
    pending = bundle;
    return info.version;
  } catch (e) {
    console.warn('No se pudo comprobar o descargar la actualización', e);
    return null;
  }
}

/** Aplica ya la versión descargada (recarga la app). */
export async function applyNow() {
  if (pending && plugin()) { try { await plugin().set({ id: pending.id }); } catch (e) { console.warn(e); } }
}
