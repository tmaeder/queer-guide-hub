-- A cruise is a boat trip, not a fetish event.
--
-- THE PRODUCER. `EVENT_TYPE_LADDER` in
-- supabase/functions/_shared/berlin-events-parse.ts (shared by the qcal,
-- queer-kalender, may17 and gaytravel4u adapters) had the bare stem `cruis` in
-- its fetish rung. It was meant for "cruising" and also matches "cruise", and
-- there was no cruise rung ahead of it. The same commit adds that rung and
-- narrows the stem to `cruising|cruisen`, which mirrors SQL `infer_event_type`
-- (cruise arm before fetish arm since 99991790878434).
--
-- MEASURED BEFORE WRITING THIS (anon REST, 2026-12-10, so gated rows were not
-- visible): 16 qcal events titled "... Cruise" carry event_type 'fetish' and
-- the tag 'fetish'. They are Olivia and Ladies Touch voyages, among them
-- "2027 Greek Isles with Lesbos Cruise", "2027 Balkans on the Danube Riverboat
-- Cruise" and "2027 New Year's in New Zealand Adventure Cruise". A lesbian
-- travel company's trips were published as fetish events.
--
-- SCOPE IS A PREDICATE, NOT AN ID LIST, and it is narrow on purpose:
--   * event_type is 'fetish' and the TITLE names a cruise;
--   * the title does not say "cruising" (that sense keeps its label);
--   * neither the title nor the first 400 chars of the description carry a
--     real fetish format token (leather, fetish, kink, rubber, pup play,
--     darkroom, bdsm, sexparty, naked/nackt). A "Leather Cruise" or a naked
--     cruise is left alone: under-reaching is the correct error.
--   The 'fetish' tag is NOT read as evidence: it is the stale copy of the same
--   wrong verdict.
--
-- THE TAG IS REMOVED TOO, the 99991791022635 lesson: repairing event_type and
-- leaving tags = '{fetish,...}' keeps the claim live in the tag filter. No tag
-- is added (event_type already carries 'cruise').
--
-- Preconditions are soft: an empty scope (already fixed elsewhere) is a
-- NOTICE, never an exception, so this file cannot abort `db push`.

begin;

select set_config('app.actor', 'migration:99991796889662_cruise_is_not_a_fetish', true);

create temporary table _cruise_scope on commit drop as
select e.id, e.event_type as type_before, e.tags as tags_before
from public.events e
where e.duplicate_of_id is null
  and e.event_type = 'fetish'
  and e.title ~* '\mcruises?\M|kreuzfahrt|riverboat|river boat'
  and not (e.title ~* 'cruising|cruisen')
  and not ((coalesce(e.title, '') || ' ' || left(coalesce(e.description, ''), 400))
           ~* '\mleather\M|fetish|\mkink|\mrubber\M|pup(py)? play|darkroom|\mbdsm\M|sexparty|\mnaked\M|\mnackt');

-- Every OTHER fetish event, by id, so the mirror check below is immune to rows
-- inserted by ingest while this runs.
create temporary table _fetish_untouched on commit drop as
select e.id
from public.events e
where e.duplicate_of_id is null
  and e.event_type = 'fetish'
  and e.id not in (select id from _cruise_scope);

update public.events e set
  event_type = 'cruise',
  tags = array_remove(coalesce(e.tags, '{}'::text[]), 'fetish'),
  field_provenance = coalesce(e.field_provenance, '{}'::jsonb) || jsonb_build_object(
    'event_type',
    coalesce(e.field_provenance -> 'event_type', '{}'::jsonb) || jsonb_build_object(
      'by', 'migration:99991796889662',
      'at', now(),
      'corrected_from', jsonb_build_object(
        'value', s.type_before,
        'tags', to_jsonb(s.tags_before),
        'reason', 'a cruise is a boat trip; the fetish label came from the bare '
                  '`cruis` stem in EVENT_TYPE_LADDER; no fetish token in the row''s own text')))
from _cruise_scope s
where s.id = e.id;

do $verify$
declare
  v_scope     int;
  v_untouched int;
  v_bad       int;
  v_stamped   int;
begin
  select count(*) into v_scope from _cruise_scope;
  select count(*) into v_untouched from _fetish_untouched;

  if v_scope = 0 then
    raise notice 'cruise_is_not_a_fetish: scope is empty, nothing to repair (already fixed?)';
  end if;

  -- P1: no row matching the scope predicate is still fetish, and none still
  -- carries the fetish tag.
  select count(*) into v_bad
  from public.events e
  where e.duplicate_of_id is null
    and e.title ~* '\mcruises?\M|kreuzfahrt|riverboat|river boat'
    and not (e.title ~* 'cruising|cruisen')
    and not ((coalesce(e.title, '') || ' ' || left(coalesce(e.description, ''), 400))
             ~* '\mleather\M|fetish|\mkink|\mrubber\M|pup(py)? play|darkroom|\mbdsm\M|sexparty|\mnaked\M|\mnackt')
    and (e.event_type = 'fetish'
         or (e.id in (select id from _cruise_scope) and 'fetish' = any(coalesce(e.tags, '{}'::text[]))));
  if v_bad <> 0 then
    raise exception 'P1 failed: % cruise rows still read as fetish', v_bad;
  end if;

  -- P2: every repaired row is stamped, so the change is attributable and the
  -- previous type and tags are recoverable.
  select count(*) into v_stamped
  from public.events e join _cruise_scope s on s.id = e.id
  where e.event_type = 'cruise'
    and e.field_provenance -> 'event_type' ->> 'by' = 'migration:99991796889662'
    and e.field_provenance -> 'event_type' -> 'corrected_from' is not null;
  if v_stamped <> v_scope then
    raise exception 'P2 failed: % of % rows carry the provenance stamp', v_stamped, v_scope;
  end if;

  -- P3 (mirror): every other fetish event keeps its label, so a sweep wider
  -- than the predicate cannot pass. P3b refuses a vacuous mirror.
  select count(*) into v_bad
  from public.events e join _fetish_untouched u on u.id = e.id
  where e.event_type is distinct from 'fetish';
  if v_bad <> 0 then
    raise exception 'P3 failed: % fetish events outside the scope lost their label', v_bad;
  end if;
  if v_untouched = 0 then
    raise exception 'P3b failed: no fetish events outside the scope, the mirror checks nothing';
  end if;

  raise notice 'cruise_is_not_a_fetish: % rows moved fetish -> cruise', v_scope;
end
$verify$;

commit;
