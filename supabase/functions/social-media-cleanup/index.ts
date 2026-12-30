import { getServiceClient, requireInternalOrAdmin, jsonResponse } from '../_shared/supabase-client.ts';

/**
 * Deletes private chat binaries after their seven-day inaccessible retention
 * window. SQL deliberately does not delete storage.objects directly: that
 * would remove metadata without deleting the backing object.
 */
Deno.serve(async (req) => {
  if (req.method !== 'POST') return jsonResponse({ error: 'Method not allowed' }, 405, req);
  const admin = getServiceClient();
  const auth = await requireInternalOrAdmin(req, admin);
  if (auth instanceof Response) return auth;
  const { data: due, error: readError } = await admin
    .from('conversation_media')
    .select('id,object_path')
    .eq('moderation_hold', false)
    .not('delete_after', 'is', null)
    .lte('delete_after', new Date().toISOString())
    .order('delete_after', { ascending: true })
    .limit(500);
  if (readError) return jsonResponse({ error: readError.message }, 500, req);
  if (!due?.length) return jsonResponse({ deleted: 0, failed: 0 }, 200, req);

  let deleted = 0;
  let failed = 0;
  for (let offset = 0; offset < due.length; offset += 100) {
    const batch = due.slice(offset, offset + 100);
    const paths = batch.map((row) => row.object_path);
    const { error: storageError } = await admin.storage.from('chat-private').remove(paths);
    if (storageError) {
      failed += batch.length;
      console.error('chat-private cleanup batch failed', storageError);
      continue;
    }
    const { error: deleteError } = await admin.from('conversation_media').delete().in('id', batch.map((row) => row.id));
    if (deleteError) {
      failed += batch.length;
      console.error('conversation_media cleanup metadata failed', deleteError);
      continue;
    }
    deleted += batch.length;
  }
  return jsonResponse({ deleted, failed }, failed > 0 ? 207 : 200, req);
});
