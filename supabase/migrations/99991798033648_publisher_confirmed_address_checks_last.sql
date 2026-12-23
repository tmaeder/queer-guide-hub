-- publisher_confirmed_event_address: run its expensive checks last, in a fixed order.
--
-- event_quality_scan (every 15 min, ~91 s a run) calls event_quality_findings once per
-- event, and that calls this function for every unlinked named-venue event. The planner
-- pushed `not exists (select from api_private.jev_venue_candidate_ids(e.id))` (~790 ms)
-- down as a filter on the events index scan, so it ran BEFORE the cheap source/payload
-- checks and before the venues-exists check, which usually rejects the event anyway.
-- Measured on prod: 5 recent outxout events took 4.0 s here, 0.8 s with this change;
-- event_quality_findings for the same 5 fell from 8.3 s to 2.5 s.
--
-- The four checks are folded into one CASE that references the joined source row (so it
-- is evaluated after the join and the payload checks) and short-circuits in order:
-- human edit, existing venue, automation allowed, venue candidates. The result is the
-- same boolean as the AND chain it replaces; a NULL from jev_venue_automation_allowed
-- still rejects, as it did before.

do $patch$
declare
  v_def text := pg_get_functiondef('api_private.publisher_confirmed_event_address(uuid)'::regprocedure);
  v_from text := E'  and api_private.jev_venue_automation_allowed(e.id)\n'
    '  and not exists(select 1 from public.content_revisions h where h.source_table=''events'' and h.source_id=e.id\n'
    '   and h.actor_kind=''human'' and h.changed_fields&&array[''venue_name'',''address'',''city'',''city_id'',''country'',''country_id'',''start_date'',''data_source'',''external_id''])\n'
    '  and not exists(select 1 from public.venues v where v.city_id=e.city_id and v.country_id=e.country_id\n'
    '   and (public.dedup_despace(v.name) in(public.dedup_despace(e.venue_name),public.dedup_despace(split_part(e.venue_name,'' - '',1)))\n'
    '    or public.dedup_despace(split_part(v.address,'','',1))=public.dedup_despace(split_part(e.address,'','',1))))\n'
    '  and not exists(select 1 from api_private.jev_venue_candidate_ids(e.id));';
  v_to text := E'  and case\n'
    '   when s.id is null then false\n'
    '   when exists(select 1 from public.content_revisions h where h.source_table=''events'' and h.source_id=e.id\n'
    '    and h.actor_kind=''human'' and h.changed_fields&&array[''venue_name'',''address'',''city'',''city_id'',''country'',''country_id'',''start_date'',''data_source'',''external_id'']) then false\n'
    '   when exists(select 1 from public.venues v where v.city_id=e.city_id and v.country_id=e.country_id\n'
    '    and (public.dedup_despace(v.name) in(public.dedup_despace(e.venue_name),public.dedup_despace(split_part(e.venue_name,'' - '',1)))\n'
    '     or public.dedup_despace(split_part(v.address,'','',1))=public.dedup_despace(split_part(e.address,'','',1)))) then false\n'
    '   when not coalesce(api_private.jev_venue_automation_allowed(e.id), false) then false\n'
    '   else not exists(select 1 from api_private.jev_venue_candidate_ids(e.id))\n'
    '  end;';
begin
  if position('when not coalesce(api_private.jev_venue_automation_allowed' in v_def) > 0 then
    return;  -- already applied
  end if;
  if (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'publisher_confirmed_event_address: anchor does not match exactly once';
  end if;
  execute replace(v_def, v_from, v_to);
end
$patch$;

do $verify$
declare
  v_def text := regexp_replace(pg_get_functiondef('api_private.publisher_confirmed_event_address(uuid)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('when not coalesce(api_private.jev_venue_automation_allowed' in v_def) = 0
     or position('else not exists(select 1 from api_private.jev_venue_candidate_ids(e.id))' in v_def) = 0 then
    raise exception 'publisher_confirmed_event_address was not patched';
  end if;
end
$verify$;
