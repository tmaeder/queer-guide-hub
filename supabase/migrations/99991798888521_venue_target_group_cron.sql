-- Daily run of api_private.propose_venue_target_groups() (added by
-- 20270101211846), so venues that gain tags after the one-off run also get
-- target-group proposals in the review inbox. The function skips venues with
-- an open proposal and never re-proposes an identical rejected one, so a daily
-- run only adds new rows. Measured on prod 2027-01-02: 1.4 s, 5 new proposals.
-- Registry row first, then the cron (registry of record, see CLAUDE.md).

insert into public.admin_automations
  (name, slug, description, trigger, schedule, action, conditions, enabled,
   managed_by, lifecycle_state, auto_pause_threshold)
values
  ('Venue target-group proposals',
   'venue_target_group_propose',
   'Daily: proposes venues.target_groups from the venue''s own tags (gay-bar -> gay, leather -> leather-kink, ...) into the review inbox at confidence 0.60. Not batchable, so the autoapprove cron never applies them; a human decides.',
   '{"type":"schedule"}'::jsonb,
   '47 7 * * *',
   jsonb_build_object('type', 'cron',
                      'command', 'select api_private.propose_venue_target_groups();',
                      'jobname', 'venue_target_group_propose'),
   '[]'::jsonb,
   true,
   'system',
   'active',
   3)
on conflict (slug) do nothing;

select cron.schedule('venue_target_group_propose', '47 7 * * *',
                     'select api_private.propose_venue_target_groups();');

do $verify$
begin
  if not exists (select 1 from public.admin_automations
                 where slug = 'venue_target_group_propose' and enabled) then
    raise exception 'venue_target_group_propose registry row missing or disabled';
  end if;
  if not exists (select 1 from cron.job
                 where jobname = 'venue_target_group_propose' and active) then
    raise exception 'venue_target_group_propose cron job missing or inactive';
  end if;
end
$verify$;
