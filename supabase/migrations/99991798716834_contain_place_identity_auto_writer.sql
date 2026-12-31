-- Disable only the newly added automatic place-identity writer.
-- Existing venue-premises dedup and distinct alias review-only branch stay intact.
set local lock_timeout = '5s';
do $guard$
begin
  if md5(pg_get_functiondef('api_private.place_identity_sweep(boolean,integer)'::regprocedure)) is distinct from '86cfdd93a2b72226f364159486c9e5f4'
    or md5(pg_get_functiondef('api_private.place_name_key(text,text)'::regprocedure)) is distinct from '3692162a625844087149f829537a20a3'
    or md5(pg_get_functiondef('api_private.place_alias_review()'::regprocedure)) is distinct from 'd5ebd5596f67ff5c2819ec4e32830f89'
    or md5(pg_get_functiondef('api_private.run_venue_premises_dedup(boolean,integer)'::regprocedure)) is distinct from '2f2312fcf85c773c95c487b2bcdac603'
    or md5(pg_get_functiondef('public.run_venue_premises_dedup(boolean,integer)'::regprocedure)) is distinct from '4cb3e0b4e05a860213d9e7231cbb5ddb'
    or md5(pg_get_functiondef('public.run_dedup_review_autoapprove(numeric,integer)'::regprocedure)) is distinct from 'c483a76b95762f81b2bc4cac1893921a'
  then raise exception 'Place review definitions changed'; end if;
  if exists (select from pg_proc p where p.oid in (
      'api_private.place_identity_sweep(boolean,integer)'::regprocedure,
      'api_private.place_name_key(text,text)'::regprocedure,
      'api_private.place_alias_review()'::regprocedure,
      'api_private.run_venue_premises_dedup(boolean,integer)'::regprocedure
    ) and (p.proacl is null or exists (select from aclexplode(p.proacl) a where a.grantee<>p.proowner)))
    or exists (select from pg_proc p where p.oid in (
      'api_private.place_identity_sweep(boolean,integer)'::regprocedure,
      'api_private.place_name_key(text,text)'::regprocedure,
      'api_private.place_alias_review()'::regprocedure
    ) and p.prosecdef)
  then raise exception 'Place review grants changed'; end if;
  if not exists(select from public.content_rule_guards g where g.slug='venue_premises_dedup'
    and g.mode in ('live','halted') and g.command=$cmd$select case when s ? 'skipped' then null else api_private.place_alias_review() end from (select api_private.place_identity_sweep(false,30-(r->>'merged')::int) s from public.run_venue_premises_dedup(false,30) r where not (r ? 'skipped')) runs$cmd$)
  then raise exception 'Scheduled premises command changed'; end if;
end
$guard$;

create or replace function api_private.place_identity_sweep(dry_run boolean default true, merge_cap integer default 10)
returns jsonb language plpgsql security invoker set search_path='' as $function$
begin
  if dry_run is null then raise exception 'Specify dry run'; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('venue-premises-dedup',81211)) then
    return jsonb_build_object('skipped','already_running');
  end if;
  return jsonb_build_object('dry_run',dry_run,'eligible',0,'merged',0,'review',0);
end
$function$;

do $post$
begin
  if exists (select from pg_proc p where p.oid='api_private.place_identity_sweep(boolean,integer)'::regprocedure
    and (p.prosecdef or p.proacl is null or exists(select from aclexplode(p.proacl) a where a.grantee<>p.proowner)))
  then raise exception 'Place identity writer grants changed'; end if;
end
$post$;
