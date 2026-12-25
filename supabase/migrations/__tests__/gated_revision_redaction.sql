-- Run on a disposable database after the migration. This transaction rolls back its fixtures.
begin;
do $test$
declare
  source uuid:='00000000-0000-4000-8000-000000000101';
  history uuid;
  old_data jsonb;
  new_data jsonb;
  wide_data jsonb;
begin
  insert into public.content_revisions
    (source_table,source_id,op,before,after,changed_fields,actor_kind)
  values
    ('venues',source,'U',
     '{"safety_gated":true,"address":"private address","latitude":12.3,"longitude":45.6,"lat_f":12.3,"lng_f":45.6,
       "city_raw":"private imported location","name":"Kept name",
       "enrichment_status":{"location":{"street":"private street"},"note":"keep"}}',
     '{"address":null,"latitude":11.1,"longitude":44.4,"gated_location_private":true}',
     array['address','latitude','longitude','gated_location_private'],'system')
  returning id into history;
  select before,after into old_data,new_data from public.content_revisions where id=history;
  if old_data->'address' is distinct from 'null'::jsonb or old_data->'latitude' is distinct from 'null'::jsonb
    or old_data->'longitude' is distinct from 'null'::jsonb or old_data->'city_raw' is distinct from 'null'::jsonb
    or old_data->'lat_f' is distinct from 'null'::jsonb or old_data->'lng_f' is distinct from 'null'::jsonb
    or old_data->>'name' is distinct from 'Kept name' or old_data#>>'{enrichment_status,note}' is distinct from 'keep'
    or old_data#>'{enrichment_status,location}' is not null
    or new_data->'latitude' is distinct from 'null'::jsonb or new_data->'longitude' is distinct from 'null'::jsonb then
    raise exception 'Gated history retained location details or lost unrelated data';
  end if;

  -- A later repair of an old audit row has the same protection.
  update public.content_revisions set before=before||'{"address":"reintroduced","city_raw":"private"}'
    where id=history;
  select before into old_data from public.content_revisions where id=history;
  if old_data->'address' is distinct from 'null'::jsonb or old_data->'city_raw' is distinct from 'null'::jsonb then
    raise exception 'Updating history bypassed redaction';
  end if;

  insert into public.content_revisions
    (source_table,source_id,op,before,after,changed_fields,actor_kind)
  values
    ('organizations',source,'U','{"address":"public address"}','{"address":"public edit"}',
      array['address'],'system')
  returning id into history;
  select before,after into old_data,new_data from public.content_revisions where id=history;
  if old_data->>'address' is distinct from 'public address' or new_data->>'address' is distinct from 'public edit' then
    raise exception 'Ungated history was redacted';
  end if;
  select jsonb_object_agg('key_'||i,i)||'{"address":"private","city_raw":"private","lat_f":12.3}'
    into wide_data from generate_series(1,1000) i;
  old_data:=api_private.redact_gated_revision_payload(wide_data);
  if old_data->'address' is distinct from 'null'::jsonb
    or old_data->'city_raw' is distinct from 'null'::jsonb
    or old_data->'lat_f' is distinct from 'null'::jsonb
    or old_data->'key_1000' is distinct from '1000'::jsonb
    or api_private.redact_gated_revision_payload(old_data) is distinct from old_data then
    raise exception 'Wide audit redaction lost unrelated data or was not idempotent';
  end if;
end;
$test$;
rollback;
