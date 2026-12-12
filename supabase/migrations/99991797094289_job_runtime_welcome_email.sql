-- welcome_email_dispatch on the job runtime (every 15 minutes).
--
-- The cron called run_welcome_email_dispatch(), which looped over up to 20
-- users with no welcome email and a confirmed address and posted once per
-- user to send-welcome-email. A runtime job is one call, so the loop moves
-- into the function: send-welcome-email gains a batch mode ({"batch":20}, no
-- user_id) that reads the same selection from welcome_email_due() and sends
-- to each user with the same per-user code. Each send stays idempotent twice
-- over: profiles.welcome_email_sent_at is checked first, and sendEmail uses
-- the idempotency key welcome:<user_id>.
--
-- job_body_welcome_email() returns NULL while nobody is due, so a quiet
-- firing enqueues nothing, as the helper's empty loop posted nothing.
-- Measured 2026-12-12: 6 welcome emails in 7 days, all answered 200, none due.
--
-- max_attempts stays 1, like the other member messaging jobs: a failed or
-- timed-out batch is not retried. The next firing picks up anyone still due.
--
-- run_welcome_email_dispatch() stays in place, unused; reverting points the
-- cron back at it. ROLLBACK: select public.job_runtime_revert_automation('welcome_email_dispatch');

create or replace function public.welcome_email_due(p_limit integer default 20)
returns table(user_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select p.user_id
  from public.profiles p
  join auth.users u on u.id = p.user_id
  where p.welcome_email_sent_at is null
    and u.email_confirmed_at is not null
  order by u.created_at
  limit greatest(1, least(coalesce(p_limit, 20), 50))
$$;
revoke all on function public.welcome_email_due(integer) from public, anon, authenticated;
grant execute on function public.welcome_email_due(integer) to service_role;

create or replace function public.job_body_welcome_email()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select case when exists (select 1 from public.welcome_email_due(1)) then '{}'::jsonb end
$$;
revoke all on function public.job_body_welcome_email() from public, anon, authenticated;
grant execute on function public.job_body_welcome_email() to service_role;

do $adopt$
declare
  a       record;
  v_cmd   text;
  v_helper text;
  v_new   text := 'select public.job_enqueue_automation(''welcome_email_dispatch'')';
  v_jobid bigint;
begin
  select id, slug, action into a from public.admin_automations where slug = 'welcome_email_dispatch';
  if a.id is null then
    raise notice 'welcome_email_dispatch: no registry row';
    return;
  end if;
  if a.action ? 'job' then
    raise notice 'welcome_email_dispatch: already on the job runtime';
    return;
  end if;
  select jobid, command into v_jobid, v_cmd
  from cron.job where jobname = coalesce(a.action->>'jobname', a.slug);
  v_cmd := coalesce(a.action->>'command', v_cmd, '');
  v_helper := coalesce(regexp_replace(pg_get_functiondef(to_regprocedure('public.run_welcome_email_dispatch()')), '--[^' || chr(10) || ']*', '', 'g'), '');
  if v_cmd !~* '\mpublic\.run_welcome_email_dispatch\s*\('
     or position('/functions/v1/send-welcome-email''' in v_helper) = 0
     or position('welcome_email_sent_at IS NULL' in v_helper) = 0
     or position('email_confirmed_at IS NOT NULL' in v_helper) = 0
     or position('LIMIT 20' in v_helper) = 0 then
    raise notice 'welcome_email_dispatch: cron or helper is not the expected dispatch; not adopted';
    return;
  end if;

  update public.admin_automations
  set action = action || jsonb_build_object(
        'legacy_command', v_cmd,
        'command', v_new,
        'job', jsonb_build_object(
          'kind', 'invoke_function',
          'function', 'send-welcome-email',
          'body', jsonb_build_object('batch', 20),
          'body_fn', 'job_body_welcome_email',
          'timeout_ms', 180000))
  where id = a.id;

  if v_jobid is not null then
    perform cron.alter_job(v_jobid, command => v_new);
  end if;
end
$adopt$;

do $verify$
begin
  -- P1: adopted state, with its gate, batch body and rollback input.
  if exists (
    select 1 from public.admin_automations a
    left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
    where a.slug = 'welcome_email_dispatch' and a.action ? 'job'
      and (
        a.action->>'command' <> 'select public.job_enqueue_automation(''welcome_email_dispatch'')'
        or position('run_welcome_email_dispatch' in coalesce(a.action->>'legacy_command', '')) = 0
        or a.action->'job'->>'function' is distinct from 'send-welcome-email'
        or a.action->'job'->'body' is distinct from '{"batch":20}'::jsonb
        or a.action->'job'->>'body_fn' is distinct from 'job_body_welcome_email'
        or coalesce((a.action->'job'->>'max_attempts')::integer, 1) <> 1
        or (a.enabled and (j.jobid is null or j.command <> a.action->>'command'))
      )
  ) then
    raise exception 'P1 failed: welcome_email_dispatch not in its adopted state';
  end if;

  -- P2: the due list is callable only by service_role.
  if has_function_privilege('anon', 'public.welcome_email_due(integer)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.welcome_email_due(integer)', 'EXECUTE') then
    raise exception 'P2 failed: welcome_email_due is reachable by anon or authenticated';
  end if;
end
$verify$;
