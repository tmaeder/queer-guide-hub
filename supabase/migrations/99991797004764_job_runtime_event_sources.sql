-- First family on the job runtime: the 14 ev_fill_* event sources.
--
-- Chosen because they are the cleanest test of the runtime's claim: daily or
-- weekly, idempotent (they upsert into ingestion_staging on source_entity_id),
-- one function each, and they carry the measured defect the runtime exists to
-- remove. Over the 14 days before this migration: 1 run in 5 closed 'partial'
-- (outcome unknown) and the recorded duration averaged ~5.7 hours.
--
-- For each automation this migration:
--   * keeps the original command under action.legacy_command (rollback input),
--   * writes action.job = {kind, function, body, timeout_ms} DERIVED from the
--     live command, never retyped -- body and timeout are read out of it, and a
--     command that no longer has the expected shape is skipped and reported,
--   * replaces action.command with `select public.job_enqueue_automation(slug)`,
--   * re-points the live cron to that command (registry and cron agree, so the
--     nightly reconciler's command-drift branch is a no-op afterwards).
--
-- Schedules, enabled flags and auto_pause_threshold are untouched.
--
-- ROLLBACK: select public.job_runtime_revert_automation('<slug>'); restores the
-- legacy command in the registry and in cron.

create or replace function public.job_runtime_adopt_invoke_automation(
  p_slug     text,
  p_function text
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  a        record;
  v_cmd    text;
  v_body   text;
  v_tmo    text;
  v_new    text;
  v_jobid  bigint;
begin
  if p_function !~ '^[a-z0-9][a-z0-9-]{1,62}$' then
    raise exception 'bad function name %', p_function using errcode = '22023';
  end if;

  select id, slug, action into a from public.admin_automations where slug = p_slug;
  if a.id is null then return 'skipped: no registry row'; end if;
  if a.action ? 'job' then return 'skipped: already on the job runtime'; end if;

  v_cmd := a.action->>'command';
  if v_cmd is null
     or position('/functions/v1/' || p_function || '''' in v_cmd) = 0 then
    return 'skipped: command does not post to ' || p_function;
  end if;
  -- Exactly one post: a command posting twice is not one job.
  if (length(v_cmd) - length(replace(lower(v_cmd), 'http_post', ''))) / length('http_post') <> 1 then
    return 'skipped: command does not post exactly once';
  end if;

  v_body := substring(v_cmd from $re$body\s*:=\s*'(\{[^']*\})'::jsonb$re$);
  v_tmo  := substring(v_cmd from $re$timeout_milliseconds\s*:=\s*([0-9]+)$re$);
  if v_body is null then return 'skipped: body is not a literal jsonb'; end if;
  begin
    perform v_body::jsonb;
  exception when others then
    return 'skipped: body does not parse';
  end;

  v_new := 'select public.job_enqueue_automation(' || quote_literal(a.slug) || ')';

  update public.admin_automations
  set action = action
        || jsonb_build_object(
             'legacy_command', v_cmd,
             'command', v_new,
             'job', jsonb_build_object(
               'kind', 'invoke_function',
               'function', p_function,
               'body', v_body::jsonb,
               'timeout_ms', coalesce(v_tmo::integer, 120000)))
  where id = a.id;

  select jobid into v_jobid from cron.job
  where jobname = coalesce(a.action->>'jobname', a.slug);
  if v_jobid is not null then
    perform cron.alter_job(v_jobid, command => v_new);
  end if;

  return 'adopted';
end;
$$;

create or replace function public.job_runtime_revert_automation(p_slug text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  a       record;
  v_jobid bigint;
begin
  select id, slug, action into a from public.admin_automations where slug = p_slug;
  if a.id is null or not (a.action ? 'legacy_command') then
    return 'skipped: nothing to revert';
  end if;

  update public.admin_automations
  set action = (action - 'job' - 'legacy_command')
               || jsonb_build_object('command', a.action->>'legacy_command')
  where id = a.id;

  select jobid into v_jobid from cron.job
  where jobname = coalesce(a.action->>'jobname', a.slug);
  if v_jobid is not null then
    perform cron.alter_job(v_jobid,
      command => public.admin_automation_effective_command(a.slug, a.action->>'legacy_command'));
  end if;
  return 'reverted';
end;
$$;

revoke all on function public.job_runtime_adopt_invoke_automation(text, text) from public, anon, authenticated;
revoke all on function public.job_runtime_revert_automation(text) from public, anon, authenticated;
grant execute on function public.job_runtime_adopt_invoke_automation(text, text) to service_role;
grant execute on function public.job_runtime_revert_automation(text) to service_role;

do $adopt$
declare
  r record;
  v_out text;
  v_adopted integer := 0;
begin
  for r in
    select * from (values
      ('ev_fill_display_magazin', 'source-display-magazin'),
      ('ev_fill_eventfrog',       'source-eventfrog'),
      ('ev_fill_gay_ch',          'source-gay-ch'),
      ('ev_fill_gaytravel4u',     'source-gaytravel4u'),
      ('ev_fill_haz_ch',          'source-haz-ch'),
      ('ev_fill_kweer',           'source-kweer'),
      ('ev_fill_lgbtnetwork',     'source-lgbtnetwork'),
      ('ev_fill_may17',           'source-may17'),
      ('ev_fill_milchjugend',     'source-milchjugend'),
      ('ev_fill_qcal',            'source-qcal'),
      ('ev_fill_queer_kalender',  'source-queer-kalender'),
      ('ev_fill_queerde',         'source-queerde'),
      ('ev_fill_rheinfetisch',    'source-rheinfetisch'),
      ('ev_fill_ticketmaster',    'source-ticketmaster')
    ) as t(slug, fn)
  loop
    v_out := public.job_runtime_adopt_invoke_automation(r.slug, r.fn);
    raise notice '% -> %', r.slug, v_out;
    if v_out = 'adopted' then v_adopted := v_adopted + 1; end if;
  end loop;
  raise notice 'job runtime adopted % event source automation(s)', v_adopted;
end
$adopt$;

-- Postconditions over END STATE, so a re-run or a concurrent edit composes:
-- every ev_fill_* automation that is on the runtime must be scheduled as an
-- enqueue, carry its rollback input, and point at a valid function.
do $verify$
declare
  v_bad text;
begin
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
  where a.slug like 'ev\_fill\_%' and a.action ? 'job'
    and (
      a.action->>'command' <> 'select public.job_enqueue_automation(' || quote_literal(a.slug) || ')'
      or not (a.action ? 'legacy_command')
      or coalesce(a.action->'job'->>'function', '') !~ '^source-[a-z0-9-]+$'
      or jsonb_typeof(a.action->'job'->'body') <> 'object'
      or (a.enabled and (j.jobid is null or j.command <> a.action->>'command'))
    );
  if v_bad is not null then
    raise exception 'P1 failed: runtime-managed event sources not in their adopted state: %', v_bad;
  end if;
end
$verify$;
