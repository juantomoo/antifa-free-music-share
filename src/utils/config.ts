import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'fs';
import { join } from 'path';
import { config as dotenvConfig } from 'dotenv';
import { AppConfig, MusicSource, AudioQuality, AudioFormat, LogLevel } from '../types';

// Load environment variables
dotenvConfig();

export class ConfigManager {
  private static instance: ConfigManager;
  private config: AppConfig;
  private configPath: string;

  private constructor() {
    this.configPath = join(process.cwd(), 'config', 'default.json');
    this.loadConfig();
  }

  static getInstance(): ConfigManager {
    if (!ConfigManager.instance) {
      ConfigManager.instance = new ConfigManager();
    }
    return ConfigManager.instance;
  }

  private loadConfig(): void {
    try {
      if (!existsSync(this.configPath)) {
        this.createDefaultConfig();
      }
      
      const configData = JSON.parse(readFileSync(this.configPath, 'utf8'));
      this.config = this.validateConfig(configData);
    } catch (error) {
      console.error('Error loading config:', error);
      this.config = this.getDefaultConfig();
    }
  }

  private validateConfig(config: any): AppConfig {
    // Validate and merge with default config (preserving .env credentials over empty JSON strings)
    const defaultConfig = this.getDefaultConfig();
    const rawCreds = config.apiCredentials || {};
    const mergeProvider = <T extends Record<string, any>>(def: T, override?: Partial<T>): T => {
      const merged: Record<string, any> = { ...def };
      if (override) {
        for (const [key, value] of Object.entries(override)) {
          if (value !== '' && value !== undefined && value !== null) {
            merged[key] = value;
          }
        }
      }
      return merged as T;
    };
    
    return {
      downloadOptions: {
        ...defaultConfig.downloadOptions,
        ...config.downloadOptions
      },
      apiCredentials: {
        spotify: mergeProvider(defaultConfig.apiCredentials.spotify!, rawCreds.spotify),
        deezer: mergeProvider(defaultConfig.apiCredentials.deezer!, rawCreds.deezer),
        tidal: mergeProvider(defaultConfig.apiCredentials.tidal!, rawCreds.tidal),
        youtube: mergeProvider(defaultConfig.apiCredentials.youtube!, rawCreds.youtube)
      },
      scrapingOptions: {
        ...defaultConfig.scrapingOptions,
        ...config.scrapingOptions
      },
      ytdlpOptions: {
        ...defaultConfig.ytdlpOptions,
        ...config.ytdlpOptions
      },
      sources: config.sources || defaultConfig.sources,
      fallbackToScraping: config.fallbackToScraping ?? defaultConfig.fallbackToScraping,
      maxSearchResults: config.maxSearchResults || defaultConfig.maxSearchResults,
      searchTimeout: config.searchTimeout || defaultConfig.searchTimeout
    };
  }

  private getDefaultConfig(): AppConfig {
    return {
      downloadOptions: {
        outputDir: process.env.DOWNLOAD_DIR || './downloads',
        quality: (process.env.AUDIO_QUALITY as AudioQuality) || AudioQuality.HIGH,
        format: (process.env.AUDIO_FORMAT as AudioFormat) || AudioFormat.MP3,
        addMetadata: true,
        addCoverArt: true,
        createPlaylistFolder: true,
        skipExisting: true,
        maxConcurrent: parseInt(process.env.MAX_CONCURRENT_DOWNLOADS || '5')
      },
      apiCredentials: {
        spotify: {
          clientId: process.env.SPOTIFY_CLIENT_ID || '',
          clientSecret: process.env.SPOTIFY_CLIENT_SECRET || ''
        },
        deezer: {
          appId: '',
          secret: ''
        },
        tidal: {
          token: '',
          countryCode: 'US'
        },
        youtube: {
          apiKey: ''
        }
      },
      scrapingOptions: {
        timeout: 30000,
        retries: 3,
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        headless: true,
        delay: 1000
      },
      ytdlpOptions: {
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        extractorArgs: [],
        clientOrder: ['ios', 'android'],
        minSleepInterval: 0.5,
        sleepRequests: 0.5,
        maxSleepInterval: 1.5,
        retries: 3,
        fragmentRetries: 3,
        concurrentFragments: 4,
        bufferSize: '16K',
        httpChunkSize: '10M',
        forceIpv4: false
      },
      sources: [
        MusicSource.YOUTUBE_MUSIC,
        MusicSource.YOUTUBE,
        MusicSource.SPOTIFY,
        MusicSource.DEEZER,
        MusicSource.TIDAL
      ],
      fallbackToScraping: true,
      maxSearchResults: 10,
      searchTimeout: 15000
    };
  }

  private createDefaultConfig(): void {
    const configDir = join(process.cwd(), 'config');
    if (!existsSync(configDir)) {
      mkdirSync(configDir, { recursive: true });
    }
    
    const defaultConfig = this.getDefaultConfig();
    writeFileSync(this.configPath, JSON.stringify(defaultConfig, null, 2));
  }

  getConfig(): AppConfig {
    return { ...this.config };
  }

  updateConfig(updates: Partial<AppConfig>): void {
    this.config = { ...this.config, ...updates };
    this.saveConfig();
  }

  private saveConfig(): void {
    try {
      writeFileSync(this.configPath, JSON.stringify(this.config, null, 2));
    } catch (error) {
      console.error('Error saving config:', error);
    }
  }

  // Convenience methods
  getDownloadDir(): string {
    return this.config.downloadOptions.outputDir;
  }

  getApiCredentials() {
    return this.config.apiCredentials;
  }

  getScrapingOptions() {
    return this.config.scrapingOptions;
  }

  getYtDlpOptions() {
    return this.config.ytdlpOptions;
  }

  getYtDlpClientOrder(): string[] {
    return this.config.ytdlpOptions.clientOrder || [];
  }

  buildYtDlpArgs(clientOverride?: string): string[] {
    const options = this.config.ytdlpOptions;
    const args: string[] = [];

    if (options.userAgent) {
      args.push('--user-agent', options.userAgent);
    }

    const extractorArgs = this.buildExtractorArgs(clientOverride);
    if (extractorArgs) {
      args.push('--extractor-args', extractorArgs);
    }

    if (typeof options.sleepRequests === 'number') {
      args.push('--sleep-requests', String(options.sleepRequests));
    }

    if (typeof options.minSleepInterval === 'number') {
      args.push('--min-sleep-interval', String(options.minSleepInterval));
    }

    if (typeof options.maxSleepInterval === 'number') {
      args.push('--max-sleep-interval', String(options.maxSleepInterval));
    }

    if (typeof options.retries === 'number') {
      args.push('--retries', String(options.retries));
    }

    if (typeof options.fragmentRetries === 'number') {
      args.push('--fragment-retries', String(options.fragmentRetries));
    }

    if (typeof options.concurrentFragments === 'number') {
      args.push('--concurrent-fragments', String(options.concurrentFragments));
    }

    if (options.bufferSize) {
      args.push('--buffer-size', options.bufferSize);
    }

    if (options.httpChunkSize) {
      args.push('--http-chunk-size', options.httpChunkSize);
    }

    if (options.forceIpv4) {
      args.push('--force-ipv4');
    }

    return args;
  }

  private buildExtractorArgs(clientOverride?: string): string | null {
    const options = this.config.ytdlpOptions;
    const extractorArgs = Array.isArray(options.extractorArgs) ? [...options.extractorArgs] : [];

    if (clientOverride) {
      const filtered = extractorArgs.filter((entry) => !entry.startsWith('youtube:player_client='));
      filtered.unshift(`youtube:player_client=${clientOverride}`);
      return filtered.join(';');
    }

    if (extractorArgs.length === 0) {
      return null;
    }

    return extractorArgs.join(';');
  }

  getSources(): MusicSource[] {
    return this.config.sources;
  }

  shouldFallbackToScraping(): boolean {
    return this.config.fallbackToScraping;
  }

  setApiCredential(service: keyof AppConfig['apiCredentials'], credentials: any): void {
    if (this.config.apiCredentials[service]) {
      this.config.apiCredentials[service] = { ...this.config.apiCredentials[service], ...credentials };
      this.saveConfig();
    }
  }
}