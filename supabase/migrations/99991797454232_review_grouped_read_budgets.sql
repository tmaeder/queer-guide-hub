-- 99991797454232_review_grouped_read_budgets
-- Stop grouped SQL before the browser starts its native fallback. PostgREST
-- hoists these public RPC settings to the request transaction.
begin;
set local lock_timeout='5s';
alter function public.get_admin_review_grouped_worklist(text[],text,text,text,integer,integer)
 set statement_timeout='1500ms';
alter function public.get_admin_review_grouped_summary() set statement_timeout='1500ms';
notify pgrst,'reload schema';
commit;
