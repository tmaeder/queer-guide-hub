-- One read per completed location draft, never one identity search per nearby city.
-- The locked identity trigger remains authoritative on save.
create or replace function api_private.check_review_location_duplicate(
  p_review_id uuid, p_city_id uuid, p_address text, p_postal_code text)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare
  ctx jsonb;
  proposed public.venues;
  match_id uuid;
  match_slug text;
begin
  if auth.uid() is null or not public.has_role_jwt('admin'::public.app_role) then
    raise exception 'Admin account required' using errcode='42501';
  end if;
  ctx := api_private.get_review_venue_location_only_context(p_review_id);
  if ctx is null or not (ctx->'candidates' @> jsonb_build_array(jsonb_build_object('id',p_city_id)))
     or nullif(trim(p_address),'') is null or length(trim(p_address))>1000
     or nullif(trim(p_postal_code),'') is null or length(trim(p_postal_code))>16
     or (not (ctx->>'address_editable')::boolean and trim(p_address) is distinct from trim(ctx->>'address')) then
    raise exception 'Reload and verify the proposed location' using errcode='PT409';
  end if;
  select * into strict proposed from public.venues where id=(ctx->>'venue_id')::uuid;
  select id,name,region_name into strict proposed.city_id,proposed.city,proposed.state
    from public.cities where id=p_city_id;
  proposed.address := trim(p_address);
  proposed.postal_code := trim(p_postal_code);
  begin
    match_id := api_private.resolve_content_identity('venue',to_jsonb(proposed));
  exception when unique_violation then
    if sqlerrm <> 'Multiple identity candidates require review' then raise; end if;
    return jsonb_build_object('duplicate',true);
  end;
  if match_id is not null then
    select slug into match_slug from public.venues
    where id=match_id and review_status='approved' and duplicate_of_id is null
      and not safety_gated and not gated_location_private and category is distinct from 'cruising';
  end if;
  return jsonb_build_object('duplicate',match_id is not null,'slug',match_slug);
end;
$fn$;

create or replace function public.check_review_location_duplicate(
  p_review_id uuid, p_city_id uuid, p_address text, p_postal_code text)
returns jsonb language sql stable security invoker set search_path='' as $fn$
  select api_private.check_review_location_duplicate(p_review_id,p_city_id,p_address,p_postal_code)
$fn$;
revoke all on function api_private.check_review_location_duplicate(uuid,uuid,text,text),
  public.check_review_location_duplicate(uuid,uuid,text,text) from public,anon,service_role;
grant execute on function api_private.check_review_location_duplicate(uuid,uuid,text,text),
  public.check_review_location_duplicate(uuid,uuid,text,text) to authenticated;
notify pgrst, 'reload schema';
