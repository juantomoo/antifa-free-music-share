import { Track, MetadataInfo } from '../types';
import { Logger } from './logger';

export class FileHelper {
  private static logger = Logger.getInstance();

  /**
   * Sanitize filename by removing invalid characters
   */
  static sanitizeFilename(filename: string): string {
    return filename
      .replace(/[<>:"/\\|?*]/g, '_')
      .replace(/\s+/g, ' ')
      .trim()
      .substring(0, 200); // Limit length
  }

  /**
   * Generate filename from track information
   */
  static generateFilename(track: Track, format: string = 'mp3'): string {
    const artist = this.sanitizeFilename(track.artist);
    const title = this.sanitizeFilename(track.title);
    const trackNum = track.trackNumber ? String(track.trackNumber).padStart(2, '0') + '. ' : '';
    
    return `${trackNum}${artist} - ${title}.${format}`;
  }

  /**
   * Generate playlist folder name
   */
  static generatePlaylistFolderName(playlistTitle: string): string {
    return this.sanitizeFilename(playlistTitle);
  }

  /**
   * Check if file exists
   */
  static async fileExists(filePath: string): Promise<boolean> {
    try {
      const fs = await import('fs');
      return fs.existsSync(filePath);
    } catch (error) {
      this.logger.error('Error checking file existence', error);
      return false;
    }
  }

  /**
   * Create directory if it doesn't exist
   */
  static async ensureDirectoryExists(dirPath: string): Promise<void> {
    try {
      const fs = await import('fs');
      
      if (!fs.existsSync(dirPath)) {
        fs.mkdirSync(dirPath, { recursive: true });
        this.logger.debug(`Created directory: ${dirPath}`);
      }
    } catch (error) {
      this.logger.error('Error creating directory', error);
      throw error;
    }
  }

  /**
   * Add metadata to audio file
   */
  static async addMetadata(filePath: string, metadata: MetadataInfo): Promise<boolean> {
    try {
      const NodeID3 = await import('node-id3');
      
      const tags = {
        title: metadata.title,
        artist: metadata.artist,
        album: metadata.album,
        year: metadata.year?.toString(),
        genre: metadata.genre?.join(', '),
        trackNumber: metadata.trackNumber?.toString(),
        ISRC: metadata.isrc,
        image: metadata.coverArt ? {
          mime: 'image/jpeg',
          type: { id: 3, name: 'front cover' },
          description: 'Cover Art',
          imageBuffer: metadata.coverArt
        } : undefined
      };

      const success = NodeID3.write(tags, filePath);
      if (success === true) {
        this.logger.debug(`Added metadata to: ${filePath}`);
        return true;
      }
      return false;
    } catch (error) {
      this.logger.error('Error adding metadata', error);
      return false;
    }
  }

  /**
   * Download and cache cover art
   */
  static async downloadCoverArt(url: string): Promise<Buffer | null> {
    try {
      const axios = await import('axios');
      
      const response = await axios.default.get(url, {
        responseType: 'arraybuffer',
        timeout: 10000
      });
      
      return Buffer.from(response.data);
    } catch (error) {
      this.logger.error('Error downloading cover art', error);
      return null;
    }
  }

  /**
   * Get full file path for download
   */
  static async getDownloadPath(
    baseDir: string,
    track: Track,
    format: string = 'mp3',
    createPlaylistFolder: boolean = false,
    playlistName?: string
  ): Promise<string> {
    const path = await import('path');
    
    let downloadDir = baseDir;
    
    if (createPlaylistFolder && playlistName) {
      const playlistDir = this.generatePlaylistFolderName(playlistName);
      downloadDir = path.join(baseDir, playlistDir);
    }
    
    await this.ensureDirectoryExists(downloadDir);
    
    const filename = this.generateFilename(track, format);
    return path.join(downloadDir, filename);
  }

  /**
   * Resolve an available Chrome/Chromium executable path
   */
  static getChromeExecutable(): string | undefined {
    const fs = require('fs');
    const systemChromePaths = [
      '/usr/bin/google-chrome',
      '/usr/bin/google-chrome-stable',
      '/usr/bin/chromium',
      '/usr/bin/chromium-browser'
    ];
    for (const p of systemChromePaths) {
      if (fs.existsSync(p)) {
        return p;
      }
    }
    try {
      const puppeteer = require('puppeteer');
      const p = puppeteer.executablePath();
      if (fs.existsSync(p)) return p;
    } catch {
      // ignore
    }
    return undefined;
  }

  /**
   * Resolve yt-dlp executable path, prioritizing local .venv (cross-platform)
   */
  static getYtDlpExecutable(): string {
    const fs = require('fs');
    const path = require('path');
    const os = require('os');
    const venvRoots = [
      path.join(__dirname, '../../.venv'),
      path.join(process.cwd(), '.venv'),
      process.env.VIRTUAL_ENV
    ].filter(Boolean);
    const candidates: string[] = [];
    for (const root of venvRoots) {
      candidates.push(
        path.join(root, 'bin', 'yt-dlp'),
        path.join(root, 'Scripts', 'yt-dlp.exe')
      );
    }
    const home = os.homedir();
    if (home) {
      candidates.push(
        path.join(home, '.local', 'bin', 'yt-dlp'),
        path.join(home, '.local', 'bin', 'yt-dlp.exe')
      );
    }
    for (const candidate of candidates) {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    }
    return 'yt-dlp';
  }

  /**
   * Resolve Python executable path, prioritizing local .venv (cross-platform)
   */
  static getPythonExecutable(): string {
    const fs = require('fs');
    const path = require('path');
    const venvRoots = [
      path.join(__dirname, '../../.venv'),
      path.join(process.cwd(), '.venv'),
      process.env.VIRTUAL_ENV
    ].filter(Boolean);
    for (const root of venvRoots) {
      for (const rel of [['bin', 'python3'], ['bin', 'python'], ['Scripts', 'python.exe']]) {
        const candidate = path.join(root, ...rel);
        if (fs.existsSync(candidate)) {
          return candidate;
        }
      }
    }
    return process.platform === 'win32' ? 'python' : 'python3';
  }

  /**
   * Resolve bundled ffmpeg-static binary path (handling Electron app.asar unpacking)
   */
  static getFfmpegExecutable(): string | undefined {
    const fs = require('fs');
    const path = require('path');
    try {
      const ffmpegStatic = require('ffmpeg-static');
      if (typeof ffmpegStatic !== 'string') return undefined;
      const unpacked = ffmpegStatic.replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`);
      if (fs.existsSync(unpacked)) return unpacked;
      if (fs.existsSync(ffmpegStatic)) return ffmpegStatic;
    } catch {
      // Fall back to system ffmpeg in PATH
    }
    return undefined;
  }
}

// Legacy functions for compatibility
export const saveFile = (filePath: string, data: Buffer): Promise<void> => {
  return new Promise((resolve, reject) => {
    import('fs').then(fs => {
      fs.writeFile(filePath, data, (err) => {
        if (err) {
          return reject(err);
        }
        resolve();
      });
    }).catch(reject);
  });
};

export const saveCoverArt = (coverArtPath: string, coverArtData: Buffer): Promise<void> => {
  return saveFile(coverArtPath, coverArtData);
};

export const createDirectoryIfNotExists = (dirPath: string): Promise<void> => {
  return FileHelper.ensureDirectoryExists(dirPath);
};

export const getFileName = (title: string, artist: string): string => {
  return FileHelper.generateFilename({ title, artist } as Track);
};