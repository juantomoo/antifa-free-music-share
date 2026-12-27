/**
 * YouTube Search Module - Works in Electron and Web browsers
 * Uses client-side search without requiring Python backend
 */

class YouTubeSearchClient {
  constructor() {
    this.searchCache = new Map();
    this.cacheExpiry = 3600000; // 1 hour
    this.lastError = null;
    this.lastCorsError = false;
    this.ytMusicParams = [
      'EgWKAQIIAWoMEA4QChADEAQQCRAF', // ytmusicapi 1.12.x songs filter
      'EgWKAQIIAWoKEAkQBRAKEAMQBA=='  // legacy songs filter fallback
    ];
  }

  /**
   * Detect browser environment (where CORS and forbidden headers apply)
   */
  isBrowser() {
    return typeof window !== 'undefined' && typeof document !== 'undefined';
  }

  /**
   * Generic HTTP request helper
   */
  async httpRequest({ url, method = 'GET', headers = {}, body = null, timeoutMs = 12000 }) {
    if (!url) {
      throw new Error('httpRequest requires a URL');
    }

    const fetchOptions = {
      method,
      headers: headers || {},
      signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(timeoutMs) : undefined
    };

    if (body !== null && body !== undefined) {
      fetchOptions.body = body;
    }

    return fetch(url, fetchOptions);
  }

  /**
   * Convenience GET helper
   */
  async httpGet(url, headers = {}) {
    return this.httpRequest({ url, method: 'GET', headers });
  }

  /**
   * Build safe headers (avoid browser-forbidden Origin/Referer/User-Agent headers)
   */
  buildInnerTubeHeaders(originUrl) {
    const headers = {
      'Content-Type': 'application/json; charset=UTF-8',
      'Accept': 'application/json'
    };
    if (!this.isBrowser()) {
      headers['User-Agent'] = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
      headers['Origin'] = originUrl;
      headers['Referer'] = `${originUrl}/`;
    }
    return headers;
  }

  /**
   * Search for tracks on YouTube Music / YouTube
   * @param {string} query - Search query
   * @param {number} limit - Max results to return
   * @returns {Promise<Array>} Array of track results
   */
  async searchTracks(query, limit = 15) {
    if (!query || query.trim().length === 0) {
      return [];
    }

    const safeLimit = Math.max(1, Math.min(50, parseInt(limit, 10) || 15));
    const cacheKey = `${query.toLowerCase().trim()}::${safeLimit}`;
    const cached = this.searchCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < this.cacheExpiry) {
      console.log('Returning cached results for:', query);
      return cached.results;
    }

    this.lastError = null;
    this.lastCorsError = false;
    const errors = [];

    try {
      console.log('Searching YouTube for:', query);

      const strategies = [
        { name: 'YouTube Music InnerTube', fn: () => this.searchWithYouTubeMusicAPI(query, safeLimit) },
        { name: 'YouTube Web InnerTube', fn: () => this.searchWithYouTubeWebAPI(query, safeLimit) },
        { name: 'Invidious', fn: () => this.searchWithInvidious(query, safeLimit) }
      ];

      for (const strategy of strategies) {
        try {
          const results = await strategy.fn();
          if (results && results.length > 0) {
            const sliced = results.slice(0, safeLimit);
            this.searchCache.set(cacheKey, {
              results: sliced,
              timestamp: Date.now()
            });
            return sliced;
          }
        } catch (error) {
          const msg = error?.message || String(error);
          errors.push(`${strategy.name}: ${msg}`);
          if (this.isBrowser() && (error?.name === 'TypeError' || /failed to fetch|cors|network/i.test(msg))) {
            this.lastCorsError = true;
          }
          console.warn(`${strategy.name} failed:`, msg);
        }
      }

      if (errors.length > 0) {
        this.lastError = errors.join(' | ');
      }
      console.error('All search strategies failed:', this.lastError);
      return [];
    } catch (error) {
      this.lastError = error?.message || String(error);
      console.error('Search error:', error);
      return [];
    }
  }

  /**
   * Parse formatted duration string ("3:45" or "1:02:10") into seconds
   */
  parseDurationToSeconds(durationText) {
    if (typeof durationText === 'number' && Number.isFinite(durationText)) {
      return durationText;
    }
    if (typeof durationText !== 'string') return 0;
    const match = durationText.trim().match(/^(?:(\d+):)?(\d+):(\d{2})$/);
    if (!match) return 0;
    const hours = match[1] ? parseInt(match[1], 10) : 0;
    const minutes = parseInt(match[2], 10);
    const seconds = parseInt(match[3], 10);
    return hours * 3600 + minutes * 60 + seconds;
  }

  /**
   * Search using YouTube Music InnerTube API directly (no HTML scrape or Python needed)
   */
  async searchWithYouTubeMusicAPI(query, limit = 15) {
    const url = 'https://music.youtube.com/youtubei/v1/search?prettyPrint=false';
    const headers = this.buildInnerTubeHeaders('https://music.youtube.com');

    let lastErr = null;
    for (const params of this.ytMusicParams) {
      try {
        const body = {
          context: {
            client: {
              clientName: 'WEB_REMIX',
              clientVersion: '1.20250201.01.00',
              hl: 'en',
              gl: 'US'
            }
          },
          query,
          params
        };

        const response = await this.httpRequest({
          url,
          method: 'POST',
          headers,
          body: JSON.stringify(body),
          timeoutMs: 12000
        });

        if (!response.ok) {
          throw new Error(`HTTP ${response.status}`);
        }

        const data = await response.json();
        const results = this.parseYouTubeMusicResults(data, limit);
        if (results.length > 0) {
          console.log(`Found ${results.length} results via YouTube Music API`);
          return results;
        }
      } catch (error) {
        lastErr = error;
      }
    }

    throw lastErr || new Error('YouTube Music API returned 0 results');
  }

  /**
   * Parse response from YouTube Music InnerTube search API into track objects
   */
  parseYouTubeMusicResults(data, limit = 20) {
    const results = [];
    if (!data) {
      return results;
    }

    const tabs = data?.contents?.tabbedSearchResultsRenderer?.tabs || [];
    const selectedTab = tabs.map(tab => tab?.tabRenderer).find(tab => tab && tab.selected) || tabs[0]?.tabRenderer;
    if (!selectedTab) {
      return results;
    }

    const sections = selectedTab?.content?.sectionListRenderer?.contents || [];

    const pushResult = (result) => {
      if (result && result.videoId && result.title) {
        results.push(result);
      }
    };

    for (const section of sections) {
      const card = section?.musicCardShelfRenderer;
      if (card) {
        const subtitleTexts = (card.subtitle?.runs || [])
          .map(run => run.text)
          .filter(text => text && text.trim() && text.trim() !== '•');
        const isSong = subtitleTexts.some(text => text.toLowerCase() === 'song');
        if (isSong) {
          const titleRun = card.title?.runs?.[0];
          const videoId = titleRun?.navigationEndpoint?.watchEndpoint?.videoId;
          const nonType = subtitleTexts.filter(text => text.toLowerCase() !== 'song');
          const durationText = nonType.find(text => /^\d+:\d{2}(?::\d{2})?$/.test(text.trim())) || '';
          const artist = nonType.find(text => text !== durationText) || 'Unknown Artist';
          const thumbnail = card.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails?.slice(-1)[0]?.url || '';
          pushResult({
            id: videoId,
            videoId,
            title: titleRun?.text || '',
            artist,
            album: 'Unknown Album',
            duration: this.parseDurationToSeconds(durationText),
            thumbnail,
            thumbnailUrl: thumbnail,
            url: videoId ? `https://music.youtube.com/watch?v=${videoId}` : undefined,
            source: 'youtube_music'
          });
        }
      }

      const shelf = section?.musicShelfRenderer;
      if (!shelf) {
        continue;
      }

      const shelfTitle = shelf?.title?.runs?.[0]?.text || '';
      const items = shelf?.contents || [];

      for (const item of items) {
        const renderer = item?.musicResponsiveListItemRenderer;
        if (!renderer) {
          continue;
        }

        const columns = renderer.flexColumns || [];
        const titleRuns = columns[0]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const title = titleRuns.map(run => run.text).join('').trim();
        if (!title) {
          continue;
        }

        const metadataRuns = columns[1]?.musicResponsiveListItemFlexColumnRenderer?.text?.runs || [];
        const metadataClean = metadataRuns
          .map(run => run.text?.trim())
          .filter(text => text && text !== '•');

        const shelfImpliesSongs = shelfTitle.toLowerCase().includes('song');
        const hasSongType = metadataClean.some(text => text.toLowerCase() === 'song');
        if (!hasSongType && !shelfImpliesSongs) {
          continue;
        }

        const filteredMeta = metadataClean.filter(text => text.toLowerCase() !== 'song');
        const durationIndex = filteredMeta.findIndex(text => /^\d+:\d{2}(?::\d{2})?$/.test(text));
        const durationText = durationIndex >= 0 ? filteredMeta[durationIndex] : '';
        const textParts = filteredMeta.filter((_, idx) => idx !== durationIndex);

        const artist = textParts[0] || 'Unknown Artist';
        const album = textParts.length >= 2 ? textParts[1] : 'Unknown Album';

        const videoId = renderer?.playlistItemData?.videoId
          || renderer?.navigationEndpoint?.watchEndpoint?.videoId
          || renderer?.overlay?.musicItemThumbnailOverlayRenderer?.content?.musicPlayButtonRenderer?.playNavigationEndpoint?.watchEndpoint?.videoId
          || titleRuns[0]?.navigationEndpoint?.watchEndpoint?.videoId;
        if (!videoId) {
          continue;
        }

        const thumbnails = renderer?.thumbnail?.musicThumbnailRenderer?.thumbnail?.thumbnails || [];
        const thumbnail = thumbnails.length ? thumbnails[thumbnails.length - 1].url : '';

        pushResult({
          id: videoId,
          videoId,
          title,
          artist,
          album,
          duration: this.parseDurationToSeconds(durationText),
          thumbnail,
          thumbnailUrl: thumbnail,
          url: `https://music.youtube.com/watch?v=${videoId}`,
          source: 'youtube_music'
        });
      }
    }

    const unique = new Map();
    for (const item of results) {
      if (!unique.has(item.videoId)) {
        unique.set(item.videoId, item);
      }
    }

    return Array.from(unique.values()).slice(0, limit);
  }

  /**
   * Search using YouTube Web InnerTube API directly (no HTML scrape or Python needed)
   */
  async searchWithYouTubeWebAPI(query, limit = 15) {
    const url = 'https://www.youtube.com/youtubei/v1/search?prettyPrint=false';
    const headers = this.buildInnerTubeHeaders('https://www.youtube.com');

    const body = {
      context: {
        client: {
          clientName: 'WEB',
          clientVersion: '2.20250201.00.00',
          hl: 'en',
          gl: 'US'
        }
      },
      query: `${query}`,
      params: 'EgIQAQ%3D%3D' // videos only
    };

    const response = await this.httpRequest({
      url,
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      timeoutMs: 12000
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();
    const sections = data?.contents?.twoColumnSearchResultsRenderer?.primaryContents
      ?.sectionListRenderer?.contents || [];

    const results = [];
    const seen = new Set();

    for (const section of sections) {
      const items = section?.itemSectionRenderer?.contents || [];
      for (const item of items) {
        const video = item?.videoRenderer;
        if (!video?.videoId || seen.has(video.videoId)) continue;

        const title = video.title?.runs?.map(r => r.text).join('').trim() || video.title?.simpleText || '';
        if (!title) continue;

        seen.add(video.videoId);
        const channel = video.ownerText?.runs?.[0]?.text || video.shortBylineText?.runs?.[0]?.text || 'Unknown Artist';
        const durationText = video.lengthText?.simpleText || '';
        const thumbnails = video.thumbnail?.thumbnails || [];
        const rawThumb = thumbnails.length ? thumbnails[thumbnails.length - 1].url : '';
        const thumbnail = rawThumb.startsWith('//') ? `https:${rawThumb}` : rawThumb;

        results.push({
          id: video.videoId,
          videoId: video.videoId,
          title,
          artist: channel.replace(/ - Topic$/i, ''),
          album: 'Unknown Album',
          duration: this.parseDurationToSeconds(durationText),
          thumbnail,
          thumbnailUrl: thumbnail,
          url: `https://www.youtube.com/watch?v=${video.videoId}`,
          source: 'youtube'
        });

        if (results.length >= limit) break;
      }
      if (results.length >= limit) break;
    }

    console.log(`Found ${results.length} results via YouTube Web API`);
    return results;
  }

  /**
   * Search using Invidious API (last-resort fallback)
   */
  async searchWithInvidious(query, limit = 15) {
    const invidiousInstances = [
      'https://invidious.materialio.us',
      'https://yewtu.be'
    ];

    const searchQuery = encodeURIComponent(query);

    for (const instance of invidiousInstances) {
      try {
        const url = `${instance}/api/v1/search?q=${searchQuery}&type=video`;
        console.log('Trying Invidious instance:', instance);

        const response = await this.httpRequest({ url, method: 'GET', timeoutMs: 8000 });
        if (!response.ok) {
          console.warn(`Instance ${instance} returned status ${response.status}`);
          continue;
        }

        const contentType = response.headers.get('content-type') || '';
        if (!contentType.includes('json')) {
          console.warn(`Instance ${instance} returned non-JSON (${contentType})`);
          continue;
        }

        const data = await response.json();
        if (!Array.isArray(data) || data.length === 0) {
          continue;
        }

        const results = data.slice(0, limit).map(video => {
          const thumbnail = video.videoThumbnails?.[0]?.url || `https://i.ytimg.com/vi/${video.videoId}/default.jpg`;
          return {
            id: video.videoId,
            videoId: video.videoId,
            title: video.title,
            artist: video.author || 'Unknown Artist',
            album: 'Unknown Album',
            duration: video.lengthSeconds || 0,
            thumbnail,
            thumbnailUrl: thumbnail,
            url: `https://www.youtube.com/watch?v=${video.videoId}`,
            source: 'invidious'
          };
        }).filter(item => item.videoId && item.title);

        if (results.length > 0) {
          console.log(`Found ${results.length} results from Invidious: ${instance}`);
          return results;
        }
      } catch (error) {
        console.warn(`Invidious instance ${instance} failed:`, error.message);
      }
    }

    throw new Error('All Invidious instances failed');
  }

  /**
   * Format duration from seconds to MM:SS or HH:MM:SS
   */
  formatDuration(seconds) {
    if (!seconds) return '';
    
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const secs = seconds % 60;
    
    if (hours > 0) {
      return `${hours}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${minutes}:${secs.toString().padStart(2, '0')}`;
  }

  /**
   * Clear the search cache
   */
  clearCache() {
    this.searchCache.clear();
  }
}

// Create singleton instance
const youtubeSearchClient = new YouTubeSearchClient();

// Export for use in Electron and Browser
if (typeof module !== 'undefined' && module.exports) {
  module.exports = youtubeSearchClient;
}

if (typeof window !== 'undefined') {
  window.youtubeSearchClient = youtubeSearchClient;
}
