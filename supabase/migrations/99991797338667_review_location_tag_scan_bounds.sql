-- Select matching relationships with indexed scalar joins. Serialize and lock
-- only the bounded batch, retaining the full apply-time invariant checks.
set local lock_timeout='5s';
do $bounds$
declare d text;
 old_join text:=$old$and t.publication_role='entity_redirect' and t.canonical_entity_type in('city','country')$old$;
 old_check text:='and api_private.redundant_location_tag(s.entity_type,s.entity_id,s.suggested_tag_name) is not null';
begin
 d:=regexp_replace(pg_get_functiondef('api_private.reconcile_redundant_location_tags(integer,boolean)'::regprocedure),'--[^'||chr(10)||']*','','g');
 if (length(d)-length(replace(d,old_join,'')))/length(old_join)<>1
  or (length(d)-length(replace(d,old_check,'')))/length(old_check)<>1
  or strpos(d,'proof:=api_private.redundant_location_tag(r.entity_type,r.entity_id,r.suggested_tag_name,true)')=0
 then raise exception 'Location proposal selector or locked validation changed';end if;
 d:=replace(d,old_join,$new$and t.publication_role='entity_redirect' and t.canonical_entity_type in('city','country')
   and t.merged_into_id is null and t.publication_role_reviewed_at is not null
   and t.canonical_entity_reviewed_at is not null and not t.restoration_review_required
  join lateral (
   select e.city_id,e.country_id from public.venues e
    where s.entity_type='venue' and e.id=s.entity_id and e.duplicate_of_id is null
   union all select e.city_id,e.country_id from public.events e
    where s.entity_type='event' and e.id=s.entity_id and e.duplicate_of_id is null
   union all select e.city_id,e.country_id from public.organizations e
    where s.entity_type='organization' and e.id=s.entity_id and e.duplicate_of_id is null
  ) location on t.canonical_entity_id=case t.canonical_entity_type when 'city' then location.city_id else location.country_id end
  join lateral (
   select e.id from public.cities e where t.canonical_entity_type='city' and e.id=t.canonical_entity_id
    and e.duplicate_of_id is null and coalesce(e.shell_status,'real')='real'
   union all select e.id from public.countries e where t.canonical_entity_type='country' and e.id=t.canonical_entity_id
    and e.duplicate_of_id is null and coalesce(e.shell_status,'real')='real'
  ) target on true$new$);
 execute replace(d,old_check,'');
end $bounds$;
