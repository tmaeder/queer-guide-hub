import { deepStrictEqual as assertEquals, rejects as assertRejects } from 'node:assert/strict'
import { additions, credits, discover, playlist, type Profile, trailer } from './discover.ts'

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
const verified = {
  videoRenderer: {
    videoId: 'Abcdef12345',
    ownerText: { runs: [{ text: 'Netflix' }] },
    ownerBadges: [{ style: 'BADGE_STYLE_TYPE_VERIFIED' }],
  },
}

Deno.test('direct artist, band membership and film credits can all contribute', async () => {
  const responses = [
    person,
    results({ artist: 'Q456', name: 'Example Band', spotify: 'Band123' }),
    results({ film: 'Q765', title: 'The Example', rank: '8', year: '2022' }),
  ]
  const { found, failures } = await discover(
    profile,
    mockRead((url) => {
      if (url.includes('wikidata.org')) return responses.shift()!
      if (url.includes('apple.com')) {
        return 'https://music.apple.com/us/playlist/example-essentials/pl.wrong https://music.apple.com/us/playlist/jamie-example-essentials/pl.correct'
      }
      if (url.includes('spotify.com/artist')) {
        return '<a href="/playlist/37i9dQZF12345678901234">This Is Example Band</a>'
      }
      if (url.includes('spotify.com/oembed')) return JSON.stringify({ title: 'This Is Example Band' })
      if (url.includes('youtube.com/results')) return youtube([verified])
      return JSON.stringify({ title: 'The Example (2022) Official Trailer', author_name: 'Netflix' })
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
  assertEquals(calls, 1)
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
          url.includes('/results') ? youtube([verified]) : JSON.stringify({ title, author_name })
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
  const artist = { name: 'Jamie Example', soundcloud: 'jamie', youtube: 'UC123' }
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
      if (url.includes('wikidata')) return responses.shift()!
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
