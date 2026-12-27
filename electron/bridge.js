/**
 * Bridge between Electron and CLI TypeScript code
 * This module exposes CLI functionality to the Electron main process
 */

const { execFile, spawn } = require('child_process');
const { promisify } = require('util');
const path = require('path');
const os = require('os');
const fs = require('fs-extra');
const youtubeSearchClient = require('./youtube-search-client');

const execFileAsync = promisify(execFile);

function isSafeHttpUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl));
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function detectImageMime(buffer, url = '') {
  if (buffer && buffer.length >= 12) {
    if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
      return 'image/png';
    }
    if (buffer.slice(0, 4).toString('ascii') === 'RIFF' && buffer.slice(8, 12).toString('ascii') === 'WEBP') {
      return 'image/webp';
    }
    if (buffer.slice(0, 4).toString('ascii') === 'GIF8') {
      return 'image/gif';
    }
  }
  if (/\.png(\?|$)/i.test(url)) return 'image/png';
  if (/\.webp(\?|$)/i.test(url)) return 'image/webp';
  return 'image/jpeg';
}

function findExecutable(candidates, fallback) {
  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return fallback;
}

function findMp3Files(rootDir) {
  const results = [];
  if (!rootDir || !fs.existsSync(rootDir)) {
    return results;
  }
  const stack = [rootDir];
  while (stack.length > 0) {
    const current = stack.pop();
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
      } else if (entry.isFile() && path.extname(entry.name).toLowerCase() === '.mp3') {
        results.push(fullPath);
      }
    }
  }
  results.sort();
  return results;
}

class DownloaderBridge {
  constructor() {
    // Detect if running in packaged app or development
    let isDev = true;
    try {
      const electron = require('electron');
      if (electron && electron.app) {
        isDev = !electron.app.isPackaged;
      }
    } catch {
      isDev = true;
    }

    this.projectRoot = isDev ? path.join(__dirname, '..') : process.cwd();
    this.ytmusicSearchScript = isDev
      ? path.join(__dirname, '../ytmusic_search.py')
      : path.join(process.resourcesPath, 'ytmusic_search.py');
    this.downloadersPath = path.join(__dirname, '../dist');

    this.pythonExecutable = this.resolvePythonExecutable();
    this.ytDlpExecutable = this.resolveYtDlpExecutable();
    this.ffmpegLocation = this.resolveFfmpegLocation();

    console.log('[Bridge] Script path:', this.ytmusicSearchScript);
    console.log('[Bridge] Downloaders path:', this.downloadersPath);
    console.log('[Bridge] Python executable:', this.pythonExecutable);
    console.log('[Bridge] yt-dlp executable:', this.ytDlpExecutable);
    if (this.ffmpegLocation) {
      console.log('[Bridge] ffmpeg location:', this.ffmpegLocation);
    }
  }

  resolvePythonExecutable() {
    const venvRoots = [
      path.join(this.projectRoot, '.venv'),
      path.join(process.cwd(), '.venv'),
      process.env.VIRTUAL_ENV
    ].filter(Boolean);

    const candidates = [];
    for (const root of venvRoots) {
      candidates.push(
        path.join(root, 'bin', 'python3'),
        path.join(root, 'bin', 'python'),
        path.join(root, 'Scripts', 'python.exe')
      );
    }

    return findExecutable(candidates, process.platform === 'win32' ? 'python' : 'python3');
  }

  resolveYtDlpExecutable() {
    const venvRoots = [
      path.join(this.projectRoot, '.venv'),
      path.join(process.cwd(), '.venv'),
      process.env.VIRTUAL_ENV
    ].filter(Boolean);

    const candidates = [];
    for (const root of venvRoots) {
      candidates.push(
        path.join(root, 'bin', 'yt-dlp'),
        path.join(root, 'Scripts', 'yt-dlp.exe')
      );
    }

    const homeDir = os.homedir();
    if (homeDir) {
      candidates.push(
        path.join(homeDir, '.local', 'bin', 'yt-dlp'),
        path.join(homeDir, '.local', 'bin', 'yt-dlp.exe')
      );
    }

    if (process.platform !== 'win32') {
      candidates.push('/usr/local/bin/yt-dlp', '/usr/bin/yt-dlp');
    }

    return findExecutable(candidates, 'yt-dlp');
  }

  resolveFfmpegLocation() {
    try {
      const ffmpegStatic = require('ffmpeg-static');
      if (typeof ffmpegStatic !== 'string') return null;
      const unpackedPath = ffmpegStatic.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
      if (fs.existsSync(unpackedPath)) return unpackedPath;
      if (fs.existsSync(ffmpegStatic)) return ffmpegStatic;
    } catch {
      // Fall back to system ffmpeg in PATH
    }
    return null;
  }

  /**
   * Search tracks using native Node.js InnerTube API first (zero Python dependency),
   * falling back to ytmusic_search.py (if ytmusicapi is available) and yt-dlp ytsearch.
   */
  async searchTracks(query, limit = 15) {
    const safeQuery = String(query || '').trim();
    const safeLimit = Math.max(1, Math.min(50, parseInt(limit, 10) || 15));
    if (!safeQuery) {
      return { success: true, tracks: [] };
    }

    const errors = [];
    console.log(`[Bridge] Searching for: ${safeQuery}`);

    // 1. Native Node.js InnerTube search (YouTube Music -> YouTube Web -> Invidious)
    try {
      const tracks = await youtubeSearchClient.searchTracks(safeQuery, safeLimit);
      if (Array.isArray(tracks) && tracks.length > 0) {
        console.log(`[Bridge] Found ${tracks.length} tracks via InnerTube`);
        return {
          success: true,
          tracks: tracks.map(track => ({
            id: track.videoId || track.id,
            videoId: track.videoId || track.id,
            title: track.title,
            artist: track.artist || 'Unknown Artist',
            album: track.album || 'Unknown Album',
            duration: track.duration || 0,
            url: track.url || `https://music.youtube.com/watch?v=${track.videoId || track.id}`,
            thumbnailUrl: track.thumbnailUrl || track.thumbnail || null,
            source: track.source || 'youtube_music'
          }))
        };
      }
      if (youtubeSearchClient.lastError) {
        errors.push(`InnerTube: ${youtubeSearchClient.lastError}`);
      }
    } catch (error) {
      errors.push(`InnerTube: ${error.message}`);
      console.warn('[Bridge] InnerTube search error:', error.message);
    }

    // 2. Fallback: Python ytmusic_search.py (works when .venv or system ytmusicapi exists)
    try {
      const { stdout } = await execFileAsync(
        this.pythonExecutable,
        [this.ytmusicSearchScript, '--limit', String(safeLimit), safeQuery],
        {
          encoding: 'utf8',
          maxBuffer: 10 * 1024 * 1024,
          timeout: 30000
        }
      );

      const parsed = JSON.parse(stdout);
      if (parsed && !Array.isArray(parsed) && parsed.error) {
        throw new Error(parsed.error);
      }

      const tracks = Array.isArray(parsed) ? parsed : [];
      if (tracks.length > 0) {
        console.log(`[Bridge] Found ${tracks.length} tracks via ytmusic_search.py`);
        return {
          success: true,
          tracks: tracks.map(track => ({
            id: track.videoId,
            videoId: track.videoId,
            title: track.title,
            artist: track.artist,
            album: track.album || 'Unknown Album',
            duration: track.duration || 0,
            url: track.url,
            thumbnailUrl: track.thumbnailUrl,
            source: 'youtube_music'
          }))
        };
      }
    } catch (error) {
      errors.push(`ytmusicapi: ${error.message}`);
      console.warn('[Bridge] Python search fallback error:', error.message);
    }

    // 3. Fallback: yt-dlp flat search (works with no Python ytmusicapi package)
    try {
      const { stdout } = await execFileAsync(
        this.ytDlpExecutable,
        ['--flat-playlist', '--dump-json', '--no-warnings', '--', `ytsearch${safeLimit}:${safeQuery}`],
        {
          encoding: 'utf8',
          maxBuffer: 20 * 1024 * 1024,
          timeout: 30000
        }
      );

      const tracks = stdout
        .trim()
        .split('\n')
        .filter(Boolean)
        .map(line => {
          try {
            const info = JSON.parse(line);
            const videoId = info.id;
            if (!videoId) return null;
            return {
              id: videoId,
              videoId,
              title: info.title || 'Unknown Title',
              artist: info.channel || info.uploader?.replace(/ - Topic$/i, '') || 'Unknown Artist',
              album: 'Unknown Album',
              duration: info.duration || 0,
              url: info.url?.startsWith('http') ? info.url : `https://www.youtube.com/watch?v=${videoId}`,
              thumbnailUrl: info.thumbnails?.[info.thumbnails.length - 1]?.url || null,
              source: 'youtube'
            };
          } catch {
            return null;
          }
        })
        .filter(Boolean)
        .slice(0, safeLimit);

      if (tracks.length > 0) {
        console.log(`[Bridge] Found ${tracks.length} tracks via yt-dlp`);
        return { success: true, tracks };
      }
    } catch (error) {
      errors.push(`yt-dlp: ${error.message}`);
      console.warn('[Bridge] yt-dlp search fallback error:', error.message);
    }

    console.error('[Bridge] All search strategies failed:', errors.join(' | '));
    return {
      success: false,
      error: errors.length > 0 ? errors.join(' | ') : 'No se encontraron resultados',
      tracks: []
    };
  }

  /**
   * Download a single track
   */
  async downloadTrack(track, downloadPath, progressCallback) {
    return new Promise((resolve, reject) => {
      try {
        if (!isSafeHttpUrl(track.url)) {
          return reject(new Error(`URL inválida para descarga: ${track.url}`));
        }

        console.log(`[Bridge] Downloading: ${track.artist} - ${track.title}`);

        const outputTemplate = path.join(downloadPath, '%(artist,uploader)s - %(title)s.%(ext)s');

        const args = [
          '--format', 'bestaudio',
          '--extract-audio',
          '--audio-format', 'mp3',
          '--audio-quality', '0',
          '--embed-thumbnail',
          '--embed-metadata',
          '--output', outputTemplate,
          '--no-warnings',
          '--quiet',
          '--progress',
          '--newline'
        ];

        if (this.ffmpegLocation) {
          args.push('--ffmpeg-location', this.ffmpegLocation);
        }

        args.push('--', track.url);

        const ytdlp = spawn(this.ytDlpExecutable, args);

        let stdoutBuffer = '';
        let stderrBuffer = '';

        ytdlp.stdout.on('data', (data) => {
          stdoutBuffer += data.toString();
          const lines = stdoutBuffer.split('\n');
          stdoutBuffer = lines.pop() || '';

          for (const line of lines) {
            if (line.includes('[download]') && line.includes('%')) {
              const match = line.match(/(\d+\.?\d*)%/);
              if (match && progressCallback) {
                const percentage = parseFloat(match[1]);
                progressCallback({
                  message: `📥 Descargando: ${track.artist} - ${track.title}`,
                  percentage: percentage,
                  track: track
                });
              }
            }
          }
        });

        ytdlp.stderr.on('data', (data) => {
          const stderr = data.toString();
          stderrBuffer += stderr;
          if (stderr.includes('ERROR')) {
            console.error('[Bridge] yt-dlp error:', stderr);
          }
        });

        ytdlp.on('close', (code) => {
          if (code === 0) {
            console.log(`[Bridge] Download completed: ${track.title}`);
            resolve({
              success: true,
              track: track,
              path: downloadPath
            });
          } else {
            const detail = stderrBuffer.trim().split('\n').filter(Boolean).pop();
            reject(new Error(`yt-dlp exited with code ${code}${detail ? `: ${detail}` : ''}`));
          }
        });

        ytdlp.on('error', (error) => {
          console.error('[Bridge] Spawn error:', error);
          reject(error);
        });
      } catch (error) {
        console.error('[Bridge] Download error:', error);
        reject(error);
      }
    });
  }

  /**
   * Get playlist tracks
   */
  async getPlaylistTracks(playlistUrl, progressCallback) {
    try {
      const safeUrl = String(playlistUrl || '').trim();
      if (!isSafeHttpUrl(safeUrl)) {
        throw new Error('URL de playlist inválida (debe iniciar con http:// o https://)');
      }

      console.log(`[Bridge] Getting playlist info: ${safeUrl}`);

      if (progressCallback) {
        progressCallback({
          message: '🔍 Extrayendo información de la playlist...',
          percentage: 0
        });
      }

      const { stdout: playlistInfo } = await execFileAsync(
        this.ytDlpExecutable,
        ['--flat-playlist', '--dump-json', '--no-warnings', '--', safeUrl],
        {
          encoding: 'utf8',
          maxBuffer: 50 * 1024 * 1024,
          timeout: 60000
        }
      );

      const lines = playlistInfo.trim().split('\n').filter(Boolean);
      const tracks = [];

      for (const line of lines) {
        try {
          const info = JSON.parse(line);
          if (info.id || info.url) {
            tracks.push({
              id: info.id,
              title: info.title || 'Unknown Track',
              artist: info.uploader?.replace(' - Topic', '') || 'Unknown Artist',
              album: 'Unknown Album',
              duration: info.duration || 0,
              url: info.url || `https://music.youtube.com/watch?v=${info.id}`,
              thumbnailUrl: null,
              source: 'youtube_music'
            });
          }
        } catch {
          // Skip invalid JSON lines
        }
      }

      console.log(`[Bridge] Found ${tracks.length} videos in playlist`);

      if (progressCallback) {
        progressCallback({
          message: `✅ Encontradas ${tracks.length} canciones. Listas para descargar.`,
          percentage: 100
        });
      }

      return {
        success: true,
        tracks: tracks
      };
    } catch (error) {
      console.error('[Bridge] Playlist error:', error.message);
      return {
        success: false,
        error: error.message,
        tracks: []
      };
    }
  }

  /**
   * Get metadata for a single track
   */
  async getTrackMetadata(url) {
    try {
      const safeUrl = String(url || '').trim();
      if (!isSafeHttpUrl(safeUrl)) {
        return null;
      }

      const { stdout: result } = await execFileAsync(
        this.ytDlpExecutable,
        ['--dump-json', '--no-warnings', '--', safeUrl],
        {
          encoding: 'utf8',
          maxBuffer: 10 * 1024 * 1024,
          timeout: 30000
        }
      );

      const metadata = JSON.parse(result);

      return {
        id: metadata.id,
        title: metadata.track || metadata.title || 'Unknown Track',
        artist: metadata.artist || metadata.uploader?.replace(' - Topic', '') || 'Unknown Artist',
        album: metadata.album || 'Unknown Album',
        duration: metadata.duration || 0,
        url: safeUrl,
        thumbnailUrl: metadata.thumbnail || null,
        source: 'youtube_music'
      };
    } catch (error) {
      console.error(`[Bridge] Metadata error for ${url}:`, error.message);
      return null;
    }
  }

  /**
   * Download multiple tracks in parallel
   */
  async downloadTracks(tracks, downloadPath, progressCallback, concurrency = 3) {
    const results = [];
    const total = tracks.length;
    let completed = 0;
    let failed = 0;

    // Ensure download directory exists
    await fs.ensureDir(downloadPath);

    // Process tracks in batches
    for (let i = 0; i < tracks.length; i += concurrency) {
      const batch = tracks.slice(i, i + concurrency);
      
      const batchPromises = batch.map(async (track) => {
        try {
          const result = await this.downloadTrack(track, downloadPath, (progress) => {
            if (progressCallback) {
              progressCallback({
                ...progress,
                current: completed + failed + 1,
                total: total,
                percentage: Math.round(((completed + failed) / total) * 100)
              });
            }
          });
          
          completed++;
          results.push(result);
          
          if (progressCallback) {
            progressCallback({
              message: `✅ Completado: ${track.artist} - ${track.title}`,
              percentage: Math.round(((completed + failed) / total) * 100),
              current: completed + failed,
              total: total
            });
          }
          
          return result;
        } catch (error) {
          failed++;
          console.error(`[Bridge] Failed to download: ${track.title}`, error);
          const failure = {
            success: false,
            track: track,
            error: error.message
          };
          results.push(failure);
          
          if (progressCallback) {
            progressCallback({
              message: `❌ Error: ${track.title}`,
              percentage: Math.round(((completed + failed) / total) * 100),
              current: completed + failed,
              total: total
            });
          }
          
          return failure;
        }
      });

      await Promise.all(batchPromises);
    }

    return {
      success: true,
      total: total,
      completed: completed,
      failed: failed,
      results: results
    };
  }

  /**
   * Update metadata for MP3 files in a folder using MusicBrainz
   */
  async updateMetadata(folderPath, progressCallback) {
    try {
      console.log(`[Bridge] Updating metadata for: ${folderPath}`);
      const NodeID3 = require('node-id3');
      const { MetadataService } = require('../dist/services/metadata');
      
      const mp3Files = findMp3Files(folderPath);
      
      if (mp3Files.length === 0) {
        return {
          success: false,
          error: 'No se encontraron archivos MP3 en la carpeta'
        };
      }

      if (progressCallback) {
        progressCallback({
          message: `🔍 Analizando ${mp3Files.length} archivos...`,
          percentage: 0,
          current: 0,
          total: mp3Files.length,
          files: []
        });
      }

      const metadataService = new MetadataService();
      let completed = 0;
      let failed = 0;
      let processed = 0;
      let filesProcessed = [];

      for (const file of mp3Files) {
        try {
          const basename = path.basename(file);
          const nameNoExt = path.basename(file, path.extname(file));
          
          // Read existing tags
          const existingTags = NodeID3.read(file) || {};
          
          // Try to extract artist and title from existing tags or filename
          const artist = existingTags.artist || nameNoExt.split(' - ')[0] || 'Unknown Artist';
          const title = existingTags.title || nameNoExt.split(' - ')[1] || nameNoExt;
          
          // Enhance metadata
          const enhancedTrack = await metadataService.enhanceTrackMetadata({
            artist: artist,
            title: title,
            album: existingTags.album,
            year: existingTags.year ? parseInt(existingTags.year, 10) || undefined : undefined
          });
          
          // Update ID3 tags without wiping existing cover art or lyrics
          const newTags = {
            artist: enhancedTrack.artist || artist,
            title: enhancedTrack.title || title
          };
          const album = enhancedTrack.album || existingTags.album;
          if (album) newTags.album = album;
          const year = enhancedTrack.year?.toString() || existingTags.year;
          if (year) newTags.year = String(year);
          const genreValue = Array.isArray(enhancedTrack.genre)
            ? enhancedTrack.genre.filter(Boolean).join(', ')
            : enhancedTrack.genre;
          const genre = genreValue || existingTags.genre;
          if (genre) newTags.genre = String(genre);
          const trackNumber = enhancedTrack.trackNumber?.toString() || existingTags.trackNumber;
          if (trackNumber) newTags.trackNumber = String(trackNumber);
          
          const ok = NodeID3.update(newTags, file);
          if (ok !== true) {
            throw new Error('No se pudieron escribir las etiquetas ID3');
          }
          
          completed++;
          processed++;
          filesProcessed.push({ name: basename, status: 'success' });
          
          if (progressCallback) {
            progressCallback({
              message: `✅ ${basename}`,
              percentage: Math.round((processed / mp3Files.length) * 100),
              current: processed,
              total: mp3Files.length,
              files: filesProcessed.slice(-10)
            });
          }
        } catch (error) {
          console.error(`[Bridge] Metadata error for ${file}:`, error.message);
          failed++;
          processed++;
          filesProcessed.push({ name: path.basename(file), status: 'error' });
          
          if (progressCallback) {
            progressCallback({
              message: `⚠️ ${path.basename(file)} (sin cambios)`,
              percentage: Math.round((processed / mp3Files.length) * 100),
              current: processed,
              total: mp3Files.length,
              files: filesProcessed.slice(-10)
            });
          }
        }
      }

      return {
        success: completed > 0 || failed === 0,
        total: mp3Files.length,
        completed: completed,
        failed: failed,
        error: completed === 0 && failed > 0 ? 'No se pudo actualizar metadata de ningún archivo' : undefined
      };
    } catch (error) {
      console.error('[Bridge] Update metadata error:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Add cover art to MP3 files in a folder
   */
  async addCoverArt(folderPath, progressCallback) {
    try {
      console.log(`[Bridge] Adding cover art for: ${folderPath}`);
      const NodeID3 = require('node-id3');
      const { CoverArtService } = require('../dist/services/cover-art');
      
      const mp3Files = findMp3Files(folderPath);
      
      if (mp3Files.length === 0) {
        return {
          success: false,
          error: 'No se encontraron archivos MP3 en la carpeta'
        };
      }

      if (progressCallback) {
        progressCallback({
          message: `🔍 Procesando ${mp3Files.length} archivos...`,
          percentage: 0,
          current: 0,
          total: mp3Files.length,
          files: []
        });
      }

      const coverArtService = new CoverArtService();
      let completed = 0;
      let failed = 0;
      let processed = 0;
      let filesProcessed = [];

      for (const file of mp3Files) {
        try {
          const basename = path.basename(file);
          const nameNoExt = path.basename(file, path.extname(file));
          
          // Read existing tags to get artist and title
          const tags = NodeID3.read(file) || {};
          const artist = tags.artist || nameNoExt.split(' - ')[0] || 'Unknown Artist';
          const title = tags.title || nameNoExt.split(' - ')[1] || nameNoExt;
          
          // Search and download cover art
          const coverResult = await coverArtService.searchCoverArt(artist, title, tags.album);
          const coverUrl = typeof coverResult === 'string' ? coverResult : coverResult?.url;
          
          if (!coverUrl) {
            throw new Error('No se encontró portada');
          }

          const imageBuffer = await coverArtService.downloadCoverArt(coverUrl);
          if (!imageBuffer) {
            throw new Error('No se pudo descargar la portada');
          }

          // Add cover to ID3 tags
          const ok = NodeID3.update({
            image: {
              mime: detectImageMime(imageBuffer, coverUrl),
              type: { id: 3, name: 'front cover' },
              description: 'Cover',
              imageBuffer: imageBuffer
            }
          }, file);
          if (ok !== true) {
            throw new Error('No se pudo incrustar la portada');
          }
          
          completed++;
          processed++;
          filesProcessed.push({ name: basename, status: 'success' });
          
          if (progressCallback) {
            progressCallback({
              message: `🖼️ ${basename}`,
              percentage: Math.round((processed / mp3Files.length) * 100),
              current: processed,
              total: mp3Files.length,
              files: filesProcessed.slice(-10)
            });
          }
        } catch (error) {
          console.error(`[Bridge] Cover art error for ${file}:`, error.message);
          failed++;
          processed++;
          filesProcessed.push({ name: path.basename(file), status: 'error' });
          
          if (progressCallback) {
            progressCallback({
              message: `⚠️ ${path.basename(file)} (sin portada)`,
              percentage: Math.round((processed / mp3Files.length) * 100),
              current: processed,
              total: mp3Files.length,
              files: filesProcessed.slice(-10)
            });
          }
        }
      }

      return {
        success: completed > 0 || failed === 0,
        total: mp3Files.length,
        completed: completed,
        failed: failed,
        error: completed === 0 && failed > 0 ? 'No se encontraron portadas para los archivos' : undefined
      };
    } catch (error) {
      console.error('[Bridge] Add cover art error:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }

  /**
   * Add lyrics to MP3 files in a folder
   */
  async addLyrics(folderPath, progressCallback) {
    try {
      console.log(`[Bridge] Adding lyrics for: ${folderPath}`);
      const NodeID3 = require('node-id3');
      const { LyricsService } = require('../dist/services/lyrics');
      
      const mp3Files = findMp3Files(folderPath);
      
      if (mp3Files.length === 0) {
        return {
          success: false,
          error: 'No se encontraron archivos MP3 en la carpeta'
        };
      }

      if (progressCallback) {
        progressCallback({
          message: `🔍 Buscando letras para ${mp3Files.length} archivos...`,
          percentage: 0,
          current: 0,
          total: mp3Files.length,
          files: []
        });
      }

      const lyricsService = new LyricsService();
      let completed = 0;
      let failed = 0;
      let processed = 0;
      let filesProcessed = [];

      for (const file of mp3Files) {
        try {
          const basename = path.basename(file);
          const nameNoExt = path.basename(file, path.extname(file));
          
          // Read existing tags to get artist and title
          const tags = NodeID3.read(file) || {};
          const artist = tags.artist || nameNoExt.split(' - ')[0] || 'Unknown Artist';
          const title = tags.title || nameNoExt.split(' - ')[1] || nameNoExt;
          
          // Search for lyrics
          const lyricsResult = await lyricsService.searchLyrics(artist, title);
          const lyricsText = typeof lyricsResult === 'string' ? lyricsResult : lyricsResult?.lyrics;
          
          if (!lyricsText) {
            throw new Error('No se encontraron letras');
          }

          // Add lyrics to ID3 tags
          const ok = NodeID3.update({
            unsynchronisedLyrics: {
              language: 'eng',
              shortText: '',
              text: lyricsText
            }
          }, file);
          if (ok !== true) {
            throw new Error('No se pudieron incrustar las letras');
          }
          
          completed++;
          processed++;
          filesProcessed.push({ name: basename, status: 'success' });
          
          if (progressCallback) {
            progressCallback({
              message: `📝 ${basename}`,
              percentage: Math.round((processed / mp3Files.length) * 100),
              current: processed,
              total: mp3Files.length,
              files: filesProcessed.slice(-10)
            });
          }
        } catch (error) {
          console.error(`[Bridge] Lyrics error for ${file}:`, error.message);
          failed++;
          processed++;
          filesProcessed.push({ name: path.basename(file), status: 'error' });
          
          if (progressCallback) {
            progressCallback({
              message: `⚠️ ${path.basename(file)} (sin letras)`,
              percentage: Math.round((processed / mp3Files.length) * 100),
              current: processed,
              total: mp3Files.length,
              files: filesProcessed.slice(-10)
            });
          }
        }
      }

      return {
        success: completed > 0 || failed === 0,
        total: mp3Files.length,
        completed: completed,
        failed: failed,
        error: completed === 0 && failed > 0 ? 'No se encontraron letras para los archivos' : undefined
      };
    } catch (error) {
      console.error('[Bridge] Add lyrics error:', error);
      return {
        success: false,
        error: error.message
      };
    }
  }
}

module.exports = { DownloaderBridge };
