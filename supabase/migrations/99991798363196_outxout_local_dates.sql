-- Out x Out events carry a one-line description we generate ourselves. It named
-- the UTC date, which is the next day for most American evenings: 6,440 of the
-- 7,915 on 2026-12-27. source-outxout now uses the venue's day; this corrects
-- the stored ones. Only the untouched generated sentence is changed, never an
-- edited text. Translations of it repeat the wrong date and are dropped, so
-- they are made again when a reader asks for one.
--
-- An event update takes ~55 ms with its triggers, so this runs as a small job,
-- soonest events first, and switches itself off when nothing is left.
set local lock_timeout = '5s';

create or replace function api_private.run_outxout_local_dates(p_batch integer default 200)
returns jsonb language plpgsql security definer set search_path = '' as $fn$
declare v_n integer;
begin
  with wrong as (
    select e.id,
      to_char(e.start_date at time zone 'UTC', 'YYYY-MM-DD') utc_day,
      to_char(e.start_date at time zone z.name, 'YYYY-MM-DD') local_day
    from public.events e join pg_catalog.pg_timezone_names z on z.name = e.timezone
    where e.duplicate_of_id is null
      and e.description like '% takes place%. See the organiser for programme details.'
      and coalesce(e.field_provenance#>>'{description,actor_kind}', '') <> 'human'
      and exists (select 1 from public.event_sources s where s.event_id = e.id and s.source_slug like '%outxout%')
  ), batch as (
    select w.* from wrong w join public.events e on e.id = w.id
    where w.utc_day <> w.local_day
      and e.description ~ ('^.+ takes place( in .+)? on ' || w.utc_day || '\. See the organiser for programme details\.$')
    order by (e.start_date >= now()) desc, e.start_date
    limit least(greatest(coalesce(p_batch, 200), 1), 500)
    for update of e skip locked
  )
  update public.events e set
    description = replace(e.description, ' on ' || b.utc_day || '. See the organiser', ' on ' || b.local_day || '. See the organiser'),
    description_i18n = '{}'::jsonb
  from batch b where b.id = e.id;
  get diagnostics v_n = row_count;
  if v_n = 0 then
    update public.admin_automations set enabled = false,
      description = 'Finished: no generated Out x Out description names the UTC date any more.'
    where slug = 'outxout_local_dates';
    perform cron.unschedule(jobid) from cron.job where jobname = 'outxout_local_dates';
  end if;
  return jsonb_build_object('corrected', v_n);
end $fn$;
revoke all on function api_private.run_outxout_local_dates(integer) from public, anon, authenticated;
grant execute on function api_private.run_outxout_local_dates(integer) to service_role;

insert into public.admin_automations (slug, name, description, managed_by, enabled, trigger, action, schedule)
values ('outxout_local_dates', 'Out x Out local dates',
  'One-off: corrects the date in generated Out x Out descriptions, then switches itself off.', 'system', true, '{"type":"schedule"}',
  jsonb_build_object('type', 'cron', 'fn', 'api_private.run_outxout_local_dates', 'jobname', 'outxout_local_dates',
    'command', 'select api_private.run_outxout_local_dates(200);'), '1-59/3 * * * *')
on conflict (slug) do nothing;
select cron.schedule('outxout_local_dates', a.schedule, a.action->>'command') from public.admin_automations a
where a.slug = 'outxout_local_dates' and a.enabled;
