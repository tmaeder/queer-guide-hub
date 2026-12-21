-- Change city visibility and search in the transaction that changes linked content.
create or replace function api_private.sync_city_visibility_from_content()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  city_ids uuid[];
  changed_city record;
begin
  if tg_op = 'INSERT' then
    select array_agg(distinct city_id) into city_ids
    from new_content where city_id is not null;
  elsif tg_op = 'DELETE' then
    select array_agg(distinct city_id) into city_ids
    from old_content where city_id is not null;
  else
    select array_agg(city_id) into city_ids
    from (
      select city_id
      from (
        select city_id, 1 as delta from new_content where city_id is not null
        union all
        select city_id, -1 from old_content where city_id is not null
      ) as links
      group by city_id
      having sum(delta) <> 0
    ) as changed_links;
  end if;

  if city_ids is null then
    return null;
  end if;

  -- Serialize changes to the same city across all three source tables.
  -- Read content in a separate statement after any concurrent writer commits.
  perform c.id from public.cities c
  where c.id = any(city_ids)
    and c.duplicate_of_id is null
    and c.shell_status <> 'merged'
    and coalesce(c.enrichment_status #>> '{disposition,state}', '') <> 'not_a_city'
  order by c.id
  for no key update;

  for changed_city in
    with content as materialized (
      select c.id, c.slug, c.shell_status, c.seo_indexable, c.description,
        exists (select 1 from public.events e where e.city_id = c.id)
        or exists (select 1 from public.venues v where v.city_id = c.id)
        or exists (select 1 from public.organizations o where o.city_id = c.id) as has_content
      from public.cities c
      where c.id = any(city_ids)
        and c.duplicate_of_id is null
        and c.shell_status <> 'merged'
        and coalesce(c.enrichment_status #>> '{disposition,state}', '') <> 'not_a_city'
    )
    update public.cities c
    set shell_status = case
          when not content.has_content then 'ghost'
          when content.slug like 'tmp-%' then 'placeholder'
          else 'real'
        end,
        seo_indexable = case
          when not content.has_content then false
          when content.slug like 'tmp-%' then content.seo_indexable
          when (content.description is null or btrim(content.description) = '')
            and (select count(*) from (
              select 1 from public.venues v
              where v.city_id = c.id and v.duplicate_of_id is null
              union all
              select 1 from public.events e
              where e.city_id = c.id and e.duplicate_of_id is null
              limit 5
            ) as listings) < 5 then false
          else true
        end
    from content
    where c.id = content.id
      and (
        (content.shell_status = 'ghost') = content.has_content
        or (content.shell_status = 'ghost' and content.seo_indexable)
      )
    returning c.id, c.shell_status
  loop
    if changed_city.shell_status = 'ghost' then
      delete from public.search_documents
      where entity_type = 'city' and entity_id = changed_city.id;
    else
      perform public.search_documents_index_cities(changed_city.id);
    end if;
  end loop;
  return null;
end
$function$;

revoke all on function api_private.sync_city_visibility_from_content() from public, anon, authenticated;

do $triggers$
declare
  content_table text;
begin
  foreach content_table in array array['events', 'venues', 'organizations'] loop
    execute format(
      'create trigger sync_city_visibility_insert after insert on public.%I
       referencing new table as new_content
       for each statement execute function api_private.sync_city_visibility_from_content()', content_table);
    execute format(
      'create trigger sync_city_visibility_delete after delete on public.%I
       referencing old table as old_content
       for each statement execute function api_private.sync_city_visibility_from_content()', content_table);
    execute format(
      'create trigger sync_city_visibility_update after update on public.%I
       referencing old table as old_content new table as new_content
       for each statement execute function api_private.sync_city_visibility_from_content()', content_table);
  end loop;
end
$triggers$;

CREATE OR REPLACE FUNCTION public.run_city_trust_recompute(p_force boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_automation_id uuid;
  v_run_id        bigint;
  v_enabled       boolean;
  v_started_at    timestamptz := now();
  v_changed       int := 0;
  v_examined      int := 0;
  v_window        int := 500;
  v_lo            uuid;
  v_hi            uuid;
  v_ids           uuid[] := '{}';
  v_armed_n       int := 0;
  v_batch         int := 0;
BEGIN
  SELECT id, enabled INTO v_automation_id, v_enabled
  FROM public.admin_automations WHERE slug = 'city_trust_recompute';

  INSERT INTO public.admin_automation_runs
    (automation_id, automation_slug, started_at, status, items_examined, items_changed)
  VALUES (v_automation_id, 'city_trust_recompute', v_started_at, 'success', 0, 0)
  RETURNING id INTO v_run_id;

  IF (v_enabled IS DISTINCT FROM true) AND NOT p_force THEN
    UPDATE public.admin_automation_runs
      SET finished_at=now(), summary=jsonb_build_object('skipped',true,'reason','paused') WHERE id=v_run_id;
    UPDATE public.admin_automations SET last_run_at=v_started_at, last_run_status='paused' WHERE id=v_automation_id;
    RETURN jsonb_build_object('skipped',true,'reason','paused');
  END IF;

  -- Window (99991797065203): the v_window cities after the last
  -- successful run's window_hi, wrapping to the start after the end.
  SELECT (r.summary->>'window_hi')::uuid INTO v_lo
    FROM public.admin_automation_runs r
   WHERE r.automation_id = v_automation_id AND r.status = 'success'
     AND r.summary ? 'window_hi'
   ORDER BY r.started_at DESC LIMIT 1;
  SELECT w.id INTO v_hi FROM (SELECT ci.id FROM public.cities ci
    WHERE v_lo IS NULL OR ci.id > v_lo ORDER BY ci.id LIMIT v_window) w
   ORDER BY w.id DESC LIMIT 1;
  IF v_hi IS NULL THEN
    v_lo := NULL;
    SELECT w.id INTO v_hi FROM (SELECT ci.id FROM public.cities ci
      ORDER BY ci.id LIMIT v_window) w ORDER BY w.id DESC LIMIT 1;
  END IF;

  -- Visibility changes take effect on the next run, independent of the score window.
  SELECT coalesce(array_agg(c.id), '{}'::uuid[]) INTO v_ids
    FROM public.cities c
    WHERE c.duplicate_of_id IS NULL
      AND c.shell_status <> 'merged'
      AND coalesce(c.enrichment_status #>> '{disposition,state}', '') <> 'not_a_city'
      AND (
        (c.shell_status = 'ghost') = (
          EXISTS (SELECT 1 FROM public.events e WHERE e.city_id = c.id)
               OR EXISTS (SELECT 1 FROM public.venues v WHERE v.city_id = c.id)
               OR EXISTS (SELECT 1 FROM public.organizations o WHERE o.city_id = c.id)
        )
        OR (c.shell_status = 'ghost' AND c.seo_indexable)
        OR (c.slug NOT LIKE 'tmp-%'
            AND c.seo_indexable
            AND (c.description IS NULL OR btrim(c.description) = '')
            AND (SELECT count(*) FROM (
                   SELECT 1 FROM public.venues v
                    WHERE v.city_id = c.id AND v.duplicate_of_id IS NULL
                   UNION ALL
                   SELECT 1 FROM public.events e
                    WHERE e.city_id = c.id AND e.duplicate_of_id IS NULL
                   LIMIT 5) t) < 5)
      );
  v_armed_n := cardinality(v_ids);

  -- 2. The window's scope rows, read through the visit stamp: a row examined and
  --    found unchanged is not examined again until it is updated, its completeness
  --    changes, or 30 days pass.
  SELECT v_ids || coalesce(array_agg(c.id), '{}'::uuid[]) INTO v_ids
    FROM public.cities c
    LEFT JOIN public.city_recompute_visits rv ON rv.city_id = c.id
    WHERE c.duplicate_of_id IS NULL
      AND c.shell_status <> 'merged'
      AND (v_lo IS NULL OR c.id > v_lo) AND c.id <= v_hi
      AND coalesce(c.enrichment_status #>> '{disposition,state}', '') <> 'not_a_city'
      AND (p_force
           OR greatest(c.last_verified_at, rv.trust_visited_at) IS NULL
           OR c.updated_at > greatest(c.last_verified_at, rv.trust_visited_at)
           OR greatest(c.last_verified_at, rv.trust_visited_at) < now() - interval '30 days'
           OR rv.completeness_changed_at > coalesce(greatest(c.last_verified_at, rv.trust_visited_at), '-infinity'::timestamptz))
      AND c.id <> ALL(v_ids);
  v_batch := cardinality(v_ids);

  -- Use the same lock order as content writes, then read fresh content.
  PERFORM c.id FROM public.cities c
  WHERE c.id = ANY(v_ids)
  ORDER BY c.id
  FOR NO KEY UPDATE;

  WITH scope AS (
    SELECT c.id, c.slug, c.shell_status, c.seo_indexable, c.completeness_score, c.lgbt_friendly_rating,
           c.needs_attention, c.last_refreshed_at, c.updated_at, c.last_verified_at,
           c.description
    FROM public.cities c
    WHERE c.id = ANY(v_ids)
  ),
  counts AS (
    SELECT s.id,
      NOT (EXISTS (SELECT 1 FROM public.events e WHERE e.city_id = s.id)
               OR EXISTS (SELECT 1 FROM public.venues v WHERE v.city_id = s.id)
               OR EXISTS (SELECT 1 FROM public.organizations o WHERE o.city_id = s.id)) AS is_empty,
      (SELECT count(*) FROM public.venues v   WHERE v.city_id=s.id AND v.duplicate_of_id IS NULL) AS venues,
      (SELECT count(*) FROM public.events e   WHERE e.city_id=s.id AND e.duplicate_of_id IS NULL) AS events,
      (SELECT count(*) FROM public.queer_villages q WHERE q.city_id=s.id) AS villages,
      (SELECT count(*) FROM public.festivals f WHERE f.city_id=s.id) AS festivals,
      (SELECT count(*) FROM public.hotels h    WHERE h.city_id=s.id) AS hotels
    FROM scope s
  ),
  corr AS (
    SELECT DISTINCT ON (city_id) city_id, value
    FROM public.city_quality_signals WHERE signal_type='corroboration'
    ORDER BY city_id, created_at DESC
  ),
  relsig AS (
    SELECT DISTINCT ON (city_id) city_id, value
    FROM public.city_quality_signals WHERE signal_type='relevance'
    ORDER BY city_id, created_at DESC
  ),
  adminfb AS (
    SELECT DISTINCT ON (city_id) city_id, value
    FROM public.city_quality_signals WHERE signal_type='admin_feedback'
    ORDER BY city_id, created_at DESC
  ),
  scored AS (
    SELECT s.id, s.slug, s.shell_status, s.seo_indexable, s.needs_attention,
      least(1.0, greatest(0.0, coalesce(s.completeness_score,0)/100.0)) AS completeness,
      least(1.0, ln(1 + co.venues + co.events + co.villages + co.festivals + co.hotels) / ln(31)) AS content_density,
      coalesce(cr.value, 0.5) AS corroboration,
      coalesce(s.lgbt_friendly_rating::numeric/5.0, rs.value, 0.5) AS relevance,
      exp(-greatest(0, extract(epoch FROM now()-coalesce(s.last_refreshed_at,s.updated_at))/86400.0)/90.0) AS freshness,
      coalesce(af.value, 0.5) AS admin_feedback,
      co.is_empty,
      ((co.venues + co.events) < 5
        AND (s.description IS NULL OR btrim(s.description) = '')) AS is_thin
    FROM scope s
    JOIN counts co    ON co.id=s.id
    LEFT JOIN corr cr ON cr.city_id=s.id
    LEFT JOIN relsig rs ON rs.city_id=s.id
    LEFT JOIN adminfb af ON af.city_id=s.id
  ),
  final AS (
    SELECT id,
      CASE WHEN is_empty THEN 'ghost'
           WHEN slug LIKE 'tmp-%' THEN 'placeholder'
           ELSE 'real' END AS new_shell,
      CASE WHEN is_empty THEN false
           WHEN slug LIKE 'tmp-%' THEN seo_indexable
           -- BEFORE the ghost restore, deliberately: a ghost that gains ONE venue
           -- must not be republished thin.
           WHEN is_thin THEN false
           WHEN shell_status = 'ghost' THEN true
           ELSE seo_indexable END AS new_seo_indexable,
      CASE
        WHEN slug LIKE 'tmp-%' THEN 5
        WHEN is_empty THEN 15
        ELSE round(100 * greatest(0.0, least(1.0,
              0.30*completeness + 0.25*content_density + 0.15*corroboration
            + 0.15*relevance    + 0.10*freshness       + 0.05*admin_feedback
            - CASE WHEN needs_attention THEN 0.15 ELSE 0 END)))
      END::smallint AS new_trust
    FROM scored
  )
  UPDATE public.cities c
    SET trust_score = f.new_trust,
        shell_status = f.new_shell,
        seo_indexable = f.new_seo_indexable,
        last_verified_at = now()
  FROM final f
  WHERE c.id = f.id
    AND c.duplicate_of_id IS NULL
    AND c.shell_status <> 'merged'
    AND coalesce(c.enrichment_status #>> '{disposition,state}', '') <> 'not_a_city'
    AND (c.trust_score IS DISTINCT FROM f.new_trust
         OR c.shell_status IS DISTINCT FROM f.new_shell
         OR c.seo_indexable IS DISTINCT FROM f.new_seo_indexable);
  GET DIAGNOSTICS v_changed = ROW_COUNT;

  -- VISIT STAMP (99991797085474): every examined row, changed or not.
  INSERT INTO public.city_recompute_visits AS rv (city_id, trust_visited_at)
  SELECT u.id, v_started_at FROM unnest(v_ids) AS u(id)
  ON CONFLICT (city_id) DO UPDATE SET trust_visited_at = excluded.trust_visited_at;

  -- Report score refresh candidates without rescanning linked content.
  SELECT count(*) INTO v_examined FROM public.cities c
  LEFT JOIN public.city_recompute_visits rv ON rv.city_id = c.id
  WHERE c.duplicate_of_id IS NULL
    AND COALESCE(c.enrichment_status->'disposition'->>'state', '') <> 'not_a_city'
    AND (p_force OR greatest(c.last_verified_at, rv.trust_visited_at) IS NULL OR c.updated_at > greatest(c.last_verified_at, rv.trust_visited_at)
         OR greatest(c.last_verified_at, rv.trust_visited_at) < now() - interval '30 days'
         OR rv.completeness_changed_at > coalesce(greatest(c.last_verified_at, rv.trust_visited_at), '-infinity'::timestamptz));

  UPDATE public.admin_automation_runs
    SET finished_at=now(), items_examined=v_examined, items_changed=v_changed,
        summary=jsonb_build_object('rescored',v_changed,'examined',v_examined,'forced',p_force,'window',v_window,'window_lo',v_lo,'window_hi',v_hi,'batch',v_batch,'armed',v_armed_n) WHERE id=v_run_id;
  UPDATE public.admin_automations SET last_run_at=v_started_at, last_run_status='success' WHERE id=v_automation_id;
  RETURN jsonb_build_object('rescored',v_changed,'examined',v_examined);
EXCEPTION WHEN OTHERS THEN
  UPDATE public.admin_automation_runs SET finished_at=now(), status='error', error=SQLERRM WHERE id=v_run_id;
  UPDATE public.admin_automations SET last_run_at=v_started_at, last_run_status='error' WHERE id=v_automation_id;
  RAISE;
END; $function$;
;
