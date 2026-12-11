import { useQueries } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { baseLanguage, type PersonalityEditorial } from '@/lib/personalityEditorial';

// One request per chunk, in list order, so "load more" on /personalities fetches only
// the new page (24 cards) instead of every card already shown. Each request used to
// cover the whole list: the database work grew with every page loaded.
const CHUNK_SIZE = 24;

/**
 * The same rows from the edge-cached endpoint (functions/api/v1/
 * personality-editorial.ts), shared between visitors for 10 minutes. Returns
 * null on any failure, including local dev where the endpoint does not exist,
 * so the caller falls back to the RPC.
 */
async function fetchEdgeCached(
  ids: string[],
  language: string,
): Promise<PersonalityEditorial[] | null> {
  try {
    const qs = new URLSearchParams({ ids: ids.join(','), lang: language });
    const res = await fetch(`/api/v1/personality-editorial?${qs}`);
    if (!res.ok || !(res.headers.get('content-type') ?? '').includes('application/json'))
      return null;
    const rows = await res.json();
    return Array.isArray(rows) ? (rows as PersonalityEditorial[]) : null;
  } catch {
    return null;
  }
}

/** Editorial overlay for the given personalities; locale changes refetch. */
export function usePersonalityEditorial(ids: string[]) {
  const { i18n } = useTranslation();
  const language = baseLanguage(i18n.resolvedLanguage || i18n.language || 'en');
  const recordIds = [...new Set(ids)];
  const chunks: string[][] = [];
  for (let start = 0; start < recordIds.length; start += CHUNK_SIZE) {
    chunks.push(recordIds.slice(start, start + CHUNK_SIZE));
  }
  return useQueries({
    queries: chunks.map((chunk) => ({
      queryKey: ['personality-editorial', chunk, language],
      staleTime: 60_000,
      retry: false,
      queryFn: async () => {
        const cached = await fetchEdgeCached(chunk, language);
        if (cached) return cached;
        const { data, error } = await untypedRpc<PersonalityEditorial[]>(
          'personality_public_editorial',
          { p_ids: chunk, p_lang: language },
        );
        if (error) throw error;
        return data ?? [];
      },
    })),
    combine: (results) =>
      new Map(results.flatMap((r) => r.data ?? []).map((row) => [row.personality_id, row])),
  });
}
