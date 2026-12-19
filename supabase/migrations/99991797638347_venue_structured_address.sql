-- Structured venue addresses: street, house number and an address supplement
-- in their own columns, beside the existing free-text `address`.
--
-- WHY: `venues.address` is one free-text line ("Konradstrasse 1", "1410 14th St
-- NW", "Mehringdamm 61, 10961 Berlin"). The sources mostly deliver the parts
-- separately (OSM addr:street / addr:housenumber, Photon street / housenumber,
-- JSON-LD PostalAddress) and the ingest joins them into one string, so the
-- structure is thrown away and every reader has to guess it back. With the parts
-- stored, the page can print the address the way the venue's own country writes
-- it, and a later dedup arm can compare (country, postcode, street, number)
-- instead of normalised free text.
--
-- WHAT THIS FILE DOES (step 1 of the plan; filling and dedup come later):
--   1. Adds venues.street / house_number / address_extra, all nullable. No row
--      is filled here. `address` stays as it is: the source text, and the
--      fallback the frontend shows whenever `street` is empty.
--   2. One BEFORE INSERT OR UPDATE trigger that
--        (a) turns blank strings into NULL, so "has structure" means
--            `street is not null` and nothing else;
--        (b) clears the three parts when `address` changes in a statement that
--            leaves the parts untouched. The parts describe the address they
--            were derived from; a writer that rewrites only the free text would
--            otherwise leave a stale structured address that the page prefers.
--      It is UNSCOPED on purpose. A column-scoped `UPDATE OF address` fires on
--      the columns named in the statement, not on what another BEFORE trigger
--      wrote, which is the trap recorded for the safety gate (20260807100200).
--   3. Extends guard_private_address() so a blocked private address cannot be
--      re-listed through the new columns. The guard read `address` and a few
--      prose fields; a writer putting "Europaallee" + "40" into street and
--      house_number would have passed it. Patched on the LIVE body by an
--      exactly-once anchor, never restated.
--
-- Trigger order: BEFORE triggers fire in NAME order. `trg_venues_address_parts`
-- sorts before `zzz_private_address_guard`, so the guard sees the normalised
-- parts.

alter table public.venues
  add column if not exists street text,
  add column if not exists house_number text,
  add column if not exists address_extra text;

comment on column public.venues.street is
  'Street name only, without house number (e.g. "Konradstrasse", "14th St NW"). NULL = not structured; show `address` instead.';
comment on column public.venues.house_number is
  'House number as written locally ("1", "61a", "2-14-6"). Requires street.';
comment on column public.venues.address_extra is
  'Address supplement: floor, unit, courtyard ("Hinterhaus", "2nd floor", "Suite 4").';

alter table public.venues drop constraint if exists venues_address_parts_check;
alter table public.venues add constraint venues_address_parts_check check (
      (street is null or char_length(street) <= 200)
  and (house_number is null or (char_length(house_number) <= 32 and street is not null))
  and (address_extra is null or char_length(address_extra) <= 200)
);

create or replace function public.venues_normalize_address_parts()
returns trigger
language plpgsql
set search_path = public
as $fn$
begin
  new.street := nullif(btrim(new.street), '');
  new.house_number := nullif(btrim(new.house_number), '');
  new.address_extra := nullif(btrim(new.address_extra), '');

  if tg_op = 'UPDATE'
     and new.address is distinct from old.address
     and new.street is not distinct from old.street
     and new.house_number is not distinct from old.house_number
     and new.address_extra is not distinct from old.address_extra
  then
    new.street := null;
    new.house_number := null;
    new.address_extra := null;
  end if;

  return new;
end
$fn$;

drop trigger if exists trg_venues_address_parts on public.venues;
create trigger trg_venues_address_parts
  before insert or update on public.venues
  for each row execute function public.venues_normalize_address_parts();

-- Private-address guard: also read the structured parts.
do $patch$
declare
  v_src text := pg_get_functiondef('public.guard_private_address()'::regprocedure);
  v_from text := $a$v_row->>'title', v_row->>'venue_name', v_row->>'description'$a$;
  v_to text := $a$v_row->>'title', v_row->>'venue_name', v_row->>'description',
    concat_ws(' ', v_row->>'street', v_row->>'house_number'),
    concat_ws(' ', v_row->>'house_number', v_row->>'street'),
    v_row->>'address_extra'$a$;
  v_count int;
begin
  if position($a$v_row->>'address_extra'$a$ in v_src) > 0 then
    raise notice 'guard_private_address already reads the structured parts';
    return;
  end if;
  v_count := (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from);
  if v_count <> 1 then
    raise exception 'guard_private_address: anchor found % times, expected 1', v_count;
  end if;
  execute replace(v_src, v_from, v_to);
end
$patch$;

-- Postconditions.
do $verify$
declare
  v_cols int;
  v_src text;
  v_hit text;
begin
  select count(*) into v_cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'venues'
    and column_name in ('street', 'house_number', 'address_extra');
  if v_cols <> 3 then
    raise exception 'P1 failed: expected 3 address part columns on venues, found %', v_cols;
  end if;

  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'public.venues'::regclass
      and tgname = 'trg_venues_address_parts'
      and not tgisinternal
      and tgenabled <> 'D'
  ) then
    raise exception 'P2 failed: trg_venues_address_parts is not attached and enabled';
  end if;

  -- Comments stripped: the assertion must find the code, not prose about it.
  v_src := regexp_replace(
    pg_get_functiondef('public.guard_private_address()'::regprocedure),
    '--[^' || chr(10) || ']*', '', 'g'
  );
  if position($a$concat_ws(' ', v_row->>'street', v_row->>'house_number')$a$ in v_src) = 0
     or position($a$v_row->>'address_extra'$a$ in v_src) = 0 then
    raise exception 'P3 failed: guard_private_address does not read the structured parts';
  end if;

  -- P4: the guard's matcher still catches the blocked address when it arrives
  -- in parts. Uses the same normaliser the guard calls; no row is written.
  if exists (select 1 from public.private_address_blocklist) then
    select public.private_address_match(concat_ws(' ', 'Europaallee', '40')) into v_hit;
    if v_hit is null and exists (
      select 1 from public.private_address_blocklist where pattern = '\yeuropaallee 40\y'
    ) then
      raise exception 'P4 failed: a blocked address split into street + number is not matched';
    end if;
  end if;
end
$verify$;
