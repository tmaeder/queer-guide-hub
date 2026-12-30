-- Contain the newly added automatic state correction without changing
-- historical decisions, evidence, venues, or the existing city reconciliation.
set local lock_timeout = '5s';

do $guard$
begin
  if md5(pg_get_functiondef('api_private.reconcile_verified_venue_regions()'::regprocedure))
       is distinct from '96ba2366b51d2c2198770020e2dcd2f7'
    or md5(pg_get_functiondef('api_private.verified_venue_region(public.venues,public.cities)'::regprocedure))
       is distinct from '7b5fc4b17aae02cfe7b15da44f108308'
    or md5(pg_get_functiondef('api_private.reconcile_review_evidence()'::regprocedure))
       is distinct from '3a858bd59f6e83aebd3320868ba17d29'
    or md5(pg_get_functiondef('api_private.reconcile_us_event_receipts()'::regprocedure))
       is distinct from '80a870655aebc0c61ff3785949ad8c6e'
  then
    raise exception 'Applied geographic evidence routines changed; inspect before containment';
  end if;
end
$guard$;

-- Keep the exact caller and read-only verifier. No automated data or queue
-- decision is made here until the source/identity/whole-row review is supported.
create or replace function api_private.reconcile_verified_venue_regions() returns integer
language plpgsql security invoker set search_path='' as $fn$
begin
  return 0;
end
$fn$;

do $acl$
begin
  if exists (
    select from pg_proc p
    where p.oid in (
      'api_private.reconcile_verified_venue_regions()'::regprocedure,
      'api_private.verified_venue_region(public.venues,public.cities)'::regprocedure,
      'api_private.reconcile_review_evidence()'::regprocedure,
      'api_private.reconcile_us_event_receipts()'::regprocedure
    )
    and (p.proacl is null or exists (
      select from aclexplode(p.proacl) a where a.grantee <> p.proowner
    ))
  ) then
    raise exception 'Unexpected geographic evidence routine grants';
  end if;
end
$acl$;
