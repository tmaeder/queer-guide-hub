-- DM push queue, step 3 of 3: retention.
--
-- claim_dm_push_batch() marks rows processed and never deletes them, and no
-- retention job covered the table. purge_expired_messages() (cron every 5
-- minutes) now also deletes queue rows processed more than 24 hours ago and
-- rows still unprocessed after 7 days. Delivery is at-most-once, so a
-- processed row is never read again.
--
-- The function is patched with an exactly-once anchor instead of restated, so
-- the rest of its body stays as applied.
--
-- Rollback: remove the dm_push_queue delete block from purge_expired_messages()
-- (re-run this file's replace in reverse).

do $$
declare
  v_def text := pg_get_functiondef('public.purge_expired_messages(integer)'::regprocedure);
  v_from text := $a$  return jsonb_build_object('deleted', v_deleted);$a$;
  v_to text := $b$  delete from public.dm_push_queue q
   where q.id in (
     select id from public.dm_push_queue
      where (processed_at is not null and processed_at < now() - interval '24 hours')
         or (processed_at is null and queued_at < now() - interval '7 days')
      limit 5000);
  get diagnostics v_queue = row_count;

  return jsonb_build_object('deleted', v_deleted, 'dm_push_queue', v_queue);$b$;
begin
  if position('dm_push_queue' in regexp_replace(v_def, '--[^' || chr(10) || ']*', '', 'g')) > 0 then
    return; -- already patched
  end if;
  if (length(v_def) - length(replace(v_def, v_from, ''))) / length(v_from) <> 1 then
    raise exception 'purge_expired_messages: return anchor not found exactly once';
  end if;
  v_def := replace(v_def, v_from, v_to);
  v_def := replace(v_def, E'  v_convs uuid[];\n', E'  v_convs uuid[];\n  v_queue integer;\n');
  if position('v_queue integer' in v_def) = 0 then
    raise exception 'purge_expired_messages: declare anchor not found';
  end if;
  execute v_def;
end $$;

do $$
begin
  if position('dm_push_queue' in regexp_replace(pg_get_functiondef('public.purge_expired_messages(integer)'::regprocedure), '--[^' || chr(10) || ']*', '', 'g')) = 0 then
    raise exception 'P1 failed: purge_expired_messages does not purge dm_push_queue';
  end if;
end $$;
