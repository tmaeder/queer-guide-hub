-- user_relationships: close the write holes behind friends and friend requests.
--
-- Measured on prod before this migration, as `authenticated`:
--   * INSERT checked only user_id = auth.uid(), so anyone could insert
--     {relationship_type:'friend', status:'accepted'} toward ANY user and become
--     their "friend" with no request. are_friends() then opened every
--     friends-only profile field, friends_birthdays(), SOS recipients and the
--     group-invite path to them. No notification fires (the trigger only
--     notifies on a pending INSERT), so the target never knew.
--   * UPDATE had USING (target = me) and no column restriction, so the recipient
--     of ANY row could rewrite it: turn a block placed on them into an accepted
--     friendship, or rewrite user_id to a third party (which fires a
--     "accepted your request" notification + opens a DM with that person).
--   * DELETE allowed only the sender, so the recipient of an accepted
--     friendship could never unfriend (the client also only deleted its own
--     row, so "Remove" silently did nothing for half of all friendships).
--   * Requests could be sent to/from someone who had blocked you.
--   * anon held INSERT/UPDATE/DELETE grants it never needs.

-- INSERT: friend rows start pending and never across a block; block rows are
-- 'accepted' by convention (is_blocked ignores status).
drop policy if exists "Users can create relationships" on public.user_relationships;
create policy "Users can create relationships" on public.user_relationships
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and user_id <> target_user_id
    and (
      (relationship_type = 'friend' and status = 'pending'
        and not public.is_blocked(user_id, target_user_id))
      or (relationship_type = 'block' and status = 'accepted')
    )
  );

-- UPDATE: only the recipient, only friend rows, only the status column
-- (column grant below), so a row can never be re-pointed or re-typed.
drop policy if exists "Users can update received relationships" on public.user_relationships;
create policy "Users can update received relationships" on public.user_relationships
  for update to authenticated
  using ((select auth.uid()) = target_user_id and relationship_type = 'friend')
  with check ((select auth.uid()) = target_user_id and relationship_type = 'friend');

-- DELETE: your own rows (cancel / unfriend / unblock), plus friend rows sent to
-- you (unfriend a friendship the other person started). A block placed ON you
-- stays undeletable by you.
drop policy if exists "Users can delete their relationships" on public.user_relationships;
create policy "Users can delete their relationships" on public.user_relationships
  for delete to authenticated
  using (
    (select auth.uid()) = user_id
    or ((select auth.uid()) = target_user_id and relationship_type = 'friend')
  );

revoke insert, update, delete on public.user_relationships from anon;
revoke update on public.user_relationships from authenticated;
grant update (status, updated_at) on public.user_relationships to authenticated;

do $verify$
declare v int;
begin
  select count(*) into v from pg_policies
  where tablename = 'user_relationships' and cmd = 'INSERT'
    and with_check ilike '%pending%' and with_check ilike '%is_blocked%';
  if v <> 1 then raise exception 'insert policy not tightened'; end if;

  if has_table_privilege('authenticated', 'public.user_relationships', 'UPDATE')
     or has_column_privilege('authenticated', 'public.user_relationships', 'user_id', 'UPDATE')
     or has_column_privilege('authenticated', 'public.user_relationships', 'relationship_type', 'UPDATE')
     or not has_column_privilege('authenticated', 'public.user_relationships', 'status', 'UPDATE') then
    raise exception 'update column grant wrong';
  end if;

  if has_table_privilege('anon', 'public.user_relationships', 'INSERT') then
    raise exception 'anon still holds INSERT';
  end if;
end $verify$;
