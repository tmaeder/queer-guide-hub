begin;
do $test$
begin
 if not exists (
  select from pg_trigger t join pg_attribute a on a.attrelid=t.tgrelid and a.attname='state'
  where t.tgrelid='public.organizations'::regclass and t.tgname='trg_organizations_safety_gated'
    and t.tgfoid='public.set_org_safety_gated()'::regprocedure
    and t.tgenabled='O' and t.tgtype=23 and a.attnum=any(t.tgattr)
 ) then raise exception 'Organization state updates must recheck primary venue protection';end if;
end $test$;
rollback;
