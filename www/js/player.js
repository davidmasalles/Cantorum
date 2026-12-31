// Reproductor multipista sincronizado (S, A, T, B).
// Con todas las voces activas suena solo el audio del coro completo; separadas, como máximo 2 a la vez.
// Usa un <audio> por voz (permite cambiar velocidad sin cambiar el tono) enrutado
// por Web Audio para controlar el volumen de cada voz (en iOS el volumen de <audio> es de solo lectura).

const DRIFT_LIMIT = 0.07; // segundos de desfase tolerados entre voces
const MAX_SEPARATE = 2;   // voces separadas que pueden sonar a la vez (con más se traba en algunos teléfonos)

export class MultiPlayer extends EventTarget {
  constructor() {
    super();
    this.voices = [];
    this.ctx = null;          // AudioContext, false si no disponible
    this.rate = 1;
    this.playing = false;
    this.loop = null;         // {start, end} en segundos
    this._raf = 0;
    this._lastSync = 0;
    this._pos = 0;
    this.focusId = null;
    this.focusOthers = 0.3;
  }

  /** tracks: [{id:'S', url:'...'}] */
  async load(tracks) {
    this.unload();
    this.voices = tracks.map(t => {
      const el = document.createElement('audio');
      el.preload = 'auto';
      el.setAttribute('playsinline', '');
      el.preservesPitch = true;
      el.webkitPreservesPitch = true;
      el.mozPreservesPitch = true;
      el.src = t.url;
      return { id: t.id, el, vol: 0.9, mute: false, solo: false, gain: null, ok: true, isMix: t.id === 'ALL' };
    });
    await Promise.all(this.voices.map(v => new Promise(res => {
      if (v.el.readyState >= 1) return res();
      const done = ok => { v.ok = ok; res(); };
      v.el.addEventListener('loadedmetadata', () => done(true), { once: true });
      v.el.addEventListener('error', () => done(false), { once: true });
      setTimeout(() => done(v.el.readyState >= 1), 15000);
    })));
    const ok = this.voices.filter(v => v.ok);
    this.duration = ok.reduce((a, v) => Math.max(a, v.el.duration || 0), 0);
    this._pos = 0; this.focusId = null;
    for (const v of ok) v.el.addEventListener('ended', () => { if (this.playing && (v === this._lead() || !this._lead())) this._onEnded(); });
    if (this.ctx) this._wire();
    this._applyGains();
    this._emit('ready');
    return ok.length;
  }

  unload() {
    this.pause();
    for (const v of this.voices) {
      try { v.el.pause(); v.el.removeAttribute('src'); v.el.load(); } catch (_) {}
      try { v.src && v.src.disconnect(); v.gain && v.gain.disconnect(); } catch (_) {}
    }
    this.voices = [];
    this.loop = null;
  }

  _ensureContext() {
    if (this.ctx !== null) return;
    try {
      // iOS 17+: reproducir aunque el interruptor de silencio esté activado
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    } catch (_) {}
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC();
      this._wire();
    } catch (e) {
      console.warn('Web Audio no disponible, se usa volumen del elemento', e);
      this.ctx = false;
    }
  }

  _wire() {
    for (const v of this.voices) {
      if (v.gain) continue;
      try {
        v.src = this.ctx.createMediaElementSource(v.el);
        v.gain = this.ctx.createGain();
        v.src.connect(v.gain).connect(this.ctx.destination);
      } catch (e) { console.warn(e); }
    }
    this._applyGains();
  }

  get mix() { return this.voices.find(v => v.isMix && v.ok); }
  voice(id) { return this.voices.find(v => v.id === id); }
  get parts() { return this.voices.filter(v => !v.isMix); }

  /** Voces que se oyen según solo/silencio. */
  _audible() {
    const ind = this.parts.filter(v => v.ok);
    const anySolo = ind.some(v => v.solo);
    return ind.filter(v => anySolo ? v.solo : !v.mute);
  }

  /** true cuando suena el audio del coro completo (todas las voces activas). */
  get together() {
    if (!this.mix || this.focusId) return false;
    const ind = this.parts.filter(v => v.ok);
    if (!ind.length) return true;
    const aud = this._audible();
    return aud.length === ind.length || aud.length > MAX_SEPARATE;
  }

  /** Volumen de cada audio. Solo suenan los que tienen volumen: el coro completo,
   *  hasta 2 voces separadas, o "mi voz" (coro bajo + mi voz). */
  _plan() {
    const plan = new Map();
    const ind = this.parts.filter(v => v.ok);
    const mix = this.mix;
    if (this.together) {
      const level = ind.length ? ind.reduce((a, v) => a + v.vol, 0) / ind.length : 0.9;
      plan.set(mix, level);
    } else if (this.focusId && mix && this.voice(this.focusId)) {
      plan.set(mix, this.focusOthers);
      plan.set(this.voice(this.focusId), 1);
    } else {
      for (const v of this._audible()) plan.set(v, v.vol);
    }
    return plan;
  }

  _applyGains() {
    const plan = this._plan();
    const t = this.currentTime;
    for (const v of this.voices) {
      const val = plan.get(v) || 0;
      v.target = val;
      if (v.gain && this.ctx) {
        v.gain.gain.setTargetAtTime(val, this.ctx.currentTime, 0.015);
        v.el.muted = false; v.el.volume = 1;
      } else {
        v.el.muted = val === 0;
        try { v.el.volume = Math.min(1, val); } catch (_) {}
      }
    }
    if (this.playing) this._syncPlayback(t);
    this._emit('mix');
  }

  /** Arranca los audios que deben sonar y detiene (con un instante de margen) los demás. */
  _syncPlayback(t) {
    for (const v of this.voices) {
      if (!v.ok) continue;
      if (v.target > 0) {
        if (v.el.paused && t < (v.el.duration || 0)) {
          v.el.playbackRate = this.rate;
          v.el.currentTime = t;
          v.el.play().catch(e => console.warn(e));
        }
      } else if (!v.el.paused) {
        setTimeout(() => { if (!(v.target > 0)) try { v.el.pause(); } catch (_) {} }, 400);
      }
    }
  }

  /** Audio que marca el tiempo: el primero que está sonando. */
  _lead() { return this.voices.find(v => v.ok && v.target > 0 && !v.el.paused) || null; }

  setVolume(id, vol) { const v = this.voice(id); if (v) { v.vol = vol; this._applyGains(); } }

  /** Silencia o activa varias voces. Devuelve 'ok', 'limit' (quedarían 3 o más separadas: no se aplica)
   *  o 'all' (al activar quedarían 3 o más: se activan todas y suena el coro completo). */
  setMute(ids, mute) {
    const vs = ids.map(id => this.voice(id)).filter(Boolean);
    if (!vs.length) return 'ok';
    const prev = vs.map(v => v.mute);
    vs.forEach(v => { v.mute = mute; });
    const ind = this.parts.filter(v => v.ok);
    const anySolo = ind.some(v => v.solo);
    const n = this._audible().length;
    let res = 'ok';
    if (this.mix && !anySolo && n > MAX_SEPARATE && n < ind.length) {
      if (mute) { vs.forEach((v, i) => { v.mute = prev[i]; }); return 'limit'; }
      ind.forEach(v => { v.mute = false; }); res = 'all';
    }
    this.focusId = null;
    this._applyGains();
    return res;
  }
  toggleMute(id) { const v = this.voice(id); return v ? this.setMute([id], !v.mute) : 'ok'; }

  /** Devuelve false si ya hay 2 voces en solo (no se permite una tercera). */
  toggleSolo(id) {
    const v = this.voice(id);
    if (!v) return true;
    if (!v.solo && this.parts.filter(p => p.solo).length >= MAX_SEPARATE) return false;
    v.solo = !v.solo;
    this.focusId = null;
    this._applyGains();
    return true;
  }
  /** "Mi voz": el coro completo bajo y mi voz destacada (solo 2 audios a la vez). */
  focus(id, others = 0.3) {
    for (const v of this.parts) { v.solo = false; v.mute = false; }
    if (this.mix) { this.focusId = id; this.focusOthers = others; }
    else { this.focusId = null; for (const v of this.parts) { v.solo = v.id === id; } }
    this._applyGains();
  }
  resetMix() { for (const v of this.parts) { v.solo = false; v.mute = false; v.vol = 0.9; } this.focusId = null; this._applyGains(); }

  get currentTime() {
    const l = this.playing ? this._lead() : null;
    return l ? l.el.currentTime : this._pos;
  }

  async play() {
    if (!this.voices.some(v => v.ok)) return;
    this._ensureContext();
    if (this.ctx && this.ctx.state === 'suspended') { try { await this.ctx.resume(); } catch (_) {} }
    let t = this._pos;
    if (t >= this.duration - 0.05) t = this.loop ? this.loop.start : 0;
    this._pos = t;
    this.playing = true;
    const plan = this._plan();
    const go = this.voices.filter(v => v.ok && (plan.get(v) || 0) > 0 && t < (v.el.duration || 0));
    for (const v of go) { v.target = plan.get(v); v.el.playbackRate = this.rate; v.el.currentTime = t; }
    await Promise.all(go.map(v => v.el.play().catch(e => console.warn(e))));
    this._emit('state');
    cancelAnimationFrame(this._raf);
    this._tick();
  }

  pause() {
    if (this.playing) this._pos = this.currentTime;
    for (const v of this.voices) { try { v.el.pause(); } catch (_) {} }
    if (this.playing) { this.playing = false; this._emit('state'); }
    cancelAnimationFrame(this._raf);
    this._emit('time');
  }

  toggle() { return this.playing ? this.pause() : this.play(); }

  seek(t) {
    t = Math.max(0, Math.min(t, (this.duration || 0) - 0.05));
    this._pos = t;
    for (const v of this.voices) {
      if (!v.ok || !(v.target > 0)) continue;
      const d = v.el.duration || 0;
      if (t < d) {
        v.el.currentTime = t;
        if (this.playing && v.el.paused) v.el.play().catch(() => {});
      } else if (!v.el.paused) v.el.pause();
    }
    this._emit('time');
  }

  setRate(r) {
    this.rate = r;
    for (const v of this.voices) v.el.playbackRate = r;
    this._emit('rate');
  }

  setLoop(start, end) { this.loop = (start != null && end > start) ? { start, end } : null; this._emit('loop'); }

  _tick = () => {
    const t = this.currentTime;
    if (this.loop && t >= this.loop.end) this.seek(this.loop.start);
    const lead = this._lead();
    const now = performance.now();
    if (lead && now - this._lastSync > 300) {
      this._lastSync = now;
      const mt = lead.el.currentTime;
      for (const v of this.voices) {
        if (v === lead || !v.ok || v.el.paused || !(v.target > 0)) continue;
        if (mt >= (v.el.duration || 0)) continue;
        if (Math.abs(v.el.currentTime - mt) > DRIFT_LIMIT) v.el.currentTime = mt;
      }
    }
    this._emit('time');
    if (this.playing) this._raf = requestAnimationFrame(this._tick);
  };

  _onEnded() {
    if (this.loop) { this.seek(this.loop.start); this.play(); return; }
    this.pause();
    this._pos = this.duration;
    this._emit('ended');
  }

  /** Toca una nota de referencia (p. ej. 'B4', 'F#3', 'Bb3'). */
  tone(note, dur = 1.6, when = 0) {
    this._ensureContext();
    if (!this.ctx) return;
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
