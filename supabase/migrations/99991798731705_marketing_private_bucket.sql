-- Private print files for /admin/marketing (the 18+ sticker sheets).
-- The bucket is private: no public URL. Admins read through signed URLs;
-- files are uploaded with the service role, so there is no write policy.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('marketing-private', 'marketing-private', false, 20971520, ARRAY['application/pdf', 'image/webp'])
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS "marketing_private_admin_read" ON storage.objects;
CREATE POLICY "marketing_private_admin_read" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'marketing-private' AND public.has_role_jwt('admin'::public.app_role));

DO $$
BEGIN
  IF (SELECT public FROM storage.buckets WHERE id = 'marketing-private') IS DISTINCT FROM false THEN
    RAISE EXCEPTION 'marketing-private bucket must exist and be private';
  END IF;
END $$;
