-- Exact-name and researched candidates need the same publication guards as
-- discovered candidates. Revalidate under the existing target-row lock too.
set local lock_timeout='5s';
do $venue_visibility$
declare d text;
 context_anchor text:=$a$and v.duplicate_of_id is null and v.closed_at is null
 and (lower(btrim(v.name))$a$;
 apply_anchor text:=$a$if not api_private.jev_venue_automation_allowed(e) then raise exception 'protected_venue_link';end if;$a$;
begin
 d:=regexp_replace(pg_get_functiondef('api_private.jev_context(uuid,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,context_anchor,'')))/length(context_anchor)<>1
 then raise exception 'Venue candidate visibility contract changed';end if;
 execute replace(d,context_anchor,$a$and v.duplicate_of_id is null and v.closed_at is null
 and v.review_status='approved' and v.seo_indexable and coalesce(v.closure_status,'open')='open'
 and not coalesce(v.safety_gated,false)
 and (lower(btrim(v.name))$a$);
 d:=regexp_replace(pg_get_functiondef('api_private.jev_apply(public.admin_review_cases,jsonb,jsonb,text)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,apply_anchor,'')))/length(apply_anchor)<>1
 then raise exception 'Venue apply visibility contract changed: % guards; branch: %',
  (length(d)-length(replace(d,apply_anchor,'')))/length(apply_anchor),
  substring(d from greatest(position('c.family=''venue''' in d),1) for 1800);end if;
 execute replace(d,apply_anchor,apply_anchor||$a$
 if not exists(select 1 from public.venues target where target.id=(k#>>'{payload,venue_id}')::uuid
  and target.duplicate_of_id is null and target.closed_at is null and target.review_status='approved'
  and target.seo_indexable and coalesce(target.closure_status,'open')='open' and not coalesce(target.safety_gated,false))
 then raise exception 'canonical_venue_unavailable';end if;$a$);
end $venue_visibility$;

