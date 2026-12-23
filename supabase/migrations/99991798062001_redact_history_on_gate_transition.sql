-- Existing gated history is repaired through the reviewed bulk operation.
create or replace function api_private.redact_source_location_history()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.safety_gated is not true or old.safety_gated is true then return new; end if;
  update public.content_revisions set
    before=api_private.redact_gated_revision_payload(before),
    after=api_private.redact_gated_revision_payload(after)
  where source_table=tg_table_name and source_id=new.id
    and (before is distinct from api_private.redact_gated_revision_payload(before)
      or after is distinct from api_private.redact_gated_revision_payload(after));
  update public.entity_location_audit set
    before_data=api_private.redact_gated_revision_payload(before_data),
    patch=api_private.redact_gated_revision_payload(patch)
  where entity_table=tg_table_name and entity_id=new.id
    and (before_data is distinct from api_private.redact_gated_revision_payload(before_data)
      or patch is distinct from api_private.redact_gated_revision_payload(patch));
  if tg_table_name='venues' then
    update public.venue_coord_fixes set old_lat=null,old_lng=null,new_lat=null,new_lng=null,km_before=null
    where venue_id=new.id and coalesce(old_lat,old_lng,new_lat,new_lng,km_before) is not null;
  end if;
  return new;
end $$;
