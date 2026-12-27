# Changelog

Todos los cambios relevantes de **Antifa Free Music Share** se documentan en este archivo siguiendo el formato [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/) y [Versionado Semántico](https://semver.org/lang/es/).

## [1.0.0] - 2026-12-27

Primer release oficial de escritorio (Linux y Windows) publicado en [GitHub Releases](https://github.com/juantomoo/antifa-free-music-share/releases/tag/v1.0.0).

### Añadido
- **Binarios de escritorio:** `.rpm` (Fedora/RHEL), `.deb` (Debian/Ubuntu), `AppImage` (Linux universal), instalador NSIS y ejecutable portable para Windows x64 (con `ffmpeg.exe` `b6.1.1` incluido).
- **Iconos nativos:** `electron/icon.png`, `electron/icon.ico` y `electron/icon.icns` generados desde `logo-antifa_music_share.png`.
- **Búsqueda nativa InnerTube en Node.js** (`electron/youtube-search-client.js` y `electron/bridge.js`): consulta directa a YouTube Music InnerTube → YouTube Web InnerTube → Invidious, sin depender de Python/`ytmusicapi` en los binarios empaquetados (con fallbacks opcionales a `ytmusic_search.py` y `yt-dlp ytsearch`).
- **Handler IPC `open-external`** en `electron/main.js` y `electron/preload.js` para abrir `disclaimer.html` y enlaces `http/https`.
- **Helpers multiplataforma** en `src/utils/file-helper.ts` para resolver `yt-dlp`, `python` y `ffmpeg-static` desempaquetado.
- **Documentación actualizada** en `README.md`, `README-en.md` y `README-pt.md` con tabla de descargas `v1.0.0`, requisito `Node.js 20+` y novedades.

### Cambiado
- **Actualización de dependencias:**
  - `electron` `39.1.1 → 45.8.2`
  - `electron-builder` `26.0.12 → 26.18.0`
  - `puppeteer` `21.11.0 → 24.43.1`
  - `axios` `1.13.2 → 1.23.0`
  - `dotenv` `17.2.3 → 17.4.2`
  - `ffmpeg-static` `5.2.0 → 5.3.0`
  - `fs-extra` `11.3.2 → 11.4.1`
  - `ytdl-core` reemplazado por `@distube/ytdl-core` `4.16.12`
  - Entorno Python `.venv`: `yt-dlp` `2026.10.26 → 2026.12.12`, `ytmusicapi` `1.12.3 → 1.12.5`
- **Empaquetado optimizado:** `config/default.json` incluido, `asarUnpack` configurado para `node_modules/ffmpeg-static/**/*`, herramientas de compilación movidas a `devDependencies` (`typescript`, `ts-node`, `@types/node`). El tamaño de `app.asar` bajó de **141 MB → 51 MB**.
- **Configuración de metadatos:** `author` con correo de mantenimiento, `homepage` y `engines.node >= 20.0.0` en `package.json`.
- **CLI:** inicialización lazy de proveedores en `src/services/metadata.ts` y soporte de `--limit` real en `ytmusic_search.py`.

### Corregido
- **Búsqueda en Electron y HTML:** actualizado `params` de InnerTube (`EgWKAQIIAWoMEA4QChADEAQQCRAF` + fallback legacy), eliminado scrape previo propenso a timeout, eliminadas cabeceras restringidas en navegador (`Origin`/`Referer`/`User-Agent`) y reemplazadas instancias Piped/Invidious caídas.
- **FFmpeg.wasm en modo web:** corregido `ReferenceError: exports is not defined` de `@ffmpeg/util@0.12.2` UMD reemplazándolo por helper nativo (`toBlobURL`/`fetchFile`) y evitando cargar FFmpeg.wasm dentro de Electron.
- **Etiquetado MP3 (`ID3v2.4`):** uso de `NodeID3.update` en `bridge.js` y `src/main.ts` para no borrar portadas ni letras existentes; desenvuelto correcto de `{ url }` (con detección MIME `JPEG`/`PNG`/`WebP`/`GIF`) y `{ lyrics }`; conversión de `genre` a texto; filtro explícito `.mp3` antes de escribir tags ID3.
- **Progreso y errores:** conteo exacto de `completed` vs `failed` en `bridge.js`, buffer por línea en la salida de `yt-dlp`, limpieza del `setInterval` al cerrar Electron y protección `!isDestroyed()` en `sendToRenderer`.
- **UI/UX:** `escapeHtml()` en `renderer.js`, `formatDuration()` (`269 → 4:29`), `clampPercentage()` y aviso explícito ante bloqueos CORS en navegador.
- **CLI:** merge profundo de `apiCredentials` en `src/utils/config.ts` para no sobrescribir `.env` con cadenas vacías, corrección de `searchWithConfidenceCheck`, `getCoverArtUrl`, uso de formato/calidad configurados en `downloadTrackAdvanced` y compatibilidad con Puppeteer 24 (`headless: true`).

### Seguridad
- Eliminada inyección de comandos y flags en `electron/bridge.js` mediante `execFile`/`spawn` con arreglos, validación estricta de URLs `http/https` y separador `--`.
- Mitigado riesgo XSS en `electron/renderer.js` escapando metadatos antes de insertarlos en el DOM.
- Eliminadas dependencias vulnerables/sin uso (`cors-anywhere`, `youtube-search-without-api-key`, `glob`, `cheerio`, `music-metadata-browser`, `genius-lyrics`, `axios-retry`, `fuzzy-search`, `musicbrainz-api`, `youtube-dl-exec`, `jsmediatags`, `@ffmpeg/core`, `@ffmpeg/ffmpeg`). Auditoría npm de producción: **0 vulnerabilidades críticas**.

### Eliminado
- Estructura heredada de **Android / Capacitor** (`android/`, `capacitor.config.ts`, `install-android-sdk.sh`, `ANDROID-README.md`, `RESUMEN-IMPLEMENTACION.md`).
- Archivo residual `dist/services/auth.js` y documentación obsoleta `LEEME-PRIMERO.md`.
- `.venv/` añadido a `.gitignore`.

---

## [Historial previo] - 2025-11-06 a 2025-11-07

Desarrollo inicial antes del primer release empaquetado `v1.0.0`:
- Integración de `ytmusicapi` para búsquedas en YouTube Music y procesamiento paralelo de metadata para playlists.
- Interfaz gráfica Electron con estética cyberpunk terminal, mensajes reflexivos rotantes, sistema i18n (`es`/`en`/`pt`) y pestañas de metadata, portadas y letras.
- Prototipos iniciales de soporte Android/Capacitor y almacenamiento local (retirados en `v1.0.0` para enfocar el proyecto en escritorio y CLI).

[1.0.0]: https://github.com/juantomoo/antifa-free-music-share/releases/tag/v1.0.0
