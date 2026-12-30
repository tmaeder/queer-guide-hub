import { deepStrictEqual as assertEquals, rejects as assertRejects } from 'node:assert/strict'
import { appendMediaUrl, replaceMediaUrl } from '../_shared/personality-media.ts'
import { additions, credits, discover, playlist, type Profile, trailer } from './discover.ts'

const isWikidataQuery = (value: string) => {
  if (!URL.canParse(value)) return false
  const url = new URL(value)
  return url.protocol === 'https:' && url.hostname === 'query.wikidata.org' &&
    !url.username && !url.password && !url.port && url.pathname === '/sparql'
}

Deno.test('Wikidata mock accepts only the exact HTTPS query endpoint', () => {
  assertEquals(isWikidataQuery('https://query.wikidata.org/sparql?format=json'), true)
  for (const url of [
    'https://query.wikidata.org.example.test/sparql',
    'https://evilwikidata.org/sparql',
    'https://example.test/wikidata.org/sparql',
    'https://example.test/sparql?host=query.wikidata.org',
    'https://query.wikidata.org@example.test/sparql',
    'https://example.test@query.wikidata.org/sparql',
    'https://query.wikidata.org:444/sparql',
    'http://query.wikidata.org/sparql',
    'https://query.wikidata.org/not-sparql',
    'not a URL',
  ]) {
    assertEquals(isWikidataQuery(url), false, url)
  }
})

const mockRead = (respond: (url: string) => string) => (url: string) =>
  Promise.resolve().then(() => respond(url))
const profile: Profile = { name: 'Jamie Example', wikidata_qid: 'Q123', social_links: {} }
const results = (...rows: Record<string, string>[]) =>
  JSON.stringify({
    results: {
      bindings: rows.map((row) =>
        Object.fromEntries(Object.entries(row).map(([key, value]) => [key, { value }]))
      ),
    },
  })
const person = results({ artist: 'Q123', name: profile.name, role: 'Q177220', apple: '1234' })
const youtube = (items: unknown[]) =>
  'var ytInitialData = ' + JSON.stringify({ contents: items }) + ';</script>'
const artistChannel = 'UC' + 'a'.repeat(22)
const distributorChannel = 'UC' + 'b'.repeat(22)
const channelUrl = (id: string) => 'https://www.youtube.com/channel/' + id
const ownerText = (text: string) => ({
  runs: [{ text, navigationEndpoint: { browseEndpoint: { browseId: distributorChannel } } }],
})
const verified = {
  videoRenderer: {
    videoId: 'Abcdef12345',
    ownerText: ownerText('Netflix'),
    ownerBadges: [{ style: 'BADGE_STYLE_TYPE_VERIFIED' }],
  },
}

Deno.test('direct artist, band membership and film credits can all contribute', async () => {
  const responses = [
    results({ artist: 'Q123', name: profile.name, role: 'Q177220', apple: '1234' }, {
      artist: 'Q123',
      name: profile.name,
      role: 'Q33999',
    }),
    results({ artist: 'Q456', name: 'Example Band', spotify: 'Band123' }),
    results({ film: 'Q765', title: 'The Example', rank: '8', year: '2022' }),
  ]
  const { found, failures } = await discover(
    profile,
    mockRead((url) => {
      if (isWikidataQuery(url)) return responses.shift()!
      if (url.includes('apple.com')) {
        return 'https://music.apple.com/us/playlist/example-essentials/pl.wrong https://music.apple.com/us/playlist/jamie-example-essentials/pl.correct'
      }
      if (url.includes('spotify.com/artist')) {
        return '<a href="/playlist/37i9dQZF12345678901234">This Is Example Band</a>'
      }
      if (url.includes('spotify.com/oembed')) return JSON.stringify({ title: 'This Is Example Band' })
      if (url.includes('youtube.com/results')) return youtube([verified])
      return JSON.stringify({
        title: 'The Example (2022) Official Trailer',
        author_name: 'Netflix',
        author_url: channelUrl(distributorChannel),
      })
    }),
  )
  assertEquals(failures, [])
  assertEquals(found.map((x) => x.title), [
    'Jamie Example Essentials',
    'This Is Example Band',
    'The Example',
  ])
  assertEquals(found[0].url, 'https://music.apple.com/us/playlist/jamie-example-essentials/pl.correct')
})

Deno.test('refuses mismatched identities and malformed identifiers', async () => {
  let calls = 0
  const found = await credits(
    profile,
    mockRead(() => {
      calls++
      return results({ name: 'Other Person', role: 'Q177220', spotify: 'abc' })
    }),
  )
  assertEquals(calls, 2)
  assertEquals(found, { artists: [], films: [] })
  await assertRejects(() =>
    credits({ ...profile, wikidata_qid: 'Q12 invalid' }, () => Promise.resolve(person))
  )
})

Deno.test('rejects wrong film, wrong year, fan uploads and unverified channels', async () => {
  for (
    const [title, author_name] of [['The Example (1992) Trailer', 'Netflix'], [
      'The Example Returns (2022) Trailer',
      'Netflix',
    ], ['The Example (2022) Trailer', 'Fans']]
  ) {
    assertEquals(
      await trailer(
        { title: 'The Example', year: 2022, rank: 2 },
        mockRead((url) =>
          url.includes('/results')
            ? youtube([verified])
            : JSON.stringify({ title, author_name, author_url: channelUrl(distributorChannel) })
        ),
      ),
      null,
    )
  }
  assertEquals(
    await trailer(
      { title: 'The Example', year: 2022, rank: 2 },
      mockRead(() => youtube([{ videoRenderer: { ...verified.videoRenderer, ownerBadges: [] } }])),
    ),
    null,
  )
})

Deno.test('provider metadata must confirm ownership of playlists', async () => {
  const artist = { name: 'Jamie Example', soundcloud: 'jamie', youtube: artistChannel }
  const channel = youtube([{
    lockupViewModel: { contentId: 'PL' + 'a'.repeat(32), metadata: 'Official Music Videos' },
  }])
  const read = mockRead((url) =>
    url.includes('oembed')
      ? JSON.stringify({ author_name: 'Unrelated', title: 'Official Music Videos' })
      : url.includes('youtube')
      ? channel
      : '"verified":true href="/jamie/sets/ep"'
  )
  assertEquals(await playlist(artist, 'soundcloud', read), null)
  assertEquals(await playlist(artist, 'youtube', read), null)
})

Deno.test('preserves existing slots and curated trailers, retries without duplicate links', () => {
  const links = {
    instagram: 'social',
    media_1: 'https://youtu.be/Abcdef12345',
    media_title_1: 'Manual',
    media_kind_1: 'trailer',
    media_3: 'curated',
  }
  const music = { title: 'Album', url: 'https://soundcloud.com/jamie/sets/ep', kind: 'music' as const }
  const patch = additions(links, [
    { kind: 'trailer', url: 'https://youtu.be/Zbcdef12345', title: 'Another' },
    music,
    music,
  ])
  assertEquals(patch, { media_2: music.url, media_title_2: music.title })
  assertEquals(additions({ ...links, ...patch }, [music]), {})
})

Deno.test('provider failures keep verified matches available for saving', async () => {
  const responses = [
    person,
    results({ artist: 'Q456', name: 'Example Band', spotify: 'Band123' }),
    results(),
  ]
  const result = await discover(
    profile,
    mockRead((url) => {
      if (isWikidataQuery(url)) return responses.shift()!
      if (
        url.includes('spotify.com/artist')
      ) return '<a href="/playlist/37i9dQZF12345678901234">This Is Example Band</a>'
      if (url.includes('spotify.com/oembed')) return JSON.stringify({ title: 'This Is Example Band' })
      throw Error('offline')
    }),
  )
  assertEquals(result.found.map((item) => item.title), ['This Is Example Band'])
  assertEquals(result.failures, ['apple'])
})

Deno.test('a concert can coexist with an automatically identified trailer', () => {
  const url = 'https://youtu.be/Zbcdef12345'
  assertEquals(
    additions({ media_1: 'https://youtu.be/Abcdef12345' }, [{ kind: 'trailer', url, title: 'Film' }]),
    { media_2: url, media_title_2: 'Film', media_kind_2: 'trailer' },
  )
})

Deno.test('canonical duplicates do not add a second video or playlist under provider URL variants', () => {
  const links = {
    media_1: 'https://youtu.be/Abcdef12345?si=share',
    media_title_1: 'Legacy',
    media_2: 'https://open.spotify.com/intl-de/playlist/1234567890123456789012?si=abc',
    media_3: 'https://music.apple.com/de/playlist/older-slug/pl.example',
    media_4: 'https://www.soundcloud.com/jamie/sets/ep?utm_source=share',
  }
  assertEquals(
    additions(links, [
      { kind: 'trailer', url: 'https://www.youtube.com/watch?v=Abcdef12345', title: 'Film' },
      { kind: 'music', url: 'https://open.spotify.com/playlist/1234567890123456789012', title: 'Mix' },
      { kind: 'music', url: 'https://music.apple.com/us/playlist/new-slug/pl.example', title: 'Mix' },
      { kind: 'music', url: 'https://soundcloud.com/jamie/sets/ep', title: 'Mix' },
    ]),
    {},
  )
  assertEquals(links.media_title_1, 'Legacy')
})

Deno.test('orphan or wrong-kind metadata never suppresses a trailer or labels a new resource', () => {
  const links = {
    media_kind_1: 'trailer',
    media_title_2: 'Orphan',
    media_3: 'https://open.spotify.com/playlist/1234567890123456789012',
    media_kind_3: 'trailer',
    media_4: 'https://youtube.com.evil.test/watch?v=Abcdef12345',
    media_kind_4: 'trailer',
  }
  const first = 'https://youtu.be/Abcdef12345'
  assertEquals(
    additions(links, [
      { kind: 'trailer', url: 'https://youtube.com.evil.test/watch?v=12345678901', title: 'Bad' },
      { kind: 'trailer', url: 'https://open.spotify.com/playlist/1111111111111111111111', title: 'Bad' },
      { kind: 'trailer', url: first, title: 'Film' },
      { kind: 'trailer', url: 'https://youtu.be/Zbcdef12345', title: 'Other film' },
    ]),
    { media_5: first, media_kind_5: 'trailer', media_title_5: 'Film' },
  )
  assertEquals(links.media_title_2, 'Orphan')
  assertEquals(
    additions({ media_1: first, media_kind_1: 'trailer' }, [
      { kind: 'trailer', url: 'https://youtu.be/Zbcdef12345', title: 'Other film' },
    ]),
    {},
  )
})

Deno.test('shared CMS helpers preserve paired metadata only for equivalent media resources', () => {
  const original = {
    media_1: 'https://youtu.be/Abcdef12345',
    media_title_1: 'Film',
    media_kind_1: 'trailer',
    media_2: 'https://music.apple.com/de/playlist/slug/pl.example',
    media_title_2: 'Music',
    media_kind_3: 'trailer',
    media_title_3: 'Orphan',
  }
  const equivalent = 'https://www.youtube.com/watch?v=Abcdef12345&si=share'
  const clean = {
    media_1: original.media_1,
    media_title_1: 'Film',
    media_kind_1: 'trailer',
    media_2: original.media_2,
    media_title_2: 'Music',
  }
  assertEquals(replaceMediaUrl(original, 'media_1', equivalent), { ...clean, media_1: equivalent })
  const appleEquivalent = 'https://music.apple.com/us/playlist/other/pl.example'
  assertEquals(replaceMediaUrl(original, 'media_2', appleEquivalent), {
    ...clean,
    media_2: appleEquivalent,
  })
  const different = 'https://youtu.be/Zbcdef12345'
  assertEquals(replaceMediaUrl(original, 'media_1', different), {
    media_1: different,
    media_2: original.media_2,
    media_title_2: 'Music',
  })
  assertEquals(appendMediaUrl(original, equivalent), null)
  assertEquals(replaceMediaUrl(original, 'media_2', equivalent), null)
  assertEquals(appendMediaUrl(original, different), { ...clean, media_3: different })
  assertEquals(replaceMediaUrl(original, 'media_1', ''), {
    media_1: '',
    media_2: original.media_2,
    media_title_2: 'Music',
  })
  assertEquals(original.media_title_3, 'Orphan')
})

Deno.test('verified stage name unlocks bands on the same human, including later groups', async () => {
  const replies = [
    results({ name: 'Other Name', artist: 'Q123', role: 'Q177220' }),
    results({ alias: profile.name }),
    results(
      ...Array.from(
        { length: 5 },
        (_, n) => ({ artist: 'Q' + (500 + n), name: 'Group ' + n, spotify: 'band' + n }),
      ),
    ),
    results(),
  ]
  const data = await credits(profile, mockRead(() => replies.shift()!))
  assertEquals(data.artists.map((x) => x.name), ['Group 0', 'Group 1', 'Group 2', 'Group 3', 'Group 4'])
})
Deno.test('opera singers qualify and unrelated aliases cannot bypass identity checks', async () => {
  const opera = results({ artist: 'Q123', role: 'Q2865819', name: profile.name, apple: '12345' })
  const replies = [opera, results(), results()]
  assertEquals((await credits(profile, mockRead(() => replies.shift()!))).artists, [{
    name: profile.name,
    apple: '12345',
  }])
  const mismatch = [opera, results({ alias: 'Jamie Example Jr.' })]
  assertEquals(await credits({ ...profile, name: 'Jamie' }, mockRead(() => mismatch.shift()!)), {
    artists: [],
    films: [],
  })
})
Deno.test('accepts verified international trailers for lesser-known cast credits', async () => {
  const clip = await trailer(
    { title: 'The Example', year: 2020, rank: 1 },
    mockRead((url) =>
      url.includes('/results')
        ? youtube([{
          videoRenderer: { ...verified.videoRenderer, ownerText: ownerText('MUBI') },
        }])
        : JSON.stringify({
          title: 'The Example (2020) Official International Trailer',
          author_name: 'MUBI',
          author_url: channelUrl(distributorChannel),
        })
    ),
  )
  assertEquals(clip?.kind, 'trailer')
})

Deno.test('official artist channels can use local titles, but unrelated uploads stay excluded', async () => {
  const artist = { name: 'Jamie Example', youtube: artistChannel }
  const channel = youtube([{
    lockupViewModel: {
      contentId: 'PL' + 'b'.repeat(32),
      metadata: { lockupMetadataViewModel: { title: { content: 'Videoclipes' } } },
    },
  }])
  for (
    const [author_name, title, expected] of [['Jamie Example Official', 'Videoclipes', true], [
      'Fan Official',
      'Videoclipes',
      false,
    ], ['Jamie Example', 'Original Songs', false]] as const
  ) {
    const result = await playlist(
      artist,
      'youtube',
      mockRead((url) =>
        url.includes('oembed')
          ? JSON.stringify({ author_name, title, author_url: channelUrl(artistChannel) })
          : channel
      ),
    )
    assertEquals(!!result, expected)
  }
})

Deno.test('non-actors need a second Wikidata relationship to the credited film', async () => {
  for (const role of ['Q488205', 'Q33999']) {
    const queries: string[] = []
    await credits(
      profile,
      mockRead((url) => {
        queries.push(new URL(url).searchParams.get('query')!)
        return queries.length === 1 ? results({ artist: 'Q123', role, name: profile.name }) : results()
      }),
    )
    assertEquals(queries[2].includes('wdt:P161'), true)
    assertEquals(queries[2].includes('wdt:P57|wdt:P921|wdt:P58'), role === 'Q488205')
  }
})

Deno.test('trailer release must be attached to the exact title with immutable channel identity', async () => {
  const film = { title: 'Example Film', year: 2020, rank: 1 }
  const renderer = { ...verified.videoRenderer, ownerText: ownerText('MUBI') }
  const good = 'Example Film (2020) Official International Trailer'
  const correctUrl = channelUrl(distributorChannel)
  const fixtures = [
    [good, correctUrl, true],
    ['Example Film | 2020 UK Trailer', correctUrl, true],
    ['Example Film (2024) Official International Trailer — 2020 restoration', correctUrl, false],
    ['Example Film Official International Trailer (2020)', correctUrl, false],
    ['Example Film Official Trailer', correctUrl, false],
    ['Example Film (2020) Trailer (2024 remaster)', correctUrl, false],
    ['Example Film Returns (2020) Trailer', correctUrl, false],
    ['Example Film (2024) Trailer', correctUrl, false],
    [good, channelUrl(artistChannel), false],
    [good, 'https://www.youtube.com/@MUBI', false],
    [good, 'https://www.youtube.com.evil.test/channel/' + distributorChannel, false],
    [good, undefined, false],
  ] as const
  for (const [title, author_url, expected] of fixtures) {
    assertEquals(
      !!await trailer(
        film,
        mockRead((url) =>
          url.includes('/results')
            ? youtube([{ videoRenderer: renderer }])
            : JSON.stringify({ title, author_name: 'MUBI', author_url })
        ),
      ),
      expected,
    )
  }
  assertEquals(
    await trailer(
      film,
      mockRead((url) =>
        url.includes('/results')
          ? youtube([{ videoRenderer: { ...renderer, ownerText: { runs: [{ text: 'MUBI' }] } } }])
          : JSON.stringify({ title: good, author_name: 'MUBI', author_url: correctUrl })
      ),
    ),
    null,
  )
})

Deno.test('artist display name and playlist title cannot replace canonical owner ID', async () => {
  const artist = { name: 'Jamie Example', youtube: artistChannel }
  const channel = youtube([{
    lockupViewModel: {
      contentId: 'PL' + 'c'.repeat(32),
      metadata: { lockupMetadataViewModel: { title: { content: 'Original Songs' } } },
    },
  }])
  for (
    const [author_url, expected] of [
      [channelUrl(artistChannel), true],
      [channelUrl(distributorChannel), false],
      [undefined, false],
      ['https://www.youtube.com/@jamieexample', false],
      ['https://www.youtube.com.evil.test/channel/' + artistChannel, false],
      ['https://www.youtube.com/channel/' + artistChannel + '?foo=1', false],
    ] as const
  ) {
    assertEquals(
      !!await playlist(
        artist,
        'youtube',
        mockRead((url) =>
          url.includes('oembed')
            ? JSON.stringify({ author_name: 'Jamie Example Official', title: 'Original Songs', author_url })
            : channel
        ),
      ),
      expected,
    )
  }
  assertEquals(
    await playlist({ ...artist, youtube: 'UC123' }, 'youtube', () => {
      throw Error('Invalid channel ID must not make a request')
    }),
    null,
  )
})

Deno.test('accept a handle only when YouTube binds it to the expected channel ID', async () => {
  const artist = { name: 'Jamie Example', youtube: artistChannel }
  for (
    const [externalId, handle, expected] of [[artistChannel, '@example', true], [
      distributorChannel,
      '@example',
      false,
    ], [artistChannel, '@other', false]] as const
  ) {
    const html = 'var ytInitialData = ' +
      JSON.stringify({
        metadata: {
          channelMetadataRenderer: { externalId, vanityChannelUrl: 'http://www.youtube.com/' + handle },
        },
        contents: [{ lockupViewModel: { contentId: 'PL' + 'a'.repeat(32), metadata: 'Original Songs' } }],
      }) + ';</script>'
    const result = await playlist(
      artist,
      'youtube',
      mockRead((url) =>
        url.includes('oembed')
          ? JSON.stringify({
            title: 'Original Songs',
            author_name: artist.name,
            author_url: '/@example',
          })
          : html
      ),
    )
    assertEquals(!!result, expected)
  }
})

const film = { title: 'Example', year: 2022, rank: 1, imdb: 'tt1234567' }
const trailerMetadata = JSON.stringify({
  title: 'Example (2022) Official Trailer',
  author_name: 'Netflix',
  author_url: channelUrl(distributorChannel),
})

Deno.test('skips unrelated results and continues after unavailable video metadata', async () => {
  let checks = 0
  const clip = await trailer(
    film,
    mockRead((url) => {
      if (url.includes('/results')) {
        return youtube([
          { videoRenderer: { ...verified.videoRenderer, title: { simpleText: 'Wrong (2022) Trailer' } } },
          { videoRenderer: { ...verified.videoRenderer, videoId: 'xxxxxxxxxxx' } },
          verified,
        ])
      }
      checks++
      if (url.endsWith('xxxxxxxxxxx')) throw new Error('timeout')
      return trailerMetadata
    }),
  )
  assertEquals(checks, 2)
  assertEquals(clip?.kind, 'trailer')
})

Deno.test('unresolved failures retry unless another credited film has a verified trailer', async () => {
  for (const available of [true, false]) {
    const rows = [
      results({ artist: 'Q123', name: profile.name, role: 'Q33999' }),
      results(),
      results(
        { film: 'Q456', title: 'Missing', year: '2020', rank: '10', imdb: 'tt1234567' },
        { film: 'Q789', title: 'Example', year: '2022', rank: '5' },
      ),
    ]
    const result = await discover(
      profile,
      mockRead((url) => {
        if (isWikidataQuery(url)) return rows.shift()!
        if (available && url.includes('Example')) return youtube([verified])
        if (url.includes('oembed')) return trailerMetadata
        throw new Error('unavailable')
      }),
    )
    assertEquals(result.failures, available ? [] : ['trailer'])
    assertEquals(result.found.length, available ? 1 : 0)
  }
})

Deno.test('primary discovery failure remains retryable even with a valid IMDb identifier', async () => {
  const calls: string[] = []
  await assertRejects(trailer(film, mockRead((url) => {
    calls.push(url)
    throw new Error('primary lookup unavailable')
  })))
  assertEquals(calls.length, 1)
  assertEquals(new URL(calls[0]).hostname, 'www.youtube.com')
})

Deno.test('unavailable primary metadata does not query a third-party catalog or clear retry', async () => {
  const calls: string[] = []
  await assertRejects(trailer(film, mockRead((url) => {
    calls.push(url)
    if (url.includes('/results')) return youtube([verified])
    throw new Error('metadata unavailable')
  })))
  assertEquals(calls.length, 2)
  assertEquals(calls.every((url) => new URL(url).hostname === 'www.youtube.com'), true)
})

Deno.test('confirmed primary no-match completes without querying a catalog', async () => {
  const calls: string[] = []
  assertEquals(await trailer(film, mockRead((url) => {
    calls.push(url)
    return youtube([])
  })), null)
  assertEquals(calls.length, 1)
  assertEquals(new URL(calls[0]).hostname, 'www.youtube.com')
})
