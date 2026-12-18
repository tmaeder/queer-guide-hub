-- Review summary: read the per-minute snapshot, serve a per-role cache.
--
-- Measured 2026-12-18 (pg_stat_statements, 26 days):
--   get_admin_review_work_summary   86,122 calls, mean 1.86 s, max 12 s
--   get_admin_review_grouped_summary   never completes inside its 1.5 s
--   wrapper timeout: it reads the live grouped view, which runs
--   admin_review_needs_human() and the jsonb grouping over ~8k cases.
-- The admin sidebar asks for the summary on every admin page. Each load
-- waited ~2 s for the grouped attempt to time out, then 2-12 s for the
-- work summary fallback.
--
-- 1. compute_review_grouped_summary(): the grouped summary body, reading
--    api_private.review_grouped_snapshot_rows (refreshed every minute by
--    review_grouped_snapshot) instead of the live grouped view. The snapshot
--    already stores work_stage and needs_human per grouped row; the three
--    remaining fields (next attempt, block reason, SLA) come from the
--    representative case, joined the same way admin_review_case_worklist does.
--    The snapshot is built over the admin source scope. A moderator gets the
--    snapshot rows inside their sources; bundling across sources they cannot
--    read can differ slightly from a live per-role grouping.
-- 2. review_summary_cache + refresh_review_summary_cache() (cron, every
--    2 minutes; ~5-17 s per pass on the contended instance): one row per (kind, role). get_admin_review_grouped_summary()
--    returns the cached row when it is under 5 minutes old, else computes.
--    Staff checks are unchanged: the role key is null for non-staff, which
--    falls through to the compute path and its existing 42501.
set lock_timeout='5s';

create table if not exists api_private.review_summary_cache(
 kind text not null,
 role_key text not null check (role_key in ('admin','moderator','editor')),
 result jsonb not null,
 computed_at timestamptz not null,
 primary key (kind, role_key)
);
revoke all on api_private.review_summary_cache from public, anon, authenticated, service_role;

create or replace function api_private.review_summary_role_key()
returns text language sql stable security definer set search_path='' as $fn$
 select case
  when public.has_role_jwt('admin'::public.app_role) then 'admin'
  when public.has_role_jwt('moderator'::public.app_role) then 'moderator'
  when public.has_any_role_jwt(array['editor']::public.app_role[]) then 'editor'
 end
$fn$;
revoke all on function api_private.review_summary_role_key() from public, anon, authenticated, service_role;

-- Clone the live grouped summary under a new name, with the snapshot as its source.
do $patch$
declare v_def text; v_from text; v_to text;
begin
 v_def := pg_get_functiondef('api_private.get_admin_review_grouped_summary()'::regprocedure);
 v_from := $old$  select w.source_keys,w.work_stage,w.created_at,w.next_attempt_at,w.outcome->>'reason' block_reason,
   w.member_count,w.updated_at,coalesce((w.item->>'sla_hours')::integer,168) sla_hours,
   api_private.admin_review_needs_human(w.source_keys,w.item,w.read_risk,w.work_stage,w.read_escalated) needs_input
  from api_private.admin_review_grouped_worklist w where w.source_keys <@ v_sources$old$;
 v_to := $new$  select w.source_keys,w.work_stage,w.created_at,coalesce(a.next_attempt_at,j.next_attempt_at) next_attempt_at,
   coalesce(a.outcome,j.outcome)->>'reason' block_reason,
   w.member_count,w.updated_at,coalesce((c.item->>'sla_hours')::integer,168) sla_hours,
   w.needs_human needs_input
  from api_private.review_grouped_snapshot_rows w
  join public.admin_review_cases c on c.id=w.representative_id
  left join public.admin_review_research_jobs j on j.case_id=c.id
  left join public.admin_review_automation_jobs a on a.case_id=c.id and a.fingerprint=c.fingerprint
   and a.policy_version='jev-review-v1'
  where w.source_keys <@ v_sources$new$;
 if (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from) <> 1 then
  raise exception 'grouped summary source block not found exactly once';
 end if;
 v_def := replace(v_def, v_from, v_to);
 v_def := replace(v_def, 'FUNCTION api_private.get_admin_review_grouped_summary()',
  'FUNCTION api_private.compute_review_grouped_summary()');
 if position('api_private.compute_review_grouped_summary()' in v_def) = 0 then
  raise exception 'grouped summary rename failed';
 end if;
 execute v_def;
end $patch$;
revoke all on function api_private.compute_review_grouped_summary() from public, anon, authenticated, service_role;

create or replace function api_private.get_admin_review_grouped_summary()
returns jsonb language plpgsql stable security definer
set search_path=public, pg_temp set plan_cache_mode=force_custom_plan as $fn$
declare v_key text; v_cached jsonb;
begin
 v_key := api_private.review_summary_role_key();
 if v_key is not null then
  select result into v_cached from api_private.review_summary_cache
   where kind='grouped' and role_key=v_key and computed_at > now() - interval '5 minutes';
  if v_cached is not null then return v_cached; end if;
 end if;
 return api_private.compute_review_grouped_summary();
end $fn$;

create or replace function api_private.refresh_review_summary_cache()
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare k text; t0 timestamptz; v_out jsonb := '{}'; v_prev text := current_setting('request.jwt.claims', true);
begin
 if auth.uid() is not null then raise exception 'Internal actor required' using errcode='42501'; end if;
 if not pg_try_advisory_xact_lock(hashtext('refresh_review_summary_cache')) then
  return jsonb_build_object('skipped','already_running');
 end if;
 foreach k in array array['admin','moderator','editor'] loop
  if k <> 'admin' and not exists(select 1 from public.user_roles where role = k::public.app_role) then continue; end if;
  t0 := clock_timestamp();
  perform set_config('request.jwt.claims', jsonb_build_object('user_role',k,'role','authenticated')::text, true);
  insert into api_private.review_summary_cache(kind, role_key, result, computed_at)
  values ('grouped', k, api_private.compute_review_grouped_summary(), now())
  on conflict (kind, role_key) do update set result = excluded.result, computed_at = excluded.computed_at;
  v_out := v_out || jsonb_build_object(k, round(extract(epoch from clock_timestamp() - t0) * 1000));
 end loop;
 perform set_config('request.jwt.claims', coalesce(v_prev, ''), true);
 return v_out;
end $fn$;
revoke all on function api_private.refresh_review_summary_cache() from public, anon, authenticated, service_role;

insert into public.admin_automations(slug, name, description, managed_by, enabled, trigger, schedule, action, lifecycle_state)
values ('review_summary_cache', 'Review summary cache',
 'Precomputes the review sidebar summary per staff role from the grouped snapshot.', 'system', true,
 '{"type":"schedule"}', '*/2 * * * *',
 '{"type":"cron","jobname":"review_summary_cache","fn":"api_private.refresh_review_summary_cache","command":"set statement_timeout=''45s''; select api_private.refresh_review_summary_cache();"}',
 'active')
on conflict (slug) do nothing;
select cron.schedule(slug, schedule, public.admin_automation_effective_command(slug, action->>'command'))
 from public.admin_automations where slug = 'review_summary_cache';

-- Europlus city-only captures: 4,325 pending, retired 12 per 5 min (~30 h).
-- One pass of 60 measured 21 s, so 150 per 2 min fits the timeout and drains
-- the backlog in about an hour; once drained the selection is near-empty.
update public.admin_automations set schedule='*/2 * * * *',
 action = jsonb_set(action, '{command}',
  to_jsonb('set statement_timeout=''110s''; select api_private.retire_europlus_city_placeholders(150,false);'::text))
where slug='review_europlus_city_placeholders';
select cron.alter_job(j.jobid, schedule := a.schedule,
 command := public.admin_automation_effective_command(a.slug, a.action->>'command'))
from public.admin_automations a join cron.job j on j.jobname = a.slug
where a.slug='review_europlus_city_placeholders';

do $verify$
declare v jsonb; v_live jsonb;
begin
 if position('review_grouped_snapshot_rows' in regexp_replace(pg_get_functiondef('api_private.compute_review_grouped_summary()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0
 then raise exception 'P1 failed: compute does not read the snapshot'; end if;
 if position('admin_review_grouped_worklist' in regexp_replace(pg_get_functiondef('api_private.compute_review_grouped_summary()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) > 0
 then raise exception 'P2 failed: compute still reads the live grouped view'; end if;
 v := api_private.refresh_review_summary_cache();
 if not (v ? 'admin') then raise exception 'P3 failed: admin summary not cached: %', v; end if;
 select result into v from api_private.review_summary_cache where kind='grouped' and role_key='admin';
 if v is null or v->>'human_total' is null or v->>'case_total' is null or jsonb_typeof(v->'source_health') <> 'array'
 then raise exception 'P4 failed: cached summary is missing keys'; end if;
 perform set_config('request.jwt.claims', '{"user_role":"admin","role":"authenticated"}', true);
 v_live := api_private.get_admin_review_grouped_summary();
 if v_live->>'case_total' is distinct from v->>'case_total' then raise exception 'P5 failed: wrapper does not serve the cache'; end if;
 perform set_config('request.jwt.claims', '', true);
end $verify$;
reset lock_timeout;
