-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261216115424 with no repo file — the signature of
-- MCP `apply_migration`, which stamps a version and commits nothing. An applied
-- version with no file fails migration-versions on every PR in the repo and
-- makes `db push` refuse to run.
--
-- Reconstructed from `schema_migrations.statements`, which holds the PARSED
-- statements: trailing semicolons are stripped (re-added here) and any original
-- comment header is NOT recorded, so the reasoning that accompanied this
-- migration is lost. Verified by md5 against a server-computed digest.
--
-- Never re-run: `db push` matches on version and skips an applied one. The file
-- exists so history is complete and a rebuild from zero works.
-- Shared usage guard also runs inside direct taxonomy DELETE triggers.
create or replace function api_private.assert_content_delete_unused(p_type text,v_table text,v_row jsonb)
returns void language plpgsql security definer set search_path='public','pg_temp' as $guard$
declare v_ref record; v_used boolean; v_value text; v_is_array boolean; p_id uuid := (v_row->>'id')::uuid;
begin
  perform public.assert_admin_or_internal();
  -- Refuse cascades and SET NULL too: a row snapshot cannot recover dependants.
  if v_table <> all(array['venues','events','cities','personalities','marketplace_listings','hotels','organizations','news_articles','milestones','guides','queer_villages','community_groups']) then
  for v_ref in
    select ns.nspname, cl.relname,
      string_agg(format('%I::text = ($1->>%L)',a.attname,target.attname),' and ') as predicate
    from pg_constraint c
    join pg_class cl on cl.oid = c.conrelid
    join pg_namespace ns on ns.oid = cl.relnamespace
    cross join lateral unnest(c.conkey, c.confkey) as keys(source_key, target_key)
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = keys.source_key
    join pg_attribute target on target.attrelid = c.confrelid and target.attnum = keys.target_key
    where c.contype = 'f' and c.confrelid = to_regclass(format('public.%I', v_table))
      and not (p_type = 'landmark' and cl.relname = 'geo_landmark_profiles')
    group by c.oid,ns.nspname,cl.relname
  loop
    execute format('select exists(select 1 from %I.%I where %s)',
      v_ref.nspname, v_ref.relname, v_ref.predicate)
      into v_used using v_row;
    if v_used then
      raise exception 'Cannot delete: %.% still references this record. Reassign or remove dependencies first.',
        v_ref.relname, v_ref.predicate using errcode = '23503';
    end if;
  end loop;

  end if;

  -- Legacy geography uses country_id without an FK. Never leave safety gates dangling.
  if p_type = 'country' then
    for v_ref in
      select c.table_name, c.column_name
      from information_schema.columns c join pg_tables t
        on t.schemaname=c.table_schema and t.tablename=c.table_name
      where c.table_schema='public' and c.column_name='country_id' and c.udt_name='uuid'
    loop
      execute format('select exists(select 1 from public.%I where %I=$1)', v_ref.table_name, v_ref.column_name)
        into v_used using p_id;
      if v_used then raise exception 'Cannot delete country: % still references it.', v_ref.table_name using errcode='23503'; end if;
    end loop;
  end if;

  -- Check the editor's actual string/array references, not unrelated columns.
  for v_ref in select r.* from jsonb_to_recordset('[{"source":"competitions","column":"category","table":"taxonomy_terms","value":"value","filters":{"taxonomy":"competition_category"}},{"source":"events","column":"event_type","table":"event_types","value":"slug","filters":{}},{"source":"events","column":"accessibility_attributes","table":"amenities","value":"slug","filters":{"kind":"accessibility"}},{"source":"events","column":"target_groups","table":"target_groups","value":"slug","filters":{}},{"source":"personalities","column":"cause_of_death","table":"taxonomy_terms","value":"value","filters":{"taxonomy":"personality_cause_of_death"}},{"source":"news_articles","column":"category_canonical","table":"news_categories","value":"slug","filters":{}},{"source":"unified_tags","column":"category","table":"tag_categories","value":"slug","filters":{}},{"source":"marketplace_listings","column":"subcategory_group","table":"taxonomy_terms","value":"value","filters":{"taxonomy":"marketplace_browse"}},{"source":"marketplace_listings","column":"subcategory_fine","table":"taxonomy_terms","value":"value","filters":{"taxonomy":"marketplace_browse"}},{"source":"hotels","column":"hotel_type","table":"taxonomy_terms","value":"value","filters":{"taxonomy":"hotel_type"}},{"source":"milestones","column":"category","table":"taxonomy_terms","value":"value","filters":{"taxonomy":"milestone_category"}},{"source":"organizations","column":"roles","table":"taxonomy_terms","value":"value","filters":{"taxonomy":"organization_role"}},{"source":"organizations","column":"target_groups","table":"target_groups","value":"slug","filters":{}},{"source":"venues","column":"category","table":"taxonomy_terms","value":"value","filters":{"taxonomy":"venue_category"}},{"source":"venues","column":"accommodation_type","table":"taxonomy_terms","value":"value","filters":{"taxonomy":"hotel_type"}},{"source":"venues","column":"amenities","table":"amenities","value":"slug","filters":{}},{"source":"venues","column":"services","table":"venue_services","value":"slug","filters":{}},{"source":"venues","column":"accessibility_attributes","table":"amenities","value":"slug","filters":{"kind":"accessibility"}},{"source":"venues","column":"target_groups","table":"target_groups","value":"slug","filters":{}},{"source":"venue_services","column":"category","table":"taxonomy_terms","value":"value","filters":{"taxonomy":"service_category"}},{"source":"event_amenities","column":"category","table":"taxonomy_terms","value":"value","filters":{"taxonomy":"service_category"}},{"source":"event_services","column":"category","table":"taxonomy_terms","value":"value","filters":{"taxonomy":"service_category"}},{"source":"accessibility_attributes","column":"category","table":"taxonomy_terms","value":"value","filters":{"taxonomy":"accessibility_category"}},{"source":"personalities","column":"professions","table":"professions","value":"slug","filters":{}},{"source":"events","column":"event_amenities","table":"event_amenities","value":"slug","filters":{}},{"source":"events","column":"services","table":"event_services","value":"slug","filters":{}}]'::jsonb)
    as r(source text, "column" text, "table" text, value text, filters jsonb)
    where r."table"=v_table and v_row @> r.filters
  loop
    v_value := v_row->>v_ref.value;
    if v_value is null then continue; end if;
    select t.typcategory='A' into v_is_array
      from pg_attribute a join pg_type t on t.oid=a.atttypid
      where a.attrelid=to_regclass(format('public.%I',v_ref.source))
        and a.attname=v_ref."column" and not a.attisdropped;
    if not found then continue; end if;
    execute format('select exists(select 1 from public.%I where %s)',v_ref.source,
      case when v_is_array then format('$1=any(%I::text[])',v_ref."column")
      else format('%I::text=$1',v_ref."column") end)
      into v_used using v_value;
    if v_used then raise exception 'Cannot delete: %.% still uses this value. Reassign usage or deactivate it.',
      v_ref.source,v_ref."column" using errcode='23503'; end if;
  end loop;

end $guard$;
revoke all on function api_private.assert_content_delete_unused(text,text,jsonb) from public,anon;
grant execute on function api_private.assert_content_delete_unused(text,text,jsonb) to authenticated,service_role;

-- Bound usage checks to actual relationships; keep both landmark rows inside expiring snapshot.
-- All registry types share audited deletion. Used records refuse; snapshots stay restorable.
create or replace function api_private.delete_entity(
  p_type   text,
  p_id     uuid,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_actor  uuid := auth.uid();
  v_table  text;
  v_row    jsonb;
  v_n      int;
  v_ref record;
  v_used boolean;
  v_profile jsonb;
  v_value text;
  v_is_array boolean;
begin
  perform public.assert_admin_or_internal();
  if p_id is null then
    raise exception 'p_id is required' using errcode = '22023';
  end if;

  if p_type = 'tag' then
    return public.admin_delete_tag(p_id, p_reason);
  end if;
  if p_type = 'user' then
    raise exception 'use admin_delete_user() for accounts' using errcode = '22023';
  end if;

  v_table := case p_type
    when 'venue' then 'venues'
    when 'event' then 'events'
    when 'city' then 'cities'
    when 'personality' then 'personalities'
    when 'marketplace' then 'marketplace_listings'
    when 'hotel' then 'hotels'
    when 'organization' then 'organizations'
    when 'news' then 'news_articles'
    when 'milestone' then 'milestones'
    when 'guide' then 'guides'
    when 'queer_village' then 'queer_villages'
    when 'group' then 'community_groups'
    when 'accessibility_attributes' then 'accessibility_attributes'
    when 'marketplace_brands' then 'marketplace_brands'
    when 'competition_editions' then 'competition_editions'
    when 'competition_entrants' then 'competition_entrants'
    when 'competition_episodes' then 'competition_episodes'
    when 'competition_episode_results' then 'competition_episode_results'
    when 'competitions' then 'competitions'
    when 'taxonomy_terms' then 'taxonomy_terms'
    when 'cultural_assignments' then 'cultural_assignments'
    when 'cultural_claims' then 'cultural_claims'
    when 'cultural_nodes' then 'cultural_nodes'
    when 'cultural_edges' then 'cultural_edges'
    when 'cultural_sources' then 'cultural_sources'
    when 'cultural_variants' then 'cultural_variants'
    when 'event_amenities' then 'event_amenities'
    when 'event_categories' then 'event_categories'
    when 'event_services' then 'event_services'
    when 'event_types' then 'event_types'
    when 'kink_categories' then 'kink_categories'
    when 'kink_items' then 'kink_items'
    when 'marketplace_categories' then 'marketplace_categories'
    when 'news_categories' then 'news_categories'
    when 'cms_pages' then 'cms_pages'
    when 'amenities' then 'amenities'
    when 'professions' then 'professions'
    when 'news_sources' then 'news_sources'
    when 'redirects' then 'redirects'
    when 'tag_categories' then 'tag_categories'
    when 'target_groups' then 'target_groups'
    when 'venue_services' then 'venue_services'
    when 'feedback' then 'community_submissions'
    when 'country' then 'countries'
    when 'landmark' then 'geo_places'
    else null
  end;

  if v_table is null then
    raise exception 'unsupported_type: %', p_type using errcode = '22023';
  end if;

  execute format('select to_jsonb(t) from public.%I t where t.id = $1 for update', v_table)
    into v_row using p_id;
  if v_row is null then
    raise exception 'no % with id %', p_type, p_id using errcode = 'P0002';
  end if;

  if p_type = 'landmark' then
    if v_row->>'place_type' <> 'landmark' then
      raise exception 'not a landmark' using errcode = '22023';
    end if;
    select to_jsonb(p) into v_profile from public.geo_landmark_profiles p where place_id = p_id for update;
    if v_profile is null then raise exception 'landmark profile missing'; end if;
  end if;

  perform api_private.assert_content_delete_unused(p_type,v_table,v_row);

  -- Audit BEFORE the delete. If the delete then fails on a foreign key the
  -- transaction rolls the audit row back with it, so the log cannot claim a
  -- deletion that did not happen — and if it succeeds, the snapshot is
  -- guaranteed to exist rather than depending on a second statement.
  insert into public.admin_lifecycle_audit (entity_type, entity_id, action, actor, reason, row_snapshot, details)
  values (p_type, p_id, 'delete', v_actor, p_reason,
          case when p_type='landmark' then jsonb_build_object('geo_places',v_row,'geo_landmark_profiles',v_profile) else v_row end,
          jsonb_build_object('table', v_table));

  execute format('delete from public.%I where id = $1', v_table) using p_id;
  get diagnostics v_n = row_count;

  return jsonb_build_object('deleted', v_n > 0, 'type', p_type, 'id', p_id);
end; $function$;


create or replace function api_private.restore_deleted_entity(p_audit_id bigint)
returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_actor uuid := auth.uid();
  v_audit public.admin_lifecycle_audit%rowtype;
  v_table text;
  v_n     int;
  v_columns text;
begin
  perform public.assert_admin_or_internal();

  select * into v_audit from public.admin_lifecycle_audit where id = p_audit_id for update;
  if not found then
    raise exception 'no audit row %', p_audit_id using errcode = 'P0002';
  end if;
  if v_audit.action <> 'delete' then
    raise exception 'audit row % is a %, not a delete', p_audit_id, v_audit.action using errcode = '22023';
  end if;
  if v_audit.restored_at is not null then
    raise exception 'audit row % was already restored at %', p_audit_id, v_audit.restored_at using errcode = '22023';
  end if;
  if v_audit.row_snapshot is null then
    raise exception 'audit row % has no snapshot — user deletions deliberately keep none', p_audit_id
      using errcode = '22023';
  end if;

  v_table := v_audit.details->>'table';
  if v_audit.entity_type='tag' then
    insert into public.unified_tags select * from jsonb_populate_record(null::public.unified_tags,v_audit.row_snapshot->'unified_tags');
    insert into public.tag_aliases select * from jsonb_populate_recordset(null::public.tag_aliases,v_audit.row_snapshot->'aliases');
    insert into public.tag_category_assignments select * from jsonb_populate_recordset(null::public.tag_category_assignments,v_audit.row_snapshot->'category_assignments');
    v_table := 'unified_tags';
    v_n := 1;
  else
    if v_table is null then raise exception 'audit row % does not name its table',p_audit_id; end if;
    -- Generated columns must be recomputed, not explicitly inserted.
    select string_agg(quote_ident(attname),', ' order by attnum) into v_columns
      from pg_attribute where attrelid=to_regclass(format('public.%I',v_table))
        and attnum>0 and not attisdropped and attgenerated='';
    execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I,$1)',
      v_table,v_columns,v_columns,v_table) using case when v_audit.entity_type='landmark' then v_audit.row_snapshot->'geo_places' else v_audit.row_snapshot end;
    get diagnostics v_n = row_count;
    if v_audit.entity_type='landmark' then
      insert into public.geo_landmark_profiles select * from jsonb_populate_record(
        null::public.geo_landmark_profiles,v_audit.row_snapshot->'geo_landmark_profiles');
    end if;
  end if;

  update public.admin_lifecycle_audit set restored_at = now() where id = p_audit_id;

  insert into public.admin_lifecycle_audit (entity_type, entity_id, action, actor, reason, details)
  values (v_audit.entity_type, v_audit.entity_id, 'restore', v_actor,
          format('restored from audit #%s', p_audit_id),
          jsonb_build_object('rows', v_n, 'table', v_table));

  return jsonb_build_object('restored', v_n > 0, 'type', v_audit.entity_type, 'id', v_audit.entity_id);
end; $function$;


revoke all on function api_private.delete_entity(text,uuid,text) from public,anon;
revoke all on function api_private.restore_deleted_entity(bigint) from public,anon;
grant execute on function api_private.delete_entity(text,uuid,text) to authenticated,service_role;
grant execute on function api_private.restore_deleted_entity(bigint) to authenticated,service_role;

-- Preserve authorization, intimate eligibility, immutable keys and cycle guards.
do $migration$
declare definition text;
begin
  select pg_get_functiondef('public.guard_managed_taxonomy()'::regprocedure) into definition;
  if position('Deactivate this term instead of deleting it; existing references must be preserved.' in definition)=0 then
    raise exception 'unexpected managed taxonomy guard definition';
  end if;
  definition:=replace(definition,
    'raise exception ''Deactivate this term instead of deleting it; existing references must be preserved.'' using errcode=''23514'';',
    'perform api_private.assert_content_delete_unused(TG_TABLE_NAME,TG_TABLE_NAME,to_jsonb(old)); return old;');
  execute definition;
end $migration$;

create policy "Staff create countries" on public.countries for insert to authenticated
with check (api_private.has_any_role_jwt(array['admin','moderator']::public.app_role[]));
create policy "Staff update countries" on public.countries for update to authenticated
using (api_private.has_any_role_jwt(array['admin','moderator']::public.app_role[]))
with check (api_private.has_any_role_jwt(array['admin','moderator']::public.app_role[]));
create policy "Staff update groups" on public.community_groups for update to authenticated
using (api_private.has_any_role_jwt(array['admin','moderator']::public.app_role[]))
with check (api_private.has_any_role_jwt(array['admin','moderator']::public.app_role[]));

-- CHECK constraints and classification triggers execute these pure validators as caller.
grant execute on function public.milestone_sources_valid(jsonb) to authenticated;
grant execute on function public.marketplace_resolve_taxonomy_group(text,text,text,jsonb) to authenticated;
;
