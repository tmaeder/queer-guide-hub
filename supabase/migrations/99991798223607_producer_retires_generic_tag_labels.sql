-- Generic imported tag labels (lgbtq, queer, inclusive, queer-friendly on a
-- venue ...) are retired by the producer instead of passing through the
-- review queue.
--
-- MEASURED (prod, 2026-12-25): entity-tag-rules-v1 queued ~2 `lgbtq`
-- proposals a minute on imported events (119 pending created 18:11-18:25).
-- Every one was retired 15 minutes later by retire_tag_proposal_groups as
-- superseded, policy tag_proposal_group:v1:generic_label (359 in three days,
-- 0 human decisions). The retirement never applies the tag ("existing tags
-- preserved"), so the queue row was pure churn in /admin/inbox?queue=tags.
--
-- queue_entity_tag now asks api_private.tag_proposal_group for the row it is
-- about to write. For the two groups whose meaning is "restates the platform
-- premise" (generic_label, queer_friendly) it writes the row the job would
-- write: status superseded, same policy, reason and scope. Everything else
-- about the groups, the job and the rest of the queue is unchanged:
--   * ON CONFLICT DO NOTHING: an existing row (pending, a human decision, a
--     held row) is never touched here; the job keeps handling open rows.
--   * held metadata flags skip the shortcut and fall through to pending.
--   * the job's kill switches (review_automatic_resolution,
--     review_tag_proposal_groups) apply here too: paused => pending, as before.
--   * gay, gay-bar etc. are not in either group and still queue.

select set_config('app.actor', 'migration:99991798223607_producer_retires_generic_tag_labels', true);

do $patch$
declare
  v_src text;
  v_anchor constant text := ' IF p_metadata->>''origin'' IN (''imported-tag'',''catalogue-source-copy'')';
  v_block constant text := $blk$ -- Labels that restate the platform premise: retired at write time, as the
 -- 15-minute retire_tag_proposal_groups job would (99991798223607).
 IF p_metadata->>'origin'='imported-tag'
  AND NOT(coalesce(p_metadata,'{}') ?| ARRAY['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker'])
  AND NOT EXISTS(SELECT 1 FROM public.admin_automations a
   WHERE a.slug IN ('review_automatic_resolution','review_tag_proposal_groups') AND NOT a.enabled)
  AND api_private.tag_proposal_group(jsonb_populate_record(null::public.tag_suggestions,jsonb_build_object(
   'entity_type',p_type,'entity_id',p_id,'tag_id',p_tag_id,'suggested_tag_name',p_label,
   'source','entity-tag-rules-v1','status','pending','metadata',coalesce(p_metadata,'{}'))))
   IN ('generic_label','queer_friendly') THEN
  INSERT INTO public.tag_suggestions(entity_type,entity_id,tag_id,suggested_tag_name,source,status,confidence,reason,reviewed_at,metadata)
  SELECT p_type,p_id,p_tag_id,p_label,'entity-tag-rules-v1','superseded',0.7,
   CASE g WHEN 'generic_label'
    THEN 'auto-resolution: imported label restates the platform premise (lgbtq, queer, inclusive...); existing tags preserved'
    ELSE 'auto-resolution: unverified queer-friendly label on a queer venue or organisation; existing tags preserved' END,
   now(),
   coalesce(p_metadata,'{}')||jsonb_build_object('review_resolution',jsonb_build_object(
    'policy','tag_proposal_group:v1:'||g,'at',now(),'human_reviewed',false,'retired_by','producer',
    'scope',CASE g WHEN 'queer_friendly'
     THEN 'Retire unverified machine proposal. Reopen by hand if the place is mainstream and the label is right.'
     ELSE 'Machine proposal only; record tags unchanged.' END))
  FROM (SELECT api_private.tag_proposal_group(jsonb_populate_record(null::public.tag_suggestions,jsonb_build_object(
   'entity_type',p_type,'entity_id',p_id,'tag_id',p_tag_id,'suggested_tag_name',p_label,
   'source','entity-tag-rules-v1','status','pending','metadata',coalesce(p_metadata,'{}')))) g) x
  ON CONFLICT (entity_id,entity_type,suggested_tag_name) DO NOTHING;
  RETURN;
 END IF;
$blk$;
begin
  -- functiondef-assert-ok: the idempotency check and the anchor count must run on the same raw source that replace() rewrites and executes.
  v_src := pg_get_functiondef('api_private.queue_entity_tag(text,uuid,uuid,text,jsonb)'::regprocedure);
  if position('retired_by'',''producer' in v_src) > 0 then
    raise notice 'queue_entity_tag already retires generic labels';
    return;
  end if;
  if (length(v_src) - length(replace(v_src, v_anchor, ''))) / length(v_anchor) <> 1 then
    raise exception 'queue_entity_tag: anchor not found exactly once';
  end if;
  execute replace(v_src, v_anchor, v_block || v_anchor);
end
$patch$;

do $verify$
declare v_src text;
begin
  v_src := pg_get_functiondef('api_private.queue_entity_tag(text,uuid,uuid,text,jsonb)'::regprocedure);
  -- P1: the shortcut is installed, after the machine verdict and before the pending insert.
  if position('retired_by'',''producer' in v_src) = 0
     or position('entity_tag_machine_verdict' in v_src) > position('retired_by'',''producer' in v_src)
     or position('retired_by'',''producer' in v_src) > position('''pending'',0.7' in v_src) then
    raise exception 'P1 failed: generic-label shortcut missing or out of order';
  end if;
  -- P2: it never overwrites an existing row.
  if position('DO NOTHING' in v_src) = 0 then
    raise exception 'P2 failed: shortcut does not use ON CONFLICT DO NOTHING';
  end if;
  -- P3: classification matches the job for the motivating label.
  if api_private.tag_proposal_group(jsonb_populate_record(null::public.tag_suggestions, jsonb_build_object(
       'entity_type','event','entity_id',gen_random_uuid(),'tag_id',(select id from public.unified_tags where slug='lgbtq' limit 1),
       'source','entity-tag-rules-v1','status','pending','metadata','{"origin":"imported-tag"}'::jsonb)))
     is distinct from 'generic_label'
     and exists (select 1 from public.unified_tags where slug='lgbtq' and not is_sensitive and not is_adult) then
    raise exception 'P3 failed: lgbtq is not classified generic_label';
  end if;
end
$verify$;
