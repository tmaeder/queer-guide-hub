-- Recovered verbatim from the live migration ledger; already applied to production.
-- Reject unrelated simultaneous titles before expensive identity evaluation.
create or replace function api_private.event_identity_pairs()
returns table(a_id uuid,b_id uuid,a_title text,b_title text,is_auto boolean,conf numeric,reason text,dm double precision,
 aq numeric,af boolean,ac timestamptz,bq numeric,bf boolean,bc timestamptz)
language sql stable set search_path='' as $$
 with anchors as materialized (
  select * from api_private.content_identity_cache where entity_type='event'
   and (nullif(current_setting('app.dedup_anchor_ids',true),'') is null
     or entity_id=any(current_setting('app.dedup_anchor_ids',true)::uuid[]))
  order by entity_id limit 1000
 ), pairs as materialized (
  select a.entity_id aid,b.entity_id bid,a.document ad,b.document bd
  from anchors a join api_private.content_identity_cache b on b.entity_type='event' and a.city_id=b.city_id
   and a.entity_id<>b.entity_id and a.start_date=b.start_date
   and (a.name_key=b.name_key or a.core_tokens && b.core_tokens
    or exists(select 1 from api_private.event_verified_title_aliases v where v.city_id=a.city_id
      and v.venue_key=coalesce(a.venue_id::text,nullif(public.dedup_despace(a.document->>'venue_name'),''))
      and v.a_key=least(a.name_key,b.name_key) and v.b_key=greatest(a.name_key,b.name_key)))
  union
  select a.entity_id,b.entity_id,a.document,b.document
  from anchors a join api_private.content_identity_cache b on b.entity_type='event' and a.city_id=b.city_id
   and a.entity_id<>b.entity_id and b.start_date between a.start_date-interval '31 days' and (a.document->>'end_date')::timestamptz
   and (a.document->>'end_date')::timestamptz-a.start_date between interval '20 hours' and interval '31 days'
   and (b.document->>'end_date')::timestamptz-b.start_date between interval '20 hours' and interval '31 days'
   and (b.document->>'end_date')::timestamptz>=a.start_date and a.core_tokens && b.core_tokens
 ), decided as materialized (
  select *,api_private.event_identity_reason(ad,bd) why from pairs
 ) select aid,bid,ad->>'title',bd->>'title',why in ('festival_identity_range','event_identity_instant','event_verified_alias'),
 case when why in ('festival_identity_range','event_identity_instant','event_verified_alias') then 0.96 else 0.84 end::numeric,
 why,null::double precision,
 case when ad->>'parent_event_id' is not null then 1000000000 else 0 end+coalesce((ad->>'quality_score')::numeric,0)+least(31,greatest(0,extract(epoch from (ad->>'end_date')::timestamptz-(ad->>'start_date')::timestamptz)/86400))*1000,
 (ad->>'is_featured')::boolean,(ad->>'created_at')::timestamptz,
 case when bd->>'parent_event_id' is not null then 1000000000 else 0 end+coalesce((bd->>'quality_score')::numeric,0)+least(31,greatest(0,extract(epoch from (bd->>'end_date')::timestamptz-(bd->>'start_date')::timestamptz)/86400))*1000,
 (bd->>'is_featured')::boolean,(bd->>'created_at')::timestamptz
 from decided where why is not null limit 1200
$$;

alter function api_private.run_dedup_truth_sweep(text,text,integer) set jit='off';


