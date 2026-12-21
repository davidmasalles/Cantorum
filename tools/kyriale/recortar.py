"""Recorta las partituras gregorianas al área de la música, para verlas más de cerca en el celular.

- Detecta los pentagramas (trazos horizontales continuos y largos; el texto nunca los tiene).
- Recorta cada página a: pentagramas + neumas encima + letra debajo + inicial grande a la izquierda.
- Si la página tiene dos columnas de música (p. ej. Credos, Gloria II), cada columna pasa a ser una
  página propia, para leerlas una debajo de otra.
- Respeta páginas giradas (/Rotate).

Uso: python3 recortar.py entrada.pdf salida.pdf [vista_previa]
"""
import sys, subprocess, tempfile, glob, copy
import numpy as np
from PIL import Image
from pypdf import PdfReader, PdfWriter
from pypdf.generic import RectangleObject


def longest_runs(im):
    """Todos los trazos horizontales continuos de más del 10 % del ancho: (fila, inicio, fin)."""
    H, W = im.shape
    out = []
    for yy in range(H):
        row = im[yy].astype(np.int8)
        d = np.diff(np.concatenate(([0], row, [0])))
        st, en = np.where(d == 1)[0], np.where(d == -1)[0]
        for a, b in zip(st, en):
            if b - a > W * 0.10:
                out.append((yy, int(a), int(b)))
    return out


def staff_groups(runs, W, H):
    long_rows = [r for r in runs if r[2] - r[1] > W * 0.10]
    if len(long_rows) < 2:
        return []
    ys = np.array([r[0] for r in long_rows])
    dif = np.diff(ys)
    small = dif[(dif > 1) & (dif < H / 25)]
    sp = float(np.median(small)) if len(small) else 6.0
    groups = []
    for r in long_rows:
        cx = (r[1] + r[2]) / 2
        # mismo pentagrama: línea cercana en vertical y en la misma columna
        for g in reversed(groups):
            last = g[-1]
            if r[0] - last[0] <= sp * 2.3 and abs(cx - (last[1] + last[2]) / 2) < W * 0.25:
                g.append(r); break
            if r[0] - last[0] > sp * 2.3 * 2:
                continue
        else:
            groups.append([r])
    groups.sort(key=lambda g: g[0][0])
    return [g for g in groups if len(g) >= 2 and g[-1][0] - g[0][0] >= sp * 1.8]


def box_for(im, groups, xlo, xhi):
    """Caja (x0, y0, x1, y1) en píxeles, origen arriba-izquierda, para un conjunto de pentagramas."""
    H, W = im.shape
    sub = im[:, xlo:xhi]
    top = min(g[0][0] for g in groups)
    bot = max(g[-1][0] for g in groups)
    sh = max(g[-1][0] - g[0][0] for g in groups) + 1
    ink_rows = sub.sum(1) > 0
    y = top; gap = 0
    while y > 0 and gap < sh * 0.35 and top - y < sh * 1.2:
        y -= 1; gap = 0 if ink_rows[y] else gap + 1
    y0 = y + gap
    y = bot; gap = 0
    while y < H - 1 and gap < sh * 0.5 and y - bot < sh * 2.0:
        y += 1; gap = 0 if ink_rows[y] else gap + 1
    y1 = y - gap
    xs0 = [r[1] for g in groups for r in g]
    xs1 = [r[2] for g in groups for r in g]
    sx0, sx1 = int(np.percentile(xs0, 10)), int(np.percentile(xs1, 60))
    left = np.where(im[y0:y1 + 1, xlo:sx0].sum(0) > 0)[0]
    x0 = xlo + left[0] if len(left) else sx0
    x1 = sx1 + sh * 0.3
    m = sh * 0.25
    return (max(xlo, x0 - m), max(0, y0 - m), min(xhi - 1, x1 + m), min(H - 1, y1 + m))


def analyze(png):
    im = np.array(Image.open(png).convert('L')) < 150
    H, W = im.shape
    groups = staff_groups(longest_runs(im), W, H)
    if not groups:
        return [], (W, H)
    gx0 = [min(r[1] for r in g) for g in groups]
    gx1 = [max(r[2] for r in g) for g in groups]
    lefts = [g for g, a, b in zip(groups, gx0, gx1) if b <= W * 0.55]
    rights = [g for g, a, b in zip(groups, gx0, gx1) if a >= W * 0.40]
    wides = [g for g, a, b in zip(groups, gx0, gx1) if a < W * 0.40 and b > W * 0.55]
    if len(lefts) >= 2 and len(rights) >= 2:
        mid = int((max(max(r[2] for r in g) for g in lefts) + min(min(r[1] for r in g) for g in rights)) / 2)
        lefts = lefts + [g for g in wides if min(r[1] for r in g) < W * 0.30]
        return [box_for(im, lefts, 0, mid), box_for(im, rights, mid, W)], (W, H)
    return [box_for(im, groups, 0, W)], (W, H)


def to_user_rect(box_px, size_px, page):
    """Pasa una caja en píxeles de la página mostrada (con giro) a coordenadas PDF sin girar."""
    W, H = size_px
    mb = page.mediabox
    Wu, Hu = float(mb.width), float(mb.height)
    rot = int(page.get('/Rotate') or 0) % 360
    Wd, Hd = (Hu, Wu) if rot in (90, 270) else (Wu, Hu)
    sx, sy = Wd / W, Hd / H
    x0, y0t, x1, y1t = box_px[0] * sx, box_px[1] * sy, box_px[2] * sx, box_px[3] * sy   # pt, desde arriba
    pts = []
    for xd, ydt in [(x0, y0t), (x1, y1t)]:
        if rot == 0:
            xu, yu = xd, Hd - ydt
        elif rot == 90:
            xu, yu = ydt, xd
        elif rot == 180:
            xu, yu = Wd - xd, ydt
        else:  # 270
            xu, yu = Wu - ydt, Hu - xd
        pts.append((xu, yu))
    ox, oy = float(mb.left), float(mb.bottom)
    xs = sorted(p[0] for p in pts); ys = sorted(p[1] for p in pts)
    return (ox + xs[0], oy + ys[0], ox + xs[1], oy + ys[1])


def crop(src, dst, preview=None):
    r = PdfReader(src)
    w = PdfWriter()
    tmp = tempfile.mkdtemp()
    subprocess.run(['pdftoppm', '-r', '60', '-gray', src, f'{tmp}/p'], check=True, stderr=subprocess.DEVNULL)
    pngs = sorted(glob.glob(f'{tmp}/p-*.pgm'), key=lambda p: int(p.rsplit('-', 1)[1].split('.')[0]))
    report = []
    for page, png in zip(r.pages, pngs):
        boxes, size = analyze(png)
        if not boxes:
            w.add_page(page); report.append('sin recorte'); continue
        for b in boxes:
            rect = to_user_rect(b, size, page)
            added = w.add_page(page)
            added.mediabox = RectangleObject(rect)
            added.cropbox = RectangleObject(rect)
        report.append(f'{len(boxes)} col.')
    with open(dst, 'wb') as f:
        w.write(f)
    if preview:
        subprocess.run(['pdftoppm', '-r', '50', '-png', dst, preview], check=True, stderr=subprocess.DEVNULL)
    return report


if __name__ == '__main__':
    print(crop(sys.argv[1], sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else None))
