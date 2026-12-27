import { YouTubeDownloader } from '../downloaders/youtube';
import { SpotifyDownloader } from '../downloaders/spotify';
import { DeezerDownloader } from '../downloaders/deezer';
import { TidalDownloader } from '../downloaders/tidal';
import { Playlist, MusicSource } from '../types';

function resolveService(service: string): MusicSource {
    switch (service.toLowerCase()) {
        case 'youtube':
        case 'youtube_music':
        case 'ytmusic':
            return MusicSource.YOUTUBE_MUSIC;
        case 'spotify':
            return MusicSource.SPOTIFY;
        case 'deezer':
            return MusicSource.DEEZER;
        case 'tidal':
            return MusicSource.TIDAL;
        default:
            throw new Error(`Unsupported service: ${service}`);
    }
}

export async function fetchPlaylist(playlistIdentifier: string, service: string): Promise<Playlist | null> {
    const source = resolveService(service);
    let downloader: any;

    switch (source) {
        case MusicSource.YOUTUBE_MUSIC:
            downloader = new YouTubeDownloader();
            break;
        case MusicSource.SPOTIFY:
            downloader = new SpotifyDownloader();
            break;
        case MusicSource.DEEZER:
            downloader = new DeezerDownloader();
            break;
        case MusicSource.TIDAL:
            downloader = new TidalDownloader();
            break;
        default:
            throw new Error(`Playlist fetching not implemented for ${service}`);
    }

    if (!downloader || typeof downloader.getPlaylist !== 'function') {
        throw new Error(`Downloader for ${service} does not support playlists`);
    }

    console.log(`Fetching playlist ${playlistIdentifier} from ${service}`);
    return downloader.getPlaylist(playlistIdentifier);
}