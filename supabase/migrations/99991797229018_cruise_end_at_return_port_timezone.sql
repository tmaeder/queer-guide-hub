-- One-way cruises end at the return port's local midnight, not the
-- departure port's.
--
-- The 2027/2028 imports (99991797174480, 99991797180038) stored both start
-- and end as "local midnight" in the DEPARTURE city's timezone. For a
-- round trip that is right. For a one-way sailing (cruise_sailings.
-- return_city_id set) the end is the day the ship arrives somewhere else,
-- so it belongs to that port's timezone. Example: Pied Piper's Scarlet Lady
-- transatlantic, Miami -> Barcelona, ended 2027-05-08 00:00 Miami time
-- (06:00 in Barcelona), six hours after the Bear Voyages sailing on the
-- same ship departs Barcelona on 2027-05-08 00:00 local. The two read as
-- overlapping trips on one ship; they are a same-day turnaround.
--
-- Scope: sailings with a return city whose timezone differs from the
-- event's, and whose end is still the import's placeholder (00:00 in the
-- departure timezone). An end someone set to a real time is left alone.
-- The return city follows duplicate_of_id to the merge survivor.
-- The calendar date is kept; only the timezone it is read in changes.

begin;

with fix as (
  select e.id,
         ((e.end_date at time zone e.timezone)::date)::timestamp
           at time zone rc.timezone as new_end
  from public.cruise_sailings s
  join public.events e on e.id = s.event_id
  join public.cities rc0 on rc0.id = s.return_city_id
  join public.cities rc on rc.id = coalesce(rc0.duplicate_of_id, rc0.id)
  where e.end_date is not null
    and e.timezone is not null
    and rc.timezone is not null
    and rc.timezone <> e.timezone
    and (e.end_date at time zone e.timezone)::time = time '00:00'
)
update public.events e
set end_date = fix.new_end
from fix
where e.id = fix.id
  and e.end_date is distinct from fix.new_end;

-- Postcondition: no one-way sailing still ends at departure-port midnight
-- while the return port reads another hour.
do $verify$
declare
  v_bad int;
begin
  select count(*) into v_bad
  from public.cruise_sailings s
  join public.events e on e.id = s.event_id
  join public.cities rc0 on rc0.id = s.return_city_id
  join public.cities rc on rc.id = coalesce(rc0.duplicate_of_id, rc0.id)
  where e.end_date is not null
    and e.timezone is not null
    and rc.timezone is not null
    and rc.timezone <> e.timezone
    and (e.end_date at time zone e.timezone)::time = time '00:00'
    and (e.end_date at time zone rc.timezone)::time <> time '00:00';
  if v_bad <> 0 then
    raise exception 'cruise end tz repair: % one-way sailings still end at departure-port midnight', v_bad;
  end if;
end
$verify$;

commit;
