-- Read receipts, phase 2: other participants can no longer read last_read_at.
--
-- Phase 1 (99991797032779_read_receipts_opt_out, PR #6521) added
-- receipt_read_at, the value other participants are shown, which stops
-- following last_read_at when privacy_settings.read_receipts is false. But the
-- SELECT policy "Participants can view participants" still let any participant
-- read the raw last_read_at of everyone else in the conversation, so switching
-- receipts off only took effect in the app, not through the API.
--
-- RLS filters rows, not columns, so this is a column grant. authenticated keeps
-- SELECT on every column EXCEPT last_read_at. The client stopped reading that
-- column in #6521 (useMessaging names its participant columns, never *).
--
-- What still works, and why:
--   * the member's own unread counts: get_inbox_feed, get_inbox_counts,
--     get_inbox_unread_count, search_inbox and api_private.get_inbox_unread_counts
--     are SECURITY DEFINER; email_dm_unread_count is INVOKER but only called
--     from definer / service_role code.
--   * writing last_read_at (markAsRead, rail "mark read", clear conversation):
--     UPDATE privileges are untouched, and those updates only reference
--     conversation_id and user_id in their WHERE clause.
--   * realtime: Supabase Realtime drops columns the subscriber cannot select,
--     so UPDATE payloads simply stop carrying last_read_at.
--
-- A column added to this table later is NOT selectable by authenticated until
-- someone grants it. That is deliberate: a new column should be exposed on
-- purpose. Add it to the grant in the migration that creates it.

revoke select on table public.conversation_participants from authenticated;
revoke select (last_read_at) on public.conversation_participants from authenticated;

do $grant$
declare
  v_cols text;
begin
  select string_agg(quote_ident(a.attname), ', ' order by a.attnum)
    into v_cols
    from pg_attribute a
   where a.attrelid = 'public.conversation_participants'::regclass
     and a.attnum > 0
     and not a.attisdropped
     and a.attname <> 'last_read_at';

  execute format(
    'grant select (%s) on public.conversation_participants to authenticated',
    v_cols);
end
$grant$;

do $verify$
declare
  v_missing text;
begin
  if has_column_privilege('authenticated', 'public.conversation_participants', 'last_read_at', 'SELECT') then
    raise exception 'read_receipts_revoke: authenticated can still select last_read_at';
  end if;

  -- Every other column must stay readable, or the inbox breaks.
  select string_agg(a.attname, ', ')
    into v_missing
    from pg_attribute a
   where a.attrelid = 'public.conversation_participants'::regclass
     and a.attnum > 0
     and not a.attisdropped
     and a.attname <> 'last_read_at'
     and not has_column_privilege('authenticated', 'public.conversation_participants', a.attname, 'SELECT');
  if v_missing is not null then
    raise exception 'read_receipts_revoke: authenticated lost SELECT on %', v_missing;
  end if;

  -- The positive control for the whole feature.
  if not has_column_privilege('authenticated', 'public.conversation_participants', 'receipt_read_at', 'SELECT') then
    raise exception 'read_receipts_revoke: receipt_read_at is not selectable';
  end if;

  -- Marking a conversation read must keep working.
  if not has_column_privilege('authenticated', 'public.conversation_participants', 'last_read_at', 'UPDATE') then
    raise exception 'read_receipts_revoke: authenticated can no longer update last_read_at';
  end if;

  -- A grant to PUBLIC would undo the revoke for everyone.
  if has_column_privilege('public', 'public.conversation_participants', 'last_read_at', 'SELECT') then
    raise exception 'read_receipts_revoke: PUBLIC can select last_read_at';
  end if;

  if has_column_privilege('anon', 'public.conversation_participants', 'last_read_at', 'SELECT') then
    raise exception 'read_receipts_revoke: anon can select last_read_at';
  end if;
end
$verify$;
