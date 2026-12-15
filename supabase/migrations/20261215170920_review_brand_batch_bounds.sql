-- Evaluate policy for candidate findings, rather than every catalogue brand.
set local lock_timeout='5s';
set local statement_timeout='20s';
create index review_brand_link_candidates_idx on public.entity_quality_findings(id)
 include(entity_id,state,reason_code)
 where entity_type='marketplace_brand' and dimension='linkage' and waived_at is null
  and ((state='pending' and reason_code='organization_link_pending')
   or (state='not_applicable' and reason_code='brand_has_no_link_requirement'));
do $bounded_brand_policy$
declare d text;anchor text:='and api_private.brand_link_is_optional(b.id)';
begin
 d:=regexp_replace(pg_get_functiondef('api_private.reconcile_optional_brand_links(integer,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,anchor,'')))/length(anchor)<>1
 then raise exception 'Brand recovery policy selector changed';end if;
 execute replace(d,anchor,'and api_private.brand_link_is_optional(f.entity_id)');
end $bounded_brand_policy$;
