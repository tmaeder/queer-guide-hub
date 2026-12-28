begin;
do $tests$
declare
  p jsonb; q jsonb;
begin
  perform set_config('request.jwt.claims','{"user_role":"user","sub":"00000000-0000-4000-8000-000000000000"}',true);
  begin
    perform public.review_workspace(null,null,'human','priority',1,10,'record',null,null);
    raise exception 'Expected staff only';
  exception when insufficient_privilege then null;
  end;
  perform set_config('request.jwt.claims','{"user_role":"admin","sub":"00000000-0000-4000-8000-000000000000"}',true);
  p:=public.review_workspace(null,null,'human','priority',1,10,'record',null,null);
  q:=public.review_workspace(null,null,'human','priority',2,10,'record',null,null);
  if exists(select from jsonb_array_elements(p->'items') a join jsonb_array_elements(q->'items') b
    on a->>'record_key'=b->>'record_key') then raise exception 'Record split across pages'; end if;
  if p->>'total'<>q->>'total' or not (p->>'workspace')::boolean then raise exception 'Bad pagination'; end if;
  p:=public.review_workspace(null,null,'human','age',1,50,'city','venues',null);
  if exists(select from jsonb_array_elements(p->'items') a where a->>'record_key' not like 'venues:%' or a->>'bucket' is null) then raise exception 'City filter failed'; end if;
  p:=public.review_workspace(null,null,'human','age',1,50,'issue',null,'no-such-issue-12345');
  if p->>'total'<>'0' then raise exception 'Issue filter failed'; end if;
  if jsonb_array_length(public.review_resolutions(1)->'rows')>30 then raise exception 'Log page too large'; end if;
end
$tests$;
rollback;
