# Cantorum · App de práctica coral polifónica

Esta app sirve para ensayar música coral a cuatro voces (Soprano, Contralto, Tenor y Bajo). Puedes escuchar cada voz por separado mientras miras la partitura en PDF, y la app marca el compás que está sonando.

- **Un solo código** (HTML + CSS + JavaScript, sin frameworks ni compilación) en `www/`.
- **Capacitor 7** lo convierte en una app nativa de **iOS** (`ios/`) y de **Android** (`android/`).
- Repertorio inicial: **O magnum mysterium** de Tomás Luis de Victoria.

## Funciones

| Función | Detalle |
|---|---|
| 4 voces sincronizadas | Botones de silencio (M), solo (S) y volumen para cada voz. Siempre suena un solo audio: el coro completo, una voz sola o una mezcla calculada en el teléfono a partir de las cuatro voces (sin desfases ni tirones) |
| “Mi voz” | Pone tu voz al frente y deja las demás suaves de fondo |
| Partitura PDF | Zoom con botones o con dos dedos. Se puede desplazar en vertical y en horizontal |
| Pantalla completa | Botón debajo del de seguimiento. La partitura ocupa toda la pantalla y los controles se ocultan a los 2 segundos; un toque los vuelve a mostrar |
| Seguimiento de compás | Resalta el compás que suena y pasa la página sola. Si tocas un compás, el audio salta ahí |
| Bucle | Repite los compases que elijas (A → B) |
| Velocidad | De 0,5× a 1,25×, sin cambiar la afinación |
| Notas iniciales | Toca la primera nota de cada voz o el acorde completo |
| Mezcla del coro completo | Con las 4 voces activas y al mismo volumen suena la mezcla `tutti.mp3`. Al silenciar, destacar o cambiar el volumen de una voz se pasa a las pistas individuales |
| Agregar cantos | Título, compositor, **partitura (solo PDF)**, un audio por voz, una mezcla opcional de todas las voces, notas iniciales y comentarios. Todo queda guardado en el teléfono (IndexedDB) |
| Editar o eliminar | Disponible para los cantos que agregaste tú |
| Pantalla de bloqueo | Se puede reproducir y pausar desde los auriculares o la pantalla bloqueada |

## Estructura

```
www/                       ← la app (lo único que hay que editar)
  index.html
  css/app.css              ← colores, tamaños y diseño (variables al inicio)
  js/app.js                ← pantallas: biblioteca, canto, formulario
  js/player.js             ← reproductor de 4 pistas sincronizadas
  js/score.js              ← visor PDF (pdf.js) y resaltado de compases
  js/db.js                 ← almacenamiento local de los cantos del usuario
  vendor/pdfjs/            ← pdf.js 4.10 (licencia Apache-2.0)
  songs/index.json         ← lista de cantos incluidos
  songs/o-magnum-mysterium/
     song.json             ← datos: audios, notas iniciales, mapa de compases
     score.pdf, soprano.mp3, alto.mp3, tenor.mp3, bass.mp3
     tutti.mp3             ← mezcla de las 4 voces
ios/  android/             ← proyectos nativos generados por Capacitor
assets/                    ← ícono y pantalla de inicio (fuente)
tools/logo.py              ← dibuja el ícono (C uncial + tetragrama + dos punctum, fondo amarillo)
tools/fuentes/             ← tipografía Uncial Antiqua (licencia SIL OFL) usada en el ícono
tools/                     ← scripts para preparar nuevos cantos incluidos
```

## Probarla en la computadora

```bash
npm install
npm run serve        # abre http://localhost:8080
```

Para verla como en un teléfono, usa el modo “dispositivo” de Chrome o Safari. El servidor tiene que admitir peticiones *Range* (`http-server` las admite, pero `python -m http.server` no). Sin eso no se puede adelantar ni retroceder el audio.

## Secciones del menú principal

| `section` | Nombre en la app | Contenido |
|---|---|---|
| `kyriale` | Kyriale Romanum | Canto gregoriano del Ordinario |
| `missa` | Missa brevis | Misas polifónicas |
| `motecta` | Motecta sacra | Motetes polifónicos (valor por defecto) |

Las imágenes de cada sección están en `www/img/`.

**Kyriale Romanum** (`www/songs/kyriale/`): 81 piezas en un solo `catalog.json` (Asperges me, Vidi aquam, Misas I–XVIII, Credos I–VI y el libro de acompañamiento). Se generó con `tools/kyriale/build_kyriale.py`: audio mono a 64 kbps y partituras recortadas al área de la música con `tools/kyriale/recortar.py` (las páginas de dos columnas se dividen en dos). En la app, los cantos de una sola voz (`"kind": "chant"`) se muestran sin mezclador de voces. Se cambian reemplazando el archivo (mismo nombre).

## Agregar un canto al repertorio incluido

1. Crea la carpeta `www/songs/<id>/` y pon dentro `score.pdf` y los audios.
2. Crea el archivo `song.json` (toma como modelo el de O magnum):
   ```json
   {
     "title": "Ave Maria", "composer": "Tomás Luis de Victoria",
     "section": "motecta",
     "info": "...", "score": "score.pdf",
     "startNotes": { "S": "G4", "A": "D4", "T": "B3", "B": "G2" },
     "systems": [],
     "versions": [{ "name": "Audios", "tracks": { "S": "soprano.mp3", "A": "alto.mp3", "T": "tenor.mp3", "B": "bass.mp3", "ALL": "tutti.mp3" }, "barTimes": null }]
   }
   ```
3. Agrega el `<id>` en `www/songs/index.json`.
4. Opcional: para que se resalte el compás que suena, completa `systems` y `barTimes`:
   - `python3 tools/detectar_compases.py score.pdf > systems.json` encuentra los compases en el PDF. Revisa que el total sea el correcto.
   - Si tus audios siguen un MIDI de tempo fijo, `barTimes` sale directamente del tempo. Si son grabaciones reales, usa `tools/alinear_audio.py`: alinea la grabación con el MIDI de la obra exportado a WAV (por ejemplo, desde MuseScore).

Los cantos que el usuario agrega desde la app no llevan mapa de compases. Se ven la partitura y los audios, pero el compás no se resalta.

## Compilar para iPhone (App Store)

Necesitas una Mac con Xcode 16 o superior y una cuenta de Apple Developer (99 USD al año).

```bash
npm install
npx cap sync ios
npx cap open ios
```

En Xcode:
1. En **App › Signing & Capabilities**, elige tu equipo (*Team*) y cambia el *Bundle Identifier*. El actual, `com.cantorum.app`, es provisional. Cámbialo también en `capacitor.config.json`.
2. *Background Modes › Audio* ya está activado, para que la música siga con la pantalla bloqueada. El `AppDelegate` también configura el audio para que suene aunque el iPhone esté en modo silencio.
3. Prueba en tu iPhone (conéctalo y pulsa ▶). Después usa **Product › Archive** y súbela a **App Store Connect** → TestFlight → revisión.

## Instalar en iPhone (o Android) desde la pantalla de inicio — gratis, sin computadora

`.github/workflows/pages.yml` publica la carpeta `www/` en GitHub Pages.

1. Sube este proyecto a un repositorio de GitHub (público, para Pages gratuito).
2. En el repositorio: **Settings → Pages → Source: GitHub Actions** (una sola vez).
3. Cada vez que subas cambios se publica en `https://<tu-usuario>.github.io/<repositorio>/`.
4. En el iPhone abre esa dirección en **Safari** → botón **Compartir** → **Agregar a inicio**.

Se abre a pantalla completa con su ícono, como una app. Los cantos que agregues quedan guardados en el teléfono. Diferencias con la app nativa: necesita internet y el audio puede detenerse al bloquear la pantalla.

## Cantos descargables y actualización interna (app instalada)

El APK **no lleva los cantos**: pesa unos pocos MB.

- **Cantos:** al abrir la app con internet se descarga el catálogo desde GitHub Pages
  (`https://davidmasalles.github.io/Cantorum/songs/`). La primera vez la app pregunta qué secciones
  guardar en el teléfono. Lo guardado funciona **sin internet**. Cada vez que se abre con conexión,
  la app baja sola los cantos nuevos o cambiados de las secciones guardadas: para eso usa
  `songs/manifest.json`, con el tamaño y la huella de cada archivo, que genera `tools/publicar.py` al publicar.
  El botón de descarga de la pantalla principal permite descargar o borrar cada sección.
- **Código de la app:** se actualiza solo con `@capgo/capacitor-updater` en modo propio (sin servidor
  de Capgo ni estadísticas). Cada publicación deja en `app/` un paquete con la app sin los cantos y un `version.json`.
  Al abrirse, la app descarga la versión nueva y la aplica al reabrirla, o al tocar **Reiniciar** en el aviso.
  La versión es `1.0.<número de cambios en www/ sin contar los cantos>`.
- **Cuándo hace falta un APK nuevo:** solo si cambia algo nativo, como el proyecto Android, los complementos,
  los permisos o el ícono. La receta `android-apk.yml` solo se ejecuta en esos casos o a mano.
- **Para agregar un canto:** súbelo a `www/songs/` y súmalo a `index.json`. Al publicarse en Pages, aparece en
  todos los teléfonos la próxima vez que abran la app con internet.

## APK de prueba para Android (sin instalar nada)

El proyecto incluye `.github/workflows/android-apk.yml`, que compila el APK en los servidores de GitHub:

1. Crea un repositorio en GitHub (puede ser privado) y sube el contenido de esta carpeta.
2. Ve a la pestaña **Actions**, elige **APK de Android** y pulsa **Run workflow**. Tarda unos 5–8 minutos.
3. Al terminar, abre la ejecución y descarga **Cantorum-apk** en *Artifacts*. Dentro está `Cantorum.apk`.
4. Pásalo al teléfono Android, ábrelo y permite “instalar apps de origen desconocido” cuando lo pida.

Es un APK de prueba (*debug*). Para la Play Store se genera un `.aab` firmado (ver abajo).

**iPhone no instala APK.** Para iPhone mira la sección siguiente.

## iPhone compilado en GitHub (sin Mac propia)

GitHub tiene computadoras Mac en la nube. Hay dos recetas en `.github/workflows/`:

**A. `ios-ipa.yml` (iPhone, IPA sin firma; gratis, sin cuenta de Apple Developer)**
1. En el repositorio: **Actions → iPhone (IPA sin firma) → Run workflow** (unos 10 minutos).
2. Descarga **Cantorum-ipa-sin-firma** → `Cantorum.ipa`.
3. En una computadora Windows o Mac instala **Sideloadly** (sideloadly.io), conecta el iPhone por cable, arrastra el `.ipa`, escribe tu Apple ID y pulsa *Start*.
4. En el iPhone: **Ajustes → General → VPN y gestión de dispositivos** → confía en tu Apple ID, y activa **Modo de desarrollador** si lo pide.
Con Apple ID gratuito la app caduca a los 7 días: repite el paso 3.

**B. `ios-testflight.yml` (TestFlight; requiere Apple Developer, 99 USD al año)**
Firma y sube la app a TestFlight sin Mac; luego se instala con la app **TestFlight** en cualquier iPhone, sin cables, y puedes invitar a todo el coro. Los secretos que necesita están descritos al inicio del archivo.

## Compilar para Android (Play Store)

Necesitas Android Studio y una cuenta de Google Play Console (25 USD, un solo pago).

```bash
npm install
npx cap sync android
npx cap open android
```

En Android Studio, usa **Build › Generate Signed App Bundle** (.aab) y súbelo a Play Console. El `applicationId` está en `android/app/build.gradle`.

> Cada vez que cambies algo en `www/`, ejecuta `npx cap sync`. Ese comando copia la web a los proyectos nativos.

## Íconos

El logo se dibuja con `python3 tools/logo.py`, que crea `assets/icon-only.png` (1024×1024) y los íconos web. Para regenerar los íconos de las dos plataformas:
```bash
npx @capacitor/assets generate --iconBackgroundColor '#f0c026' --splashBackgroundColor '#14110f'
```

## Antes de publicar: derechos del contenido

- **Partitura de O magnum mysterium:** edición de James Gibb (archivo aportado por el usuario). Revisa su licencia (CPDL/ChoralWiki) y cita la fuente.
- **Grabaciones por voz:** las etiquetas de los MP3 dicen *ccwatershed.org* (Corpus Christi Watershed). **Pide permiso a esa organización** antes de incluirlas en una app publicada, o reemplázalas por grabaciones propias.
- **pdf.js:** licencia Apache-2.0 (`www/vendor/pdfjs/LICENSE`).

## Problemas conocidos y siguientes pasos

- Las cuatro pistas de la grabación son mezclas con una voz resaltada: cada una contiene también el coro completo en segundo plano. Si silencias una voz, se sigue oyendo por las otras pistas.
- Ideas pendientes: marcar los compases tocando al ritmo (*tap-along*) en los cantos propios, exportar e importar cantos para compartirlos con el coro y metrónomo.
