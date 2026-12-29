export const mediaKey = /^media_\d+$/;

export const mediaMetadataPattern = /^media_(?:title|kind)_\d+$/;
export const mediaKindKey = (key: string) => key.replace('media_', 'media_kind_');
export const mediaTitleKey = (key: string) => key.replace('media_', 'media_title_');

export function personalityMedia(value: unknown) {
  if (typeof value !== 'string' || !URL.canParse(value)) return null;
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
  const host = url.hostname;
  const path = url.pathname.replace(/\/$/, '');
  const youtube = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(
    host,
  );
  const base = 'https://www.youtube-nocookie.com/embed/';
  if (youtube || host === 'youtu.be') {
    const list = url.searchParams.get('list');
    if (
      list &&
      (host === 'youtu.be' || path === '/playlist' || path === '/watch') &&
      /^[\w-]{10,100}$/.test(list)
    ) {
      return {
        provider: 'YouTube' as const,
        src: base + 'videoseries?list=' + list,
        video: false,
      };
    }
    const id =
      host === 'youtu.be' ? path.slice(1) : path === '/watch' ? url.searchParams.get('v') : null;
    if (id && /^[\w-]{11}$/.test(id)) {
      return { provider: 'YouTube' as const, src: base + id, video: true };
    }
  }
  const spotify = path.match(/^\/(?:intl-[a-z]+\/)?playlist\/([a-zA-Z0-9]{22})$/);
  if (host === 'open.spotify.com' && spotify) {
    return {
      provider: 'Spotify' as const,
      src: 'https://open.spotify.com/embed/playlist/' + spotify[1],
      video: false,
    };
  }
  if (host === 'music.apple.com' && /^\/[a-z]{2}\/playlist\/(?:[^/]+\/)?pl\.[\w-]+$/.test(path)) {
    return {
      provider: 'Apple Music' as const,
      src: 'https://embed.music.apple.com' + path,
      video: false,
    };
  }
  if (
    ['soundcloud.com', 'www.soundcloud.com'].includes(host) &&
    /^\/[\w-]+\/sets\/[\w-]+$/.test(path)
  ) {
    return {
      provider: 'SoundCloud' as const,
      src:
        'https://w.soundcloud.com/player/?url=' +
        encodeURIComponent('https://soundcloud.com' + path),
      video: false,
    };
  }
  return null;
}
