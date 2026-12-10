-- event_type 'cruise' means a multi-day voyage. Boat parties and bar nights
-- that only say "cruise" leave it.
--
-- WHAT WAS WRONG (anon REST, 2026-12-10, gated rows not visible): 210 live
-- events carried event_type 'cruise'. Hand-read, about 80 are real voyages
-- (Atlantis, RSVP, Olivia, VACAYA, Big Gay Cruise, sailing weeks). The rest:
--   * ~57 boat parties: "Bear Booze Cruise", "Sydney Harbour Sunset Cruise",
--     "THE BIG GAY BOAT", "Atlantis Cruise Sail Away Party" (a bar night before
--     a voyage), "ELLA Sea". A few hours on a boat in one city is a party.
--   * 5 fetish events on a boat: "RW#4 Fetish Cruise on La Seine",
--     "FOLSOM EUROPE Fetish Boat". The format is the fetish party.
--   * ~68 rows with no boat at all. The word came from the DESCRIPTION, in the
--     cruising sense or a club's joke: "STEAM" ("cruise about in a towel"),
--     "BRUTUS" ("your Cruise Director"), "Cup Eve Underwear Party", "Honcho @
--     The Eagle" ("a hot cruise bar"), "Just to cruise" (a club's opening
--     hours, 17,239 hours long), "CRUISE CONTROL" (a club night).
--
-- THE PRODUCERS. The gaycities scraper rule and SQL infer_event_type matched
-- \mcruise\M|\msailing\M|\mcharter\M over title + description, so any
-- description mentioning "cruise" typed the event as a voyage. Sealed in the
-- same change: the scraper rule (scraper/src/sources/gaycities/lib.ts) and the
-- shared TS ladder (supabase/functions/_shared/berlin-events-parse.ts) get a
-- boat-party and a fetish-boat rung, and here infer_event_type routes its
-- cruise arm through public.cruise_type_verdict, which reads the TITLE.
--
-- ONE RULE, ONE IMPLEMENTATION. public.cruise_type_verdict(title,
-- description, start, end) returns 'cruise' | 'party' | 'fetish' | 'meetup' |
-- 'misfire'. The repair below, the producer seal and the postconditions all
-- call it. Its regexes were checked row by row against the 210 rows; the
-- classification is in the PR. Two known residues stay 'cruise' and are
-- named rather than special-cased: "Castro Cruise" (2014, a bar's boat trip
-- with a 24 h end date) and "Gaylight Cruise" (2014, Berlin, description too
-- short to decide). Under-reaching is the correct error here.
--
-- A 'misfire' row gets infer_event_type over its text with the word "cruise"
-- removed, but only when that answer is party, fetish or fundraiser. Anything
-- else becomes 'other': the ladder's other arms were measured wrong on this
-- cohort (a NYE circuit party read as 'sports' off "Sidelines Sports Bar"),
-- and an honest 'other' misleads nobody.
--
-- NOT TOUCHED: rows with a cruise_sailings record (an editor said it is a
-- voyage), rows whose event_type a human ever changed (content_revisions),
-- and tags (no live cruise row carries a 'cruise' tag; measured 0).
--
-- Preconditions are soft (empty scope = NOTICE). Postconditions are hard.

begin;

set local lock_timeout = '5s';
select set_config('app.actor', 'migration:99991796899616_cruise_type_cleanup', true);

-- ---------------------------------------------------------------------------
-- 1. The verdict. Reads the title first; the description only supplies voyage
--    evidence ("7 nights", "ports of call", "Caribbean") and never makes a
--    title without a boat into a cruise, except an explicit expedition aboard
--    a ship ("2027 Wild Alaska Adventure").
-- ---------------------------------------------------------------------------
create or replace function public.cruise_type_verdict(
  p_title text, p_description text, p_start timestamptz, p_end timestamptz)
returns text
language sql
immutable
set search_path to ''
as $fn$
  with s as (
    select coalesce(p_title, '') as t,
           coalesce(p_title, '') || ' ' || left(coalesce(p_description, ''), 400) as txt,
           extract(epoch from (p_end - p_start)) / 3600.0 as h
  ),
  v as (
    select t, txt, h,
      '\y(cruises?|sail\w*|charters?|boats?|yachts?|barge|ship|harbou?r|riverboat|kreuzfahrt|croisi\w*|kryssning|sea|seas|seine)\y' as vessel,
      '\y(booze|sunset|sunrise|moonlight|midnight|boat (party|ride)|yacht party|sail ?away|sailway|bon voyage|pre-?cruise|after ?party|welcome party|happy hour|party|parties|circuit|harbou?r|lake|seine|spree|pier|catamaran|love boat|on (the|a) boat|brunch|lunch|whisky|sailors?|seamen|djs?|bootsparty|dampfer\w*)\y|\sw/|\s@\s' as party,
      'fetish|leather|rubber|rubweek|\ykink|\ypup' as fetish,
      '\y((\d+|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fourteen)[- ]?(night|day)s?|nights|ports? of call|days? at sea|sea days?|cabins?|staterooms?|itinerary|embark|expedition|full.?ship|river ?boat|river cruise|caribbean|mediterranean|alaska|transatlantic|greek isles|of the seas)\y' as voyage
    from s
  )
  select case
    when t ~* 'cruise control|cruise terminal|cruising for art|parade float' or h > 2000 then 'misfire'
    when t !~* vessel then
      case when txt ~* voyage and txt ~* 'expedition|aboard' then 'cruise' else 'misfire' end
    when t ~* 'info night' then 'meetup'
    when t ~* party then case when t ~* fetish then 'fetish' else 'party' end
    when t ~* fetish and txt !~* voyage then 'fetish'
    when txt ~* voyage then 'cruise'
    when h < 20 then 'party'
    else 'cruise'
  end
  from v
$fn$;

comment on function public.cruise_type_verdict(text, text, timestamptz, timestamptz) is
  'What an event that says "cruise" really is: cruise (a voyage), party (a boat '
  'party), fetish (a fetish party on a boat), meetup (an info night) or misfire '
  '(no boat in the title). Title first; the description only supplies voyage '
  'evidence. Used by infer_event_type and migration 99991796899616. Mirrored in '
  'scraper gaycities/lib.ts and _shared/berlin-events-parse.ts.';

-- ---------------------------------------------------------------------------
-- 2. Producer seal: infer_event_type's cruise arm. Patched from the live
--    definition with two exactly-once replacements, never restated.
-- ---------------------------------------------------------------------------
do $seal$
declare
  v_src   text := pg_get_functiondef('public.infer_event_type(text,text)'::regprocedure);
  -- Count on a comment-free copy, so a comment quoting the old arm cannot make
  -- the exactly-once test pass or fail; the patch itself keeps the comments.
  v_code  text := regexp_replace(pg_get_functiondef('public.infer_event_type(text,text)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  v_from1 text := $a$WHEN txt ~ '\mcruise\M|\msailing\M|\mcharter\M'$a$;
  v_to1   text := $a$WHEN t ~ '\mcruises?\M|\msailing\M|\mcharter\M|riverboat|kreuzfahrt|\mboats?\M|\myachts?\M' AND public.cruise_type_verdict(p_title, p_description, null, null) <> 'misfire'$a$;
  v_from2 text := $a$THEN 'cruise'$a$;
  v_to2   text := $a$THEN public.cruise_type_verdict(p_title, p_description, null, null)$a$;
begin
  if (length(v_code) - length(replace(v_code, v_from1, ''))) / length(v_from1) <> 1
     or (length(v_code) - length(replace(v_code, v_from2, ''))) / length(v_from2) <> 1
     or (length(v_src) - length(replace(v_src, v_from1, ''))) / length(v_from1) <> 1
     or (length(v_src) - length(replace(v_src, v_from2, ''))) / length(v_from2) <> 1 then
    raise notice 'cruise_type_cleanup: infer_event_type cruise arm not found as expected, seal skipped (postconditions still check behaviour)';
    return;
  end if;
  execute replace(replace(v_src, v_from1, v_to1), v_from2, v_to2);
end
$seal$;

-- ---------------------------------------------------------------------------
-- 3. Repair.
-- ---------------------------------------------------------------------------
create temporary table _cruise_cls on commit drop as
select e.id,
       e.title,
       e.description,
       public.cruise_type_verdict(e.title, e.description, e.start_date, e.end_date) as verdict
from public.events e
where e.duplicate_of_id is null
  and e.event_type = 'cruise'
  and not exists (
    select 1 from public.content_revisions h
    where h.source_table = 'events' and h.source_id = e.id
      and h.actor_kind = 'human' and h.changed_fields && array['event_type']);

do $protect$
begin
  if to_regclass('public.cruise_sailings') is not null then
    execute 'delete from _cruise_cls c where exists (select 1 from public.cruise_sailings s where s.event_id = c.id)';
  end if;
end
$protect$;

create temporary table _cruise_move on commit drop as
select c.id,
       c.verdict,
       case
         when c.verdict <> 'misfire' then c.verdict
         when public.infer_event_type(
                regexp_replace(c.title, '\mcruises?\M', '', 'gi'),
                regexp_replace(coalesce(c.description, ''), '\mcruises?\M', '', 'gi')) ->> 'event_type'
              in ('party', 'fetish', 'fundraiser')
           then public.infer_event_type(
                regexp_replace(c.title, '\mcruises?\M', '', 'gi'),
                regexp_replace(coalesce(c.description, ''), '\mcruises?\M', '', 'gi')) ->> 'event_type'
         else 'other'
       end as new_type
from _cruise_cls c
where c.verdict <> 'cruise';

create temporary table _cruise_keep on commit drop as
select id from _cruise_cls where verdict = 'cruise';

update public.events e set
  event_type = m.new_type,
  field_provenance = coalesce(e.field_provenance, '{}'::jsonb) || jsonb_build_object(
    'event_type',
    coalesce(e.field_provenance -> 'event_type', '{}'::jsonb) || jsonb_build_object(
      'by', 'migration:99991796899616',
      'at', now(),
      'corrected_from', jsonb_build_object(
        'value', 'cruise',
        'verdict', m.verdict,
        'previous', e.field_provenance -> 'event_type',
        'reason', 'cruise means a multi-day voyage; public.cruise_type_verdict read the title '
                  'as a boat party, a fetish boat, an info night or no boat at all')))
from _cruise_move m
where m.id = e.id;

-- ---------------------------------------------------------------------------
-- 4. Postconditions.
-- ---------------------------------------------------------------------------
do $verify$
declare
  v_scope int;
  v_moved int;
  v_keep  int;
  v_bad   int;
begin
  select count(*) into v_scope from _cruise_cls;
  select count(*) into v_moved from _cruise_move;
  select count(*) into v_keep  from _cruise_keep;

  if v_scope = 0 then
    raise notice 'cruise_type_cleanup: no cruise events in scope';
  end if;

  -- P1: nothing the verdict rejects is still typed cruise.
  select count(*) into v_bad
  from public.events e join _cruise_move m on m.id = e.id
  where e.event_type = 'cruise';
  if v_bad <> 0 then
    raise exception 'P1 failed: % rejected rows are still cruise', v_bad;
  end if;

  -- P2: every moved row carries its new type and the stamp.
  select count(*) into v_bad
  from public.events e join _cruise_move m on m.id = e.id
  where e.event_type is distinct from m.new_type
     or e.field_provenance -> 'event_type' ->> 'by' is distinct from 'migration:99991796899616'
     or e.field_provenance -> 'event_type' -> 'corrected_from' ->> 'verdict' is distinct from m.verdict;
  if v_bad <> 0 then
    raise exception 'P2 failed: % moved rows lack their type or stamp', v_bad;
  end if;

  -- P3 (mirror): every voyage keeps its type. P3b refuses a vacuous mirror
  -- whenever there was anything to classify.
  select count(*) into v_bad
  from public.events e join _cruise_keep k on k.id = e.id
  where e.event_type is distinct from 'cruise';
  if v_bad <> 0 then
    raise exception 'P3 failed: % voyages lost their type', v_bad;
  end if;
  if v_scope > 0 and v_keep = 0 then
    raise exception 'P3b failed: no row kept as cruise, the mirror checks nothing';
  end if;

  -- P4: the rule itself, independent of the data.
  if public.cruise_type_verdict('Atlantis Exotic Southern Caribbean Gay Cruise', 'seven nights', null, null) <> 'cruise'
     or public.cruise_type_verdict('Bear Booze Cruise', null, null, null) <> 'party'
     or public.cruise_type_verdict('RW#4 Fetish Cruise on La Seine', null, null, null) <> 'fetish'
     or public.cruise_type_verdict('STEAM', 'check your clothes and cruise about in a towel', null, null) <> 'misfire'
     or public.cruise_type_verdict('Gay Sailing Cruise Mykonos', null, '2015-04-25', '2015-05-02') <> 'cruise'
     or public.cruise_type_verdict('Village People Harbor Cruise', null, '2014-07-26 18:00', '2014-07-26 22:00') <> 'party' then
    raise exception 'P4 failed: cruise_type_verdict does not classify its fixtures';
  end if;

  -- P5: the producer no longer types a description mention as a voyage, and
  -- still types a voyage as one.
  if public.infer_event_type('STEAM', 'check your clothes and cruise about in a towel') ->> 'event_type' = 'cruise'
     or public.infer_event_type('BRUTUS', 'With your Cruise Director RYAN') ->> 'event_type' = 'cruise'
     or public.infer_event_type('Bear Booze Cruise', null) ->> 'event_type' = 'cruise'
     or public.infer_event_type('RSVP 2016 Caribbean Cruise', 'gay and lesbian Caribbean cruise') ->> 'event_type' <> 'cruise' then
    raise exception 'P5 failed: infer_event_type still mistypes cruise mentions';
  end if;

  raise notice 'cruise_type_cleanup: % in scope, % moved, % kept as cruise', v_scope, v_moved, v_keep;
end
$verify$;

commit;
