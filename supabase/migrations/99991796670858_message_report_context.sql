-- Report context: a reporter may attach up to 5 messages that came right before
-- the reported one, each verified the same way (message franking, or the
-- server's own copy for messages sent before encryption). Moderators see each
-- context message labelled verified or not.
--
-- report_message gains p_context jsonb: [{message_id, content, franking_key}].
-- The 5-argument version is DROPPED, not overloaded: PostgREST resolves by
-- argument name, and a call without p_context would match both (42725). The
-- client sends p_context only when the reporter chose to include context, so a
-- plain report works before and after this migration.

create or replace function public.message_evidence(
  m public.messages, p_content text, p_franking_key text)
returns jsonb
language plpgsql
stable
set search_path = public, extensions
as $$
declare
  v_text text;
  v_method text;
  v_verified boolean := false;
begin
  if m.ciphertext is null and coalesce(m.content, '') <> '' then
    -- Sent before encryption: the server holds the text itself.
    v_text := m.content;
    v_method := 'server_plaintext';
    v_verified := true;
  elsif p_content is not null then
    v_text := left(p_content, 4000);
    v_verified := m.franking_tag is not null
      and p_franking_key ~ '^[A-Za-z0-9+/]{43}=$'
      and encode(
            extensions.hmac(convert_to(m.conversation_id::text || '|' || m.sender_id::text || '|' || p_content, 'UTF8'),
                 decode(p_franking_key, 'base64'), 'sha256'),
            'base64') = m.franking_tag;
    v_method := case when v_verified then 'franking' else 'unverified' end;
  else
    v_method := 'none';
  end if;
  return jsonb_build_object(
    'message_id', m.id,
    'sender_id', m.sender_id,
    'sent_at', m.created_at,
    'message_type', coalesce(m.message_type, 'text'),
    'deleted', m.deleted_at is not null,
    'text', v_text,
    'verified', v_verified,
    'verification', v_method);
end;
$$;

revoke all on function public.message_evidence(public.messages, text, text) from public, anon, authenticated;

drop function if exists public.report_message(uuid, text, text, text, text);

create or replace function public.report_message(
  p_message_id uuid,
  p_reason text,
  p_details text default null,
  p_content text default null,
  p_franking_key text default null,
  p_context jsonb default null)
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  m public.messages%rowtype;
  c public.messages%rowtype;
  v_id uuid;
  v_reason text;
  v_evidence jsonb;
  v_context jsonb := '[]'::jsonb;
  item jsonb;
begin
  if v_uid is null then raise exception 'Must be signed in to report' using errcode = '42501'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason is required' using errcode = '22023'; end if;

  select * into m from public.messages where id = p_message_id;
  if not found or not public.is_conversation_participant(m.conversation_id, v_uid) then
    raise exception 'message not found' using errcode = '42501';
  end if;
  if m.sender_id = v_uid then raise exception 'cannot report your own message' using errcode = '22023'; end if;

  -- One open report per reporter and message; resubmitting returns it.
  select id into v_id from public.moderation_flags
   where content_type = 'message' and content_id = p_message_id
     and reporter_user_id = v_uid and status in ('OPEN', 'IN_REVIEW');
  if v_id is not null then return v_id; end if;

  if (select count(*) from public.moderation_flags
       where reporter_user_id = v_uid and created_at > now() - interval '1 day') >= 50 then
    raise exception 'too many reports today' using errcode = 'P0001';
  end if;

  if p_context is not null then
    if jsonb_typeof(p_context) <> 'array' or jsonb_array_length(p_context) > 5 then
      raise exception 'context: at most 5 messages' using errcode = '22023';
    end if;
    for item in select value from jsonb_array_elements(p_context) loop
      select * into c from public.messages
       where id = (item->>'message_id')::uuid
         -- only earlier messages of the same conversation
         and conversation_id = m.conversation_id
         and created_at <= m.created_at
         and id <> m.id;
      if not found then
        raise exception 'context: message is not earlier in this conversation' using errcode = '22023';
      end if;
      v_context := v_context || public.message_evidence(c, item->>'content', item->>'franking_key');
    end loop;
    -- oldest first, the way the conversation reads
    select coalesce(jsonb_agg(e order by (e->>'sent_at')::timestamptz), '[]'::jsonb)
      into v_context from jsonb_array_elements(v_context) e;
  end if;

  v_evidence := public.message_evidence(m, p_content, p_franking_key)
    || jsonb_build_object('conversation_id', m.conversation_id);
  if jsonb_array_length(v_context) > 0 then
    v_evidence := v_evidence || jsonb_build_object('context', v_context);
  end if;

  v_reason := p_reason;
  if coalesce(btrim(p_details), '') <> '' then v_reason := p_reason || E'\n' || left(p_details, 1000); end if;

  insert into public.moderation_flags
    (flag_type, status, content_type, content_id, reason, reporter_user_id, source, evidence)
  values ('REVIEW', 'OPEN', 'message', p_message_id, v_reason, v_uid, 'user', v_evidence)
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.report_message(uuid, text, text, text, text, jsonb) from public, anon;
grant execute on function public.report_message(uuid, text, text, text, text, jsonb) to authenticated;

do $verify$
begin
  if to_regprocedure('public.report_message(uuid,text,text,text,text)') is not null then
    raise exception 'P1 failed: the 5-argument report_message still exists (ambiguous calls)';
  end if;
  if has_function_privilege('anon', 'public.report_message(uuid,text,text,text,text,jsonb)', 'EXECUTE')
     or has_function_privilege('authenticated', 'public.message_evidence(public.messages,text,text)', 'EXECUTE') then
    raise exception 'P2 failed: wrong role can execute';
  end if;
end
$verify$;
