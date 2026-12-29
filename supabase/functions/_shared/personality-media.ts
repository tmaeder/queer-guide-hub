// Shared provider allowlist and normalized media resource identity for the CMS,
// public player and discovery worker. Pure URL/metadata handling; no I/O.
export const mediaKey = /^media_\d+$/

export const mediaMetadataPattern = /^media_(?:title|kind)_\d+$/
export const mediaKindKey = (key: string) => key.replace('media_', 'media_kind_')
export const mediaTitleKey = (key: string) => key.replace('media_', 'media_title_')

export function personalityMedia(value: unknown) {
  if (typeof value !== 'string' || !URL.canParse(value)) return null
  const url = new URL(value)
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return null
  const host = url.hostname
  const path = url.pathname.replace(/\/$/, '')
  const youtube = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(
    host,
  )
  const base = 'https://www.youtube-nocookie.com/embed/'
  if (youtube || host === 'youtu.be') {
    const list = url.searchParams.get('list')
    if (
      list &&
      (host === 'youtu.be' || path === '/playlist' || path === '/watch') &&
      /^[\w-]{10,100}$/.test(list)
    ) {
      return {
        provider: 'YouTube' as const,
        src: base + 'videoseries?list=' + list,
        video: false,
      }
    }
    const id =
      host === 'youtu.be' ? path.slice(1) : path === '/watch' ? url.searchParams.get('v') : null
    if (id && /^[\w-]{11}$/.test(id)) {
      return { provider: 'YouTube' as const, src: base + id, video: true }
    }
  }
  const spotify = path.match(/^\/(?:intl-[a-z]+\/)?playlist\/([a-zA-Z0-9]{22})$/)
  if (host === 'open.spotify.com' && spotify) {
    return {
      provider: 'Spotify' as const,
      src: 'https://open.spotify.com/embed/playlist/' + spotify[1],
      video: false,
    }
  }
  if (host === 'music.apple.com' && /^\/[a-z]{2}\/playlist\/(?:[^/]+\/)?pl\.[\w-]+$/.test(path)) {
    return {
      provider: 'Apple Music' as const,
      src: 'https://embed.music.apple.com' + path,
      video: false,
    }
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
    }
  }
  return null
}

export function mediaIdentity(value: unknown): string | null {
  const media = personalityMedia(value)
  if (!media) return null
  // Apple Music playlist slugs and storefront locales may change without
  // changing the resource. Compare the immutable playlist identifier.
  if (media.provider === 'Apple Music') {
    return 'apple-playlist:' + new URL(media.src).pathname.split('/').at(-1)
  }
  return media.src
}

export function hasMediaIdentity(
  links: Record<string, unknown>,
  identity: string,
  exceptKey?: string,
): boolean {
  return Object.entries(links).some(([key, value]) =>
    key !== exceptKey && mediaKey.test(key) && mediaIdentity(value) === identity
  )
}

export function hasMarkedTrailer(links: Record<string, unknown>): boolean {
  return Object.entries(links).some(([key, value]) =>
    mediaKey.test(key) && links[mediaKindKey(key)] === 'trailer' &&
    personalityMedia(value)?.video === true
  )
}

export function mediaSlotOccupied(links: Record<string, unknown>, index: number): boolean {
  const key = 'media_' + index
  return [key, mediaTitleKey(key), mediaKindKey(key)].some((slot) => links[slot] !== undefined)
}

// Never carry title/kind-only records forward when the ordinary CMS changes
// a personality's links. Keep metadata on extant non-empty URLs even if an
// old URL requires manual correction; no silent rewrite of those records.
export function pruneOrphanMediaMetadata(links: Record<string, string>): Record<string, string> {
  const result = { ...links }
  for (const key of Object.keys(result)) {
    if (!mediaMetadataPattern.test(key)) continue
    const urlKey = key.replace(/^media_(?:title|kind)_/, 'media_')
    if (!result[urlKey]?.trim()) delete result[key]
  }
  return result
}

export function appendMediaUrl(
  links: Record<string, string>,
  url: string,
): Record<string, string> | null {
  const identity = mediaIdentity(url)
  if (!identity || hasMediaIdentity(links, identity)) return null
  const next = pruneOrphanMediaMetadata(links)
  let index = 1
  while (mediaSlotOccupied(next, index)) index++
  next['media_' + index] = url.trim()
  return next
}

export function replaceMediaUrl(
  links: Record<string, string>,
  key: string,
  url: string,
): Record<string, string> | null {
  const before = mediaIdentity(links[key])
  const after = mediaIdentity(url)
  if (after && before !== after && hasMediaIdentity(links, after, key)) return null
  const next = { ...links, [key]: url }
  if (!after || before !== after) {
    delete next[mediaTitleKey(key)]
    delete next[mediaKindKey(key)]
  }
  return pruneOrphanMediaMetadata(next)
}
