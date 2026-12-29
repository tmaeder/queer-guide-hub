export interface VenuePostalContext {
  action: 'drop' | 'hold' | 'refresh' | 'not_due' | 'geocode'
  snapshot: string | null
  latitude?: number | string
  longitude?: number | string
  country_code?: string
  reason?: string
}
export interface VenuePostalResult {
  action: string
  filled: number
  extras: number
}
export interface VenueReverseResult {
  postcode: string | null
  state: string | null
  countrycode: string | null
}
/** A guarded venue read is immediately followed by reverse only when current
 * context permits it. Re-read after the request and bind the original snapshot
 * again during the atomic native write; stale responses are never reused. */
export async function runVenuePostalJob(deps: {
  read: () => Promise<VenuePostalContext>
  reverse: (lat:number,lng:number)=>Promise<VenueReverseResult|null>
  commit: (snapshot:string,geo:VenueReverseResult|null,providerResult:boolean)=>Promise<VenuePostalResult>
}):Promise<VenuePostalResult> {
  const skipped:VenuePostalResult={action:'changed',filled:0,extras:0}
  const reconcile=(context:VenuePostalContext)=>context.snapshot && context.action!=='geocode' && context.action!=='not_due'
    ? deps.commit(context.snapshot,null,false) : Promise.resolve(skipped)
  const initial=await deps.read()
  if(initial.action!=='geocode')return reconcile(initial)
  const lat=Number(initial.latitude),lng=Number(initial.longitude)
  if(!initial.snapshot || initial.latitude==null || initial.longitude==null || !Number.isFinite(lat)||!Number.isFinite(lng)||Math.abs(lat)>90||Math.abs(lng)>180 || !initial.country_code) return skipped
  const geo=await deps.reverse(lat,lng)
  const fresh=await deps.read()
  if(fresh.action!=='geocode')return reconcile(fresh)
  if(fresh.snapshot!==initial.snapshot)return skipped
  return deps.commit(initial.snapshot,geo,true)
}
