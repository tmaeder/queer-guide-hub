import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

export const PRIVATE_MARKETING_BUCKET = 'marketing-private';

/**
 * Admin-only print files (bucket readable by admins only).
 * Previews are fetched as blobs: the CSP allows blob: images but not
 * images from *.supabase.co. Sheets get signed download URLs.
 */
export function usePrivateMarketingFiles(previews: string[], downloads: string[]) {
  return useQuery({
    queryKey: ['private-marketing-files', previews, downloads],
    staleTime: 30 * 60 * 1000,
    queryFn: async () => {
      const bucket = supabase.storage.from(PRIVATE_MARKETING_BUCKET);
      const [blobs, d] = await Promise.all([
        Promise.all(previews.map((path) => bucket.download(path))),
        bucket.createSignedUrls(downloads, 3600, { download: true }),
      ]);
      if (d.error) throw d.error;
      const urls: Record<string, string> = {};
      blobs.forEach((b, i) => {
        if (b.error) throw b.error;
        urls[previews[i]] = URL.createObjectURL(b.data);
      });
      for (const row of d.data ?? []) if (row.path && row.signedUrl) urls[row.path] = row.signedUrl;
      return urls;
    },
  });
}
