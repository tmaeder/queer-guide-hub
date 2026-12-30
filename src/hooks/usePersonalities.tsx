import type { Json } from '@/integrations/supabase/types';
import { useState, useEffect, useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useAuth } from '@/hooks/useAuth';
import { toast } from '@/hooks/use-toast';
import type { Database } from '@/integrations/supabase/types';
import { COMPETED_IN_EMBED, competedInColumn, parseCompetedIn } from '@/lib/competedInFilter';

type PersonalityRow = Database['public']['Tables']['personalities']['Row'];

export interface Personality {
  seo_indexable?: boolean | null;
  id: string;
  slug?: string;
  name: string;
  pronouns?: string;
  description?: string;
  /** Translations of `description`, keyed by ISO 639-1 — written by
   *  `translate-i18n-batch`, read via `localizedField`. `bio` has no
   *  counterpart: the pipeline does not translate it. */
  description_i18n?: Record<string, string> | null;
  bio?: string;
  birth_date?: string;
  death_date?: string;
  cause_of_death?: string;
  is_living: boolean | null;
  profession?: string;
  fields: string[];
  achievements: string[];
  image_url?: string;
  image_status?: 'pending' | 'available' | 'unavailable' | 'rejected' | 'needs_review';
  social_links: { [key: string]: Json | undefined };
  website_url?: string;
  nationality?: string;
  birth_place?: string;
  death_place?: string;
  tags: string[];
  verification_status: 'pending' | 'verified' | 'disputed';
  visibility: 'public' | 'private' | 'draft';
  created_by?: string;
  created_at: string;
  updated_at: string;
  view_count: number;
  is_featured: boolean;
  wikidata_status?: 'resolved' | 'not_found' | 'not_applicable' | 'needs_review';
  quality_score_version?: number;
  quality_dimensions?: Record<string, unknown>;
  quality_evaluated_at?: string;
}

export type PersonalitySort = 'featured' | 'az' | 'za' | 'popular' | 'newest';

export interface PersonalityFilters {
  search?: string;
  fields?: string[];
  /** Filter to personalities whose `tags` array contains this tag slug. */
  tag?: string;
  /** "Competed in": `any`, a competition category id, or a competition slug.
   *  See src/lib/competedInFilter.ts. */
  competed_in?: string;
  profession?: string;
  verification_status?: string;
  is_living?: boolean;
  featured_only?: boolean;
  exclude_adult?: boolean;
  name_starts_with?: string;
  /** Inclusive lower bound on birth year (UI: era chips). */
  birth_year_min?: number;
  /** Inclusive upper bound on birth year (UI: era chips). */
  birth_year_max?: number;
  sortBy?: PersonalitySort;
}

function transformRow(input: PersonalityRow): Personality {
  // The "Competed in" filter embeds the matching entries under `competed`; it
  // exists only to constrain the query and must not leak into the entity.
  const { competed: _competed, ...row } = input as PersonalityRow & { competed?: unknown };
  return {
    ...(row as PersonalityRow),
    name: row.name || '',
    pronouns: row.pronouns || undefined,
    description: row.description || undefined,
    bio: row.bio || undefined,
    birth_date: row.birth_date || undefined,
    death_date: row.death_date || undefined,
    death_place: ((row as Record<string, unknown>).death_place as string) || undefined,
    cause_of_death: ((row as Record<string, unknown>).cause_of_death as string) || undefined,
    profession: row.profession || undefined,
    image_url: row.image_url || undefined,
    image_status:
      ((row as Record<string, unknown>).image_status as Personality['image_status']) || 'pending',
    website_url: row.website_url || undefined,
    nationality: row.nationality || undefined,
    birth_place: row.birth_place || undefined,
    created_by: row.created_by || undefined,
    slug: ((row as Record<string, unknown>).slug as string) || undefined,
    wikidata_status: (row as Record<string, unknown>)
      .wikidata_status as Personality['wikidata_status'],
    quality_score_version: (row as Record<string, unknown>).quality_score_version as
      number | undefined,
    quality_dimensions: (row as Record<string, unknown>).quality_dimensions as
      Record<string, unknown> | undefined,
    quality_evaluated_at: (row as Record<string, unknown>).quality_evaluated_at as
      string | undefined,
    fields: Array.isArray(row.fields) ? (row.fields as string[]) : [],
    achievements: Array.isArray(row.achievements) ? (row.achievements as string[]) : [],
    social_links: (row.social_links as Personality['social_links']) || {},
    tags: row.tags || [],
    verification_status:
      (row.verification_status as 'pending' | 'verified' | 'disputed') || 'pending',
    visibility: (row.visibility as 'public' | 'private' | 'draft') || 'public',
  };
}

const selectPersonalities = (columns: string) =>
  supabase.from('personalities').select(columns, { count: 'exact' });
type PersonalityQuery = ReturnType<typeof selectPersonalities>;

function applyFilters(query: PersonalityQuery, filters?: PersonalityFilters) {
  if (!filters) return query;

  if (filters.search) {
    query = query.or(
      `name.ilike.%${filters.search}%,description.ilike.%${filters.search}%,profession.ilike.%${filters.search}%`,
    );
  }

  if (filters.profession) {
    query = query.ilike('profession', `%${filters.profession}%`);
  }

  if (filters.fields && filters.fields.length > 0) {
    query = query.contains('fields', filters.fields);
  }

  if (filters.tag) {
    query = query.contains('tags', [filters.tag]);
  }

  if (filters.verification_status) {
    query = query.eq('verification_status', filters.verification_status);
  }

  if (filters.is_living !== undefined) {
    query = query.eq('is_living', filters.is_living);
  }

  if (filters.featured_only) {
    query = query.eq('is_featured', true);
  }

  if (filters.exclude_adult !== false) {
    query = query.eq('is_adult', false);
  }

  if (typeof filters.birth_year_min === 'number') {
    query = query.gte('birth_date', `${filters.birth_year_min}-01-01`);
  }

  if (typeof filters.birth_year_max === 'number') {
    query = query.lte('birth_date', `${filters.birth_year_max}-12-31`);
  }

  if (filters.name_starts_with) {
    const v = filters.name_starts_with.toUpperCase();
    if (v === '#') {
      // Anything whose first unaccented character isn't A-Z (digits, symbols, CJK, etc.)
      query = query.filter(
        'name_initial',
        'not.in',
        '(A,B,C,D,E,F,G,H,I,J,K,L,M,N,O,P,Q,R,S,T,U,V,W,X,Y,Z)',
      );
    } else if (v.length === 1 && v >= 'A' && v <= 'Z') {
      query = query.eq('name_initial', v);
    }
  }

  return query;
}

function applySort(query: PersonalityQuery, sortBy: PersonalitySort = 'featured') {
  // Stable secondary order on `id` keeps pagination deterministic when the
  // primary sort key has ties (very common for view_count / created_at).
  switch (sortBy) {
    case 'az':
      return query.order('name', { ascending: true }).order('id', { ascending: true });
    case 'za':
      return query.order('name', { ascending: false }).order('id', { ascending: true });
    case 'popular':
      return query.order('view_count', { ascending: false }).order('id', { ascending: true });
    case 'newest':
      return query.order('created_at', { ascending: false }).order('id', { ascending: true });
    case 'featured':
    default:
      return query
        .order('is_featured', { ascending: false })
        .order('view_count', { ascending: false })
        .order('id', { ascending: true });
  }
}

export function usePersonalities(autoFetch: boolean = true) {
  const { user } = useAuth();
  const [personalities, setPersonalities] = useState<Personality[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(autoFetch);
  const [error, setError] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(true);

  const fetchPersonalities = async (
    filters?: PersonalityFilters,
    options?: { page?: number; pageSize?: number; append?: boolean },
  ) => {
    let fetchedCount = 0;
    let totalFromQuery: number | null = null;
    try {
      setLoading(true);
      setError(null);

      const page = options?.page ?? 1;
      const pageSize = options?.pageSize ?? 24;
      const from = (page - 1) * pageSize;
      const to = from + pageSize - 1;

      // "Competed in" is applied here rather than in applyFilters: it changes
      // the SELECT (an `!inner` embed is what makes it a semi-join), and the
      // embedded-column eq has to be chained on the typed filter builder.
      // The column list is widened to `string` so the select parser does not
      // try to type the embed; transformRow strips it from each row.
      const competed = parseCompetedIn(filters?.competed_in);
      const columns: string = competed ? `*,${COMPETED_IN_EMBED}` : '*';
      let query = selectPersonalities(columns)
        .eq('visibility', 'public')
        .is('duplicate_of_id', null);
      const competedCol = competed ? competedInColumn(competed) : null;
      if (competedCol) query = query.eq(competedCol.column, competedCol.value);

      query = applyFilters(query, filters);
      query = applySort(query, filters?.sortBy);
      query = query.range(from, to);

      const { data, error: queryError, count } = await query;

      if (queryError) {
        setError(queryError.message);
        return { fetched: 0, total: 0 };
      }

      const transformed = ((data || []) as unknown as PersonalityRow[]).map(transformRow);

      if (options?.append) {
        setPersonalities((prev) => {
          const merged = [...prev, ...transformed];
          return Array.from(new Map(merged.map((p) => [p.id, p])).values());
        });
      } else {
        setPersonalities(transformed);
      }

      fetchedCount = transformed.length;
      totalFromQuery = typeof count === 'number' ? count : 0;
      setTotalCount(totalFromQuery);
      setHasMore(from + transformed.length < totalFromQuery);
    } catch (err) {
      console.error('Error fetching personalities:', err);
      setError('Failed to load personalities');
    } finally {
      setLoading(false);
    }
    return { fetched: fetchedCount, total: totalFromQuery ?? 0 };
  };

  const createPersonality = async (
    personality: Omit<
      Personality,
      'id' | 'created_at' | 'updated_at' | 'view_count' | 'created_by'
    >,
  ) => {
    if (!user) {
      toast({
        title: 'Authentication required',
        description: 'Please log in to add a personality',
        variant: 'destructive',
      });
      return;
    }

    try {
      // Route through bulletproof pipeline (staging → normalize → validate → dedup → quality → review → commit).
      const { data, error } = await supabase.functions.invoke('stage-personality', {
        body: {
          personality: {
            ...personality,
            fields: personality.fields as string[],
            achievements: personality.achievements as string[],
            tags: personality.tags,
          },
          source_name: 'admin-manual',
          auto_run: true,
        },
      });

      if (error) {
        toast({ title: 'Error', description: error.message, variant: 'destructive' });
        return;
      }

      const result = data as {
        staging_id?: string;
        pipeline_run_id?: string | null;
        inserted?: boolean;
      };
      toast({
        title: 'Queued for review',
        description: result.pipeline_run_id
          ? `Personality staged and pipeline started (run ${result.pipeline_run_id.slice(0, 8)}…).`
          : 'Personality staged; pipeline will pick it up on next run.',
      });
      await fetchPersonalities();
    } catch (err) {
      console.error('Unexpected error creating personality:', err);
      toast({
        title: 'Error',
        description: 'Failed to add personality',
        variant: 'destructive',
      });
    }
  };

  const updatePersonality = async (id: string, updates: Partial<Personality>) => {
    try {
      const { error } = await supabase.from('personalities').update(updates).eq('id', id);

      if (error) {
        toast({ title: 'Error', description: error.message, variant: 'destructive' });
        return;
      }

      toast({ title: 'Success', description: 'Personality updated successfully' });
      await fetchPersonalities();
    } catch (err) {
      console.error('Unexpected error updating personality:', err);
      toast({
        title: 'Error',
        description: 'Failed to update personality',
        variant: 'destructive',
      });
    }
  };

  const incrementViews = useCallback(async (personalityId: string) => {
    try {
      await supabase.rpc('increment_personality_views', {
        personality_id: personalityId,
      });
    } catch (err) {
      console.error('Error incrementing personality views:', err);
    }
  }, []);

  useEffect(() => {
    if (autoFetch) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- effect synchronizes state with external props/data; React Compiler can't infer the sync direction. Documented exemption from the eslint.config.js staged-ratchet plan.
      fetchPersonalities();
    }
  }, [autoFetch]);

  return {
    personalities,
    totalCount,
    loading,
    error,
    hasMore,
    fetchPersonalities,
    createPersonality,
    updatePersonality,
    incrementViews,
    refetchPersonalities: fetchPersonalities,
  };
}

/**
 * Small one-shot hook for the Featured rail on /personalities.
 * Returns up to `limit` is_featured=true personalities, sorted by view_count.
 */
// Stable empty fallback so consumers' memos/effects don't re-run every render.
const NO_PERSONALITIES: Personality[] = [];

export function useFeaturedPersonalities(limit: number = 8) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['personalities-featured', limit],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('personalities')
        .select('*')
        .eq('visibility', 'public')
        .eq('is_featured', true)
        .order('view_count', { ascending: false })
        .limit(limit);
      if (error) throw error;
      return (data || []).map(transformRow);
    },
  });

  return {
    featured: data ?? NO_PERSONALITIES,
    loading: isLoading,
    error: error ? error.message || 'Failed to load featured personalities' : null,
  };
}

export interface ProfessionFacet {
  profession: string;
  count: number;
}

/**
 * Returns top-N professions with counts via the `get_personality_profession_facets` RPC.
 * Falls back to an empty list on failure so the filter bar still renders.
 */
export function useProfessionFacets(limit: number = 15) {
  const lim = Math.max(limit, 20);
  const { data, isLoading } = useQuery({
    queryKey: ['personality-profession-facets', lim],
    queryFn: async (): Promise<ProfessionFacet[]> => {
      const { data, error } = await supabase.rpc('get_personality_profession_facets', { lim });
      if (error) {
        console.warn('profession facets RPC failed:', error.message);
        throw error;
      }
      return (data || []).map((row: Record<string, unknown>) => ({
        profession: row.profession as string,
        count: Number(row.cnt ?? row.count ?? 0),
      }));
    },
  });

  const facets = useMemo(() => (data ?? []).slice(0, limit), [data, limit]);
  return { facets, loading: isLoading };
}
