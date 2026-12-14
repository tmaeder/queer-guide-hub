set local lock_timeout='5s';
create index admin_review_independent_organization_case_idx
 on public.admin_review_cases((item->>'entity_id'))
 where active and family='business_link' and item->>'entity_table'='organizations';

-- Run expensive historical/manual checks after bounded selection. Cheap
-- structural exclusions stay in the selector; all guards run again under lock.
do $batch$
declare d text; a text:='and api_private.organization_link_is_optional(o.id)';
 b text:=$b$ loop
  -- Revalidate under both row locks$b$;
begin
 d:=pg_get_functiondef('api_private.reconcile_optional_organization_links(integer,boolean)'::regprocedure);
 if position(a in d)=0 or position(b in d)=0 then raise exception 'Organization recovery selector changed';end if;
 d:=replace(d,a,$a$and o.duplicate_of_id is null and o.linkage_disposition='pending' and o.primary_venue_id is null
   and cardinality(o.roles)>0 and o.roles <@ array['community','support','advocacy']::text[]
   and not(coalesce(f.evidence,'{}') ?| array['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution'])
   and not exists(select 1 from public.org_link_suggestions proposed where proposed.organization_id=o.id
    and coalesce(proposed.status,'pending') not in('approved','rejected'))$a$);
 d:=replace(d,'limit greatest(0,least(coalesce(p_batch,0),200))','limit greatest(0,least(coalesce(p_batch,0)*4,800))');
 execute replace(d,b,$b$ loop
  exit when n>=greatest(0,least(coalesce(p_batch,0),200));
  -- Revalidate under both row locks$b$);
end $batch$;

-- Compute the optional-link policy once per organization, preserving all native
-- quality dimensions and existing relationship precedence.
do $producer$
declare d text; a text:='from org o cross join lateral';
begin
 d:=pg_get_functiondef('public.refresh_business_brand_quality()'::regprocedure);
 if (length(d)-length(replace(d,a,'')))/length(a)<>1 or position('api_private.organization_link_is_optional(o.id)' in d)=0
 then raise exception 'Organization policy projection changed';end if;
 d:=replace(d,'api_private.organization_link_is_optional(o.id)','link_policy.link_optional');
 d:=regexp_replace(d,'with org as[[:space:]]*\(','with org as materialized (','i');
 execute replace(d,a,$a$from org o cross join lateral (
    select case when not o.has_link and o.linkage_disposition='pending' and o.primary_venue_id is null
     and cardinality(o.roles)>0 and o.roles <@ array['community','support','advocacy']::text[]
     then api_private.organization_link_is_optional(o.id) else false end link_optional offset 0
   ) link_policy cross join lateral$a$);
end $producer$;
