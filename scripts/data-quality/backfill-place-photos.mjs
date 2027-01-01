#!/usr/bin/env node
// Place photos for countries, cities, queer villages and landmarks from Wikidata / Wikimedia Commons.
//
// Accuracy: a photo is taken only when it is
//   (a) the entity's own Wikidata image (P18) on the entity's own QID, and the QID's
//       coordinates sit near our row's coordinates (a wrong QID cannot donate its photo), or
//   (b) a Commons file geotagged within GEO_RADIUS_M of the row whose TITLE names the place.
// Stock libraries (Pexels/Unsplash) are not used here: their captions name a country far
// more often than a town, which is how one São Paulo pride photo ended up on 708 cities.
//
// Uniqueness: every photo key already used by any country/city/village is loaded first,
// and a key is never assigned twice in one run either.
//
// Queer: for places with a real scene (>= QUEER_MIN_VENUES venues), a Commons file whose
// title names the place AND a queer subject (pride/CSD/gay village/...) wins over P18.
// Rainbow-flag-only files are refused, so a pride photo stays the exception.
//
// Output: <out>/<entity>.sql, appended as it goes, one UPDATE per row, guarded on `image_url is null` so a
// row filled meanwhile is never overwritten. Apply them in order.
//
// Landmarks (--entity landmark) take the lead image of their own English Wikipedia article,
// only when the article's coordinates sit within 1 km of the row (a namesake article cannot
// donate its photo), else a Commons file geotagged within 300 m whose title names the landmark.
// --wiki-titles <json> maps a landmark name to its article title when they differ.
//
// Usage: node scripts/data-quality/backfill-place-photos.mjs --out <dir> [--entity city|country|village|landmark] [--limit N]
import fs from 'node:fs'
import path from 'node:path'

const args = Object.fromEntries(process.argv.slice(2).map((a, i, all) =>
  a.startsWith('--') ? [a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true] : []).filter((x) => x.length))
const OUT = args.out
const ONLY = args.entity
const LIMIT = args.limit ? Number(args.limit) : Infinity
const SUPABASE_URL = process.env.SUPABASE_URL ?? 'https://xqeacpakadqfxjxjcewc.supabase.co'
const ANON = process.env.SUPABASE_ANON_KEY ?? process.env.VITE_SUPABASE_ANON_KEY
const UA = 'QueerGuidePlacePhotos/1.0 (https://queer.guide; hello@queer.guide)'
const QUEER_MIN_VENUES = 10
const MAX_KM = { country: 1500, city: 25, village: 3, landmark: 1 }
const GEO_RADIUS_M = { city: 3000, village: 800, landmark: 300 }

export const REJECT_TITLE = /(\.svg|\.gif|\.tiff?|(^|[^a-z])(map|maps|osm|seal|logo|plan|chart|graph)([^a-z]|$)|karte|carte|mapa|locator|location[_ ]map|flag|flagge|bandera|drapeau|coat[_ ]of[_ ]arms|wappen|blason|escudo|stemma|emblem|signature|diagram|satellite|population|(^|[^a-z])iss\d*([^a-z]|$)|from iss|modis|terra-\d{4}|interior|innenraum|obres|obras|construction|baustelle|stuhl|chair|discoteca|nightclub|obstru)/i
const QUEER_TOKEN = /(\bpride\b|\bcsd\b|christopher[ _-]street|\bgay\b|\blgbt|\blesbian|\bqueer|\bdrag[ _-]?(queen|king)|\btrans(gender)? (march|pride)|\bdyke march|regenbogen|orgullo|parada gay|marche des fiert|gay[ _-]?village)/i
const RAINBOW_ONLY = /^(file:)?(rainbow|gay|pride|lgbt)[ _-]?(flag|pride flag)/i

// Long tokens match inside compounds (Marktplatz); short ones need word edges ("burg" is in Oldenburg).
export const SCENIC = /(panorama|panoramio|skyline|vista|ansicht|aerial|luftbild|old town|altstadt|centro|downtown|plaza|piazza|platz|square|cathedral|catedral|kathedrale|church|iglesia|kirche|eglise|église|igreja|chiesa|temple|mosque|castle|schloss|castillo|château|harbou?r|hafen|beach|playa|praia|plage|river|bridge|brücke|puente|strasse|straße|market|markt|mercado|town hall|rathaus|ayuntamiento|mairie|prefeitura|parque|promenade|waterfront|sunset|landscape|landschaft|paisaje|(^|[^\p{L}])(view|vue|blick|center|centre|place|port|lake|see|lago|rio|fluss|pont|street|calle|rue|rua|via|park|dusk|night|village|dorf|pueblo|burg)([^\p{L}]|$))/iu
const EVENT = /(^| )(pride|csd|christopher street day|orgullo|fiertes|regenbogenparade|lgbt|lgbtq|lgbtqia|dyke march|trans march|parada gay|gay pride)( |$)/
const NOT_EVENT = /(^| )(tomb|tomba|tumba|grave|grab|hotel|hostel)( |$)/
/** The title reads as an LGBTQ+ event in this place: names it, names an event, and is not a
 *  street named after the place ("Rue de Metz") or a surname/hotel ("Pedro Gay", "Pride Hotel"). */
export function queerEventNames(title, name) {
  const t = ` ${norm(title.replace(/^File:/, '').replace(/\.[a-z]+$/i, ''))} `
  const n = norm(name)
  if (n.length < 4 || !t.includes(` ${n} `)) return false
  if (new RegExp(`(^| )(rue|calle|carrer|rua|via|street|strasse|avenue|avenida)( de| del| da| do)? ${n} `).test(t)) return false
  if (!EVENT.test(t) || NOT_EVENT.test(t)) return false
  // The event word sits next to the place ("Orgullo LGBT Toledo"), not across a sentence
  // ("NASA Has Pride Across the Universe (Aurora …)").
  const words = t.trim().split(' ')
  const nw = n.split(' ')
  const at = words.findIndex((_, i) => nw.every((w, j) => words[i + j] === w))
  return words.some((w, i) => EVENT.test(` ${w} `) && Math.min(Math.abs(i - at), Math.abs(i - (at + nw.length - 1))) <= 3)
}
/** Commons metadata is HTML; keep the text. Repeat until stable so nested tags cannot reassemble. */
export function stripTags(s) {
  let prev
  do { prev = s; s = s.replace(/<[^<>]*>/g, '') } while (s !== prev)
  return s.replace(/[<>]/g, '').trim()
}
export function norm(s) {
  return String(s ?? '').normalize('NFKD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}
export function titleNames(title, name) {
  const t = ` ${norm(title.replace(/^File:/, '').replace(/\.[a-z]+$/i, ''))} `
  const n = norm(name)
  return n.length >= 3 && t.includes(` ${n} `)
}
const commonsKey = (file) => `commons:${decodeURIComponent(file).replace(/ /g, '_').toLowerCase()}`
/** Every identity a stored photo has: its URL, and the source it was copied from. Two places
 *  sharing ANY key share a photo (an R2 mirror and a Wikimedia thumb of one file are one photo). */
export function photoKeys(url, meta) {
  const m = meta ?? {}
  const keys = new Set()
  const u = String(url ?? '')
  const commons = u.match(/\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/?]+)/i)
  const px = u.match(/pexels\.com\/photos\/(\d+)/)
  const us = u.match(/unsplash\.com\/photo-([0-9a-z-]+)/i)
  keys.add(commons ? commonsKey(commons[1]) : px ? `pexels:${px[1]}` : us ? `unsplash:${us[1]}` : u.split(/[?#]/)[0])
  if (['pexels', 'unsplash', 'envato'].includes(m.source) && m.source_id) keys.add(`${m.source}:${m.source_id}`)
  const thumb = String(m.thumbnail ?? '').match(/\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/?]+)/i)
  if (thumb) keys.add(commonsKey(thumb[1]))
  const file = m.source === 'wikimedia' && String(m.photographer_url ?? '').match(/File:([^?#]+)/)
  if (file) keys.add(commonsKey(file[1]))
  return [...keys]
}
/** The primary key, for logs and tests. */
export const photoKey = (url, meta) => photoKeys(url, meta)[0]
const km = (a, b) => {
  const r = Math.PI / 180, dLat = (b[0] - a[0]) * r, dLon = (b[1] - a[1]) * r
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)))
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function getJson(url, init = {}) {
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(url, { ...init, headers: { 'User-Agent': UA, ...(init.headers ?? {}) } })
    if (res.status === 429 || res.status >= 500) { await sleep(2000 * (attempt + 1)); continue }
    if (!res.ok) throw new Error(`${res.status} ${url.slice(0, 120)}`)
    return res.json()
  }
  throw new Error(`gave up ${url.slice(0, 120)}`)
}
async function rest(table, select) {
  const rows = []
  for (let from = 0; ; from += 1000) {
    const page = await getJson(`${SUPABASE_URL}/rest/v1/${table}?select=${select}`, {
      headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, Range: `${from}-${from + 999}` },
    })
    rows.push(...page)
    if (from % 5000 === 0) console.error(`  ${table}: ${rows.length}`)
    if (page.length < 1000) return rows
  }
}
// POST: 50 long file titles overflow a GET URL (HTTP 414).
const commonsApi = (params) => getJson('https://commons.wikimedia.org/w/api.php', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ format: 'json', formatversion: '2', ...params }),
})

async function p18ByQid(qids) {
  const out = new Map()
  for (let i = 0; i < qids.length; i += 50) {
    const ids = qids.slice(i, i + 50).join('|')
    const data = await getJson(`https://www.wikidata.org/w/api.php?format=json&action=wbgetentities&props=claims&ids=${ids}`)
    for (const [qid, ent] of Object.entries(data.entities ?? {})) {
      // P18 image, then collage (P2716), aerial (P8592), night (P3451) and winter (P5252) views.
      const claims = ['P18', 'P2716', 'P8592', 'P3451', 'P5252'].flatMap((p) => ent.claims?.[p] ?? [])
      const files = claims.filter((c) => c.rank !== 'deprecated')
                .map((c) => c.mainsnak?.datavalue?.value).filter(Boolean)
      const coord = ent.claims?.P625?.[0]?.mainsnak?.datavalue?.value
      out.set(qid, { files, point: coord ? [coord.latitude, coord.longitude] : null })
    }
    await sleep(100)
  }
  return out
}
async function imageInfo(titles) {
  const out = new Map()
  for (let i = 0; i < titles.length; i += 50) {
    const data = await commonsApi({
      action: 'query', prop: 'imageinfo', iiprop: 'url|size|extmetadata|mime', iiurlwidth: '1280',
      titles: titles.slice(i, i + 50).map((t) => (t.startsWith('File:') ? t : `File:${t}`)).join('|'),
    })
    const normalized = new Map((data.query?.normalized ?? []).map((n) => [n.to, n.from]))
    for (const p of data.query?.pages ?? []) {
      const ii = p.imageinfo?.[0]
      if (!ii) continue
      const md = ii.extmetadata ?? {}
      const strip = (v) => stripTags(String(v?.value ?? ''))
      const info = {
        title: p.title, mime: ii.mime, width: ii.width, height: ii.height,
        thumb: ii.thumburl ?? ii.url, page: ii.descriptionurl,
        license: strip(md.LicenseShortName), licenseUrl: strip(md.LicenseUrl) || null,
        artist: strip(md.Artist).slice(0, 200), desc: strip(md.ImageDescription).slice(0, 300),
        point: md.GPSLatitude?.value && md.GPSLongitude?.value ? [Number(strip(md.GPSLatitude)), Number(strip(md.GPSLongitude))] : null,
      }
      out.set(p.title, info)
      if (normalized.has(p.title)) out.set(normalized.get(p.title), info)
    }
    await sleep(100)
  }
  return out
}
/** Lead image and coordinates of English Wikipedia articles, keyed by the requested title. */
async function wikiArticles(titles) {
  const out = new Map()
  for (let i = 0; i < titles.length; i += 50) {
    const batch = titles.slice(i, i + 50)
    const data = await getJson('https://en.wikipedia.org/w/api.php?' + new URLSearchParams({
      action: 'query', format: 'json', formatversion: '2', redirects: '1', prop: 'pageimages|coordinates',
      piprop: 'name', titles: batch.join('|'),
    }))
    const alias = new Map()
    for (const n of [...(data.query?.normalized ?? []), ...(data.query?.redirects ?? [])]) alias.set(n.to, n.from)
    const origin = (t) => { let x = t; for (let k = 0; k < 3 && alias.has(x); k++) x = alias.get(x); return x }
    for (const p of data.query?.pages ?? []) {
      if (p.missing || !p.pageimage) continue
      const c = p.coordinates?.[0]
      out.set(origin(p.title), { file: p.pageimage, point: c ? [c.lat, c.lon] : null, article: p.title })
    }
    await sleep(100)
  }
  return out
}
async function geoFiles(point, radius) {
  const data = await commonsApi({
    action: 'query', list: 'geosearch', gscoord: `${point[0]}|${point[1]}`,
    gsradius: String(radius), gsnamespace: '6', gslimit: '100',
  })
  return (data.query?.geosearch ?? []).map((g) => g.title)
}
async function searchFiles(query) {
  const data = await commonsApi({ action: 'query', list: 'search', srsearch: query, srnamespace: '6', srlimit: '40' })
  return (data.query?.search ?? []).map((s) => s.title)
}

function usable(info, used, t) {
  if (!info || !/^image\/(jpeg|png|webp)$/.test(info.mime)) return false
  // A memorial or plaque photo is often upright and smaller than a city panorama.
  if (t === 'landmark' ? info.width < 600 || info.height < 400 : info.width < 1000 || info.height < 560 || info.width < info.height) return false
  if (REJECT_TITLE.test(info.title) || RAINBOW_ONLY.test(info.title.replace(/^File:/, ''))) return false
  return !photoKeys(info.thumb).some((k) => used.has(k))
}

function sqlLit(v) { return v == null ? 'null' : `'${String(v).replace(/'/g, "''")}'` }

async function main() {
  if (!OUT) throw new Error('--out <dir> required')
  if (!ANON) throw new Error('SUPABASE_ANON_KEY required (read-only)')
  fs.mkdirSync(OUT, { recursive: true })
  if (ONLY === 'landmark') return landmarks()
  const [countries, cities, villages] = await Promise.all([
    rest('countries', 'id,name,code,image_url,image_metadata,latitude,longitude'),
    rest('cities', 'id,name,image_url,curated_image_url,image_metadata,latitude,longitude,wikidata_qid,duplicate_of_id,shell_status'),
    rest('queer_villages', 'id,name,city_id,image_url,image_metadata,latitude,longitude'),
  ])
  // --scene-cities: file of city ids with >= QUEER_MIN_VENUES venues (from SQL; deep REST offsets on venues time out).
  const scene = new Set(args['scene-cities'] ? fs.readFileSync(args['scene-cities'], 'utf8').split(/\s+/).filter(Boolean) : [])
  for (const c of cities) c.venue_count = scene.has(c.id) ? QUEER_MIN_VENUES : 0
  // countries carry no QID column; resolve by ISO 3166-1 alpha-2 (P297).
  const codes = countries.filter((c) => /^[A-Z]{2}$/.test(c.code ?? '')).map((c) => `"${c.code}"`).join(' ')
  const sparql = await getJson(`https://query.wikidata.org/sparql?format=json&query=${encodeURIComponent(
    `SELECT ?c ?code WHERE { VALUES ?code { ${codes} } ?c wdt:P297 ?code . }`)}`)
  const qidByCode = new Map(sparql.results.bindings.map((b) => [b.code.value, b.c.value.split('/').pop()]))
  for (const c of countries) c.wikidata_qid = qidByCode.get(c.code) ?? null
  const cityName = new Map(cities.map((c) => [c.id, c.name]))
  const nameCount = new Map()
  for (const c of cities) if (!c.duplicate_of_id) nameCount.set(norm(c.name), (nameCount.get(norm(c.name)) ?? 0) + 1)
  const ambiguous = new Set([...nameCount].filter(([, n]) => n > 1).map(([k]) => k))
  const used = new Set()
  for (const r of [...countries, ...cities, ...villages]) {
    if (r.image_url) for (const k of photoKeys(r.image_url, r.image_metadata)) used.add(k)
    if (r.curated_image_url) for (const k of photoKeys(r.curated_image_url)) used.add(k)
  }
  console.error(`loaded ${countries.length} countries, ${cities.length} cities, ${villages.length} villages; ${used.size} photos in use`)

  const targets = [
    ...countries.filter((r) => !r.image_url).map((r) => ({ ...r, t: 'country' })),
    ...villages.filter((r) => !r.image_url).map((r) => ({ ...r, t: 'village' })),
    ...cities.filter((r) => !r.image_url && !r.curated_image_url && !r.duplicate_of_id && !['ghost', 'merged'].includes(r.shell_status))
      .sort((a, b) => (b.venue_count ?? 0) - (a.venue_count ?? 0)).map((r) => ({ ...r, t: 'city' })),
  ].filter((r) => !ONLY || r.t === ONLY).slice(0, LIMIT)
  console.error(`targets: ${targets.length}`)

  const p18 = await p18ByQid([...new Set(targets.map((r) => r.wikidata_qid).filter((q) => /^Q\d+$/.test(q ?? '')))])
  const stats = { p18: 0, queer: 0, geo: 0, search: 0, miss: 0, qid_far: 0 }

  // Resume: skip rows an earlier run already wrote.
  const done = new Set()
  for (const t of ['city', 'country', 'village']) {
    const f = path.join(OUT, `${t}.sql`)
    if (fs.existsSync(f)) for (const m of fs.readFileSync(f, 'utf8').matchAll(/where id = '([0-9a-f-]{36})'/g)) done.add(m[1])
  }
  for (const [i, row] of targets.entries()) {
    if (done.has(row.id)) continue
    try {
    const point = row.latitude != null && row.longitude != null ? [Number(row.latitude), Number(row.longitude)] : null
    let pick = null, method = null

    // 1. Queer, but only for a real scene and only when the title names the place.
    if (row.t === 'city' && (row.venue_count ?? 0) >= QUEER_MIN_VENUES) {
      const titles = (await searchFiles(`intitle:"${row.name}" pride OR csd OR gay OR lgbt OR queer`))
        .filter((t) => titleNames(t, row.name) && QUEER_TOKEN.test(t))
      const infos = await imageInfo(titles)
      // The title must read as this city's LGBTQ+ event. A geotagged file must be within 25 km;
      // without GPS the city name must be unique (Lincoln UK vs Nebraska, Guadalajara MX vs ES).
      pick = titles.map((t) => infos.get(t)).find((info) => usable(info, used) &&
        queerEventNames(info.title, row.name) &&
        (info.point && point ? km(point, info.point) <= 25 : !ambiguous.has(norm(row.name)))) ?? null
      if (pick) method = 'commons_title_names_place_and_queer_subject'
    }
    // 2. The entity's own Wikidata image, if the QID really is this place.
    const ent = row.wikidata_qid ? p18.get(row.wikidata_qid) : null
    if (!pick && ent?.files.length) {
      const far = point && ent.point && km(point, ent.point) > MAX_KM[row.t]
      if (far) stats.qid_far++
      else {
        const infos = await imageInfo(ent.files)
        pick = ent.files.map((f) => infos.get(`File:${f}`) ?? infos.get(f)).find((info) => usable(info, used)) ?? null
        if (pick) method = 'wikidata_P18_own_qid'
      }
    }
    // 3. A geotagged Commons photo near the row whose title names the place.
    if (!pick && point && row.t !== 'country') {
      // Right place is not enough: a cargo bike in Oldenburg is not a photo of Oldenburg.
      const titles = (await geoFiles(point, GEO_RADIUS_M[row.t])).filter((t) => titleNames(t, row.name) && SCENIC.test(t))
      const infos = await imageInfo(titles)
      pick = titles.map((t) => infos.get(t)).find((info) => usable(info, used)) ?? null
      if (pick) method = 'commons_geotag_and_title_names_place'
    }
    // 4. Countries and villages only: a Commons file whose title names the place
    //    (a village with its city). Small sets, reviewed by eye before applying.
    if (!pick && row.t !== 'city') {
      const city = row.t === 'village' ? cityName.get(row.city_id) : null
      const q = `intitle:"${row.name}"${city ? ` "${city}"` : ''} filemime:image/jpeg -map -flag -logo`
      const titles = (await searchFiles(q)).filter((t) => titleNames(t, row.name) && !QUEER_TOKEN.test(t))
      const infos = await imageInfo(titles)
      pick = titles.map((t) => infos.get(t)).find((info) => usable(info, used) && info.width >= 1600) ?? null
      if (pick) method = 'commons_title_names_place'
    }
    if (!pick) { stats.miss++; continue }

    for (const k of photoKeys(pick.thumb)) used.add(k)
    const queer = method.startsWith('commons_title_names_place_and_queer')
    stats[queer ? 'queer' : method.startsWith('wikidata') ? 'p18' : method.includes('geotag') ? 'geo' : 'search']++
    const meta = {
      source: 'wikimedia', source_id: pick.title.replace(/^File:/, ''), thumbnail: pick.thumb,
      alt: pick.desc || pick.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, '').replace(/_/g, ' '),
      photographer: pick.artist || null, photographer_url: pick.page, license: pick.license || null,
      license_url: pick.licenseUrl, width: pick.width, height: pick.height, has_queer_content: queer,
      photo_verification: { method, qid: row.wikidata_qid ?? null, actor: 'backfill-place-photos', at: new Date().toISOString() },
    }
    const prov = {
      source: 'wikimedia', source_url: pick.page, source_identity: `commons:${meta.source_id}`,
      license: pick.license || 'unknown', retrieved_at: meta.photo_verification.at, confidence: method.startsWith('wikidata') ? 0.95 : 0.85,
    }
    const table = row.t === 'country' ? 'countries' : row.t === 'city' ? 'cities' : 'queer_villages'
    fs.appendFileSync(path.join(OUT, `${row.t}.sql`), `update public.${table} set image_url = ${sqlLit(pick.thumb)}, image_metadata = coalesce(image_metadata,'{}'::jsonb) || ${sqlLit(JSON.stringify(meta))}::jsonb, field_provenance = coalesce(field_provenance,'{}'::jsonb) || jsonb_build_object('image_url', ${sqlLit(JSON.stringify(prov))}::jsonb) where id = ${sqlLit(row.id)} and image_url is null${row.t === 'city' ? " and coalesce(curated_image_url, '') = ''" : ''};\n`)
    if (i % 100 === 0) console.error(`${i}/${targets.length}`, stats)
    } catch (e) {
      stats.miss++
      console.error(`skip ${row.t} ${row.name}: ${e.message.slice(0, 120)}`)
    }
  }
  console.error('done', stats)
}

/** Significant words (4+ letters) two titles have in common. */
export function sharedWords(a, b) {
  const words = (x) => new Set(norm(String(x).replace(/^File:/, '').replace(/\.[a-z]+$/i, '')).split(' ').filter((w) => w.length >= 4))
  const wb = words(b)
  return [...words(a)].filter((w) => wb.has(w)).length
}

function metaFor(pick, method, qid) {
  return {
    source: 'wikimedia', source_id: pick.title.replace(/^File:/, ''), thumbnail: pick.thumb,
    alt: pick.desc || pick.title.replace(/^File:/, '').replace(/\.[a-z]+$/i, '').replace(/_/g, ' '),
    photographer: pick.artist || null, photographer_url: pick.page, license: pick.license || null,
    license_url: pick.licenseUrl, width: pick.width, height: pick.height, has_queer_content: false,
    photo_verification: { method, qid, actor: 'backfill-place-photos', at: new Date().toISOString() },
  }
}

async function landmarks() {
  const rows = await rest('geo_places',
    'id,name,image_url,image_metadata,latitude,longitude,geo_landmark_profiles!inner(needs_review)&place_type=eq.landmark&duplicate_of_id=is.null&geo_landmark_profiles.needs_review=eq.false')
  const used = new Set()
  for (const t of ['countries', 'cities', 'queer_villages'])
    for (const r of await rest(t, 'image_url,image_metadata')) if (r.image_url) for (const k of photoKeys(r.image_url, r.image_metadata)) used.add(k)
  for (const r of rows) if (r.image_url) for (const k of photoKeys(r.image_url, r.image_metadata)) used.add(k)
  const titleOf = args['wiki-titles'] ? JSON.parse(fs.readFileSync(args['wiki-titles'], 'utf8')) : {}
  const targets = rows.filter((r) => !r.image_url).slice(0, LIMIT)
  const articles = await wikiArticles([...new Set(targets.map((r) => titleOf[r.name] ?? r.name))])
  const stats = { article: 0, geo: 0, miss: 0, far: 0 }
  const lines = []
  for (const row of targets) {
    try {
      const point = row.latitude != null && row.longitude != null ? [Number(row.latitude), Number(row.longitude)] : null
      let pick = null, method = null
      const art = articles.get(titleOf[row.name] ?? row.name)
      // The article must be about this place: both sides geolocated and within 1 km, or,
      // where either side has no coordinates, the article IS the landmark's own article
      // (same name) or the file title shares three significant words with the landmark.
      // A list article's lead image (a map, another memorial) fails both.
      if (art) {
        const located = point && art.point
        if (located && km(point, art.point) > MAX_KM.landmark) stats.far++
        else {
          const info = (await imageInfo([art.file])).get(`File:${art.file}`)
          const ok = located || norm(art.article) === norm(row.name) || sharedWords(info?.title ?? '', row.name) >= 3
          if (ok && usable(info, used, 'landmark')) {
            pick = info
            method = located ? 'wikipedia_article_image_within_1km' : 'wikipedia_own_article_image'
          }
        }
      }
      if (!pick && point) {
        const titles = (await geoFiles(point, GEO_RADIUS_M.landmark)).filter((t) => titleNames(t, row.name))
        const infos = await imageInfo(titles)
        pick = titles.map((t) => infos.get(t)).find((info) => usable(info, used, 'landmark')) ?? null
        if (pick) method = 'commons_geotag_and_title_names_landmark'
      }
      if (!pick) { stats.miss++; continue }
      for (const k of photoKeys(pick.thumb)) used.add(k)
      stats[method.startsWith('wikipedia') ? 'article' : 'geo']++
      const meta = metaFor(pick, method, null)
      meta.article = art?.article ?? null
      lines.push(`update public.geo_places set image_url = ${sqlLit(pick.thumb)}, image_metadata = coalesce(image_metadata,'{}'::jsonb) || ${sqlLit(JSON.stringify(meta))}::jsonb where id = ${sqlLit(row.id)} and place_type = 'landmark' and image_url is null;`)
    } catch (e) {
      stats.miss++
      console.error(`skip landmark ${row.name}: ${e.message.slice(0, 120)}`)
    }
  }
  fs.writeFileSync(path.join(OUT, 'landmark.sql'), lines.join('\n') + '\n')
  console.error(`landmarks: ${targets.length} without photo`, stats)
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1) })
