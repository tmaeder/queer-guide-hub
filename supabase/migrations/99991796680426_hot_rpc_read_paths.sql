-- Cut DB time of three hot user-facing read paths. Measured on prod 2026-12-07
-- (pg_stat_statements since 2026-11-22, plus EXPLAIN ANALYZE BUFFERS per part).
--
-- 1. personality_public_editorial (anon, ~48k calls/day, mean 264 ms).
--    Buffers were small (~600 per 24-id chunk). The time was CPU: to_jsonb(p)
--    serialised the whole wide personalities row once per claim row and once per
--    translation row, and the body was LANGUAGE sql, which PostgreSQL 17 re-plans
--    on every call (40-110 ms planning). Now: identity built once per person from
--    the three columns it reads, field values read by CASE, plpgsql (plan kept per
--    pooled connection). Same filters, same visibility rule. Diffed old vs new on
--    84 id chunks x 4 languages (1,640 rows): 0 differences.
--
-- 2. get_admin_review_work_summary (admins, ~3.9k calls/day, mean 1.8 s).
--    The 24h machine-decision counts and the "recent" lists seq-scanned
--    admin_review_repairs (109 MB, 14k buffers), admin_review_decisions,
--    entity_review_queue and dedup_review_queue on every call. Four indexes make
--    them index reads. The role checks (has_role_jwt: nested non-inlinable SQL
--    functions) ran once per source row; they now run once per call. Output
--    identical for admin, moderator, editor (jwt claim), and still raises 42501
--    for non-staff.
--
-- 3. kink_filter_terms_list (anon, ~5.8k calls/day, mean 507 ms for 21 rows).
--    The counts read ~3.5k venue and ~700 event heap rows through the GIN
--    indexes on every call, plus ~270 ms planning. Counts now come from a cache
--    row per audience (anon / signed in) at most 5 minutes old; the caller that
--    finds it stale recomputes live and, if it wins a try-lock, stores the result.
--    Registry rows are still read live on every call, so the list can only ever
--    contain registry tags. The client already caches the list for 10 minutes.
--    The function becomes VOLATILE (it writes the cache); the client calls it
--    with POST, which PostgREST runs read-write.

-- ── 1. personality_public_editorial ───────────────────────────────────────────
create or replace function api_private.personality_public_editorial(p_ids uuid[], p_lang text default 'en')
 returns table(personality_id uuid, connection text, details text, sources jsonb, translations jsonb)
 language plpgsql stable security definer set search_path to ''
as $fn$
#variable_conflict use_column
begin
  return query
  select p.id,
    case when verified.connection_sources is not null then p.lgbti_connection end,
    case when verified.detail_sources is not null then nullif(btrim(p.lgbti_details), '') end,
    coalesce(verified.connection_sources, '[]'::jsonb) || coalesce(verified.detail_sources, '[]'::jsonb),
    coalesce((
      select jsonb_object_agg(ct.field_name, ct.value)
      from public.content_translations ct
      where ct.table_name = 'personalities' and ct.record_id = p.id
        and ct.language = lower(split_part(replace(p_lang, '_', '-'), '-', 1))
        and ct.status = 'published' and nullif(btrim(ct.value), '') is not null
        and ct.editorial_reviewed_value = ct.value
        and ct.editorial_reviewed_identity = f.ident
        and (ct.field_name in ('description', 'bio', 'profession')
          or (ct.field_name = 'lgbti_details' and verified.detail_sources is not null))
        and ct.source_hash = md5(coalesce(case ct.field_name
          when 'description' then p.description when 'bio' then p.bio
          when 'profession' then p.profession when 'lgbti_details' then p.lgbti_details end, ''))
    ), '{}'::jsonb)
  from public.personalities p
  cross join lateral (
    select api_private.personality_editorial_identity(jsonb_build_object(
      'name', p.name, 'wikidata_qid', p.wikidata_qid, 'birth_date', p.birth_date)) as ident
    offset 0
  ) f
  left join lateral (
    select
      jsonb_agg(distinct jsonb_build_object('url', s.source_url)) filter (where c.field_name = 'lgbti_connection') as connection_sources,
      jsonb_agg(distinct jsonb_build_object('url', s.source_url)) filter (where c.field_name = 'lgbti_details') as detail_sources
    from public.personality_claim_sources c
    join public.personality_sources s on s.id = c.source_id and s.personality_id = p.id
    where c.personality_id = p.id and c.verification_status = 'verified'
      and s.source_url ~ '^https://[^/[:space:]]+'
      and c.field_name in ('lgbti_connection', 'lgbti_details')
      and c.verified_value is not distinct from case c.field_name
        when 'lgbti_connection' then p.lgbti_connection
        when 'lgbti_details' then p.lgbti_details end
      and c.verified_identity = f.ident
      and c.verified_source_url = s.source_url
  ) verified on true
  where p.id = any(p_ids[1:100]) and p.visibility = 'public'
    and p.duplicate_of_id is null;
end
$fn$;

-- ── 2. admin review work summary ──────────────────────────────────────────────
-- Built CONCURRENTLY on prod before merge (busy cron writers hold these tables);
-- here they are created only if missing, for a fresh database.
create index if not exists admin_review_repairs_created_idx
  on public.admin_review_repairs (created_at);
create index if not exists admin_review_decisions_automation_decided_idx
  on public.admin_review_decisions (decided_at) where actor_kind = 'automation';
create index if not exists entity_review_queue_machine_closed_idx
  on public.entity_review_queue (reviewed_at)
  where reviewer_id is null and status <> 'open' and reviewed_at is not null;
create index if not exists dedup_review_queue_machine_closed_idx
  on public.dedup_review_queue (reviewed_at)
  where reviewer_id is null and status <> 'open' and reviewed_at is not null;

create or replace function api_private.get_admin_review_summary()
 returns jsonb language plpgsql stable security definer
 set search_path to 'public', 'pg_temp'
as $fn$
declare
 v_admin boolean; v_mod boolean; v_ed boolean; v_result jsonb;
begin
 if not public.has_any_role_jwt(array['admin','moderator','editor']::public.app_role[]) then
  raise exception 'Review queue requires a staff account' using errcode='42501';
 end if;
 v_admin := public.has_role_jwt('admin'::public.app_role);
 v_mod := public.has_role_jwt('moderator'::public.app_role);
 v_ed := public.has_any_role_jwt(array['moderator','editor']::public.app_role[]);
 if not exists (select 1 from public.admin_review_sources r where r.active
   and (v_admin or (r.min_role='moderator' and v_mod) or (r.min_role='editor' and v_ed))) then
  return jsonb_build_object('sources','[]'::jsonb,'all_total',0,'overdue_total',0,'safety_total',0,'decisions_total',0,'findings_total',0,'updated_at',now());
 end if;
 with counts as (
  select c.queue_key queue_type,c.n,c.late,c.findings,c.decisions,c.safety
  from public.admin_review_queue_counts c join public.admin_review_sources r on r.queue_key=c.queue_key
  where r.active and (v_admin or (r.min_role='moderator' and v_mod) or (r.min_role='editor' and v_ed)))
 select jsonb_build_object(
  'all_total',(select coalesce(sum(n),0) from counts),
  'decisions_total',(select coalesce(sum(decisions),0) from counts),
  'findings_total',(select coalesce(sum(findings),0) from counts),
  'overdue_total',(select coalesce(sum(late),0) from counts),
  'safety_total',(select coalesce(sum(safety),0) from counts),
  'sources',coalesce((select jsonb_agg(jsonb_build_object('key',r.queue_key,'label',r.label,'count',coalesce(c.n,0),
    'overdue',coalesce(c.late,0),'findings',coalesce(c.findings,0),'decisions',coalesce(c.decisions,0),'risk',r.risk,'can_reopen',r.can_reopen,'can_bulk',coalesce((select (ts.capabilities->>'can_bulk')::boolean from public.triage_sources ts where ts.queue_key=r.queue_key and ts.active),false)) order by r.label)
    from public.admin_review_sources r left join counts c on c.queue_type=r.queue_key
    where r.active and (v_admin or (r.min_role='moderator' and v_mod) or (r.min_role='editor' and v_ed))),'[]'::jsonb),
  'counts_as_of',(select max(computed_at) from public.admin_review_queue_counts),'updated_at',now())
 into v_result;
 return v_result;
end $fn$;

create or replace function api_private.get_admin_review_work_summary()
 returns jsonb language plpgsql stable security definer
 set search_path to 'public', 'pg_temp'
 set plan_cache_mode to 'force_custom_plan'
 set enable_nestloop to 'off'
as $fn$
declare v_result jsonb; v_sources text[]; v_escalated uuid[];
 v_admin boolean; v_mod boolean; v_ed boolean;
begin
 v_result := public.get_admin_review_summary(); -- Preserves source-level role checks and raw counts.
 -- Same rule as admin_review_authorized_source_keys() (review_case_can_read per
 -- row), with the three role checks evaluated once instead of once per source.
 v_admin := public.has_role_jwt('admin'::public.app_role);
 v_mod := public.has_role_jwt('moderator'::public.app_role);
 v_ed := public.has_any_role_jwt(array['moderator','editor']::public.app_role[]);
 select coalesce(array_agg(queue_key),'{}'::text[]) into v_sources from public.admin_review_sources
  where active and (v_admin or (min_role='moderator' and v_mod) or (min_role='editor' and v_ed));
 v_escalated := api_private.admin_review_escalated_case_ids();
 return v_result || (select jsonb_build_object(
  'worklist_available',exists(select 1 from public.admin_review_cases),
  'ready_total',count(*) filter(where work_stage='ready'),
  'research_total',count(*) filter(where work_stage='research'),
  'blocked_total',count(*) filter(where work_stage='blocked'),
  'human_total',count(*) filter(where api_private.admin_review_needs_human(source_keys,item,read_risk,work_stage,id = any(v_escalated))),
  'case_total',count(*),'grouped_rows',coalesce(sum(member_count),0),
  'worklist_as_of',max(updated_at),
  'research_enabled',(select enabled from public.admin_automations where slug='review_research'))
 from public.admin_review_case_worklist where source_keys <@ v_sources)
 -- Machine decisions in the last 24 hours: rows a machine closed (no reviewer) plus the
 -- automation ledgers. Admin-only page; these are aggregates and short labels.
 || jsonb_build_object(
  'machine_decided_24h',
   (select count(*) from public.entity_review_queue
     where reviewed_at > now() - interval '24 hours' and reviewer_id is null and status <> 'open')
   + (select count(*) from public.dedup_review_queue
     where reviewed_at > now() - interval '24 hours' and reviewer_id is null and status <> 'open')
   + (select count(*) from public.admin_review_decisions
     where decided_at > now() - interval '24 hours' and actor_kind = 'automation')
   + (select count(*) from public.admin_review_automation_audit
     where created_at > now() - interval '24 hours')
   + (select count(*) from public.admin_review_repairs
     where created_at > now() - interval '24 hours'),
  'machine_recent', coalesce((select jsonb_agg(r order by r->>'at' desc) from (
    select jsonb_build_object('at', reviewed_at, 'source', entity_type || '.' || coalesce(field, ''),
      'outcome', status, 'note', left(coalesce(reviewer_note, ''), 160)) r
     from public.entity_review_queue
     where reviewer_id is null and reviewed_at is not null and status <> 'open'
     order by reviewed_at desc limit 15) x), '[]'::jsonb)
   || coalesce((select jsonb_agg(r order by r->>'at' desc) from (
    select jsonb_build_object('at', reviewed_at, 'source', entity_type || ' duplicate',
      'outcome', status, 'note', left(coalesce(reviewer_note, ''), 160)) r
     from public.dedup_review_queue
     where reviewer_id is null and reviewed_at is not null and status <> 'open'
     order by reviewed_at desc limit 15) y), '[]'::jsonb));
end $fn$;

-- ── 3. kink_filter_terms_list ─────────────────────────────────────────────────
create table if not exists api_private.kink_filter_count_cache (
  signed_in boolean primary key,
  slugs text[] not null,         -- the registry slugs the counts were computed for
  counts jsonb not null,         -- {slug: [event_count, venue_count]}
  computed_at timestamptz not null
);
revoke all on api_private.kink_filter_count_cache from public, anon, authenticated;

create or replace function public.kink_filter_terms_list()
 returns table(slug text, name text, label text, short_description text, term_group text, sort integer, applies_to text[], public_without_18 boolean, event_count bigint, venue_count bigint)
 language plpgsql volatile security definer set search_path to ''
as $fn$
#variable_conflict use_column
declare
  v_signed_in boolean := (select auth.uid()) is not null;
  v_slugs text[];
  v_counts jsonb;
begin
  select coalesce(array_agg(t.slug order by t.slug), '{}') into v_slugs
    from public.kink_filter_terms k
    join public.unified_tags t on t.id = k.tag_id
   where k.enabled and t.status = 'active' and t.merged_into_id is null;

  select c.counts into v_counts from api_private.kink_filter_count_cache c
   where c.signed_in = v_signed_in and c.slugs = v_slugs
     and c.computed_at > now() - interval '5 minutes';

  if v_counts is null then
    with ev as (
      select u.slug, count(*) as n
        from public.events e, unnest(e.tags) as u(slug)
       where e.tags && v_slugs and u.slug = any(v_slugs)
         and e.duplicate_of_id is null
         and e.status = 'active'
         and coalesce(e.end_date, e.start_date) >= now()
         and (not e.safety_gated or v_signed_in)
       group by u.slug
    ), ve as (
      select u.slug, count(*) as n
        from public.venues v, unnest(v.tags) as u(slug)
       where v.tags && v_slugs and u.slug = any(v_slugs)
         and v.duplicate_of_id is null
         and v.closed_at is null
         and (not v.safety_gated or v_signed_in)
       group by u.slug
    )
    select coalesce(jsonb_object_agg(s.slug, jsonb_build_array(coalesce(ev.n, 0), coalesce(ve.n, 0))), '{}')
      into v_counts
      from unnest(v_slugs) as s(slug)
      left join ev on ev.slug = s.slug
      left join ve on ve.slug = s.slug;
    -- One writer per refresh; everyone else who missed the cache used the live result.
    if pg_try_advisory_xact_lock(hashtext('kink_filter_count_cache')) then
      insert into api_private.kink_filter_count_cache (signed_in, slugs, counts, computed_at)
      values (v_signed_in, v_slugs, v_counts, now())
      on conflict (signed_in) do update
        set slugs = excluded.slugs, counts = excluded.counts, computed_at = excluded.computed_at;
    end if;
  end if;

  return query
  select t.slug, t.name, coalesce(k.label, t.name), t.short_description, k.term_group, k.sort,
         k.applies_to, k.public_without_18,
         coalesce((v_counts -> t.slug ->> 0)::bigint, 0), coalesce((v_counts -> t.slug ->> 1)::bigint, 0)
    from public.kink_filter_terms k
    join public.unified_tags t on t.id = k.tag_id
   where k.enabled and t.status = 'active' and t.merged_into_id is null
   order by k.term_group, k.sort, t.name;
end
$fn$;

-- ── verify ────────────────────────────────────────────────────────────────────
do $verify$
declare src text;
begin
  -- Comments stripped before searching, so a comment can neither satisfy nor trip a check.
  src := regexp_replace(pg_get_functiondef('api_private.personality_public_editorial(uuid[],text)'::regprocedure), '--[^\n]*', '', 'g');
  if src ~ 'to_jsonb\(p\)' or src !~ 'LANGUAGE plpgsql' or src !~ 'p\.visibility = ''public''' or src !~ 'p\.duplicate_of_id is null' then
    raise exception 'V1 failed: personality_public_editorial body is not the expected one';
  end if;

  src := regexp_replace(pg_get_functiondef('api_private.get_admin_review_work_summary()'::regprocedure), '--[^\n]*', '', 'g');
  if src ~ 'admin_review_authorized_source_keys' or src !~ 'get_admin_review_summary\(\)' then
    raise exception 'V2 failed: get_admin_review_work_summary body is not the expected one';
  end if;
  src := regexp_replace(pg_get_functiondef('api_private.get_admin_review_summary()'::regprocedure), '--[^\n]*', '', 'g');
  if src !~ 'errcode=''42501''' or src ~ 'execute format' then
    raise exception 'V3 failed: get_admin_review_summary body is not the expected one';
  end if;
  if (select count(*) from pg_indexes where schemaname = 'public' and indexname in (
      'admin_review_repairs_created_idx', 'admin_review_decisions_automation_decided_idx',
      'entity_review_queue_machine_closed_idx', 'dedup_review_queue_machine_closed_idx')) <> 4 then
    raise exception 'V4 failed: review summary indexes missing';
  end if;

  src := regexp_replace(pg_get_functiondef('public.kink_filter_terms_list()'::regprocedure), '--[^\n]*', '', 'g');
  if src !~ 'where k\.enabled and t\.status = ''active'' and t\.merged_into_id is null\s+order by'
     or src !~ '\(not v\.safety_gated or v_signed_in\)' or src !~ '\(not e\.safety_gated or v_signed_in\)' then
    raise exception 'V5 failed: kink_filter_terms_list lost its registry or safety filter';
  end if;
  if has_table_privilege('anon', 'api_private.kink_filter_count_cache', 'select')
     or has_table_privilege('authenticated', 'api_private.kink_filter_count_cache', 'select') then
    raise exception 'V6 failed: kink count cache is readable by anon or authenticated';
  end if;
  if not has_function_privilege('anon', 'public.kink_filter_terms_list()', 'execute') then
    raise exception 'V7 failed: anon lost execute on kink_filter_terms_list';
  end if;
end
$verify$;
