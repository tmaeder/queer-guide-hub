import 'jsr:@supabase/functions-js/edge-runtime.d.ts';
import { getServiceClient, requireInternalOrAdmin } from '../_shared/supabase-client.ts';
import {
  qrAssetStorageConfig,
  dispatchRedirectQrAssetCleanup,
} from '../_shared/redirect-qr-assets.ts';
Deno.serve(async (req: Request) => {
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  if (req.method !== 'POST') return json({ error: 'Method not supported' }, 405);
  const db = getServiceClient();
  const auth = await requireInternalOrAdmin(req, db);
  if (auth instanceof Response) return auth;
  try {
    return json(await dispatchRedirectQrAssetCleanup(db, qrAssetStorageConfig('https://img.queer.guide', Deno.env.get('IMAGE_CDN_ADMIN_SECRET') ?? '')));
  } catch {
    return json({ error: 'QR asset cleanup unavailable' }, 503);
  }
});
