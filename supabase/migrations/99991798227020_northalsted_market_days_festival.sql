-- Northalsted Market Days as a festival, and the brand-date mirror that put it
-- (and 154 other festivals in the Americas) one day early.
--
-- 1. MIRROR. run_festival_brand_link copies a brand's dates from its latest
--    edition. 99991798214900 made it convert the edition instant to the
--    edition's own timezone, which fixed Europe (editions stored at local
--    midnight, 22:00/23:00 UTC). But a date-only edition is stored at 00:00 UTC
--    and the event pages read it as that UTC date, so in any zone west of UTC
--    the conversion lands on the previous day: on 2026-12-25 155 of 485 brands
--    (all in the Americas) were a day early. Market Days read 5–7 Aug 2027
--    while its edition and its page read 6–8 Aug. An edition at exactly 00:00
--    UTC is now read as its UTC date; every other instant keeps the timezone
--    conversion. East of UTC both readings agree, so Europe is unchanged.
--    Patched in place (exactly-once replace), then every brand is re-mirrored.
--
-- 2. MARKET DAYS. The brand existed with no description, the homepage as its
--    website and Chicago's downtown centroid as its location. Description from
--    northalsted.com/main-events/northalsted-market-days/ (Halsted St from
--    Belmont to Addison, 4 stages, 250+ vendors); location is the middle of
--    that half-mile (3400 N Halsted, at Roscoe), on the brand and on the 2027
--    edition. The official page says "August, 2027 (Dates TBA)": the edition's
--    6–8 Aug (Fri–Sun, like 7–9 Aug 2026) is left as stored, not confirmed.
--    Three past editions sat unlinked because the linker only attaches
--    'active' events; they are attached here.
--    Ticket link: entry is through the gates; the paid product is the VIP pass
--    (lounge, private bar, restrooms), sold each year from the same page,
--    /main-events/market-days-vip-pass/ (2026: $35 single day to $120
--    weekend). Used as ticket_url only where none is set.

-- 1. Mirror ------------------------------------------------------------------
create or replace function public.festival_edition_local_date(p_at timestamptz, p_tz text)
returns date
language sql
immutable
set search_path to ''
as $$
  select case
    when p_at is null then null
    when (p_at at time zone 'UTC')::time = time '00:00' then (p_at at time zone 'UTC')::date
    else (p_at at time zone coalesce(p_tz, 'UTC'))::date
  end
$$;
revoke all on function public.festival_edition_local_date(timestamptz, text) from public, anon, authenticated;

do $patch$
declare
  v_src text := pg_get_functiondef('public.run_festival_brand_link(integer)'::regprocedure);
  v_from text := '(start_date at time zone coalesce(timezone, ''UTC''))::date s,';
  v_to text := 'public.festival_edition_local_date(start_date, timezone) s,';
  v_from2 text := '(coalesce(end_date, start_date) at time zone coalesce(timezone, ''UTC''))::date e';
  v_to2 text := 'public.festival_edition_local_date(coalesce(end_date, start_date), timezone) e';
begin
  if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1
     or (length(v_src) - length(replace(v_src, v_from2, ''))) / length(v_from2) <> 1 then
    raise exception 'run_festival_brand_link: expected one date mirror expression of each kind';
  end if;
  execute replace(replace(v_src, v_from, v_to), v_from2, v_to2);
end $patch$;

update public.festivals f
   set start_date = x.s, end_date = x.e, updated_at = now()
  from (select distinct on (festival_id) festival_id,
               public.festival_edition_local_date(start_date, timezone) s,
               public.festival_edition_local_date(coalesce(end_date, start_date), timezone) e
          from public.events
         where festival_id is not null and duplicate_of_id is null
         order by festival_id, start_date desc) x
 where f.id = x.festival_id
   and (f.start_date is distinct from x.s or f.end_date is distinct from x.e);

-- 2. Market Days ---------------------------------------------------------------
update public.festivals
   set website = 'https://northalsted.com/main-events/northalsted-market-days/',
       ticket_url = coalesce(ticket_url, 'https://northalsted.com/main-events/market-days-vip-pass/'),
       description = coalesce(description,
         'Annual street festival on North Halsted Street from Belmont to Addison in Northalsted (Boystown), '
         || 'organized by the Northalsted Business Alliance on a weekend in early August. Half a mile of live '
         || 'music on four stages, more than 250 vendors, food and drink, dance and drag performances.'),
       latitude = 41.9437, longitude = -87.6494,
       updated_at = now()
 where id = '268d3fac-dfc0-476d-a9d3-cf4eee52cb19';

update public.events
   set latitude = 41.9437, longitude = -87.6494,
       ticket_url = coalesce(ticket_url, 'https://northalsted.com/main-events/market-days-vip-pass/'),
       updated_at = now()
 where id = '70164470-14c4-44d0-8de4-ac7e4b82c39e'
   and latitude = 41.8781 and longitude = -87.6298;

update public.events
   set festival_id = '268d3fac-dfc0-476d-a9d3-cf4eee52cb19', updated_at = now()
 where id in ('4842a263-96e0-440a-b538-aef0c9513a24',   -- Market Days, Aug 2024
              '30c141b2-c351-42c9-a197-13ec16f4c428',   -- Northalsted Market Days, Aug 2019
              '5e23782b-a942-421f-8f3a-5b950580fb39')   -- Market Days, Aug 2015
   and festival_id is null
   and duplicate_of_id is null;

-- Postconditions -------------------------------------------------------------------
do $verify$
declare v_n int;
begin
  if pg_get_functiondef('public.run_festival_brand_link(integer)'::regprocedure)
     not like '%festival_edition_local_date(start_date, timezone) s,%' then
    raise exception 'run_festival_brand_link: mirror not patched';
  end if;

  if public.festival_edition_local_date('2027-08-06 00:00+00', 'America/Chicago') <> date '2027-08-06'
     or public.festival_edition_local_date('2027-05-03 22:00+00', 'Europe/Zurich') <> date '2027-05-04' then
    raise exception 'festival_edition_local_date: wrong date';
  end if;

  select count(*) into v_n from public.festivals
   where id = '268d3fac-dfc0-476d-a9d3-cf4eee52cb19'
     and start_date::date = date '2027-08-06' and end_date::date = date '2027-08-08';
  if v_n <> 1 then
    raise exception 'northalsted-market-days: brand dates still disagree with the 6-8 Aug 2027 edition';
  end if;

  select count(*) into v_n from public.festivals
   where id = '268d3fac-dfc0-476d-a9d3-cf4eee52cb19'
     and website like '%/main-events/northalsted-market-days/%'
     and description is not null and latitude <> 41.8781;
  if v_n <> 1 then
    raise exception 'northalsted-market-days not updated';
  end if;
end $verify$;
