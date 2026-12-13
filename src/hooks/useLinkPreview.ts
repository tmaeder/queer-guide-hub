import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

export interface LinkPreviewData {
  url: string;
  finalUrl: string;
  title: string | null;
  description: string | null;
  image: string | null;
}

/** Title, description and image of a public page (admin-link-preview). Fetched only when enabled. */
export function useLinkPreview(url: string, enabled: boolean) {
  return useQuery({
    queryKey: ['admin-link-preview', url],
    enabled,
    staleTime: 60 * 60 * 1000,
    retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.functions.invoke<LinkPreviewData>(
        'admin-link-preview',
        { body: { url } },
      );
      if (error) throw new Error(error.message);
      if (!data) throw new Error('No preview returned.');
      return data;
    },
  });
}
