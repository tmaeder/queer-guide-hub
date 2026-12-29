// Only resolve provider IDs attached to the matched Wikidata person or band.
// No provider search by a person's name, and no media downloads.
import {
  hasMarkedTrailer,
  mediaIdentity,
  mediaKey,
  mediaKindKey,
  mediaSlotOccupied,
  mediaTitleKey,
  personalityMedia,
} from '../_shared/personality-media.ts'

type Read = (url: string) => Promise<string>
type Artist = { name: string; apple?: string; spotify?: string; youtube?: string; soundcloud?: string }
type Film = { title: string; year: number; rank: number; imdb?: string }
export type PickedMedia = { title: string; url: string; kind: 'music' | 'trailer' }
export type Profile = { name: string; wikidata_qid: string; social_links: Record<string, unknown> | null }
const norm = (s: string) => s.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
const same = (a: string, b: string) => !!norm(a) && norm(a) === norm(b)

async function query(statement: string, read: Read) {
  const result = JSON.parse(
    await read('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(statement)),
  )
  return (result.results.bindings as Record<string, { value: string }>[]).map((row) =>
    Object.fromEntries(
      Object.entries(row).map((
        [key, field],
      ) => [key, field.value.replace('http://www.wikidata.org/entity/', '')]),
    )
  )
}

export async function credits(p: Profile, read: Read) {
  const qid = p.wikidata_qid
  if (!/^Q[1-9]\d*$/.test(qid)) throw new Error('Invalid Wikidata identifier')
  const providers = `?artist rdfs:label ?name . FILTER(lang(?name) IN ("en","mul"))
      OPTIONAL { ?artist wdt:P2850 ?apple }
      OPTIONAL { ?artist wdt:P1902 ?spotify }
      OPTIONAL { ?artist wdt:P2397 ?youtube }
      OPTIONAL { ?artist wdt:P3040 ?soundcloud }`
  const person = await query(
    `SELECT * WHERE { VALUES ?artist {wd:${qid}} ?artist wdt:P31 wd:Q5; wdt:P106 ?role . ${providers} }`,
    read,
  )
  const artists = new Map<string, Artist>(), films = new Map<string, Film>()
  const empty = { artists: [], films: [] }
  if (!person.length) return empty
  // Stage names must be recorded on this exact human's Wikidata item.
  if (!person.some((r) => same(r.name, p.name))) {
    const aliases = await query(
      `SELECT DISTINCT ?alias WHERE { wd:${qid} (skos:altLabel|wdt:P742|rdfs:label) ?alias .
        FILTER(lang(?alias) IN ("en","mul","fr","es","de","it","pt","")) }`,
      read,
    )
    if (!aliases.some((r) => r.alias && same(r.alias, p.name))) return empty
  }
  const musicRoles = new Set([
    'Q177220',
    'Q639669',
    'Q753110',
    'Q183945',
    'Q36834',
    'Q488205',
    'Q130857',
    'Q2252262',
    'Q486748',
    'Q855091',
    'Q158852',
    'Q2865819', // opera singer
    'Q3922505', // DJ producer
    'Q55960555', // recording artist
    'Q1259917', // violinist
    'Q386854', // drummer
    'Q1278335', // instrumentalist
  ])
  const bands = await query(
    `SELECT DISTINCT ?artist ?name ?apple ?spotify ?youtube ?soundcloud WHERE {
    VALUES ?a {wd:${qid}} { ?a wdt:P463 ?artist } UNION { ?artist wdt:P527 ?a }
    ?artist wdt:P31 ?bandType . VALUES ?bandType {wd:Q215380 wd:Q9212979 wd:Q109288825 wd:Q2088357 wd:Q5741069 wd:Q42998}
    ${providers} } LIMIT 24`,
    read,
  )
  for (const row of [...person.filter((r) => musicRoles.has(r.role)), ...bands]) {
    const artist: Artist = artists.get(row.artist) ?? { name: row.name.replace(/ʿ/g, "'") }
    for (const key of ['apple', 'spotify', 'youtube', 'soundcloud'] as const) {
      if (row[key] && /^[a-zA-Z0-9_-]{2,80}$/.test(row[key])) artist[key] ??= row[key]
    }
    if (Object.keys(artist).length > 1) artists.set(row.artist, artist)
  }
  // Cast records can conflate namesakes. For non-actors require a second
  // relationship to this film, such as its director or documentary subject.
  const actor = person.some(({ role }) => ['Q33999', 'Q10800557', 'Q10798782', 'Q2405480'].includes(role))
  const cast = await query(
    `SELECT DISTINCT ?film ?title ?year ?rank ?imdb WHERE {
    VALUES ?a {wd:${qid}} ?film wdt:P161 ?a; wdt:P31 wd:Q11424; wdt:P577 ?date; wikibase:sitelinks ?rank; rdfs:label ?title .
    OPTIONAL { ?film wdt:P345 ?imdb }
    ${actor ? '' : '?film (wdt:P57|wdt:P921|wdt:P58) ?a .'}
    FILTER(lang(?title)="en" && ?rank>=1 && YEAR(?date)>=1930 && YEAR(?date)<=YEAR(NOW()))
    BIND(YEAR(?date) AS ?year) } LIMIT 500`,
    read,
  )
  for (const { film, title, year, rank, imdb } of cast) {
    if (film && year && title && Number(year) < (films.get(film)?.year ?? Infinity)) {
      films.set(film, { title, year: Number(year), rank: Number(rank), ...(imdb ? { imdb } : {}) })
    }
  }
  return {
    artists: [...artists.values()].slice(0, 6),
    films: [...films.values()].sort((a, b) => b.rank - a.rank).slice(0, 5),
  }
}
async function metadata(host: string, url: string, read: Read) {
  return JSON.parse(await read(`https://${host}/oembed?format=json&url=${encodeURIComponent(url)}`)) as {
    title: string
    author_name: string
    author_url?: string
  }
}

// A display name (including a verified badge) is not a channel identifier.
// Only accept a handle when YouTube supplies it alongside the immutable ID.
const youtubeChannelId = /^UC[\w-]{22}$/
function sameYoutubeChannel(authorUrl: unknown, expected: string, handlePath?: string): boolean {
  if (!youtubeChannelId.test(expected) || typeof authorUrl !== 'string') return false
  const absolute = authorUrl.startsWith('/@') ? 'https://www.youtube.com' + authorUrl : authorUrl
  if (!URL.canParse(absolute)) return false
  const url = new URL(absolute)
  return url.protocol === 'https:' && !url.username && !url.password && !url.port &&
    ['youtube.com', 'www.youtube.com'].includes(url.hostname) && !url.search && !url.hash &&
    (url.pathname.replace(/\/$/, '') === '/channel/' + expected ||
      (handlePath?.startsWith('/@') === true && url.pathname === handlePath))
}

function youtubeData(html: string) {
  const marker = 'var ytInitialData = '
  const start = html.indexOf(marker)
  if (start < 0) throw new Error('YouTube metadata unavailable')
  return JSON.parse(html.slice(start + marker.length, html.indexOf(';</script>', start))) as {
    contents: unknown
    metadata?: { channelMetadataRenderer?: { externalId?: string; vanityChannelUrl?: string } }
  }
}
function* youtubeItems(
  tree: ReturnType<typeof youtubeData>,
  key: string,
): Generator<Record<string, unknown>> {
  function* walk(node: unknown): Generator<Record<string, unknown>> {
    if (!node || typeof node !== 'object') return
    for (const [k, v] of Object.entries(node)) {
      if (k === key) yield v
      else yield* walk(v)
    }
  }
  yield* walk(tree.contents)
}

export async function playlist(
  a: Artist,
  provider: Exclude<keyof Artist, 'name'>,
  read: Read,
): Promise<PickedMedia | null> {
  const id = a[provider]
  if (!id) return null
  if (provider === 'apple') {
    const html = await read('https://music.apple.com/us/artist/' + id)
    for (const link of html.matchAll(/https:\/\/music\.apple\.com\/us\/playlist\/([\w%-]+)\/pl\.[\w-]+/g)) {
      if (same(decodeURIComponent(link[1]), a.name + ' Essentials')) {
        return { kind: 'music', url: link[0], title: a.name + ' Essentials' }
      }
    }
  } else if (provider === 'spotify') {
    const html = await read('https://open.spotify.com/artist/' + id)
    for (
      const match of html.matchAll(
        /href="(?:https:\/\/open\.spotify\.com)?\/playlist\/(37i9dQZF[\da-zA-Z]{14})"[^>]*>([\s\S]*?)<\/a>/g,
      )
    ) {
      if (!match[2].includes('This Is ')) continue
      const url = 'https://open.spotify.com/playlist/' + match[1]
      const { title } = await metadata('open.spotify.com', url, read)
      if (same(title, 'This Is ' + a.name)) return { kind: 'music', url, title }
      break
    }
  } else if (provider === 'soundcloud') {
    const html = await read('https://soundcloud.com/' + id + '/sets')
    if (!html.includes('"verified":true')) return null
    for (const link of html.matchAll(/href="\/([\w-]+)\/sets\/([\w-]+)"/g)) {
      if (link[1] !== id) continue
      const url = 'https://soundcloud.com/' + id + '/sets/' + link[2]
      const { author_name, title } = await metadata('soundcloud.com', url, read)
      if (
        same(author_name, a.name) &&
        !/(?:favo[u]?rites|picks|podcast|interview|selected by|inspiration)/i.test(title)
      ) return { kind: 'music', url, title }
      break
    }
  } else {
    if (!youtubeChannelId.test(id)) return null
    const html = await read('https://www.youtube.com/channel/' + id + '/playlists')
    const tree = youtubeData(html)
    const channel = tree.metadata?.channelMetadataRenderer
    if (channel?.externalId && channel.externalId !== id) return null
    const handle = channel?.externalId === id
      ? channel.vanityChannelUrl?.match(/^https?:\/\/(?:www\.)?youtube\.com(\/@[^/?#]+)$/)?.[1]
      : undefined
    const musicTitle = (title: string) =>
      /music videos|official videos|lyrics? vid[eé]os|official audio|discography|^my music$|^original songs$|^live sessions$|^videoclipes$|clips? officiels?|^videoclips oficiales$/i
        .test(title) ||
      [a.name + ' Music', a.name + ' The Best Of', 'Best Of ' + a.name].some((label) => same(title, label))
    for (const item of youtubeItems(tree, 'lockupViewModel')) {
      const key = String(item.contentId)
      const info = item.metadata as { lockupMetadataViewModel?: { title?: { content?: string } } }
      const label = typeof info === 'string' ? info : info?.lockupMetadataViewModel?.title?.content
      if (!/^PL[\w-]{32}$/.test(key) || !label || !musicTitle(label)) continue
      const url = 'https://www.youtube.com/playlist?list=' + key
      const { author_name, author_url, title } = await metadata('www.youtube.com', url, read)
      const owner = ['', ' Official', ' Music', ' VEVO'].some((suffix) =>
        same(author_name, a.name + suffix)
      )
      if (owner && sameYoutubeChannel(author_url, id, handle) && same(title, label) && musicTitle(title)) {
        return {
          kind: 'music',
          url,
          title: norm(title).includes(norm(a.name)) ? title : a.name + ' · ' + title,
        }
      }
      break
    }
  }
  return null
}

const distributors = new Set([
  'Warner Bros.',
  'Warner Bros. Pictures',
  'Sony Pictures Entertainment',
  'Universal Pictures',
  'Netflix',
  'Prime Video',
  'A24',
  'NEON',
  'SearchlightPictures',
  'Focus Features',
  'Paramount Pictures',
  'Amazon MGM Studios',
  'Lionsgate Movies',
  'Disney',
  'Walt Disney Studios',
  'Pixar',
  'Marvel Entertainment',
  '20th Century Studios',
  'Hulu',
  'Rotten Tomatoes Trailers',
  'Rotten Tomatoes Classic Trailers',
  'Rotten Tomatoes Indie',
  'Peacock',
  'HBO Max',
  'BFI',
  'TIFF',
  'Shudder',
  'STUDIOCANAL',
  'Greenwich Entertainment',
  'Kino Lorber',
  'Film Movement',
  'MUBI',
  'Magnolia Pictures & Magnet Releasing',
  'Sony Pictures Classics',
  'IFC Films',
  'The Criterion Collection',
  'CRITERION',
  'Madman Films',
  'Dogwoof',
  'Paramount Movies',
  'StudioCanal UK',
  'StudiocanalUK',
])

function matchesTrailer(title: string, film: Film) {
  if (!title || /series|season|concept|reaction|parody/i.test(title)) return false
  const match = title.match(
    /^(.+?)\s+(?:[|:–—-]\s*)?(?:\(((?:19|20)\d{2})\)|((?:19|20)\d{2}))\s*(?:[|:–—-]\s*)?(?:official\s+|teaser\s+|main\s+|final\s+|international\s+|theatrical\s+|us\s+|uk\s+)*trailer(?:\s+#\d+)?\s*$/i,
  )
  return !!match && same(match[1], film.title) && Number(match[2] ?? match[3]) === film.year
}

async function searchTrailer(film: Film, read: Read, videoId?: string): Promise<PickedMedia | null> {
  const query = videoId ?? (film.title + ' ' + film.year + ' official trailer')
  const tree = youtubeData(
    await read('https://www.youtube.com/results?search_query=' + encodeURIComponent(query)),
  )
  if (!tree.contents) throw new Error('Missing YouTube results')
  let failed = false
  let checks = 0
  for (const item of youtubeItems(tree, 'videoRenderer')) {
    if (!item || (videoId && item.videoId !== videoId)) continue
    const label = item.title as { simpleText?: string; runs?: { text: string }[] }
    const preview = label?.simpleText ?? label?.runs?.map((run) => run.text).join('')
    if (preview && !matchesTrailer(preview, film)) continue
    if (
      !/^[\w-]{11}$/.test(String(item.videoId)) ||
      !JSON.stringify(item.ownerBadges ?? []).includes('BADGE_STYLE_TYPE_VERIFIED')
    ) continue
    const owner = (item.ownerText as {
      runs?: {
        text: string
        navigationEndpoint?: { browseEndpoint?: { browseId?: string; canonicalBaseUrl?: string } }
      }[]
    })?.runs?.[0]
    const channel = owner?.text
    const channelId = owner?.navigationEndpoint?.browseEndpoint?.browseId
    if (!channel || !distributors.has(channel) || !channelId || !youtubeChannelId.test(channelId)) continue
    if (++checks > 4) break
    const url = 'https://www.youtube.com/watch?v=' + item.videoId
    const details = await metadata('www.youtube.com', url, read).catch(() => null)
    if (!details) {
      failed = true
      continue
    }
    const { title, author_name, author_url } = details
    if (
      author_name !== channel ||
      !sameYoutubeChannel(
        author_url,
        channelId,
        owner?.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl,
      ) || !matchesTrailer(title, film)
    ) continue
    return { kind: 'trailer', url, title: film.title }
  }
  if (failed) throw new Error('YouTube video metadata unavailable')
  return null
}

export async function trailer(film: Film, read: Read): Promise<PickedMedia | null> {
  if (norm(film.title).length < 3) return null
  try {
    return await searchTrailer(film, read)
  } catch (error) {
    if (!film.imdb || !/^tt\d{7,10}$/.test(film.imdb)) throw error
    // Catalog provides candidate IDs only. YouTube still has to verify the publisher.
    const { meta } = JSON.parse(
      await read('https://v3-cinemeta.strem.io/meta/movie/' + film.imdb + '.json'),
    )
    if (meta?.type !== 'movie' || (meta.imdb_id ?? meta.id) !== film.imdb) throw error
    // Older catalog records omit the optional list when no trailers are indexed.
    if (meta.trailers === undefined && typeof meta.name === 'string' && meta.name.trim()) return null
    if (!Array.isArray(meta.trailers)) throw error
    let failed = false
    for (const clip of meta.trailers.slice(0, 4)) {
      if (clip?.type !== 'Trailer' || !/^[\w-]{11}$/.test(clip.source)) continue
      try {
        const url = 'https://www.youtube.com/watch?v=' + clip.source
        const details = await metadata('www.youtube.com', url, read)
        if (!distributors.has(details.author_name) || !matchesTrailer(details.title, film)) continue
        const video = await searchTrailer(film, read, clip.source)
        if (video) return video
      } catch {
        failed = true
      }
    }
    if (failed) throw error
    return null
  }
}

export async function discover(p: Profile, read: Read) {
  const { artists, films } = await credits(p, read)
  const found: PickedMedia[] = []
  const failures = new Set<string>()
  for (const artist of artists) {
    const results = await Promise.all(
      (['spotify', 'apple', 'soundcloud', 'youtube'] as const).map(async (provider) => {
        try {
          return await playlist(artist, provider, read)
        } catch {
          failures.add(provider)
          return null
        }
      }),
    )
    for (const item of results) if (item) found.push(item)
  }
  for (const film of hasMarkedTrailer(p.social_links ?? {}) ? [] : films) {
    try {
      const video = await trailer(film, read)
      if (video) {
        failures.delete('trailer')
        found.push(video)
        break
      }
    } catch {
      failures.add('trailer')
    }
  }
  return { found, failures: [...failures] }
}

export function additions(current: Profile['social_links'], found: PickedMedia[]) {
  const patch: Record<string, string> = {}
  const existing = new Set(
    Object.entries(current ?? {}).filter(([key]) => mediaKey.test(key)).map(
      ([, url]) => mediaIdentity(url),
    ),
  )
  let markedTrailer = hasMarkedTrailer(current ?? {})
  let index = 1
  for (const item of found) {
    const identity = mediaIdentity(item.url)
    const resource = personalityMedia(item.url)
    if (!identity || !item.title.trim() || existing.has(identity)) continue
    if (item.kind === 'trailer' && (markedTrailer || !resource?.video)) continue
    // Existing title/kind-only slots are reserved, not inherited by a new
    // item. This patch adds entries only; the CMS can remove actual orphans.
    while (mediaSlotOccupied(current ?? {}, index)) index++
    const key = 'media_' + index
    patch[key] = item.url
    if (item.kind === 'trailer') {
      patch[mediaKindKey(key)] = 'trailer'
      markedTrailer = true
    }
    patch[mediaTitleKey(key)] = item.title.trim().slice(0, 120)
    existing.add(identity)
    index++
  }
  return patch
}
