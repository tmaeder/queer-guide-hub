-- Member interests: the "Active" group lists sport FAMILIES, not single sports.
--
-- WHY. The group held single sports (Hiking, Swimming, Yoga, Fitness, Cycling,
-- and in the seed also running, climbing, sport, roller-derby). A list of
-- single sports never ends: every sport someone does is either missing or has
-- to be added, and two members who both like being on the water never match
-- when one picked Swimming and the other Surfing. A family covers every sport
-- in it, so eight terms cover practically all of them.
--
-- Splits that were considered and rejected:
--   * solo vs group: on a "meet people" surface everyone picking a sport wants
--     to do it with others, so the split separates nothing;
--   * indoor vs outdoor: swimming, climbing, volleyball and running are both,
--     so the pick says nothing about what the member actually does.
--
-- WHAT.
--   1. Two new glossary tags, team-sports and endurance-sports (utility,
--      unpublished). The other families already exist as tags. Their names
--      lose the hyphen the old title-caser put in ("Winter-Sports"); the slug
--      does not follow the name (99960101100200), so no page moves.
--   2. Active group = team-sports, endurance-sports, fitness, yoga,
--      outdoor-activities, aquatic-sports, winter-sports, martial-arts.
--      NEVER water-sports / watersports: both are FETISH tags (urine play).
--      The water family is aquatic-sports.
--   3. Members' picks of the retired single sports move to their family
--      (hiking/climbing -> outdoor-activities, swimming -> aquatic-sports,
--      cycling/running -> endurance-sports, sport/roller-derby -> team-sports).
--      Old rows are deleted first and then re-inserted, because the guard
--      refuses a 13th pick; two old picks mapping to one family collapse into
--      one, so no member can end up above 12.
--   4. The retired terms stay in interest_terms with is_active = false
--      (deleting a term would cascade to picks; they are moved already).
--
-- Dance is deliberately not a family here: "Dancing" already sits in
-- going_out, and a second dance chip would split the same members in two.

set local search_path = public, pg_catalog;
set local lock_timeout = '5s';

select set_config('app.actor', 'migration:99991797361201_interest_active_sport_families', true);

-- 1. Tags ---------------------------------------------------------------------

create temporary table _family_tags (
  slug text primary key, name text not null, descr text not null, summ text not null
) on commit drop;

insert into _family_tags values
  ('team-sports', 'Team Sports',
   'Sports played in teams, such as football, volleyball, basketball, rugby, hockey and roller derby.',
   'Sports played in teams'),
  ('endurance-sports', 'Endurance Sports',
   'Sports built on stamina over distance, such as running, cycling, triathlon and rowing.',
   'Running, cycling and other distance sports');

insert into unified_tags (
  name, slug, description, short_description, category_id, category,
  status, seo_indexable, human_reviewed, is_adult, is_sensitive, usage_count,
  publication_role
)
select n.name, n.slug, n.descr, n.summ, c.id, c.name,
       'active', false, true, false, false, 0,
       'utility'
from _family_tags n
join tag_categories c on c.slug = 'sports-recreation'
where not exists (select 1 from unified_tags t where t.slug = n.slug)
  and not exists (select 1 from tag_aliases a where a.alias_slug = n.slug);

-- Neither category trigger fires on INSERT, so the junction row is written here.
insert into tag_category_assignments (tag_id, category_id, is_primary)
select t.id, c.id, true
from _family_tags n
join unified_tags t on t.slug = n.slug
join tag_categories c on c.slug = 'sports-recreation'
where not exists (
  select 1 from tag_category_assignments x where x.tag_id = t.id and x.is_primary
);

update unified_tags set name = 'Winter Sports'
where slug = 'winter-sports' and name = 'Winter-Sports';
update unified_tags set name = 'Outdoor Activities'
where slug = 'outdoor-activities' and name = 'Outdoor-Activities';

-- 2. Terms --------------------------------------------------------------------

create temporary table _families (slug text primary key, sort_order int not null) on commit drop;
insert into _families values
  ('team-sports', 10), ('endurance-sports', 20), ('fitness', 30), ('yoga', 40),
  ('outdoor-activities', 50), ('aquatic-sports', 60), ('winter-sports', 70),
  ('martial-arts', 80);

insert into interest_terms (tag_id, category, sort_order, is_active)
select t.id, 'active', f.sort_order, true
from _families f
join unified_tags t on t.slug = f.slug
where t.status = 'active'
  and coalesce(t.is_sensitive, false) = false
  and coalesce(t.is_adult, false) = false
on conflict (tag_id) do update
  set category = 'active', sort_order = excluded.sort_order, is_active = true;

-- 3. Move picks ---------------------------------------------------------------

create temporary table _retire (old_slug text primary key, new_slug text not null) on commit drop;
insert into _retire values
  ('hiking', 'outdoor-activities'), ('climbing', 'outdoor-activities'),
  ('swimming', 'aquatic-sports'),
  ('cycling', 'endurance-sports'), ('running', 'endurance-sports'),
  ('sport', 'team-sports'), ('roller-derby', 'team-sports');

create temporary table _moves on commit drop as
select ui.user_id, ui.tag_id as old_tag, nt.id as new_tag, ui.created_at
from user_interests ui
join interest_terms it on it.tag_id = ui.tag_id and it.category = 'active'
join unified_tags ot on ot.id = ui.tag_id
join _retire r on r.old_slug = ot.slug
join unified_tags nt on nt.slug = r.new_slug
join interest_terms nit on nit.tag_id = nt.id and nit.is_active;

delete from user_interests ui
using _moves m
where ui.user_id = m.user_id and ui.tag_id = m.old_tag;

insert into user_interests (user_id, tag_id, created_at)
select distinct on (user_id, new_tag) user_id, new_tag, created_at
from _moves
order by user_id, new_tag, created_at
on conflict do nothing;

-- 4. Retire the single sports -------------------------------------------------

update interest_terms it
set is_active = false
from unified_tags t
where t.id = it.tag_id
  and it.category = 'active'
  and t.slug not in (select slug from _families);

update interest_terms it
set member_count = (select count(*) from user_interests ui where ui.tag_id = it.tag_id);

-- 5. Postconditions -----------------------------------------------------------

do $verify$
declare
  v_n int;
begin
  -- Floor, not an exact count: a family tag that is missing or unsuitable on
  -- some corpus must not abort db push for the whole repo.
  select count(*) into v_n from interest_terms where category = 'active' and is_active;
  if v_n < 6 then
    raise exception 'active group holds % terms; expected at least 6 families', v_n;
  end if;

  if exists (select 1 from interest_terms it join unified_tags t on t.id = it.tag_id
             where it.is_active and (t.slug in ('water-sports', 'watersports')
                                     or t.is_sensitive or t.is_adult)) then
    raise exception 'a fetish, sensitive or adult tag is pickable as an interest';
  end if;

  if exists (select 1 from interest_terms it join unified_tags t on t.id = it.tag_id
             where it.category = 'active' and it.is_active
               and t.slug not in ('team-sports', 'endurance-sports', 'fitness', 'yoga',
                                  'outdoor-activities', 'aquatic-sports', 'winter-sports',
                                  'martial-arts')) then
    raise exception 'a single sport is still active in the active group';
  end if;

  if exists (select 1 from user_interests ui
             join interest_terms it on it.tag_id = ui.tag_id
             join unified_tags t on t.id = ui.tag_id
             where not it.is_active
               and t.slug in ('hiking', 'climbing', 'swimming', 'cycling', 'running',
                              'sport', 'roller-derby')) then
    raise exception 'a member still holds a retired single-sport pick';
  end if;

  if exists (select 1 from user_interests group by user_id having count(*) > 12) then
    raise exception 'a member holds more than 12 interests';
  end if;

  if exists (select 1 from unified_tags t
             where t.slug in ('team-sports', 'endurance-sports')
               and not exists (select 1 from tag_category_assignments x
                               where x.tag_id = t.id and x.is_primary)) then
    raise exception 'a new family tag has no primary category row';
  end if;

  if exists (select 1 from interest_terms it
             where it.member_count <> (select count(*) from user_interests ui where ui.tag_id = it.tag_id)) then
    raise exception 'interest_terms.member_count disagrees with user_interests';
  end if;
end
$verify$;
