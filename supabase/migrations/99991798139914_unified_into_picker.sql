-- One "What are you into?" list instead of two.
--
-- Before: `profiles.interests` held place "vibes" (14 hardcoded slugs, picked on
-- /settings/travel, read by search ranking and 6 recommenders), and
-- `user_interests` held activities (picked on /settings/profile, read by people
-- matching). The two overlapped (drag, sober, artsy/art, dance-floor/dancing)
-- and asked the same question twice. Worse, vibes such as kink, cruisy and
-- leather sat in a column every signed-in member could SELECT and that
-- get_public_profile_safe returned to other members.
--
-- After: `user_interests` is the only store. `interest_terms` gains
-- `is_private` and a `scene` group (cruising, leather, kink, queer femme, trans
-- friendly, family friendly, alternative). A private pick tailors places and
-- events for its owner and is never shown to another member, never matched on,
-- and does not count toward the 12-pick limit. `profiles.interests` becomes a
-- derived mirror of ALL picks (slugs), kept by a trigger, so every existing
-- ranking reader keeps working and now also sees activity picks. Members can no
-- longer read or write the column directly; other members see shared picks only.
--
-- Old vibe values with no live tag (mixed, cozy, intellectual) are dropped.

alter table public.interest_terms
  add column if not exists is_private boolean not null default false;

alter table public.interest_terms drop constraint if exists interest_terms_category_check;
alter table public.interest_terms add constraint interest_terms_category_check
  check (category = any (array['going_out','quieter','culture','active','out_in_the_world','scene']));

insert into public.interest_terms (tag_id, category, sort_order, is_private)
select t.id, 'scene', s.ord, true
from (values ('cruising',1),('leather',2),('kink',3),('queer-femme',4),
             ('trans-friendly',5),('family-friendly',6),('alternative',7)) s(slug, ord)
join public.unified_tags t on t.slug = s.slug and t.status = 'active'
on conflict (tag_id) do nothing;

-- The limit is about finding common ground with other members; private picks
-- are never shared, so they do not count.
create or replace function public.user_interests_guard()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_private boolean;
begin
  select it.is_private into v_private from public.interest_terms it
   where it.tag_id = new.tag_id and it.is_active;
  if not found then
    raise exception 'not a selectable interest' using errcode = '22023';
  end if;
  if not v_private and (
       select count(*) from public.user_interests ui
       join public.interest_terms it on it.tag_id = ui.tag_id
       where ui.user_id = new.user_id and not it.is_private) >= 12 then
    raise exception 'at most 12 interests' using errcode = '22023';
  end if;
  return new;
end
$function$;

-- Vocabulary gains is_private (return type change needs a drop).
drop function if exists public.interest_vocabulary();
create function public.interest_vocabulary()
 returns table(tag_id uuid, slug text, name text, category text, sort_order integer, is_private boolean)
 language sql
 stable
 set search_path to ''
as $function$
  select it.tag_id, t.slug, t.name, it.category, it.sort_order, it.is_private
  from public.interest_terms it
  join public.unified_tags t on t.id = it.tag_id
  where it.is_active and t.status = 'active'
  order by it.category, it.sort_order, t.name
$function$;
revoke all on function public.interest_vocabulary() from public;
grant execute on function public.interest_vocabulary() to anon, authenticated, service_role;

-- The mirror. Ranking readers (get_user_signal, search-proxy, guides,
-- groups, marketplace, news front) read profiles.interests as tag slugs.
create or replace function api_private.sync_profile_interests(p_user_id uuid)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_slugs jsonb;
begin
  select coalesce(jsonb_agg(t.slug order by it.is_private, it.category, it.sort_order), '[]'::jsonb)
    into v_slugs
  from public.user_interests ui
  join public.interest_terms it on it.tag_id = ui.tag_id and it.is_active
  join public.unified_tags t on t.id = ui.tag_id and t.status = 'active'
  where ui.user_id = p_user_id;

  update public.profiles p set interests = v_slugs
   where p.user_id = p_user_id and p.interests is distinct from v_slugs;
end
$function$;
revoke all on function api_private.sync_profile_interests(uuid) from public, anon, authenticated;

create or replace function public.user_interests_mirror()
 returns trigger
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  perform api_private.sync_profile_interests(coalesce(new.user_id, old.user_id));
  return null;
end
$function$;
revoke all on function public.user_interests_mirror() from public, anon, authenticated;

drop trigger if exists user_interests_mirror on public.user_interests;
create trigger user_interests_mirror
  after insert or delete on public.user_interests
  for each row execute function public.user_interests_mirror();

-- Shared slugs only, for anything another member can see.
create or replace function api_private.shared_interest_slugs(p_user_id uuid)
 returns jsonb
 language sql
 stable
 security definer
 set search_path to ''
as $function$
  select coalesce(jsonb_agg(t.slug order by it.category, it.sort_order), '[]'::jsonb)
  from public.user_interests ui
  join public.interest_terms it on it.tag_id = ui.tag_id and it.is_active and not it.is_private
  join public.unified_tags t on t.id = ui.tag_id and t.status = 'active'
  where ui.user_id = p_user_id
$function$;
revoke all on function api_private.shared_interest_slugs(uuid) from public, anon, authenticated;

-- Private picks never reach another member (or a match score): patch each
-- people-facing reader
-- exactly once (patched, not restated, so concurrent edits elsewhere survive).
do $$
declare
  patches constant text[][] := array[
    array['api_private.get_member_interests(uuid)',
          'join public.interest_terms it on it.tag_id = ui.tag_id and it.is_active',
          'join public.interest_terms it on it.tag_id = ui.tag_id and it.is_active and not it.is_private'],
    array['api_private.shared_interests_with(uuid[])',
          'join public.interest_terms it on it.tag_id = theirs.tag_id and it.is_active',
          'join public.interest_terms it on it.tag_id = theirs.tag_id and it.is_active and not it.is_private'],
    array['api_private.compute_compatibility(uuid,uuid)',
          'join public.interest_terms it on it.tag_id = a.tag_id and it.is_active',
          'join public.interest_terms it on it.tag_id = a.tag_id and it.is_active and not it.is_private'],
    array['api_private.similar_members(integer)',
          $q$where v not in ('kink', 'cruisy', 'leather')$q$,
          $q$where not exists (select 1 from public.interest_terms it join public.unified_tags t on t.id = it.tag_id where t.slug = v and it.is_private)$q$],
    array['dating_private.rank_pair(uuid,uuid)',
          'dating_private.array_text(pa.interests)||array(select ui.tag_id::text from public.user_interests ui where ui.user_id=pa.user_id)',
          'dating_private.array_text(api_private.shared_interest_slugs(pa.user_id))'],
    array['dating_private.rank_pair(uuid,uuid)',
          'dating_private.array_text(pb.interests)||array(select ui.tag_id::text from public.user_interests ui where ui.user_id=pb.user_id)',
          'dating_private.array_text(api_private.shared_interest_slugs(pb.user_id))'],
    array['api_private.get_public_profile_safe(uuid)',
          $q$'interests', profile_record.interests,$q$,
          $q$'interests', api_private.shared_interest_slugs(profile_record.user_id),$q$]
  ];
  i int;
  v_src text;
  v_code text;
  v_n int;
begin
  for i in 1 .. array_length(patches, 1) loop
    -- Count anchors in comment-stripped code; patch the real definition.
    v_src := pg_get_functiondef(patches[i][1]::regprocedure);
    v_code := regexp_replace(pg_get_functiondef(patches[i][1]::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
    v_n := (length(v_code) - length(replace(v_code, patches[i][2], ''))) / length(patches[i][2]);
    if v_n = 0 and position(patches[i][3] in v_code) > 0 then
      continue; -- already applied
    end if;
    if v_n <> 1 then
      raise exception '% : expected the anchor exactly once, found %', patches[i][1], v_n;
    end if;
    execute replace(v_src, patches[i][2], patches[i][3]);
  end loop;
end $$;

-- Backfill: old vibes become picks, then every affected mirror is rebuilt.
do $$
declare
  r record;
begin
  for r in
    select p.user_id, v
    from public.profiles p,
         jsonb_array_elements_text(case when jsonb_typeof(p.interests) = 'array'
                                        then p.interests else '[]'::jsonb end) v
  loop
    begin
      insert into public.user_interests (user_id, tag_id)
      select r.user_id, it.tag_id
      from public.interest_terms it
      join public.unified_tags t on t.id = it.tag_id
      where it.is_active
        and t.slug = case r.v when 'cruisy' then 'cruising'
                              when 'artsy' then 'art'
                              when 'dance-floor' then 'dancing'
                              else r.v end
      on conflict do nothing;
    exception when sqlstate '22023' then
      null; -- over the limit: the member keeps their existing picks
    end;
  end loop;

  perform api_private.sync_profile_interests(u.user_id)
  from (select user_id from public.profiles
         where jsonb_typeof(interests) = 'array' and jsonb_array_length(interests) > 0
        union
        select user_id from public.user_interests) u;
end $$;

-- The column is derived now, and holds private picks: members neither read
-- other people's copy nor write their own. get_my_profile (definer) still
-- returns the owner's.
revoke select (interests), insert (interests), update (interests) on public.profiles from authenticated;

-- interest_terms is readable column by column (anon/authenticated), and
-- interest_vocabulary() is SECURITY INVOKER: the new column needs its grant or
-- every vocabulary read fails 42501 (it did on prod; repaired live by
-- 20261224195908, repeated here so a rebuild from zero gets it too).
grant select (is_private) on public.interest_terms to anon, authenticated;

-- Postconditions (structural; the CI database has no rows).
do $$
begin
  if not exists (select 1 from pg_trigger where tgname = 'user_interests_mirror'
                  and tgrelid = 'public.user_interests'::regclass) then
    raise exception 'mirror trigger missing';
  end if;
  if exists (select 1 from information_schema.column_privileges
              where table_schema = 'public' and table_name = 'profiles'
                and column_name = 'interests' and grantee = 'authenticated') then
    raise exception 'authenticated still holds a privilege on profiles.interests';
  end if;
  if position('not it.is_private' in regexp_replace(pg_get_functiondef('api_private.get_member_interests(uuid)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0
     or position('not it.is_private' in regexp_replace(pg_get_functiondef('api_private.compute_compatibility(uuid,uuid)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0
     or position('not it.is_private' in regexp_replace(pg_get_functiondef('api_private.shared_interests_with(uuid[])'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0
     or position('it.is_private' in regexp_replace(pg_get_functiondef('api_private.similar_members(integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0
     or position('shared_interest_slugs' in regexp_replace(pg_get_functiondef('api_private.get_public_profile_safe(uuid)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0
     or position('public.user_interests' in regexp_replace(pg_get_functiondef('dating_private.rank_pair(uuid,uuid)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) > 0 then
    raise exception 'a people-facing reader still sees private picks';
  end if;
end $$;
