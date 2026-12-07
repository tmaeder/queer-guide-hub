import { useQueries } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { baseLanguage, type PersonalityEditorial } from '@/lib/personalityEditorial';

// One request per chunk, in list order, so "load more" on /personalities fetches only
// the new page (24 cards) instead of every card already shown. Each request used to
// cover the whole list: the database work grew with every page loaded.
const CHUNK_SIZE = 24;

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
