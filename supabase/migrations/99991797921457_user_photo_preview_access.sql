-- Visitors receive signed previews from private-images-r2. The separate
-- conversation-participant policy still authorizes encrypted chat attachments.
-- Drop and recreate rather than ALTER: a fresh database (Critical paths) does not
-- have the policy from 99991795521071, and ALTER POLICY fails when it is missing.
drop policy if exists "Users can view readable user photo objects" on storage.objects;
create policy "Users can view readable user photo objects" on storage.objects for select
  to authenticated
  using (bucket_id='user-photos' and (select auth.uid())::text=(storage.foldername(name))[1]);
