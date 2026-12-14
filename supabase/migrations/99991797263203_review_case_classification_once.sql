-- Evaluate case identity and context once per source item before grouping.
set local lock_timeout='5s';
do $patch$
declare d text; a text:='with raw as materialized (%s),'; b text:='select item,min_role,public.review_case_key(item) case_key,public.review_case_family(item) family,';
begin
 d:=pg_get_functiondef('public.refresh_admin_review_worklist()'::regprocedure);
 if position(a in d)=0 or position(b in d)=0 or position('else null end context from raw' in d)=0
 then raise exception 'Review classification anchors changed';end if;
 d:=replace(d,a,a||$cte$
 classified as materialized (
  select raw.*,public.review_case_key(item) case_key,public.review_case_family(item) family from raw
 ),$cte$);
 d:=replace(d,'from raw where public.review_case_family(item)=''venue''','from classified where family=''venue''');
 d:=replace(d,b,'select item,min_role,raw.case_key,raw.family,');
 d:=replace(d,'public.review_case_family(item)=','raw.family=');
 d:=replace(d,'public.review_case_family(raw.item)=','raw.family=');
 d:=replace(d,'else null end context from raw','else null end context from classified raw');
 execute replace(d,'keyed as (','keyed as materialized (');
end $patch$;

