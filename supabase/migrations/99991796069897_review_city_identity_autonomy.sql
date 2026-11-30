-- Review autonomy, geography: settle city identities by evidence, archive empty non-places.
--
-- Measured 2026-11-30: ~1,370 cities carry cities.field_provenance.city_place_audit in
-- review / unresolved / non_city. geo_cms_classification_issue() forces every one of
-- them to verification 'review', so ~340 geography cases sit in "Needs you" and ~900
-- more wait in research. Nothing ever clears the audit:
--   * review-research only marks a case decision_ready, never applies, knows 4 Wikidata
--     settlement classes, and treats any prior 'review' as a permanent conflict;
--   * geo_cms_record_evidence re-forces 'review' while the stale audit stands.
--
-- 1. review-city-identity (edge function, cron */5) reads each candidate's Wikidata
--    entity and applies the shared guards (_shared/city-class-guard.ts cityClassVerdict,
--    coordinates within CITY_COORD_MAX_KM, country, exact name). Only a clean settlement
--    verdict is recorded, as audit status 'settlement' (the shape 616 rows already carry),
--    followed by geo_cms_verify. Anything else is stamped and retried after 7 days.
--    'non_city' audits are never overwritten: an explicit subdivision classification is
--    a conflict for a human.
-- 2. non_city cities with no venues, events, hotels or people are archived through the
--    existing reversible archive_city_as_nonplace (unarchive_city restores).
set local lock_timeout='5s';

create or replace function api_private.review_city_identity_candidates(p_limit integer default 12)
returns table(id uuid, name text, wikidata_qid text, country_code text, latitude numeric, longitude numeric, audit_status text)
language sql stable security definer set search_path='' as $fn$
 select c.id, c.name, c.wikidata_qid, co.code, c.latitude::numeric, c.longitude::numeric, c.field_provenance->'city_place_audit'->>'status'
 from public.cities c left join public.countries co on co.id=c.country_id
 where c.duplicate_of_id is null
   and c.field_provenance->'city_place_audit'->>'status' in ('review','unresolved')
   and coalesce(c.enrichment_status#>>'{disposition,state}','') <> 'not_a_city'
   and c.latitude is not null and c.longitude is not null
   and coalesce((c.enrichment_status#>>'{city_identity_autonomy,at}')::timestamptz, 'epoch') < now()-interval '7 days'
 order by (c.wikidata_qid is not null) desc,
   (exists(select 1 from public.venues v where v.city_id=c.id and v.duplicate_of_id is null)) desc, c.id
 limit greatest(1, least(50, coalesce(p_limit,12)))
$fn$;

create or replace function api_private.review_city_identity_record(p_city_id uuid, p_verdict text, p_evidence jsonb)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v_old jsonb; v_audit jsonb; v_status text;
begin
 select field_provenance->'city_place_audit' into v_old from public.cities where id=p_city_id for update;
 if not found then return '{"ok":false,"error":"not_found"}'; end if;
 if p_verdict='settlement' then
  if coalesce(v_old->>'status','') not in ('review','unresolved') then
   return jsonb_build_object('ok',false,'error','audit_changed','status',v_old->>'status');
  end if;
  if coalesce(p_evidence->>'qid','') !~ '^Q[0-9]+$' then raise exception 'settlement evidence needs a Wikidata QID'; end if;
  v_audit := jsonb_build_object(
   'at', now(), 'before', jsonb_build_object('city_place_audit', v_old),
   'reason', 'Wikidata classifies an actual settlement; name, country and coordinates agree',
   'status', 'settlement',
   'classes', coalesce(p_evidence->'class_labels','[]'::jsonb),
   'class_ids', coalesce(p_evidence->'class_ids','[]'::jsonb),
   'sources', jsonb_build_array('https://www.wikidata.org/wiki/'||(p_evidence->>'qid')),
   'source_capture', jsonb_build_object('contract','wikidata_city_identity:v1','qid',p_evidence->>'qid',
     'distance_m',p_evidence->'distance_m','human_reviewed',false,'actor','auto-autonomy:v1'));
  update public.cities set field_provenance = coalesce(field_provenance,'{}'::jsonb) || jsonb_build_object('city_place_audit', v_audit),
   enrichment_status = coalesce(enrichment_status,'{}'::jsonb) || jsonb_build_object('city_identity_autonomy',
     jsonb_build_object('at',now(),'verdict','settlement','qid',p_evidence->>'qid'))
  where id=p_city_id;
  if exists(select 1 from public.geo_places where id=p_city_id) then
   perform api_private.geo_cms_verify(p_city_id);
  end if;
  select status into v_status from public.geo_cms_verifications where place_id=p_city_id;
  insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
  values('city',p_city_id,'autonomy_city_identity_settlement',jsonb_build_object('city_place_audit',v_old),
   jsonb_build_object('city_place_audit',v_audit,'verification',v_status));
  return jsonb_build_object('ok',true,'verdict','settlement','verification',v_status);
 end if;
 update public.cities set enrichment_status = coalesce(enrichment_status,'{}'::jsonb) || jsonb_build_object('city_identity_autonomy',
   jsonb_build_object('at',now(),'verdict',p_verdict,'evidence',p_evidence))
 where id=p_city_id;
 return jsonb_build_object('ok',true,'verdict',p_verdict);
end $fn$;

create or replace function api_private.run_review_autonomy_geo_nonplace(p_batch integer default 100, p_dry_run boolean default true)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare v_done integer := 0; v_res jsonb; r record;
begin
 if exists(select 1 from public.admin_automations where slug='review_autonomy' and not enabled) then
  return '{"skipped":"paused"}'; end if;
 for r in select c.id, c.name from public.cities c
  where c.duplicate_of_id is null and c.field_provenance->'city_place_audit'->>'status'='non_city'
   and coalesce(c.enrichment_status#>>'{disposition,state}','') <> 'not_a_city'
   and not exists(select 1 from public.venues v where v.city_id=c.id)
   and not exists(select 1 from public.events e where e.city_id=c.id)
   and not exists(select 1 from public.hotels h where h.city_id=c.id)
   and not exists(select 1 from public.personalities p where p.city_id=c.id or p.death_city_id=c.id)
  order by c.id limit greatest(0, least(500, coalesce(p_batch,0)))
 loop
  v_done := v_done+1;
  if not p_dry_run then
   v_res := api_private.archive_city_as_nonplace(r.id, 'auto-autonomy:v1 explicit non-city classification and no linked content',
    jsonb_build_object('source','city_place_audit','status','non_city'));
   if coalesce((v_res->>'ok')::boolean,false) then
    insert into public.admin_review_repairs(entity_type,entity_id,reason,previous_value,next_value)
    values('city',r.id,'autonomy_city_nonplace_archived',jsonb_build_object('name',r.name),v_res);
   else v_done := v_done-1; end if;
  end if;
 end loop;
 return jsonb_build_object('dry_run',p_dry_run,'nonplace_archived',v_done);
end $fn$;

revoke all on function api_private.review_city_identity_candidates(integer) from public, anon, authenticated;
revoke all on function api_private.review_city_identity_record(uuid,text,jsonb) from public, anon, authenticated;
revoke all on function api_private.run_review_autonomy_geo_nonplace(integer,boolean) from public, anon, authenticated;
grant execute on function api_private.review_city_identity_candidates(integer) to service_role;
grant execute on function api_private.review_city_identity_record(uuid,text,jsonb) to service_role;
grant execute on function api_private.run_review_autonomy_geo_nonplace(integer,boolean) to service_role;

-- PostgREST only exposes public; thin wrappers keep the bodies private.
create or replace function public.review_city_identity_candidates(p_limit integer default 12)
returns table(id uuid, name text, wikidata_qid text, country_code text, latitude numeric, longitude numeric, audit_status text)
language sql stable security definer set search_path='' as $fn$ select * from api_private.review_city_identity_candidates(p_limit) $fn$;
create or replace function public.review_city_identity_record(p_city_id uuid, p_verdict text, p_evidence jsonb)
returns jsonb language sql security definer set search_path='' as $fn$ select api_private.review_city_identity_record(p_city_id, p_verdict, p_evidence) $fn$;
revoke all on function public.review_city_identity_candidates(integer) from public, anon, authenticated;
revoke all on function public.review_city_identity_record(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.review_city_identity_candidates(integer) to service_role;
grant execute on function public.review_city_identity_record(uuid,text,jsonb) to service_role;

insert into public.admin_automations (slug, name, description, managed_by, enabled, trigger, conditions, action, schedule)
values ('review_city_identity', 'Review: settle city identities',
 'Every 5 min: review-city-identity reads Wikidata for cities whose place audit is review/unresolved and records a settlement only when class, name, country and coordinates agree (shared city-class guard). Others are stamped and retried after 7 days. Kill switch = disable this row.',
 'system', true, '{"type":"schedule"}'::jsonb, '[]'::jsonb,
 '{"type":"cron","jobname":"review_city_identity"}'::jsonb, '3-59/5 * * * *')
on conflict (slug) do update set description=excluded.description, schedule=excluded.schedule;

select cron.schedule('review_city_identity', '3-59/5 * * * *', $cron$ do $dispatch$ declare v_run_id bigint; begin v_run_id:=public.admin_automation_run_begin('review_city_identity',1); perform public.automation_http_post(url:='https://xqeacpakadqfxjxjcewc.supabase.co/functions/v1/review-city-identity',headers:=jsonb_build_object('Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='legacy_anon_key'),'X-Internal-Secret',(select decrypted_secret from vault.decrypted_secrets where name='internal_invoke_secret'),'Content-Type','application/json'),body:=jsonb_build_object('batch',12,'resolve',3),timeout_milliseconds:=240000); end $dispatch$; $cron$);

select cron.schedule('review_autonomy_geo_nonplace', '7 * * * *',
 'set statement_timeout=''110s''; select api_private.run_review_autonomy_geo_nonplace(100,false);');

do $verify$ begin
 if has_function_privilege('authenticated','public.review_city_identity_record(uuid,text,jsonb)','EXECUTE')
  or has_function_privilege('anon','public.review_city_identity_candidates(integer)','EXECUTE') then
  raise exception 'city identity RPCs are client-callable'; end if;
 if (api_private.run_review_autonomy_geo_nonplace(5, true)->>'dry_run')::boolean is not true then
  raise exception 'geo nonplace dry run failed'; end if;
 perform * from api_private.review_city_identity_candidates(1);
end $verify$;
