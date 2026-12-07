-- Stop the daily cluster refresh from re-assessing every event.
--
-- run_event_quality_scan selected any event whose assessment predates
-- max(refreshed_at) of either cluster table. run_event_quality_cluster_refresh
-- (02:25 daily) rewrites both tables with refreshed_at = now(), so every night
-- all ~88k live events became eligible and event_quality_scan worked through
-- them at 100 per minute: ~15 hours of continuous scanning per day, ~0.85 of a
-- core, measured 2026-12-07 (3,083 s of runtime per hour). Of the 88k events
-- eligible that day, 3,135 were still pending at 17:00 and only 12 were
-- eligible for any other reason.
--
-- The refresh now diffs the old and new clusters and queues only the events
-- whose description fingerprint or image URL is in a cluster that appeared,
-- disappeared or changed size. The scan reads that queue instead of the global
-- timestamp and removes an event from it once assessed.
--
-- Also: automation_failure_feedback_trigger issued an UPDATE on
-- community_submissions after every successful automation run, almost always
-- matching zero rows. A zero-row UPDATE still fires the table's statement-level
-- mark_review_inbox_dirty trigger, so every finished run marked the admin
-- review inbox dirty. Each UPDATE now runs only when a row will change.

create table if not exists api_private.event_quality_cluster_rescan (
  event_id uuid primary key,
  queued_at timestamptz not null default now()
);
revoke all on api_private.event_quality_cluster_rescan from public, anon, authenticated;

-- Finish the pass that was in flight under the old rule.
insert into api_private.event_quality_cluster_rescan(event_id)
select qc.event_id
from public.event_quality_current qc
join public.events e on e.id = qc.event_id and e.duplicate_of_id is null
where qc.assessed_at < greatest(
  coalesce((select max(refreshed_at) from public.event_quality_description_clusters), 'epoch'::timestamptz),
  coalesce((select max(refreshed_at) from public.event_quality_image_clusters), 'epoch'::timestamptz))
on conflict do nothing;

CREATE OR REPLACE FUNCTION public.run_event_quality_cluster_refresh()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_desc int; v_img int; v_queued int;
begin
  if not pg_try_advisory_xact_lock(hashtext('event_quality_cluster_refresh')) then
    return jsonb_build_object('skipped','already_running');
  end if;
  -- Fingerprints and image URLs are computed once and reused for the rebuild
  -- and the diff: the refresh already used 181 s of its 240 s budget.
  create temp table _fp on commit drop as
    select id, case when length(n) >= 20 then md5(n) end as fingerprint
    from (select id, lower(regexp_replace(
            btrim(regexp_replace(coalesce(description,''),'<[^>]*>',' ','g')),
            '\s+',' ','g')) as n
          from public.events where duplicate_of_id is null) x;
  create temp table _img on commit drop as
    select distinct e.id, u.url
    from public.events e cross join lateral unnest(coalesce(e.images,'{}'::text[])) u(url)
    where e.duplicate_of_id is null and nullif(btrim(u.url),'') is not null;
  create temp table _old_desc on commit drop as
    select fingerprint, event_count from public.event_quality_description_clusters;
  create temp table _old_img on commit drop as
    select image_url, event_count from public.event_quality_image_clusters;

  delete from public.event_quality_description_clusters;
  insert into public.event_quality_description_clusters(fingerprint,event_count,sample,refreshed_at)
  with repeated as materialized (
    select fingerprint,count(*)::int event_count from _fp
    where fingerprint is not null group by fingerprint having count(*)>1
  )
  select r.fingerprint,r.event_count,
    left(min(regexp_replace(btrim(e.description),'\s+',' ','g')),240),now()
  from repeated r join _fp f using(fingerprint)
  join public.events e on e.id=f.id
  group by r.fingerprint,r.event_count;
  get diagnostics v_desc = row_count;

  delete from public.event_quality_image_clusters;
  insert into public.event_quality_image_clusters(image_url,event_count,refreshed_at)
  select url, count(*)::int, now() from _img group by url having count(*) > 1;
  get diagnostics v_img = row_count;

  -- Only events whose cluster membership changed need a new assessment.
  insert into api_private.event_quality_cluster_rescan(event_id)
  select f.id from _fp f
  where f.fingerprint in (
    select coalesce(n.fingerprint, o.fingerprint)
    from public.event_quality_description_clusters n
    full join _old_desc o on o.fingerprint = n.fingerprint
    where n.event_count is distinct from o.event_count)
  union
  select i.id from _img i
  where i.url in (
    select coalesce(n.image_url, o.image_url)
    from public.event_quality_image_clusters n
    full join _old_img o on o.image_url = n.image_url
    where n.event_count is distinct from o.event_count)
  on conflict do nothing;
  get diagnostics v_queued = row_count;

  return jsonb_build_object('description_clusters',v_desc,'image_clusters',v_img,'events_queued',v_queued);
end;
$function$;

-- Patch the scan in place: its body has been rewritten by several sessions, so
-- restating it from a repo file risks reverting live changes.
do $patch$
declare
  v_def text := pg_get_functiondef('api_private.run_event_quality_scan(integer,text,boolean)'::regprocedure);
  v_old_pred text := $o$        or qc.assessed_at<greatest(
          coalesce((select max(refreshed_at) from public.event_quality_description_clusters),'epoch'::timestamptz),
          coalesce((select max(refreshed_at) from public.event_quality_image_clusters),'epoch'::timestamptz)))$o$;
  v_new_pred text := $n$        or exists(select 1 from api_private.event_quality_cluster_rescan cr where cr.event_id=e.id))$n$;
  v_old_upsert text := $o$      input_updated_at=excluded.input_updated_at,details=excluded.details;
$o$;
  v_new_upsert text := $n$      input_updated_at=excluded.input_updated_at,details=excluded.details;
    delete from api_private.event_quality_cluster_rescan where event_id=r.id;
$n$;
begin
  if position(v_new_pred in v_def) > 0 then
    return; -- already applied
  end if;
  if (length(v_def) - length(replace(v_def, v_old_pred, ''))) / length(v_old_pred) <> 1 then
    raise exception 'run_event_quality_scan: cluster predicate anchor not found exactly once';
  end if;
  if (length(v_def) - length(replace(v_def, v_old_upsert, ''))) / length(v_old_upsert) <> 1 then
    raise exception 'run_event_quality_scan: upsert anchor not found exactly once';
  end if;
  execute replace(replace(v_def, v_old_pred, v_new_pred), v_old_upsert, v_new_upsert);
end
$patch$;

CREATE OR REPLACE FUNCTION public.automation_failure_feedback_trigger()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v_fingerprint text;
BEGIN
  IF NEW.finished_at IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.finished_at IS NOT NULL AND OLD.status IS NOT DISTINCT FROM NEW.status THEN RETURN NEW; END IF;
  IF NEW.status IN ('error', 'partial') THEN
    PERFORM public.report_automation_failure(NEW);
    RETURN NEW;
  END IF;
  IF NEW.status IS DISTINCT FROM 'success' OR (NEW.summary->>'no_request') IS NOT DISTINCT FROM 'true' THEN RETURN NEW; END IF;
  IF EXISTS (
    SELECT 1 FROM public.admin_automation_runs r
    WHERE r.automation_id = NEW.automation_id AND r.started_at > NEW.started_at
      AND r.finished_at IS NOT NULL AND r.status IN ('error', 'partial')
  ) THEN
    RETURN NEW;
  END IF;
  v_fingerprint := 'automation:' || NEW.automation_slug;
  IF EXISTS (
    SELECT 1 FROM public.community_submissions c
    WHERE c.content_type = 'api_error' AND c.fingerprint = v_fingerprint
      AND c.feedback_status IS DISTINCT FROM 'done'
      AND (c.data->>'reported_at')::timestamptz < NEW.started_at
  ) THEN
    UPDATE public.community_submissions c
    SET feedback_status = 'done', resolution = 'fixed', resolved_at = NEW.finished_at,
      data = c.data || jsonb_build_object('recovery', jsonb_build_object('run_id', NEW.id, 'verified_at', NEW.finished_at))
    WHERE c.content_type = 'api_error' AND c.fingerprint = v_fingerprint
      AND c.feedback_status IS DISTINCT FROM 'done'
      AND (c.data->>'reported_at')::timestamptz < NEW.started_at;
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.feedback_stories
    WHERE labels @> ARRAY['automation','system-generated']::text[] AND status <> 'resolved'
  ) AND NOT EXISTS (
    SELECT 1 FROM public.feedback_story_members m JOIN public.community_submissions c ON c.id=m.submission_id
    JOIN public.feedback_stories s ON s.id=m.story_id
    WHERE s.labels @> ARRAY['automation','system-generated']::text[] AND c.feedback_status IS DISTINCT FROM 'done'
  ) THEN
    UPDATE public.feedback_stories SET status='resolved', resolved_at=NEW.finished_at
    WHERE labels @> ARRAY['automation','system-generated']::text[] AND status <> 'resolved';
  END IF;
  RETURN NEW;
END $function$;

do $verify$
declare v_src text;
begin
  select prosrc into v_src from pg_proc where oid='api_private.run_event_quality_scan(integer,text,boolean)'::regprocedure;
  if position('api_private.event_quality_cluster_rescan cr where cr.event_id=e.id' in v_src) = 0
     or position('delete from api_private.event_quality_cluster_rescan where event_id=r.id' in v_src) = 0 then
    raise exception 'run_event_quality_scan was not patched';
  end if;
  if position('max(refreshed_at) from public.event_quality_description_clusters' in v_src) > 0 then
    raise exception 'run_event_quality_scan still reads the global cluster timestamp';
  end if;
end
$verify$;
