-- Ordinary staff price edits currently invoke this trigger as authenticated,
-- whose role correctly cannot read the private merchant-category registry.
-- Elevate only the fixed trigger body, not the lookup RPC or table grants.
-- The trigger still runs on every insert/update, uses fully-qualified lookup,
-- and can only raise the stored floor. It cannot be attached by an untrusted
-- caller, and no SQL is composed from listing data.
set local lock_timeout='5s';

alter function public.marketplace_merchant_category_floor_trg() security definer;
alter function public.marketplace_merchant_category_floor_trg() set search_path='';
revoke all on function public.marketplace_merchant_category_floor_trg(),
  public.marketplace_merchant_category_rating(text) from public,anon,authenticated;

-- The lookup remains invoker-only; service_role's existing access is unchanged.
do $verify$
begin
 if not (select prosecdef from pg_proc where oid='public.marketplace_merchant_category_floor_trg()'::regprocedure)
   or (select prosecdef from pg_proc where oid='public.marketplace_merchant_category_rating(text)'::regprocedure)
 then raise exception 'Merchant rating permission must be scoped to the internal trigger';end if;
 if has_table_privilege('authenticated','public.marketplace_merchant_rating_categories','select')
   or has_table_privilege('anon','public.marketplace_merchant_rating_categories','select')
   or has_function_privilege('authenticated','public.marketplace_merchant_category_rating(text)','execute')
   or has_function_privilege('anon','public.marketplace_merchant_category_rating(text)','execute')
   or has_function_privilege('authenticated','public.marketplace_merchant_category_floor_trg()','execute')
   or has_function_privilege('anon','public.marketplace_merchant_category_floor_trg()','execute')
 then raise exception 'Merchant rating registry or internal functions were exposed';end if;
end $verify$;
