-- Visitors receive signed previews from private-images-r2. The separate
-- conversation-participant policy still authorizes encrypted chat attachments.
alter policy "Users can view readable user photo objects" on storage.objects
using (bucket_id='user-photos' and (select auth.uid())::text=(storage.foldername(name))[1]);
