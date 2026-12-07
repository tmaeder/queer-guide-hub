-- Compute schedule hashes once per event, not once per generated date.
CREATE OR REPLACE FUNCTION public.run_event_dates_rebuild(p_batch integer DEFAULT 200)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_id     uuid;
  v_events integer := 0;
  v_rows   integer := 0;
begin
  for v_id in
    with scheduled as materialized (
      select id,start_date,public.event_schedule_hash(schedule) as source_hash
      from public.events where schedule is not null and duplicate_of_id is null
    )
    select e.id from scheduled e
    where (
        not exists (select 1 from public.event_dates d where d.event_id = e.id)
        or exists (select 1 from public.event_dates d
                    where d.event_id = e.id
                      and d.source_hash is distinct from e.source_hash)
      )
    order by e.start_date
    limit greatest(coalesce(p_batch, 200), 0)
  loop
    v_rows := v_rows + public.event_dates_rebuild_one(v_id);
    v_events := v_events + 1;
  end loop;

  delete from public.event_dates d
   where not exists (select 1 from public.events e
                      where e.id = d.event_id and e.schedule is not null
                        and e.duplicate_of_id is null);

  return jsonb_build_object('events_rebuilt', v_events, 'dates_written', v_rows);
end
$function$;


-- Preserve fingerprint and sample semantics; normalize each description once.
CREATE OR REPLACE FUNCTION public.run_event_quality_cluster_refresh()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare v_desc int; v_img int;
begin
  if not pg_try_advisory_xact_lock(hashtext('event_quality_cluster_refresh')) then
    return jsonb_build_object('skipped','already_running');
  end if;
  truncate public.event_quality_description_clusters;
  insert into public.event_quality_description_clusters(fingerprint,event_count,sample,refreshed_at)
  with normalized as materialized (
    select id,lower(regexp_replace(
      btrim(regexp_replace(coalesce(description,''),'<[^>]*>',' ','g')),
      '\s+',' ','g')) as normalized
    from public.events where duplicate_of_id is null
  ), fingerprints as materialized (
    select id,case when length(normalized)>=20 then md5(normalized) end as fingerprint
    from normalized
  )
  , repeated as materialized (
    select fingerprint,count(*)::int event_count from fingerprints
    where fingerprint is not null group by fingerprint having count(*)>1
  )
  select r.fingerprint,r.event_count,
    left(min(regexp_replace(btrim(e.description),'\s+',' ','g')),240),now()
  from repeated r join fingerprints f using(fingerprint)
  join public.events e on e.id=f.id
  group by r.fingerprint,r.event_count;
  get diagnostics v_desc = row_count;

  truncate public.event_quality_image_clusters;
  insert into public.event_quality_image_clusters(image_url,event_count,refreshed_at)
  select u.url, count(distinct e.id)::int, now()
  from public.events e cross join lateral unnest(coalesce(e.images,'{}'::text[])) u(url)
  where e.duplicate_of_id is null and nullif(btrim(u.url),'') is not null
  group by u.url having count(distinct e.id) > 1;
  get diagnostics v_img = row_count;
  return jsonb_build_object('description_clusters',v_desc,'image_clusters',v_img);
end;
$function$;


-- Map each distinct domain once, rather than invoking a non-inlineable SQL
-- helper twice for every tag assignment. Preserve view columns and privileges.
create or replace view public.tag_facets as
with domains as materialized (
  select entity_type,public.tag_facet_of(entity_type) as facet
  from (select distinct entity_type from public.unified_tag_assignments) d
)
select distinct a.tag_id as concept_id,d.facet
from public.unified_tag_assignments a join domains d
  on d.entity_type=a.entity_type
where d.facet is not null;

CREATE OR REPLACE FUNCTION api_private.tag_ontology_health()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  with usage as materialized (select id,usage_count from public.tag_usage_summary),
       facets as materialized (select concept_id,facet from public.tag_facets)
  select jsonb_build_object(
    'concepts_active',       (select count(*) from public.unified_tags where status='active'),
    'concepts_deprecated',   (select count(*) from public.unified_tags where status='deprecated'),
    'concepts_merged',       (select count(*) from public.unified_tags where status='merged'),
    'active_zero_usage',     (select count(*) from public.unified_tags t left join usage s on s.id=t.id where t.status='active'
                                and coalesce(t.human_reviewed,false)=false
                                and coalesce(s.usage_count,0)=0),
    'human_reviewed_unused', (select count(*) from public.unified_tags t left join usage s on s.id=t.id where t.status='active'
                                and coalesce(t.human_reviewed,false)=true
                                and coalesce(s.usage_count,0)=0),
    'facet_coverage',        (select count(distinct concept_id) from facets),
    'facets',                (select jsonb_object_agg(facet, n)
                                from (select facet, count(*) n from facets group by facet) f),
    'labels_total',          (select count(*) from public.tag_aliases),
    'curated_edges',         (select count(*) from public.tag_relations),
    'broader_edges',         (select count(*) from public.tag_relations where relation_type='broader'),
    'dedup_exclusions',      (select count(*) from public.tag_relationship_exclusions),
    'orphan_active_concepts',(select count(*) from public.unified_tags t where t.status='active'
                                and not exists (select 1 from public.tag_relations r
                                     where r.source_tag_id=t.id and r.relation_type='broader')),
    'dedup_backlog_hi',      (select count(*) from public.tag_relationships tr
                                where tr.similarity_score >= 0.90
                                  and not exists (select 1 from public.tag_relations r
                                      where (r.source_tag_id=tr.tag1_id and r.target_tag_id=tr.tag2_id)
                                         or (r.source_tag_id=tr.tag2_id and r.target_tag_id=tr.tag1_id))),
    'generated_at', now()
  );
$function$;


-- Commit bounded scoring progress hourly; retain every scoring rule.
CREATE OR REPLACE FUNCTION public.run_visibility_score_batch(p_limit integer DEFAULT 500)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_automation_id uuid;
  v_run_id bigint;
  v_started timestamptz := now();
  v_scored int := 0;
  v_skipped int := 0;
  r record;
  v_res jsonb;
begin
  if not pg_try_advisory_xact_lock(hashtext('visibility_score_batch')) then
    return jsonb_build_object('skipped','already_running');
  end if;
  select id into v_automation_id from public.admin_automations where slug = 'visibility_score_batch';
  insert into public.admin_automation_runs
    (automation_id, automation_slug, started_at, status, items_examined, items_changed)
  values (v_automation_id, 'visibility_score_batch', v_started, 'success', 0, 0)
  returning id into v_run_id;

  for r in
    with unscored as (
      select 'venue'::text et, v.id eid from public.venues v
        where not exists (select 1 from public.search_visibility_scores s where s.entity_type = 'venue' and s.entity_id = v.id)
      union all
      select 'event', e.id from public.events e
        where not exists (select 1 from public.search_visibility_scores s where s.entity_type = 'event' and s.entity_id = e.id)
      union all
      select 'news_article', n.id from public.news_articles n
        where not exists (select 1 from public.search_visibility_scores s where s.entity_type = 'news_article' and s.entity_id = n.id)
      union all
      select 'marketplace_listing', m.id from public.marketplace_listings m
        where not exists (select 1 from public.search_visibility_scores s where s.entity_type = 'marketplace_listing' and s.entity_id = m.id)
      union all
      select 'personality', p.id from public.personalities p
        where not exists (select 1 from public.search_visibility_scores s where s.entity_type = 'personality' and s.entity_id = p.id)
    ),
    stale as (
      select entity_type et, entity_id eid
      from public.search_visibility_scores
      where computed_at < now() - interval '30 days'
    ),
    candidates as (
      select et, eid, 0 as pri from unscored
      union all
      select et, eid, 1 as pri from stale
    )
    select et, eid from candidates order by pri limit greatest(1,least(coalesce(p_limit,500),500))
  loop
    begin
      v_res := public.compute_visibility_score(r.et, r.eid);
      insert into public.search_visibility_scores
        (entity_type, entity_id, score, breakdown, suggestions, computed_at)
      values (
        r.et, r.eid,
        (v_res->>'score')::numeric,
        v_res->'breakdown',
        coalesce((select array_agg(x) from jsonb_array_elements_text(v_res->'suggestions') x), array[]::text[]),
        now()
      )
      on conflict (entity_type, entity_id) do update
        set score = excluded.score,
            breakdown = excluded.breakdown,
            suggestions = excluded.suggestions,
            computed_at = excluded.computed_at;
      v_scored := v_scored + 1;
    exception when others then
      v_skipped := v_skipped + 1;
    end;
  end loop;

  update public.admin_automation_runs
    set finished_at = now(), items_examined = v_scored + v_skipped, items_changed = v_scored,
        summary = jsonb_build_object('scored', v_scored, 'skipped', v_skipped, 'limit', greatest(1,least(coalesce(p_limit,500),500)))
    where id = v_run_id;
  update public.admin_automations
    set last_run_at = v_started, last_run_status = 'success'
    where id = v_automation_id;
  return jsonb_build_object('scored', v_scored, 'skipped', v_skipped);
exception when others then
  update public.admin_automation_runs set finished_at = now(), status = 'error', error = SQLERRM where id = v_run_id;
  update public.admin_automations set last_run_at = v_started, last_run_status = 'error' where id = v_automation_id;
  raise;
end $function$;


-- Registry command and pg_cron must agree so daily sync cannot undo repairs.
do $restore$
declare job record; command_text text;
begin
  for job in select * from(values
    ('event_quality_scan','*/5 * * * *','SET statement_timeout=''240s''; SELECT public.run_event_quality_scan(100,''all'',false);'),
    ('event_dates_rebuild','25 3 * * *','SET statement_timeout=''120s''; SELECT public.run_event_dates_rebuild(200);'),
    ('event_quality_cluster_refresh','25 2 * * *','SET statement_timeout=''240s''; SELECT public.run_event_quality_cluster_refresh();'),
    ('tag_ontology_recompute','50 4 * * *','SET statement_timeout=''120s''; SELECT public.run_tag_ontology_recompute();'),
    ('visibility_score_batch','20 * * * *','SET statement_timeout=''300s''; SELECT public.run_visibility_score_batch(500);'),
    ('marketplace_quality_snapshot','25 5 * * *','SET statement_timeout=''120s''; SELECT public.run_marketplace_quality_snapshot();')
  )v(slug,schedule,command) loop
    update public.admin_automations set action=jsonb_build_object('type','cron','jobname',job.slug,'command',job.command),
      schedule=job.schedule,enabled=true,lifecycle_state='active',consecutive_failures=0,consecutive_partials=0,last_run_status=null
      where slug=job.slug and (lifecycle_state='auto_paused' or (lifecycle_state='active' and enabled));
    if found then
      command_text:=public.admin_automation_effective_command(job.slug,job.command);
      perform cron.schedule(job.slug,job.schedule,command_text);
      if not exists(select 1 from cron.job where jobname=job.slug and active and command=command_text)then
        raise exception 'Cron repair failed for %',job.slug;
      end if;
    end if;
  end loop;
end
$restore$;
