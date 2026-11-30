-- Brand reviews must load the existing record through the same editor/context
-- route used by brand ownership reviews. Row visibility and decision gates stay intact.
set local lock_timeout='5s';
do $patch$
declare
 definition text:=pg_get_viewdef('public.admin_review_src_general_review'::regclass,true);
 anchor text:=$old$WHEN 'personality'::text THEN 'personalities'::text$old$;
 brand_branch text:=$new$WHEN 'marketplace_brand'::text THEN 'marketplace_brands'::text$new$;
 before_acl record;after_acl record;
 options text;
begin
 if strpos(definition,brand_branch)>0 then return;end if;
 if (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1
 then raise exception 'General review record mapping changed';end if;
 select oid,relowner,relacl,reloptions into before_acl from pg_class
 where oid='public.admin_review_src_general_review'::regclass;
 select string_agg(format('%I=%L',split_part(value,'=',1),substr(value,strpos(value,'=')+1)),',' order by ordinal)
 into options from unnest(before_acl.reloptions) with ordinality x(value,ordinal);
 execute 'create or replace view public.admin_review_src_general_review '||
  case when options is null then '' else 'with ('||options||') ' end||'as '||
  replace(definition,anchor,anchor||E'\n            '||brand_branch);
 select oid,relowner,relacl,reloptions into after_acl from pg_class
 where oid='public.admin_review_src_general_review'::regclass;
 if to_jsonb(before_acl) is distinct from to_jsonb(after_acl)
 then raise exception 'General review view security changed';end if;
end $patch$;

