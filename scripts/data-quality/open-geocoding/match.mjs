const words = value => String(value || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
export const normalize = value => words(value).replace(/ß/g, 'ss').replace(/ς/g, 'σ').replace(/[^\p{L}\p{N}]/gu, '')
export const numberKey = value => String(value || '').normalize('NFKC').toLowerCase().replace(/\s+/g, '')
export const postalKey = value => normalize(value).toUpperCase()
const generic = new Set(['street','road','route','rue','strasse','avenue','calle','via','weg','strada'])
const suffixes = [['street','st'],['road','rd'],['avenue','ave'],['boulevard','blvd'],['drive','dr'],['lane','ln'],['court','ct'],['place','pl'],['square','sq'],['terrace','ter'],['highway','hwy']]
const english = new Set(['US','CA','GB','AU','NZ','IE','ZA','IN'])
export function streetKeys(value, country) {
  let text = String(value || '').trim()
  if (['DE','CH','AT'].includes(country)) text = text.toLowerCase().replace(/ä/g,'ae').replace(/ö/g,'oe').replace(/ü/g,'ue')
  const keys = new Set([normalize(text)])
  if (['DE','CH','AT'].includes(country) && /(?:strasse|straße|str\.?)$/i.test(text)) {
    keys.add(normalize(text.replace(/(?:strasse|straße|str\.?)$/i, 'str')))
    keys.add(normalize(text.replace(/(?:strasse|straße|str\.?)$/i, 'strasse')))
  }
  if (english.has(country)) {
    const tokens = text.replace(/\./g,'').split(/\s+/)
    const position = /^(?:N|S|E|W|NE|NW|SE|SW)$/i.test(tokens.at(-1)) ? tokens.length-2 : tokens.length-1
    const pair = suffixes.find(pair => pair.includes(tokens[position]?.toLowerCase()))
    for (const suffix of pair || []) {
      const alternative = [...tokens]; alternative[position] = suffix
      keys.add(normalize(alternative.join(' ')))
    }
  }
  return [...keys].filter(key => key.length >= 3 && !generic.has(key))
}
export function parseAddress(row) {
  const country = row.country_code
  const parsed = []
  const add = (street, number) => {
    const keys = streetKeys(street, country), key = numberKey(number)
    if (!keys.length || !/^\d[\p{L}\p{N}./-]*$/u.test(key)) return
    if (postalKey(key) === postalKey(row.postal_code) || (row.city_aliases || []).some(city => normalize(city) === normalize(street))) return
    parsed.push({number_key:key,street_keys:keys})
  }
  if (row.street && row.house_number) add(row.street,row.house_number)
  else {
    for (let segment of String(row.address || '').split(/[,\n]/).slice(0,3)) {
      if (normalize(segment) === normalize(row.name)) continue
      segment = segment.replace(/\s+(?:apt|apartment|unit|suite|ste|floor)\b.*$/i,'').replace(/\s+#\s*\S.*$/,'').trim()
      const first = segment.match(/^(\d+(?:[A-Za-z]{1,4})?(?:[/-][\dA-Za-z]+)?)\s+(.+)$/u)
      const last = segment.match(/^(.+?)\s+(\d+(?:[A-Za-z]{1,4})?(?:[/-][\dA-Za-z]+)?)$/u)
      if (first) add(first[2],first[1])
      if (last) add(last[1],last[2])
    }
  }
  const unique = new Map(parsed.map(p => [p.number_key+'|'+p.street_keys[0],p]))
  return unique.size === 1 ? [...unique.values()][0] : null
}
export function validPoint(point) {
  return Number.isFinite(point.latitude) && Number.isFinite(point.longitude) && Math.abs(point.latitude)<=90 && Math.abs(point.longitude)<=180
    && !(point.latitude===0 && point.longitude===0)
}
export function distance(a,b) {
  const rad = Math.PI/180, dlat=(b.latitude-a.latitude)*rad, dlon=(b.longitude-a.longitude)*rad
  const value = Math.sin(dlat/2)**2+Math.cos(a.latitude*rad)*Math.cos(b.latitude*rad)*Math.sin(dlon/2)**2
  return 6371000*2*Math.atan2(Math.sqrt(value),Math.sqrt(Math.max(0,1-value)))
}
const samePostal = (a,b,country) => a===b || (country==='US' && a.slice(0,5)===b.slice(0,5) && a.length>=5 && b.length>=5)
export function selectAddressPoint(row, points, accepted=()=>true) {
  if (row.safety_gated || row.gated_location_private || row.high_risk || row.duplicate_of_id || row.review_status==='archived') return {outcome:'blocked_by_policy'}
  const parsed = parseAddress(row)
  if (!parsed || !/^[A-Z]{2}$/.test(row.country_code || '')) return {outcome:'insufficient_address'}
  const center = {latitude:Number(row.city_latitude),longitude:Number(row.city_longitude)}
  const cityKnown = row.city_latitude!=null && row.city_longitude!=null && validPoint(center)
  const postal = postalKey(row.postal_code), aliases = new Set((row.city_aliases || []).map(normalize).filter(Boolean))
  const hits = points.filter(point => {
    if (point.country!==row.country_code || !validPoint(point) || numberKey(point.number)!==parsed.number_key
      || !streetKeys(point.street,row.country_code).some(key=>parsed.street_keys.includes(key))) return false
    if (cityKnown && distance(center,point)>50000) return false
    if (postal) return samePostal(postal,postalKey(point.postcode),row.country_code)
    return cityKnown && [point.locality,point.administrative_locality].some(name=>aliases.has(normalize(name)))
  })
  if (!hits.length) return {outcome:'no_verified_match'}
  if (hits.some(a=>hits.some(b=>distance(a,b)>25))) return {outcome:'ambiguous_address'}
  const postcodes = new Set(hits.map(p=>postalKey(p.postcode)).filter(Boolean).map(p=>row.country_code==='US'?p.slice(0,5):p))
  if (!postal && postcodes.size>1) return {outcome:'ambiguous_postcode'}
  // All hits are the same address within 25 m: take one whose license is accepted.
  const hit = [...hits].sort((a,b)=>Number(accepted(b))-Number(accepted(a)) || String(a.id).localeCompare(String(b.id)))[0]
  // The city's midpoint is a stand-in, not a position the address point could conflict with.
  const standIn = row.city_centroid===true
  const hasLat = row.latitude!=null && !standIn, hasLon = row.longitude!=null && !standIn
  if (hasLat && hasLon) {
    if (!validPoint({latitude:Number(row.latitude),longitude:Number(row.longitude)})
      || distance({latitude:Number(row.latitude),longitude:Number(row.longitude)},hit)>50) return {outcome:'existing_coordinate_conflict'}
  } else if ((hasLat && Math.abs(Number(row.latitude)-hit.latitude)>0.000001)
    || (hasLon && Math.abs(Number(row.longitude)-hit.longitude)>0.000001)) return {outcome:'partial_coordinate_conflict'}
  const patch = {}
  if (!hasLat) patch.latitude=hit.latitude
  if (!hasLon) patch.longitude=hit.longitude
  if (!row.postal_code?.trim() && hit.postcode) patch.postal_code=row.country_code==='US'?String(hit.postcode).slice(0,5):hit.postcode
  return {outcome:'matched',patch,point:hit}
}
