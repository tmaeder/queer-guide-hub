import { test, expect, type APIRequestContext } from '@playwright/test';
import { anonHeaders } from './support/anonKey';
import { photoKeys } from '../scripts/data-quality/backfill-place-photos.mjs';

// Place photos (countries, cities, queer villages): one photo per place, and the
// stored photo is what the live page serves. Reads through the ANON role.

const SUPABASE_URL = process.env.VITE_SUPABASE_URL ?? 'https://xqeacpakadqfxjxjcewc.supabase.co';

type Row = { id: string; name: string; image_url: string | null; curated_image_url?: string | null; image_metadata: Record<string, unknown> | null };

async function all(request: APIRequestContext, table: string, filter = '', cols = 'id,name,image_url,image_metadata'): Promise<Row[]> {
  const rows: Row[] = [];
  const headers = await anonHeaders(request);
  for (let from = 0; ; from += 1000) {
    const res = await request.get(
      `${SUPABASE_URL}/rest/v1/${table}?select=${cols}${filter}&order=id`,
      { headers: { ...headers, Range: `${from}-${from + 999}` } },
    );
    expect(res.ok(), `${table} -> HTTP ${res.status()}`).toBeTruthy();
    const page = (await res.json()) as Row[];
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

test.describe('place photos', () => {
  test('no photo is shown on two places', async ({ request }) => {
    test.setTimeout(180_000);
    const rows = [
      ...(await all(request, 'countries', '&image_url=not.is.null')),
      ...(await all(request, 'cities', '&duplicate_of_id=is.null&or=(image_url.not.is.null,curated_image_url.not.is.null)', 'id,name,image_url,curated_image_url,image_metadata')),
      ...(await all(request, 'queer_villages', '&image_url=not.is.null')),
    ];
    // Positive control: an empty read would pass the uniqueness check trivially.
    expect(rows.length).toBeGreaterThan(5000);
    const seen = new Map<string, string>();
    const reused: string[] = [];
    for (const r of rows) {
      // A place's curated photo and its own image_url may be the same file; only other places count.
      const keys = new Set([
        ...(r.image_url ? photoKeys(r.image_url, r.image_metadata) : []),
        ...(r.curated_image_url ? photoKeys(r.curated_image_url) : []),
      ]);
      for (const key of keys) {
        const other = seen.get(key);
        if (other && other !== r.id) reused.push(`${r.name}: ${key}`);
        else seen.set(key, r.id);
      }
    }
    expect(reused.slice(0, 20), `${reused.length} photos reused`).toEqual([]);
  });

  for (const slug of ['vienna', 'rome', 'tavira']) {
    test(`/city/${slug} serves its own Envato photo`, async ({ request, page }) => {
      const res = await request.get(`${SUPABASE_URL}/rest/v1/cities?select=image_url,image_metadata&slug=eq.${slug}&duplicate_of_id=is.null`, {
        headers: await anonHeaders(request),
      });
      const [city] = (await res.json()) as Row[];
      expect(city?.image_metadata?.source).toBe('envato');
      const stored = city.image_url as string;

      const img = await request.get(stored);
      expect(img.status()).toBe(200);
      expect(img.headers()['content-type']).toMatch(/^image\//);

      // Crawler HTML: og:image is the CDN wrapper around the stored URL (base64 path segment).
      const html = await (await request.get(`/city/${slug}`, { headers: { 'User-Agent': 'Googlebot' } })).text();
      const og = html.match(/property="og:image" content="([^"]+)"/)?.[1] ?? '';
      const encoded = og.split('/r/')[1]?.split(/[/?]/)[0] ?? '';
      expect(Buffer.from(encoded, 'base64url').toString()).toBe(stored);

      // Browser: the hero shows a loaded image from that file.
      await page.goto(`/city/${slug}`);
      // Matched by decoded URL: every stored image shares a long base64 prefix, so a prefix match proves nothing.
      const file = stored.split('/').pop() as string;
      await expect.poll(() => page.$$eval('img', (els, f) => els.some((e) => {
        const m = e.currentSrc.match(/\/r\/([^/?]+)/);
        const src = m ? atob(m[1].replace(/-/g, '+').replace(/_/g, '/')) : e.currentSrc;
        return src.includes(f) && e.complete && e.naturalWidth > 0;
      }), file), { timeout: 20_000 }).toBe(true);
    });
  }
});
