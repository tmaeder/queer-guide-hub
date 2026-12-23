-- Wave 3: enqueue seven frequent jobs only when they have due work.
--
-- Measured 2026-12-22..23 (24 h):
--   redirect_webhooks_dispatch        272/272 empty   redirect_webhook_deliveries: 0 rows
--   redirect_domain_provisioner       272/272 empty   redirect_domain_jobs: 0 rows
--   redirect_domain_instruction_mail  272/272 empty   redirect_domain_instruction_mail: 0 rows
--   redirect_access_notifications     272/272 empty   redirect_access_mail: 0 rows
--   push_realtime                     271/272 empty   reservations in the future: 0
--   workflow_dispatcher_1min (every minute)  804/1,313 dispatched nothing
--   event_description_pending                160/272 scanned nothing
--
-- Each automation gets a body_fn (the job_body_* mechanism of
-- job_enqueue_automation): it returns '{}' when the handler's claim would find
-- work, and NULL otherwise, in which case no job and no run row is written.
-- The predicates are supersets of each claim RPC's selection (the claim also
-- checks ownership, webhook enablement and dedupe), so a guard can wake a run
-- that then finds nothing, but never skip one that has work.
--
-- Every guard also returns '{}' once the automation has had no job for an
-- hour. That keeps the work the handlers do outside their selection:
-- prune_redirect_webhooks (secret expiry, retention deletes) and the
-- dm_push_queue retention delete in claim_dm_push_batch.
--
-- Rollback, per automation:
--   update admin_automations set action = action #- '{job,body_fn}' where slug = '<slug>';

create or replace function public.job_runtime_ran_within(p_slug text, p_window interval)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.runtime_jobs
     where dedupe_key = 'automation:' || p_slug and created_at > now() - p_window)
$$;

create or replace function public.job_body_redirect_webhooks()
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when exists (
      select 1 from public.redirect_webhook_deliveries q
       where (q.state in ('queued', 'retry') and q.next_attempt_at <= now())
          or (q.state = 'leased' and q.lease_until <= now()))
    or not public.job_runtime_ran_within('redirect_webhooks_dispatch', interval '1 hour')
  then '{}'::jsonb end
$$;

create or replace function public.job_body_redirect_domain_jobs()
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when exists (
      select 1 from public.redirect_domain_jobs
       where (state in ('queued', 'waiting', 'ready') and next_attempt_at <= now())
          or (state = 'leased' and lease_until <= now()))
    or not public.job_runtime_ran_within('redirect_domain_provisioner', interval '1 hour')
  then '{}'::jsonb end
$$;

create or replace function public.job_body_redirect_instruction_mail()
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when exists (
      select 1 from public.redirect_domain_instruction_mail
       where (state = 'queued' and next_attempt_at <= now())
          or (state = 'leased' and lease_until <= now()))
    or not public.job_runtime_ran_within('redirect_domain_instruction_mail', interval '1 hour')
  then '{}'::jsonb end
$$;

create or replace function public.job_body_redirect_access_mail()
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when exists (
      select 1 from public.redirect_access_mail
       where (state = 'queued' and next_attempt_at <= now())
          or (state = 'leased' and lease_until <= now()))
    or not public.job_runtime_ran_within('redirect_access_notifications', interval '1 hour')
  then '{}'::jsonb end
$$;

-- push_realtime runs handleDm and handleNextItem: pending DMs, or a
-- reservation starting in the 25-35 minute window push_next_item_candidates
-- reads (without its per-day dedupe, so a superset).
create or replace function public.job_body_push_realtime()
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when exists (select 1 from public.dm_push_queue where processed_at is null)
    or exists (
      select 1 from public.reservations r
       where r.start_at between now() + interval '25 minutes' and now() + interval '35 minutes'
         and r.status in ('pending', 'confirmed'))
    or not public.job_runtime_ran_within('push_realtime', interval '1 hour')
  then '{}'::jsonb end
$$;

-- The DAG stepper: only messages already visible (vt <= now()) can be read.
-- Delayed retries become visible on their own, so the guard re-evaluates them
-- each minute. 15-minute fallback: it is the sole stepper for every DAG.
-- plpgsql, not sql: pgmq's queue table is created by the extension at run
-- time and is absent from schema-only databases (the CI snapshot), where a sql
-- body would fail at CREATE. A missing queue fails open: run the dispatcher.
create or replace function public.job_body_workflow_dispatcher()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if exists (select 1 from pgmq.q_pipeline_steps where vt <= now())
     or not public.job_runtime_ran_within('workflow_dispatcher_1min', interval '15 minutes') then
    return '{}'::jsonb;
  end if;
  return null;
exception when undefined_table then
  return '{}'::jsonb;
end
$$;

-- claim_event_description_jobs('pending', ...)'s own selection.
create or replace function public.job_body_event_description_pending()
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when exists (
      select 1 from api_private.event_description_jobs j
       where (j.state = 'pending' or (j.state = 'working' and j.stage = 'pending'))
         and j.available_at <= now())
    or not public.job_runtime_ran_within('event_description_pending', interval '1 hour')
  then '{}'::jsonb end
$$;

do $grants$
declare f text;
begin
  foreach f in array array['job_runtime_ran_within(text,interval)', 'job_body_redirect_webhooks()',
    'job_body_redirect_domain_jobs()', 'job_body_redirect_instruction_mail()',
    'job_body_redirect_access_mail()', 'job_body_push_realtime()',
    'job_body_workflow_dispatcher()', 'job_body_event_description_pending()']
  loop
    execute format('revoke all on function public.%s from public, anon, authenticated', f);
    execute format('grant execute on function public.%s to service_role', f);
  end loop;
end
$grants$;

update public.admin_automations a
   set action = jsonb_set(a.action, '{job,body_fn}', to_jsonb(m.fn)),
       updated_at = now()
  from (values
    ('redirect_webhooks_dispatch',       'job_body_redirect_webhooks'),
    ('redirect_domain_provisioner',      'job_body_redirect_domain_jobs'),
    ('redirect_domain_instruction_mail', 'job_body_redirect_instruction_mail'),
    ('redirect_access_notifications',    'job_body_redirect_access_mail'),
    ('push_realtime',                    'job_body_push_realtime'),
    ('workflow_dispatcher_1min',         'job_body_workflow_dispatcher'),
    ('event_description_pending',        'job_body_event_description_pending')
  ) as m(slug, fn)
 where a.slug = m.slug
   and a.action ? 'job';

do $verify$
declare r record;
begin
  -- Each guard must evaluate without error (a broken body_fn fails every firing).
  perform public.job_body_redirect_webhooks(), public.job_body_redirect_domain_jobs(),
          public.job_body_redirect_instruction_mail(), public.job_body_redirect_access_mail(),
          public.job_body_push_realtime(), public.job_body_workflow_dispatcher(),
          public.job_body_event_description_pending();
  for r in select slug, action->'job'->>'body_fn' fn from public.admin_automations
            where slug in ('redirect_webhooks_dispatch','redirect_domain_provisioner',
                           'redirect_domain_instruction_mail','redirect_access_notifications','push_realtime',
                           'workflow_dispatcher_1min','event_description_pending')
              and action ? 'job'
  loop
    if r.fn is null or r.fn !~ '^job_body_[a-z0-9_]{1,54}$' then
      raise exception '% has no valid body_fn (%)', r.slug, r.fn;
    end if;
  end loop;
  if has_function_privilege('anon', 'public.job_body_push_realtime()', 'execute') then
    raise exception 'job_body_push_realtime is callable by anon';
  end if;
end
$verify$;
