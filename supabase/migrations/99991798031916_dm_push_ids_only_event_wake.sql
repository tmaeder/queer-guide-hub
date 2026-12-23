-- DM push: a new message wakes the sender job, and the send-time check also
-- refuses blocked, already-read and stale pushes.
--
-- 99991798027290..27299 (#7125) already made dm_push_queue ids-only, made
-- claim_dm_push_batch() build the text from the live message, and added
-- retention. This adds what that left open:
--   * notify_on_direct_message() enqueues one runtime job (dedupe key
--     `dm_push`, priority 5, one attempt) for push-dispatcher {"kind":"dm"}
--     after it queues recipients, so a push goes out within the 30 s tick
--     instead of the 5-minute cron. A burst coalesces into the open job.
--     Skipped while push_realtime is disabled, so the kill switch still works.
--   * claim_dm_push_batch() also sends nothing when the recipient blocked or
--     is blocked by the sender, has already read past the message, is the
--     sender, or when the row is older than 1 hour (a disabled-then-re-enabled
--     dispatcher never releases a backlog of stale pushes). Rows without a
--     message_id (from before #7125) are no longer sent. Discreet recipients
--     still get NULL name and preview; the returned columns are unchanged.
--
-- At-most-once is unchanged: the claim commits processed_at before sending,
-- and the job has max_attempts 1.
--
-- Lost wakeup: a message arriving while the job runs finds the dedupe key
-- taken. push-dispatcher claims again until the queue is empty, and the
-- push_realtime cron (every 5 minutes) remains the sweep for anything left.
--
-- Rollback: restore notify_on_direct_message and claim_dm_push_batch from
-- 99991798027295 / 99991798027290, then drop job_enqueue_dm_push().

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
  a1 constant text := $s$    and rp.dm_push_enabled = true;

  return new;$s$;
  b1 constant text := $s$    and rp.dm_push_enabled = true;

  if found then
    perform public.job_enqueue_dm_push();
  end if;

  return new;$s$;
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
  if has_function_privilege('authenticated', 'public.claim_dm_push_batch()', 'execute')
     or has_function_privilege('anon', 'public.job_enqueue_dm_push()', 'execute') then
    raise exception 'dm push functions are callable by anon/authenticated';
  end if;
end
$verify$;
