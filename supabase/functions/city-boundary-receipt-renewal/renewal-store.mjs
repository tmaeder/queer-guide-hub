// Deno edge runtime (existing outxout-official-dates/store.ts connection pattern).
import postgres from 'npm:postgres@3.4.7';
import {fetchBounded,BKG_META,PDOK_META} from './renewal-verifier.mjs';
const SOURCE={'CH':'https://docs.geo.admin.ch/access-data/identify-features.html','DE':BKG_META,'NL':PDOK_META};
export function connectRenewal(){const url=Deno.env.get('SUPABASE_DB_URL');if(!url)throw Error('DB connection unavailable');return postgres(url,{max:1,prepare:false,idle_timeout:5,connect_timeout:10,connection:{application_name:'city-boundary-receipt-renewal',statement_timeout:15000}})}
export function renewalDeps(db){return {
 fetcher:fetchBounded,
 async claim(){const [r]=await db`SELECT api_private.claim_city_boundary_renewal() claimed`;return r.claimed===true},
 async read(ids){
  // No request-body IDs: caller uses immutable exact manifest. No personal or private rows.
  return db`SELECT c.id::text "cityId",c.latitude::text lat,c.longitude::text lon,k.code country,c.region_code region,
   c.duplicate_of_id IS NULL AND c.shell_status='real' canonical,c.seo_indexable "seoIndexable",
   ac.id::text "caseId",ac.fingerprint "caseFingerprint",ac.item->>'id' "nativeId",
   ac.item#>>'{meta,details,evidence}' "nativeEvidence",ac.active,
   ac.item#>>'{meta,details,restricted}' IS DISTINCT FROM 'false' restricted,
   d.id::text "decisionId",d.decision,d.actor_kind "actorKind",d.actor_id IS NOT NULL "hasActor",d.decided_at::text "decisionAt",
   case when d.decision='reject' AND NOT ac.active then 'rejected' else 'pending' end "nativeStatus",
   rc.case_id::text "receiptCaseId",rc.edition "receiptEdition",rc.evidence "receiptEvidence",
   ob.edition "latestObservedEdition",ob.first_seen::text "firstObservedAt"
   FROM public.cities c JOIN public.countries k ON k.id=c.country_id
   JOIN LATERAL (SELECT * FROM api_private.city_boundary_review_receipts r WHERE r.city_id=c.id ORDER BY r.created_at DESC,r.id DESC LIMIT 1) rc ON true
   JOIN LATERAL (SELECT a.* FROM public.admin_review_cases a WHERE a.review_queue_type='general-review'
    AND a.item->>'entity_id'=c.id::text AND a.item->>'entity_table'='cities' AND a.item#>>'{meta,review_type}'='city_link_conflict'
    AND a.item#>'{meta,details,member_type}' IS NULL ORDER BY a.created_at DESC,a.id DESC LIMIT 1) ac ON true
   LEFT JOIN LATERAL (SELECT z.* FROM public.admin_review_decisions z WHERE z.item_id::text=ac.item->>'id' AND z.queue_key='general-review' ORDER BY z.decided_at DESC,z.id DESC LIMIT 1) d ON true
   LEFT JOIN LATERAL (SELECT z.edition,(SELECT min(y.checked_at) FROM api_private.city_boundary_source_observations y WHERE y.provider=z.provider AND y.edition=z.edition) first_seen
     FROM api_private.city_boundary_source_observations z WHERE z.provider=rc.provider ORDER BY z.checked_at DESC,z.id DESC LIMIT 1) ob ON true
   WHERE c.id=ANY(${ids}::uuid[]) AND c.seo_indexable AND c.duplicate_of_id IS NULL`.then(rows=>rows.map(r=>({...r,decisionId:r.decisionId===null?null:Number(r.decisionId)})))},
 async commit(batch){return db.begin(async tx=>{
  // Commit source observation and per-point result together. On crash rolls back provider freshness.
  await tx`SELECT api_private.record_city_boundary_source_observation(${batch.provider},${batch.edition},${batch.checkedAt}::timestamptz,${batch.validUntil}::timestamptz,${SOURCE[batch.country]},${batch.verified})`;
  const counts={renewed:0,invalidated:0,held:0};
  for(const o of batch.outcomes){const r=o.r;
   if(o.state==='draft_renewal'&&batch.verified){
    const validUntil=new Date(Date.parse(o.verifiedAt)+30*86400000).toISOString();
    try{await tx.savepoint(async sp=>{await sp`SELECT api_private.admit_city_boundary_review_receipt(${r.cityId}::uuid,${r.caseId}::uuid,${r.caseFingerprint},${r.decisionId}::bigint,${r.country},${r.region},${r.lat}::numeric,${r.lon}::numeric,${r.provider},${o.version},${r.feature},${o.url},${o.sha256},${o.verifiedAt}::timestamptz,${validUntil}::timestamptz)`});counts.renewed++;continue}
    catch{ /* no source/decision mismatch may remain silently valid */ }
   }
   const reason=o.state==='review_required'?'edition_changed':o.reason==='official_source_unavailable'?'unavailable':o.reason==='native_binding_changed'?'identity_changed':'contradictory';
   // If initial seed missing, invalidation raises => source observation rolls back, fail closed.
   await tx`SELECT api_private.invalidate_city_boundary_receipt(${r.cityId}::uuid,${r.provider},${batch.checkedAt}::timestamptz,${reason})`;
   counts.invalidated++;
  }
  return counts;
 })},
 async finish(status,s){await db`SELECT api_private.finish_city_boundary_renewal(${status},${s.renewed},${s.invalidated},${s.held},${s.sourceUnavailable})`}
}}
