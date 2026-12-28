-- run_event_inherit_moat_from_venue updated every matching event in one statement
-- and hit the timeout on 2026-12-21: 474 events were waiting, 234 of them upcoming.
-- It also copied the venue's target groups and its notes to the event.
--
-- What it does now:
--   Batches of 40, upcoming events first, locked rows skipped. Each run picks up
--   what is still missing, so a stopped run loses nothing.
--   Only facts about the building (steps, doors, toilets, parking, hearing loop).
--   What an event offers itself, such as sign language, captions or a companion
--   ticket, is never derived from the venue. Neither are target groups or notes.
--   The origin is recorded in field_provenance: the page can say that the facts
--   are the venue's, and they follow when the venue or the link changes.
--   An event's own details and an edit by a person are never replaced.
-- content_revisions and the content rule log record every change as before.

create or replace function api_private.venue_building_accessibility(p_attributes text[])
returns text[] language sql immutable set search_path to '' as $function$
  select coalesce(array_agg(distinct a order by a), '{}') from unnest(p_attributes) a
  where a in ('wheelchair-accessible', 'limited-wheelchair-access', 'not-wheelchair-accessible',
    'step-free-entrance', 'not-step-free', 'ramp-access', 'elevator-access', 'wide-doorways',
    'accessible-restroom', 'no-accessible-restroom', 'gender-neutral-restroom',
    'accessible-parking', 'hearing-loop', 'tactile-paving')
$function$;
revoke all on function api_private.venue_building_accessibility(text[]) from public, anon, authenticated;

drop function if exists public.run_event_inherit_moat_from_venue();
create function public.run_event_inherit_moat_from_venue(p_batch integer default 40)
returns jsonb language plpgsql security definer set search_path to 'public', 'pg_temp' as $function$
declare
  r record;
  filled integer := 0;
  followed integer := 0;
  cleared integer := 0;
  stop_at timestamptz := clock_timestamp() + interval '45 seconds';
begin
  for r in
    -- From the few venues with such facts to their events: a scan over all events
    -- is what made the old version run out of time.
    with places as materialized (
      select v.id, api_private.venue_building_accessibility(v.accessibility_attributes) as attributes
      from public.venues v
      where cardinality(v.accessibility_attributes) > 0 and v.duplicate_of_id is null
        and v.review_status is distinct from 'archived'
    ), candidates as materialized (
      select e.id, p.attributes, false as inherited
      from places p join public.events e on e.venue_id = p.id
      where cardinality(p.attributes) > 0 and e.duplicate_of_id is null
        and coalesce(cardinality(e.accessibility_attributes), 0) = 0
        and coalesce(e.field_provenance#>>'{accessibility_attributes,source}', '') not in ('manual', 'venue')
      union all
      -- Compared with what was handed over, not with the column: a rule on events
      -- may drop one of two contradicting terms.
      select e.id, coalesce(p.attributes, '{}'), true
      from public.events e left join places p on p.id = e.venue_id
      where cardinality(e.accessibility_attributes) > 0 and e.duplicate_of_id is null
        and e.field_provenance#>>'{accessibility_attributes,source}' = 'venue'
        and (e.field_provenance#>'{accessibility_attributes,value}' is distinct from to_jsonb(coalesce(p.attributes, '{}'))
          or e.field_provenance#>>'{accessibility_attributes,source_ref}' is distinct from e.venue_id::text)
    )
    select e.id, e.venue_id, c.attributes, c.inherited
    from candidates c join public.events e on e.id = c.id
    order by (e.start_date >= now()) desc nulls last, e.start_date, e.id
    limit greatest(1, least(coalesce(p_batch, 40), 200))
    for update of e skip locked
  loop
    exit when clock_timestamp() > stop_at;
    if cardinality(r.attributes) = 0 then
      update public.events set accessibility_attributes = '{}',
        field_provenance = field_provenance - 'accessibility_attributes' where id = r.id;
      cleared := cleared + 1;
      continue;
    end if;
    update public.events set accessibility_attributes = r.attributes,
      field_provenance = coalesce(field_provenance, '{}'::jsonb) || jsonb_build_object('accessibility_attributes',
        jsonb_build_object('source', 'venue', 'source_ref', r.venue_id, 'value', to_jsonb(r.attributes), 'at', now()))
    where id = r.id;
    if r.inherited then followed := followed + 1; else filled := filled + 1; end if;
  end loop;
  return jsonb_build_object('accessibility_inherited', filled, 'followed_venue', followed, 'cleared', cleared);
end;
$function$;
revoke all on function public.run_event_inherit_moat_from_venue(integer) from public, anon, authenticated;
grant execute on function public.run_event_inherit_moat_from_venue(integer) to service_role;

do $schedule$
begin
  update public.admin_automations set name = 'Venue accessibility for events',
    description = 'Hands the accessibility facts of the building to events at that venue, 40 per run. No target groups, no event services.'
  where slug = 'event_inherit_moat_from_venue';
  if exists (select 1 from cron.job where jobname = 'event_inherit_moat_from_venue') then
    perform public.cron_reschedule_logged('event_inherit_moat_from_venue', '14,44 * * * *', 'weekly bulk update replaced by batches of 40');
  end if;
end;
$schedule$;
