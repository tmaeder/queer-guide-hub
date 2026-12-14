-- Stream before/after snapshots from UPDATE RETURNING. Joining two materialized
-- case sets multiplied work when JSON guard estimates predicted only one row.
set local lock_timeout='5s';
do $patch$
declare d text;
 a text:='returning c.id,to_jsonb(c) next_value';
 b text:=$b$select 'review_case',old.id,'completed_source_case_reconciled:v1',to_jsonb(old),closed.next_value
    from withdrawn old join closed using(id)$b$;
begin
 d:=pg_get_functiondef('api_private.reconcile_completed_record_cases(integer,boolean)'::regprocedure);
 if position(a in d)=0 or position(b in d)=0 then raise exception 'Source case audit contract changed';end if;
 execute replace(replace(d,a,'returning c.id,to_jsonb(old) previous_value,to_jsonb(c) next_value'),b,
  $b$select 'review_case',id,'completed_source_case_reconciled:v1',previous_value,next_value from closed$b$);
end $patch$;
