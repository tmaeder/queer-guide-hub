-- Glossary photo proposals were closed as "entity_missing" within minutes, and
-- could not have been seen anyway (2026-11-29).
--
-- The first real `tag-imagery` run queued 43 licensed, R2-mirrored photos as
-- `entity_review_queue` rows with entity_type='tag'. All 43 were rejected by
-- `run_review_queue_close_unactionable` between 21:33 and 21:38: its existence
-- check is a NOT EXISTS over a five-way UNION (city, venue, personality,
-- village, marketplace), so ANY other entity_type reads as missing. `tag` was
-- the first type outside those five ever queued.
--
-- Fixing the closer alone would leave the rows invisible: there was no triage
-- source for tag proposals, so `/admin/inbox` could not list them, and
-- `triage_action` had no `quality-tag` branch. All three are fixed here, and
-- the 43 machine rejections are reopened.
--
-- Both functions are PATCHED from pg_get_functiondef with exactly-once anchors,
-- not restated, so later edits to their other branches survive.

set local lock_timeout = '5s';

-- 1. The closer knows tags exist, and closes a proposal only on an inactive tag.
do $$
declare
  v_src text := pg_get_functiondef('public.run_review_queue_close_unactionable(integer)'::regprocedure);
  v_code text := regexp_replace(pg_get_functiondef('public.run_review_queue_close_unactionable(integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  v_new text := v_src;
  v_from text;
begin
  if position('''tag'' THEN' in v_code) > 0 then
    raise notice 'closer already knows tags; skipping';
  else
    v_from := E'        WHEN ''village'' THEN NULL\n';
    if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
      raise exception 'closer anchor (village arm) not found exactly once';
    end if;
    v_new := replace(v_new, v_from, v_from ||
      E'        WHEN ''tag'' THEN (\n' ||
      E'          SELECT CASE WHEN t.status IS DISTINCT FROM ''active'' THEN ''inactive'' END\n' ||
      E'            FROM public.unified_tags t WHERE t.id = q.entity_id)\n');

    v_from := E'            UNION ALL SELECT 1 FROM public.marketplace_listings m WHERE q.entity_type=''marketplace'' AND m.id=q.entity_id))';
    if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
      raise exception 'closer anchor (existence union) not found exactly once';
    end if;
    v_new := replace(v_new, v_from,
      E'            UNION ALL SELECT 1 FROM public.marketplace_listings m WHERE q.entity_type=''marketplace'' AND m.id=q.entity_id\n' ||
      E'            UNION ALL SELECT 1 FROM public.unified_tags t WHERE q.entity_type=''tag'' AND t.id=q.entity_id))');
    execute v_new;
  end if;
end $$;

-- 2. An inbox source for tag proposals, shaped exactly like the village one so
--    the unified UNION keeps its column types.
create or replace view public.triage_src_quality_tag as
 select q.id,
    'quality-tag'::text as queue_type,
    'unified_tags'::text as content_type,
    ((coalesce(t.name, 'Tag'::text) || ' — '::text) || q.field) as title,
    coalesce(q.model, 'engine'::text) as subtitle,
    q.status,
    (q.confidence)::numeric as confidence_score,
    q.created_at,
    'tag-imagery'::text as source,
    q.entity_id,
    'unified_tags'::text as entity_table,
    true as has_diff,
    null::uuid as reporter_id,
    jsonb_build_object('field', q.field, 'proposed_value', q.proposed_value,
                       'citations', q.citations, 'model', q.model) as meta,
    null::text as flag_type,
    '{}'::jsonb as risk_flags
   from public.entity_review_queue q
     left join public.unified_tags t on t.id = q.entity_id
  where q.status = 'open'::text and q.entity_type = 'tag'::text;

alter view public.triage_src_quality_tag set (security_invoker = true);
revoke all on public.triage_src_quality_tag from public, anon;
grant select on public.triage_src_quality_tag to authenticated, service_role;

insert into public.triage_sources
  (queue_key, view_name, label, priority_weight, sla_hours, count_key,
   capabilities, active, count_prefix, low_confidence_weight)
values
  ('quality-tag', 'triage_src_quality_tag', 'Glossary photos', 25, 168, 'quality_tag',
   '{"can_reopen": false}'::jsonb, true, '', -1)
on conflict (queue_key) do nothing;

-- 3. triage_action decides `quality-tag` through the generic review RPCs, which
--    resolve the field via review_field_registry (tag.image_url, apply_mode
--    tag_image, not batchable).
do $$
declare
  v_src text := pg_get_functiondef('api_private.triage_action(uuid,text,text,uuid,text,text,boolean,boolean,jsonb)'::regprocedure);
  v_code text := regexp_replace(pg_get_functiondef('api_private.triage_action(uuid,text,text,uuid,text,text,boolean,boolean,jsonb)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  v_from text := E'    WHEN ''quality-personality'' THEN\n';
begin
  if position('WHEN ''quality-tag'' THEN' in v_code) > 0 then
    raise notice 'triage_action already handles quality-tag; skipping';
    return;
  end if;
  if (length(v_src) - length(replace(v_src, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'triage_action anchor not found exactly once';
  end if;
  execute replace(v_src, v_from,
    E'    WHEN ''quality-tag'' THEN\n' ||
    E'      IF p_action = ''approve'' THEN\n' ||
    E'        PERFORM public.approve_entity_review(p_item_id, v_notes, p_confirm);\n' ||
    E'      ELSIF p_action = ''reject'' THEN\n' ||
    E'        PERFORM public.reject_entity_review(p_item_id, v_notes);\n' ||
    E'      END IF;\n\n' || v_from);
end $$;

-- 4. Reopen the proposals the closer rejected by mistake. Keyed on the closer's
--    own note and a NULL reviewer, so a human decision is never reopened.
update public.entity_review_queue
   set status = 'open', reviewed_at = null, reviewer_note = null
 where entity_type = 'tag'
   and field = 'image_url'
   and status = 'rejected'
   and reviewer_id is null
   and reviewer_note like 'auto-unactionable: entity_missing%';

-- Postconditions: assert the reached state.
do $$
declare v_bad int;
begin
  select count(*) into v_bad from public.entity_review_queue
   where entity_type = 'tag' and status = 'rejected'
     and reviewer_note like 'auto-unactionable: entity_missing%';
  if v_bad <> 0 then raise exception 'P1: % tag proposals still closed as entity_missing', v_bad; end if;

  if position('''tag'' AND t.id=q.entity_id' in regexp_replace(pg_get_functiondef('public.run_review_queue_close_unactionable(integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P3: closer does not recognise tags';
  end if;
  if position('WHEN ''quality-tag'' THEN' in regexp_replace(pg_get_functiondef('api_private.triage_action(uuid,text,text,uuid,text,text,boolean,boolean,jsonb)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P4: triage_action has no quality-tag branch';
  end if;
  if exists (select 1 from aclexplode((select relacl from pg_class where oid = 'public.triage_src_quality_tag'::regclass)) a
              where a.grantee = (select oid from pg_roles where rolname = 'anon')) then
    raise exception 'P5: anon can read triage_src_quality_tag';
  end if;
end $$;
