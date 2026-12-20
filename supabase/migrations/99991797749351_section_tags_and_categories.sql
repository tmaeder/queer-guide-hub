begin;
set local lock_timeout = '10s';
set local statement_timeout = '15min';

-- Tags and categories for the four travel/event sections: Festivals
-- (events with festival_id), Tours (tour_departures other than retreats),
-- Retreats (tour_type 'retreat') and Cruises (events with a cruise_sailings row).
--
-- Measured 2026-12-19 before this file:
--   cruises  322 events, 129 without any tag, 0 with the 'cruise' tag
--   tours    490 events, 429 without any tag, 414 without target_groups
--   retreats  60 events,  59 without any tag,  60 without target_groups
--   festivals 475 editions; 65 film festivals with no 'film-festival' tag,
--            18 editions typed 'other', several brands filed under the wrong type
-- plus keyword false positives on sailings ('protest' from the month "March",
-- 'cruising' from the brand "Cruising Bears", 'fundraiser' on Galápagos trips).
--
-- Everything below is either a structured fact already on the row
-- (tour_departures.audience, festivals.festival_type, section membership) or a
-- hand-read list. Nothing is inferred from a name alone without reading it.

-- 1. Festival brand types read by hand. Ski weeks, carnivals and arts/music
--    festivals are not Pride; leather and fetish prides are fetish events;
--    party weeks are circuit; CinéPride is a film festival.
update public.festivals f set festival_type = v.t
from (values
  ('Aspen Gay Ski Week','festival'), ('European Gay Ski Week','festival'),
  ('Gay Ski Week Hakuba','festival'), ('Italy Gay Ski Week','festival'),
  ('Winter Rendezvous','festival'), ('St Louis Mardi Gras','festival'),
  ('Bone Island Bare It All','festival'), ('Bone Island Bare It All Summer','festival'),
  ('ChillOut Festival Daylesford','festival'), ('Feast Festival Adelaide','festival'),
  ('Gay in May Osnabrueck','festival'), ('Memorial Day Weekend Provincetown','festival'),
  ('Memorial Weekend Pensacola','festival'), ('Mighty Hoopla','festival'),
  ('Milkshake Festival','festival'), ('Northalsted Market Days','festival'),
  ('Pink Season Hong Kong','festival'), ('Recife Carnaval LGBTQ+','festival'),
  ('Rio Carnaval LGBTQ+ — Gala Gay & Blocos','festival'), ('Sweet Heat Miami','festival'),
  ('The Outing Festival','festival'), ('Ultra Buenos Aires','festival'),
  ('Music Week Miami','circuit'), ('One Magical Weekend','circuit'), ('Sizzle Miami','circuit'),
  ('Atlanta Leather Pride','fetish'), ('Cologne Fetish Pride','fetish'),
  ('Fetish Pride Italy','fetish'), ('Maspalomas Fetish Pride','fetish'),
  ('Palm Springs Leather Pride','fetish'), ('SLM Copenhagen Fetish Pride Week','fetish'),
  ('Pig Week Fort Lauderdale','fetish'),
  ('CinéPride — Festival du Film LGBTQ+','film'),
  ('Strasbourg Christmas Market — LGBTQ+ Friendly Visit','other')
) v(name, t)
where f.name = v.name and f.festival_type is distinct from v.t;

-- 2. Event categories.
-- 2a. Festival editions typed 'other' take the category of their brand.
update public.events e set event_type = case f.festival_type
    when 'pride' then 'pride' when 'fetish' then 'fetish' when 'film' then 'film'
    when 'sports' then 'sports' when 'conference' then 'conference' else 'festival' end
from public.festivals f
where f.id = e.festival_id and e.duplicate_of_id is null and e.event_type = 'other'
  and e.title <> 'Adult Film Star Bingo & Jock Strap Party';
-- 2b. Read by hand: a single party is a party, ski and bear weeks are festivals,
--     a sailing is a cruise, a ski trip is a tour.
update public.events e set event_type = v.t
from (values
  ('Adult Film Star Bingo & Jock Strap Party','party'),
  ('Aspen Gay Ski Week','festival'),
  ('Bearadise Vallarta Bear Week Pool Parties','festival')
) v(title, t)
where e.title = v.title and e.festival_id is not null and e.duplicate_of_id is null
  and e.event_type is distinct from v.t;
update public.events e set event_type = 'cruise'
where e.duplicate_of_id is null and e.event_type <> 'cruise'
  and exists (select 1 from public.cruise_sailings c where c.event_id = e.id);
update public.events e set event_type = 'tour'
where e.duplicate_of_id is null and e.event_type not in ('tour','cruise','retreat')
  and exists (select 1 from public.tour_departures t where t.event_id = e.id and t.tour_type = 'group_trip');

-- 3. Audiences from the structured tour_departures.audience, only where the
--    event has none. The tagging trigger turns these into audience tags.
update public.events e set target_groups = case t.audience
    when 'gay_men' then array['gay','men']
    when 'women' then array['lesbian','women']
    when 'women_trans_nonbinary' then array['women','trans','non-binary']
    when 'trans_nonbinary' then array['trans','non-binary']
    else array['lgbtq'] end
from public.tour_departures t
where t.event_id = e.id and e.duplicate_of_id is null
  and coalesce(cardinality(e.target_groups), 0) = 0;

-- 4. Section tags, plus activity tags for retreats read from each retreat's own
--    title and summary. Added in legacy mode: the evidence is section
--    membership or the row's own text, which the tagging trigger cannot see.
create temporary table _section_tags (event_id uuid, slug text) on commit drop;
insert into _section_tags
select e.id, 'cruise' from public.events e join public.cruise_sailings c on c.event_id = e.id
where e.duplicate_of_id is null
union select e.id, 'tour' from public.events e join public.tour_departures t on t.event_id = e.id
where e.duplicate_of_id is null and t.tour_type = 'group_trip'
union select e.id, 'retreat' from public.events e join public.tour_departures t on t.event_id = e.id
where e.duplicate_of_id is null and t.tour_type = 'retreat'
union select e.id, case f.festival_type when 'pride' then 'news-pride' when 'film' then 'film-festival'
    when 'fetish' then 'fetish' when 'bear' then 'bear' else 'festival' end
from public.events e join public.festivals f on f.id = e.festival_id
where e.duplicate_of_id is null and e.event_type <> 'party';

insert into _section_tags
select t.event_id, x.slug
from public.tour_departures t
cross join lateral (values
  ('yoga', (t.title || ' ' || t.summary) ~* '\myoga\M'),
  ('tantra', (t.title || ' ' || t.summary) ~* '\mtantr'),
  ('meditation', (t.title || ' ' || t.summary) ~* '\mmeditat'),
  ('hiking', (t.title || ' ' || t.summary) ~* '\m(hik|trek)'),
  ('naturist', (t.title || ' ' || t.summary) ~* '\m(naked|nude|naturis|clothing-optional)'),
  ('massage', (t.title || ' ' || t.summary) ~* '\mmassage'),
  ('fitness', (t.title || ' ' || t.summary) ~* '\mfitness'),
  ('psychedelics', (t.title || ' ' || t.summary) ~* '\m(ayahuasca|plant medicine)')
) x(slug, hit)
where t.tour_type = 'retreat' and t.event_id is not null and x.hit;

do $tags$
declare v_prior text := coalesce(current_setting('app.entity_tag_mode', true), '');
begin
  perform set_config('app.entity_tag_mode', 'legacy', true);
  update public.events e set tags = (
      select array_agg(distinct x) from unnest(coalesce(e.tags, '{}') || n.add) x)
  from (
    select s.event_id, array_agg(distinct s.slug) add
    from _section_tags s
    join public.unified_tags u on u.slug = s.slug and u.status = 'active'
    group by s.event_id
  ) n
  where e.id = n.event_id and not (coalesce(e.tags, '{}') @> n.add);
  perform set_config('app.entity_tag_mode', v_prior, true);
end
$tags$;

-- 5. Keyword false positives, read by hand: 'protest' from the month "March"
--    and from a parade, 'cruising' (the sexual practice) from the brand name
--    "Cruising Bears" and a sailing title, 'fundraiser' on Galápagos and
--    Amazon trips, 'fair' on Christmas-market river cruises. Each removal is
--    recorded as a rejected suggestion so the tagging rules cannot add it back.
create temporary table _wrong_tags on commit drop as
select e.id event_id, u.id tag_id, u.slug
from public.events e
join public.unified_tags u on u.slug = any(e.tags)
where e.duplicate_of_id is null and (
     (u.slug = 'protest' and (e.title ilike 'Source Journeys: Spirit of the Amazon%' or e.title = 'Gay Easter Parade New Orleans'))
  or (u.slug = 'cruising' and exists (select 1 from public.cruise_sailings c where c.event_id = e.id))
  or (u.slug = 'fundraiser' and (e.title ilike '%Galapagos%' or e.title ilike '%Galápagos%' or e.title ilike '%Amazon%')
      and (exists (select 1 from public.cruise_sailings c where c.event_id = e.id)
        or exists (select 1 from public.tour_departures t where t.event_id = e.id)))
  or (u.slug = 'fair' and e.title ilike '%Christmas Market%'
      and (exists (select 1 from public.cruise_sailings c where c.event_id = e.id)
        or exists (select 1 from public.tour_departures t where t.event_id = e.id)))
);

insert into public.tag_suggestions (entity_type, entity_id, tag_id, suggested_tag_name, source, status, confidence, reason, reviewed_at)
select 'event', w.event_id, w.tag_id, w.slug, 'entity-tag-rules-v1', 'rejected', 1,
  'Keyword false positive on a festival, tour or cruise (migration 99991797749351)', now()
from _wrong_tags w
on conflict (entity_id, entity_type, suggested_tag_name) do update
  set status = 'rejected', reviewed_at = now(), reason = excluded.reason;

do $remove$
declare r record; v_prior text := coalesce(current_setting('app.entity_tag_mode', true), '');
begin
  for r in select * from _wrong_tags loop
    perform set_config('app.entity_tag_mode', 'review', true);
    perform set_config('app.entity_tag_reject', r.tag_id::text, true);
    update public.events set tags = array_remove(tags, r.slug) where id = r.event_id and r.slug = any(tags);
  end loop;
  perform set_config('app.entity_tag_reject', '', true);
  perform set_config('app.entity_tag_mode', v_prior, true);
end
$remove$;

-- Postconditions: state the end state, so a concurrent change that already did
-- part of this does not abort the push. A section tag that has a rejected
-- tag_suggestion is left off: the tagging trigger treats a rejection as final,
-- even in legacy mode. The first deploy aborted on exactly that (13 sailings
-- and 22 tours rejected by the automated evidence review, reason "Source
-- evidence requires review"); overriding that review is a separate decision.
do $verify$
declare v_bad int;
begin
  select count(*) into v_bad from public.events e join public.cruise_sailings c on c.event_id = e.id
  where e.duplicate_of_id is null and not ('cruise' = any(coalesce(e.tags, '{}')))
    and not exists (select 1 from public.tag_suggestions q join public.unified_tags u on u.id = q.tag_id
                    where q.entity_id = e.id and u.slug = 'cruise' and q.status = 'rejected');
  if v_bad > 0 then raise exception 'cruise sailings without the cruise tag: %', v_bad; end if;

  select count(*) into v_bad from public.events e join public.tour_departures t on t.event_id = e.id
  where e.duplicate_of_id is null and t.tour_type in ('group_trip','retreat')
    and not ((case t.tour_type when 'retreat' then 'retreat' else 'tour' end) = any(coalesce(e.tags, '{}')))
    and not exists (select 1 from public.tag_suggestions q join public.unified_tags u on u.id = q.tag_id
                    where q.entity_id = e.id and q.status = 'rejected'
                      and u.slug = case t.tour_type when 'retreat' then 'retreat' else 'tour' end);
  if v_bad > 0 then raise exception 'tours or retreats without their section tag: %', v_bad; end if;

  select count(*) into v_bad from public.events e join public.tour_departures t on t.event_id = e.id
  where e.duplicate_of_id is null and coalesce(cardinality(e.target_groups), 0) = 0;
  if v_bad > 0 then raise exception 'tour departures without an audience: %', v_bad; end if;

  select count(*) into v_bad from public.events e join public.festivals f on f.id = e.festival_id
  where e.duplicate_of_id is null and e.event_type = 'other';
  if v_bad > 0 then raise exception 'festival editions still typed other: %', v_bad; end if;

  select count(*) into v_bad from _wrong_tags w join public.events e on e.id = w.event_id
  where w.slug = any(coalesce(e.tags, '{}'));
  if v_bad > 0 then raise exception 'keyword false positives still tagged: %', v_bad; end if;

  if exists (select 1 from public.events e join public.cruise_sailings c on c.event_id = e.id
             where e.duplicate_of_id is null and e.event_type <> 'cruise') then
    raise exception 'cruise sailing not typed cruise';
  end if;
end
$verify$;
commit;
