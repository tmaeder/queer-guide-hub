-- Exact one-time equivalence rule for four already-public legacy locale maps.
-- No ledger row or job exists for these descriptions. No translation approval
-- is created; any new, changed, reviewed or queued translation fails closed.
-- The old source / locale fingerprints make this guard inert after the repair.
DO $patch$
DECLARE d text; a text; b text;
BEGIN
 d := pg_get_functiondef('public.trg_translation_source_changed()'::regprocedure);
 a := $a$    v_new := to_jsonb(new) ->> v_field;$a$;
 b := a || $b$

    -- Snapshot-bound QSC CSS-only equivalence for four legacy event locale maps.
    if TG_TABLE_NAME = 'events' and v_field = 'description'
       and auth.uid() is null
       and exists (
         select 1 from (values
         ('0a250df8-3ba7-4817-a7e7-53224ed9e954'::uuid, '60bda7ce692d636370564e2e44982c18', 'c11800e7c5ae625058bf7879c0416392', '2026-12-21 06:05:43.018573+00'::timestamptz, 'a73e90e74909db3331dc300ff958b580', 'e6b9177689f010791e122ca07773db74'),
         ('1178f5c8-ee1f-4be1-bad1-bbf2ab8807da'::uuid, 'e5ab4e3d2e214c51a9df0802e49bd368', 'f7d1c9d96bab4e7b99d1ea7217a672da', '2026-12-22 16:02:41.574614+00'::timestamptz, '2da2a351e38b4e63e0645c900bc415a9', 'a33b791e1ea77291ffb91783cab7c5a3'),
         ('1456d19f-3ae6-4052-a4d2-476e3cb180cf'::uuid, 'dd3a3e94e829a462164ab37a8b377414', 'c125f4480813d4c781c628f3f286d165', '2026-12-28 18:08:12.611599+00'::timestamptz, '93688c7d4e2f8d1d1eb62de7db20d864', '93688c7d4e2f8d1d1eb62de7db20d864'),
         ('14a619d9-1165-4285-acb8-b7ea1618b53c'::uuid, '94dc14e03f6af72314b027712a7b41a2', '045deacf3f4a83654bb7fb66b54b4eca', '2026-12-21 05:16:25.938695+00'::timestamptz, '533a839fe37394c7d5b7c4367aa74952', 'c740995dea942081218037e6d5f2014a')
         ) s(id, before_md5, after_md5, version_at, map_before_md5, map_after_md5)
         where old.id = s.id and (to_jsonb(old)->>'updated_at')::timestamptz = s.version_at
           and md5(to_jsonb(old)->>v_field) = s.before_md5 and md5(v_new) = s.after_md5
           and md5((to_jsonb(old)->v_col)::text) = s.map_before_md5
           and md5((to_jsonb(new)->v_col)::text) = s.map_after_md5
       )
       and not exists (select 1 from public.content_translations
         where table_name = TG_TABLE_NAME and record_id = new.id and field_name = v_field)
       and not exists (select 1 from public.translation_jobs
         where entity_type = TG_TABLE_NAME and entity_id = new.id and field = v_field)
       and strpos(to_jsonb(old)->>v_field, '#block-') > 1
       and v_new = btrim(left(to_jsonb(old)->>v_field, strpos(to_jsonb(old)->>v_field,'#block-')-1))
       and md5(regexp_replace(regexp_replace(
         substring(to_jsonb(old)->>v_field from strpos(to_jsonb(old)->>v_field,'#block-')),
         '#block-[[:alnum:]]+', '#block-ID', 'g'), '[[:space:]]+', ' ', 'g'))
           = 'ae44cb7d049a8152d84af1a3b7e10cbd'
       and jsonb_typeof(to_jsonb(old)->v_col) = 'object'
       and jsonb_typeof(to_jsonb(new)->v_col) = 'object'
       and not exists (
         select 1 from jsonb_each(case when jsonb_typeof(to_jsonb(old)->v_col) = 'object' then to_jsonb(old)->v_col else '{}'::jsonb end) v
         where jsonb_typeof(v.value) <> 'string'
       )
       and not exists (
         select 1 from jsonb_each_text(case when jsonb_typeof(to_jsonb(old)->v_col) = 'object' then to_jsonb(old)->v_col else '{}'::jsonb end) v
         where strpos(v.value,'#block-') > 0
           and (btrim(left(v.value,strpos(v.value,'#block-')-1)) = ''
             or md5(regexp_replace(regexp_replace(substring(v.value from strpos(v.value,'#block-')),
               '#block-[[:alnum:]]+', '#block-ID', 'g'), '[[:space:]]+', ' ', 'g'))
                 is distinct from 'ae44cb7d049a8152d84af1a3b7e10cbd')
       )
       and (to_jsonb(new)->v_col) = (
         select jsonb_object_agg(v.key, case when strpos(v.value,'#block-') > 0
           then btrim(left(v.value,strpos(v.value,'#block-')-1)) else v.value end)
         from jsonb_each_text(case when jsonb_typeof(to_jsonb(old)->v_col) = 'object' then to_jsonb(old)->v_col else '{}'::jsonb end) v
       ) then
      -- Only literal CSS is removed; the same 36 legacy locale texts remain.
      -- Current reviewed translations/jobs are categorically excluded above.
      continue;
    end if;$b$;
 IF position(b in d)=0 THEN
   IF (length(d)-length(replace(d,a,'')))/length(a)<>1 THEN
     RAISE EXCEPTION 'QSC exact translation equivalence anchor changed';
   END IF;
   EXECUTE replace(d,a,b);
 END IF;
END
$patch$;

DO $repair$
DECLARE
  candidate record;
  old_event public.events%ROWTYPE;
  new_event public.events%ROWTYPE;
  cleaned text;
  block_start integer;
  source_before jsonb;
  source_after jsonb;
  cleaned_map jsonb;
  applied integer := 0;
  skipped integer := 0;
BEGIN
  FOR candidate IN SELECT * FROM (VALUES
    ('0a250df8-3ba7-4817-a7e7-53224ed9e954'::uuid, '60bda7ce692d636370564e2e44982c18', 'c11800e7c5ae625058bf7879c0416392', '2026-12-21 06:05:43.018573+00'::timestamptz, 'a73e90e74909db3331dc300ff958b580', 'e6b9177689f010791e122ca07773db74', 10),
    ('1178f5c8-ee1f-4be1-bad1-bbf2ab8807da'::uuid, 'e5ab4e3d2e214c51a9df0802e49bd368', 'f7d1c9d96bab4e7b99d1ea7217a672da', '2026-12-22 16:02:41.574614+00'::timestamptz, '2da2a351e38b4e63e0645c900bc415a9', 'a33b791e1ea77291ffb91783cab7c5a3', 10),
    ('1456d19f-3ae6-4052-a4d2-476e3cb180cf'::uuid, 'dd3a3e94e829a462164ab37a8b377414', 'c125f4480813d4c781c628f3f286d165', '2026-12-28 18:08:12.611599+00'::timestamptz, '93688c7d4e2f8d1d1eb62de7db20d864', '93688c7d4e2f8d1d1eb62de7db20d864', 8),
    ('14a619d9-1165-4285-acb8-b7ea1618b53c'::uuid, '94dc14e03f6af72314b027712a7b41a2', '045deacf3f4a83654bb7fb66b54b4eca', '2026-12-21 05:16:25.938695+00'::timestamptz, '533a839fe37394c7d5b7c4367aa74952', 'c740995dea942081218037e6d5f2014a', 8)
  ) AS snapshot(id, before_md5, after_md5, version_at, map_before_md5, map_after_md5, locale_count)
  LOOP
    SELECT * INTO old_event FROM public.events e
      WHERE e.id = candidate.id
      FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    IF old_event.updated_at IS DISTINCT FROM candidate.version_at
      OR md5(old_event.description) IS DISTINCT FROM candidate.before_md5
      OR old_event.duplicate_of_id IS NOT NULL
      OR old_event.status IS DISTINCT FROM 'active'
      OR old_event.review_status IS DISTINCT FROM 'approved'
      OR old_event.is_public IS DISTINCT FROM true
      OR old_event.seo_indexable IS DISTINCT FROM true
      OR old_event.safety_gated IS DISTINCT FROM false
      OR old_event.gated_location_private IS DISTINCT FROM false
      OR old_event.needs_attention IS DISTINCT FROM false
      OR old_event.sensitivity_flags IS NOT NULL
      OR old_event.field_provenance -> 'description' IS NOT NULL
      OR jsonb_typeof(old_event.description_i18n) IS DISTINCT FROM 'object'
      OR md5(old_event.description_i18n::text) IS DISTINCT FROM candidate.map_before_md5
      OR NOT coalesce(old_event.website ~* '^https?://(www[.])?queersocialclub[.]com(/|$)', false)
      OR EXISTS (SELECT 1 FROM public.content_translations t
          WHERE t.table_name = 'events' AND t.record_id = old_event.id AND t.field_name = 'description')
      OR EXISTS (SELECT 1 FROM public.translation_jobs j
          WHERE j.entity_type = 'events' AND j.entity_id = old_event.id AND j.field = 'description')
    THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    block_start := strpos(old_event.description, '#block-');
    IF block_start <= 1 OR md5(regexp_replace(
        regexp_replace(substring(old_event.description FROM block_start),
          '#block-[[:alnum:]]+', '#block-ID', 'g'), '[[:space:]]+', ' ', 'g'))
      IS DISTINCT FROM 'ae44cb7d049a8152d84af1a3b7e10cbd'
    THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    cleaned := btrim(left(old_event.description, block_start - 1));
    IF cleaned = '' OR md5(cleaned) IS DISTINCT FROM candidate.after_md5 THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;

    -- Verify every locale before changing any: only the identical complete CSS
    -- suffix may be removed; unpolluted text is copied verbatim.
    IF EXISTS (
      SELECT 1 FROM jsonb_each(old_event.description_i18n) v
      WHERE jsonb_typeof(v.value) <> 'string'
    ) OR EXISTS (
      SELECT 1 FROM jsonb_each_text(old_event.description_i18n) v
      WHERE strpos(v.value, '#block-') > 0
        AND (btrim(left(v.value, strpos(v.value, '#block-') - 1)) = ''
          OR md5(regexp_replace(regexp_replace(substring(v.value FROM strpos(v.value, '#block-')),
                '#block-[[:alnum:]]+', '#block-ID', 'g'), '[[:space:]]+', ' ', 'g'))
             IS DISTINCT FROM 'ae44cb7d049a8152d84af1a3b7e10cbd')
    ) THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    SELECT jsonb_object_agg(v.key, CASE WHEN strpos(v.value, '#block-') > 0
       THEN btrim(left(v.value, strpos(v.value, '#block-') - 1)) ELSE v.value END)
      INTO cleaned_map FROM jsonb_each_text(old_event.description_i18n) v;
    IF md5(cleaned_map::text) IS DISTINCT FROM candidate.map_after_md5
      OR (SELECT count(*) FROM jsonb_each(cleaned_map)) <> candidate.locale_count
    THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;

    -- Retain every original source receipt; only the event description may change.
    SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id) INTO source_before
      FROM public.event_sources s WHERE s.event_id = old_event.id;
    IF source_before IS NULL THEN
      skipped := skipped + 1;
      CONTINUE;
    END IF;
    BEGIN
      UPDATE public.events SET description = cleaned, description_i18n = cleaned_map, updated_at = clock_timestamp()
        WHERE id = old_event.id;
      SELECT * INTO STRICT new_event FROM public.events WHERE id = old_event.id;
      SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id) INTO source_after
        FROM public.event_sources s WHERE s.event_id = old_event.id;
      IF new_event.description IS DISTINCT FROM cleaned
        OR new_event.description_i18n IS DISTINCT FROM cleaned_map
        OR (to_jsonb(new_event) - ARRAY['description','description_i18n','updated_at'])
           IS DISTINCT FROM (to_jsonb(old_event) - ARRAY['description','description_i18n','updated_at'])
        OR source_after IS DISTINCT FROM source_before
        OR EXISTS (SELECT 1 FROM public.content_translations t
          WHERE t.table_name = 'events' AND t.record_id = old_event.id AND t.field_name = 'description')
        OR EXISTS (SELECT 1 FROM public.translation_jobs j
          WHERE j.entity_type = 'events' AND j.entity_id = old_event.id AND j.field = 'description')
      THEN
        RAISE EXCEPTION USING ERRCODE = 'PZ001', MESSAGE = 'QSC safety postcondition failed';
      END IF;
      INSERT INTO public.admin_review_repairs (entity_type, entity_id, reason, previous_value, next_value)
        VALUES ('event', old_event.id, 'Remove exact terminal QSC CSS artifact (snapshot 2026-12-29)',
          jsonb_build_object('description', old_event.description, 'description_i18n', old_event.description_i18n, 'md5', candidate.before_md5,
            'updated_at', old_event.updated_at),
          jsonb_build_object('description', new_event.description, 'description_i18n', new_event.description_i18n, 'md5', candidate.after_md5,
            'updated_at', new_event.updated_at));
      applied := applied + 1;
    EXCEPTION WHEN SQLSTATE 'PZ001' THEN
      -- Roll back this row, its trigger side effects and audit, not the other rows.
      skipped := skipped + 1;
      RAISE NOTICE 'QSC CSS repair skipped %: unrelated trigger side effect', candidate.id;
    END;
  END LOOP;
  RAISE NOTICE 'QSC CSS repair: % changed, % skipped (4 exact translated manifest rows)', applied, skipped;
END
$repair$;
