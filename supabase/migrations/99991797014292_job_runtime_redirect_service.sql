-- Next family on the job runtime: the redirect service's background work.
--
--   redirect_domain_provisioner       redirect-domain-provisioner       every 5 minutes
--   redirect_domain_instruction_mail  redirect-domain-instruction-mail  every 5 minutes
--   redirect_webhooks_dispatch        redirect-webhooks-dispatch        every 5 minutes
--   redirect_access_notifications     redirect-access-notifications     every 5 minutes
--   redirect_qr_assets_cleanup        redirect-qr-assets-cleanup        hourly
--
-- Measured 2026-12-08..11: 4,414 runs, 28 closed 'partial', none 'error'.
-- Earlier totals are not comparable: until 2026-12-08 these ran every minute.
-- Like every pg_net automation they lost their outcomes in the 2026-12-04..07
-- reaper incident; on the runtime an outcome no longer depends on the reaper.
--
-- All five gate on requireInternalOrAdmin, which accepts the internal secret
-- job-runner sends. Every body is the literal {} and every timeout is 60 s.
--
-- ROLLBACK: select public.job_runtime_revert_automation('<slug>');

do $adopt$
declare
  r record;
  v_out text;
  v_adopted integer := 0;
begin
  for r in
    select * from (values
      ('redirect_domain_provisioner',      'redirect-domain-provisioner'),
      ('redirect_domain_instruction_mail', 'redirect-domain-instruction-mail'),
      ('redirect_webhooks_dispatch',       'redirect-webhooks-dispatch'),
      ('redirect_access_notifications',    'redirect-access-notifications'),
      ('redirect_qr_assets_cleanup',       'redirect-qr-assets-cleanup')
    ) as t(slug, fn)
  loop
    v_out := public.job_runtime_adopt_invoke_automation(r.slug, r.fn);
    raise notice '% -> %', r.slug, v_out;
    if v_out = 'adopted' then v_adopted := v_adopted + 1; end if;
  end loop;
  raise notice 'job runtime adopted % redirect service automation(s)', v_adopted;
end
$adopt$;

-- Postconditions over END STATE, so a re-run or a concurrent edit composes.
do $verify$
declare
  v_bad text;
begin
  select string_agg(a.slug, ', ') into v_bad
  from public.admin_automations a
  join (values
      ('redirect_domain_provisioner',      'redirect-domain-provisioner'),
      ('redirect_domain_instruction_mail', 'redirect-domain-instruction-mail'),
      ('redirect_webhooks_dispatch',       'redirect-webhooks-dispatch'),
      ('redirect_access_notifications',    'redirect-access-notifications'),
      ('redirect_qr_assets_cleanup',       'redirect-qr-assets-cleanup')
    ) as t(slug, fn) on t.slug = a.slug
  left join cron.job j on j.jobname = coalesce(a.action->>'jobname', a.slug)
  where a.action ? 'job'
    and (
      a.action->>'command' <> 'select public.job_enqueue_automation(' || quote_literal(a.slug) || ')'
      or not (a.action ? 'legacy_command')
      or a.action->'job'->>'function' is distinct from t.fn
      or jsonb_typeof(a.action->'job'->'body') <> 'object'
      or (a.enabled and (j.jobid is null or j.command <> a.action->>'command'))
    );
  if v_bad is not null then
    raise exception 'P1 failed: redirect service automations not in their adopted state: %', v_bad;
  end if;
end
$verify$;
