-- DM push: the queue holds ids only; the push is built and checked at send time,
-- and a new message wakes the sender job instead of waiting for the 5-minute cron.
--
-- notify_on_direct_message() wrote the sender's display name and the first 140
-- characters of the message into dm_push_queue, and nothing ever pruned it:
-- on 2026-12-23 it held 85 rows back to 2026-09-20, 14 with plaintext message
-- text. push-dispatcher re-checked only discreet mode at send time, not a block,
-- a mute or a deleted/expired message.
--
-- Now:
--   * the trigger writes (recipient_id, conversation_id, message_id) and NULL
--     name/preview, then enqueues one runtime job (dedupe key `dm_push`,
--     priority 5, one attempt) for push-dispatcher {"kind":"dm"}. A burst of
--     messages coalesces into the open job. Skipped while push_realtime is
--     disabled, so the kill switch still works.
--   * claim_dm_push_batch() builds the title/body from the live message and
--     profile when it claims, and sends nothing when: the message is deleted or
--     expired; the recipient left, muted, blocked or is blocked by the sender,
--     or has already read past the message; push is off or DND is on; or the
--     row is older than 1 hour (so a disabled-then-re-enabled dispatcher never
--     releases a backlog of stale pushes). Discreet recipients get NULL name
--     and preview, as before. The returned columns are unchanged, so the
--     dispatcher needs no change to stay correct.
--   * processed rows are deleted after 1 day; existing name/preview are cleared.
--
-- At-most-once is unchanged: the claim commits processed_at before sending,
-- and the job has max_attempts 1.
--
-- Lost wakeup: a message arriving while the job runs finds the dedupe key
-- taken. push-dispatcher claims again until the queue is empty, and the
-- push_realtime cron (every 5 minutes) remains the sweep for anything left.
--
-- Rollback: restore notify_on_direct_message and claim_dm_push_batch from
-- 99991796688741 / 20260620081327 (the new column is unused without them).

alter table public.dm_push_queue add column if not exists message_id uuid;

update public.dm_push_queue set sender_name = null, preview = null
 where sender_name is not null or preview is not null;

create or replace function public.job_enqueue_dm_push()
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare v_id bigint;
begin
  if exists (select 1 from public.admin_automations where slug = 'push_realtime' and not enabled) then
    return null;
  end if;
  insert into public.runtime_jobs (kind, dedupe_key, payload, max_attempts, lease_seconds, priority)
  values ('invoke_function', 'dm_push',
          jsonb_build_object('function', 'push-dispatcher', 'body', jsonb_build_object('kind', 'dm'),
                             'timeout_ms', 30000),
          1, 150, 5)
  on conflict (dedupe_key) where status in ('queued', 'running') and dedupe_key is not null
  do nothing
  returning id into v_id;
  return v_id;
end
$$;

revoke all on function public.job_enqueue_dm_push() from public, anon, authenticated;
grant execute on function public.job_enqueue_dm_push() to service_role;

do $patch$
declare
  v_src text;
  a1 constant text := $s$  INSERT INTO public.dm_push_queue (recipient_id, conversation_id, sender_name, preview)
  SELECT cp.user_id, NEW.conversation_id,
         CASE WHEN rp.privacy_settings->>'discreet_notifications' = 'true' THEN NULL
              ELSE COALESCE(v_sender, 'New message') END,
         CASE WHEN rp.privacy_settings->>'discreet_notifications' = 'true' THEN NULL
              ELSE v_preview END
  FROM public.conversation_participants cp
  LEFT JOIN public.profiles rp ON rp.user_id = cp.user_id
  WHERE cp.conversation_id = NEW.conversation_id
    AND cp.user_id <> NEW.sender_id
    AND COALESCE(cp.is_muted, false) = false;$s$;
  b1 constant text := $s$  -- Ids only: claim_dm_push_batch() builds the text at send time.
  INSERT INTO public.dm_push_queue (recipient_id, conversation_id, message_id)
  SELECT cp.user_id, NEW.conversation_id, NEW.id
  FROM public.conversation_participants cp
  WHERE cp.conversation_id = NEW.conversation_id
    AND cp.user_id <> NEW.sender_id
    AND COALESCE(cp.is_muted, false) = false;
  IF FOUND THEN
    PERFORM public.job_enqueue_dm_push();
  END IF;$s$;
  n int;
begin
  -- functiondef-assert-ok: anchor counts and the patched-marker check must run on the same raw source that replace() rewrites and executes; stripping comments could make them disagree.
  select pg_get_functiondef('public.notify_on_direct_message()'::regprocedure) into v_src;
  if position('public.job_enqueue_dm_push()' in v_src) > 0 then
    raise notice 'notify_on_direct_message already patched; skipping';
    return;
  end if;
  n := (length(v_src) - length(replace(v_src, a1, ''))) / length(a1);
  if n <> 1 then raise exception 'notify_on_direct_message: anchor matched % times', n; end if;
  execute replace(v_src, a1, b1);
end
$patch$;

create or replace function public.claim_dm_push_batch()
returns table(recipient_id uuid, conversation_id uuid, sender_name text, preview text)
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  delete from public.dm_push_queue q where q.processed_at < now() - interval '1 day';

  return query
  with pending as (
    select q.* from public.dm_push_queue q
    where q.processed_at is null
    for update skip locked
  ),
  marked as (
    update public.dm_push_queue set processed_at = now()
    where id in (select id from pending)
  ),
  latest as (
    select distinct on (p.recipient_id, p.conversation_id) p.*
    from pending p
    order by p.recipient_id, p.conversation_id, p.queued_at desc
  )
  select l.recipient_id, l.conversation_id,
         case when rp.privacy_settings->>'discreet_notifications' = 'true' then null
              else coalesce(sp.display_name, 'New message') end,
         case when rp.privacy_settings->>'discreet_notifications' = 'true' then null
              else case coalesce(m.message_type, 'text')
                when 'image' then '📷 Photo'
                when 'gif' then 'GIF'
                when 'sticker' then 'Sticker'
                when 'voice' then '🎤 Voice message'
                else case when m.ciphertext is not null then '🔒 New message'
                          else left(coalesce(m.content, ''), 140) end
              end end
  from latest l
  join public.messages m on m.id = l.message_id and m.conversation_id = l.conversation_id
  join public.profiles rp on rp.user_id = l.recipient_id
  join public.conversation_participants cp
    on cp.conversation_id = l.conversation_id and cp.user_id = l.recipient_id
  left join public.profiles sp on sp.user_id = m.sender_id
  where l.queued_at > now() - interval '1 hour'
    and m.deleted_at is null
    and (m.expires_at is null or m.expires_at > now())
    and m.sender_id <> l.recipient_id
    and not coalesce(cp.is_muted, false)
    and (cp.last_read_at is null or cp.last_read_at < m.created_at)
    and rp.dm_push_enabled = true
    and (rp.dnd_until is null or rp.dnd_until < now())
    and not public.is_blocked(l.recipient_id, m.sender_id);
end
$function$;

revoke all on function public.claim_dm_push_batch() from public, anon, authenticated;
grant execute on function public.claim_dm_push_batch() to service_role;

do $verify$
declare v_src text := (select prosrc from pg_proc where oid = 'public.notify_on_direct_message()'::regprocedure);
begin
  if position('public.job_enqueue_dm_push()' in v_src) = 0 then
    raise exception 'notify_on_direct_message was not patched';
  end if;
  if position('v_preview END' in v_src) > 0 then
    raise exception 'notify_on_direct_message still writes the preview into dm_push_queue';
  end if;
  if exists (select 1 from public.dm_push_queue where sender_name is not null or preview is not null) then
    raise exception 'dm_push_queue still holds sender names or previews';
  end if;
  if has_function_privilege('authenticated', 'public.claim_dm_push_batch()', 'execute')
     or has_function_privilege('anon', 'public.job_enqueue_dm_push()', 'execute') then
    raise exception 'dm push functions are callable by anon/authenticated';
  end if;
end
$verify$;
