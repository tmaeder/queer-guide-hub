import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

export interface NewsSourceProfile {
  description: string | null;
  websiteUrl: string | null;
  logoUrl: string | null;
  orgSlug: string | null;
  articleCount: number | null;
  /** Set when the source is an active podcast feed: its `/podcasts/:slug` show page. */
  podcastShowSlug: string | null;
}

/** The publisher behind a news article, for the "About the source" card. */
export function useNewsSourceProfile(name: string | null | undefined) {
  return useQuery({
    queryKey: ['news-source-profile', name],
    enabled: !!name,
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<NewsSourceProfile | null> => {
      const { data, error } = await supabase
        .from('news_sources')
        .select(
          'id, slug, feed_type, is_active, description, website_url, artwork_url, organizations:organization_id(slug, logo_url, description)',
        )
        .eq('name', name as string)
        .limit(1)
        .maybeSingle();
      if (error || !data) return null;
      // Generated types predate these columns; describe the row by hand.
      const row = data as unknown as {
        id: string;
        slug: string | null;
        feed_type: string | null;
        is_active: boolean | null;
        description: string | null;
        website_url: string | null;
        artwork_url: string | null;
        organizations: {
          slug: string | null;
          logo_url: string | null;
          description: string | null;
        } | null;
      };
      const org = row.organizations;
      const { count } = await supabase
        .from('news_articles')
        .select('id', { count: 'exact', head: true })
        .eq('source_id', row.id);
      return {
        description: row.description ?? org?.description ?? null,
        websiteUrl: row.website_url ?? null,
        logoUrl: org?.logo_url ?? row.artwork_url ?? null,
        orgSlug: org?.slug ?? null,
        articleCount: count ?? null,
        // Same predicate as usePodcastShow, so the link never lands on "Show not found".
        podcastShowSlug: row.feed_type === 'podcast' && row.is_active && row.slug ? row.slug : null,
      };
    },
  });
}
