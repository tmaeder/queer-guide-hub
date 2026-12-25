-- Entity tag proposals (tag_suggestions, source entity-tag-rules-v1) that a
-- machine can decide are decided by the producer instead of a human.
--
-- MEASURED (prod, 2026-12-25): 560 open proposals. Three groups have an
-- answer on the row itself:
--   * refuge-restrooms toilets (category 'toilet'): the importer stamps
--     `gender-neutral` and `wheelchair-accessible`, and the source record
--     carries the flags `raw.unisex` / `raw.accessible`. Of 110 open
--     gender-neutral proposals, 84 have unisex=true and 26 unisex=false (the
--     import tagged them anyway). All 62 open wheelchair-accessible proposals
--     have accessible=true. The flag decides: true -> apply, false -> reject.
--   * venues with category 'cruising' whose import carries `cruising` /
--     `cruising-area` (40 + 5 open): the category already makes that claim.
--   * event kink tags from the catalogue linker (origin catalogue-source-copy).
--     Hand-read false positives: rubber on the band "Rubber Dots" and on a
--     tape-measure product list, sneakers on foam-party blurbs ("bass running
--     through your sneakers"), piss-play on a beach "watersports" blurb and on
--     "piss off". Rule: the tag term must be a standalone token in the title or
--     the matched excerpt, else reject. rubber / sneakers / piss-play must be
--     in the TITLE; an excerpt-only mention is rejected (45 rows). sex-swing is
--     NOT on that list: all 3 open rows are excerpt-only mentions of real slings
--     ("reserve a sling", "two sling rooms"), so they stay for a human.
--     Leather (72 excerpt-only) stays for a human: too mixed to decide.
-- Everything else is unchanged and still goes to the human queue.
--
-- MECHANISM: one verdict function, api_private.entity_tag_machine_verdict,
-- read in two places:
--   1. queue_entity_tag: a 'reject' verdict stores the proposal as rejected
--      (machine_tag_verdict:v1) instead of pending. Human decisions and held
--      rows are never overwritten.
--   2. entity_tags_before_write: an imported tag with an 'apply' verdict is
--      kept on the entity instead of being queued, and any open proposal for it
--      is closed as auto_approved.
-- Tags are only ever kept from the entity's own import; nothing new is derived.

select set_config('app.actor', 'migration:99991798199113_machine_decided_entity_tags', true);

-- ---------------------------------------------------------------------------
-- A. The verdict.
-- ---------------------------------------------------------------------------
create or replace function api_private.entity_tag_machine_verdict(
  p_type text, p_id uuid, p_tag_id uuid, p_metadata jsonb)
returns text
language plpgsql
stable
security definer
set search_path to ''
as $$
declare
  v_slug text;
  v_cat text;
  v_flag text;
  v_n integer;
  v_all boolean;
  v_any boolean;
  v_title text;
  v_term text;
  v_origin text := p_metadata->>'origin';
begin
  if p_tag_id is null then return null; end if;
  select slug into v_slug from public.unified_tags where id = p_tag_id;
  if v_slug is null then return null; end if;

  if p_type = 'venue' then
    select category into v_cat from public.venues where id = p_id;

    -- refuge-restrooms flags decide the two restroom facts.
    if v_cat = 'toilet' and v_slug in ('gender-neutral', 'wheelchair-accessible') then
      v_flag := case v_slug when 'gender-neutral' then 'unisex' else 'accessible' end;
      select count(*), bool_and((vs.payload#>>array['raw', v_flag])::boolean),
             bool_or((vs.payload#>>array['raw', v_flag])::boolean)
        into v_n, v_all, v_any
        from public.venue_sources vs
       where vs.venue_id = p_id and vs.source_slug = 'refuge-restrooms'
         and jsonb_typeof(vs.payload#>array['raw', v_flag]) = 'boolean';
      if v_n = 0 then return null; end if;
      if v_all then return 'apply'; end if;
      if not v_any then return 'reject'; end if;
      return null;
    end if;

    -- The category already publishes the claim the imported tag makes.
    if v_cat = 'cruising' and v_slug in ('cruising', 'cruising-area') and v_origin = 'imported-tag' then
      return 'apply';
    end if;
    return null;
  end if;

  if p_type = 'event' and v_origin = 'catalogue-source-copy'
     and exists (select 1 from public.kink_filter_terms k where k.tag_id = p_tag_id) then
    select title into v_title from public.events where id = p_id;
    v_term := case v_slug
      when 'piss-play' then 'piss[- ]?play|piss'
      when 'sex-swing' then 'sex[- ]?swings?|slings?'
      else regexp_replace(replace(v_slug, '-', '[- ]?'), 's$', '') || '(s|''s)?' end;
    if coalesce(v_title, '') ~* ('\m(' || v_term || ')\M') then return null; end if;
    if v_slug not in ('rubber', 'sneakers', 'piss-play')
       and coalesce(p_metadata->>'excerpt', '') ~* ('\m(' || v_term || ')\M') then
      return null;
    end if;
    return 'reject';
  end if;

  return null;
end
$$;
revoke all on function api_private.entity_tag_machine_verdict(text, uuid, uuid, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- B. queue_entity_tag: a 'reject' verdict is stored as rejected, not pending.
--    Patched in place at one anchor so the reviewed body is not restated.
-- ---------------------------------------------------------------------------
do $patch$
declare
  v_src text;
  v_anchor constant text := 'BEGIN
 IF p_metadata->>''origin'' IN (''imported-tag'',''catalogue-source-copy'')';
  v_block constant text := $blk$BEGIN
 -- Proposals the source itself contradicts never reach the human queue.
 IF api_private.entity_tag_machine_verdict(p_type,p_id,p_tag_id,p_metadata)='reject' THEN
  INSERT INTO public.tag_suggestions(entity_type,entity_id,tag_id,suggested_tag_name,source,status,confidence,reason,reviewed_at,metadata)
  VALUES(p_type,p_id,p_tag_id,p_label,'entity-tag-rules-v1','rejected',1,'Contradicted by source',now(),
   coalesce(p_metadata,'{}')||jsonb_build_object('review_resolution',jsonb_build_object('policy','machine_tag_verdict:v1',
    'verdict','reject','at',now(),'human_reviewed',false)))
  ON CONFLICT (entity_id,entity_type,suggested_tag_name) DO UPDATE
  SET status='rejected',reviewed_at=now(),reason=excluded.reason,metadata=excluded.metadata
  WHERE tag_suggestions.source='entity-tag-rules-v1' AND tag_suggestions.reviewed_by IS NULL
   AND tag_suggestions.status IN ('pending','rejected')
   AND NOT(coalesce(tag_suggestions.metadata,'{}') ?| ARRAY['manual_hold','manual_review_required','requires_confirm','force_review','human_reviewed','governance_resolution','hard_blocker']);
  RETURN;
 END IF;
$blk$;
begin
  -- functiondef-assert-ok: the idempotency check and the anchor count must run on the same raw source that replace() rewrites and executes.
  v_src := pg_get_functiondef('api_private.queue_entity_tag(text,uuid,uuid,text,jsonb)'::regprocedure);
  if position('entity_tag_machine_verdict' in v_src) > 0 then
    raise notice 'queue_entity_tag already reads entity_tag_machine_verdict';
    return;
  end if;
  if (length(v_src) - length(replace(v_src, v_anchor, ''))) / length(v_anchor) <> 1 then
    raise exception 'queue_entity_tag: anchor not found exactly once';
  end if;
  execute replace(v_src, v_anchor, v_block || ' IF p_metadata->>''origin'' IN (''imported-tag'',''catalogue-source-copy'')');
end
$patch$;

-- ---------------------------------------------------------------------------
-- C. entity_tags_before_write: an imported tag with an 'apply' verdict stays
--    on the entity and closes its open proposal.
-- ---------------------------------------------------------------------------
do $patch$
declare
  v_src text;
  v_anchor constant text := '   ELSIF v_id IS NULL OR NOT EXISTS(';
  v_block constant text := $blk$   ELSIF v_id IS NOT NULL AND NOT v_manual
     AND NOT EXISTS(SELECT 1 FROM public.tag_suggestions q WHERE q.entity_id=NEW.id
       AND q.entity_type IN (v_type,TG_TABLE_NAME) AND q.tag_id=v_id AND q.status='rejected')
     AND api_private.entity_tag_machine_verdict(v_type,NEW.id,v_id,jsonb_build_object('origin','imported-tag'))='apply' THEN
     v_out:=array_append(v_out,v_slug);
     v_evidence:=v_evidence||jsonb_build_object(v_slug,jsonb_build_object('source_url',v_url,'raw_label',v_tag,
       'origin','machine-verdict','fingerprint',md5(coalesce(v_url,'')||'|'||v_tag)));
     UPDATE public.tag_suggestions SET status='auto_approved',reviewed_at=now(),
       metadata=coalesce(metadata,'{}')||jsonb_build_object('review_resolution',jsonb_build_object(
         'policy','machine_tag_verdict:v1','verdict','apply','at',now(),'human_reviewed',false))
      WHERE entity_id=NEW.id AND entity_type IN (v_type,TG_TABLE_NAME) AND tag_id=v_id
        AND source='entity-tag-rules-v1' AND status='pending' AND reviewed_by IS NULL;
$blk$;
begin
  -- functiondef-assert-ok: the idempotency check and the anchor count must run on the same raw source that replace() rewrites and executes.
  v_src := pg_get_functiondef('api_private.entity_tags_before_write()'::regprocedure);
  if position('entity_tag_machine_verdict' in v_src) > 0 then
    raise notice 'entity_tags_before_write already reads entity_tag_machine_verdict';
    return;
  end if;
  if (length(v_src) - length(replace(v_src, v_anchor, ''))) / length(v_anchor) <> 1 then
    raise exception 'entity_tags_before_write: anchor not found exactly once';
  end if;
  execute replace(v_src, v_anchor, v_block || v_anchor);
end
$patch$;

-- ---------------------------------------------------------------------------
-- D. Disposition of the proposals already open.
--    apply: put the tag back on the entity through the tag writer (legacy
--    mode, as run_entity_tag_field_backfill does), then close the proposal.
--    reject: close as rejected; entity_tag_review_changed cleans the entity.
--    A row the writer refuses (e.g. a safety-gated guard) stays open and is
--    counted, it is not forced.
-- ---------------------------------------------------------------------------
do $dispose$
declare
  r record;
  v_applied integer := 0;
  v_rejected integer := 0;
  v_failed integer := 0;
  v_prior text := coalesce(current_setting('app.entity_tag_mode', true), '');
begin
  for r in
    select s.id, s.entity_type, s.entity_id, s.tag_id, t.slug,
           api_private.entity_tag_machine_verdict(s.entity_type, s.entity_id, s.tag_id, s.metadata) verdict
      from public.tag_suggestions s
      join public.unified_tags t on t.id = s.tag_id
     where s.source = 'entity-tag-rules-v1' and s.status = 'pending' and s.reviewed_by is null
       and s.entity_type in ('venue', 'event')
       and not (coalesce(s.metadata, '{}') ?| array['manual_hold','manual_review_required','requires_confirm',
         'force_review','human_reviewed','governance_resolution','hard_blocker'])
  loop
    continue when r.verdict is null;
    begin
      if r.verdict = 'reject' then
        update public.tag_suggestions set status = 'rejected', reviewed_at = now(), reason = 'Contradicted by source',
          metadata = coalesce(metadata, '{}') || jsonb_build_object('review_resolution', jsonb_build_object(
            'policy', 'machine_tag_verdict:v1', 'verdict', 'reject', 'at', now(), 'human_reviewed', false))
         where id = r.id;
        v_rejected := v_rejected + 1;
      elsif r.entity_type = 'venue' then
        perform set_config('app.entity_tag_mode', 'legacy', true);
        update public.venues set tags = array(select distinct x from unnest(coalesce(tags, '{}') || r.slug) x)
         where id = r.entity_id;
        perform set_config('app.entity_tag_mode', v_prior, true);
        if not exists (select 1 from public.venues where id = r.entity_id and r.slug = any(tags)) then
          raise exception 'tag writer did not keep %', r.slug;
        end if;
        update public.tag_suggestions set status = 'auto_approved', reviewed_at = now(),
          metadata = coalesce(metadata, '{}') || jsonb_build_object('review_resolution', jsonb_build_object(
            'policy', 'machine_tag_verdict:v1', 'verdict', 'apply', 'at', now(), 'human_reviewed', false))
         where id = r.id and status = 'pending';
        v_applied := v_applied + 1;
      end if;
    exception when others then
      perform set_config('app.entity_tag_mode', v_prior, true);
      v_failed := v_failed + 1;
      raise notice 'machine tag verdict: % % (%) not disposed: %', r.verdict, r.slug, r.id, sqlerrm;
    end;
  end loop;

  -- Unreviewed gender-neutral already on a refuge toilet whose source says
  -- unisex=false (5 rows, legacy assignments): record the rejection as a
  -- pending -> rejected transition so entity_tag_review_changed removes the
  -- tag and the row stays a tombstone the importer cannot re-add.
  for r in
    select v.id, t.id tag_id from public.venues v
    join public.unified_tags t on t.slug = 'gender-neutral' and t.status = 'active'
    where v.category = 'toilet' and 'gender-neutral' = any(v.tags)
      and api_private.entity_tag_machine_verdict('venue', v.id, t.id, '{"origin":"imported-tag"}') = 'reject'
      and not exists (select 1 from public.unified_tag_assignments a where a.entity_id = v.id and a.tag_id = t.id
        and a.reviewed_at is not null)
      and not exists (select 1 from public.tag_suggestions s where s.entity_id = v.id and s.entity_type = 'venue'
        and s.suggested_tag_name = 'gender-neutral')
  loop
    insert into public.tag_suggestions(entity_type, entity_id, tag_id, suggested_tag_name, source, status, confidence, reason, metadata)
    values ('venue', r.id, r.tag_id, 'gender-neutral', 'entity-tag-rules-v1', 'pending', 1, 'Contradicted by source',
      jsonb_build_object('origin', 'imported-tag', 'raw_label', 'gender-neutral'));
    update public.tag_suggestions set status = 'rejected', reviewed_at = now(),
      metadata = metadata || jsonb_build_object('review_resolution', jsonb_build_object(
        'policy', 'machine_tag_verdict:v1', 'verdict', 'reject', 'at', now(), 'human_reviewed', false))
     where entity_id = r.id and entity_type = 'venue' and suggested_tag_name = 'gender-neutral';
    v_rejected := v_rejected + 1;
  end loop;

  -- Single-member worklist cases for decided proposals.
  update public.admin_review_cases c set active = false, updated_at = now()
   where c.active and c.family = 'record' and c.item->>'queue_type' = 'tags'
     and case when jsonb_typeof(c.members) = 'array' then jsonb_array_length(c.members) = 1 else false end
     and exists (select 1 from public.tag_suggestions s where 'tags:' || s.id = c.case_key
       and s.status in ('rejected', 'auto_approved')
       and s.metadata#>>'{review_resolution,policy}' = 'machine_tag_verdict:v1');

  raise notice 'machine tag verdict: applied %, rejected %, failed %', v_applied, v_rejected, v_failed;
end
$dispose$;

-- ---------------------------------------------------------------------------
-- E. Postconditions.
-- ---------------------------------------------------------------------------
do $verify$
declare v_bad integer;
begin
  -- P1: no open proposal the source contradicts.
  select count(*) into v_bad from public.tag_suggestions s
   where s.source = 'entity-tag-rules-v1' and s.status = 'pending' and s.reviewed_by is null
     and not (coalesce(s.metadata, '{}') ?| array['manual_hold','manual_review_required','requires_confirm',
       'force_review','human_reviewed','governance_resolution','hard_blocker'])
     and api_private.entity_tag_machine_verdict(s.entity_type, s.entity_id, s.tag_id, s.metadata) = 'reject';
  if v_bad <> 0 then raise exception 'P1 failed: % contradicted proposals still open', v_bad; end if;

  -- P2: no gender-neutral on a refuge toilet whose source says unisex=false.
  select count(*) into v_bad from public.venues v
   where v.category = 'toilet' and 'gender-neutral' = any(v.tags)
     and exists (select 1 from public.venue_sources vs where vs.venue_id = v.id and vs.source_slug = 'refuge-restrooms'
       and vs.payload#>>'{raw,unisex}' = 'false')
     and not exists (select 1 from public.venue_sources vs where vs.venue_id = v.id and vs.source_slug = 'refuge-restrooms'
       and vs.payload#>>'{raw,unisex}' = 'true')
     and not exists (select 1 from public.unified_tag_assignments a join public.unified_tags t on t.id = a.tag_id
       where a.entity_id = v.id and t.slug = 'gender-neutral' and a.reviewed_at is not null);
  if v_bad <> 0 then raise exception 'P2 failed: % unisex=false toilets carry gender-neutral', v_bad; end if;

  -- P3: both producers read the verdict.
  if position('entity_tag_machine_verdict' in pg_get_functiondef('api_private.queue_entity_tag(text,uuid,uuid,text,jsonb)'::regprocedure)) = 0
     or position('entity_tag_machine_verdict' in pg_get_functiondef('api_private.entity_tags_before_write()'::regprocedure)) = 0 then
    raise exception 'P3 failed: a producer does not read entity_tag_machine_verdict';
  end if;

  -- P4: the measured excerpt-only sling rows are not rejected by the rule.
  if exists (select 1 from public.tag_suggestions s join public.unified_tags t on t.id = s.tag_id
     where t.slug = 'sex-swing' and s.metadata#>>'{review_resolution,policy}' = 'machine_tag_verdict:v1'
       and s.metadata->>'excerpt' ~* '\mslings?\M') then
    raise exception 'P4 failed: a sling mention was rejected';
  end if;
end
$verify$;
