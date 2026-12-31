"""Alinea una grabación con un MIDI (síntesis simple + croma + DTW) y devuelve el inicio de cada compás.
Detecta sola la transposición entre el MIDI y la grabación."""
import sys, json
import numpy as np, mido, librosa

SR = 22050; HOP = 512

def midi_notes(path):
    m = mido.MidiFile(path)
    t = 0.0; on = {}; out = []
    for msg in m:
        t += msg.time
        if msg.type == 'note_on' and msg.velocity > 0:
            on[(msg.channel, msg.note)] = t
        elif msg.type in ('note_off', 'note_on'):
            k = (msg.channel, msg.note)
            if k in on: out.append((on.pop(k), t, msg.note))
    return m, out

def synth(notes, length):
    buf = np.zeros(int((length + 1) * SR))
    for s, e, n in notes:
        N = int((e - s + 0.05) * SR); tt = np.arange(N) / SR
        f = 440 * 2 ** ((n - 69) / 12)
        sig = sum(a * np.sin(2 * np.pi * f * k * tt) for k, a in [(1, 1), (2, .4), (3, .2)])
        env = np.minimum(1, tt / 0.04) * np.minimum(1, (N / SR - tt) / 0.05)
        a0 = int(s * SR); seg = buf[a0:a0 + N]; seg += (sig * env)[:len(seg)]
    return buf / (np.abs(buf).max() or 1)

def bar_ticks(m):
    """Inicio de cada compás en ticks, según los cambios de compás del MIDI."""
    tpb = m.ticks_per_beat
    ts = []; t = 0
    for msg in mido.merge_tracks(m.tracks):
        t += msg.time
        if msg.type == 'time_signature': ts.append((t, msg.numerator, msg.denominator))
    end = max(sum(x.time for x in tr) for tr in m.tracks)
    bars = []; cur = 0; i = 0
    while cur < end - 1:
        while i + 1 < len(ts) and ts[i + 1][0] <= cur: i += 1
        num, den = ts[i][1], ts[i][2]
        bars.append(cur); cur += int(tpb * 4 * num / den)
    return bars, end

def main(midi, recs):
    m, notes = midi_notes(midi)
    ref = synth(notes, m.length)
    ys = [librosa.load(r, sr=SR)[0] for r in recs]; n = min(map(len, ys)); rec = sum(y[:n] for y in ys)
    C1 = librosa.feature.chroma_cqt(y=ref, sr=SR, hop_length=HOP)
    C2 = librosa.feature.chroma_cqt(y=rec, sr=SR, hop_length=HOP)
    # transposición: el desplazamiento de croma que mejor coincide
    p1, p2 = C1.mean(1), C2.mean(1)
    shift = int(np.argmax([np.dot(np.roll(p1, k), p2) for k in range(12)]))
    C1s = np.roll(C1, shift, axis=0)
    _, wp = librosa.sequence.dtw(X=C1s, Y=C2, metric='cosine'); wp = wp[::-1]
    ts, tr = wp[:, 0] * HOP / SR, wp[:, 1] * HOP / SR
    bars, end = bar_ticks(m)
    secs = [mido.tick2second(0, m.ticks_per_beat, 500000)]  # placeholder
    # ticks -> segundos con el mapa de tempos
    tempo_map = []; t = 0
    for msg in mido.merge_tracks(m.tracks):
        t += msg.time
        if msg.type == 'set_tempo': tempo_map.append((t, msg.tempo))
    def t2s(tick):
        s = 0.0; last_t, last_tempo = 0, 500000
        for tt, tempo in tempo_map:
            if tt >= tick: break
            s += mido.tick2second(tt - last_t, m.ticks_per_beat, last_tempo); last_t, last_tempo = tt, tempo
        return s + mido.tick2second(tick - last_t, m.ticks_per_beat, last_tempo)
    def mapt(x):
        idx = np.where(np.abs(ts - x) < 0.03)[0]
        if len(idx) == 0: idx = [np.argmin(np.abs(ts - x))]
        return float(np.median(tr[idx]))
    out = [mapt(t2s(b)) for b in bars] + [mapt(t2s(end))]
    for i in range(1, len(out)): out[i] = max(out[i], out[i - 1] + 0.3)
    return shift, out

if __name__ == '__main__':
    shift, out = main(sys.argv[1], sys.argv[2:])
    print(json.dumps({'shift': shift, 'barTimes': [round(x, 3) for x in out]}))
