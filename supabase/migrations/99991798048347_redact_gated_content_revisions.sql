-- A gated cleanup must not retain the removed location in its audit history.
create function api_private.redact_gated_revision_payload(p_value jsonb)
returns jsonb
language sql immutable strict
set search_path=''
as $$
  with cleaned as materialized (
    select api_private.strip_gated_location_metadata(p_value) as value
  )
  select (cleaned.value - array['city_raw','lat_f','lng_f']) || coalesce((
    select jsonb_object_agg(key,'null'::jsonb)
    from jsonb_each(p_value)
    where key in ('city_raw','lat_f','lng_f') or not (cleaned.value ? key)
  ),'{}'::jsonb)
  from cleaned;
$$;

create function api_private.redact_gated_content_revision()
returns trigger
language plpgsql security definer
set search_path=''
as $$
declare
  gated boolean;
begin
  if new.source_table not in ('events','venues','organizations') then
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

revoke all on function api_private.redact_gated_revision_payload(jsonb),
  api_private.redact_gated_content_revision() from public,anon,authenticated;
grant execute on function api_private.redact_gated_revision_payload(jsonb) to service_role;

create trigger redact_gated_revision_location
before insert or update of before,after on public.content_revisions
for each row execute function api_private.redact_gated_content_revision();
