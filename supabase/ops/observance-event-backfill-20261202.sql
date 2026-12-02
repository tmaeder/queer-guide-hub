-- Historical audit: 75,715 non-duplicate past events (2001-2026), 12 observances.
-- Existing name/source patterns plus wider spelling search; descriptions hand-read.
-- Never overwrite a rejected or human-decided association. No event dates changed.
begin;

update public.observances set match_terms = array_replace(match_terms, 'spirit day', 'spirit[ -]?day') where slug='spirit-day';
update public.observances set match_terms = array_replace(match_terms, 'trans(gender)? day of remembrance', 'trans(gender)?[ *-]+day of remembrance') where slug='transgender-day-of-remembrance';
update public.observances set match_terms = match_terms || array['trans[- ]gedenktag'] where slug='transgender-day-of-remembrance' and not ('trans[- ]gedenktag'=any(match_terms));
update public.observances set match_terms = array_replace(match_terms, 'trans(gender)? day of visibility', 'trans(gender)?[ *-]+day of visibility') where slug='transgender-day-of-visibility';
update public.observances set match_terms = array_replace(match_terms, 'lesbian visibility (day|week)', 'lesbian visibility (day|week|night)') where slug='lesbian-visibility-day';
update public.observances set match_terms = match_terms || array['worlds aids day'] where slug='world-aids-day' and not ('worlds aids day'=any(match_terms));

create temporary table reviewed_observance_backfill_20261202 on commit drop as
select o.id as observance_id,e.id as event_id,v.slug,v.reason,
       (e.start_date at time zone coalesce(e.timezone,'UTC'))::date as local_date
from (values
  ('world-aids-day', '569ed12d-c17e-4a51-9671-1d17fe835b56', 'French World AIDS Day title, 1 December 2024.'),
  ('world-aids-day', 'ecf716c0-c627-4be5-92c4-af1c2a99d42f', 'French World AIDS Day title, 1 December 2024.'),
  ('world-aids-day', '8f8933a8-88b8-4e4c-b14f-211b27b19c32', 'Worlds Aids Day spelling; title and description name 1 December 2011.'),
  ('world-aids-day', 'c4bca187-89b3-4a42-9739-3e966e8c6b2d', 'Description explicitly says part of Hamptons Pride World AIDS Day observances.'),
  ('world-aids-day', '9c0e0df4-7ae8-4156-96c5-5d600b6cda9e', 'Fundraiser description explicitly says observing World AIDS Day; 29 November.'),
  ('world-aids-day', 'b1e8f1e8-a91e-4029-94bc-e4b471742c11', 'Description names World AIDS Day ceremony, quilt induction and vigil on 1 December.'),
  ('world-aids-day', '91106d87-9149-4e80-9c4f-8c80c1595e9d', 'Description explicitly says testing for World AIDS Day; 1 December.'),
  ('world-aids-day', 'd121368a-c0ee-4319-88a4-fea481565f1d', 'Description explicitly identifies this December 1 workshop session with World AIDS Day.'),
  ('world-aids-day', 'da76f92b-2818-4a11-a5d7-2ccde197f8f2', 'Description explicitly calls this a World AIDS Day educational webinar; 1 December.'),
  ('world-aids-day', 'e3cd9282-ace7-44eb-bf6f-a4a554f9a239', 'Description explicitly says oral-history programme honours World AIDS Day; 1 December.'),
  ('world-aids-day', '643390a7-bb0a-46ec-a69e-d695eb99172d', 'Description explicitly says Tree of Life ceremony commemorates World AIDS Day; 2 December.'),
  ('world-aids-day', 'b9ec5d54-3fbe-47e2-82e9-3245166b2f1e', 'Description explicitly says quilt display is part of World AIDS Day 2026.'),
  ('world-aids-day', '88e8a876-8d28-4d29-af39-c0efafae4114', 'Title explicitly identifies World AIDS Day opening reception, held 23 November; human date-window exception.'),
  ('idahobit', '227bc097-5a5e-4b0f-99c0-8845f0746683', 'German title and description identify the International Day Against Homophobia and Transphobia, 17 May 2014.'),
  ('idahobit', '5d82862b-d6be-435a-9eb2-f09ac9b825b3', 'IDAHO-Night description explicitly identifies the 17 May observance; not the US state.'),
  ('idahobit', '86f7f351-17f6-48ae-9542-b7e3bf6f57b5', 'Homotopia screening on 17 May 2011; description explicitly says the event marks IDAHO.'),
  ('transgender-day-of-remembrance', '70a0ba5a-22b6-4060-9da9-520a7d75e353', 'Full description identifies TransVoices conference opening on Trans Day of Remembrance, 20 November 2014.'),
  ('transgender-day-of-remembrance', 'b9ef9bee-d9c3-42a5-a5e7-f17007f0be4f', 'Full description identifies TransVoices conference opening on Trans Day of Remembrance, 20 November 2014.'),
  ('transgender-day-of-remembrance', '53ffb978-05eb-40b9-8c42-b3c168a952f9', 'Explicit remembrance-vigil title; local date 22 November 2026 in America/Los_Angeles; human date-window exception.'),
  ('transgender-day-of-remembrance', 'aecbaa52-d555-400f-aac6-2df1a20cfead', 'Explicit remembrance family-potluck title; local date 22 November 2026 in America/Los_Angeles; human date-window exception.'),
  ('transgender-day-of-remembrance', '515da4a6-4b3e-4859-b391-a2143433a921', 'Description calendar names November 23 remembrance meeting; this instance starts November 23 local time in America/Chicago.'),
  ('transgender-day-of-remembrance', '4dbee47b-a655-46d5-9f0c-287289cac13d', 'Transgender flag raising for Day of Remembrance on 20 November 2012; description confirms memorial purpose.'),
  ('transgender-day-of-remembrance', '99b6b21f-b928-4689-be21-a27e0be354cf', 'Trans* Day of Remembrance title, supportive memorial programme, 20 November 2014.'),
  ('transgender-day-of-remembrance', 'd1ed5ff2-74cd-4f70-8b2b-26ed52728ed3', 'German Trans-Gedenktag title; French description describes remembrance for trans people killed by violence, 20 November 2026.'),
  ('spirit-day', '2508d4b2-568a-4a93-b49e-f1607964166c', 'Hashtag #SpiritDay and description explicitly name purple anti-bullying observance; October 2012.'),
  ('spirit-day', '58d51800-6e1a-482f-92b6-a560bea3a903', 'Hashtag #SpiritDay in title and programme, evening before the October 2013 observance.'),
  ('spirit-day', '5340e933-0994-4f5a-9fd8-3b62ac0ddd75', 'Hashtag #SpiritDay concert title and anti-bullying description; 17 October 2013.'),
  ('transgender-day-of-visibility', 'efec2d0e-e568-45bf-a002-4ab2af5e704b', 'Trans* Day of Visibility demonstration title; 31 March 2026.'),
  ('lesbian-visibility-day', '00d25ec8-7ee1-48e4-98db-b5ff135b8465', 'Explicit Lesbian Visibility Night title; starts 24 April 2026 in the observance week.')
) v(slug,event_id,reason)
join public.observances o on o.slug=v.slug and o.status='published'
join public.events e on e.id=v.event_id::uuid
where e.duplicate_of_id is null and e.start_date<now();

do $test$
declare cases text[][] := array[
  array['spirit-day','#SpiritDay Concert with Steve Grand'],
  array['transgender-day-of-remembrance','Brighton Trans* Day of Remembrance event'],
  array['transgender-day-of-remembrance','Internationaler Trans-Gedenktag in Neuchâtel'],
  array['transgender-day-of-visibility','Demo zum Trans* Day of Visibility'],
  array['lesbian-visibility-day','Lesbian Visibility Night'],
  array['world-aids-day','Dj Keza Worlds Aids Day Event']
]; c text[];
begin
  if (select count(*) from reviewed_observance_backfill_20261202)<>29 then
    raise exception 'Expected 29 reviewed, existing past-event associations';
  end if;
  foreach c slice 1 in array cases loop
    if not exists(select 1 from public.observances where slug=c[1] and c[2] ~* ('\m('||array_to_string(match_terms,'|')||')\M')) then
      raise exception 'Alias regression: %',c;
    end if;
  end loop;
  if exists(select 1 from public.observances where slug='idahobit' and 'Idaho Pride Picnic' ~* ('\m('||array_to_string(match_terms,'|')||')\M')) then
    raise exception 'IDAHOBIT must not match the US state';
  end if;
end $test$;

insert into public.event_observances(event_id,observance_id,method,status,evidence)
select event_id,observance_id,'human','linked',jsonb_build_object(
  'reviewed_on','2026-12-02','review_reason',reason,'event_local_date',local_date,'backfill','historical-observance-audit-20261202')
from reviewed_observance_backfill_20261202
on conflict(event_id,observance_id) do update
set status='linked',method='human',evidence=public.event_observances.evidence || excluded.evidence,updated_at=now()
where public.event_observances.status='review' and public.event_observances.method='auto';

do $verify$
begin
  if (select count(*) from reviewed_observance_backfill_20261202 r join public.event_observances eo using(event_id,observance_id) where eo.status='linked')<>29 then
    raise exception 'Not all reviewed associations were linked; prior decisions may need attention';
  end if;
end $verify$;
commit;
