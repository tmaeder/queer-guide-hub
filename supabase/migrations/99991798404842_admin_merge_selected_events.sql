-- Merge events selected in the CMS list, without a review-queue entry.
--
-- The review queue already merges one suggested pair with a field preview. An
-- editor who finds duplicates in the event list had no way to merge them.
--
-- admin_event_merge_preview   what a merge would do: field values of every
--   record and the automatic result, the import sources that move, the
--   addresses that redirect, and what speaks against it.
-- admin_merge_events          merges up to five records into one through
--   _event_merge_core, in one transaction. Field choices apply after the last
--   merge and are recorded in its audit row, so an undo restores them.
-- admin_undo_event_merges     reverses such a run, last merge first.
--
-- Warnings must be confirmed by code. Different start times are one of them:
-- merging the dates of a series removes them from the site.
-- Blockers cannot be confirmed: a programme and its own part, records in
-- different countries, or a public and a non-public record (gap filling would
-- copy private details to a public page).

create or replace function api_private.assert_merge_admin()
returns void language plpgsql stable security definer set search_path to '' as $function$
begin
  if nullif(current_setting('request.jwt.claims', true), '') is null then return; end if;
  if not exists (select 1 from public.user_roles where user_id = auth.uid() and role = 'admin') then
    raise exception 'admin only' using errcode = '42501';
  end if;
end;
$function$;
revoke all on function api_private.assert_merge_admin() from public, anon, authenticated;

create or replace function public.admin_event_merge_preview(p_keep_id uuid, p_drop_ids uuid[])
returns jsonb language plpgsql stable security definer set search_path to '' as $function$
declare
  ids uuid[] := array[p_keep_id] || p_drop_ids;
  fields text[] := api_private.dedup_review_merge_keys('event');
  has_pair boolean := fields @> array['latitude', 'longitude'];
  keep_row jsonb;
  merged jsonb;
  row_data jsonb;
  item record;
  picked jsonb;
  records jsonb := '[]';
  automatic jsonb;
  fingerprint text := '';
  blockers jsonb := '[]';
  warnings jsonb := '[]';
begin
  perform api_private.assert_merge_admin();
  if p_keep_id is null or coalesce(cardinality(p_drop_ids), 0) not between 1 and 5
     or array_position(p_drop_ids, null) is not null
     or (select count(distinct x) from unnest(ids) x) <> cardinality(ids) then
    raise exception 'choose one event to keep and one to five others' using errcode = '22023';
  end if;

  for item in select x.id, x.position, to_jsonb(e) as data
    from unnest(ids) with ordinality x(id, position) left join public.events e on e.id = x.id order by x.position
  loop
    row_data := item.data;
    if row_data is null or row_data->>'duplicate_of_id' is not null then
      raise exception 'event % is no longer available for merging', item.id using errcode = 'PT409';
    end if;
    fingerprint := fingerprint || row_data::text;
    if item.position = 1 then
      keep_row := row_data;
      merged := row_data;
    else
      merged := merged || public.merge_gap_patch('event', merged, row_data);
      if row_data->>'parent_event_id' = p_keep_id::text or keep_row->>'parent_event_id' = item.id::text then
        blockers := blockers || jsonb_build_object('code', 'programme', 'event_id', item.id);
      end if;
      if (row_data->>'is_public')::boolean is distinct from (keep_row->>'is_public')::boolean then
        blockers := blockers || jsonb_build_object('code', 'visibility', 'event_id', item.id);
      end if;
      if exists (select 1 from public.countries a, public.countries b
          where a.id = (keep_row->>'country_id')::uuid and b.id = (row_data->>'country_id')::uuid
            and not public.geo_countries_equivalent(a.code, b.code)) then
        blockers := blockers || jsonb_build_object('code', 'country', 'event_id', item.id);
      end if;
      if (row_data->>'start_date')::timestamptz is distinct from (keep_row->>'start_date')::timestamptz then
        warnings := warnings || jsonb_build_object('code', 'start', 'event_id', item.id);
      end if;
      if row_data->>'city_id' <> keep_row->>'city_id' then
        warnings := warnings || jsonb_build_object('code', 'city', 'event_id', item.id);
      end if;
      if row_data->>'venue_id' <> keep_row->>'venue_id' then
        warnings := warnings || jsonb_build_object('code', 'venue', 'event_id', item.id);
      end if;
      if exists (select 1 from public.dedup_review_queue q where q.entity_type = 'event' and q.status = 'rejected'
          and q.decision_kind = 'human_distinct'
          and ((q.keep_id = p_keep_id and q.drop_id = item.id) or (q.keep_id = item.id and q.drop_id = p_keep_id))) then
        warnings := warnings || jsonb_build_object('code', 'decided_distinct', 'event_id', item.id);
      end if;
    end if;

    select coalesce(jsonb_object_agg(key, value), '{}') into picked from jsonb_each(row_data) where key = any (fields);
    if has_pair then
      picked := (picked - 'latitude' - 'longitude') || jsonb_build_object('coordinates',
        jsonb_build_object('latitude', row_data->'latitude', 'longitude', row_data->'longitude'));
    end if;
    records := records || jsonb_build_object(
      'id', item.id, 'title', row_data->'title', 'slug', row_data->'slug', 'status', row_data->'status',
      'start_date', row_data->'start_date', 'timezone', row_data->'timezone', 'city', row_data->'city',
      'venue_name', row_data->'venue_name', 'created_at', row_data->'created_at',
      'series', row_data->>'series_key' is not null,
      'values', picked,
      'sources', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'source', s.source_slug, 'url', s.source_url)
          order by s.is_primary desc, s.source_slug, s.id), '[]') from public.event_sources s where s.event_id = item.id),
      'redirects', (select coalesce(jsonb_agg(r.old_slug order by r.old_slug), '[]')
        from public.event_slug_redirects r where r.event_id = item.id),
      'moves', jsonb_build_object(
        'attendees', (select count(*) from public.event_attendees a where a.event_id = item.id),
        'trip_places', (select count(*) from public.trip_places t where t.event_id = item.id),
        'guide_picks', (select count(*) from public.guide_picks g where g.entity_type = 'event' and g.entity_id = item.id),
        'programme_children', (select count(*) from public.events c
          where c.parent_event_id = item.id and c.duplicate_of_id is null)),
      'stays', jsonb_build_object(
        'favorites', (select count(*) from public.event_favorites f where f.event_id = item.id)));
  end loop;

  select coalesce(jsonb_object_agg(key, value), '{}') into automatic from jsonb_each(merged) where key = any (fields);
  if has_pair then
    automatic := (automatic - 'latitude' - 'longitude') || jsonb_build_object('coordinates',
      jsonb_build_object('latitude', merged->'latitude', 'longitude', merged->'longitude'));
  end if;
  return jsonb_build_object('keep_id', p_keep_id, 'drop_ids', to_jsonb(p_drop_ids), 'revision', md5(fingerprint),
    'records', records, 'automatic', automatic, 'blockers', blockers, 'warnings', warnings);
end;
$function$;

create or replace function public.admin_merge_events(
  p_keep_id uuid, p_drop_ids uuid[], p_revision text, p_choices jsonb default '{}', p_confirmed text[] default '{}')
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  preview jsonb;
  field text;
  source_id text;
  picked jsonb;
  patch jsonb := '{}';
  before_last jsonb;
  v_drop uuid;
  audit uuid;
  audits uuid[] := '{}';
  missing text;
begin
  perform api_private.assert_merge_admin();
  perform 1 from public.events where id = p_keep_id or id = any (p_drop_ids) order by id for update;
  preview := public.admin_event_merge_preview(p_keep_id, p_drop_ids);
  if preview->>'revision' is distinct from p_revision then
    raise exception 'events changed; check the preview again' using errcode = 'PT409';
  end if;
  if preview->'blockers' <> '[]' then
    raise exception 'these events cannot be merged: %', preview#>>'{blockers,0,code}' using errcode = '22023';
  end if;
  select string_agg(distinct w->>'code', ', ') into missing from jsonb_array_elements(preview->'warnings') w
  where not coalesce(w->>'code' = any (p_confirmed), false);
  if missing is not null then
    raise exception 'confirm first: %', missing using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_choices, '{}')) <> 'object' then
    raise exception 'expected field choices' using errcode = '22023';
  end if;
  for field, source_id in select * from jsonb_each_text(coalesce(p_choices, '{}')) loop
    select r->'values'->field into picked from jsonb_array_elements(preview->'records') r
    where r->>'id' = source_id and r->'values' ? field;
    if not found then
      raise exception 'field % cannot be taken from this event', field using errcode = '22023';
    end if;
    if field = 'coordinates' then
      if (picked->>'latitude' is null) <> (picked->>'longitude' is null) then
        raise exception 'choose complete coordinates' using errcode = '22023';
      end if;
      patch := patch || picked;
    else
      patch := patch || jsonb_build_object(field, picked);
    end if;
  end loop;

  foreach v_drop in array p_drop_ids loop
    select to_jsonb(e) into before_last from public.events e where e.id = p_keep_id;
    audit := (public._event_merge_core(p_keep_id, v_drop, auth.uid())->>'audit_id')::uuid;
    if audit is null then raise exception 'merge did not create an audit record'; end if;
    audits := audits || audit;
    update public.dedup_review_queue q set status = 'approved', merge_audit_id = audit, reviewer_id = auth.uid(),
      reviewed_at = now()
    where q.entity_type = 'event' and q.status = 'open'
      and ((q.keep_id = p_keep_id and q.drop_id = v_drop)
        or (q.keep_id = v_drop and q.drop_id = p_keep_id));
    update public.dedup_review_queue q set status = 'superseded', reviewed_at = now()
    where q.entity_type = 'event' and q.status = 'open' and v_drop in (q.keep_id, q.drop_id);
    perform public._dedup_write_corroboration_signal('event', p_keep_id, v_drop, audit, 'admin_selection');
  end loop;

  if patch <> '{}' then
    perform public.merge_gap_write('events', p_keep_id, patch);
    -- `before` is the value ahead of the last merge, `after` what stands now:
    -- undoing that merge first therefore restores the state it started from.
    update public.entity_merge_audit a set details = jsonb_set(a.details, '{field_transfer}',
      coalesce(a.details->'field_transfer', '{}') || jsonb_build_object(
        'before', coalesce(a.details#>'{field_transfer,before}', '{}')
          || (select jsonb_object_agg(k, before_last->k) from jsonb_object_keys(patch) k),
        'after', coalesce(a.details#>'{field_transfer,after}', '{}') || patch,
        'manual_selection', patch, 'field_choices', p_choices))
    where a.id = audit;
  end if;
  return jsonb_build_object('keep_id', p_keep_id, 'audit_ids', to_jsonb(audits),
    'keep_slug', (select e.slug from public.events e where e.id = p_keep_id));
end;
$function$;

create or replace function public.admin_undo_event_merges(p_audit_ids uuid[])
returns jsonb language plpgsql security definer set search_path to '' as $function$
declare
  audit uuid;
  undone integer := 0;
begin
  perform api_private.assert_merge_admin();
  if exists (select 1 from unnest(p_audit_ids) x left join public.entity_merge_audit a on a.id = x
      where a.id is null or a.entity_type <> 'event') then
    raise exception 'not an event merge' using errcode = '22023';
  end if;
  for audit in select x from unnest(p_audit_ids) with ordinality u(x, position) order by position desc loop
    perform public.unmerge_entities(audit, false);
    undone := undone + 1;
  end loop;
  return jsonb_build_object('undone', undone);
end;
$function$;

revoke all on function public.admin_event_merge_preview(uuid, uuid[]) from public, anon;
revoke all on function public.admin_merge_events(uuid, uuid[], text, jsonb, text[]) from public, anon;
revoke all on function public.admin_undo_event_merges(uuid[]) from public, anon;
grant execute on function public.admin_event_merge_preview(uuid, uuid[]) to authenticated, service_role;
grant execute on function public.admin_merge_events(uuid, uuid[], text, jsonb, text[]) to authenticated, service_role;
grant execute on function public.admin_undo_event_merges(uuid[]) to authenticated, service_role;
