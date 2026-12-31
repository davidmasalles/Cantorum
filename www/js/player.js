// Reproductor de Cantorum: siempre suena UN solo audio, así nunca hay desfases ni tirones.
//
// - Con todas las voces activas e iguales suena directamente la pista "ALL" (coro completo).
// - Si solo suena una voz, se reproduce directamente su archivo.
// - Para cualquier otra combinación (silenciar, "mi voz", volúmenes distintos) la app decodifica
//   las voces una vez y calcula en el teléfono la mezcla exacta, muestra a muestra, en un único
//   archivo WAV en memoria. Al cambiar la mezcla se pasa al nuevo audio en el mismo punto,
//   con dos reproductores alternos para que el cambio no corte.
// - La velocidad usa playbackRate con preservesPitch: más lento sin cambiar el tono.

const MIX_RATE = 24000;        // frecuencia de las mezclas calculadas (mono)
const MIX_DEBOUNCE = 220;      // ms de espera tras mover un volumen antes de recalcular

function makeEl() {
  const el = document.createElement('audio');
  el.preload = 'auto';
  el.setAttribute('playsinline', '');
  el.preservesPitch = true; el.webkitPreservesPitch = true; el.mozPreservesPitch = true;
  return el;
}

// 0,1 s de silencio en WAV, para "desbloquear" el segundo reproductor en iOS con el primer toque
const SILENT_WAV = (() => {
  const n = 2400, b = new ArrayBuffer(44 + n * 2), v = new DataView(b);
  const w = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, MIX_RATE, true); v.setUint32(28, MIX_RATE * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, n * 2, true);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
})();

function encodeWav(samples, rate) {
  const n = samples.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, n * 2, true);
  const out = new Int16Array(buf, 44, n);
  for (let i = 0; i < n; i++) { const s = samples[i]; out[i] = s > 1 ? 32767 : s < -1 ? -32768 : s * 32767; }
  return new Blob([buf], { type: 'audio/wav' });
}

export class MultiPlayer extends EventTarget {
  constructor() {
    super();
    this.voices = [];          // {id, url, isMix, ok, duration, vol, mute, solo, pcm}
    this.rate = 1;
    this.playing = false;
    this.loop = null;
    this.duration = 0;
    this.els = [makeEl(), makeEl()];
    this.cur = 0;              // reproductor activo (0 o 1)
    this.srcKey = '';          // qué está sonando ('ALL', 'S', 'mix:...')
    this.mixUrl = null;
    this._raf = 0;
    this._unlocked = false;
    this._gen = 0;             // invalida mezclas viejas si cambia algo mientras se calculan
    this.els.forEach((el, i) => el.addEventListener('ended', () => { if (i === this.cur) this._onEnded(); }));
  }

  get el() { return this.els[this.cur]; }

  /** tracks: [{id:'S'|'A'|'T'|'B'|'ALL', url}] */
  async load(tracks) {
    this.unload();
    this.voices = tracks.map(t => ({ id: t.id, url: t.url, isMix: t.id === 'ALL', ok: true, duration: 0,
      vol: 0.9, mute: false, solo: false, pcm: null }));
    // solo metadatos: comprobar que cada archivo abre y saber su duración
    await Promise.all(this.voices.map(v => new Promise(res => {
      const a = makeEl(); a.preload = 'metadata';
      const done = ok => { v.ok = ok; v.duration = ok ? (a.duration || 0) : 0; a.removeAttribute('src'); try { a.load(); } catch (_) {} res(); };
      a.addEventListener('loadedmetadata', () => done(true), { once: true });
      a.addEventListener('error', () => done(false), { once: true });
      setTimeout(() => done(a.readyState >= 1), 15000);
      a.src = v.url;
    })));
    const ok = this.voices.filter(v => v.ok);
    this.duration = ok.reduce((m, v) => Math.max(m, v.duration), 0);
    await this._applyMix(true);
    this._emit('ready');
    // Prepara las voces en segundo plano para que los cambios de mezcla sean inmediatos
    setTimeout(() => this._predecode(), 1500);
    return ok.length;
  }

  unload() {
    this.pause();
    this._gen++;
    for (const el of this.els) { try { el.pause(); el.removeAttribute('src'); el.load(); } catch (_) {} }
    if (this.mixUrl) { URL.revokeObjectURL(this.mixUrl); this.mixUrl = null; }
    this.voices = []; this.srcKey = ''; this.loop = null; this.duration = 0;
  }

  // ---------- mezcla ----------
  voice(id) { return this.voices.find(v => v.id === id); }
  get parts() { return this.voices.filter(v => !v.isMix); }

  /** true cuando las 4 voces suenan juntas sin cambios: entonces se usa la pista de mezcla. */
  get together() {
    const mix = this.voices.find(v => v.isMix && v.ok);
    const ind = this.parts.filter(v => v.ok);
    if (!mix) return false;
    if (!ind.length) return true;
    return ind.every(v => !v.solo && !v.mute && Math.abs(v.vol - ind[0].vol) < 0.01);
  }

  /** Ganancia efectiva de cada voz individual. */
  _gains() {
    const ind = this.parts.filter(v => v.ok);
    const anySolo = ind.some(v => v.solo);
    return ind.map(v => ({ v, g: (anySolo ? v.solo : !v.mute) ? v.vol : 0 })).filter(x => x.g > 0.001);
  }

  _changed(immediate = false) {
    this._emit('mix');
    clearTimeout(this._mixTimer);
    if (immediate) this._applyMix();
    else this._mixTimer = setTimeout(() => this._applyMix(), MIX_DEBOUNCE);
  }

  setVolume(id, vol) { const v = this.voice(id); if (v) { v.vol = vol; this._changed(false); } }
  toggleMute(id) { const v = this.voice(id); if (v) { v.mute = !v.mute; this._changed(true); } }
  toggleSolo(id) { const v = this.voice(id); if (v) { v.solo = !v.solo; this._changed(true); } }
  focus(id, others = 0.25) { for (const v of this.parts) { v.solo = false; v.mute = false; v.vol = v.id === id ? 1 : others; } this._changed(true); }
  resetMix() { for (const v of this.parts) { v.solo = false; v.mute = false; v.vol = 0.9; } this._changed(true); }

  async _applyMix(initial = false) {
    const gen = ++this._gen;
    let key, url;
    const mix = this.voices.find(v => v.isMix && v.ok);
    const gains = this._gains();
    if (this.together && mix) { key = 'ALL'; url = mix.url; }
    else if (!this.parts.some(v => v.ok) && mix) { key = 'ALL'; url = mix.url; }
    else if (gains.length === 1) { key = gains[0].v.id; url = gains[0].v.url; }
    else if (gains.length === 0) { key = 'silence'; url = null; }
    else {
      key = 'mix:' + gains.map(x => x.v.id + x.g.toFixed(2)).join(',');
      if (key === this.srcKey) return;
      this._busy(true);
      try {
        const blob = await this._render(gains, gen);
        if (!blob || gen !== this._gen) return;
        const old = this.mixUrl;
        url = URL.createObjectURL(blob);
        this.mixUrl = url;
        setTimeout(() => old && URL.revokeObjectURL(old), 4000);
      } catch (e) {
        // Si el teléfono no puede calcular la mezcla, se sigue con el coro completo
        console.warn('No se pudo calcular la mezcla', e);
        this._emit('mixerror');
        if (!mix) return;
        key = 'ALL'; url = mix.url;
      } finally { if (gen === this._gen) this._busy(false); }
    }
    if (key === this.srcKey || gen !== this._gen) return;
    await this._switchTo(key, url, initial);
  }

  async _decode(v) {
    if (v.pcm) return v.pcm;
    const data = await (await fetch(v.url)).arrayBuffer();
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const ctx = new OAC(1, 1, MIX_RATE);
    const ab = await new Promise((res, rej) => {
      const p = ctx.decodeAudioData(data, res, rej);
      if (p && p.then) p.then(res, rej);
    });
    // a mono, para ocupar poca memoria
    const n = ab.length, out = new Float32Array(n);
    for (let c = 0; c < ab.numberOfChannels; c++) {
      const ch = ab.getChannelData(c);
      for (let i = 0; i < n; i++) out[i] += ch[i] / ab.numberOfChannels;
    }
    v.pcm = out;
    return out;
  }

  async _predecode() {
    const gen = this._gen;
    for (const v of this.parts) {
      if (gen !== this._gen) return;
      if (v.ok && !v.pcm) { try { await this._decode(v); } catch (e) { console.warn('No se pudo preparar', v.id, e); } }
      await new Promise(r => setTimeout(r, 50));
    }
  }

  async _render(gains, gen) {
    const pcms = [];
    for (const { v, g } of gains) {
      const pcm = await this._decode(v);
      if (gen !== this._gen) return null;
      pcms.push([pcm, g]);
    }
    const n = Math.max(...pcms.map(p => p[0].length));
    const out = new Float32Array(n);
    let peak = 0;
    for (const [pcm, g] of pcms) for (let i = 0; i < pcm.length; i++) out[i] += pcm[i] * g;
    for (let i = 0; i < n; i++) { const a = out[i] < 0 ? -out[i] : out[i]; if (a > peak) peak = a; }
    if (peak > 0.98) { const k = 0.98 / peak; for (let i = 0; i < n; i++) out[i] *= k; }
    return encodeWav(out, MIX_RATE);
  }

  /** Cambia al nuevo audio en el mismo punto. Si está sonando, prepara el otro reproductor y cruza. */
  async _switchTo(key, url, initial) {
    const t = this.currentTime;
    this.srcKey = key;
    if (!url) { this.el.pause(); this.el.removeAttribute('src'); return; }
    if (!this.playing || initial || !this._unlocked) {
      const el = this.el;
      el.src = url; el.playbackRate = this.rate;
      await this._seekWhenReady(el, t);
      if (this.playing) el.play().catch(e => console.warn(e));
      return;
    }
    const next = this.els[1 - this.cur], prev = this.el;
    next.src = url; next.playbackRate = this.rate;
    const startAt = prev.currentTime + 0.15 * this.rate;   // compensa el tiempo de arranque
    await this._seekWhenReady(next, startAt);
    if (!this.playing) { this.cur = 1 - this.cur; prev.pause(); return; }
    next.currentTime = Math.max(0, prev.currentTime + 0.03);
    await next.play().catch(e => console.warn(e));
    this.cur = 1 - this.cur;
    prev.pause();
  }

  _seekWhenReady(el, t) {
    return new Promise(res => {
      const go = () => { try { el.currentTime = Math.max(0, t); } catch (_) {} res(); };
      if (el.readyState >= 1) return go();
      el.addEventListener('loadedmetadata', go, { once: true });
      el.addEventListener('error', () => res(), { once: true });
      setTimeout(res, 8000);
    });
  }

  _busy(on) { this.busy = on; this._emit('busy'); }

  // ---------- transporte ----------
  get currentTime() { return this.el.currentTime || 0; }

  async play() {
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (_) {}
    if (!this.el.src) await this._applyMix(true);
    if (!this._unlocked) {
      // Primer toque: desbloquea el reproductor alterno (iOS solo deja reproducir tras un gesto)
      const other = this.els[1 - this.cur];
      if (!other.src) { other.src = SILENT_WAV; other.play().then(() => other.pause()).catch(() => {}); }
      this._unlocked = true;
    }
    let t = this.currentTime;
    if (this.el.ended || t >= this.duration - 0.05) { t = this.loop ? this.loop.start : 0; this.el.currentTime = t; }
    this.el.playbackRate = this.rate;
    this.playing = true;
    this._emit('state');
    await this.el.play().catch(e => { console.warn(e); this.playing = false; this._emit('state'); });
    cancelAnimationFrame(this._raf);
    if (this.playing) this._tick();
  }

  pause() {
    for (const el of this.els) { try { el.pause(); } catch (_) {} }
    if (this.playing) { this.playing = false; this._emit('state'); }
    cancelAnimationFrame(this._raf);
    this._emit('time');
  }

  toggle() { return this.playing ? this.pause() : this.play(); }

  seek(t) {
    t = Math.max(0, Math.min(t, (this.duration || 0) - 0.05));
    try { this.el.currentTime = t; } catch (_) {}
    this._emit('time');
  }

  setRate(r) {
    this.rate = r;
    for (const el of this.els) el.playbackRate = r;
    this._emit('rate');
  }

  setLoop(start, end) { this.loop = (start != null && end > start) ? { start, end } : null; this._emit('loop'); }

  _tick = () => {
    if (this.loop && this.currentTime >= this.loop.end) this.seek(this.loop.start);
    this._emit('time');
    if (this.playing) this._raf = requestAnimationFrame(this._tick);
  };

  _onEnded() {
    if (this.loop) { this.seek(this.loop.start); this.play(); return; }
    this.pause();
    this._emit('ended');
  }

  /** Toca una nota de referencia (p. ej. 'B4', 'F#3', 'Bb3'). */
  tone(note, dur = 1.6, when = 0) {
    try {
      if (!this.ctx) { const AC = window.AudioContext || window.webkitAudioContext; this.ctx = new AC(); }
    } catch (_) { return; }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    const f = noteToFreq(note);
    if (!f) return;
    const c = this.ctx, t0 = c.currentTime + 0.02 + when;
    const g = c.createGain();
    const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2200;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(0.22, t0 + 0.06);
    g.gain.setTargetAtTime(0.16, t0 + 0.1, 0.3);
    g.gain.setTargetAtTime(0, t0 + dur - 0.2, 0.08);
    lp.connect(g).connect(c.destination);
    for (const [mult, amp, type] of [[1, 1, 'triangle'], [2, 0.25, 'sine'], [1.002, 0.5, 'sine']]) {
      const o = c.createOscillator(); o.type = type; o.frequency.value = f * mult;
      const og = c.createGain(); og.gain.value = amp;
      o.connect(og).connect(lp); o.start(t0); o.stop(t0 + dur + 0.3);
    }
  }

  _emit(type) { this.dispatchEvent(new Event(type)); }
}

const NOTE_IDX = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
export function noteToFreq(n) {
  const m = /^([A-Ga-g])([#b♯♭]?)(-?\d)$/.exec((n || '').trim());
  if (!m) return null;
  let s = NOTE_IDX[m[1].toUpperCase()] + (m[2] === '#' || m[2] === '♯' ? 1 : m[2] === 'b' || m[2] === '♭' ? -1 : 0);
  const midi = (parseInt(m[3], 10) + 1) * 12 + s;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

const ES_NAMES = { C: 'Do', D: 'Re', E: 'Mi', F: 'Fa', G: 'Sol', A: 'La', B: 'Si' };
export function noteLabel(n) {
  const m = /^([A-Ga-g])([#b♯♭]?)(-?\d)$/.exec((n || '').trim());
  if (!m) return n || '';
  const acc = m[2] === '#' || m[2] === '♯' ? '♯' : m[2] ? '♭' : '';
  return ES_NAMES[m[1].toUpperCase()] + acc + m[3];
}
