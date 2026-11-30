-- Review autonomy, arms 7-8: venue category guesses and foursquare staging.
--
-- Measured 2026-11-30:
--   237 venue-category cases: infer_v2 guesses, almost all at confidence 0.50
--       ("Escrime Club Paris" -> club at 0.24 is a fencing club). CLAUDE.md records
--       the name-inference tier as unreliable outside bar/sauna/community_center and
--       club guesses as 60% wrong; sauna/cruising assert a sexual venue type.
--   268 foursquare staging rows: a generic POI feed. Rows tagged "gay bar" are real
--       queer venues (Chicago Eagle, The SoFo Tap); untagged rows are name-match noise
--       ("Dragão de Prata" jewelry, a sculpture named Dragó matched "drag").
--
-- Rules:
--   category: accept a guess at >= 0.8 unless it is sauna/cruising/club or the venue
--     is safety-gated; otherwise reject the guess and keep the current category.
--     Uses the existing decide_venue_category (rejection keeps the key, so the
--     engine never re-suggests it).
--   foursquare: approve when the source tags carry a queer-scene marker; reject the rest.
--   geography: a verification marked 'stale' is re-run with geo_cms_verify. Measured:
--     76 of 80 stale cases pass on re-check (country_checked); 'review' ones do not
--     (78 of 80 stay review) and are left alone. Nothing is dismissed: a case closes
--     only when the existing verifier passes, the rule admin_review_action enforces.
set local lock_timeout='5s';

create or replace function api_private.run_review_autonomy_venues(p_batch integer default 300, p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 v_limit integer := greatest(0, least(1000, coalesce(p_batch,0)));
 v_cat_ok integer := 0; v_cat_rej integer := 0; v_fsq_ok integer := 0; v_fsq_rej integer := 0;
 v_geo_checked integer := 0; v_geo_passed integer := 0; v_geo text;
 v_accept boolean; v_queer boolean; v_after jsonb; r record;
begin
 if not pg_try_advisory_xact_lock(hashtext('review_autonomy_venues')) then return '{"skipped":"already_running"}'; end if;
 if exists(select 1 from public.admin_automations where slug='review_autonomy' and not enabled) then
  return '{"skipped":"paused"}'; end if;

 for r in select v.id, v.safety_gated, v.enrichment_status->'category_backfill' p from public.venues v
  where v.duplicate_of_id is null and v.closed_at is null and coalesce(v.review_status,'')<>'archived'
   and v.enrichment_status->'category_backfill'->>'status'='review'
  order by v.id limit v_limit for update skip locked
 loop
  v_accept := not coalesce(r.safety_gated,false)
   and coalesce((r.p->>'confidence')::numeric,0) >= 0.8
   and r.p->>'suggested' is not null
   and r.p->>'suggested' not in ('sauna','cruising','club');
  if v_accept then v_cat_ok := v_cat_ok+1; else v_cat_rej := v_cat_rej+1; end if;
  if not p_dry_run then
   perform public.decide_venue_category(r.id, v_accept, null,
    'auto-autonomy:v1 '||case when v_accept then 'guess accepted at '||(r.p->>'confidence')
     else 'guess not evidence (confidence '||coalesce(r.p->>'confidence','?')||', '||coalesce(r.p->>'suggested','?')||'); category kept' end);
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('venue',r.id,'autonomy_venue_category_'||case when v_accept then 'accepted' else 'rejected' end,
    jsonb_build_object('category_backfill',r.p), jsonb_build_object('accepted',v_accept));
  end if;
 end loop;

 for r in select s.* from public.ingestion_staging s
  where s.review_status='pending_review' and s.disposition='pending' and s.source_type='foursquare'
   and s.target_table='venues' and s.reviewed_by is null and s.reviewed_at is null
  order by s.created_at, s.id limit v_limit for update skip locked
 loop
  v_queer := coalesce(r.normalized_data->>'tags','') ~* '\m(gay|lesbian|queer|lgbt[a-z+]*|bisexual|transgender|drag (bar|club|show))\M';
  if v_queer then v_fsq_ok := v_fsq_ok+1; else v_fsq_rej := v_fsq_rej+1; end if;
  if not p_dry_run then
   update public.ingestion_staging set
    review_status=case when v_queer then 'approved' else 'rejected' end,
    disposition=case when v_queer then disposition else 'rejected' end,
    reviewed_at=now(), updated_at=now(),
    review_notes='auto-autonomy:v1 foursquare '||case when v_queer then 'approved: queer-scene source tag'
     else 'rejected: no queer-scene source tag' end
   where id=r.id returning to_jsonb(ingestion_staging) into v_after;
   insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
   values('ingestion_staging',r.id,'autonomy_foursquare_'||case when v_queer then 'approved' else 'rejected' end,to_jsonb(r),v_after);
  end if;
 end loop;

 if not p_dry_run then
  for r in select v.place_id from public.geo_cms_verifications v
   where v.status='stale' order by v.checked_at nulls first, v.place_id limit least(v_limit,100)
  loop
   v_geo := public.geo_cms_verify(r.place_id)->>'verification_status';
   v_geo_checked := v_geo_checked+1;
   if v_geo not in ('review','missing','stale') then v_geo_passed := v_geo_passed+1; end if;
  end loop;
 end if;

 return jsonb_build_object('dry_run',p_dry_run,'category_accepted',v_cat_ok,'category_rejected',v_cat_rej,
  'foursquare_approved',v_fsq_ok,'foursquare_rejected',v_fsq_rej,'geography_rechecked',v_geo_checked,'geography_passed',v_geo_passed);
end $fn$;

revoke all on function api_private.run_review_autonomy_venues(integer,boolean) from public, anon, authenticated;
grant execute on function api_private.run_review_autonomy_venues(integer,boolean) to service_role;

select cron.schedule('review_autonomy_venues', '1-59/5 * * * *',
 'set statement_timeout=''110s''; select api_private.run_review_autonomy_venues(300,false);');

do $verify$ begin
 if has_function_privilege('authenticated','api_private.run_review_autonomy_venues(integer,boolean)','EXECUTE') then
  raise exception 'venue autonomy is client-callable'; end if;
 if (api_private.run_review_autonomy_venues(5, true)->>'dry_run')::boolean is not true then
  raise exception 'venue autonomy dry run failed'; end if;
end $verify$;
