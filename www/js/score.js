// Visor de partitura PDF (pdf.js) con zoom, resaltado del compás actual y toque para saltar.
// pdf.js se carga de la copia local (www/vendor/pdfjs). Si no existe (p. ej. versión web publicada
// sin esos archivos), se usa la misma versión desde el CDN de jsDelivr.
const PDFJS_SOURCES = [
  new URL('../vendor/pdfjs/', import.meta.url).href,
  'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/legacy/build/',
];
let pdfjsPromise;
function getPdfjs() {
  if (!pdfjsPromise) pdfjsPromise = (async () => {
    let lastErr;
    for (const base of PDFJS_SOURCES) {
      try {
        const lib = await import(base + 'pdf.min.mjs');
        lib.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs';
        return lib;
      } catch (e) { lastErr = e; }
    }
    throw lastErr;
  })();
  return pdfjsPromise;
}

const MAX_CANVAS_PIXELS = 12e6; // límite seguro para Safari iOS

/** Carga el motor de partituras por adelantado (se usa durante la pantalla de inicio). */
export function preloadPdfEngine() { return getPdfjs().catch(() => {}); }

export class ScoreView {
  constructor(scroller, { onBarTap, onTap } = {}) {
    this.scroller = scroller;
    this.inner = document.createElement('div');
    this.inner.className = 'score-inner';
    scroller.appendChild(this.inner);
    this.onBarTap = onBarTap;
    this.onTap = onTap;
    this.zoom = 1;
    this.pages = [];   // {wrap, canvas, w, h (pt), rendered, task}
    this.bars = [];    // [{page, x0, x1, top, bottom}] en puntos PDF
    this.follow = true;
    this._userScrollAt = 0;
    this._currentBar = -1;

    this.hl = document.createElement('div'); this.hl.className = 'bar-hl';
    this.loopHl = document.createElement('div'); this.loopHl.className = 'loop-hl';

    scroller.addEventListener('scroll', () => this._onScroll(), { passive: true });
    scroller.addEventListener('touchstart', () => { this._userScrollAt = performance.now(); }, { passive: true });
    scroller.addEventListener('wheel', () => { this._userScrollAt = performance.now(); }, { passive: true });
    this._setupPinch();
    this._setupTap();
    this._ro = new ResizeObserver(() => this._relayout());
    this._ro.observe(scroller);
  }

  async load(data) {
    this.destroy(false);
    const pdfjsLib = await getPdfjs();
    const loadingTask = pdfjsLib.getDocument({ data, isEvalSupported: false });
    this.doc = await loadingTask.promise;
    for (let i = 1; i <= this.doc.numPages; i++) {
      const page = await this.doc.getPage(i);
      const vp = page.getViewport({ scale: 1 });
      const wrap = document.createElement('div');
      wrap.className = 'page';
      wrap.dataset.page = i;
      const canvas = document.createElement('canvas');
      const pno = document.createElement('div'); pno.className = 'pno'; pno.textContent = `${i}/${this.doc.numPages}`;
      wrap.append(canvas, pno);
      this.inner.appendChild(wrap);
      this.pages.push({ page, wrap, canvas, w: vp.width, h: vp.height, renderedScale: 0, task: null });
    }
    this._relayout();
    this._io = new IntersectionObserver(entries => {
      for (const e of entries) {
        const p = this.pages[+e.target.dataset.page - 1];
        p.visible = e.isIntersecting;
        if (e.isIntersecting) this._render(p);
      }
    }, { root: this.scroller, rootMargin: '600px 0px' });
    this.pages.forEach(p => this._io.observe(p.wrap));
    return this.doc.numPages;
  }

  /** systems: [{page, top, bottom, x:[x0, x1, ... xn]}] → lista plana de compases */
  setSystems(systems) {
    this.bars = [];
    for (const s of systems || []) {
      for (let i = 0; i < s.x.length - 1; i++) {
        this.bars.push({ page: s.page, x0: s.x[i], x1: s.x[i + 1], top: s.top, bottom: s.bottom });
      }
    }
  }

  get pageCssWidth() {
    const avail = this.scroller.clientWidth - 16;
    return Math.max(200, Math.round(avail * this.zoom));
  }

  _relayout() {
    if (!this.pages.length) return;
    const cssW = this.pageCssWidth;
    this.inner.style.width = (cssW + 16) + 'px';
    for (const p of this.pages) {
      const cssH = Math.round(cssW * p.h / p.w);
      p.wrap.style.width = cssW + 'px';
      p.wrap.style.height = cssH + 'px';
      p.cssW = cssW;
      if (p.visible) this._render(p);
    }
    this._placeHighlight(this._currentBar, false);
    this._placeLoop();
  }

  async _render(p) {
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    let scale = (p.cssW / p.w) * dpr;
    const maxScale = Math.sqrt(MAX_CANVAS_PIXELS / (p.w * p.h));
    scale = Math.min(scale, maxScale);
    if (Math.abs(p.renderedScale - scale) < 0.01) return;
    if (p.task) { try { p.task.cancel(); } catch (_) {} }
    const vp = p.page.getViewport({ scale });
    const off = document.createElement('canvas');
    off.width = Math.floor(vp.width); off.height = Math.floor(vp.height);
    const ctx = off.getContext('2d');
    p.task = p.page.render({ canvasContext: ctx, viewport: vp });
    try {
      await p.task.promise;
      p.canvas.width = off.width; p.canvas.height = off.height;
      p.canvas.getContext('2d').drawImage(off, 0, 0);
      p.renderedScale = scale;
      off.width = off.height = 0;
    } catch (e) {
      if (e && e.name !== 'RenderingCancelledException') console.warn(e);
    } finally { p.task = null; }
  }

  setZoom(z) {
    z = Math.max(1, Math.min(3.5, z));
    if (Math.abs(z - this.zoom) < 0.001) return;
    const sc = this.scroller;
    const cx = (sc.scrollLeft + sc.clientWidth / 2) / sc.scrollWidth;
    const cy = (sc.scrollTop + sc.clientHeight / 2) / sc.scrollHeight;
    this.zoom = z;
    this._relayout();
    sc.scrollLeft = cx * sc.scrollWidth - sc.clientWidth / 2;
    sc.scrollTop = cy * sc.scrollHeight - sc.clientHeight / 2;
    this._userScrollAt = performance.now();
  }

  /** Resalta el compás i (0-based). follow=true hace scroll si hace falta. */
  showBar(i, follow = this.follow) {
    if (i === this._currentBar && !follow) return;
    const changed = i !== this._currentBar;
    this._currentBar = i;
    this._placeHighlight(i, follow && changed);
  }

  _placeHighlight(i, scroll) {
    const b = this.bars[i];
    if (!b) { this.hl.style.display = 'none'; return; }
    const p = this.pages[b.page - 1];
    if (!p || !p.cssW) return;
    const k = p.cssW / p.w;
    if (this.hl.parentNode !== p.wrap) p.wrap.appendChild(this.hl);
    Object.assign(this.hl.style, {
      display: 'block', left: (b.x0 * k) + 'px', width: ((b.x1 - b.x0) * k) + 'px',
      top: (b.top * k) + 'px', height: ((b.bottom - b.top) * k) + 'px'
    });
    if (scroll && performance.now() - this._userScrollAt > 2500) this._scrollToBar(b, p, k);
  }

  _scrollToBar(b, p, k) {
    const sc = this.scroller;
    const top = p.wrap.offsetTop + b.top * k;
    const bottom = p.wrap.offsetTop + b.bottom * k;
    const left = p.wrap.offsetLeft + b.x0 * k;
    const right = p.wrap.offsetLeft + b.x1 * k;
    let y = sc.scrollTop, x = sc.scrollLeft;
    const viewH = sc.clientHeight, viewW = sc.clientWidth;
    if (top < y + 4 || bottom > y + viewH - 4) y = Math.max(0, top - Math.min(24, viewH * 0.06));
    if (left < x || right > x + viewW) x = Math.max(0, left - viewW * 0.15);
    if (y !== sc.scrollTop || x !== sc.scrollLeft) {
      this._programmatic = performance.now();
      sc.scrollTo({ top: y, left: x, behavior: 'smooth' });
    }
  }

  setLoopBars(a, b) { this._loop = (a != null && b != null) ? [a, b] : null; this._placeLoop(); }
  _placeLoop() {
    const l = this._loop;
    if (!l || !this.bars[l[0]]) { this.loopHl.style.display = 'none'; return; }
    // Resalta el inicio del bucle (sistema del compás A) de forma discreta
    const b = this.bars[l[0]], p = this.pages[b.page - 1];
    if (!p || !p.cssW) return;
    const k = p.cssW / p.w;
    if (this.loopHl.parentNode !== p.wrap) p.wrap.appendChild(this.loopHl);
    const last = this.bars[l[1]];
    const x1 = last && last.page === b.page && last.top === b.top ? last.x1 : this._sysEnd(b);
    Object.assign(this.loopHl.style, { display: 'block', left: b.x0 * k + 'px', width: (x1 - b.x0) * k + 'px', top: b.top * k + 'px', height: (b.bottom - b.top) * k + 'px' });
  }
  _sysEnd(b) { return Math.max(...this.bars.filter(o => o.page === b.page && o.top === b.top).map(o => o.x1)); }

  scrollToPage(n) {
    const p = this.pages[n - 1];
    if (p) this.scroller.scrollTo({ top: p.wrap.offsetTop - 8, behavior: 'smooth' });
  }

  _onScroll() {
    if (!this._programmatic || performance.now() - this._programmatic > 900) this._userScrollAt = performance.now();
  }

  _setupTap() {
    let start = null;
    this.scroller.addEventListener('pointerdown', e => { start = { x: e.clientX, y: e.clientY, t: performance.now() }; });
    this.scroller.addEventListener('pointerup', e => {
      if (!start) return;
      const moved = Math.hypot(e.clientX - start.x, e.clientY - start.y);
      if (moved > 8 || performance.now() - start.t > 450 || this._pinching) { start = null; return; }
      if (this.onTap && this.onTap() === false) { start = null; return; }
      if (!this.onBarTap || !this.bars.length) { start = null; return; }
      const wrap = e.target.closest && e.target.closest('.page');
      start = null;
      if (!wrap) return;
      const p = this.pages[+wrap.dataset.page - 1];
      const r = wrap.getBoundingClientRect();
      const k = p.cssW / p.w;
      const x = (e.clientX - r.left) / k, y = (e.clientY - r.top) / k;
      const idx = this.bars.findIndex(b => b.page === +wrap.dataset.page && x >= b.x0 && x < b.x1 && y >= b.top && y <= b.bottom);
      if (idx >= 0) this.onBarTap(idx);
    });
  }

  _setupPinch() {
    const sc = this.scroller;
    let d0 = 0, z0 = 1, mid = null;
    const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    sc.addEventListener('touchstart', e => {
      if (e.touches.length === 2) {
        this._pinching = true; d0 = dist(e.touches); z0 = this.zoom;
        mid = { x: (e.touches[0].clientX + e.touches[1].clientX) / 2, y: (e.touches[0].clientY + e.touches[1].clientY) / 2 };
      }
    }, { passive: true });
    sc.addEventListener('touchmove', e => {
      if (this._pinching && e.touches.length === 2) {
        e.preventDefault();
        const r = Math.max(1 / z0, Math.min(3.5 / z0, dist(e.touches) / d0));
        const rect = sc.getBoundingClientRect();
        const ox = sc.scrollLeft + mid.x - rect.left, oy = sc.scrollTop + mid.y - rect.top;
        this.inner.style.transformOrigin = `${ox}px ${oy}px`;
        this.inner.style.transform = `scale(${r})`;
        this._pinchRatio = r;
      }
    }, { passive: false });
    const end = () => {
      if (!this._pinching) return;
      this._pinching = false;
      this.inner.style.transform = '';
      if (this._pinchRatio) this.setZoom(z0 * this._pinchRatio);
      this._pinchRatio = 0;
      this.dispatchZoom && this.dispatchZoom(this.zoom);
    };
    sc.addEventListener('touchend', e => { if (e.touches.length < 2) end(); }, { passive: true });
    sc.addEventListener('touchcancel', end, { passive: true });
  }

  destroy(full = true) {
    if (this._io) this._io.disconnect();
    for (const p of this.pages) { if (p.task) try { p.task.cancel(); } catch (_) {} p.canvas.width = p.canvas.height = 0; }
    this.pages = [];
    this.inner.innerHTML = '';
    if (this.doc) { this.doc.destroy(); this.doc = null; }
    this._currentBar = -1;
    if (full && this._ro) this._ro.disconnect();
  }
}
