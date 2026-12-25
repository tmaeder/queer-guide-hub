-- reconcile_source_event_formats raised "Unexpected event content mutation" on
-- 2026-12-25 16:27 (event 12a2670a, outxout, title format "social"), and that
-- failed review_automatic_resolution an hour after #7238 re-armed it.
--
-- Setting event_type now makes the entity-tag producer (trigger
-- api_private.entity_tags_before_write) derive a tag from the field: tags
-- [] -> ["social"] and enrichment_status.tagging_v1 records the evidence. The
-- reconciler's "nothing else changed" check predates that and rejects it.
-- Measured by repeating the update in a rolled-back transaction: no other
-- column and no other field_provenance key moved.
--
-- Fix: let tags and enrichment_status.tagging_v1 change; every other
-- enrichment_status key must still be unchanged.
set local lock_timeout = '5s';

do $patch$
declare
  d text;
  a1 text := $q$-'event_type'-'field_provenance'-'updated_at')$q$;
  a2 text := $q$then raise exception 'Unexpected event content mutation$q$;
begin
  d := regexp_replace(pg_get_functiondef('api_private.reconcile_source_event_formats(integer,boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  if position('''tagging_v1'' is distinct from' in d) > 0 then
    raise notice 'reconcile_source_event_formats already allows derived tags; skipping';
    return;
  end if;
  if (length(d) - length(replace(d, a1, ''))) / length(a1) <> 2
     or (length(d) - length(replace(d, a2, ''))) / length(a2) <> 1 then
    raise exception 'reconcile_source_event_formats guard contract changed';
  end if;
  d := replace(d, a1, $q$-'event_type'-'field_provenance'-'updated_at'-'tags'-'enrichment_status')$q$);
  d := replace(d, a2, $q$or coalesce(after_event->'enrichment_status','{}')-'tagging_v1' is distinct from coalesce(r.old_event->'enrichment_status','{}')-'tagging_v1'
   $q$ || a2);
  execute d;
end
$patch$;

do $verify$
declare d text;
begin
  d := regexp_replace(pg_get_functiondef('api_private.reconcile_source_event_formats(integer,boolean)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
  if (length(d) - length(replace(d, $q$'updated_at'-'tags'-'enrichment_status')$q$, ''))) / length($q$'updated_at'-'tags'-'enrichment_status')$q$) <> 2 then
    raise exception 'P1 failed: both sides must drop tags and enrichment_status';
  end if;
  if position($q$-'tagging_v1' is distinct from coalesce(r.old_event->'enrichment_status','{}')-'tagging_v1'$q$ in d) = 0 then
    raise exception 'P2 failed: non-tagging enrichment_status keys must stay guarded';
  end if;
end
$verify$;
