-- RECOVERED FROM PROD BY scripts/recover-migration-drift.mjs.
--
-- Applied to prod as version 20261216115816 with no repo file — the signature of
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
-- Validate unused geography without treating its own mirror as a child.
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

  -- Legacy ISO codes and geography mirrors also carry references without FKs.
  if p_type = 'country' then
    for v_ref in
      select c.table_name,c.column_name,c.udt_name
      from information_schema.columns c join pg_tables t
        on t.schemaname=c.table_schema and t.tablename=c.table_name
      where c.table_schema='public' and (
        (c.column_name='country_id' and c.udt_name='uuid') or
        (c.column_name in ('country','country_code','country_iso2') and c.udt_name in ('text','varchar','bpchar')))
    loop
      execute format('select exists(select 1 from public.%I where %I::text=$1 %s)',v_ref.table_name,v_ref.column_name,
        case when v_ref.table_name='geo_places' then 'and not (id=$2 and place_type=''country'')' else '' end)
        into v_used using case when v_ref.udt_name='uuid' then p_id::text else v_row->>'code' end,p_id;
      if v_used then raise exception 'Cannot delete country: %.% still references it.',v_ref.table_name,v_ref.column_name using errcode='23503'; end if;
    end loop;
    if exists(select 1 from public.geo_places where parent_id=p_id and id<>p_id) then
      raise exception 'Cannot delete country: geography still contains children.' using errcode='23503';
    end if;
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

grant execute on function public.personality_fields_are_strings(jsonb) to authenticated;

-- Staff entity writes enqueue recomputation through invoker triggers. Keep queue writes staff-only.
grant insert(venue_id,reason,enqueued_at), update(reason,enqueued_at,last_error)
on public.venue_quality_recompute_queue to authenticated;
create policy "Staff enqueue venue quality" on public.venue_quality_recompute_queue for insert to authenticated
with check (api_private.has_any_role_jwt(array['admin','moderator']::public.app_role[]));
create policy "Staff refresh venue quality" on public.venue_quality_recompute_queue for update to authenticated
using (api_private.has_any_role_jwt(array['admin','moderator']::public.app_role[]))
with check (api_private.has_any_role_jwt(array['admin','moderator']::public.app_role[]));
;
