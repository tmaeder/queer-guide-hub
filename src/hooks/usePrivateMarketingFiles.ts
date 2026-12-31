import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

export const PRIVATE_MARKETING_BUCKET = 'marketing-private';

/**
 * Signed URLs for admin-only print files (bucket readable by admins only).
 * Previews open inline; sheets are signed as downloads.
 */
export function usePrivateMarketingFiles(previews: string[], downloads: string[]) {
  return useQuery({
    queryKey: ['private-marketing-files', previews, downloads],
    staleTime: 30 * 60 * 1000,
    queryFn: async () => {
      const bucket = supabase.storage.from(PRIVATE_MARKETING_BUCKET);
      const [p, d] = await Promise.all([
        bucket.createSignedUrls(previews, 3600),
        bucket.createSignedUrls(downloads, 3600, { download: true }),
      ]);
      if (p.error) throw p.error;
      if (d.error) throw d.error;
      const urls: Record<string, string> = {};
      for (const row of [...(p.data ?? []), ...(d.data ?? [])]) {
        if (row.path && row.signedUrl) urls[row.path] = row.signedUrl;
      }
      return urls;
    },
  });
}
