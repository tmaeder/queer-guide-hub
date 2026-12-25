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
--    Twelve Market Days weekend parties by other organizers (2011-2027) are
--    linked too. Not linked: two "Furball Market Days Chicago" rows whose
--    dates are scrape timestamps in February 2026, not the party.
--    MEAT 2027 starts at the same instant as the 2027 edition, so the mirror
--    now breaks a start tie by the longer event (then id): before, the brand
--    could take a one-night party's end date.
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
  v_from3 text := 'order by festival_id, start_date desc) x';
  v_to3 text := 'order by festival_id, start_date desc, coalesce(end_date, start_date) desc, id) x';
begin
  if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1
     or (length(v_src) - length(replace(v_src, v_from2, ''))) / length(v_from2) <> 1
     or (length(v_src) - length(replace(v_src, v_from3, ''))) / length(v_from3) <> 1 then
    raise exception 'run_festival_brand_link: expected one date mirror expression of each kind';
  end if;
  execute replace(replace(replace(v_src, v_from, v_to), v_from2, v_to2), v_from3, v_to3);
end $patch$;

update public.festivals f
   set start_date = x.s, end_date = x.e, updated_at = now()
  from (select distinct on (festival_id) festival_id,
               public.festival_edition_local_date(start_date, timezone) s,
               public.festival_edition_local_date(coalesce(end_date, start_date), timezone) e
          from public.events
         where festival_id is not null and duplicate_of_id is null
         order by festival_id, start_date desc, coalesce(end_date, start_date) desc, id) x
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
              '5e23782b-a942-421f-8f3a-5b950580fb39',   -- Market Days, Aug 2015
              -- weekend parties of other organizers, listed under the festival
              '3662f95d-2f87-4b98-88c1-4ddaed7dcdcd',   -- Moonlight Cruise, 2011
              '7b65ec05-87c6-411c-ab06-651508197457',   -- REVOLUTION circuit party, 2011
              'd14b8460-1a73-4593-a9f9-dbdd93c966af',   -- Chicago Spirit Brigade, 2012
              '153dd9a2-b570-4791-a577-159e29a063e9',   -- Superstar Sunday, 2012
              '112d9871-0273-4cf9-90f2-64f769d315bc',   -- Neverland Plastics Ball, 2013
              'e5aa6c70-ce42-49fb-8afd-f3756ce30e85',   -- Yacht Party, 2013
              '392e3335-ccb7-47bb-925b-e2d7d1667ac8',   -- FLEISCH XXL, 2025
              '0d0cb6be-cf91-427b-adf6-dfe3ff27af59',   -- Brut, 2026
              '6a145e24-267a-4648-b223-bf3de3c47623',   -- Charlie's After Hours, 2026
              '9f8ce73d-9312-4720-917d-3ed63b9d45a2',   -- MEAT XXL, 2026
              '60af7f21-da2f-47e2-af90-34ac082ca562',   -- Circuit Mom, 2026
              '5074b039-9b18-4f26-af95-47a3fa1ef86d')   -- MEAT XXL, 2027
   and festival_id is null
   and duplicate_of_id is null;

-- Postconditions -------------------------------------------------------------------
do $verify$
declare v_n int;
begin
  if regexp_replace(pg_get_functiondef('public.run_festival_brand_link(integer)'::regprocedure),
                    '--[^' || chr(10) || ']*', '', 'g')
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
  if v_n <> 1 and exists (select 1 from public.festivals where id = '268d3fac-dfc0-476d-a9d3-cf4eee52cb19')
     and exists (select 1 from public.events where id = '70164470-14c4-44d0-8de4-ac7e4b82c39e' and festival_id = '268d3fac-dfc0-476d-a9d3-cf4eee52cb19') then
    raise exception 'northalsted-market-days: brand dates still disagree with the 6-8 Aug 2027 edition';
  end if;

  select count(*) into v_n from public.festivals
   where id = '268d3fac-dfc0-476d-a9d3-cf4eee52cb19'
     and website like '%/main-events/northalsted-market-days/%'
     and description is not null and latitude <> 41.8781;
  if v_n <> 1 and exists (select 1 from public.festivals where id = '268d3fac-dfc0-476d-a9d3-cf4eee52cb19') then
    raise exception 'northalsted-market-days not updated';
  end if;
end $verify$;
