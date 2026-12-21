import { slugify } from '@/lib/slugify';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

export interface TagVenue {
  id: string;
  name: string;
  city: string | null;
  country: string | null;
  category: string | null;
  image_url: string | null;
  foursquare_rating: number | null;
  address: string | null;
  slug: string | null;
}

export interface TagNewsArticle {
  id: string;
  title: string;
  published_at: string | null;
  image_url: string | null;
  excerpt: string | null;
  url: string | null;
  news_sources: { name: string } | null;
}

export interface TagEvent {
  id: string;
  title: string;
  start_date: string | null;
  end_date: string | null;
  city: string | null;
  country: string | null;
  venue_name: string | null;
  image_url: string | null;
  event_type: string | null;
  slug: string | null;
}

export interface TagPersonality {
  id: string;
  name: string;
  profession: string | null;
  nationality: string | null;
  image_url: string | null;
  birth_date: string | null;
  death_date: string | null;
  slug: string | null;
}

export interface TagGroup {
  id: string;
  name: string;
  description: string | null;
  avatar_url: string | null;
  member_count: number | null;
  privacy: string | null;
}

export interface TagMarketplaceItem {
  id: string;
  title: string;
  brand: string | null;
  business_name: string | null;
  category: string | null;
  /** Browse umbrella — powers the department-aware "Shop all" link. */
  department?: string | null;
  price: number | null;
  price_usd: number | null;
  currency: string | null;
  image_url: string | null;
  slug: string | null;
}

export interface TagVillage {
  id: string;
  name: string;
  slug: string | null;
  image_url: string | null;
  city: string | null;
  country: string | null;
}

export interface TagContentResult {
  organizations?: {
    id: string;
    name: string;
    slug: string | null;
    description: string | null;
    roles: string[];
  }[];
  venues: TagVenue[];
  news: TagNewsArticle[];
  events: TagEvent[];
  personalities: TagPersonality[];
  marketplace: TagMarketplaceItem[];
  queer_villages: TagVillage[];
  groups: TagGroup[];
}

// Helper: generate the slug form of a tag name (e.g. "Gay Bar" -> "gay-bar")

/**
 * Fetch all linked content for a tag via a single RPC call.
 * The server-side function handles text[] array matching with the PostgreSQL
 * && (overlap) operator, bypassing PostgREST URL-encoding issues with
 * .contains() / .overlaps() on text[] columns.
 */
async function fetchTagContent(tagId: string, tagName: string): Promise<TagContentResult> {
  const slug = slugify(tagName);

  const { data, error } = await supabase.rpc('get_tag_linked_content', {
    p_tag_id: tagId,
    p_tag_name: tagName,
    p_tag_slug: slug,
    p_limit: 20,
  });

  if (error || !data) {
    console.error('Error fetching tag content via RPC:', error);
    return {
      venues: [],
      news: [],
      events: [],
      personalities: [],
      marketplace: [],
      queer_villages: [],
      groups: [],
    };
  }

  // The RPC returns a JSON object matching TagContentResult shape
  return data as unknown as TagContentResult;
}

export function useTagContent(tagId: string | undefined, tagName: string | undefined) {
  return useQuery({
    queryKey: ['tag-content', tagId, tagName],
    queryFn: () => fetchTagContent(tagId!, tagName!),
    enabled: !!tagId && !!tagName,
    staleTime: 5 * 60 * 1000,
    gcTime: 15 * 60 * 1000,
  });
}

export function useCatalogueKnowledgeLinks(tagId: string) {
  return useQuery({
    queryKey: ['catalogue-knowledge-links', tagId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_catalogue_knowledge_links', {
        p_tag_id: tagId,
      });
      if (error) throw error;
      return data;
    },
    staleTime: 5 * 60 * 1000,
  });
}

interface CatalogueLinkCursor {
  content_type: string;
  entity_id: string;
}

const CATALOGUE_LINK_PAGE_SIZE = 24;

export function useCatalogueKnowledgeLinkPages(tagId: string, enabled: boolean) {
  return useInfiniteQuery({
    queryKey: ['catalogue-knowledge-link-pages', tagId],
    enabled,
    initialPageParam: null as CatalogueLinkCursor | null,
    queryFn: async ({ pageParam }) => {
      const { data, error } = await supabase.rpc('get_catalogue_knowledge_link_page', {
        p_tag_id: tagId,
        p_limit: CATALOGUE_LINK_PAGE_SIZE + 1,
        ...(pageParam && { p_after_type: pageParam.content_type, p_after_id: pageParam.entity_id }),
      });
      if (error) throw error;
      const rows = data ?? [];
      const links = rows.slice(0, CATALOGUE_LINK_PAGE_SIZE);
      return { links, nextCursor: rows.length > links.length ? links.at(-1) : undefined };
    },
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    staleTime: 5 * 60 * 1000,
  });
}
