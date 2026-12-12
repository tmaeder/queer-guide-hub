-- Production-shaped stubs for jobRuntimeBehaviour.test.ts. The trigger and the
-- command wrapper are copies of the live definitions as of 2026-12-11; the
-- reaper is reduced to its selection clause (the patch anchor) and the
-- zero-request no-op-success branch the patch exists to avoid.
do $$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
end $$;
create type public.app_role as enum ('admin','moderator','editor','user');
create function public.has_role_jwt(required_role public.app_role) returns boolean language sql stable as $$ select false $$;

create schema cron;
create table cron.job (jobid bigserial primary key, jobname text unique, schedule text, command text, active boolean default true);
create function cron.schedule(p_name text, p_sched text, p_cmd text) returns bigint language plpgsql as $$
declare v bigint; begin
  insert into cron.job(jobname, schedule, command) values (p_name, p_sched, p_cmd)
  on conflict (jobname) do update set schedule=excluded.schedule, command=excluded.command returning jobid into v;
  return v; end $$;
create function cron.alter_job(job_id bigint, schedule text default null, command text default null) returns void language plpgsql as $$
begin update cron.job j set schedule = coalesce(alter_job.schedule, j.schedule), command = coalesce(alter_job.command, j.command) where j.jobid = job_id; end $$;
create function cron.unschedule(p_name text) returns boolean language plpgsql as $$ begin delete from cron.job where jobname=p_name; return true; end $$;

create table public.admin_automations (
  id uuid primary key default gen_random_uuid(), slug text unique not null, name text, description text,
  managed_by text, enabled boolean not null default true, trigger jsonb, conditions jsonb, action jsonb, schedule text,
  last_run_at timestamptz, last_run_status text, consecutive_failures integer not null default 0,
  auto_pause_threshold integer not null default 3, lifecycle_state text default 'active',
  consecutive_partials integer not null default 0);
create table public.admin_automation_runs (
  id bigserial primary key, automation_id uuid references public.admin_automations(id) on delete cascade,
  automation_slug text not null, started_at timestamptz not null default now(), finished_at timestamptz,
  status text not null check (status in ('success','partial','error','dry_run','running')),
  items_examined integer not null default 0, items_changed integer not null default 0,
  summary jsonb, error text, cron_runid bigint);
create table public.admin_automation_tracked_callers (fn_name text);

-- Production copy (2026-12-11) of admin_automation_runs_after_finish.
CREATE OR REPLACE FUNCTION public.admin_automation_runs_after_finish()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO ''
AS $function$
declare
  v_now_failures integer; v_threshold integer; v_jobname text;
begin
  if new.finished_at is null then return new; end if;
  if tg_op = 'UPDATE' and old.finished_at is not null then return new; end if;
  if new.status = 'error' then
    update public.admin_automations
    set consecutive_failures = consecutive_failures + 1, consecutive_partials = 0,
        last_run_at = new.finished_at, last_run_status = 'error'
    where id = new.automation_id
    returning consecutive_failures, auto_pause_threshold, coalesce(action->>'jobname', slug)
    into v_now_failures, v_threshold, v_jobname;
    if v_now_failures is not null and v_now_failures >= v_threshold then
      update public.admin_automations set enabled = false, lifecycle_state = 'auto_paused', last_run_status = 'auto_paused'
      where id = new.automation_id;
      new.summary := coalesce(new.summary, '{}'::jsonb) || jsonb_build_object('auto_paused', true);
      begin
        if exists (select 1 from cron.job where jobname = v_jobname) then perform cron.unschedule(v_jobname); end if;
      exception when others then new.summary := new.summary || jsonb_build_object('unschedule_error', sqlerrm);
      end;
    end if;
  elsif new.status = 'success' then
    update public.admin_automations set consecutive_failures = 0, consecutive_partials = 0,
        last_run_at = new.finished_at, last_run_status = 'success' where id = new.automation_id;
  elsif new.status = 'partial' then
    update public.admin_automations set consecutive_partials = consecutive_partials + 1,
        last_run_at = new.finished_at, last_run_status = 'partial' where id = new.automation_id;
  end if;
  return new;
end;
$function$;
create trigger admin_automation_runs_after_finish_trg before insert or update on public.admin_automation_runs
  for each row execute function public.admin_automation_runs_after_finish();

-- Production copy (2026-12-11) of admin_automation_effective_command.
CREATE OR REPLACE FUNCTION public.admin_automation_effective_command(p_slug text, p_command text)
 RETURNS text LANGUAGE plpgsql STABLE SET search_path TO ''
AS $function$
declare
  v_cmd text; v_prefix text; v_tracked boolean := false; v_expected_requests integer := 0;
begin
  if p_command is null or btrim(p_command) = '' then return null; end if;
  v_cmd := btrim(p_command);
  v_prefix := 'SELECT public.admin_automation_run_begin(' || quote_literal(p_slug) || ', ';
  if left(v_cmd, length(v_prefix)) = v_prefix
     and substring(v_cmd from length(v_prefix) + 1) ~ '^[1-9][0-9]*\);[[:space:]]+' then
    return p_command;
  end if;
  if lower(left(v_cmd, length('SELECT public.admin_automation_run_begin('))) = lower('SELECT public.admin_automation_run_begin(') then
    raise exception 'admin automation command has an unexpected run-begin wrapper for %', p_slug;
  end if;
  if v_cmd ilike '%net.http_post%' then
    v_cmd := regexp_replace(v_cmd, '\mnet\.http_post\M', 'public.automation_http_post', 'gi');
    v_tracked := true;
    v_expected_requests := (length(lower(v_cmd)) - length(replace(lower(v_cmd), 'public.automation_http_post', ''))) / length('public.automation_http_post');
  end if;
  if not v_tracked then
    select exists (select 1 from public.admin_automation_tracked_callers c where v_cmd ~* ('\m' || c.fn_name || '\s*\(')) into v_tracked;
    if v_tracked then v_expected_requests := 1; end if;
  end if;
  if not v_tracked then return p_command; end if;
  if right(btrim(v_cmd), 1) <> ';' then v_cmd := v_cmd || ';'; end if;
  return 'SELECT public.admin_automation_run_begin(' || quote_literal(p_slug) || ', ' || greatest(v_expected_requests, 1) || '); ' || v_cmd;
end;
$function$;

-- Reduced reaper: same selection clause as production (the anchor the patch
-- targets) and the zero-request "no-op success" branch that motivates it.
CREATE OR REPLACE FUNCTION public.admin_automation_reap_runs(p_grace_seconds integer DEFAULT 120)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE r record; n int := 0;
BEGIN
  FOR r IN
    SELECT run.id FROM (SELECT id, started_at, status FROM public.admin_automation_runs
      WHERE status='running' AND NOT coalesce(summary,'{}'::jsonb) ? 'pipeline_run_id'
      ORDER BY started_at,id LIMIT 200) run
  LOOP
    UPDATE public.admin_automation_runs SET status = 'success', finished_at = now(),
      summary = jsonb_build_object('no_request', true) WHERE id = r.id;
    n := n + 1;
  END LOOP;
  RETURN jsonb_build_object('finalized', n);
END;
$function$;

-- Shape of public.prideplaces_scan_runs (99991795026479), reduced to the columns read here.
create table public.prideplaces_scan_runs (
  id uuid primary key, status text not null, lease_until timestamptz, created_at timestamptz not null default now());

-- The ingestion backstop gates (production reads the per-domain queue and its
-- controls), reduced to a switch: a domain listed here is closed.
create table public.test_backstop_closed (domain text primary key);
create function public.ingestion_domain_backstop_allowed(p_domain text) returns boolean
language sql as $$ select not exists (select 1 from public.test_backstop_closed where domain = p_domain) $$;
create function public.city_ingestion_backstop_allowed() returns boolean
language sql as $$ select not exists (select 1 from public.test_backstop_closed where domain = 'city') $$;

-- Workflow registry and runs (99991797088162), production columns as of
-- 2026-12-12, reduced to what enqueue_workflow and its reaper touch.
create table public.workflow_definitions (
  id uuid primary key default gen_random_uuid(), name text unique not null,
  edge_function text not null, queue_name text not null default 'direct',
  default_payload jsonb, max_concurrency integer, timeout_seconds integer,
  is_enabled boolean default true);
create table public.workflow_runs (
  id uuid primary key default gen_random_uuid(), definition_id uuid,
  workflow_name text not null, queue_name text not null, status text not null
    check (status in ('queued','running','completed','failed','dead_letter','cancelled')),
  attempt integer, max_attempts integer, input_payload jsonb, output_result jsonb,
  error_message text, queued_at timestamptz, started_at timestamptz,
  completed_at timestamptz, duration_ms integer,
  triggered_by text check (triggered_by in ('cron','webhook','admin','api','system','db_trigger')),
  idempotency_key text, created_at timestamptz default now(), updated_at timestamptz,
  invoke_request_id bigint);

-- SQL helper dispatchers (99991797087845): the image tables the optimiser gate
-- reads, and two helpers shaped like production's (one post each).
create table public.image_assets (id uuid primary key default gen_random_uuid(),
  status text, optimization_status text);
create table public.image_asset_links (asset_id uuid, entity_type text);
create function public.run_social_card_refresh() returns void language plpgsql as $$
begin
  perform net.http_post(url := 'https://x.supabase.co/functions/v1/social-card-refresh',
    headers := jsonb_build_object('Content-Type','application/json'),
    body := jsonb_build_object('mode','both','batch',40));
end $$;
create function public.dispatch_marketplace_image_optimizer() returns jsonb language plpgsql as $$
declare v_request bigint;
begin
  select net.http_post(url:='https://x.supabase.co/functions/v1/optimize-images-batch',
    headers:=jsonb_build_object('Content-Type','application/json'),
    body:='{"batch_size":30,"entity_type":"marketplace_listing"}'::jsonb,
    timeout_milliseconds:=120000) into v_request;
  return jsonb_build_object('request_id', v_request);
end $$;
