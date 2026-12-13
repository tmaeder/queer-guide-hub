import { getCorsHeaders, getServiceClient, requireAdmin } from '../_shared/supabase-client.ts';
import { extractContent } from '../_shared/extract-client.ts';

/**
 * admin-link-preview: title, description and image of a public page, for the
 * admin review queue ("what is behind this website link?").
 *
 * Admin only. The page is fetched by the extract worker (workers/extract), which
 * owns the SSRF guard and the circuit breaker; its secret never leaves the
 * server. Social profiles are not fetched here: Instagram, Facebook, TikTok and X
 * answer server fetches with a login wall, so the client shows the handle instead.
 */
Deno.serve(async (req) => {
  const cors = getCorsHeaders(req);
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=3600' },
    });

  const supabase = getServiceClient();
  const auth = await requireAdmin(req, supabase);
  if (auth instanceof Response) return auth;

  const { url } = (await req.json().catch(() => ({}))) as { url?: unknown };
  if (typeof url !== 'string' || url.length > 2048) return json({ error: 'url required' }, 400);
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return json({ error: 'invalid url' }, 400);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
    return json({ error: 'only http(s) urls' }, 400);

  const result = await extractContent(supabase, { url: parsed.href, timeoutMs: 10_000 });
  if (!result) return json({ error: 'The page could not be fetched.' }, 502);
  return json({
    url: parsed.href,
    finalUrl: result.finalUrl,
    title: result.meta.title,
    description: result.meta.description,
    image: result.meta.image,
  });
});
