"""Prepara la carpeta que se publica en GitHub Pages (la usa .github/workflows/pages.yml).

- site/            copia de www/ (la versión web y el origen de las descargas de la app)
- site/js/version.js            versión del código de la app
- site/songs/manifest.json      tamaño y huella de cada archivo de los cantos
- site/app/bundle-<v>.zip       la app sin los cantos, para la actualización interna
- site/app/version.json         {"version", "url"} de la última versión

Uso: python3 tools/publicar.py <versión>      (p. ej. 1.0.42)
"""
import hashlib, json, os, re, shutil, sys, zipfile

version = sys.argv[1] if len(sys.argv) > 1 else '0.0.0'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WWW, SITE = os.path.join(ROOT, 'www'), os.path.join(ROOT, 'site')

if os.path.exists(SITE):
    shutil.rmtree(SITE)
shutil.copytree(WWW, SITE)
with open(os.path.join(SITE, 'js', 'version.js'), 'w') as f:
    f.write(f"// Versión del código de la app (generada al publicar).\nexport const APP_VERSION = '{version}';\n")

# Marca de publicación en los nombres de los archivos de la app (?v=...), para que el iPhone
# y los navegadores no sigan usando una copia vieja después de publicar.
build = sys.argv[2] if len(sys.argv) > 2 else version
idx = os.path.join(SITE, 'index.html')
html = open(idx, encoding='utf-8').read()
html = re.sub(r'(href|src)="((?:css|js)/[^"?]+)"', lambda m: f'{m.group(1)}="{m.group(2)}?v={build}"', html)
open(idx, 'w', encoding='utf-8').write(html)
IMPORT = re.compile(r"(from\s+')(\./[^'?]+\.js)(')")
for n in os.listdir(os.path.join(SITE, 'js')):
    if n.endswith('.js'):
        p = os.path.join(SITE, 'js', n)
        js = open(p, encoding='utf-8').read()
        js = IMPORT.sub(lambda m: f'{m.group(1)}{m.group(2)}?v={build}{m.group(3)}', js)
        open(p, 'w', encoding='utf-8').write(js)

# huellas de los archivos de los cantos
songs_dir = os.path.join(SITE, 'songs')
files = {}
for d, _, names in os.walk(songs_dir):
    for n in names:
        p = os.path.join(d, n)
        rel = os.path.relpath(p, songs_dir).replace(os.sep, '/')
        if rel in ('manifest.json', 'index.json') or n in ('song.json', 'catalog.json'):
            continue
        h = hashlib.sha1()
        with open(p, 'rb') as f:
            for chunk in iter(lambda: f.read(1 << 20), b''):
                h.update(chunk)
        files[rel] = {'size': os.path.getsize(p), 'hash': h.hexdigest()[:12]}
with open(os.path.join(songs_dir, 'manifest.json'), 'w') as f:
    json.dump({'files': files}, f, separators=(',', ':'))

# paquete de la app (sin cantos) para la actualización interna
app_dir = os.path.join(SITE, 'app')
os.makedirs(app_dir, exist_ok=True)
bundle = f'bundle-{version}.zip'
with zipfile.ZipFile(os.path.join(app_dir, bundle), 'w', zipfile.ZIP_DEFLATED) as z:
    for d, _, names in os.walk(SITE):
        rel_d = os.path.relpath(d, SITE)
        top = rel_d.split(os.sep)[0]
        if top in ('songs', 'app'):
            continue
        for n in names:
            p = os.path.join(d, n)
            z.write(p, os.path.relpath(p, SITE))
with open(os.path.join(app_dir, 'version.json'), 'w') as f:
    json.dump({'version': version, 'url': bundle}, f)

total = sum(v['size'] for v in files.values())
print(f'versión {version} · {len(files)} archivos de cantos ({total / 1e6:.0f} MB) · paquete {os.path.getsize(os.path.join(app_dir, bundle)) / 1e6:.1f} MB')
