// Cantorum — app principal (sin frameworks, sin paso de compilación).
import * as db from './db.js';
import { MultiPlayer, noteLabel } from './player.js';
import { ScoreView, preloadPdfEngine } from './score.js';
import * as store from './store.js';
import * as upd from './updater.js';
const NATIVE = store.isNative();

const VOICES = [
  { id: 'S', name: 'Soprano' },
  { id: 'A', name: 'Contralto' },
  { id: 'T', name: 'Tenor' },
  { id: 'B', name: 'Bajo' },
];
// Todas las pistas de voz posibles. A1 y A2 aparecen en el mezclador como un solo cuadro de Contralto.
const TRACK_IDS = ['S', 'A', 'A1', 'A2', 'T', 'B'];
const LIMIT_MSG = 'Puedes poner en solo hasta 2 voces a la vez. Quita el solo de una para elegir otra.';
const TRACK_NAMES = { S: 'Soprano', A: 'Contralto', A1: 'Contralto 1', A2: 'Contralto 2', T: 'Tenor', B: 'Bajo' };
const colorOf = id => `var(--${id[0]})`;
const RATES = [0.5, 0.6, 0.7, 0.75, 0.8, 0.9, 1, 1.1, 1.25];

// Secciones del menú principal. Cada canto lleva "section" en su song.json (por defecto: motecta).
const SECTIONS = [
  { id: 'kyriale', name: 'Kyriale Romanum', sub: 'Canto gregoriano del Ordinario de la Misa', img: 'img/kyriale.jpg', pos: '50% 38%',
    empty: 'Aquí estará el Kyriale completo. Muy pronto agregaremos sus cantos.' },
  { id: 'missa', name: 'Missa Brevis', sub: 'Misas polifónicas', img: 'img/missa.jpg', pos: '50% 22%',
    empty: 'Aquí estarán las misas polifónicas. Por ahora esta sección está vacía.' },
  { id: 'motecta', name: 'Motecta Sacra', sub: 'Motetes polifónicos', img: 'img/motecta.jpg', pos: '50% 40%',
    empty: 'Aún no hay motetes en esta sección.' },
];
const DEFAULT_SECTION = 'motecta';
const sectionOf = song => SECTIONS.some(x => x.id === song.section) ? song.section : DEFAULT_SECTION;
const sectionById = id => SECTIONS.find(x => x.id === id);

const $app = document.getElementById('app');
let cleanup = null;

// ---------- utilidades ----------
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = t => { t = Math.max(0, t || 0); const m = Math.floor(t / 60); const s = Math.floor(t % 60); return `${m}:${String(s).padStart(2, '0')}`; };
const h = html => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
function toast(msg, ms = 2200) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove('show'), ms);
}
const ICON = {
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4.2" height="14" rx="1.2"/><rect x="13.8" y="5" width="4.2" height="14" rx="1.2"/></svg>',
  prev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 5v14M18 6l-8 6 8 6z" fill="currentColor"/></svg>',
  next: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 5v14M6 6l8 6-8 6z" fill="currentColor"/></svg>',
  loop: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12"/><path d="M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  note: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
  person: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
  follow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12l7 7 7-7"/></svg>',
  fs: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
  fsExit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>',
  qr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20h.01M17 20h4v-3"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5"/><path d="M5 20h14"/></svg>',
  chev: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg>',
};

// ---------- fuente de cantos (incluidos + del usuario) ----------
const objectUrls = new Set();
async function loadBundled() {
  if (NATIVE) {
    const c = store.cachedCatalog() || (await store.refreshCatalog()).catalog;
    return c ? c.songs.map(s => ({ ...s, source: 'bundled' })) : [];
  }
  try {
    const fresh = { cache: 'no-cache' };   // siempre la lista más reciente (con copia si no hay internet)
    const entries = await (await fetch('songs/index.json', fresh)).json();
    const lists = await Promise.all(entries.map(async e => {
      try {
        if (typeof e === 'string') {          // un canto: songs/<id>/song.json
          const s = await (await fetch(`songs/${e}/song.json`, fresh)).json();
          return [{ ...s, id: e, source: 'bundled' }];
        }
        if (e && e.catalog) {                 // muchos cantos: songs/<catálogo>/catalog.json
          const c = await (await fetch(`songs/${e.catalog}/catalog.json`, fresh)).json();
          return (c.songs || []).map(s => ({ base: e.catalog + '/', ...s, source: 'bundled' }));
        }
      } catch (err) { console.warn('No se pudo cargar', e, err); }
      return [];
    }));
    return lists.flat();
  } catch (e) { console.warn('No se pudieron cargar los cantos incluidos', e); return []; }
}
let songsCache = null;
async function loadAllSongs() {
  if (!songsCache) songsCache = loadAllSongsFresh();
  const r = await songsCache; songsCache = null;   // se recarga en cada pantalla (por los cantos propios)
  return r;
}
async function loadAllSongsFresh() {
  const [bundled, user] = await Promise.all([loadBundled(), db.listSongs().catch(() => [])]);
  user.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  return { bundled, user: user.map(s => ({ ...s, source: 'user' })) };
}
async function findSong(id) {
  const { bundled, user } = await loadAllSongs();
  return [...bundled, ...user].find(s => s.id === id);
}
async function resolveUrl(song, ref) {
  if (!ref) return null;
  if (song.source === 'bundled') return NATIVE ? store.mediaUrl(store.pathOf(song, ref)) : `songs/${song.base || song.id + '/'}${ref}`;
  const blob = await db.getFileBlob(ref);
  if (!blob) return null;
  const url = URL.createObjectURL(blob); objectUrls.add(url); return url;
}
async function loadScoreData(song) {
  if (song.source === 'bundled' && NATIVE) return store.mediaBytes(store.pathOf(song, song.score));
  if (song.source === 'bundled') return new Uint8Array(await (await fetch(`songs/${song.base || song.id + '/'}${song.score}`)).arrayBuffer());
  const blob = await db.getFileBlob(song.score);
  return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
}
function revokeUrls() { objectUrls.forEach(u => URL.revokeObjectURL(u)); objectUrls.clear(); }

// ---------- enrutador ----------
async function route() {
  if (cleanup) { try { cleanup(); } catch (e) { console.warn(e); } cleanup = null; }
  closeSheet();
  const hash = location.hash.replace(/^#\/?/, '');
  const [view, id] = hash.split('/').map(decodeURIComponent);
  if (view === 'song' && id) return showSong(id);
  if (view === 's' && sectionById(id)) return showSection(id);
  if (view === 'add') return showForm(null, sectionById(id) ? id : DEFAULT_SECTION);
  if (view === 'edit' && id) return showForm(id);
  return showHome();
}
window.addEventListener('hashchange', route);
const go = path => { location.hash = path; };

// ---------- hoja inferior ----------
function openSheet(content) {
  closeSheet();
  const bg = h('<div class="sheet-bg"></div>');
  const sh = h('<div class="sheet" role="dialog"><div class="grab"></div></div>');
  sh.append(content);
  bg.addEventListener('click', closeSheet);
  document.body.append(bg, sh);
  return sh;
}
function closeSheet() { document.querySelectorAll('.sheet, .sheet-bg').forEach(e => e.remove()); }
function confirmSheet(title, text, okLabel, danger = false) {
  return new Promise(res => {
    const c = h(`<div><h3>${esc(title)}</h3><p>${esc(text)}</p>
      <button class="opt ${danger ? 'danger' : ''}" data-ok>${esc(okLabel)}</button>
      <button class="opt" data-no>Cancelar</button></div>`);
    c.querySelector('[data-ok]').onclick = () => { closeSheet(); res(true); };
    c.querySelector('[data-no]').onclick = () => { closeSheet(); res(false); };
    openSheet(c);
  });
}

// ================= BIBLIOTECA =================
const CREDITS = `“O magnum mysterium”: edición de James Gibb.<br>Audios y partituras de “Adoremus in aeternum”, “Ave Maria”, “Alleluia” (Guerrero) y el himno “Stabat Mater”, y audios de la «Missa Beata Mater»: ccwatershed.org.<br>“Iesu dulcis memoria”, “Iesu rex admirabilis” y «Missa Beata Mater»: ediciones de Nancho Álvarez (tomasluisdevictoria.org).`;

const WEB_URL = 'https://davidmasalles.github.io/Cantorum/';

/** Código QR en grande para compartir la versión web de la app. Se cierra al tocar. */
function openShareQR() {
  const ov = h(`<div class="qr-full" role="dialog" aria-label="Código QR de Cantorum">
    <div class="qr-card">
      <div class="qr-code"><img src="img/qr-web.svg" alt="Código QR de la versión web"><img class="qr-logo" src="icons/icon-192.png" alt=""></div>
      <div class="qr-title">Cantorum</div>
      <div class="qr-url">${WEB_URL.replace('https://', '')}</div>
    </div>
    <p class="qr-hint">Escanea con la cámara para abrir la versión web.</p>
    <button class="qr-share" data-share>Compartir enlace</button>
    <button class="qr-close" aria-label="Cerrar">${ICON.close || '✕'}</button>
  </div>`);
  const close = () => ov.remove();
  ov.onclick = e => { if (!e.target.closest('[data-share]')) close(); };
  ov.querySelector('[data-share]').onclick = async e => {
    e.stopPropagation();
    try {
      if (navigator.share) await navigator.share({ title: 'Cantorum', text: 'Cantorum: práctica coral', url: WEB_URL });
      else { await navigator.clipboard.writeText(WEB_URL); toast('Enlace copiado'); }
    } catch (_) {}
  };
  document.body.appendChild(ov);
}

async function showHome() {
  const el = h(`<div class="screen">
    <div class="list home">
      <div class="library-head home-head">
        <h1><img class="mark" src="icons/logo-mark.png" alt="">Cantorum
          <span class="head-btns">${NATIVE ? `<button class="icon-btn dl-btn" data-dl aria-label="Descargas">${ICON.download}</button>` : ''}<button class="icon-btn dl-btn" data-qr aria-label="Compartir la app (código QR)">${ICON.qr}</button></span></h1>
        <p>Práctica coral: canto gregoriano y polifonía sacra.</p>
      </div>
      <div class="update-banner" hidden></div>
      <div class="sections"></div>
      <div class="foot">${CREDITS}</div>
    </div>
  </div>`);
  $app.replaceChildren(el);
  const { bundled, user } = await loadAllSongs();
  const all = [...bundled, ...user];
  const box = el.querySelector('.sections');
  const dlb = el.querySelector('[data-dl]'); if (dlb) dlb.onclick = () => openDownloads();
  el.querySelector('[data-qr]').onclick = openShareQR;
  showUpdateBanner(el.querySelector('.update-banner'));
  box.innerHTML = SECTIONS.map(sec => {
    const songs = all.filter(s => sectionOf(s) === sec.id);
    const n = songs.length;
    let st = '';
    if (NATIVE && n) {
      const bundledSongs = songs.filter(s => s.source === 'bundled');
      const ss = store.sectionStatus(bundledSongs);
      st = !bundledSongs.length ? '' : ss.complete ? ' · ✓ en el teléfono' : store.downloadedSections().includes(sec.id) ? ` · faltan ${store.fmtMB(ss.missing)}` : ` · ${store.fmtMB(ss.total)} para descargar`;
    }
    return `<button class="section-card" data-s="${sec.id}">
      <img src="${sec.img}" alt="" style="object-position:${sec.pos}" loading="eager">
      <span class="sc-text"><span class="sc-title">${esc(sec.name)}</span>
      <span class="sc-sub">${esc(sec.sub)} · ${n ? n + (n === 1 ? ' canto' : ' cantos') : 'próximamente'}${st}</span></span>
    </button>`;
  }).join('');
  box.querySelectorAll('.section-card').forEach(c => c.onclick = () => go('/s/' + c.dataset.s));
}

async function showSection(secId) {
  const sec = sectionById(secId);
  const el = h(`<div class="screen">
    <div class="topbar">
      <button class="icon-btn" data-back aria-label="Volver">${ICON.back}</button>
      <h1>${esc(sec.name)}<span class="sub">${esc(sec.sub)}</span></h1>
      <span class="icon-btn"></span>
    </div>
    <div class="list">
      <div class="section-banner"><img src="${sec.img}" alt="" style="object-position:${sec.pos}"></div>
      <label class="search">${ICON.search}<input type="search" placeholder="Buscar canto o compositor" autocomplete="off"></label>
      <div class="songs"></div>
    </div>
    <button class="fab">${ICON.plus}Agregar canto</button>
  </div>`);
  $app.replaceChildren(el);
  el.querySelector('[data-back]').onclick = () => go('/');
  el.querySelector('.fab').onclick = () => go('/add/' + sec.id);
  const list = el.querySelector('.songs');
  const input = el.querySelector('input');
  const all = await loadAllSongs();
  const bundled = all.bundled.filter(s => sectionOf(s) === sec.id);
  const user = all.user.filter(s => sectionOf(s) === sec.id);

  const isChant = s => s.kind === 'chant';
  const chantCard = s => {
    const has = s.versions && s.versions[0] && Object.keys(s.versions[0].tracks || {}).length;
    return `<button class="song-card chant" data-id="${esc(s.id)}">
      <div class="meta"><div class="t">${esc(s.title)}</div></div>
      <span class="badge">${has ? '♪ Audio' : 'Solo partitura'}</span>
    </button>`;
  };
  const card = s => {
    if (isChant(s)) return chantCard(s);
    const v = (s.versions && s.versions[0] && s.versions[0].tracks) || {};
    // solo las voces que tiene la pieza (sin íconos apagados de voces que no existen)
    const present = VOICES.filter(x => v[x.id] || v[x.id + '1']);
    const dots = (present.length ? present : VOICES).map(x => `<span class="dot ${present.length ? '' : 'off'}" style="background:var(--${x.id})">${x.id}</span>`).join('');
    const initial = (s.title || '?').trim()[0]?.toUpperCase() || '♪';
    return `<button class="song-card" data-id="${esc(s.id)}">
      <div class="glyph">${esc(initial)}</div>
      <div class="meta"><div class="t">${esc(s.title)}</div><div class="c">${esc(s.composer || 'Compositor desconocido')}</div>
      <div class="dots">${dots}${s.source === 'user' ? '<span class="badge">Mío</span>' : ''}</div></div>
    </button>`;
  };
  const render = () => {
    const q = input.value.trim().toLowerCase();
    const f = s => !q || `${s.title} ${s.composer} ${s.group || ''} ${s.groupSub || ''}`.toLowerCase().includes(q);
    const b = bundled.filter(f), u = user.filter(f);
    if (!bundled.length && !user.length) { list.innerHTML = `<div class="empty">${esc(sec.empty)}</div>`; return; }
    // Repertorio agrupado (p. ej. por misa del Kyriale) o en una sola lista
    let rep = '';
    if (b.some(s => s.group)) {
      const groups = new Map();
      [...b].sort((x, y) => (x.groupOrder ?? 99) - (y.groupOrder ?? 99) || (x.order ?? 0) - (y.order ?? 0))
        .forEach(s => { const k = s.group || 'Otros'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); });
      groups.forEach((items, name) => {
        rep += `<div class="group-head"><div class="gh-t">${esc(name)}</div>${items[0].groupSub ? `<div class="gh-s">${esc(items[0].groupSub)}</div>` : ''}</div>
          <div class="group-grid ${isChant(items[0]) ? '' : 'wide'}">${items.map(card).join('')}</div>`;
      });
    } else if (b.length) rep = `<div class="section-label">Repertorio</div>${b.map(card).join('')}`;
    list.innerHTML = `
      ${rep}
      ${u.length ? `<div class="section-label">Mis cantos</div>${u.map(card).join('')}` : ''}
      ${!b.length && !u.length ? '<div class="empty">Sin resultados.</div>' : ''}`;
    list.querySelectorAll('.song-card').forEach(c => c.onclick = () => go('/song/' + encodeURIComponent(c.dataset.id)));
  };
  input.oninput = render;
  render();
}

// ================= CANTO (partitura + reproductor) =================
async function showSong(id) {
  const song = await findSong(id);
  if (!song) { toast('No se encontró el canto'); return go('/'); }
  const prefs = loadPrefs(song.id);
  const tracks0 = (song.versions && song.versions[0] && song.versions[0].tracks) || {};
  const chant = song.kind === 'chant' || (Object.keys(tracks0).length > 0 && VOICES.every(v => !tracks0[v.id]));
  const noAudio = Object.keys(tracks0).length === 0 && song.source === 'bundled';
  const el = h(`<div class="screen ${chant ? 'chant-mode' : ''} ${noAudio ? 'no-audio' : ''}">
    <div class="topbar">
      <button class="icon-btn" data-back aria-label="Volver">${ICON.back}</button>
      <h1>${esc(song.title)}<span class="sub">${esc(song.group || song.composer || '')}</span></h1>
      <button class="icon-btn" data-menu aria-label="Más opciones">${ICON.more}</button>
    </div>
    <div class="score-area"><div class="score-wrap"><div class="score-loading">Cargando partitura…</div></div></div>
    <div class="player ${prefs.collapsed ? 'collapsed' : ''}">
      <div class="progress-row">
        <span class="barno">—</span>
        <input class="seek" type="range" min="0" max="1000" value="0" aria-label="Posición">
        <span class="time">0:00 / 0:00</span>
      </div>
      <div class="transport">
        <button class="t-btn" data-loop aria-label="Bucle">${ICON.loop}<small>Bucle</small></button>
        <button class="t-btn" data-prev aria-label="Compás anterior">${ICON.prev}</button>
        <button class="play-btn" data-play aria-label="Reproducir">${ICON.play}</button>
        <button class="t-btn" data-next aria-label="Compás siguiente">${ICON.next}</button>
        <button class="rate-btn" data-rate aria-label="Velocidad">1×</button>
      </div>
      <div class="mixer"></div>
      <div class="player-tools">
        <button class="chip" data-notes>${ICON.note}Notas iniciales</button>
        <button class="chip" data-focus>${ICON.person}Mi voz</button>
        <button class="chip" data-collapse>${ICON.chev}Ocultar</button>
      </div>
    </div>
  </div>`);
  $app.replaceChildren(el);

  const q = s => el.querySelector(s);
  const scroller = q('.score-wrap');
  const player = new MultiPlayer();
  window.cantorumPlayer = player; // útil para depurar desde la consola
  let version = Math.min(prefs.version || 0, (song.versions?.length || 1) - 1);
  let barTimes = null;
  let loopState = 0, loopA = null;

  // Zoom / seguir
  const zoomCtl = h(`<div class="zoom-ctl">
    <button data-zin aria-label="Acercar">+</button>
    <button data-zout aria-label="Alejar">−</button>
    <button data-follow aria-label="Seguir compás" class="${prefs.follow !== false ? 'on' : ''}">${ICON.follow}</button>
    <button data-fs aria-label="Pantalla completa">${ICON.fs}</button></div>`);
  q('.score-area').append(zoomCtl);

  const score = new ScoreView(scroller, {
    onBarTap: i => { if (barTimes) { const k = timelineBar(i); if (barTimes[k] != null) { player.seek(barTimes[k] + 0.01); updateUI(); } } },
    // En pantalla completa, con los controles ocultos, un toque solo los muestra (no salta de compás)
    onTap: () => {
      if (!fullscreen) return true;
      if (uiHidden) { showControls(); return false; }
      showControls(); return true;
    }
  });
  score.follow = prefs.follow !== false;
  zoomCtl.querySelector('[data-zin]').onclick = () => score.setZoom(score.zoom * 1.35);
  zoomCtl.querySelector('[data-zout]').onclick = () => score.setZoom(score.zoom / 1.35);
  zoomCtl.querySelector('[data-follow]').onclick = e => {
    score.follow = !score.follow; e.currentTarget.classList.toggle('on', score.follow);
    savePrefs(song.id, { follow: score.follow });
    toast(score.follow ? 'La partitura seguirá el compás que suena' : 'Seguimiento desactivado');
    if (score.follow) { score._userScrollAt = 0; score.showBar(scoreBar(barAt(player.currentTime)), true); }
  };

  // ---- Pantalla completa ----
  let fullscreen = false, uiHidden = false, hideTimer = 0;
  const fsBtn = zoomCtl.querySelector('[data-fs]');
  const HIDE_AFTER = 2000;
  function scheduleHide() {
    clearTimeout(hideTimer);
    if (fullscreen) hideTimer = setTimeout(() => {
      if (document.querySelector('.sheet') || el.querySelector('.player .seek:active')) return scheduleHide();
      uiHidden = true; el.classList.add('ui-hidden');
    }, HIDE_AFTER);
  }
  function showControls() {
    uiHidden = false; el.classList.remove('ui-hidden');
    scheduleHide();
  }
  function setFullscreen(on) {
    fullscreen = on;
    el.classList.toggle('fs', on);
    fsBtn.innerHTML = on ? ICON.fsExit : ICON.fs;
    fsBtn.classList.toggle('on', on);
    fsBtn.setAttribute('aria-label', on ? 'Salir de pantalla completa' : 'Pantalla completa');
    if (on) {
      // Pantalla completa del sistema donde exista (Android, iPad, escritorio); en iPhone basta con ocultar los controles
      try { const r = document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen; r && r.call(document.documentElement).catch?.(() => {}); } catch (_) {}
      showControls();
    } else {
      clearTimeout(hideTimer); uiHidden = false; el.classList.remove('ui-hidden');
      try { if (document.fullscreenElement) document.exitFullscreen(); else if (document.webkitFullscreenElement) document.webkitExitFullscreen(); } catch (_) {}
    }
  }
  fsBtn.onclick = () => setFullscreen(!fullscreen);
  const onFsChange = () => { if (!document.fullscreenElement && !document.webkitFullscreenElement && fullscreen) setFullscreen(false); };
  document.addEventListener('fullscreenchange', onFsChange);
  document.addEventListener('webkitfullscreenchange', onFsChange);
  // Cualquier toque sobre los controles reinicia la cuenta de 2 segundos
  el.addEventListener('pointerdown', e => { if (fullscreen && !uiHidden && e.target.closest('.topbar, .player, .zoom-ctl')) scheduleHide(); }, true);
  el.addEventListener('input', () => { if (fullscreen) scheduleHide(); }, true);

  // ---- Mezclador ----
  // Solo se muestran las voces que tiene el canto. Si hay Contralto 1 y 2, comparten un cuadro
  // con un selector 1/2: M y volumen afectan a las dos; S deja en solo la contralto elegida.
  const mixer = q('.mixer');
  let altoSel = prefs.altoSel === 'A2' ? 'A2' : 'A1';
  const splitAlto = () => !!(player.voice('A1') && player.voice('A2'));
  const columns = () => VOICES.filter(v => v.id === 'A' ? (player.voice('A') || splitAlto() || player.voice('A1')) : player.voice(v.id));
  const idsOf = col => col === 'A' && splitAlto() ? ['A1', 'A2'] : [col === 'A' && !player.voice('A') && player.voice('A1') ? 'A1' : col];
  const renderMixer = () => {
    const cols = columns();
    mixer.style.gridTemplateColumns = `repeat(${Math.max(1, cols.length)}, minmax(0, 1fr))`;
    mixer.innerHTML = cols.map(v => {
      const split = v.id === 'A' && splitAlto();
      const main = split ? player.voice(altoSel) : player.voice(idsOf(v.id)[0]);
      const anySolo = player.parts.some(x => x.solo);
      const muted = idsOf(v.id).every(id => player.voice(id)?.mute);
      const solo = split ? main?.solo : main?.solo;
      const cls = !main || !main.ok ? 'missing' : (solo ? 'solo' : '') + (muted || (anySolo && !solo) ? ' muted' : '');
      const label = split ? TRACK_NAMES[altoSel] : v.name;
      return `<div class="voice ${cls}" data-v="${v.id}">
        <button class="vname" data-toggle style="color:var(--${v.id})"><span class="sw" style="background:var(--${v.id})"></span>${split ? 'A' + altoSel[1] : v.id}</button>
        <div class="vlabel">${label}</div>
        ${split ? `<div class="alto-sel" role="group" aria-label="Elegir contralto"><button data-alto="A1" class="${altoSel === 'A1' ? 'on' : ''}">1</button><button data-alto="A2" class="${altoSel === 'A2' ? 'on' : ''}">2</button></div>` : ''}
        <input type="range" min="0" max="100" value="${Math.round((main?.vol ?? 0.9) * 100)}" aria-label="Volumen ${label}">
        <div class="vrow">
          <button data-mute class="${muted ? 'on-mute' : ''}" aria-label="Silenciar ${label}">M</button>
          <button data-solo class="${solo ? 'on-solo' : ''}" aria-label="Solo ${label}">S</button>
        </div></div>`;
    }).join('');
    mixer.querySelectorAll('.voice').forEach(box => {
      const col = box.dataset.v;
      const ids = idsOf(col);
      const split = col === 'A' && splitAlto();
      const toggleMute = () => {
        const target = !ids.every(id => player.voice(id)?.mute);
        const r = player.setMute(ids.filter(id => player.voice(id)), target);
        if (r === 'limit') toast('Se pueden escuchar hasta 2 voces separadas a la vez. Usa S (solo) para elegirlas.', 3500);
        else if (r === 'all') toast('Se activaron todas las voces: suena el coro completo.');
        renderMixer();
      };
      box.querySelector('[data-toggle]').onclick = toggleMute;
      box.querySelector('[data-mute]').onclick = toggleMute;
      box.querySelector('[data-solo]').onclick = () => {
        if (split) {
          const other = altoSel === 'A1' ? 'A2' : 'A1';
          if (player.voice(other)?.solo) player.toggleSolo(other);
          if (!player.toggleSolo(altoSel)) toast(LIMIT_MSG, 3500);
        } else if (!player.toggleSolo(ids[0])) toast(LIMIT_MSG, 3500);
        renderMixer();
      };
      box.querySelector('input').oninput = e => ids.forEach(id => player.setVolume(id, e.target.value / 100));
      box.querySelectorAll('[data-alto]').forEach(btn => btn.onclick = () => {
        const prev = altoSel; altoSel = btn.dataset.alto;
        savePrefs(song.id, { altoSel });
        // si la contralto anterior estaba en solo, el solo pasa a la elegida
        if (prev !== altoSel && player.voice(prev)?.solo) { player.toggleSolo(prev); player.toggleSolo(altoSel); }
        renderMixer();
      });
    });
  };

  // ---- Compases ----
  const barCount = () => barTimes ? barTimes.length - 1 : 0;
  // número del primer compás según la partitura (p. ej. 3 si la edición empieza a contar antes)
  const bar1 = Number.isInteger(song.firstBar) ? song.firstBar : 1;
  // barMap: para cantos con estrofas que repiten la misma música (p. ej. un himno), cada compás
  // del audio dice qué compás de la partitura se resalta; así en la 2.ª estrofa vuelve al inicio.
  const bmap = Array.isArray(song.barMap) ? song.barMap : null;
  const scoreBar = k => bmap ? (bmap[k] ?? k) : k;
  const passOf = k => { let p = 1; if (bmap) for (let j = 1; j <= k && j < bmap.length; j++) if (bmap[j] < bmap[j - 1]) p++; return p; };
  const passes = bmap ? passOf(bmap.length - 1) : 1;
  const scoreBars = () => bmap ? Math.max(...bmap) + 1 : barCount();
  const barLabel = b => (passes > 1 ? `Estrofa ${passOf(b)} · ` : 'Comp. ') + `${scoreBar(b) + bar1}/${scoreBars() + bar1 - 1}`;
  const barNum = b => scoreBar(b) + bar1;
  /** Compás del audio que corresponde a un compás tocado en la partitura (en la estrofa que suena). */
  const timelineBar = i => {
    if (!bmap) return i;
    const cur = passOf(Math.max(0, barAt(player.currentTime)));
    let k = -1;
    for (let j = 0, p = 1; j < bmap.length; j++) {
      if (j > 0 && bmap[j] < bmap[j - 1]) p++;
      if (bmap[j] === i) { if (k < 0) k = j; if (p === cur) { k = j; break; } }
    }
    return k < 0 ? i : k;
  };
  function barAt(t) {
    if (!barTimes) return -1;
    let lo = 0, hi = barTimes.length - 2;
    if (t < barTimes[0]) return 0;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (barTimes[mid] <= t + 0.02) lo = mid; else hi = mid - 1; }
    return lo;
  }

  // ---- UI de progreso ----
  const seek = q('.seek'), timeEl = q('.time'), barEl = q('.barno'), playBtn = q('[data-play]');
  let seeking = false;
  function updateUI() {
    const t = player.currentTime, d = player.duration || 0;
    if (!seeking) seek.value = d ? Math.round(t / d * 1000) : 0;
    timeEl.textContent = `${fmt(t)} / ${fmt(d)}`;
    if (barTimes) {
      const b = barAt(t);
      barEl.textContent = barLabel(b);
      score.showBar(scoreBar(b), score.follow && player.playing);
    } else barEl.textContent = fmt(t);
  }
  player.addEventListener('time', updateUI);
  player.addEventListener('busy', () => playBtn.classList.toggle('busy', !!player.busy));
  player.addEventListener('mixerror', () => toast('Este teléfono no pudo preparar la mezcla; suena el coro completo.'));
  player.addEventListener('state', () => {
    playBtn.innerHTML = player.playing ? ICON.pause : ICON.play;
    playBtn.setAttribute('aria-label', player.playing ? 'Pausa' : 'Reproducir');
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = player.playing ? 'playing' : 'paused';
    // Al empezar a sonar, lleva la partitura al compás actual
    if (player.playing && barTimes && score.follow) { score._userScrollAt = 0; score._placeHighlight(scoreBar(barAt(player.currentTime)), true); }
  });
  seek.addEventListener('input', () => { seeking = true; const t = seek.value / 1000 * (player.duration || 0); timeEl.textContent = `${fmt(t)} / ${fmt(player.duration)}`; if (barTimes) barEl.textContent = barLabel(barAt(t)); });
  seek.addEventListener('change', () => { seeking = false; player.seek(seek.value / 1000 * (player.duration || 0)); score._userScrollAt = 0; score.showBar(scoreBar(barAt(player.currentTime)), true); });
  playBtn.onclick = () => player.toggle();

  const step = dir => {
    const t = player.currentTime;
    if (barTimes) {
      let b = barAt(t);
      if (dir < 0 && t - barTimes[b] > 0.8 * player.rate) { /* volver al inicio del compás actual */ }
      else b = Math.max(0, Math.min(barCount() - 1, b + dir));
      player.seek(barTimes[b] + 0.01);
      score._userScrollAt = 0; score.showBar(scoreBar(b), true);
    } else player.seek(t + dir * 5);
  };
  q('[data-prev]').onclick = () => step(-1);
  q('[data-next]').onclick = () => step(1);

  // ---- Velocidad ----
  const rateBtn = q('[data-rate]');
  const setRate = r => { player.setRate(r); rateBtn.textContent = (r === 1 ? '1' : String(r).replace('.', ',')) + '×'; savePrefs(song.id, { rate: r }); };
  rateBtn.onclick = () => {
    const c = h(`<div><h3>Velocidad</h3><p>Más lento para aprender las notas; el tono no cambia.</p>
      <div class="rates">${RATES.map(r => `<button data-r="${r}" class="${r === player.rate ? 'sel' : ''}">${String(r).replace('.', ',')}×</button>`).join('')}</div></div>`);
    c.querySelectorAll('[data-r]').forEach(b => b.onclick = () => { setRate(+b.dataset.r); closeSheet(); });
    openSheet(c);
  };

  // ---- Bucle A-B ----
  const loopBtn = q('[data-loop]');
  const loopLabel = loopBtn.querySelector('small');
  const clearLoop = () => { loopState = 0; loopA = null; player.setLoop(null); score.setLoopBars(null); loopBtn.classList.remove('on'); loopLabel.textContent = 'Bucle'; };
  loopBtn.onclick = () => {
    const t = player.currentTime;
    if (loopState === 0) {
      loopA = barTimes ? barAt(t) : t; loopState = 1;
      loopBtn.classList.add('on'); loopLabel.textContent = 'Fin?';
      toast(barTimes ? `Inicio del bucle: compás ${barNum(loopA)}. Toca otra vez en el compás final.` : `Inicio del bucle: ${fmt(t)}. Toca otra vez para marcar el final.`, 3200);
    } else if (loopState === 1) {
      let start, end, label;
      if (barTimes) {
        let a = loopA, b = barAt(t); if (b < a) [a, b] = [b, a];
        start = barTimes[a]; end = barTimes[b + 1] ?? player.duration; label = `${barNum(a)}–${barNum(b)}`;
        score.setLoopBars(a, b);
      } else { start = Math.min(loopA, t); end = Math.max(loopA, t); if (end - start < 1) end = start + 4; label = `${fmt(start)}`; }
      player.setLoop(start, end); loopState = 2; loopLabel.textContent = label;
      toast(barTimes ? `Repitiendo compases ${label}` : 'Bucle activado');
      if (!player.playing) { player.seek(start); player.play(); }
    } else { clearLoop(); toast('Bucle desactivado'); }
  };

  // ---- Notas iniciales ----
  q('[data-notes]').onclick = () => {
    const notes = song.startNotes || {};
    const has = TRACK_IDS.filter(id => notes[id]);
    if (!has.length) { toast('Este canto no tiene notas iniciales definidas. Puedes agregarlas al editarlo.'); return; }
    const c = h(`<div><h3>Notas iniciales</h3><p>Toca una voz para escuchar su primera nota.</p>
      <div class="notes-grid" style="grid-template-columns:repeat(${has.length}, minmax(0,1fr))">${has.map(id => `<button data-n="${id}"><b style="color:${colorOf(id)}">${id}</b><span>${esc(noteLabel(notes[id]))}</span></button>`).join('')}</div>
      <button class="wide-btn" data-all>Escuchar acorde (de grave a agudo)</button></div>`);
    c.querySelectorAll('[data-n]').forEach(b => b.onclick = () => player.tone(notes[b.dataset.n]));
    c.querySelector('[data-all]').onclick = () => {
      ['B', 'T', 'A2', 'A1', 'A', 'S'].filter(v => notes[v]).forEach((v, i) => player.tone(notes[v], 3.2 - i * 0.45, i * 0.45));
    };
    openSheet(c);
  };

  // ---- Mi voz ----
  q('[data-focus]').onclick = () => {
    const c = h(`<div><h3>¿Qué voz cantas?</h3><p>Tu voz queda al frente y el coro completo suena suave de fondo.</p>
      ${TRACK_IDS.filter(id => player.voice(id)?.ok).map(id => `<button class="opt" data-f="${id}"><span class="dot" style="background:${colorOf(id)}">${id}</span>${TRACK_NAMES[id]}</button>`).join('')}
      <button class="opt" data-f="-">Todas iguales (restablecer)</button></div>`);
    c.querySelectorAll('[data-f]').forEach(b => b.onclick = () => {
      const f = b.dataset.f;
      if (f === '-') player.resetMix(); else player.focus(f);
      if (f === 'A1' || f === 'A2') { altoSel = f; savePrefs(song.id, { altoSel }); }
      savePrefs(song.id, { focus: f });
      renderMixer(); closeSheet();
    });
    openSheet(c);
  };

  // ---- Ocultar / mostrar mezclador ----
  const playerEl = q('.player');
  const collapseBtn = q('[data-collapse]');
  const syncCollapse = () => {
    const col = playerEl.classList.contains('collapsed');
    let mini = q('.mini-expand');
    if (col && !mini) {
      mini = h(`<button class="chip mini-expand" style="margin-top:4px;width:100%">${ICON.chev.replace('M6 9l6 6 6-6', 'M6 15l6-6 6 6')}Mostrar voces</button>`);
      mini.onclick = () => { playerEl.classList.remove('collapsed'); savePrefs(song.id, { collapsed: false }); syncCollapse(); };
      playerEl.append(mini);
    } else if (!col && mini) mini.remove();
  };
  collapseBtn.onclick = () => { playerEl.classList.add('collapsed'); savePrefs(song.id, { collapsed: true }); syncCollapse(); };
  syncCollapse();

  // ---- Menú ----
  q('[data-back]').onclick = () => go('/s/' + sectionOf(song));
  if (chant) {
    // Canto gregoriano: sin mezclador ni herramientas de voces; saltos de 5 s
    q('[data-prev]').setAttribute('aria-label', 'Atrás 5 segundos');
    q('[data-next]').setAttribute('aria-label', 'Adelante 5 segundos');
    zoomCtl.querySelector('[data-follow]').remove();
  }
  q('[data-menu]').onclick = () => {
    const vs = song.versions || [];
    const c = h(`<div><h3>${esc(song.title)}</h3>
      ${vs.length > 1 ? `<div class="section-label" style="margin:4px 4px 4px">Audios</div>${vs.map((v, i) => `<button class="opt ${i === version ? 'sel' : ''}" data-ver="${i}"><div>${esc(v.name)}${v.note ? `<small>${esc(v.note)}</small>` : ''}</div></button>`).join('')}` : ''}
      <div class="section-label" style="margin:12px 4px 4px">Opciones</div>
      <button class="opt" data-info>Información del canto</button>
      <button class="opt" data-reset>Restablecer volúmenes</button>
      ${song.source === 'user' ? `<button class="opt" data-edit>Editar canto y archivos</button><button class="opt danger" data-del>Eliminar canto</button>` : ''}
    </div>`);
    c.querySelectorAll('[data-ver]').forEach(b => b.onclick = async () => { closeSheet(); version = +b.dataset.ver; savePrefs(song.id, { version }); await loadVersion(true); });
    c.querySelector('[data-info]').onclick = () => {
      openSheet(h(`<div><h3>${esc(song.title)}</h3><p><b>${esc(song.composer || '')}</b></p><p>${esc(song.info || 'Sin información adicional.')}</p>
        ${barTimes ? `<p>${barCount()} compases · toca un compás en la partitura para saltar a él.</p>` : '<p>Este canto no tiene mapa de compases: la partitura no se resalta automáticamente.</p>'}</div>`));
    };
    c.querySelector('[data-reset]').onclick = () => { player.resetMix(); savePrefs(song.id, { focus: '-' }); renderMixer(); closeSheet(); };
    const ed = c.querySelector('[data-edit]'); if (ed) ed.onclick = () => go('/edit/' + encodeURIComponent(song.id));
    const del = c.querySelector('[data-del]'); if (del) del.onclick = async () => {
      closeSheet();
      if (await confirmSheet('¿Eliminar este canto?', 'Se borrarán la partitura y los audios guardados en este teléfono. No se puede deshacer.', 'Eliminar', true)) {
        await deleteUserSong(song); toast('Canto eliminado'); go('/s/' + sectionOf(song));
      }
    };
    openSheet(c);
  };

  // ---- Carga de audio ----
  async function loadVersion(keepTime) {
    const t = keepTime ? player.currentTime : 0;
    const wasPlaying = player.playing;
    const v = (song.versions || [])[version] || { tracks: {} };
    barTimes = Array.isArray(v.barTimes) && v.barTimes.length > 1 ? v.barTimes : null;
    clearLoop();
    const tracks = [];
    for (const vv of [...TRACK_IDS.map(id => ({ id })), { id: 'ALL' }]) {
      const url = await resolveUrl(song, v.tracks?.[vv.id]);
      if (url) tracks.push({ id: vv.id, url });
    }
    if (!tracks.length) toast('Este canto no tiene audios todavía');
    await player.load(tracks);
    const failed = player.voices.filter(x => !x.ok).map(x => x.id);
    if (failed.length && NATIVE && song.source === 'bundled' && !store.isSongDownloaded(song))
      toast('Este canto no está en el teléfono. Conéctate a internet o descárgalo en «Descargas».', 4200);
    else if (failed.length) toast(`No se pudo abrir el audio de: ${failed.join(', ')}`);
    if (prefs.focus && prefs.focus !== '-' && player.voice(prefs.focus)) player.focus(prefs.focus);
    setRate(prefs.rate || 1);
    renderMixer();
    if (t) player.seek(t);
    updateUI();
    if (wasPlaying) player.play();
  }

  // Media Session (pantalla de bloqueo / auriculares)
  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.metadata = new MediaMetadata({ title: song.title, artist: song.composer || '', album: 'Cantorum' });
      navigator.mediaSession.setActionHandler('play', () => player.play());
      navigator.mediaSession.setActionHandler('pause', () => player.pause());
      navigator.mediaSession.setActionHandler('seekbackward', () => player.seek(player.currentTime - 5));
      navigator.mediaSession.setActionHandler('seekforward', () => player.seek(player.currentTime + 5));
    } catch (_) {}
  }
  const onKey = e => {
    if (e.target.tagName === 'INPUT') return;
    if (e.code === 'Space') { e.preventDefault(); player.toggle(); }
    else if (e.code === 'ArrowLeft') step(-1);
    else if (e.code === 'ArrowRight') step(1);
    else if (e.code === 'KeyF') setFullscreen(!fullscreen);
    else if (e.code === 'Escape' && fullscreen) setFullscreen(false);
  };
  document.addEventListener('keydown', onKey);

  cleanup = () => {
    player.unload(); score.destroy(); revokeUrls();
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('fullscreenchange', onFsChange);
    document.removeEventListener('webkitfullscreenchange', onFsChange);
    clearTimeout(hideTimer);
    if (fullscreen) setFullscreen(false);
  };

  // Cargar partitura y audios en paralelo
  const scorePromise = (async () => {
    try {
      const data = await loadScoreData(song);
      if (!data) throw new Error('sin partitura');
      scroller.querySelector('.score-loading')?.remove();
      await score.load(data);
      score.setSystems(song.systems);
      updateUI();
    } catch (e) {
      console.error(e);
      const l = scroller.querySelector('.score-loading'); if (l) l.textContent = 'No se pudo abrir la partitura PDF.';
    }
  })();
  await loadVersion(false);
  // Cada vez que se entra a un canto, el reproductor empieza desde el principio
  player.seek(0); updateUI();
  await scorePromise;
  score._userScrollAt = 0;
  if (barTimes) score.showBar(scoreBar(barAt(player.currentTime)), true);
}

// ---------- descargas (solo en la app instalada) ----------
let dlState = null;   // {label, done, total}
function progressBar() {
  let bar = document.getElementById('dlbar');
  if (!dlState) { if (bar) bar.remove(); return; }
  if (!bar) { bar = h('<div id="dlbar"><div class="t"></div><div class="track"><div class="fill"></div></div></div>'); document.body.append(bar); }
  const pct = dlState.total ? Math.round(dlState.done / dlState.total * 100) : 0;
  bar.querySelector('.t').textContent = `${dlState.label} · ${pct} %`;
  bar.querySelector('.fill').style.width = pct + '%';
}
async function downloadSections(ids, label) {
  const { bundled } = await loadAllSongs();
  const songs = bundled.filter(s => ids.includes(sectionOf(s)));
  ids.forEach(id => store.setSectionDownloaded(id, true));
  dlState = { label, done: 0, total: 0 }; progressBar();
  const r = await store.downloadSongs(songs, (done, total) => { dlState = { label, done, total }; progressBar(); });
  dlState = null; progressBar();
  if (r.failed) toast(`No se pudieron bajar ${r.failed} archivos. Se reintentará la próxima vez.`, 3500);
  else if (r.files) toast('Cantos guardados en el teléfono: ya funcionan sin internet.');
  if (location.hash === '' || location.hash === '#/' || location.hash.startsWith('#/s/')) route();
  return r;
}
async function openDownloads(first = false) {
  const { bundled } = await loadAllSongs();
  const rows = SECTIONS.map(sec => {
    const songs = bundled.filter(s => sectionOf(s) === sec.id);
    return { sec, songs, st: store.sectionStatus(songs), on: store.downloadedSections().includes(sec.id) };
  }).filter(r => r.songs.length);
  const c = h(`<div><h3>${first ? 'Descargar los cantos' : 'Descargas'}</h3>
    <p>${first ? 'Elige qué secciones guardar en el teléfono. Así funcionan sin internet, y los cantos nuevos de esas secciones se bajan solos cada vez que abras la app con conexión.' : 'Las secciones guardadas funcionan sin internet y reciben solas los cantos nuevos.'}</p>
    ${rows.map(r => `<div class="dl-row" data-s="${r.sec.id}">
      <div class="dl-meta"><b>${esc(r.sec.name)}</b><small>${r.songs.length} cantos · ${store.fmtMB(r.st.total)}${r.st.complete ? ' · ✓ guardada' : r.on ? ` · faltan ${store.fmtMB(r.st.missing)}` : ''}</small></div>
      ${r.st.complete ? `<button class="chip" data-del>Borrar</button>` : `<button class="chip on" data-get>${r.on ? 'Completar' : 'Descargar'}</button>`}
    </div>`).join('')}
    ${rows.some(r => !r.st.complete) ? `<button class="primary" data-all>Descargar todo (${store.fmtMB(rows.reduce((a, r) => a + r.st.missing, 0))})</button>` : ''}
    ${first ? '<button class="opt" data-later style="justify-content:center">Ahora no</button>' : ''}
    <p class="hint" style="text-align:center;margin-top:14px">Versión de la app ${esc(upd.appVersion)}</p></div>`);
  c.querySelectorAll('.dl-row').forEach(row => {
    const id = row.dataset.s, r = rows.find(x => x.sec.id === id);
    const get = row.querySelector('[data-get]'), del = row.querySelector('[data-del]');
    if (get) get.onclick = () => { closeSheet(); store.setAskedDownload(); downloadSections([id], `Descargando ${r.sec.name}`); };
    if (del) del.onclick = async () => {
      closeSheet();
      if (await confirmSheet(`¿Borrar ${r.sec.name} del teléfono?`, 'Se liberará espacio. Podrás volver a descargarla cuando quieras; sin internet no se podrá abrir.', 'Borrar', true)) {
        store.setSectionDownloaded(id, false); await store.removeSongs(r.songs); toast('Sección borrada del teléfono'); route();
      }
    };
  });
  const all = c.querySelector('[data-all]');
  if (all) all.onclick = () => { closeSheet(); store.setAskedDownload(); downloadSections(rows.map(r => r.sec.id), 'Descargando cantos'); };
  const later = c.querySelector('[data-later]');
  if (later) later.onclick = () => { store.setAskedDownload(); closeSheet(); };
  openSheet(c);
}
let updateReady = null;
function showUpdateBanner(box) {
  if (!box || !updateReady) return;
  box.hidden = false;
  box.innerHTML = `<span>Hay una versión nueva de Cantorum (${esc(updateReady)}).</span><button class="chip on" data-apply>Reiniciar</button>`;
  box.querySelector('[data-apply]').onclick = () => upd.applyNow();
}
/** Al abrir la app instalada: catálogo al día, cantos nuevos de las secciones guardadas y versión nueva de la app. */
async function nativeStartup(refreshed) {
  await store.pruneOrphans().catch(() => {});
  if (!store.askedDownload()) { if (refreshed.catalog) openDownloads(true); }
  else if (refreshed.online) {
    const ids = store.downloadedSections();
    const { bundled } = await loadAllSongs();
    const pending = bundled.filter(s => ids.includes(sectionOf(s)) && !store.isSongDownloaded(s));
    if (pending.length) downloadSections(ids, pending.length === 1 ? `Bajando «${pending[0].title}»` : `Bajando ${pending.length} cantos nuevos`);
  } else if (!refreshed.catalog) toast('Conéctate a internet para descargar los cantos por primera vez.', 4500);
  if (refreshed.online) {
    const v = await upd.checkForUpdate();
    if (v) {
      updateReady = v; showUpdateBanner(document.querySelector('.update-banner'));
      if (!document.querySelector('.sheet')) toast('Actualización de Cantorum lista: se aplicará al reabrir la app.', 4000);
    }
  }
}

// ---------- preferencias por canto (localStorage) ----------
function loadPrefs(id) { try { return JSON.parse(localStorage.getItem('prefs:' + id)) || {}; } catch (_) { return {}; } }
function savePrefs(id, patch) { try { localStorage.setItem('prefs:' + id, JSON.stringify({ ...loadPrefs(id), ...patch })); } catch (_) {} }

async function deleteUserSong(song) {
  const keys = [song.score, ...(song.versions || []).flatMap(v => Object.values(v.tracks || {}))].filter(Boolean);
  await Promise.all(keys.map(k => db.deleteFile(k).catch(() => {})));
  await db.deleteSong(song.id);
  try { localStorage.removeItem('prefs:' + song.id); } catch (_) {}
}

// ================= AGREGAR / EDITAR =================
async function isPdf(file) {
  if (!file) return false;
  const byName = /\.pdf$/i.test(file.name);
  const byType = file.type === 'application/pdf';
  if (!byName && !byType) return false;
  const head = new Uint8Array(await file.slice(0, 1024).arrayBuffer());
  const s = String.fromCharCode(...head);
  return s.includes('%PDF-');
}
const isAudio = f => f && (/^audio\//.test(f.type) || /\.(mp3|m4a|aac|wav|aif|aiff|caf|ogg|oga|opus|flac)$/i.test(f.name));
const kb = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';

async function showForm(id, secId = DEFAULT_SECTION) {
  const existing = id ? await db.getSong(id) : null;
  if (existing) secId = sectionOf(existing);
  if (id && !existing) { toast('Solo se pueden editar los cantos que agregaste'); return go('/'); }
  const v0 = existing?.versions?.[0]?.tracks || {};
  const info = {};
  if (existing) {
    info.score = await db.getFileInfo(existing.score);
    for (const v of [...VOICES, { id: 'ALL' }]) if (v0[v.id]) info[v.id] = await db.getFileInfo(v0[v.id]);
  }
  const picked = {};   // archivos nuevos elegidos
  const removed = {};  // audios existentes que se quitan

  const el = h(`<div class="screen">
    <div class="topbar">
      <button class="icon-btn" data-back aria-label="Volver">${ICON.back}</button>
      <h1>${existing ? 'Editar canto' : 'Agregar canto'}</h1>
      <span class="icon-btn"></span>
    </div>
    <form class="form" novalidate>
      <div class="field"><label>Sección</label>
        <div class="seg">${SECTIONS.map(x => `<label><input type="radio" name="section" value="${x.id}" ${x.id === secId ? 'checked' : ''}><span>${esc(x.name)}</span></label>`).join('')}</div></div>
      <div class="field"><label>Título *</label><input type="text" name="title" required maxlength="120" placeholder="p. ej. Ave Maria" value="${esc(existing?.title || '')}"></div>
      <div class="field"><label>Compositor</label><input type="text" name="composer" maxlength="120" placeholder="p. ej. Tomás Luis de Victoria" value="${esc(existing?.composer || '')}"></div>
      <div class="field"><label>Partitura (solo PDF) *</label>
        <div class="file-pick" data-slot="score"><div class="fi" style="background:var(--gold)">PDF</div>
          <div class="fn"><b>Elegir partitura</b><span>Archivo .pdf</span></div>
          <input type="file" accept="application/pdf,.pdf"></div></div>
      <div class="field"><label>Audios por voz</label>
        ${VOICES.map(v => `<div class="file-pick" data-slot="${v.id}" style="margin-bottom:8px"><div class="fi" style="background:var(--${v.id})">${v.id}</div>
          <div class="fn"><b>${v.name}</b><span>Toca para elegir un audio</span></div>
          <input type="file" accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.flac"><button type="button" class="clear" hidden>Quitar</button></div>`).join('')}
        <div class="file-pick" data-slot="ALL" style="margin-bottom:8px"><div class="fi" style="background:var(--gold);font-size:10px">SATB</div>
          <div class="fn"><b>Todas las voces (opcional)</b><span>Toca para elegir un audio</span></div>
          <input type="file" accept="audio/*,.mp3,.m4a,.aac,.wav,.ogg,.flac"><button type="button" class="clear" hidden>Quitar</button></div>
        <p class="hint">MP3, M4A, WAV… Usa archivos con la misma duración y el mismo punto de inicio para que las voces suenen juntas. Si agregas la mezcla de todas las voces, sonará cuando las cuatro estén activas.</p></div>
      <div class="field"><label>Nota inicial de cada voz (opcional)</label>
        <div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px">
          ${VOICES.map(v => `<input type="text" name="note${v.id}" placeholder="${v.id}: ${{ S: 'G4', A: 'D4', T: 'B3', B: 'G2' }[v.id]}" value="${esc(existing?.startNotes?.[v.id] || '')}" maxlength="4" autocapitalize="characters" style="text-align:center">`).join('')}
        </div><p class="hint">Notación inglesa con octava: C4 = Do central, B3 = Si, F#4, Bb3.</p></div>
      <div class="field"><label>Notas</label><textarea name="info" rows="3" placeholder="Texto, traducción, indicaciones del director…">${esc(existing?.info || '')}</textarea></div>
      <div class="error"></div>
      <button class="primary" type="submit">${existing ? 'Guardar cambios' : 'Guardar canto'}</button>
    </form>
  </div>`);
  $app.replaceChildren(el);
  el.querySelector('[data-back]').onclick = () => history.length > 1 ? history.back() : go('/s/' + secId);
  const err = el.querySelector('.error');

  const paint = slot => {
    const box = el.querySelector(`[data-slot="${slot}"]`);
    const f = picked[slot];
    const old = !removed[slot] && info[slot];
    const span = box.querySelector('.fn span');
    box.classList.toggle('has', !!(f || old));
    span.textContent = f ? `${f.name} · ${kb(f.size)}` : old ? `${old.name} · ${kb(old.size)} (guardado)` : (slot === 'score' ? 'Archivo .pdf' : 'Toca para elegir un audio');
    const clr = box.querySelector('.clear'); if (clr) clr.hidden = !(f || old);
  };
  el.querySelectorAll('.file-pick').forEach(box => {
    const slot = box.dataset.slot;
    const input = box.querySelector('input[type=file]');
    input.onchange = async () => {
      const f = input.files[0]; err.textContent = '';
      if (!f) return;
      if (slot === 'score') {
        if (!(await isPdf(f))) { err.textContent = 'La partitura debe ser un archivo PDF.'; input.value = ''; return; }
      } else if (!isAudio(f)) { err.textContent = `“${f.name}” no parece un archivo de audio.`; input.value = ''; return; }
      picked[slot] = f; delete removed[slot]; paint(slot);
    };
    const clr = box.querySelector('.clear');
    if (clr) clr.onclick = e => { e.preventDefault(); e.stopPropagation(); delete picked[slot]; if (info[slot]) removed[slot] = true; input.value = ''; paint(slot); };
    paint(slot);
  });

  el.querySelector('form').onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const title = fd.get('title').trim();
    if (!title) { err.textContent = 'Escribe el título del canto.'; return; }
    if (!picked.score && !existing) { err.textContent = 'Elige la partitura en PDF.'; return; }
    const notes = {};
    for (const v of VOICES) {
      const n = (fd.get('note' + v.id) || '').trim().replace(/^([a-g])/, c => c.toUpperCase());
      if (n) {
        if (!/^[A-G][#b]?\d$/.test(n)) { err.textContent = `Nota inicial de ${v.name} no válida (ejemplo: F#4).`; return; }
        notes[v.id] = n;
      }
    }
    const btn = e.target.querySelector('.primary');
    btn.disabled = true; btn.textContent = 'Guardando…';
    try {
      const sid = existing?.id || 'u-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const tracks = { ...(existing?.versions?.[0]?.tracks || {}) };
      if (picked.score) await db.saveFile(`${sid}/score`, picked.score);
      for (const v of [...VOICES, { id: 'ALL' }]) {
        const key = `${sid}/${v.id}`;
        if (picked[v.id]) { await db.saveFile(key, picked[v.id]); tracks[v.id] = key; }
        else if (removed[v.id]) { await db.deleteFile(key).catch(() => {}); delete tracks[v.id]; }
      }
      await db.saveSong({
        id: sid, title, composer: fd.get('composer').trim(), info: fd.get('info').trim(),
        section: sectionById(fd.get('section')) ? fd.get('section') : secId,
        score: `${sid}/score`, startNotes: notes,
        versions: [{ name: 'Audios', tracks }],
        createdAt: existing?.createdAt || Date.now(), updatedAt: Date.now(),
      });
      db.requestPersistence();
      toast(existing ? 'Cambios guardados' : 'Canto agregado');
      location.replace('#/song/' + encodeURIComponent(sid));
    } catch (ex) {
      console.error(ex);
      err.textContent = 'No se pudo guardar (¿falta espacio en el teléfono?). ' + (ex?.message || '');
      btn.disabled = false; btn.textContent = existing ? 'Guardar cambios' : 'Guardar canto';
    }
  };
}

// ---------- arranque ----------
const SPLASH_MS = 5000;
/** Música de entrada con el logo (5 s, entra y sale suave; el desvanecido ya viene en el archivo).
 *  Si el navegador no deja sonar audio sin tocar la pantalla (Safari web), suena al tocar el logo. */
function playIntro(splash) {
  if (!splash) return;
  const a = new Audio('audio/intro.mp3');
  a.preload = 'auto';
  const start = () => a.play().then(() => true).catch(() => false);
  start().then(ok => {
    if (ok) return;
    const onTap = () => { if (document.getElementById('splash')) start(); };
    splash.addEventListener('pointerdown', onTap, { once: true });
  });
}
async function boot() {
  const t0 = performance.now();
  const splash = document.getElementById('splash');
  if (NATIVE) upd.markAppReady();
  playIntro(splash);
  const refreshing = NATIVE ? store.refreshCatalog() : Promise.resolve(null);
  const preload = Promise.allSettled([
    refreshing,
    loadAllSongs(),
    preloadPdfEngine(),
    ...SECTIONS.map(x => new Promise(r => { const i = new Image(); i.onload = i.onerror = r; i.src = x.img; })),
  ]);
  route();
  await preload;
  const wait = Math.max(0, SPLASH_MS - (performance.now() - t0));
  setTimeout(async () => {
    if (splash) { splash.classList.add('hide'); setTimeout(() => splash.remove(), 700); }
    if (NATIVE) { route(); nativeStartup(await refreshing); }
  }, wait);
}
boot();
