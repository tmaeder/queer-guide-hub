-- Search: an entity that becomes safety_gated leaves anonymous search at once.
--
-- When a venue, event, organization, hotel, queer village or landmark becomes
-- safety_gated (its country starts criminalising, or it is gated by hand),
-- search_documents_sync() only queued a reindex. search_documents.safety_gated
-- is refreshed when the drain rewrites the row: about a minute normally, and
-- hours while the drain works through a backlog (400 rows per minute, oldest
-- first; 2,634 budget stops on record). Until then anonymous search returned
-- the entity, with search_documents.geog still at its exact location although
-- the entity's own coordinates had already been moved to the city centroid
-- (gated_location_private).
--
-- Now the same trigger, on a false -> true flip, sets the search row's
-- safety_gated = true and geog = NULL in the same transaction. The queued
-- reindex still rewrites the row in full afterwards. A true -> false flip is
-- not urgent and still waits for the drain. recompute_safety_gated_for_country()
-- updates the entities row by row, so a country flip reaches search with it.
--
-- Not covered here: detail pages stay in the edge cache for up to 300 s
-- (functions/_lib/detailCache.ts), and other takedowns (archived, draft,
-- merged) still go through the queue.
--
-- Rollback: remove the inserted block (restore search_documents_sync from
-- 99991798029226).

do $patch$
declare
  v_src text;
  a1 constant text := E'  begin\n    insert into public.search_reindex_queue (entity_type, entity_id)';
  b1 constant text :=
       E'  -- Gating is a safety change: hide the search row now, not when the drain gets to it.\n'
    || E'  if tg_op = \'UPDATE\'\n'
    || E'     and tg_argv[0] in (\'venue\', \'event\', \'organization\', \'hotel\', \'queer_village\', \'landmark\')\n'
    || E'     and (to_jsonb(new)->>\'safety_gated\')::boolean is true\n'
    || E'     and (to_jsonb(old)->>\'safety_gated\')::boolean is not true then\n'
    || E'    update public.search_documents\n'
    || E'       set safety_gated = true, geog = null\n'
    || E'     where entity_type = tg_argv[0] and entity_id = new.id;\n'
    || E'  end if;\n'
    || a1;
  n int;
begin
  -- functiondef-assert-ok: anchor counts and the patched-marker check must run on the same raw source that replace() rewrites and executes; stripping comments could make them disagree.
  select pg_get_functiondef('public.search_documents_sync()'::regprocedure) into v_src;
  if position('set safety_gated = true, geog = null' in v_src) > 0 then
    raise notice 'search_documents_sync already hides gated rows; skipping';
    return;
  end if;
  n := (length(v_src) - length(replace(v_src, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'search_documents_sync: anchor matched % times', n; end if;
  execute replace(v_src, a1, b1);
end
$patch$;

do $verify$
begin
  if position('set safety_gated = true, geog = null' in (select prosrc from pg_proc
       where oid = 'public.search_documents_sync()'::regprocedure)) = 0 then
    raise exception 'search_documents_sync was not patched';
  end if;
end
$verify$;
