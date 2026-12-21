// Reproductor multipista sincronizado (S, A, T, B).
// Usa un <audio> por voz (permite cambiar velocidad sin cambiar el tono) enrutado
// por Web Audio para controlar el volumen de cada voz (en iOS el volumen de <audio> es de solo lectura).

const DRIFT_LIMIT = 0.07; // segundos de desfase tolerados entre voces

export class MultiPlayer extends EventTarget {
  constructor() {
    super();
    this.voices = [];
    this.master = null;
    this.ctx = null;          // AudioContext, false si no disponible
    this.rate = 1;
    this.playing = false;
    this.loop = null;         // {start, end} en segundos
    this._raf = 0;
    this._lastSync = 0;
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
    this.master = ok.reduce((a, b) => (!a || (b.el.duration || 0) > (a.el.duration || 0) ? b : a), null);
    this.duration = this.master ? this.master.el.duration : 0;
    if (this.master) this.master.el.addEventListener('ended', () => this._onEnded());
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
    this.master = null;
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

  /** true cuando las 4 voces suenan juntas sin cambios: entonces se usa la pista de mezcla. */
  get together() {
    const mix = this.voices.find(v => v.isMix && v.ok);
    const ind = this.voices.filter(v => !v.isMix && v.ok);
    if (!mix) return false;
    if (!ind.length) return true;
    return ind.every(v => !v.solo && !v.mute && Math.abs(v.vol - ind[0].vol) < 0.01);
  }

  _applyGains() {
    const ind = this.voices.filter(v => !v.isMix);
    const anySolo = ind.some(v => v.solo);
    const together = this.together;
    const level = ind.length ? ind[0].vol : 0.9;
    for (const v of this.voices) {
      let val;
      if (v.isMix) val = together ? level : 0;
      else if (together) val = 0;
      else val = (anySolo ? v.solo : !v.mute) ? v.vol : 0;
      if (v.gain && this.ctx) {
        v.gain.gain.setTargetAtTime(val, this.ctx.currentTime, 0.015);
        v.el.muted = false; v.el.volume = 1;
      } else {
        v.el.muted = val === 0;
        try { v.el.volume = Math.min(1, val); } catch (_) {}
      }
    }
    this._emit('mix');
  }

  voice(id) { return this.voices.find(v => v.id === id); }
  get parts() { return this.voices.filter(v => !v.isMix); }
  setVolume(id, vol) { const v = this.voice(id); if (v) { v.vol = vol; this._applyGains(); } }
  toggleMute(id) { const v = this.voice(id); if (v) { v.mute = !v.mute; this._applyGains(); } }
  toggleSolo(id) { const v = this.voice(id); if (v) { v.solo = !v.solo; this._applyGains(); } }
  /** Deja solo una voz destacada y las demás bajas ("mi voz"). */
  focus(id, others = 0.25) {
    for (const v of this.parts) { v.solo = false; v.mute = false; v.vol = v.id === id ? 1 : others; }
    this._applyGains();
  }
  resetMix() { for (const v of this.parts) { v.solo = false; v.mute = false; v.vol = 0.9; } this._applyGains(); }

  get currentTime() { return this.master ? this.master.el.currentTime : 0; }

  async play() {
    if (!this.master) return;
    this._ensureContext();
    if (this.ctx && this.ctx.state === 'suspended') { try { await this.ctx.resume(); } catch (_) {} }
    let t = this.currentTime;
    if (this.master.el.ended || t >= this.duration - 0.05) t = this.loop ? this.loop.start : 0;
    for (const v of this.voices) {
      if (!v.ok) continue;
      v.el.playbackRate = this.rate;
      if (t < (v.el.duration || 0)) v.el.currentTime = t;
    }
    await Promise.all(this.voices.filter(v => v.ok && t < (v.el.duration || 0)).map(v => v.el.play().catch(e => console.warn(e))));
    this.playing = true;
    this._emit('state');
    cancelAnimationFrame(this._raf);
    this._tick();
  }

  pause() {
    for (const v of this.voices) { try { v.el.pause(); } catch (_) {} }
    if (this.playing) { this.playing = false; this._emit('state'); }
    cancelAnimationFrame(this._raf);
    this._emit('time');
  }

  toggle() { return this.playing ? this.pause() : this.play(); }

  seek(t) {
    t = Math.max(0, Math.min(t, (this.duration || 0) - 0.05));
    for (const v of this.voices) {
      if (!v.ok) continue;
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
    const now = performance.now();
    if (now - this._lastSync > 300) {
      this._lastSync = now;
      const mt = this.currentTime;
      for (const v of this.voices) {
        if (v === this.master || !v.ok || v.el.paused) continue;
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
