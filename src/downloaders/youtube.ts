import { Track, Playlist, MusicSource, DownloadResult, SearchResult } from '../types';
import { Logger } from '../utils/logger';
import { ConfigManager } from '../utils/config';
import { FileHelper } from '../utils/file-helper';
import axios from 'axios';
import * as path from 'path';
import * as fs from 'fs';
import { spawnSync } from 'child_process';
import ytdl from '@distube/ytdl-core';

export class YouTubeDownloader {
  private logger = Logger.getInstance();
  private config = ConfigManager.getInstance();
  private apiKey?: string;

  constructor(apiKey?: string) {
    this.apiKey = apiKey;
  }

  /**
   * Search for tracks on YouTube Music using ytmusicapi
   */
  async searchTracks(query: string, maxResults: number = 10): Promise<SearchResult> {
    this.logger.info(`Searching YouTube Music for: ${query}`);

    try {
      // Use Python ytmusicapi script for accurate YouTube Music results
      const jsonOutput = this.runYtMusicScript(['--limit', String(maxResults), query], 30000);

      const results = JSON.parse(jsonOutput);
      
      // Check for errors
      if (results.error) {
        this.logger.error(`YouTube Music search error: ${results.error}`);
        return { tracks: [], playlists: [], source: MusicSource.YOUTUBE_MUSIC };
      }

      const tracks: Track[] = [];
      
      // Process results (limited by maxResults)
      const limitedResults = Array.isArray(results) ? results.slice(0, maxResults) : [];
      
      for (const item of limitedResults) {
        if (!item.videoId) continue;

        tracks.push({
          id: item.videoId,
          title: item.title || 'Unknown Title',
          artist: item.artist || 'Unknown Artist',
          album: item.album || undefined,
          duration: item.duration || 0,
          url: item.url || `https://music.youtube.com/watch?v=${item.videoId}`,
          source: MusicSource.YOUTUBE_MUSIC,
          thumbnailUrl: item.thumbnailUrl || undefined,
          year: item.year || undefined
        });
      }

      this.logger.info(`Found ${tracks.length} YouTube Music tracks`);
      return { tracks, playlists: [], source: MusicSource.YOUTUBE_MUSIC };
      
    } catch (error) {
      this.logger.error('Error searching YouTube Music', error);
      return { tracks: [], playlists: [], source: MusicSource.YOUTUBE_MUSIC };
    }
  }

  /**
   * Download a track
   */
  async downloadTrack(track: Track, outputPath: string): Promise<DownloadResult> {
    this.logger.info(`Downloading: ${track.artist} - ${track.title}`);

    try {
      const downloadOptions = this.config.getConfig().downloadOptions;
      const clientOrder = this.config.getYtDlpClientOrder().filter(c => c !== 'web');
      const clients = [undefined, ...clientOrder];
      
      // Get best audio format based on quality setting
      const formatSelector = this.getFormatSelector(downloadOptions.quality);

      const audioQuality = this.getAudioQualityValue(downloadOptions.quality);
      const outputTemplate = this.toOutputTemplate(outputPath);
      const { spawn } = require('child_process');

      const attemptDownload = async (clientOverride?: string): Promise<void> => {
        const ffmpegBin = FileHelper.getFfmpegExecutable();
        const args = [
          ...this.config.buildYtDlpArgs(clientOverride),
          '-x',
          '--audio-format', downloadOptions.format,
          '--audio-quality', audioQuality,
          '--format', formatSelector,
          '--no-warnings',
          '-o', outputTemplate
        ];
        if (ffmpegBin) {
          args.push('--ffmpeg-location', ffmpegBin);
        }
        args.push('--', track.url);

        const downloadProcess = spawn(FileHelper.getYtDlpExecutable(), args, {
          stdio: ['pipe', 'pipe', 'pipe']
        });

        let errorOutput = '';

        downloadProcess.stderr.on('data', (data: Buffer) => {
          errorOutput += data.toString();
        });

        const downloadExitCode = await new Promise<number>((resolve) => {
          downloadProcess.on('close', (code: number) => resolve(code));
        });

        if (downloadExitCode !== 0) {
          throw new Error(`Download failed with code ${downloadExitCode}: ${errorOutput.trim()}`);
        }
      };

      let lastError: unknown;
      for (const client of clients) {
        try {
          await attemptDownload(client);
          lastError = undefined;
          break;
        } catch (error) {
          lastError = error;
          if (!this.isRetriableYtDlpError(error)) {
            break;
          }
        }
      }
      if (lastError) {
        // As a last non-invasive attempt, try allowing unplayable formats
        try {
          this.logger.warn('Attempting yt-dlp with --allow-unplayable-formats fallback');
          const { spawn } = require('child_process');
          const ffmpegBin = FileHelper.getFfmpegExecutable();
          const fallbackArgs = [
            ...this.config.buildYtDlpArgs(),
            '--allow-unplayable-formats',
            '--no-update',
            '-x',
            '--audio-format', downloadOptions.format,
            '--audio-quality', this.getAudioQualityValue(downloadOptions.quality),
            '--format', formatSelector,
            '-o', this.toOutputTemplate(outputPath)
          ];
          if (ffmpegBin) {
            fallbackArgs.push('--ffmpeg-location', ffmpegBin);
          }
          fallbackArgs.push('--', track.url);
          const fallbackProcess = spawn(FileHelper.getYtDlpExecutable(), fallbackArgs, { stdio: ['pipe', 'pipe', 'pipe'] });

          const fallbackExit = await new Promise<number>((resolve) => {
            fallbackProcess.on('close', (code: number) => resolve(code));
          });

          if (fallbackExit === 0) {
            lastError = undefined;
          }
        } catch (e) {
          // ignore and proceed to deeper fallback
        }
      }

      if (lastError) {
        // Try ytdl-core + ffmpeg fallback for signature/format issues or 403
        const msg = lastError instanceof Error ? lastError.message : String(lastError);
        if (msg.includes('Signature solving failed') || msg.includes('Requested format is not available') || msg.includes('HTTP Error 403')) {
          this.logger.warn(`Fallback: attempting ytdl-core + ffmpeg for ${track.title}`);
          try {
            await this.downloadWithYtdlCore(track.url, outputPath, downloadOptions.format);
            this.logger.success(`Downloaded via fallback: ${track.title}`);
            return {
              track,
              filePath: outputPath,
              success: true,
              source: track.source
            };
          } catch (fbErr) {
            this.logger.error(`Fallback failed: ${fbErr}`);
            throw lastError;
          }
        }

        throw lastError;
      }

      this.logger.success(`Downloaded: ${track.title}`);
      return {
        track,
        filePath: outputPath,
        success: true,
        source: track.source
      };
    } catch (error) {
      this.logger.error(`Error downloading ${track.title}`, error);
      return {
        track,
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
        source: track.source
      };
    }
  }

  private async downloadWithYtdlCore(url: string, outputPath: string, format: string): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        const ffmpegBin = FileHelper.getFfmpegExecutable() || 'ffmpeg';
        const codecArgs = format === 'flac'
          ? ['-acodec', 'flac']
          : format === 'm4a'
            ? ['-acodec', 'aac', '-b:a', '192k']
            : format === 'ogg'
              ? ['-acodec', 'libvorbis', '-b:a', '192k']
              : format === 'wav'
                ? ['-acodec', 'pcm_s16le']
                : ['-acodec', 'libmp3lame', '-b:a', '192k'];

        const ffmpeg = require('child_process').spawn(ffmpegBin, [
          '-y',
          '-i', 'pipe:0',
          '-vn',
          ...codecArgs,
          outputPath
        ], { stdio: ['pipe', 'inherit', 'inherit'] });

        const stream = ytdl(url, { quality: 'highestaudio' });
        stream.on('error', (err: any) => {
          ffmpeg.kill();
          reject(err);
        });

        ffmpeg.on('close', (code: number) => {
          if (code === 0) resolve();
          else reject(new Error(`ffmpeg exited with code ${code}`));
        });

        stream.pipe(ffmpeg.stdin);
      } catch (error) {
        reject(error);
      }
    });
  }

  /**
   * Get playlist information (simplified)
   */
  async getPlaylist(playlistUrl: string): Promise<Playlist | null> {
    this.logger.info(`Fetching playlist: ${playlistUrl}`);

    try {
      const jsonOutput = this.runYtMusicScript(['--playlist', playlistUrl], 60000);
      const playlistData = JSON.parse(jsonOutput);

      if (playlistData.error) {
        throw new Error(playlistData.error);
      }

      const tracks: Track[] = Array.isArray(playlistData.tracks)
        ? playlistData.tracks.map((item: any) => ({
            id: item.videoId || item.id,
            title: item.title || 'Unknown Title',
            artist: item.artist || 'Unknown Artist',
            album: item.album || undefined,
            duration: typeof item.duration === 'number' ? item.duration : undefined,
            url: item.url || `https://music.youtube.com/watch?v=${item.videoId || item.id}`,
            source: MusicSource.YOUTUBE_MUSIC,
            thumbnailUrl: item.thumbnailUrl || undefined
          }))
        : [];

      return {
        id: playlistData.id || playlistUrl,
        title: playlistData.title || 'YouTube Music Playlist',
        description: playlistData.description || undefined,
        tracks,
        source: MusicSource.YOUTUBE_MUSIC,
        url: playlistData.url || playlistUrl,
        thumbnailUrl: playlistData.thumbnailUrl || undefined,
        owner: playlistData.owner || undefined,
        totalTracks: playlistData.totalTracks || tracks.length
      };
    } catch (error) {
      this.logger.error('Error fetching playlist', error);
      return null;
    }
  }

  /**
   * Get format selector based on quality
   */
  private getFormatSelector(quality: string): string {
    switch (quality) {
      case '96k':
        return 'bestaudio[abr<=96]/ba/b';
      case '192k':
        return 'bestaudio[abr<=192]/ba/b';
      case '320k':
        return 'bestaudio[abr<=320]/ba/b';
      case 'flac':
        return 'bestaudio/best';
      default:
        return 'bestaudio/best';
    }
  }

  private getAudioQualityValue(quality: string): string {
    switch (quality) {
      case '96k':
        return '96K';
      case '192k':
        return '192K';
      case '320k':
        return '320K';
      case 'flac':
        return '0';
      default:
        return '0';
    }
  }

  private toOutputTemplate(outputPath: string): string {
    if (outputPath.includes('%(ext)s')) {
      return outputPath;
    }

    if (outputPath.includes('.')) {
      return outputPath.replace(/\.[^/.]+$/, '.%(ext)s');
    }

    return `${outputPath}.%(ext)s`;
  }

  private isRetriableYtDlpError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : String(error);
    return message.includes('HTTP Error 403') || 
           message.includes('unable to download video data') ||
           message.includes('Requested format is not available') ||
           message.includes('Sign in to confirm');
  }

  /**
   * Check if URL is a YouTube Music playlist
   */
  static isPlaylistUrl(url: string): boolean {
    return /(?:youtube\.com\/playlist|music\.youtube\.com\/playlist|youtube\.com\/watch.*list=)/i.test(url);
  }

  /**
   * Check if URL is a YouTube Music track
   */
  static isTrackUrl(url: string): boolean {
    return /(?:youtube\.com\/watch|music\.youtube\.com\/watch|youtu\.be\/)/i.test(url);
  }

  // Legacy methods for compatibility
  async downloadAudio(videoId: string, outputPath: string): Promise<void> {
    const track: Track = {
      id: videoId,
      title: 'Unknown',
      artist: 'Unknown',
      url: `https://www.youtube.com/watch?v=${videoId}`,
      source: MusicSource.YOUTUBE
    };
    
    await this.downloadTrack(track, outputPath);
  }

  async fetchMetadata(videoId: string): Promise<any> {
    if (!this.apiKey) {
      throw new Error('YouTube API key not provided');
    }

    try {
      const response = await axios.get(`https://www.googleapis.com/youtube/v3/videos`, {
        params: {
          id: videoId,
          key: this.apiKey,
          part: 'snippet'
        }
      });
      
      const data = response.data;
      if (data.items && data.items.length > 0) {
        const { title, channelTitle, thumbnails } = data.items[0].snippet;
        return {
          title,
          artist: channelTitle,
          coverArt: thumbnails?.high?.url
        };
      } else {
        throw new Error('No metadata found for this video.');
      }
    } catch (error) {
      this.logger.error('Error fetching metadata:', error);
      throw error;
    }
  }

  private getYtMusicScriptPath(): string {
    return path.join(__dirname, '../../ytmusic_search.py');
  }

  private getPythonExecutable(): string {
    return FileHelper.getPythonExecutable();
  }

  private runYtMusicScript(args: string[], timeout: number): string {
    const scriptPath = this.getYtMusicScriptPath();
    const pythonExe = this.getPythonExecutable();
    const result = spawnSync(pythonExe, [scriptPath, ...args], {
      encoding: 'utf8',
      maxBuffer: 50 * 1024 * 1024,
      timeout
    });

    if (result.error) {
      throw result.error;
    }

    if (typeof result.status === 'number' && result.status !== 0) {
      const stderr = (result.stderr || '').trim();
      throw new Error(stderr || 'ytmusic_search.py exited with an error');
    }

    return (result.stdout || '').trim();
  }
}

export default YouTubeDownloader;