"""Ícono de Cantorum: C uncial de misal como clave al inicio de un tetragrama,
seguida de dos punctum gregorianos. Fondo amarillo, símbolos en negro.
Uso (desde la carpeta del proyecto): python3 tools/logo.py
Genera www/icons/* y assets/* (luego: npx @capacitor/assets generate ...)."""
import os
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
FONT = os.path.join(HERE, 'fuentes', 'UncialAntiqua-Regular.ttf')   # SIL Open Font License
SS = 2048
YELLOW = (240, 192, 38)
INK = (20, 16, 12)
DARK = (0, 0, 0)          # fondo negro de la pantalla de inicio

def bezier(p0, p1, p2, p3, n=24):
    return [(((1-t)**3)*p0[0] + 3*((1-t)**2)*t*p1[0] + 3*(1-t)*t*t*p2[0] + t**3*p3[0],
             ((1-t)**3)*p0[1] + 3*((1-t)**2)*t*p1[1] + 3*(1-t)*t*t*p2[1] + t**3*p3[1]) for t in [i/n for i in range(n+1)]]

def punctum(d, cx, cy, w, h):
    x0, x1, y0, y1 = cx-w/2, cx+w/2, cy-h/2, cy+h/2
    sag = h * 0.06
    top = bezier((x0, y0-sag*.35), (x0+w*.33, y0+sag), (x1-w*.33, y0+sag), (x1, y0-sag*.35))
    bot = bezier((x1, y1-sag*.35), (x1-w*.33, y1+sag), (x0+w*.33, y1+sag), (x0, y1-sag*.35))
    d.polygon(top + bot, fill=INK)

def draw_symbols(d):
    """C uncial, tetragrama y dos punctum (en coordenadas de 2048×2048)."""
    sp = 165; top = SS/2 - 1.5*sp
    for i in range(4):
        y = top + i*sp
        d.rectangle([1000, y-9, 1800, y+9], fill=INK)
    f = ImageFont.truetype(FONT, 1250)
    l, t, r, b = d.textbbox((0, 0), 'C', font=f)
    d.text((560-(l+r)/2, SS/2+10-(t+b)/2), 'C', font=f, fill=INK)
    w, h = sp*1.0, sp*0.84
    punctum(d, 1230, top + 2.5*sp, w, h)   # en el 3.er espacio
    punctum(d, 1540, top + 1.0*sp, w, h)   # sobre la 2.ª línea

def icon(size, rounded=False):
    im = Image.new('RGB', (SS, SS), YELLOW)
    draw_symbols(ImageDraw.Draw(im))
    im = im.resize((size, size), Image.LANCZOS)
    if rounded:
        mask = Image.new('L', (size, size), 0)
        ImageDraw.Draw(mask).rounded_rectangle([0, 0, size-1, size-1], radius=int(size*0.2237), fill=255)
        out = Image.new('RGBA', (size, size), (0, 0, 0, 0)); out.paste(im, (0, 0), mask)
        return out
    return im

def foreground(size, scale=0.66):
    """Para el ícono adaptable de Android: símbolos negros sobre transparente (fondo amarillo aparte)."""
    layer = Image.new('RGBA', (SS, SS), (0, 0, 0, 0))
    draw_symbols(ImageDraw.Draw(layer))
    inner = layer.resize((int(size*scale), int(size*scale)), Image.LANCZOS)
    out = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    o = (size - inner.width) // 2
    out.paste(inner, (o, o), inner)
    return out

if __name__ == '__main__':
    os.makedirs('www/icons', exist_ok=True); os.makedirs('assets', exist_ok=True)
    for s in (1024, 512, 192):
        icon(s).save(f'www/icons/icon-{s}.png')
    icon(256, rounded=True).save('www/icons/logo-mark.png')
    icon(512, rounded=True).save('www/icons/splash-logo.png')
    icon(1024).save('assets/icon-only.png')
    foreground(1024).save('assets/icon-foreground.png')
    Image.new('RGB', (1024, 1024), YELLOW).save('assets/icon-background.png')
    splash = Image.new('RGB', (2732, 2732), DARK)
    ic = icon(760, rounded=True)
    splash.paste(ic, ((2732-760)//2, (2732-760)//2), ic)
    splash.save('assets/splash.png'); splash.save('assets/splash-dark.png')
    print('Íconos generados.')
