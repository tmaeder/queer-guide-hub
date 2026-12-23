-- Vocabulary value repairs: stored values that missed their vocabulary.
--
-- Measured 2026-12-23 against every entity column a CMS vocabulary governs:
--   events.event_type             97,824 values, 100% in event_types
--   venues/events accessibility    4,111 values, 100% in amenities(kind=accessibility)
--   venues.amenities               6,786 values, 100% in amenities
--   venues.services                   21 values,   0% in venue_services   <- (1)
--   hotels.amenities               2,874 values, 285 spellings            <- (3)
--
-- (1) venues.services held display NAMES ("Health Services") while
--     venue_services, the CMS multiselect and the public venue filter
--     (`overlaps('services', [slug])`) all key on SLUGS — so these 11 venues
--     were invisible to the service filter and showed unselected in the
--     editor. Two values were also wrong on their rows: 'Counseling' on two
--     Passport Health travel-vaccination clinics, and 'mentorship' (no
--     vocabulary term) on a WeWork. Those are dropped, the rest mapped.
-- (2) 16 of 27 event_types (party 22.8k uses, pride, drag, fetish …) had no
--     description and no icon; five icons disagreed with what the public site
--     draws (src/components/events/eventTypeIcon.ts is what readers see).
--     Descriptions are filled only where empty; icons follow the code map.
-- (3) hotels.amenities mixed spellings of one term ("hair dryer" /
--     "hair-dryer", "lgbtq+ venues nearby" / "lgbtq-venues-nearby") from the
--     misterbandb import, still active in 2026-11. Normalized to slug form and
--     de-duplicated in original order; a BEFORE trigger keeps the import from
--     regrowing it. run_hotel_safety_backfill matches hyphen slugs only, so
--     slug form is also the form its signals read.
--
-- Not changed, deliberately: accessibility_attributes, event_amenities,
-- event_services and event_categories govern NO entity column (events has no
-- amenities/services/category column; the accessibility editor reads
-- amenities kind=accessibility, and 0 stored values match the
-- accessibility_attributes table). Retiring them is a product decision.

-- (1) venues.services: names -> slugs, drop the two wrong values.
update public.venues v
   set services = array(
         select x from (
           select lower(regexp_replace(btrim(s), '\s+', '-', 'g')) x, min(o) mo
             from unnest(v.services) with ordinality u(s, o)
            group by 1) q
          where x in (select slug from public.venue_services)
            and not (x = 'counseling' and v.id in ('b658f73a-f950-44ca-9a8c-5015c50734fa',
                                                   '1b72c81f-5da1-458e-a3b8-cbc11655461f'))
          order by mo)
 where v.duplicate_of_id is null
   and cardinality(coalesce(v.services, '{}')) > 0
   and exists (select 1 from unnest(v.services) s
                where s not in (select slug from public.venue_services));

-- (2) event_types: descriptions where empty, icons aligned to the public map.
update public.event_types t
   set description = d.description
  from (values
    ('party',      'Club nights, dance parties and DJ events.'),
    ('pride',      'Pride marches, parades and Pride-week programmes.'),
    ('drag',       'Drag shows, brunches, competitions and performances.'),
    ('fetish',     'Leather, rubber, kink and fetish events, including play parties and contests.'),
    ('film',       'Film screenings and queer film festivals.'),
    ('theater',    'Theater, musical and stage performances.'),
    ('fundraiser', 'Benefits and fundraising events for causes and organizations.'),
    ('concert',    'Live music concerts and gigs.'),
    ('festival',   'Multi-day festivals and festival programmes.'),
    ('protest',    'Protests, marches, vigils and demonstrations.'),
    ('art',        'Art events, openings and creative sessions.'),
    ('comedy',     'Stand-up, sketch and comedy nights.'),
    ('fair',       'Fairs, markets and street fairs.'),
    ('meetup',     'Informal meetups and social groups.'),
    ('exhibition', 'Exhibitions in galleries and museums.'),
    ('other',      'Events that fit no other type.')
  ) d(slug, description)
 where t.slug = d.slug
   and coalesce(t.description, '') = '';

update public.event_types t
   set icon = m.icon
  from (values
    ('party','Music'), ('festival','Sparkles'), ('cruise','Ship'), ('tour','Compass'),
    ('retreat','Leaf'), ('pride','Flag'), ('meetup','Users'), ('workshop','BookOpen'),
    ('concert','Mic'), ('comedy','Laugh'), ('conference','Presentation'), ('film','Film'),
    ('drag','Sparkles'), ('sports','Dumbbell'), ('art','Palette'), ('exhibition','Image'),
    ('theater','Drama'), ('fundraiser','HeartHandshake'), ('protest','Megaphone'),
    ('social','Coffee'), ('community','Handshake'), ('fair','Store'),
    ('fetish','LockKeyhole'), ('other','Calendar')
  ) m(slug, icon)
 where t.slug = m.slug
   and t.icon is distinct from m.icon;

-- (3) hotels.amenities: one slug spelling per term.
create or replace function public.normalize_amenity_slugs(p text[])
returns text[]
language sql immutable
set search_path = ''
as $$
  select case when p is null then null else array(
    select x from (
      select trim(both '-' from regexp_replace(lower(btrim(s)), '[^a-z0-9]+', '-', 'g')) x, min(o) mo
        from unnest(p) with ordinality u(s, o)
       group by 1) q
     where x <> ''
     order by mo) end
$$;

create or replace function public.trg_hotels_normalize_amenities()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.amenities := public.normalize_amenity_slugs(new.amenities);
  return new;
end
$$;

-- CREATE OR REPLACE, not DROP + CREATE: DROP TRIGGER takes ACCESS EXCLUSIVE,
-- which queued behind search_reindex_drain's minute-long read in a dry run and
-- would block every hotel read while waiting. This form takes SHARE ROW EXCLUSIVE.
create or replace trigger trg_hotels_normalize_amenities
  before insert or update of amenities on public.hotels
  for each row execute function public.trg_hotels_normalize_amenities();

update public.hotels
   set amenities = public.normalize_amenity_slugs(amenities)
 where amenities is distinct from public.normalize_amenity_slugs(amenities);

do $verify$
declare v_bad int;
begin
  select count(*) into v_bad
    from public.venues v, unnest(v.services) s
   where v.duplicate_of_id is null
     and s not in (select slug from public.venue_services);
  if v_bad <> 0 then
    raise exception 'vocabulary repairs: % venues.services values outside venue_services', v_bad;
  end if;

  select count(*) into v_bad
    from public.hotels
   where amenities is distinct from public.normalize_amenity_slugs(amenities);
  if v_bad <> 0 then
    raise exception 'vocabulary repairs: % hotels with non-normalized amenities', v_bad;
  end if;

  if not exists (select 1 from pg_trigger
                  where tgrelid = 'public.hotels'::regclass
                    and tgname = 'trg_hotels_normalize_amenities') then
    raise exception 'vocabulary repairs: hotels amenities trigger missing';
  end if;
end
$verify$;
