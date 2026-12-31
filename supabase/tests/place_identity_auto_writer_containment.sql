-- Run against an isolated CI database after the containment migration.
-- The new routine must be a no-op without altering the existing review path.
begin;
do $test$
declare
  dry_result jsonb;
  live_result jsonb;
  before_guard jsonb;
  after_guard jsonb;
  rejected_null boolean := false;
begin
  if md5(pg_get_functiondef('api_private.place_identity_sweep(boolean,integer)'::regprocedure))
      is distinct from '12cba28974b37ee332a0ba58a450a8c1'
  then raise exception 'Unexpected contained writer definition'; end if;
  if md5(pg_get_functiondef('api_private.place_alias_review()'::regprocedure)) is distinct from 'd5ebd5596f67ff5c2819ec4e32830f89'
    or md5(pg_get_functiondef('api_private.run_venue_premises_dedup(boolean,integer)'::regprocedure)) is distinct from '2f2312fcf85c773c95c487b2bcdac603'
    or md5(pg_get_functiondef('public.run_venue_premises_dedup(boolean,integer)'::regprocedure)) is distinct from '4cb3e0b4e05a860213d9e7231cbb5ddb'
    or md5(pg_get_functiondef('public.run_dedup_review_autoapprove(numeric,integer)'::regprocedure)) is distinct from 'c483a76b95762f81b2bc4cac1893921a'
  then raise exception 'Existing review path unexpectedly changed'; end if;
  if has_function_privilege('anon','api_private.place_identity_sweep(boolean,integer)','execute')
    or has_function_privilege('authenticated','api_private.place_identity_sweep(boolean,integer)','execute')
    or has_function_privilege('service_role','api_private.place_identity_sweep(boolean,integer)','execute')
  then raise exception 'Contained writer role exposure'; end if;
  select to_jsonb(g) into strict before_guard from public.content_rule_guards g
    where g.slug='venue_premises_dedup';
  if before_guard->>'mode' not in ('live','halted')
    or before_guard->>'command' is distinct from
      $cmd$select case when s ? 'skipped' then null else api_private.place_alias_review() end from (select api_private.place_identity_sweep(false,30-(r->>'merged')::int) s from public.run_venue_premises_dedup(false,30) r where not (r ? 'skipped')) runs$cmd$
  then raise exception 'Existing scheduled review path unexpectedly changed'; end if;

  dry_result:=api_private.place_identity_sweep(true,10);
  live_result:=api_private.place_identity_sweep(false,30);
  if dry_result is distinct from '{"dry_run":true,"eligible":0,"merged":0,"review":0}'::jsonb
    or live_result is distinct from '{"dry_run":false,"eligible":0,"merged":0,"review":0}'::jsonb
  then raise exception 'Contained writer returned unexpected changes'; end if;
  begin
    perform api_private.place_identity_sweep(null,10);
  exception when raise_exception then
    if sqlerrm='Specify dry run' then rejected_null:=true; else raise; end if;
  end;
  if not rejected_null then raise exception 'Null dry-run accepted'; end if;
  select to_jsonb(g) into strict after_guard from public.content_rule_guards g
    where g.slug='venue_premises_dedup';
  if after_guard is distinct from before_guard
  then raise exception 'Contained writer changed scheduler configuration'; end if;
end
$test$;
rollback;
