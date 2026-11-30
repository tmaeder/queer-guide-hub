-- Spots P3: one slug per live spot, across venues AND organizations.
--
-- venues.slug and organizations.slug are each unique within their own table, but nothing
-- stopped a venue and an organisation sharing one. Measured on prod 2026-11-30 after the P2
-- fold: 581 live slugs are held by one venue and one organisation (926 counting merged
-- duplicates). /spots/<slug> could only ever serve one of them.
--
-- Three parts, in this order:
--   1. spots_slug_unique_guard(): a BEFORE trigger on both profile tables. A row whose slug is
--      already held by a different live spot gets a deterministic suffix instead. It must run
--      BEFORE the write, because trg_spots_sync mirrors into spots AFTER it in the same
--      transaction: with only the unique index, a new venue named like an existing org would
--      abort the whole ingest batch instead of getting a suffix.
--   2. The 581 existing collisions: the ORGANISATION side is renamed (spec §Slugs), its old
--      slug goes to org_slug_redirects, so /organizations/<old> keeps resolving.
--   3. A partial unique index on spots(slug) for live rows. Merged duplicates keep whatever
--      slug they had: they are redirect stubs, and renaming them would move redirect targets.
--
-- ponytail: two concurrent writes of the same new slug both pass the guard and the second
-- one fails on the index (23505). Rare enough not to lock; the writer retries or errors.

set lock_timeout = '10s';

-- Same order as a venue write takes them (profile table, then spots via trg_spots_sync), so
-- this waits for live traffic instead of forming a cycle with it. Retried, see
-- 99991795359695_spots_p1_links.sql for why a single attempt fails db push on main.
do $lock$
declare
  i integer;
begin
  for i in 1..24 loop
    begin
      lock table public.venues, public.organizations in share row exclusive mode;
      lock table public.spots in share row exclusive mode;
      return;
    exception when lock_not_available then
      perform pg_sleep(5);
    end;
  end loop;
  raise exception 'spots P3 slugs: could not lock venues, organizations and spots after 24 attempts';
end
$lock$;

create or replace function public.spots_slug_taken(p_slug text, p_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select exists (select 1 from public.spots s
                 where s.slug = p_slug and s.id <> p_id and s.duplicate_of_id is null)
      or exists (select 1 from public.venues v where v.slug = p_slug and v.id <> p_id)
      or exists (select 1 from public.organizations o where o.slug = p_slug and o.id <> p_id)
$$;

revoke execute on function public.spots_slug_taken(text, uuid) from public, anon, authenticated;

create or replace function public.spots_slug_unique_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
  v_base text := new.slug;
  v_try text;
begin
  -- Null slugs mirror as id::text, which never collides; merged duplicates are out of scope.
  if new.slug is null or new.slug = '' or new.duplicate_of_id is not null then
    return new;
  end if;
  if tg_op = 'UPDATE' and new.slug is not distinct from old.slug
     and old.duplicate_of_id is null then
    return new;
  end if;
  if not exists (select 1 from public.spots s
                 where s.slug = v_base and s.id <> new.id and s.duplicate_of_id is null) then
    return new;
  end if;

  v_try := v_base || case when tg_table_name = 'organizations' then '-org'
                          else '-' || left(replace(new.id::text, '-', ''), 6) end;
  if public.spots_slug_taken(v_try, new.id) then
    v_try := v_base || '-' || left(replace(new.id::text, '-', ''), 8);
  end if;
  if public.spots_slug_taken(v_try, new.id) then
    raise exception 'spots: no free slug for % (%), tried suffixes', v_base, new.id;
  end if;
  new.slug := v_try;
  return new;
end;
$$;

revoke execute on function public.spots_slug_unique_guard() from public, anon, authenticated;

-- zzzzz_ sorts after every other BEFORE trigger on both tables (trg_venues_slug fills a NULL
-- venue slug first; same-timing triggers fire in name order), so it sees the final slug.
drop trigger if exists zzzzz_spots_slug_unique on public.venues;
create trigger zzzzz_spots_slug_unique
  before insert or update of slug, duplicate_of_id on public.venues
  for each row execute function public.spots_slug_unique_guard();

drop trigger if exists zzzzz_spots_slug_unique on public.organizations;
create trigger zzzzz_spots_slug_unique
  before insert or update of slug, duplicate_of_id on public.organizations
  for each row execute function public.spots_slug_unique_guard();

-- Part 2: rename the organisation side of every live collision, with the guard's own suffix
-- rule (-org, else -<8 hex of the id>). The guard fires on this UPDATE too and passes it,
-- because the new slug is free. The fix set is read from the spine, not from organizations,
-- so it is the exact set the unique index below will judge.
create temp table _spots_slug_fix on commit drop as
select s.id, s.slug as old_slug,
       case when not public.spots_slug_taken(s.slug || '-org', s.id) then s.slug || '-org'
            else s.slug || '-' || left(replace(s.id::text, '-', ''), 8) end as new_slug
from public.spots s
where s.kind = 'organization' and s.duplicate_of_id is null
  and exists (select 1 from public.spots p
              where p.slug = s.slug and p.kind = 'place' and p.duplicate_of_id is null);

insert into public.org_slug_redirects (old_slug, organization_id)
select f.old_slug, f.id from _spots_slug_fix f
where exists (select 1 from public.organizations o where o.id = f.id)
on conflict (old_slug) do update set organization_id = excluded.organization_id;

update public.organizations o
set slug = f.new_slug
from _spots_slug_fix f
where f.id = o.id;

-- An org spot with no org row is drift (0 on prod, checked nightly); it only exists in a
-- sampled snapshot. Rename its spine row the same way so the index below can build.
update public.spots s
set slug = f.new_slug
from _spots_slug_fix f
where f.id = s.id and s.slug = f.old_slug
  and not exists (select 1 from public.organizations o where o.id = f.id);

create unique index spots_slug_live_unique on public.spots (slug) where duplicate_of_id is null;

do $verify$
declare
  v_coll integer;
  v_unredirected integer;
begin
  select count(*) into v_coll
  from (select slug from public.spots where duplicate_of_id is null
        group by slug having count(*) > 1) x;
  if v_coll <> 0 then
    raise exception 'spots P3: % live slugs still shared after the rename', v_coll;
  end if;

  -- Every renamed org keeps its old URL.
  select count(*) into v_unredirected
  from _spots_slug_fix f
  join public.organizations o on o.id = f.id
  where not exists (select 1 from public.org_slug_redirects r
                    where r.old_slug = f.old_slug and r.organization_id = f.id);
  if v_unredirected <> 0 then
    raise exception 'spots P3: % renamed organisations have no slug redirect', v_unredirected;
  end if;

  -- The rename reached the spine (trg_spots_sync). Scoped to the renamed rows: a global
  -- spots_drift_check() would also judge rows this file never touched.
  if exists (select 1 from _spots_slug_fix f
             join public.organizations o on o.id = f.id
             left join public.spots s on s.id = o.id
             where o.slug = f.old_slug or s.slug is distinct from o.slug) then
    raise exception 'spots P3: a renamed organisation still holds its old slug or its spot is stale';
  end if;

  if (select count(*) from pg_trigger
      where tgname = 'zzzzz_spots_slug_unique' and not tgisinternal and tgenabled = 'O') <> 2 then
    raise exception 'spots P3: slug guard is not on both venues and organizations';
  end if;
end
$verify$;
