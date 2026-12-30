-- Contain externally deployed automatic review decisions without reopening historical rows.
-- Keep both original entry points, ACLs, trigger and sweep callers intact. The
-- existing native assignment guards still reject a place as a content tag.
set local lock_timeout = '5s';

do $guard$
begin
  if md5(pg_get_functiondef('api_private.guard_place_suggestion()'::regprocedure))
       is distinct from 'c3fbf04cd3dd2f85062678029878a9da'
    or md5(pg_get_functiondef('api_private.retire_redundant_entity_tags()'::regprocedure))
       is distinct from '199c2599c91ab77a79c1c0b9c4061709'
  then
    raise exception 'Applied tag review routines changed; inspect before containment';
  end if;
end
$guard$;

-- Preserve incoming source and review metadata; do not silently decide a place
-- proposal. The current producer filter and native approval restriction remain.
create or replace function api_private.guard_place_suggestion() returns trigger
language plpgsql security definer set search_path='' as $fn$
begin
  return new;
end
$fn$;

-- Do not retire already-assigned or place proposals lacking a supported,
-- evidence-preserving closure. The existing sweep invokes this intact seam.
create or replace function api_private.retire_redundant_entity_tags() returns integer
language sql security invoker set search_path='' as $fn$
  select 0::integer
$fn$;

-- Original migration revoked execute from every role other than its owner.
-- CREATE OR REPLACE preserves that ACL. Explicitly fail closed on drift.
do $acl$
begin
  if exists (
    select from pg_proc p
    where p.oid in (
      'api_private.guard_place_suggestion()'::regprocedure,
      'api_private.retire_redundant_entity_tags()'::regprocedure
    )
    and (p.proacl is null or exists (
      select from aclexplode(p.proacl) a where a.grantee <> p.proowner
    ))
  ) then
    raise exception 'Unexpected tag review routine grants';
  end if;
end
$acl$;
