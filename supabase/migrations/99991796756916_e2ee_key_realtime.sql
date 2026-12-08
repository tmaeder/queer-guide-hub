-- E2EE: realtime for key distribution, so a key reaches a new device in
-- seconds instead of on the next once-a-minute check (useShareMessageKeys).
--
-- - e2ee_conversation_epochs INSERT: a participant's device opened a thread it
--   had no key for and published a new epoch. Every other participant's open
--   tab hears it and wraps the older epochs it holds for that device.
-- - e2ee_key_wraps INSERT: a key may have arrived for this device, so locked
--   messages retry at once.
--
-- Both tables already have participant-only SELECT policies, which Realtime
-- applies to postgres_changes, and both are written only when keys change
-- (a new device, a new member, a revoke), never per message.

do $$
begin
  if not exists (select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public'
         and tablename = 'e2ee_conversation_epochs') then
    alter publication supabase_realtime add table public.e2ee_conversation_epochs;
  end if;
  if not exists (select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public'
         and tablename = 'e2ee_key_wraps') then
    alter publication supabase_realtime add table public.e2ee_key_wraps;
  end if;
end $$;
