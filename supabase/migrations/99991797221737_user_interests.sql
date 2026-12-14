-- Member interests: one vocabulary, one store, read by people matching.
--
-- WHY. Interests were captured in three places that never met:
--   * /settings "Vibes"      -> profiles.interests  (place vibes: cruisy, kink,
--                                leather, dance-floor ... used to rank PLACES)
--   * /people InterestPicker -> tag_follows         (read by NO matching code)
--   * travel preferences     -> travel_preferences.interests
-- compute_compatibility matched people on profiles.interests, i.e. on place
-- vibes, including kink/cruisy, which config/interestVocabulary.ts rules out as
-- a matching key between strangers. A member who picked "Hiking" on /people got
-- nothing from it.
--
-- WHAT.
--   1. interest_terms: which unified_tags rows are pickable as a person
--      interest, and under which group. Same registry shape as
--      kink_filter_terms: the glossary tag is the term, a row makes it pickable.
--      Seeded by SLUG and filtered to active, non-sensitive, non-adult tags
--      outside the identity / kink / sexual-health categories, so a slug that
--      does not exist or is unsuitable simply does not become a term.
--   2. user_interests: a member's picks (max 12), owner-only under RLS.
--      Other members read them only through get_member_interests(), which
--      shows them exactly when get_public_profile_safe would show the
--      member's interests (interests_visibility, default 'community').
--   3. Backfill: InterestPicker picks (tag_follows on a term) and vibes whose
--      slug is a term (drag, sober).
--   4. compute_compatibility counts shared user_interests instead of shared
--      vibes, weighted by rarity: 2 points for a pick everyone has, up to 4
--      for a rare one, capped at 12 as before. profiles.interests stays the
--      place-vibe list for search ranking and is no longer a people signal.
--   5. dating rank_pair (opt-in use_interests) also counts shared picks.
--   6. shared_interests_with(ids): the "You share: ..." line on person cards.
--
-- profiles.interests, tag_follows and the vibes editor are left as they are.

set local search_path = public, pg_catalog;
set local lock_timeout = '5s';

-- 1. Vocabulary ------------------------------------------------------------

create table if not exists public.interest_terms (
  tag_id       uuid primary key references public.unified_tags(id) on delete cascade,
  category     text not null check (category in
                 ('going_out', 'quieter', 'culture', 'active', 'out_in_the_world')),
  sort_order   int  not null default 0,
  is_active    boolean not null default true,
  -- Members who picked this term; kept by trigger. Read by the rarity weight
  -- so a match never scans user_interests to count a tag.
  member_count int  not null default 0,
  created_at   timestamptz not null default now()
);

alter table public.interest_terms enable row level security;
drop policy if exists interest_terms_read on public.interest_terms;
create policy interest_terms_read on public.interest_terms for select using (true);
revoke all on public.interest_terms from anon, authenticated;
grant select (tag_id, category, sort_order, is_active) on public.interest_terms to anon, authenticated;

with seed(slug, category, sort_order) as (values
  ('nightlife','going_out',10), ('dancing','going_out',20), ('live-music','going_out',30),
  ('drag','going_out',40), ('karaoke','going_out',50), ('comedy','going_out',60),
  ('ballroom','going_out',70), ('festivals','going_out',80), ('pride','going_out',90),
  ('coffee','quieter',10), ('brunch','quieter',20), ('food','quieter',30),
  ('books','quieter',40), ('sober','quieter',50), ('cooking','quieter',60),
  ('board-games','quieter',70), ('wine','quieter',80), ('gardening','quieter',90),
  ('art','culture',10), ('film','culture',20), ('theatre','culture',30),
  ('music','culture',40), ('museum','culture',50), ('photography','culture',60),
  ('fashion','culture',70), ('writing','culture',80), ('design','culture',90),
  ('hiking','active',10), ('swimming','active',20), ('yoga','active',30),
  ('fitness','active',40), ('sport','active',50), ('running','active',60),
  ('cycling','active',70), ('climbing','active',80), ('roller-derby','active',90),
  ('travel','out_in_the_world',10), ('gaming','out_in_the_world',20),
  ('activism','out_in_the_world',30), ('volunteering','out_in_the_world',40),
  ('beach','out_in_the_world',50), ('camping','out_in_the_world',60),
  ('languages','out_in_the_world',70)
)
insert into public.interest_terms (tag_id, category, sort_order)
select t.id, s.category, s.sort_order
from seed s
join public.unified_tags t on t.slug = s.slug
where t.status = 'active'
  and coalesce(t.is_sensitive, false) = false
  and coalesce(t.is_adult, false) = false
  -- Identity, kink and sexual-health terms are never a matching key between
  -- strangers (outing safety). sober is the one deliberate exception, see
  -- src/config/interestVocabulary.ts.
  and (s.slug = 'sober' or coalesce(t.category, '') not in (
        'Sexual Orientation', 'Gender Identity', 'Expression & Presentation',
        'Questioning & Labels', 'Fetishes', 'Fetishes & Interests',
        'BDSM & Power Exchange', 'Practices & Play', 'Dynamics & Roles',
        'Positions', 'Gear', 'Sexual Health', 'Substances & Recovery',
        'Substances & Harm Reduction'))
on conflict (tag_id) do nothing;

-- 2. Member picks -----------------------------------------------------------

create table if not exists public.user_interests (
  user_id    uuid not null references auth.users(id) on delete cascade,
  tag_id     uuid not null references public.interest_terms(tag_id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, tag_id)
);
create index if not exists user_interests_tag_idx on public.user_interests (tag_id);

alter table public.user_interests enable row level security;
drop policy if exists user_interests_own_select on public.user_interests;
drop policy if exists user_interests_own_insert on public.user_interests;
drop policy if exists user_interests_own_delete on public.user_interests;
create policy user_interests_own_select on public.user_interests
  for select to authenticated using (user_id = (select auth.uid()));
create policy user_interests_own_insert on public.user_interests
  for insert to authenticated with check (user_id = (select auth.uid()));
create policy user_interests_own_delete on public.user_interests
  for delete to authenticated using (user_id = (select auth.uid()));
revoke all on public.user_interests from anon, authenticated;
grant select, insert, delete on public.user_interests to authenticated;

-- Limit and active-term check. SECURITY DEFINER because the count must see
-- every row of the member, which RLS already allows, and the term check must
-- not depend on the caller's column grants.
create or replace function public.user_interests_guard()
returns trigger
language plpgsql
security definer
set search_path to ''
as $fn$
begin
  if not exists (select 1 from public.interest_terms
                 where tag_id = new.tag_id and is_active) then
    raise exception 'not a selectable interest' using errcode = '22023';
  end if;
  if (select count(*) from public.user_interests where user_id = new.user_id) >= 12 then
    raise exception 'at most 12 interests' using errcode = '22023';
  end if;
  return new;
end
$fn$;
revoke all on function public.user_interests_guard() from public, anon, authenticated;

drop trigger if exists user_interests_guard on public.user_interests;
create trigger user_interests_guard
  before insert on public.user_interests
  for each row execute function public.user_interests_guard();

create or replace function public.user_interests_count()
returns trigger
language plpgsql
security definer
set search_path to ''
as $fn$
begin
  if tg_op = 'INSERT' then
    update public.interest_terms set member_count = member_count + 1 where tag_id = new.tag_id;
  else
    update public.interest_terms set member_count = greatest(member_count - 1, 0) where tag_id = old.tag_id;
  end if;
  return null;
end
$fn$;
revoke all on function public.user_interests_count() from public, anon, authenticated;

drop trigger if exists user_interests_count on public.user_interests;
create trigger user_interests_count
  after insert or delete on public.user_interests
  for each row execute function public.user_interests_count();

-- 3. Backfill (InterestPicker picks first, then matching vibes; 12 max) ------

with candidates as (
  select f.user_id, f.tag_id, f.created_at, 1 as src
  from public.tag_follows f
  join public.interest_terms it on it.tag_id = f.tag_id
  union all
  select p.user_id, it.tag_id, now(), 2
  from public.profiles p
  cross join lateral jsonb_array_elements_text(
    case when jsonb_typeof(p.interests) = 'array' then p.interests else '[]'::jsonb end) v(slug)
  join public.unified_tags t on t.slug = v.slug
  join public.interest_terms it on it.tag_id = t.id
  where exists (select 1 from auth.users u where u.id = p.user_id)
),
dedup as (
  select distinct on (user_id, tag_id) user_id, tag_id, created_at, src
  from candidates
  order by user_id, tag_id, src
),
ranked as (
  select *, row_number() over (partition by user_id order by src, created_at) rn
  from dedup
)
insert into public.user_interests (user_id, tag_id, created_at)
select user_id, tag_id, created_at from ranked where rn <= 12
on conflict do nothing;

-- The count trigger fired per backfilled row; recompute once so the counter
-- is exact even if rows existed before this migration.
update public.interest_terms it
set member_count = (select count(*) from public.user_interests ui where ui.tag_id = it.tag_id);

-- 4. Read API ---------------------------------------------------------------

-- Pickable vocabulary with names. Anon may read it (the picker is shown
-- signed-out on /people as a call to sign in).
create or replace function public.interest_vocabulary()
returns table (tag_id uuid, slug text, name text, category text, sort_order int)
language sql
stable
security invoker
set search_path to ''
as $fn$
  select it.tag_id, t.slug, t.name, it.category, it.sort_order
  from public.interest_terms it
  join public.unified_tags t on t.id = it.tag_id
  where it.is_active and t.status = 'active'
  order by it.category, it.sort_order, t.name
$fn$;
revoke all on function public.interest_vocabulary() from public;
grant execute on function public.interest_vocabulary() to anon, authenticated;

-- A member's interests as the viewer may see them, plus which ones the viewer
-- shares. Shown exactly when get_public_profile_safe returns the member's
-- interests block (same visibility setting, same profile-level gates), so the
-- two can never disagree.
create or replace function api_private.get_member_interests(p_user_id uuid)
returns table (tag_id uuid, slug text, name text, category text, sort_order int, shared boolean)
language plpgsql
stable
security definer
set search_path to ''
as $fn$
#variable_conflict use_column
declare
  v_viewer uuid := (select auth.uid());
begin
  if p_user_id is null then
    return;
  end if;
  if v_viewer is distinct from p_user_id
     and not coalesce(api_private.get_public_profile_safe(p_user_id) ? 'interests', false) then
    return;
  end if;

  return query
  select it.tag_id, t.slug, t.name, it.category, it.sort_order,
         (v_viewer is not null and v_viewer <> p_user_id and exists (
            select 1 from public.user_interests mine
            where mine.user_id = v_viewer and mine.tag_id = ui.tag_id)) as shared
  from public.user_interests ui
  join public.interest_terms it on it.tag_id = ui.tag_id and it.is_active
  join public.unified_tags t on t.id = ui.tag_id and t.status = 'active'
  where ui.user_id = p_user_id
  order by it.category, it.sort_order, t.name;
end
$fn$;

create or replace function public.get_member_interests(p_user_id uuid)
returns table (tag_id uuid, slug text, name text, category text, sort_order int, shared boolean)
language sql
stable
security invoker
set search_path to ''
as $fn$ select * from api_private.get_member_interests(p_user_id => $1) $fn$;

revoke all on function api_private.get_member_interests(uuid) from public, anon;
revoke all on function public.get_member_interests(uuid) from public;
grant execute on function api_private.get_member_interests(uuid) to anon, authenticated;
grant execute on function public.get_member_interests(uuid) to anon, authenticated;

-- "You share: ..." on person cards, for many members in one call. Same gate
-- as get_member_interests: a member's picks are only compared when
-- get_public_profile_safe would show them to this viewer. Names come rarest
-- first (the ones worth mentioning), at most 3, plus the full count.
create or replace function api_private.shared_interests_with(p_user_ids uuid[])
returns table (user_id uuid, names text[], total int)
language plpgsql
stable
security definer
set search_path to ''
as $fn$
#variable_conflict use_column
declare
  v_viewer uuid := (select auth.uid());
begin
  if v_viewer is null or p_user_ids is null then
    return;
  end if;

  return query
  with cand as (
    select distinct c.id
    from unnest(p_user_ids[1:100]) c(id)
    where c.id is not null and c.id <> v_viewer
      and coalesce(api_private.get_public_profile_safe(c.id) ? 'interests', false)
  ),
  shared as (
    select theirs.user_id, t.name, it.member_count
    from cand
    join public.user_interests theirs on theirs.user_id = cand.id
    join public.user_interests mine on mine.user_id = v_viewer and mine.tag_id = theirs.tag_id
    join public.interest_terms it on it.tag_id = theirs.tag_id and it.is_active
    join public.unified_tags t on t.id = theirs.tag_id and t.status = 'active'
  )
  select s.user_id,
         (array_agg(s.name order by s.member_count, s.name))[1:3],
         count(*)::int
  from shared s
  group by s.user_id;
end
$fn$;

create or replace function public.shared_interests_with(p_user_ids uuid[])
returns table (user_id uuid, names text[], total int)
language sql
stable
security invoker
set search_path to ''
as $fn$ select * from api_private.shared_interests_with(p_user_ids => $1) $fn$;

revoke all on function api_private.shared_interests_with(uuid[]) from public, anon;
revoke all on function public.shared_interests_with(uuid[]) from public, anon;
grant execute on function api_private.shared_interests_with(uuid[]) to authenticated;
grant execute on function public.shared_interests_with(uuid[]) to authenticated;

-- 5. compute_compatibility: shared picks, weighted by rarity -----------------
-- Patched from the live definition with exactly-once anchors (the function
-- body was moved to api_private by 20261021174528; restating it from a file
-- risks reverting later patches).

do $patch$
declare
  v_src text := pg_get_functiondef('api_private.compute_compatibility(uuid,uuid)'::regprocedure);
  v_marker text := 'v_interest_pts';
  v_decl_from text := $a$  v_interests    int := 0;$a$;
  v_decl_to   text := $a$  v_interests    int := 0;
  v_interest_pts numeric := 0;$a$;
  v_block_from text := $a$  -- Shared interests (jsonb array on profiles.interests).
  select count(*) into v_interests
  from (
    select jsonb_array_elements_text(
             case when jsonb_typeof(pv.interests) = 'array' then pv.interests else '[]'::jsonb end) e
    from profiles pv where pv.user_id = p_viewer
  ) a
  join (
    select jsonb_array_elements_text(
             case when jsonb_typeof(pc.interests) = 'array' then pc.interests else '[]'::jsonb end) e
    from profiles pc where pc.user_id = p_candidate
  ) b using (e);$a$;
  v_block_to text := $a$  -- Shared interests (public.user_interests), weighted by rarity: a pick
  -- every member has scores 2, the rarest scores 4 (Hinge/Bumble pattern).
  -- profiles.interests are place vibes and no longer a people signal.
  select count(*),
         coalesce(sum(2 + 2 * (1 - it.member_count::numeric
                               / greatest((select max(member_count) from public.interest_terms), 1))), 0)
    into v_interests, v_interest_pts
  from public.user_interests a
  join public.user_interests b on b.tag_id = a.tag_id and b.user_id = p_candidate
  join public.interest_terms it on it.tag_id = a.tag_id and it.is_active
  where a.user_id = p_viewer;$a$;
  v_score_from text := $a$least(coalesce(v_interests,0) * 3, 12)$a$;
  v_score_to   text := $a$least(round(coalesce(v_interest_pts,0)), 12)$a$;
  n1 int; n2 int; n3 int;
begin
  if position(v_marker in v_src) > 0 then
    raise notice 'compute_compatibility already reads user_interests; skipping';
    return;
  end if;
  n1 := (length(v_src) - length(replace(v_src, v_decl_from, ''))) / length(v_decl_from);
  n2 := (length(v_src) - length(replace(v_src, v_block_from, ''))) / length(v_block_from);
  n3 := (length(v_src) - length(replace(v_src, v_score_from, ''))) / length(v_score_from);
  if n1 <> 1 or n2 <> 1 or n3 <> 1 then
    raise exception 'compute_compatibility anchors: decl %, block %, score % (expected 1 each)', n1, n2, n3;
  end if;
  v_src := replace(v_src, v_decl_from, v_decl_to);
  v_src := replace(v_src, v_block_from, v_block_to);
  v_src := replace(v_src, v_score_from, v_score_to);
  execute v_src;
end
$patch$;

-- 6. dating rank_pair: shared picks count alongside vibes and hobbies --------

do $patch$
declare
  v_src text := pg_get_functiondef('dating_private.rank_pair(uuid,uuid)'::regprocedure);
  v_a_from text := 'dating_private.array_text(pa.interests)||';
  v_b_from text := 'dating_private.array_text(pb.interests)||';
  v_a_to text := 'dating_private.array_text(pa.interests)||array(select ui.tag_id::text from public.user_interests ui where ui.user_id=pa.user_id)||';
  v_b_to text := 'dating_private.array_text(pb.interests)||array(select ui.tag_id::text from public.user_interests ui where ui.user_id=pb.user_id)||';
  na int; nb int;
begin
  if position('public.user_interests' in v_src) > 0 then
    raise notice 'rank_pair already reads user_interests; skipping';
    return;
  end if;
  na := (length(v_src) - length(replace(v_src, v_a_from, ''))) / length(v_a_from);
  nb := (length(v_src) - length(replace(v_src, v_b_from, ''))) / length(v_b_from);
  if na <> 1 or nb <> 1 then
    raise exception 'rank_pair anchors: pa %, pb % (expected 1 each)', na, nb;
  end if;
  execute replace(replace(v_src, v_a_from, v_a_to), v_b_from, v_b_to);
end
$patch$;

-- 7. Postconditions ---------------------------------------------------------

do $verify$
declare
  v_cc text := pg_get_functiondef('api_private.compute_compatibility(uuid,uuid)'::regprocedure);
  v_rp text := pg_get_functiondef('dating_private.rank_pair(uuid,uuid)'::regprocedure);
begin
  -- Floor, not an exact count: the seed is filtered against live tags, and
  -- an exact number would abort db push on a correct corpus.
  if (select count(*) from public.interest_terms) < 5 then
    raise exception 'interest_terms seeded % rows; expected at least 5', (select count(*) from public.interest_terms);
  end if;
  if exists (select 1 from public.interest_terms it join public.unified_tags t on t.id = it.tag_id
             where t.is_sensitive or t.is_adult) then
    raise exception 'a sensitive or adult tag is pickable as an interest';
  end if;
  if position('public.user_interests' in v_cc) = 0
     or position('pv.interests' in v_cc) > 0 then
    raise exception 'compute_compatibility does not read user_interests';
  end if;
  if position('public.user_interests' in v_rp) = 0 then
    raise exception 'rank_pair does not read user_interests';
  end if;
  if exists (select 1 from public.user_interests group by user_id having count(*) > 12) then
    raise exception 'a member holds more than 12 interests after backfill';
  end if;
  if exists (select 1 from public.interest_terms it
             where it.member_count <> (select count(*) from public.user_interests ui where ui.tag_id = it.tag_id)) then
    raise exception 'interest_terms.member_count disagrees with user_interests';
  end if;
  if has_table_privilege('anon', 'public.user_interests', 'SELECT') then
    raise exception 'anon can read user_interests';
  end if;
  if has_function_privilege('anon', 'public.shared_interests_with(uuid[])', 'EXECUTE') then
    raise exception 'shared_interests_with is callable by anon';
  end if;
  if has_function_privilege('anon', 'public.user_interests_guard()', 'EXECUTE') then
    raise exception 'user_interests_guard is callable by anon';
  end if;
end
$verify$;

notify pgrst, 'reload schema';
