-- DM push: put back the send-time checks that 99991798035325 dropped.
--
-- 99991798031916 (wave 2) made claim_dm_push_batch() send nothing when the
-- recipient blocked or is blocked by the sender, has already read past the
-- message, is the sender, or when the queue row is older than 1 hour. Two
-- hours later 99991798035325 (#7139) re-created the function from
-- 99991798027290 to drop the text columns, and that body has none of these
-- checks. This adds them to the current body; everything else stays as
-- 99991798035325 wrote it.
--
-- Rollback: re-run the claim_dm_push_batch() definition in 99991798035325.

do $patch$
declare
  v_src text;
  a1 constant text := $s$      and (m.expires_at is null or m.expires_at > now())
  )$s$;
  b1 constant text := $s$      and (m.expires_at is null or m.expires_at > now())
      and m.sender_id <> p.recipient_id
      and (cp.last_read_at is null or cp.last_read_at < m.created_at)
      and p.queued_at > now() - interval '1 hour'
      and not public.is_blocked(p.recipient_id, m.sender_id)
  )$s$;
  n int;
begin
  -- functiondef-assert-ok: anchor counts and the patched-marker check must run on the same raw source that replace() rewrites and executes; stripping comments could make them disagree.
  v_src := pg_get_functiondef('public.claim_dm_push_batch()'::regprocedure);
  if position('public.is_blocked(' in v_src) > 0 then
    raise notice 'claim_dm_push_batch already has the send-time checks; skipping';
    return;
  end if;
  n := (length(v_src) - length(replace(v_src, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'claim_dm_push_batch: anchor matched % times', n; end if;
  execute replace(v_src, a1, b1);
end
$patch$;

revoke all on function public.claim_dm_push_batch() from public, anon, authenticated;
grant execute on function public.claim_dm_push_batch() to service_role;

do $verify$
declare v_src text := (select prosrc from pg_proc where oid = 'public.claim_dm_push_batch()'::regprocedure);
begin
  if position('public.is_blocked(' in v_src) = 0
     or position('last_read_at' in v_src) = 0
     or position('interval ''1 hour''' in v_src) = 0 then
    raise exception 'claim_dm_push_batch is missing a send-time check';
  end if;
end
$verify$;
