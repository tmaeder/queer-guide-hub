// Deliberately conservative contract for the legacy operator backfill only.
// A locality, street or regional geocoder point is not a venue pin.
const norm = (value) =>
  String(value ?? '')
    .normalize('NFKC')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
const postal = (value) => norm(value).replace(/[^a-z0-9]/g, '');
const coordinate = (x) => typeof x === 'number' && Number.isFinite(x);
const text = (x) => typeof x === 'string' && !!x.trim();
export const lit = (s) => (s == null ? 'null' : `'${String(s).replace(/'/g, "''")}'`);
const uuid = (s) =>
  typeof s === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const hash = (s) => typeof s === 'string' && /^[0-9a-f]{32}$/i.test(s);

export function eligibleVenue(v) {
  return (
    !!v &&
    uuid(v.id) &&
    uuid(v.city_id) &&
    hash(v.snapshot) &&
    hash(v.city_snapshot) &&
    v.review_status === 'approved' &&
    v.seo_indexable === true &&
    v.safety_gated === false &&
    v.gated_location_private === false &&
    v.organization_id === null &&
    v.duplicate_of_id === null &&
    v.closed_at === null &&
    v.data_source !== 'refuge-restrooms' &&
    text(v.category) &&
    v.category !== 'cruising' &&
    text(v.name) &&
    text(v.address) &&
    text(v.city) &&
    text(v.street) &&
    text(v.house_number) &&
    norm(v.address).includes(norm(v.street)) &&
    norm(v.address)
      .split(/[^\p{L}\p{N}\-]+/u)
      .includes(norm(v.house_number)) &&
    postal(v.postal_code).length >= 3 &&
    /^[A-Z]{2}$/.test(v.country_code ?? '') &&
    norm(v.city) === norm(v.canonical_city) &&
    coordinate(v.city_lat) &&
    coordinate(v.city_lng) &&
    (v.city_lat !== 0 || v.city_lng !== 0) &&
    v.latitude == null &&
    v.longitude == null
  );
}

function distanceKm(aLat, aLng, bLat, bLng) {
  const rad = Math.PI / 180;
  const dLat = (aLat - bLat) * rad,
    dLng = (aLng - bLng) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLng / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}

export function exactPremiseCandidate(v, response) {
  if (!eligibleVenue(v) || !response?.ok || !Array.isArray(response.data?.features)) return null;
  const candidates = [];
  for (const feature of response.data.features) {
    const p = feature.properties ?? {},
      coords = feature.geometry?.coordinates;
    // Photon type is its address layer, not the OSM category. A house-level
    // response must also be supported by exact independent address components.
    if (
      feature.geometry?.type !== 'Point' ||
      !Array.isArray(coords) ||
      coords.length !== 2 ||
      norm(p.type) !== 'house' ||
      norm(p.osm_key) === 'boundary'
    )
      continue;
    const [lng, lat] = coords;
    if (
      !coordinate(lat) ||
      !coordinate(lng) ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180 ||
      (Math.abs(lat) < 0.001 && Math.abs(lng) < 0.001)
    )
      continue;
    if (
      norm(p.countrycode) !== norm(v.country_code) ||
      norm(p.city) !== norm(v.city) ||
      postal(p.postcode) !== postal(v.postal_code) ||
      norm(p.street) !== norm(v.street) ||
      norm(p.housenumber) !== norm(v.house_number)
    )
      continue;
    // A named competing business is not the same premises. Unnamed address
    // points are accepted only from explicit building/house OSM features.
    if (
      text(p.name)
        ? norm(p.name) !== norm(v.name)
        : !(
            norm(p.osm_key) === 'building' ||
            (norm(p.osm_key) === 'place' && norm(p.osm_value) === 'house')
          )
    )
      continue;
    const distance = distanceKm(lat, lng, v.city_lat, v.city_lng);
    if (distance > 25 || distance < 0.001) continue;
    const osmType = String(p.osm_type ?? '').toUpperCase(),
      osmId = String(p.osm_id ?? '');
    if (
      !/^[NWR]$/.test(osmType) ||
      !/^\d+$/.test(osmId) ||
      !['self', 'komoot'].includes(response.upstream)
    )
      continue;
    candidates.push({
      lat: Number(lat.toFixed(8)),
      lng: Number(lng.toFixed(8)),
      source: `script:photon-premise-v2:${response.upstream}:${osmType}:${osmId}`,
    });
  }
  // Even two otherwise identical exact records may represent distinct premises.
  return candidates.length === 1 ? candidates[0] : null;
}

// The injectable boundary is tested without real network or database calls.
export async function requestExactPremise(v, { readCurrent, search }) {
  if (!eligibleVenue(v)) return null;
  const rows = await readCurrent(currentSql(v));
  if (!Array.isArray(rows) || rows.length !== 1 || !eligibleVenue(rows[0])) return null;
  const current = rows[0];
  if (
    current.id !== v.id ||
    current.snapshot !== v.snapshot ||
    current.city_snapshot !== v.city_snapshot
  )
    return null;
  const query = [
    current.name,
    current.street,
    current.house_number,
    current.postal_code,
    current.city,
  ].join(', ');
  const response = await search(query, {
    limit: 5,
    countryCode: current.country_code,
    lat: current.city_lat,
    lon: current.city_lng,
  });
  return exactPremiseCandidate(current, response);
}

// This also runs in SQL before any external request and again under the row lock
// at write time. No protected locations reach either Photon or its fallback.
const eligible = `v.duplicate_of_id is null and v.review_status='approved' and v.seo_indexable is true
 and v.safety_gated is false and v.gated_location_private is false and v.category is not null and v.category<>'cruising'
 and v.closed_at is null and v.organization_id is null
 and not exists(select 1 from public.organizations o where o.primary_venue_id=v.id)
 and not exists(select 1 from public.events e where e.venue_id=v.id or e.organizer_id=v.id)
 and v.data_source is distinct from 'refuge-restrooms'
 and v.latitude is null and v.longitude is null and v.city_id=c.id and v.country_id=k.id and c.country_id=k.id
 and c.duplicate_of_id is null and c.shell_status='real' and c.field_provenance#>>'{city_place_audit,status}' is distinct from 'reference_only'
 and c.latitude is not null and c.longitude is not null and (c.latitude<>0 or c.longitude<>0)
 and lower(btrim(v.city))=lower(btrim(c.name)) and nullif(btrim(v.street),'') is not null and nullif(btrim(v.house_number),'') is not null
 and length(regexp_replace(coalesce(v.postal_code,''),'[^a-zA-Z0-9]','','g'))>=3
 and length(btrim(v.address))>12 and lower(btrim(v.address))<>lower(btrim(v.name)) and k.code ~ '^[A-Z]{2}$'`;
const joins = `public.venues v join public.cities c on c.id=v.city_id join public.countries k on k.id=v.country_id`;
const fields = `v.id,v.city_id,v.name,v.address,v.city,v.street,v.house_number,v.postal_code,v.category,v.review_status,v.seo_indexable,v.safety_gated,v.gated_location_private,v.organization_id,v.duplicate_of_id,v.closed_at,v.data_source,v.latitude,v.longitude,k.code country_code,c.name canonical_city,c.latitude::float8 city_lat,c.longitude::float8 city_lng,md5(to_jsonb(v)::text) snapshot,md5(to_jsonb(c)::text||to_jsonb(k)::text) city_snapshot`;
export function scanSql(after, limit) {
  if (!uuid(after) || !Number.isSafeInteger(limit) || limit < 1 || limit > 200)
    throw new Error('Invalid scan cursor');
  return `select ${fields} from ${joins} where ${eligible} and v.id>${lit(after)}::uuid order by v.id limit ${limit}`;
}
export function currentSql(v) {
  if (!eligibleVenue(v)) throw new Error('Ineligible geocode record');
  return `select ${fields} from ${joins} where ${eligible} and v.id=${lit(v.id)}::uuid and md5(to_jsonb(v)::text)=${lit(v.snapshot)} and md5(to_jsonb(c)::text||to_jsonb(k)::text)=${lit(v.city_snapshot)}`;
}

const ignored = `array['latitude','longitude','lat_f','lng_f','updated_at']`;
export function writeSql(rows) {
  if (!rows.length || rows.length > 100 || new Set(rows.map((r) => r.id)).size !== rows.length)
    throw new Error('Invalid geocode batch');
  const values = rows
    .map((r) => {
      if (
        !uuid(r.id) ||
        !hash(r.snapshot) ||
        !hash(r.city_snapshot) ||
        !coordinate(r.lat) ||
        !coordinate(r.lng) ||
        Math.abs(r.lat) > 90 ||
        Math.abs(r.lng) > 180 ||
        !/^script:photon-premise-v2:(self|komoot):[NWR]:\d+$/.test(r.source)
      )
        throw new Error('Invalid validated geocode');
      return `(${lit(r.id)}::uuid,${lit(r.snapshot)},${lit(r.city_snapshot)},${r.lat}::numeric,${r.lng}::numeric,${lit(r.source)})`;
    })
    .join(',');
  // Match the exact currently public row and city snapshots *under row locks*.
  // Audit uses UPDATE RETURNING, not submitted rows; abort the whole statement
  // if a native trigger changed the claimed coordinates or unrelated metadata.
  return `with input(id,snapshot,city_snapshot,lat,lng,source) as (values ${values}),
 locked as materialized (select v.id,v.latitude old_lat,v.longitude old_lng,v.city_id,i.lat,i.lng,i.source,to_jsonb(v)-${ignored} unchanged
 from ${joins} join input i on i.id=v.id where ${eligible}
 and md5(to_jsonb(v)::text)=i.snapshot and md5(to_jsonb(c)::text||to_jsonb(k)::text)=i.city_snapshot
 and public.haversine_m(i.lat,i.lng,c.latitude::numeric,c.longitude::numeric) between 1 and 25000
 order by v.id for update of v for share of c,k),
 updated as (update public.venues v set latitude=l.lat,longitude=l.lng,updated_at=now() from locked l where v.id=l.id
 returning v.id,v.latitude actual_lat,v.longitude actual_lng,v.city_id,l.old_lat,l.old_lng,l.lat,l.lng,l.source,
 (to_jsonb(v)-${ignored}) is not distinct from l.unchanged same_metadata),
 audited as (insert into public.venue_coord_fixes(venue_id,mode,old_lat,old_lng,new_lat,new_lng,city_id,source)
 select id,'regeocode',old_lat,old_lng,actual_lat,actual_lng,city_id,source from updated
 where actual_lat=lat and actual_lng=lng and same_metadata returning venue_id)
 select (select count(*)::int from updated) written,(select count(*)::int from audited) audited,
 1/(case when (select count(*) from updated)=(select count(*) from audited) then 1 else 0 end) atomic_guard;`;
}
