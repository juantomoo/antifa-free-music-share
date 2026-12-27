#!/usr/bin/env python3
"""
YouTube Music Search using ytmusicapi
Returns proper YouTube Music results with complete metadata
"""

import json
import sys
from urllib.parse import urlparse, parse_qs
from ytmusicapi import YTMusic


def extract_playlist_id(raw_value: str) -> str:
    """Extract playlist id from either a URL or bare identifier."""
    if not raw_value:
        return ''

    if '://' in raw_value:
        parsed = urlparse(raw_value)
        query = parse_qs(parsed.query)
        if 'list' in query and query['list']:
            return query['list'][0]
        # Fallback for share URLs that embed the playlist id in the fragment
        if parsed.fragment and parsed.fragment.startswith('list='):
            return parsed.fragment.split('list=')[-1]

    return raw_value


def get_playlist(playlist_input: str, limit: int = 500):
    """
    Fetch playlist metadata and tracks from YouTube Music.

    Args:
        playlist_input: Playlist URL or raw playlist id.
        limit: Maximum tracks to request from the API.

    Returns:
        JSON serializable dict with playlist metadata and tracks.
    """
    playlist_id = extract_playlist_id(playlist_input)
    if not playlist_id:
        return {'error': 'Invalid playlist identifier'}

    try:
        ytmusic = YTMusic()
        playlist = ytmusic.get_playlist(playlist_id, limit=limit)

        tracks = []
        for item in playlist.get('tracks', []):
            video_id = item.get('videoId') or item.get('playlistVideoId')
            if not video_id:
                continue

            artists = item.get('artists') or []
            artist_name = artists[0].get('name', 'Unknown Artist') if artists and isinstance(artists[0], dict) else 'Unknown Artist'

            album_data = item.get('album') or {}
            album_name = album_data.get('name') if album_data else None

            duration_seconds = item.get('duration_seconds')
            if duration_seconds is None:
                # Fallback to parsing formatted duration string when seconds are missing
                duration_text = item.get('duration') or ''
                duration_seconds = 0
                if duration_text:
                    try:
                        parts = duration_text.split(':')
                        if len(parts) == 2:
                            duration_seconds = int(parts[0]) * 60 + int(parts[1])
                        elif len(parts) == 3:
                            duration_seconds = int(parts[0]) * 3600 + int(parts[1]) * 60 + int(parts[2])
                    except ValueError:
                        duration_seconds = 0

            thumbs = item.get('thumbnails') or []
            thumbnail_url = thumbs[-1].get('url') if thumbs else None

            tracks.append({
                'id': video_id,
                'videoId': video_id,
                'title': item.get('title', 'Unknown Title'),
                'artist': artist_name,
                'album': album_name,
                'duration': duration_seconds,
                'url': f'https://music.youtube.com/watch?v={video_id}',
                'thumbnailUrl': thumbnail_url,
                'likeStatus': item.get('likeStatus'),
                'isAvailable': item.get('isAvailable', True)
            })

        # Extract high quality playlist thumbnail
        playlist_thumbs = playlist.get('thumbnails') or []
        thumbnail_url = playlist_thumbs[-1].get('url') if playlist_thumbs else None

        return {
            'type': 'playlist',
            'id': playlist.get('id') or playlist_id,
            'title': playlist.get('title', 'Unknown Playlist'),
            'description': playlist.get('description'),
            'owner': playlist.get('author'),
            'url': f'https://music.youtube.com/playlist?list={playlist_id}',
            'thumbnailUrl': thumbnail_url,
            'totalTracks': playlist.get('trackCount') or len(tracks),
            'tracks': tracks
        }
    except Exception as err:  # pylint: disable=broad-except
        return {'error': str(err)}

def search_ytmusic(query, limit=10):
    """
    Search YouTube Music and return results with proper URLs
    
    Args:
        query: Search query string
        limit: Maximum number of results
        
    Returns:
        JSON array of tracks with videoId, title, artist, album, etc.
    """
    try:
        # Initialize YTMusic (no auth needed for search)
        ytmusic = YTMusic()
        
        # Search with filter="songs" to get music tracks (not videos)
        results = ytmusic.search(query, filter="songs", limit=limit)
        
        tracks = []
        for item in results:
            # Extract videoId (required for YouTube URL)
            video_id = item.get('videoId')
            if not video_id:
                continue
            
            # Extract artist(s)
            artists = item.get('artists', [])
            artist_name = artists[0].get('name', 'Unknown Artist') if artists and isinstance(artists[0], dict) else 'Unknown Artist'
            
            # Extract album
            album_data = item.get('album', {})
            album_name = album_data.get('name') if album_data else None
            
            # Extract duration (in seconds)
            duration_text = item.get('duration')
            duration_seconds = 0
            if duration_text:
                # Parse duration like "3:45" to seconds
                try:
                    parts = duration_text.split(':')
                    if len(parts) == 2:
                        duration_seconds = int(parts[0]) * 60 + int(parts[1])
                    elif len(parts) == 3:
                        duration_seconds = int(parts[0]) * 3600 + int(parts[1]) * 60 + int(parts[2])
                except ValueError:
                    duration_seconds = 0
            
            # Extract thumbnail
            thumbnails = item.get('thumbnails', [])
            thumbnail_url = thumbnails[-1]['url'] if thumbnails else None
            
            # Extract year from album if available
            year = album_data.get('year') if album_data else None
            
            track = {
                'id': video_id,
                'videoId': video_id,
                'title': item.get('title', 'Unknown Title'),
                'artist': artist_name,
                'album': album_name,
                'duration': duration_seconds,
                'url': f'https://music.youtube.com/watch?v={video_id}',
                'thumbnailUrl': thumbnail_url,
                'year': year,
                'resultType': item.get('resultType', 'song')
            }
            
            tracks.append(track)
        
        return tracks[:limit] if limit else tracks
        
    except Exception as e:
        # Return error as JSON
        return {'error': str(e)}

if __name__ == '__main__':
    args = sys.argv[1:]
    if not args:
        print(json.dumps({'error': 'No query provided'}))
        sys.exit(1)

    limit = None
    playlist_arg = None
    query_parts = []
    i = 0
    while i < len(args):
        if args[i] == '--limit' and i + 1 < len(args):
            try:
                parsed_limit = int(args[i + 1])
                if parsed_limit > 0:
                    limit = parsed_limit
            except ValueError:
                pass
            i += 2
        elif args[i] == '--playlist' and i + 1 < len(args):
            playlist_arg = args[i + 1]
            i += 2
        else:
            query_parts.append(args[i])
            i += 1

    if playlist_arg:
        results = get_playlist(playlist_arg, limit=limit or 500)
        print(json.dumps(results, ensure_ascii=False, indent=2))
    else:
        query = ' '.join(query_parts).strip()
        if not query:
            print(json.dumps({'error': 'No query provided'}))
            sys.exit(1)
        results = search_ytmusic(query, limit or 10)
        print(json.dumps(results, ensure_ascii=False, indent=2))
