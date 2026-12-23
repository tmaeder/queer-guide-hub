import {DuckDBInstance} from '@duckdb/node-api'
import {parseAddress,validPoint} from './match.mjs'

export function addressBounds(rows) {
  const boxes=new Map(),wholeCountries=new Set()
  for(const row of rows) {
    if(!parseAddress(row)||!/^[A-Z]{2}$/.test(row.country_code||''))continue
    const latitude=Number(row.city_latitude),longitude=Number(row.city_longitude)
    if(row.city_latitude==null||row.city_longitude==null||!validPoint({latitude,longitude})) {
      wholeCountries.add(row.country_code);continue
    }
    const south=Math.max(-90,latitude-0.5),north=Math.min(90,latitude+0.5)
    const delta=Math.min(180,0.5/Math.max(0.000001,Math.cos(Math.max(Math.abs(south),Math.abs(north))*Math.PI/180)))
    const west=longitude-delta,east=longitude+delta
    const spans=delta===180?[[-180,180]]:west< -180?[[west+360,180],[-180,east]]:east>180?[[west,180],[-180,east-360]]:[[west,east]]
    for(const [left,right] of spans) {
      const box={country:row.country_code,south,north,west:left,east:right}
      boxes.set(JSON.stringify(box),box)
    }
  }
  return {boxes:[...boxes.values()].filter(box=>!wholeCountries.has(box.country)),wholeCountries:[...wholeCountries]}
}

function boundsFilter(rows) {
  const {boxes,wholeCountries}=addressBounds(rows)
  const conditions=wholeCountries.map(country=>`country='${country}'`)
  conditions.push(...boxes.map(box=>`(country='${box.country}' AND
    (bbox.xmin IS NULL OR (bbox.xmin BETWEEN ${box.west-0.0001} AND ${box.east+0.0001}
      AND bbox.ymin BETWEEN ${box.south-0.0001} AND ${box.north+0.0001})))`))
  return conditions.join(' OR ')||'false'
}

export async function latestRelease() {
  const response=await fetch('https://stac.overturemaps.org/catalog.json',{
    headers:{'User-Agent':'queer.guide/location-quality (https://queer.guide)'},signal:AbortSignal.timeout(30000)})
  if (!response.ok) throw new Error(`Overture catalogue unavailable (${response.status})`)
  const catalogue=await response.json()
  const release=String(catalogue.latest || '')
  if (!/^20\d{2}-\d{2}-\d{2}\.\d+$/.test(release)) throw new Error('Overture latest release missing; no data changed')
  return release
}

export async function addressCandidates(rows,release) {
  if (!/^20\d{2}-\d{2}-\d{2}\.\d+$/.test(release)) throw new Error('Invalid release')
  const keys=new Map()
  for (const row of rows) {
    const parsed=parseAddress(row)
    for (const street_key of parsed?.street_keys || []) {
      const key={country:row.country_code,number_key:parsed.number_key,street_key}
      keys.set(JSON.stringify(key),key)
    }
  }
  if (!keys.size) return []
  const instance=await DuckDBInstance.create(':memory:',{
    custom_user_agent:'queer.guide/location-quality (https://queer.guide)',
    memory_limit:'3GB',threads:'2',...(process.env.TMPDIR?{temp_directory:process.env.TMPDIR}:{})
  })
  const connection=await instance.connect()
  try {
    await connection.run("INSTALL httpfs; LOAD httpfs; INSTALL spatial; LOAD spatial; SET http_retries=0; SET s3_region='us-west-2';")
    await connection.run(`CREATE TEMP TABLE targets AS SELECT DISTINCT
      value->>'country' country,value->>'number_key' number_key,value->>'street_key' street_key
      FROM json_each($targets::JSON)`,{targets:JSON.stringify([...keys.values()])})
    // One projected scan and hash join; separate global scans per city are prohibitively slow.
    const result=await connection.runAndReadAll(`WITH addresses AS (
      SELECT *,regexp_replace(replace(replace(lower(strip_accents(CASE WHEN country IN ('DE','AT','CH')
        THEN replace(replace(replace(lower(street),'ä','ae'),'ö','oe'),'ü','ue') ELSE street END)),
        'ß','ss'),'ς','σ'),'[^\\p{L}\\p{N}]','','g') street_key,
        regexp_replace(lower(number),'\\s','','g') number_key
      FROM read_parquet('s3://overturemaps-us-west-2/release/${release}/theme=addresses/type=address/*')
      WHERE country IN (SELECT country FROM targets)
        AND (${boundsFilter(rows)})
    ) SELECT a.id,a.country,a.number,a.street,a.postcode,
      a.postal_city locality,a.address_levels[-1].value administrative_locality,
      ST_X(a.geometry) longitude,ST_Y(a.geometry) latitude,to_json(a.sources) sources
      FROM addresses a JOIN targets t USING(country,number_key,street_key)
      LIMIT 1000001`)
    const points=result.getRowObjectsJson()
    if (points.length>1000000) throw new Error('Too many address candidates; no data changed')
    return points.map(point=>({...point,sources:typeof point.sources==='string'?JSON.parse(point.sources):point.sources}))
  } finally { connection.closeSync(); instance.closeSync() }
}
