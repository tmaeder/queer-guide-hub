begin;
do $test$
declare
 src jsonb:='{"name":"gentleM","address":"ตำบล","start_date":"2027-09-11"}';
 audit jsonb:='{"quality_score":85,"issues":[
   {"field":"name","severity":"medium","message":"Name ''gentleM'' contains mixed case and non-standard capitalization."},
   {"field":"address","severity":"medium","message":"Address contains non-ASCII characters (Thai script)."},
   {"field":"start_date","severity":"medium","message":"Start date is in the future."},
   {"field":"start_date","severity":"medium","message":"Start and end dates are identical."},
   {"field":"website","severity":"high","message":"Invalid protocol."}
 ],"suggestions":[{"field":"name","value":"Gentlem"},{"field":"website","value":"https://example.org"}]}';
 result jsonb;
begin
 result:=api_private.cms_quality_rules(src,audit);
 assert result->'issues'=jsonb_build_array(audit#>'{issues,3}',audit#>'{issues,4}');
 assert result->'suggestions'=jsonb_build_array(audit#>'{suggestions,1}');
 assert result->>'quality_score'='85';
 assert api_private.cms_quality_rules(src,result)=result;
 audit:=jsonb_set(audit,'{issues,0,severity}','"high"');
 assert api_private.cms_quality_rules(src,audit)#>>'{issues,0,severity}'='high';
 assert not has_table_privilege('anon','public.cms_quality_inbox','select');
 assert not has_function_privilege('anon','api_private.cms_quality_case_links()','execute');
 assert not has_column_privilege('authenticated','public.cms_quality','source','select');
end $test$;
rollback;
