import { supabase } from '@/integrations/supabase/client';
import type { SearchFilters, SearchResult } from '@/hooks/useSearch';
import { eventState } from './eventStatus';

// The discovery index drops past and non-scheduled events. Look up matching
// public titles independently, using the visitor's normal row permissions.
export async function publicEventTitles(
  text: string,
  filters: SearchFilters,
  page: number,
  limit: number,
  signal: AbortSignal,
  sort?: string,
): Promise<{ hits: SearchResult[]; total: number }> {
  const empty = { hits: [], total: 0 };
  if (
    text.trim().length < 2 ||
    (filters.types?.length && !filters.types.includes('event')) ||
    filters.cluster_ids?.length ||
    filters.lat != null ||
    filters.lng != null
  )
    return empty;

  const pattern = text
    .trim()
    .replace(/[\\%_]/g, '\\$&')
    .replaceAll('*', ' ');
  let query = supabase
    .from('events')
    .select(
      'id,title,slug,status,liveness_status,start_date,end_date,city,country,event_type,logo_url,price_min,tags',
    )
    .eq('is_public', true)
    .eq('safety_gated', false)
    .is('duplicate_of_id', null)
    .or('review_status.is.null,review_status.not.in.(archived,rejected,pending,pending_review)')
    .ilike('title', '%' + pattern + '%');
  if (filters.location) query = query.ilike('city', filters.location);
  if (filters.categories?.length) query = query.in('event_type', filters.categories);
  if (filters.tags?.length) query = query.overlaps('tags', filters.tags);
  if (filters.target_groups?.length) query = query.overlaps('target_groups', filters.target_groups);
  if (filters.free) query = query.eq('is_free', true);
  if (filters.featured) query = query.eq('is_featured', true);
  if (filters.priceRange)
    query = query.gte('price_min', filters.priceRange[0]).lte('price_min', filters.priceRange[1]);
  if (filters.dateRange) {
    const start = filters.dateRange[0].toISOString();
    query = query
      .lte('start_date', filters.dateRange[1].toISOString())
      .or(`end_date.gte.${start},and(end_date.is.null,start_date.gte.${start})`);
  }
  // One extra row signals another page without an expensive exact count under RLS.
  const { data, error } = await query
    .order(sort?.startsWith('price_') ? 'price_min' : 'start_date', {
      ascending: sort?.endsWith('_asc') ?? false,
    })
    .order('id')
    .range(page * limit, (page + 1) * limit)
    .abortSignal(signal);
  if (error || !data) return empty;
  return {
    total: data.length ? page * limit + data.length : 0,
    hits: data.slice(0, limit).map((e) => ({
      type: 'event',
      objectID: e.id,
      title: e.title,
      slug: e.slug ?? e.id,
      date: e.start_date,
      location: [e.city, e.country].filter(Boolean).join(', '),
      category: e.event_type,
      imageUrl: e.logo_url ?? undefined,
      price: e.price_min ?? undefined,
      tags: e.tags ?? undefined,
      eventStatus: eventState(e) ?? undefined,
      _source: 'pg',
    })),
  };
}
