-- outxout events follow a merged venue to its survivor at the source.
--
-- This is the producer behind the events found on merged venues. The
-- "Anthem Orlando" duplicate was merged on 2026-11-22; on 2026-11-25 three
-- outxout events were committed onto the merged-away row. outxout_commit_batch
-- resolves an event's venue through its own mapping table
-- (outxout_sync_entities: 'venue/<slug>' -> target_id) and writes that id into
-- the staging row before commit_event_staging_item runs. The venue merge core
-- never touches that table, so the mapping kept pointing at the dead row.
-- Measured on prod 2026-12-19: 214 of 3,217 venue mappings point at a merged
-- venue, so every later outxout event at one of those venues would have been
-- attached to it.
--
-- 99991797671582 already redirects any events.venue_id write to the survivor.
-- This makes the producer itself correct, so it does not depend on that guard:
-- the mapped id is followed through duplicate_of_id (5 hops) when it is read.
-- The mapping rows are left as they are, because rewriting them would make a
-- later unmerge_venues leave them pointing at the wrong row.

do $patch$
declare
  v_src text := pg_get_functiondef('public.outxout_commit_batch(uuid,integer)'::regprocedure);
  v_anchor text := E'    select target_id into oid from outxout_sync_entities where source_entity_id=''venue/''||(n->''metadata''->>''source_venue_slug'') and target_table=''venues'';\n';
  v_follow text := E'    for hop in 1..5 loop\n     exit when oid is null or not exists(select 1 from venues where id=oid and duplicate_of_id is not null);\n     select duplicate_of_id into oid from venues where id=oid;\n    end loop;\n';
  v_n int;
begin
  if position(v_follow in v_src) > 0 then
    return;
  end if;
  v_n := (length(v_src) - length(replace(v_src, v_anchor, ''))) / length(v_anchor);
  if v_n <> 1 then
    raise exception 'outxout_commit_batch: expected the venue mapping lookup exactly once, found %', v_n;
  end if;
  execute replace(v_src, v_anchor, v_anchor || v_follow);
end
$patch$;

do $verify$
declare v_src text := regexp_replace(pg_get_functiondef('public.outxout_commit_batch(uuid,integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g');
begin
  if position('exit when oid is null or not exists(select 1 from venues where id=oid and duplicate_of_id is not null)' in v_src) = 0 then
    raise exception 'P1 failed: outxout_commit_batch does not follow merged venues';
  end if;
  if position('select duplicate_of_id into oid from venues where id=oid' in v_src)
     < position('select target_id into oid from outxout_sync_entities' in v_src) then
    raise exception 'P2 failed: the merge walk must run after the mapping lookup';
  end if;
end
$verify$;
