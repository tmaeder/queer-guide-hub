-- 99991797100115_dedup_review_field_choices
--
-- TODO: why this migration exists.

-- Use the established merge planners and audit restoration for manual choices.
CREATE OR REPLACE FUNCTION api_private.dedup_review_merge_keys(p_type text)
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT ARRAY(SELECT DISTINCT key FROM unnest(array_remove(public.merge_gap_fields(p_type), 'venue_id') || CASE p_type
    WHEN 'venue' THEN ARRAY['name','category']
    WHEN 'event' THEN ARRAY['title','start_date','end_date','venue_name']
    WHEN 'city' THEN ARRAY['name','population','region_name']
    WHEN 'personality' THEN ARRAY['name','birth_date','death_date','birth_place','nationality']
    WHEN 'milestone' THEN ARRAY['title','category']
    WHEN 'marketplace' THEN ARRAY['title']
    ELSE ARRAY['name'] END) key WHERE key=ANY(public.merge_gap_writable_fields(p_type)));
$$;
REVOKE ALL ON FUNCTION api_private.dedup_review_merge_keys(text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.preview_dedup_review_merge(p_id uuid, p_keep_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE q record; tab text; a jsonb; b jsonb; ka uuid; kb uuid;
  fields text[]; left_values jsonb; right_values jsonb; automatic jsonb;
BEGIN
  PERFORM public.assert_admin_or_internal();
  SELECT * INTO q FROM public.dedup_review_queue WHERE id=p_id AND status='open';
  IF NOT FOUND THEN RAISE EXCEPTION 'review pair is no longer open'; END IF;
  ka := coalesce(p_keep_id,q.keep_id);
  IF ka NOT IN (q.keep_id,q.drop_id) THEN RAISE EXCEPTION 'keep id must be one of the pair'; END IF;
  kb := CASE WHEN ka=q.keep_id THEN q.drop_id ELSE q.keep_id END;
  tab := public.merge_gap_table(q.entity_type);
  IF tab IS NULL THEN RAISE EXCEPTION 'unsupported merge type'; END IF;
  EXECUTE format('SELECT to_jsonb(t) FROM public.%I t WHERE id=$1',tab) INTO a USING ka;
  EXECUTE format('SELECT to_jsonb(t) FROM public.%I t WHERE id=$1',tab) INTO b USING kb;
  IF a IS NULL OR b IS NULL OR NOT public.merge_gap_empty(a->'duplicate_of_id')
     OR NOT public.merge_gap_empty(b->'duplicate_of_id') THEN
    RAISE EXCEPTION 'record no longer available for merging'; END IF;
  fields := api_private.dedup_review_merge_keys(q.entity_type);
  SELECT coalesce(jsonb_object_agg(key,value),'{}') INTO left_values FROM jsonb_each(a) WHERE key=ANY(fields);
  SELECT coalesce(jsonb_object_agg(key,value),'{}') INTO right_values FROM jsonb_each(b) WHERE key=ANY(fields);
  automatic := left_values || public.merge_gap_patch(q.entity_type,a,b);
  -- Coordinates are one choice: a latitude from one record must never be spliced
  -- onto a longitude from the other, including when one side is incomplete.
  IF 'latitude'=ANY(fields) AND 'longitude'=ANY(fields) AND a ? 'latitude' AND a ? 'longitude' THEN
    left_values := (left_values-'latitude'-'longitude') || jsonb_build_object('coordinates',jsonb_build_object('latitude',a->'latitude','longitude',a->'longitude'));
    right_values := (right_values-'latitude'-'longitude') || jsonb_build_object('coordinates',jsonb_build_object('latitude',b->'latitude','longitude',b->'longitude'));
    automatic := (automatic-'latitude'-'longitude') || jsonb_build_object('coordinates',jsonb_build_object('latitude',automatic->'latitude','longitude',automatic->'longitude'));
  END IF;
  RETURN jsonb_build_object('keep_id',ka,'drop_id',kb,'revision',md5(a::text||b::text),
    'keep',left_values,'drop',right_values,'automatic',automatic);
END;
$$;
REVOKE ALL ON FUNCTION public.preview_dedup_review_merge(uuid,uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.preview_dedup_review_merge(uuid,uuid) TO authenticated,service_role;

CREATE OR REPLACE FUNCTION api_private.approve_dedup_review_fields(
  p_id uuid, p_keep_id uuid, p_choices jsonb, p_revision text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE q record; tab text; preview jsonb; result jsonb; patch jsonb:='{}';
  before_values jsonb; after_values jsonb; audit_table text; k text; source_id text;
  source_values jsonb; value jsonb; prior jsonb; actual_keep uuid;
BEGIN
  PERFORM public.assert_admin_or_internal();
  IF jsonb_typeof(p_choices) IS DISTINCT FROM 'object' OR p_choices='{}'::jsonb THEN
    RAISE EXCEPTION 'expected field choices'; END IF;
  SELECT * INTO q FROM public.dedup_review_queue WHERE id=p_id AND status='open' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'review pair is no longer open'; END IF;
  tab := public.merge_gap_table(q.entity_type);
  IF tab IS NULL THEN RAISE EXCEPTION 'unsupported merge type'; END IF;
  EXECUTE format('SELECT 1 FROM public.%I WHERE id IN ($1,$2) ORDER BY id FOR UPDATE',tab) USING q.keep_id,q.drop_id;
  preview := public.preview_dedup_review_merge(p_id,p_keep_id);
  IF p_revision IS DISTINCT FROM preview->>'revision' THEN
    RAISE EXCEPTION 'records changed; reload and review field choices again' USING ERRCODE='40001'; END IF;
  actual_keep := (preview->>'keep_id')::uuid;
  EXECUTE format('SELECT to_jsonb(t) FROM public.%I t WHERE id=$1',tab) INTO before_values USING actual_keep;
  FOR k,source_id IN SELECT * FROM jsonb_each_text(p_choices) LOOP
    IF NOT (preview->'keep') ? k THEN RAISE EXCEPTION 'field % cannot be selected by merge',k; END IF;
    IF source_id=preview->>'keep_id' THEN source_values:=preview->'keep';
    ELSIF source_id=preview->>'drop_id' THEN source_values:=preview->'drop';
    ELSE RAISE EXCEPTION 'field source must be one of the pair'; END IF;
    value:=source_values->k;
    IF k='coordinates' THEN
      IF NOT (public.merge_gap_empty(value->'latitude') AND public.merge_gap_empty(value->'longitude')) AND
         (jsonb_typeof(value->'latitude') IS DISTINCT FROM 'number' OR jsonb_typeof(value->'longitude') IS DISTINCT FROM 'number'
          OR (value->>'latitude')::numeric NOT BETWEEN -90 AND 90 OR (value->>'longitude')::numeric NOT BETWEEN -180 AND 180) THEN
        RAISE EXCEPTION 'choose complete coordinates within range'; END IF;
      patch:=patch||value;
    ELSE patch:=patch||jsonb_build_object(k,value); END IF;
  END LOOP;
  -- Retains nested-programme handling, relationships, redirects, queue closure,
  -- corroboration and the original pre-merge snapshots.
  result:=api_private.approve_dedup_review(p_id,actual_keep);
  IF result->>'audit_id' IS NULL THEN RAISE EXCEPTION 'merge did not create an audit record'; END IF;
  audit_table:=CASE q.entity_type WHEN 'venue' THEN 'venue_merge_audit' WHEN 'city' THEN 'city_merge_audit' ELSE 'entity_merge_audit' END;
  EXECUTE format('SELECT details#>''{field_transfer,before}'',details#>''{field_transfer,after}'' FROM public.%I WHERE id=$1',audit_table)
    INTO prior,after_values USING (result->>'audit_id')::uuid;
  FOR k IN SELECT jsonb_object_keys(patch) LOOP
    prior:=coalesce(prior,'{}')||jsonb_build_object(k,before_values->k);
  END LOOP;
  PERFORM public.merge_gap_write(tab,actual_keep,patch);
  EXECUTE format('UPDATE public.%I SET details=jsonb_set(coalesce(details,''{}''),''{field_transfer}'',
    coalesce(details->''field_transfer'',''{}'')||jsonb_build_object(''before'',$1,''after'',$2,''manual_selection'',$3,''field_choices'',$4)) WHERE id=$5',audit_table)
    USING coalesce(prior,'{}'),coalesce(after_values,'{}')||patch,patch,p_choices,(result->>'audit_id')::uuid;
  RETURN result;
END;
$$;
REVOKE ALL ON FUNCTION api_private.approve_dedup_review_fields(uuid,uuid,jsonb,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION api_private.approve_dedup_review_fields(uuid,uuid,jsonb,text) TO service_role;

DO $migration$
DECLARE definition text; anchor text:='PERFORM approve_dedup_review(p_item_id, v_keep);';
BEGIN
  definition:=pg_get_functiondef('api_private.triage_action(uuid,text,text,uuid,text,text,boolean,boolean,jsonb)'::regprocedure);
  IF (length(definition)-length(replace(definition,anchor,'')))/length(anchor)<>1 THEN
    RAISE EXCEPTION 'expected exactly one dedup approval dispatch'; END IF;
  EXECUTE replace(definition,anchor,$dispatch$
    IF p_payload ? 'field_choices' THEN
      PERFORM api_private.approve_dedup_review_fields(p_item_id,v_keep,p_payload->'field_choices',p_payload->>'merge_revision');
    ELSE
      PERFORM approve_dedup_review(p_item_id,v_keep);
    END IF;
  $dispatch$);
END;
$migration$;
