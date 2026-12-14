-- Hold "Luxaro Travel: Gay SZN Cruise 2027" until its date is confirmed,
-- and make list_cruises respect a hold.
--
-- WHY THE HOLD. Every listing (miamiandbeaches.com event 41010, Eventbrite,
-- gayout) gives Gay SZN as Freedom of the Seas, Miami, 2027-02-01 to
-- 2027-02-06, 5 nights. Royal Caribbean's own schedule for the ship
-- (cruisetimetables.com, read 2026-12-13) has no departure on 1 February:
-- the ship is then on its 9-night Southern Caribbean sailing of
-- 2027-01-28 to 2027-02-06, which is Big Gay Cruise's sailing, confirmed by
-- three sources. The two cannot both be right, and the published Gay SZN
-- date is the one the ship's schedule contradicts. The nearest 5-night
-- Western Caribbean departure is Monday 2027-02-15, but nothing names it,
-- so no date is guessed: the sailing is held (review_status = 'pending')
-- and stays in the database with its source, to be re-dated or released
-- once the organiser confirms.
--
-- WHY THE FILTER. list_cruises read every non-duplicate event in
-- active/postponed/completed, ignoring review_status, so a held sailing
-- stayed on /events/cruises. It now applies the same exclusion site search
-- uses (99991796219881): rejected, archived, pending, pending_review. On
-- 2026-12-13 no cruise event had any review_status other than 'approved',
-- so this hides nothing except the hold below.
--
-- The function is patched from pg_get_functiondef with an exactly-once
-- anchor rather than restated, so nothing else in its body can drift.

begin;

do $patch$
declare
  v_fn   regprocedure := 'public.list_cruises(date,date,text,text,text,uuid,int,int,boolean,int,int,boolean,text)'::regprocedure;
  v_src  text := pg_get_functiondef(v_fn);
  v_from text := 'where e.duplicate_of_id is null';
  v_to   text := 'where e.duplicate_of_id is null
      and coalesce(e.review_status, ''approved'') not in (''rejected'', ''archived'', ''pending'', ''pending_review'')';
  v_n    int;
begin
  if position('e.review_status' in v_src) > 0 then
    raise notice 'list_cruises already filters review_status; patch skipped';
    return;
  end if;
  v_n := (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from);
  if v_n <> 1 then
    raise exception 'list_cruises patch: anchor found % times, expected 1', v_n;
  end if;
  execute replace(v_src, v_from, v_to);
end
$patch$;

update public.events e
set review_status = 'pending',
    enrichment_status = coalesce(e.enrichment_status, '{}'::jsonb)
      || jsonb_build_object('cruise_date_hold', jsonb_build_object(
           'at', now(),
           'by', 'migration:99991797225433',
           'reason', 'Freedom of the Seas has no 2027-02-01 departure; the ship is on the 2027-01-28 to 2027-02-06 sailing (Big Gay Cruise). Confirm the date with Luxaro Travel before releasing.',
           'previous_review_status', e.review_status))
where e.slug = 'luxaro-travel-gay-szn-cruise-2027-02-01'
  and e.start_date >= timestamptz '2027-01-31'
  and e.start_date <  timestamptz '2027-02-03'
  and coalesce(e.review_status, 'approved') <> 'pending';

do $verify$
declare
  v_src text := regexp_replace(pg_get_functiondef('public.list_cruises(date,date,text,text,text,uuid,int,int,boolean,int,int,boolean,text)'::regprocedure),
                                '--[^\n]*', '', 'g');
  v_res jsonb;
begin
  if position('''pending''' in v_src) = 0 then
    raise exception 'list_cruises does not filter pending review_status';
  end if;
  v_res := public.list_cruises(p_from => null, p_q => 'Gay SZN', p_limit => 50);
  if exists (select 1 from jsonb_array_elements(v_res->'items') i
             where i->>'slug' = 'luxaro-travel-gay-szn-cruise-2027-02-01') then
    raise exception 'held Gay SZN sailing still listed by list_cruises';
  end if;
  -- positive control: the list is not empty
  if (public.list_cruises(p_from => null, p_limit => 1)->>'total')::int = 0 then
    raise exception 'list_cruises returns nothing after the patch';
  end if;
end
$verify$;

commit;
