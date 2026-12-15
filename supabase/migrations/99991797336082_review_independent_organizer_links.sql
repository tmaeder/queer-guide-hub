-- Owner policy: organizer role alone implies no venue/commerce relationship.
-- Keep explicit business roles, relationship proposals and human holds enforced.
set local lock_timeout='5s';
do $policy$
declare signature text;definition text;
 previous_roles text:=$old$o.roles <@ array['community','support','advocacy']::text[]$old$;
 next_roles text:=$new$o.roles <@ array['community','support','advocacy','organizer']::text[]$new$;
begin
 foreach signature in array array[
  'api_private.organization_link_is_optional(uuid)',
  'api_private.reconcile_optional_organization_links(integer,boolean)',
  'public.refresh_business_brand_quality()'
 ] loop
  definition:=pg_get_functiondef(signature::regprocedure);
  if (length(definition)-length(replace(definition,previous_roles,'')))/length(previous_roles)<>1
  then raise exception 'Independent organization role contract changed: %',signature;end if;
  definition:=replace(definition,previous_roles,next_roles);
  if signature='api_private.reconcile_optional_organization_links(integer,boolean)' then
   if (length(definition)-length(replace(definition,'independent_organization:v1','')))/length('independent_organization:v1')<>1
   then raise exception 'Independent organization audit contract changed';end if;
   definition:=replace(definition,'independent_organization:v1','independent_organization:v2');
  end if;
  execute definition;
 end loop;
end $policy$;


