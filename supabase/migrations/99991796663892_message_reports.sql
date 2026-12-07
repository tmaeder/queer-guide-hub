-- Report a message in an end-to-end encrypted conversation.
--
-- Moderators cannot read encrypted messages (99991796657135_messaging_e2ee), so
-- a report has to carry the text the reporter chooses to share. Message
-- franking makes that text verifiable without the server reading anything else:
--
--   send     the sender picks a random franking key fk, puts it INSIDE the
--            encrypted payload, and stores franking_tag = HMAC-SHA256(fk,
--            "<conversation_id>|<sender_id>|<content>") on the row
--   receive  the recipient recomputes the tag and rejects a mismatch
--   report   the reporter reveals content + fk; report_message recomputes the
--            HMAC and compares it to the stored tag
--
-- A match proves this sender sent this text in this conversation: the reporter
-- cannot invent text (no HMAC collision) and the sender cannot deny it. The tag
-- is kept when a message is deleted, so a deleted message can still be reported.
-- Same construction as Facebook Messenger's franking, minus the server-side
-- second-layer tag (the sender identity here is enforced by the messages INSERT
-- policy: sender_id = auth.uid()).

alter table public.messages add column if not exists franking_tag text;
alter table public.messages drop constraint if exists messages_franking_tag_shape;
alter table public.messages add constraint messages_franking_tag_shape
  check (franking_tag is null or franking_tag ~ '^[A-Za-z0-9+/]{43}=$');

alter table public.moderation_flags add column if not exists evidence jsonb;

-- Direct inserts (the "Authenticated users can create flags" policy) could claim
-- any reporter and attach "verified" evidence. Only SECURITY DEFINER code
-- (report_content, report_message) may set either.
create or replace function public.moderation_flags_guard_direct_insert()
returns trigger
language plpgsql
as $$
begin
  if current_user in ('authenticated', 'anon') then
    NEW.reporter_user_id := auth.uid();
    NEW.evidence := null;
    NEW.source := 'user';
  end if;
  return NEW;
end;
$$;

drop trigger if exists trg_moderation_flags_guard_direct_insert on public.moderation_flags;
create trigger trg_moderation_flags_guard_direct_insert
  before insert on public.moderation_flags
  for each row execute function public.moderation_flags_guard_direct_insert();

create or replace function public.report_message(
  p_message_id uuid,
  p_reason text,
  p_details text default null,
  p_content text default null,
  p_franking_key text default null)
returns uuid
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_uid uuid := auth.uid();
  m public.messages%rowtype;
  v_text text;
  v_method text;
  v_verified boolean := false;
  v_id uuid;
  v_reason text;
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

  if m.ciphertext is null and coalesce(m.content, '') <> '' then
    -- Legacy plaintext message: the server holds the text itself.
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

  v_reason := p_reason;
  if coalesce(btrim(p_details), '') <> '' then v_reason := p_reason || E'\n' || left(p_details, 1000); end if;

  insert into public.moderation_flags
    (flag_type, status, content_type, content_id, reason, reporter_user_id, source, evidence)
  values ('REVIEW', 'OPEN', 'message', p_message_id, v_reason, v_uid, 'user',
    jsonb_build_object(
      'sender_id', m.sender_id,
      'conversation_id', m.conversation_id,
      'sent_at', m.created_at,
      'message_type', coalesce(m.message_type, 'text'),
      'deleted', m.deleted_at is not null,
      'text', v_text,
      'verified', v_verified,
      'verification', v_method))
  returning id into v_id;
  return v_id;
end;
$$;

revoke all on function public.report_message(uuid, text, text, text, text) from public, anon;
grant execute on function public.report_message(uuid, text, text, text, text) to authenticated;

-- The Reports queue shows the evidence. Same columns, so CREATE OR REPLACE keeps
-- grants (the view carries no reloptions to lose).
create or replace view public.triage_src_moderation as
 SELECT id,
    'moderation'::text AS queue_type,
    content_type,
    reason AS title,
    flag_type AS subtitle,
    status,
    NULL::numeric AS confidence_score,
    created_at,
    source,
    content_id AS entity_id,
    content_type AS entity_table,
    suggested_changes IS NOT NULL AS has_diff,
    reporter_user_id AS reporter_id,
    jsonb_strip_nulls(jsonb_build_object(
      'flag_type', flag_type, 'suggested_changes', suggested_changes, 'evidence', evidence)) AS meta,
    flag_type,
    '{}'::jsonb AS risk_flags
   FROM moderation_flags mf
  WHERE status = ANY (ARRAY['OPEN'::text, 'IN_REVIEW'::text]);

do $verify$
begin
  if has_function_privilege('anon', 'public.report_message(uuid,text,text,text,text)', 'EXECUTE') then
    raise exception 'P1: report_message reachable by anon';
  end if;
  if not exists (select 1 from pg_trigger where tgname = 'trg_moderation_flags_guard_direct_insert'
                  and tgrelid = 'public.moderation_flags'::regclass) then
    raise exception 'P2: moderation_flags direct-insert guard not attached';
  end if;
  -- the canonical HMAC must match the client (src/lib/e2ee/crypto.ts frankingTag)
  if encode(extensions.hmac(convert_to('c|s|hi 🏳️‍🌈', 'UTF8'), decode(repeat('A', 43) || '=', 'base64'), 'sha256'), 'base64')
     <> 'T9AruxFnER34d4mI29BN2BE3HplFB1wCKP+JyBxhrFo=' then
    raise exception 'P3: franking HMAC does not match the client test vector';
  end if;
end
$verify$;
