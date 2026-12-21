"""Construye la sección Kyriale Romanum: audio mono comprimido, partituras recortadas y catálogo."""
import os, re, json, subprocess, unicodedata, shutil, sys
sys.path.insert(0, os.path.dirname(__file__))
from recortar import crop

SRC = '/home/claude/kyriale_src/KYRIALE ROMANUM'
DST = '/home/claude/cantorum/www/songs/kyriale'
ROMAN = ['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII','XIII','XIV','XV','XVI','XVII','XVIII']
MASSES = {
 'I':    ('Lux et origo', 'Tiempo pascual', 'I - Lux et Origo'),
 'II':   ('Kyrie fons bonitatis', 'Fiestas solemnes', 'II - Kyrie fons bonitatis'),
 'III':  ('Kyrie Deus sempiterne', 'Fiestas solemnes', 'III - Kyrie Deus sempiterne'),
 'IV':   ('Cunctipotens Genitor Deus', 'Fiestas de los Apóstoles', 'IV - Cunctipotens Genitor Deus'),
 'V':    ('Kyrie magnae Deus potentiae', 'Fiestas solemnes', None),
 'VI':   ('Kyrie Rex Genitor', 'Fiestas', 'VI - Kyrie Rex Genitor'),
 'VII':  ('Kyrie Rex splendens', 'Fiestas', 'VII - Kyrie Rex splendens'),
 'VIII': ('De Angelis', 'Fiestas', 'VIII - De Angelis'),
 'IX':   ('Cum jubilo', 'Fiestas de la Virgen María', 'IX - Cum jubilo'),
 'X':    ('Alme Pater', 'Memorias de la Virgen María', 'X - Alme Pater'),
 'XI':   ('Orbis factor', 'Domingos del Tiempo Ordinario', 'XI - Orbis factor'),
 'XII':  ('Pater cuncta', 'Memorias', 'XII - Pater cuncta'),
 'XIII': ('Stelliferi conditor orbis', 'Memorias', 'XIII - Stelliferi conditor orbis'),
 'XIV':  ('Iesu Redemptor', 'Ferias del tiempo pascual', 'XIV - Jesu redemptor'),
 'XV':   ('Dominator Deus', 'Memorias y ferias', 'XV - Dominator Deus '),
 'XVI':  ('In feriis per annum', 'Ferias del Tiempo Ordinario', 'XVI - In feriis per annum'),
 'XVII': ('In Dominicis Adventus et Quadragesimae', 'Domingos de Adviento y Cuaresma', 'XVII - Advent & Lent'),
 'XVIII':('Deus Genitor alme', 'Ferias de Adviento y Cuaresma; Misa de difuntos', 'XVIII - Deus Genitor alme'),
}
PART_ORDER = ['Kyrie', 'Gloria', 'Sanctus', 'Agnus Dei']

def slug(s):
    s = unicodedata.normalize('NFKD', s).encode('ascii', 'ignore').decode()
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')

def find_dir(prefix):
    for d in os.listdir(SRC):
        if d.startswith(prefix + ' - '): return os.path.join(SRC, d)
    raise FileNotFoundError(prefix)

def title_of_pdf(p):
    t = subprocess.run(['pdftotext', '-l', '1', p, '-'], capture_output=True, text=True).stdout
    return ' '.join(t.split())[:80]

def tag_title(p):
    return subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format_tags=title', '-of', 'csv=p=0', p],
                          capture_output=True, text=True).stdout.strip()

def classify(text):
    t = text.lower()
    if 'agnus' in t: part = 'Agnus Dei'
    elif 'gloria' in t: part = 'Gloria'
    elif 'sanctus' in t: part = 'Sanctus'
    elif 'kyrie' in t: part = 'Kyrie'
    elif 'qui vénit' in t or 'qui venit' in t: part = 'Agnus Dei'   # Agnus XVII sin título de texto
    else: part = None
    variant = ''
    if 'defunct' in t or 'requiem' in t: variant = 'Pro defunctis'
    if 'option b' in t or 'kyrie2' in t or 'kyrie b' in t: variant = 'B'
    if 'option a' in t or 'kyrie1' in t: variant = 'A'
    return part, variant

def enc_audio(src, dst):
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', src, '-map', '0:a', '-ac', '1', '-ar', '44100',
                    '-c:a', 'libmp3lame', '-b:a', '64k', '-map_metadata', '-1', dst], check=True)

def main():
    if os.path.exists(DST): shutil.rmtree(DST)
    os.makedirs(DST)
    items = []
    def add(group, gsub, gorder, title, pdf, mp3, order, folder):
        os.makedirs(os.path.join(DST, folder), exist_ok=True)
        base = slug(title)
        rel_pdf = f'{folder}/{base}.pdf'; rep = crop(pdf, os.path.join(DST, rel_pdf))
        rel_mp3 = None
        if mp3:
            rel_mp3 = f'{folder}/{base}.mp3'; enc_audio(mp3, os.path.join(DST, rel_mp3))
        items.append(dict(id='kyr-' + slug(folder + '-' + title), title=title, group=group, groupSub=gsub, groupOrder=gorder,
                          order=order, score=rel_pdf, audio=rel_mp3))
        print('  +', title, '|', rep)

    # Asperges me / Vidi aquam
    add('Aspersión', 'Antes de la Misa mayor del domingo', 0, 'Asperges me',
        f'{SRC}/Asperges Me.pdf', f'{SRC}/Asperges Me.mp3', 1, 'aspersion')
    add('Aspersión', 'Antes de la Misa mayor del domingo', 0, 'Vidi aquam (Tiempo pascual)',
        f'{SRC}/A - Vidi Aquam.pdf', f'{SRC}/A - Vidi Aquam.mp3', 2, 'aspersion')

    for gi, r in enumerate(ROMAN, start=1):
        name, use, dname = MASSES[r]
        d = find_dir(r) if dname is None else os.path.join(SRC, dname)
        pdfs = [os.path.join(d, f) for f in os.listdir(d) if f.lower().endswith('.pdf')]
        mp3s = [os.path.join(d, f) for f in os.listdir(d) if f.lower().endswith('.mp3')]
        P = {}; M = {}
        for p in pdfs: P[classify(os.path.basename(p) + ' ' + title_of_pdf(p))] = p
        for m in mp3s: M[classify(os.path.basename(m) + ' ' + tag_title(m))] = m
        # Misa XVIII: Sanctus XVIII es el mismo de la Misa de difuntos
        if r == 'XVIII':
            for k in list(M):
                if k == ('Sanctus', 'Pro defunctis'): M[('Sanctus', '')] = M.pop(k)
            for k in list(M):
                if k == ('Kyrie', 'B'): M[('Kyrie', 'Pro defunctis')] = M.pop(k)
        group = f'Misa {r} · {name}'
        print(group, sorted(P), sorted(M))
        keys = sorted(set(P) | set(M), key=lambda k: (PART_ORDER.index(k[0]) if k[0] in PART_ORDER else 9, k[1]))
        for k in keys:
            part, var = k
            if part is None or k not in P: print('   !! sin pareja', k, P.get(k), M.get(k)); continue
            t = f'{part} {r}' + (f' ({"opción " + var if var in "AB" else var})' if var else '')
            add(group, use, gi, t, P[k], M.get(k), PART_ORDER.index(part) * 10 + (1 if var else 0), f'misa-{r.lower()}')

    for ci, r in enumerate(['I', 'II', 'III', 'IV', 'V', 'VI'], start=1):
        add('Credo', 'Credo I – VI', 30, f'Credo {r}', f'{SRC}/Credos/Credo {r}.pdf', f'{SRC}/Credos/Credo {r}.mp3', ci, 'credo')

    # Libro completo (solo partitura)
    os.makedirs(os.path.join(DST, 'libro'), exist_ok=True)
    shutil.copy(f'{SRC}/Kyriale.PDF', os.path.join(DST, 'libro/kyriale-romanum.pdf'))
    items.append(dict(id='kyr-libro', title='Acompañamiento del Kyriale Vaticano', group='Libro', groupSub='Desrocquettes y Potiron (Desclée) · partitura de órgano, sin audio',
                      groupOrder=40, order=1, score='libro/kyriale-romanum.pdf', audio=None))

    songs = []
    for it in items:
        songs.append({
            'id': it['id'], 'title': it['title'], 'composer': it['group'],
            'section': 'kyriale', 'kind': 'chant', 'base': 'kyriale/',
            'group': it['group'], 'groupSub': it['groupSub'], 'groupOrder': it['groupOrder'], 'order': it['order'],
            'score': it['score'],
            'versions': [{'name': 'Grabación', 'tracks': ({'ALL': it['audio']} if it['audio'] else {})}],
        })
    json.dump({'songs': songs}, open(os.path.join(DST, 'catalog.json'), 'w'), ensure_ascii=False, indent=1)
    print(len(songs), 'piezas')

main()
