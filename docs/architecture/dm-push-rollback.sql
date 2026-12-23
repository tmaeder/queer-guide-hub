-- Rollback for the DM push queue change (99991798027290 / 99991798027295).
-- These are the production bodies of notify_on_direct_message() and
-- claim_dm_push_batch() as they were before that change, read with
-- pg_get_functiondef() on 2026-12-23. Running this file restores the old
-- behaviour, which copies message text into dm_push_queue and notifications.

CREATE OR REPLACE FUNCTION public.notify_on_direct_message()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_sender text;
  v_preview text;
BEGIN
  -- Keep the rail fresh (nothing else maintains these columns).
  UPDATE public.conversations
     SET last_message_id = NEW.id,
         last_message_at = NEW.created_at,
         updated_at = now()
   WHERE id = NEW.conversation_id;

  -- System messages never notify.
  IF COALESCE(NEW.message_type, 'text') = 'system' THEN
    RETURN NEW;
  END IF;

  SELECT display_name INTO v_sender FROM public.profiles WHERE user_id = NEW.sender_id;
  v_preview := CASE COALESCE(NEW.message_type, 'text')
    WHEN 'image' THEN '📷 Photo'
    WHEN 'gif' THEN 'GIF'
    WHEN 'sticker' THEN 'Sticker'
    WHEN 'voice' THEN '🎤 Voice message'
    ELSE CASE WHEN NEW.ciphertext IS NOT NULL THEN '🔒 New message'
                     ELSE left(COALESCE(NEW.content, ''), 140) END
  END;

  -- In-app notifications (deduped per conversation)
  INSERT INTO public.notifications (user_id, type, title, content, action_url, related_id, read)
  SELECT cp.user_id, 'dm', COALESCE(v_sender, 'New message'), v_preview,
         '/messages?conversation=' || NEW.conversation_id::text,
         NEW.conversation_id, false
  FROM public.conversation_participants cp
  WHERE cp.conversation_id = NEW.conversation_id
    AND cp.user_id <> NEW.sender_id
    AND COALESCE(cp.is_muted, false) = false
  ON CONFLICT (user_id, related_id) WHERE type = 'dm'
  DO UPDATE SET content = EXCLUDED.content, title = EXCLUDED.title,
                action_url = EXCLUDED.action_url, read = false,
                created_at = now(), updated_at = now();

  -- Enqueue web push for the same recipients
  INSERT INTO public.dm_push_queue (recipient_id, conversation_id, sender_name, preview)
  SELECT cp.user_id, NEW.conversation_id,
         CASE WHEN rp.privacy_settings->>'discreet_notifications' = 'true' THEN NULL
              ELSE COALESCE(v_sender, 'New message') END,
         CASE WHEN rp.privacy_settings->>'discreet_notifications' = 'true' THEN NULL
              ELSE v_preview END
  FROM public.conversation_participants cp
  LEFT JOIN public.profiles rp ON rp.user_id = cp.user_id
  WHERE cp.conversation_id = NEW.conversation_id
    AND cp.user_id <> NEW.sender_id
    AND COALESCE(cp.is_muted, false) = false;

  RETURN NEW;
END $function$
;

CREATE OR REPLACE FUNCTION public.claim_dm_push_batch()
 RETURNS TABLE(recipient_id uuid, conversation_id uuid, sender_name text, preview text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  RETURN QUERY
  WITH pending AS (
    SELECT q.* FROM public.dm_push_queue q
    WHERE q.processed_at IS NULL
    FOR UPDATE SKIP LOCKED
  ),
  marked AS (
    UPDATE public.dm_push_queue SET processed_at = now()
    WHERE id IN (SELECT id FROM pending)
  )
  SELECT DISTINCT ON (p.recipient_id, p.conversation_id)
    p.recipient_id, p.conversation_id, p.sender_name, p.preview
  FROM pending p
  JOIN public.profiles pr ON pr.user_id = p.recipient_id
  WHERE pr.dm_push_enabled = true
    AND (pr.dnd_until IS NULL OR pr.dnd_until < now())
  ORDER BY p.recipient_id, p.conversation_id, p.queued_at DESC;
END $function$
;
