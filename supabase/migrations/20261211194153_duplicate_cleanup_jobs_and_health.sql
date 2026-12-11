-- Recovered verbatim from the live migration ledger; already applied to production.

create function public.run_content_dedup_batch(p_type text,p_batch_size integer default 1000,p_merge_cap integer default 20,p_dry_run boolean default false)
returns jsonb language plpgsql security definer set search_path='' set jit='off' as $$
declare s api_private.dedup_cleanup_state; ids uuid[]; last_id uuid; result jsonb; n integer; run_id bigint;
 v_slug text:='dedup_'||p_type||'_batch'; automation_id uuid; finished boolean;
begin
 perform public.assert_admin_or_internal();
 if p_type not in ('venue','event') then raise exception 'Unsupported content type'; end if;
 if not pg_try_advisory_xact_lock(hashtextextended('content-dedup-job:'||p_type,81211)) then return jsonb_build_object('skipped','already_running'); end if;
 if not p_dry_run and exists(select 1 from public.admin_automations a where a.slug=v_slug and not a.enabled) then return jsonb_build_object('skipped','paused'); end if;
 select * into s from api_private.dedup_cleanup_state where entity_type=p_type for update;
 select array_agg(entity_id order by entity_id),max(entity_id::text)::uuid,count(*) into ids,last_id,n from (
  select entity_id from api_private.content_identity_cache where entity_type=p_type
   and (s.cursor_id is null or entity_id>s.cursor_id) order by entity_id limit least(greatest(p_batch_size,1),1000)
 ) batch;
 perform set_config('app.dedup_anchor_ids',coalesce(ids,'{}'::uuid[])::text,true);
 if p_dry_run then
  result:=public.run_dedup_truth_sweep(p_type,'dry_run',p_merge_cap);
  return result||jsonb_build_object('records_scanned',n,'dry_run',true,'cursor',s.cursor_id);
 end if;
 insert into api_private.dedup_cleanup_state(entity_type,cycle_started_at) values(p_type,clock_timestamp()) on conflict do nothing;
 select a.id into automation_id from public.admin_automations a where a.slug=v_slug;
 insert into public.admin_automation_runs(automation_id,automation_slug,status,items_examined) values(automation_id,v_slug,'running',n) returning id into run_id;
 begin
  result:=public.run_dedup_truth_sweep(p_type,'full',least(greatest(p_merge_cap,0),50));
  if result->>'merge_error' is not null then raise exception 'Dedup merge failed: %',result->>'merge_error'; end if;
  finished:=n<least(greatest(p_batch_size,1),1000) and coalesce((result->>'capped')::integer,0)=0;
  update api_private.dedup_cleanup_state set
   cursor_id=case when coalesce((result->>'capped')::integer,0)>0 then cursor_id when finished then null else last_id end,
   last_success_at=clock_timestamp(),cycle_started_at=coalesce(cycle_started_at,clock_timestamp()),
   cycle_completed_at=case when finished then clock_timestamp() else cycle_completed_at end,
   last_result=result||jsonb_build_object('records_scanned',n,'cycle_completed',finished),
   records_scanned=records_scanned+n,consecutive_failures=0 where entity_type=p_type;
  update public.admin_automation_runs set status='success',finished_at=clock_timestamp(),items_changed=coalesce((result->>'auto_merged')::int,0),
   summary=result||jsonb_build_object('records_scanned',n,'cycle_completed',finished) where id=run_id;
  update public.admin_automations set last_run_at=clock_timestamp(),last_run_status='success',consecutive_failures=0 where id=automation_id;
 exception when query_canceled or others then
  result:=jsonb_build_object('type',p_type,'error',SQLERRM,'records_scanned',n,'cursor_advanced',false);
  update api_private.dedup_cleanup_state set consecutive_failures=consecutive_failures+1,last_result=result where entity_type=p_type;
  update public.admin_automation_runs set status='error',finished_at=clock_timestamp(),error=SQLERRM,summary=result where id=run_id;
  update public.admin_automations set last_run_at=clock_timestamp(),last_run_status='error',consecutive_failures=consecutive_failures+1 where id=automation_id;
 end;
 perform set_config('app.dedup_anchor_ids','',true);
 return result||jsonb_build_object('records_scanned',n,'scope','bounded_batch');
end $$;
revoke all on function public.run_content_dedup_batch(text,integer,integer,boolean) from public,anon;
grant execute on function public.run_content_dedup_batch(text,integer,integer,boolean) to authenticated,service_role;

create function public.check_content_dedup_health() returns jsonb language plpgsql security definer set search_path='' set jit='off' as $$
declare kind text; s api_private.dedup_cleanup_state; v_detail jsonb; problems jsonb:='[]'; missing bigint; chains bigint; old_reviews bigint; stale boolean; fp text;
begin
 perform public.assert_admin_or_internal();
 if not pg_try_advisory_xact_lock(hashtextextended('content-dedup-health',81211)) then return jsonb_build_object('skipped','already_running'); end if;
 foreach kind in array array['event','venue'] loop
  select * into s from api_private.dedup_cleanup_state where entity_type=kind;
  if kind='event' then
   select count(*) into missing from public.events e where e.duplicate_of_id is null and coalesce(e.status,'')<>'archived'
    and coalesce(e.review_status,'')<>'archived' and not exists(select 1 from api_private.content_identity_cache c where c.entity_type=kind and c.entity_id=e.id);
   select count(*) into chains from public.events d join public.events k on k.id=d.duplicate_of_id where k.duplicate_of_id is not null;
  else
   select count(*) into missing from public.venues v where v.duplicate_of_id is null and v.closed_at is null and coalesce(v.review_status,'')<>'archived'
    and not exists(select 1 from api_private.content_identity_cache c where c.entity_type=kind and c.entity_id=v.id);
   select count(*) into chains from public.venues d join public.venues k on k.id=d.duplicate_of_id where k.duplicate_of_id is not null;
  end if;
  select count(*) into old_reviews from public.dedup_review_queue where entity_type=kind and status='open' and created_at<now()-interval '72 hours';
  stale:=s.last_success_at is null or s.last_success_at<now()-interval '20 minutes'
   or (coalesce(s.cycle_completed_at,s.cycle_started_at)<now()-interval '36 hours') or s.consecutive_failures>0;
  v_detail:=jsonb_build_object('type',kind,'last_success_at',s.last_success_at,'cycle_completed_at',s.cycle_completed_at,
    'missing_cache_records',missing,'duplicate_chains',chains,'old_review_pairs',old_reviews,'last_result',s.last_result);
  fp:='content_dedup_health:'||kind;
  if stale or missing>0 or chains>0 or old_reviews>0 then
   problems:=problems||jsonb_build_array(v_detail);
   update public.data_ops_alerts set detail=v_detail||jsonb_build_object('last_seen_at',clock_timestamp())
    where fingerprint=fp and acked_at is null;
   if not found then insert into public.data_ops_alerts(alert_kind,severity,source_slug,detail,fingerprint)
     values('content_dedup_health','error',kind,v_detail,fp); end if;
  else
   update public.data_ops_alerts set acked_at=clock_timestamp(),detail=v_detail||jsonb_build_object('resolved_at',clock_timestamp())
    where fingerprint=fp and acked_at is null;
  end if;
 end loop;
 return jsonb_build_object('healthy',jsonb_array_length(problems)=0,'problems',problems,'checked_at',clock_timestamp());
end $$;
revoke all on function public.check_content_dedup_health() from public,anon;
grant execute on function public.check_content_dedup_health() to authenticated,service_role;

-- Independent schedules: cancellation of one content type cannot starve another.
insert into public.admin_automations(slug,name,description,managed_by,enabled,trigger,conditions,action,schedule,lifecycle_state,can_run_now,can_dry_run)
select 'dedup_'||kind||'_batch',initcap(kind)||' duplicate cleanup',
 'Bounded identity scan with cursor, audited merges, evidence-sensitive review and per-type health.','system',true,
 '{"type":"schedule"}'::jsonb,'{"mode":"full","batch_size":1000,"merge_cap":20}'::jsonb,
 jsonb_build_object('type','rpc','fn','run_content_dedup_batch','jobname','dedup_'||kind||'_batch','args',jsonb_build_object('p_type',kind)),
 case when kind='event' then '*/5 * * * *' else '2-59/5 * * * *' end,'active',true,true
from unnest(array['event','venue']) kind on conflict(slug) do update set enabled=true,conditions=excluded.conditions,action=excluded.action,schedule=excluded.schedule,lifecycle_state='active';
select cron.schedule('dedup_event_batch','*/5 * * * *',$job$set statement_timeout='45s'; select public.run_content_dedup_batch('event');$job$);
select cron.schedule('dedup_venue_batch','2-59/5 * * * *',$job$set statement_timeout='45s'; select public.run_content_dedup_batch('venue');$job$);
select cron.schedule('content_dedup_health','17,47 * * * *',$job$set statement_timeout='30s'; select public.check_content_dedup_health();$job$);
-- Retain the mature rules for the other ten types; isolate each from cancellation too.
do $$ declare kind text; n int:=0; begin
 perform cron.unschedule(jobid) from cron.job where jobname='dedup_truth_sweep';
 foreach kind in array array['personality','city','hotel','milestone','organization','queer_village','country','group','marketplace','news'] loop
  perform cron.schedule('dedup_truth_'||kind,(n*5)::text||' 4 * * *',
   format('set statement_timeout=''90s''; select public.run_dedup_truth_sweep_all(null,array[%L]);',kind));
  n:=n+1;
 end loop;
end $$;
update public.admin_automations set description='Independent per-type jobs; event and venue use cursor-based bounded batches. Other types have isolated daily schedules.',
 action='{"type":"rpc","fn":"run_dedup_truth_sweep_all","isolated_jobs":true}'::jsonb where slug='dedup_truth_sweep';

CREATE OR REPLACE FUNCTION public.merge_gap_fields(entity_type text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT ARRAY['description','description_i18n','social_links']::text[] || CASE entity_type
    WHEN 'venue' THEN ARRAY['tags','address','postal_code','website','phone','email','hours','images','latitude','longitude','timezone']
    WHEN 'city' THEN ARRAY['image_url','official_website','timezone','latitude','longitude']
    WHEN 'event' THEN ARRAY['tags','end_date','venue_id','website','ticket_url','images','address','postal_code','timezone','latitude','longitude']
    WHEN 'news' THEN ARRAY['excerpt','image_url','image_attribution']
    WHEN 'personality' THEN ARRAY['bio','profession','website_url','wikipedia_url','image_url']
    WHEN 'marketplace' THEN ARRAY['website','images','image_url','contact_email','contact_phone']
    WHEN 'organization' THEN ARRAY['website','phone','email','social','address','postal_code','latitude','longitude','timezone']
    WHEN 'milestone' THEN ARRAY['image_url']
    WHEN 'hotel' THEN ARRAY['website','phone','email','address','images','booking_url','latitude','longitude']
    WHEN 'queer_village' THEN ARRAY['history','website','images','image_url','latitude','longitude']
    WHEN 'country' THEN ARRAY['image_url','timezone']
    WHEN 'group' THEN ARRAY['website','image_url'] ELSE ARRAY[]::text[] END;
$function$
;
CREATE OR REPLACE FUNCTION public.merge_gap_patch(entity_type text, survivor jsonb, donor jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE COST 10000
 SET search_path TO ''
AS $function$
DECLARE patch jsonb := '{}'::jsonb; k text; filled jsonb; d jsonb := donor;
BEGIN
  IF jsonb_typeof(survivor) <> 'object' OR jsonb_typeof(donor) <> 'object' THEN RETURN patch; END IF;
  IF donor->>'review_status' IN ('rejected','needs_review','pending_review') OR donor->>'verification_status' = 'rejected'
     OR donor->>'safety_gated' = 'true' THEN RETURN patch; END IF;
  -- A pair is atomic, in range, and never spliced onto a partial existing pair.
  IF NOT (public.merge_gap_empty(survivor->'latitude') AND public.merge_gap_empty(survivor->'longitude')
    AND jsonb_typeof(donor->'latitude') = 'number' AND jsonb_typeof(donor->'longitude') = 'number') THEN
    d := d - 'latitude' - 'longitude';
  ELSIF (donor->>'latitude')::numeric NOT BETWEEN -90 AND 90 OR
        (donor->>'longitude')::numeric NOT BETWEEN -180 AND 180 THEN
    d := d - 'latitude' - 'longitude';
  END IF;
  IF NOT public.merge_gap_empty(survivor->'country_id') AND NOT public.merge_gap_empty(donor->'country_id')
    AND survivor->'country_id' <> donor->'country_id' THEN
    d := d - 'latitude' - 'longitude' - 'address' - 'postal_code' - 'timezone';
  END IF;
  FOREACH k IN ARRAY public.merge_gap_fields(entity_type) LOOP
    IF NOT survivor ? k OR NOT d ? k THEN CONTINUE; END IF;
    IF k IN ('website','website_url','wikipedia_url','official_website','ticket_url','booking_url','image_url')
      AND (jsonb_typeof(d->k) <> 'string' OR d->>k !~* '^https?://[^[:space:]/]+') THEN CONTINUE; END IF;
    IF k IN ('email','contact_email') AND (jsonb_typeof(d->k) <> 'string' OR d->>k !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') THEN CONTINUE; END IF;
    IF k IN ('website','website_url') AND donor->>'url_status' IN ('dead','blocked','404','410') THEN CONTINUE; END IF;
    IF k IN ('images','image_url','image_attribution') AND donor->>'image_flagged'='true' THEN CONTINUE; END IF;
    IF k='images' THEN
      IF jsonb_typeof(d->k)<>'array' THEN CONTINUE; END IF;
      IF EXISTS(SELECT 1 FROM jsonb_array_elements(d->k) x WHERE jsonb_typeof(x)<>'string' OR x#>>'{}' !~* '^https?://[^[:space:]/]+') THEN CONTINUE; END IF;
    END IF;
    IF k IN ('social','social_links','description_i18n') AND jsonb_typeof(d->k)='object' THEN
      d:=jsonb_set(d,ARRAY[k],coalesce((SELECT jsonb_object_agg(key,value) FROM jsonb_each(d->k)
        WHERE jsonb_typeof(value)='string' AND btrim(value#>>'{}')<>''
        AND (k='description_i18n' OR value#>>'{}' ~* '^https?://[^[:space:]/]+')),'{}'));
    END IF;
    IF k IN ('hours','social','social_links','description_i18n') AND jsonb_typeof(d->k) <> 'object' THEN CONTINUE; END IF;
    IF k NOT IN ('latitude','longitude','images','tags','hours','social','social_links','description_i18n')
      AND jsonb_typeof(d->k) <> 'string' THEN CONTINUE; END IF;
    IF k='image_attribution' AND NOT public.merge_gap_empty(survivor->'image_url')
      AND survivor->'image_url' IS DISTINCT FROM d->'image_url' THEN CONTINUE; END IF;
    if k='tags' then
      if jsonb_typeof(d->k)<>'array' or exists(select 1 from jsonb_array_elements(d->k) x where jsonb_typeof(x)<>'string') then continue; end if;
      select jsonb_agg(value order by value) into filled from (select distinct value from jsonb_array_elements(
        case when jsonb_typeof(survivor->k)='array' then survivor->k else '[]' end || (d->k))) tags;
    else filled := public.merge_gap_fill(survivor->k, d->k); end if;
    IF filled IS DISTINCT FROM survivor->k THEN patch := patch || jsonb_build_object(k, filled); END IF;
  END LOOP;
  RETURN patch;
END;
$function$
;


