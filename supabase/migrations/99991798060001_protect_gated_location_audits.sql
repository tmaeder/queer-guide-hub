-- Geocoding history needs the same privacy boundary as content revisions.
create index if not exists entity_location_audit_entity_idx
  on public.entity_location_audit(entity_table,entity_id);

create function api_private.redact_gated_location_audit()
returns trigger language plpgsql security definer set search_path='' as $$
declare gated boolean;
begin
  if new.entity_table not in ('events','venues','organizations','hotels') then return new; end if;
  execute format('select safety_gated from public.%I where id=$1',new.entity_table)
    into gated using new.entity_id;
  if gated is true or new.before_data->>'safety_gated'='true' then
    new.before_data:=api_private.redact_gated_revision_payload(new.before_data);
    new.patch:=api_private.redact_gated_revision_payload(new.patch);
  end if;
  return new;
end $$;

create function api_private.redact_gated_coordinate_fix()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from public.venues where id=new.venue_id and safety_gated) then
    new.old_lat:=null; new.old_lng:=null; new.new_lat:=null; new.new_lng:=null; new.km_before:=null;
  end if;
  return new;
end $$;

create function api_private.redact_source_location_history()
returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.safety_gated is not true then return new; end if;
  if old.safety_gated is true and (to_jsonb(new)->>'gated_location_private')
    is not distinct from (to_jsonb(old)->>'gated_location_private') then return new; end if;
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

revoke all on function api_private.redact_gated_location_audit(),
  api_private.redact_gated_coordinate_fix(),api_private.redact_source_location_history()
  from public,anon,authenticated;

create trigger redact_gated_location_audit before insert or update on public.entity_location_audit
for each row execute function api_private.redact_gated_location_audit();
create trigger redact_gated_coordinate_fix before insert or update on public.venue_coord_fixes
for each row execute function api_private.redact_gated_coordinate_fix();

create trigger redact_source_location_history after update of safety_gated,gated_location_private on public.events
for each row execute function api_private.redact_source_location_history();
create trigger redact_source_location_history after update of safety_gated,gated_location_private on public.venues
for each row execute function api_private.redact_source_location_history();
create trigger redact_source_location_history after update of safety_gated,gated_location_private on public.organizations
for each row execute function api_private.redact_source_location_history();
create trigger redact_source_location_history after update of safety_gated on public.hotels
for each row execute function api_private.redact_source_location_history();

create or replace function api_private.redact_gated_content_revision()
returns trigger
language plpgsql security definer
set search_path=''
as $$
declare
  gated boolean;
begin
  if new.source_table not in ('events','venues','organizations','hotels') then
    return new;
  end if;
  execute format('select safety_gated from public.%I where id=$1',new.source_table)
    into gated using new.source_id;
  if gated is true or new.before->>'safety_gated'='true' or new.after->>'safety_gated'='true' then
    new.before:=api_private.redact_gated_revision_payload(new.before);
    new.after:=api_private.redact_gated_revision_payload(new.after);
  end if;
  return new;
end;
$$;

