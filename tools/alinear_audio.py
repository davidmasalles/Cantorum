"""Calcula el segundo en que empieza cada compás de una grabación, alineándola (DTW de croma)
con un audio de referencia de tempo fijo (p. ej. el MIDI de la obra exportado a WAV desde MuseScore).

Uso: python3 alinear_audio.py "4,4,4,...(pulsos por compás)" negra_seg referencia.wav grabacion1.wav [grabacion2.wav ...]
Ejemplo O magnum: pulsos = 52 compases de 4, 14 de 3, 8 de 4; negra_seg = 0.6 (♩=100)
Imprime la lista barTimes (n_compases + 1 valores) para song.json.
Requisitos: librosa, numpy."""
import sys, json
import numpy as np, librosa

beats = [int(x) for x in sys.argv[1].split(',')]
q = float(sys.argv[2]); ref = sys.argv[3]; recs = sys.argv[4:]
sr, hop = 22050, 512
y_ref, _ = librosa.load(ref, sr=sr)
ys = [librosa.load(r, sr=sr)[0] for r in recs]; n = min(map(len, ys)); y_rec = sum(y[:n] for y in ys)
C1 = librosa.feature.chroma_cqt(y=y_ref, sr=sr, hop_length=hop)
C2 = librosa.feature.chroma_cqt(y=y_rec, sr=sr, hop_length=hop)
_, wp = librosa.sequence.dtw(X=C1, Y=C2, metric='cosine'); wp = wp[::-1]
ts, tr = wp[:, 0] * hop / sr, wp[:, 1] * hop / sr
bt = [0.0]
for b in beats: bt.append(bt[-1] + b * q)
out = []
for t in bt:
    idx = np.where(np.abs(ts - t) < 0.03)[0]
    if len(idx) == 0: idx = [np.argmin(np.abs(ts - t))]
    out.append(float(np.median(tr[idx])))
for i in range(1, len(out)): out[i] = max(out[i], out[i - 1] + 0.3)
print(json.dumps([round(x, 3) for x in out]))
