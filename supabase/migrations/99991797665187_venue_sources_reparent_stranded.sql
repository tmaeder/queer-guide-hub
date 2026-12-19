-- Move venue_sources off merged-away venues onto each row's final survivor.
--
-- Measured on prod 2026-12-18: 9,126 venue_sources rows sit on venues whose
-- duplicate_of_id is set. 9,125 of them belong to merges with no
-- venue_merge_audit row and the rest predate the current merge core; today's
-- _venue_merge_core moves every source (its not-exists guard compares the
-- globally unique (source_slug, source_entity_id), so it can never match).
-- The rows are dormant (no last_seen_at after 2026-05) but they keep their
-- provenance, consensus votes and category evidence off the venue a reader
-- sees, and they make content_identity_audit's sources_on_merged_records
-- permanently non-zero. All 9,126 resolve to a survivor (6,114 venues, 596
-- of them closed or archived; a closed survivor is still the canonical row).
--
-- Moving a source fires refresh_venue_primary_category_source, which re-derives
-- the survivor's category from its sources. A 300-row dry run changed 8 of 296
-- survivors, and they show why that must not ride along on a provenance move:
-- "Lion World" cruising -> bar, "Parad'x" sauna -> shop, "Aloka Club" club ->
-- shop, all from stale April payloads. So:
--   1. The trigger skips while app.venue_source_reparent is set (transaction-
--      local, set only by the function below).
--   2. The trigger never moves a venue OUT of 'cruising'. It already refused to
--      move one IN; out was open. venues.safety_gated includes
--      category = 'cruising' in every country, so an automatic cruising -> bar
--      un-gates a cruising venue for anonymous readers wherever the country is
--      not criminalising. That holds for ordinary merges too, not just this
--      backfill.
-- The other venue_sources triggers (quality recompute queue, business contract
-- invalidation, cruising gate flag) are cheap and correct for the survivor, so
-- they run as they do for any merge.
--
-- Rows move in batches because the per-row triggers cost ~0.1s each; nothing
-- here runs at apply time on an empty database. Each move is logged so it can
-- be put back: update venue_sources s set venue_id = l.from_venue_id from
-- api_private.venue_source_reparent_log l where s.id = l.source_id.

create or replace function public.refresh_venue_primary_category_source()
 returns trigger
 language plpgsql
 set search_path to ''
as $function$
DECLARE v public.venues%ROWTYPE; categories text[]; sources text[]; citations jsonb; decision jsonb;
BEGIN
  IF coalesce(current_setting('app.venue_source_reparent',true),'')='on' THEN RETURN NEW; END IF;
  IF NEW.payload->'normalized'->>'entityType'='event' THEN RETURN NEW; END IF;
  SELECT * INTO v FROM public.venues WHERE id=NEW.venue_id;
  IF NOT FOUND OR v.duplicate_of_id IS NOT NULL OR v.closed_at IS NOT NULL OR v.review_status='archived'
    OR v.verified_by IS NOT NULL OR v.category='cruising'
    OR (coalesce(v.enrichment_status->'category_backfill' ? 'decided_at',false)
      AND coalesce(v.enrichment_status->'category_backfill'->>'decided_by','human')<>'internal')
    OR EXISTS(SELECT 1 FROM public.entity_review_queue q WHERE q.entity_type='venue'
      AND q.entity_id=v.id AND q.field='category' AND q.status IN ('approved','rejected'))
  THEN RETURN NEW; END IF;
  SELECT array_agg(DISTINCT c) FILTER(WHERE c IS NOT NULL),
    array_agg(DISTINCT s.source_slug ORDER BY s.source_slug),
    jsonb_agg(jsonb_build_object('source',s.source_slug,'url',s.source_url,'category',c,'payload_hash',s.payload_hash)
      ORDER BY s.source_slug,s.source_url,s.payload_hash)
  INTO categories,sources,citations
  FROM public.venue_sources s CROSS JOIN LATERAL public.venue_source_category(s.source_slug,s.payload) c
  WHERE s.venue_id=v.id AND public.venue_category_source_matches(v.country,v.latitude,v.longitude,s.payload);
  decision:=public.resolve_venue_primary_category(v.name,v.category,categories,sources);
  IF decision->>'category' IS NOT NULL AND decision->>'category'<>'cruising'
    AND decision->>'category'<>v.category THEN
    UPDATE public.venues target SET category=decision->>'category',
      enrichment_status=jsonb_set(coalesce(target.enrichment_status,'{}'::jsonb),'{category_reconcile}',
        jsonb_build_object('from',v.category,'to',decision->>'category','suggested',decision->>'category',
          'source','primary_category_v2','basis',decision->>'basis','status','applied',
          'citations',citations,'checked_at',now()))
    WHERE target.id=v.id AND target.category=v.category;
    UPDATE public.entity_review_queue q SET status='superseded'
    WHERE q.entity_type='venue' AND q.entity_id=v.id AND q.field='category' AND q.status='open';
  END IF;
  RETURN NEW;
END;
$function$;

create table if not exists api_private.venue_source_reparent_log (
  source_id uuid primary key,
  from_venue_id uuid not null,
  to_venue_id uuid not null,
  moved_at timestamptz not null default now()
);
revoke all on api_private.venue_source_reparent_log from public, anon, authenticated;

create or replace function api_private.reparent_stranded_venue_sources(p_batch integer default 300)
 returns jsonb
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare v_moved int; v_left int;
begin
  perform set_config('app.venue_source_reparent', 'on', true);
  with recursive chain as (
    select s.id sid, s.venue_id origin, v.duplicate_of_id nxt, 1 hop
    from public.venue_sources s join public.venues v on v.id = s.venue_id
    where v.duplicate_of_id is not null
    union all
    select c.sid, c.origin, v.duplicate_of_id, c.hop + 1
    from chain c join public.venues v on v.id = c.nxt
    where c.nxt is not null and c.hop < 10
  ), target as (
    -- the last hop whose pointer is null is the survivor; a cycle never gets one
    -- and is left in place rather than moved somewhere arbitrary
    select distinct on (c.sid) c.sid, c.origin, p.id survivor
    from chain c join public.venues p on p.id = c.nxt
    where p.duplicate_of_id is null
    order by c.sid, c.hop
    limit greatest(p_batch, 1)
  ), logged as (
    insert into api_private.venue_source_reparent_log (source_id, from_venue_id, to_venue_id)
    select sid, origin, survivor from target
    on conflict (source_id) do update set from_venue_id = excluded.from_venue_id,
      to_venue_id = excluded.to_venue_id, moved_at = now()
    returning source_id, to_venue_id
  )
  update public.venue_sources s set venue_id = l.to_venue_id
  from logged l where s.id = l.source_id;
  get diagnostics v_moved = row_count;
  perform set_config('app.venue_source_reparent', '', true);

  select count(*) into v_left from public.venue_sources s
  join public.venues v on v.id = s.venue_id where v.duplicate_of_id is not null;
  return jsonb_build_object('moved', v_moved, 'remaining', v_left);
end
$function$;
revoke all on function api_private.reparent_stranded_venue_sources(integer) from public, anon, authenticated;

do $verify$
declare v_trg text := regexp_replace(pg_get_functiondef('public.refresh_venue_primary_category_source()'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
begin
  if position($a$current_setting('app.venue_source_reparent',true)$a$ in v_trg) = 0 then
    raise exception 'P1 failed: category trigger does not honour the reparent flag';
  end if;
  if position($a$OR v.category='cruising'$a$ in v_trg) = 0 then
    raise exception 'P2 failed: category trigger can still move a venue out of cruising';
  end if;
end
$verify$;
