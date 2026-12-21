"""Detecta sistemas y barras de compás en una partitura PDF SATB (4 pentagramas por sistema)
y genera la lista "systems" para song.json (coordenadas en puntos PDF).

Uso:  python3 detectar_compases.py partitura.pdf > systems.json
Requisitos: poppler-utils (pdftoppm), numpy, Pillow.
Revisa siempre que la suma de compases coincida con la partitura."""
import sys, json, subprocess, tempfile, glob, os
import numpy as np
from PIL import Image

pdf = sys.argv[1]
STAVES = int(sys.argv[2]) if len(sys.argv) > 2 else 4
S = 2.0  # 144 dpi = 2 px por punto
tmp = tempfile.mkdtemp()
subprocess.run(['pdftoppm', '-r', '144', '-gray', pdf, f'{tmp}/p'], check=True)
res = []
for path in sorted(glob.glob(f'{tmp}/p-*.pgm'), key=lambda p: int(p.rsplit('-', 1)[1].split('.')[0])):
    page = int(path.rsplit('-', 1)[1].split('.')[0])
    im = np.array(Image.open(path)) < 200
    H, W = im.shape
    rows = [y for y in range(H) if im[y].sum() / W > 0.5]
    L = []
    for y in rows:
        if L and y - L[-1][-1] <= 1: L[-1].append(y)
        else: L.append([y])
    L = [int(np.mean(g)) for g in L]
    staves, i = [], 0
    while i + 4 < len(L):
        if all(6 <= d <= 14 for d in np.diff(L[i:i + 5])): staves.append(L[i:i + 5]); i += 5
        else: i += 1
    for k in range(0, len(staves) - STAVES + 1, STAVES):
        sysst = staves[k:k + STAVES]
        need = max(1, STAVES - 1)
        xs = [x for x in range(W) if sum(im[st[0]:st[4] + 1, x].all() for st in sysst) >= need]
        G = []
        for x in xs:
            if G and x - G[-1][-1] <= 4: G[-1].append(x)
            else: G.append([x])
        bl = [round(float(np.mean(g)) / S, 1) for g in G]
        if len(bl) < 2: continue
        start = bl[1] if bl[1] - bl[0] < 6 else bl[0]
        bl = [start] + [b for b in bl if b > start + 6]
        res.append(dict(page=page, top=round(sysst[0][0] / S - 14, 1), bottom=round(sysst[-1][4] / S + 22, 1), x=bl))
print(json.dumps(res))
print('Compases detectados:', sum(len(r['x']) - 1 for r in res), file=sys.stderr)
