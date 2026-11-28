import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';

/**
 * Approved glossary aliases for a set of tags, so the interaction lookup finds
 * "G" → GHB or "Tina" → Methamphetamine. Approved only: an `auto` alias is an
 * unreviewed machine guess, and the same rule governs display and auto-tagging.
 * A failed read degrades to "names only" rather than blocking the lookup.
 */
export function useSubstanceAliases(tagIds: readonly string[]) {
  const ids = [...tagIds].sort();
  return useQuery({
    queryKey: ['substance-aliases', ids],
    enabled: ids.length > 0,
    staleTime: 60 * 60 * 1000,
    queryFn: async (): Promise<Map<string, string[]>> => {
      const { data, error } = await supabase
        .from('tag_aliases')
        .select('canonical_tag_id, alias_name')
        .in('canonical_tag_id', ids)
        .eq('review_status', 'approved');
      if (error) throw error;
      const m = new Map<string, string[]>();
      for (const row of data ?? []) {
        const list = m.get(row.canonical_tag_id) ?? [];
        list.push(row.alias_name);
        m.set(row.canonical_tag_id, list);
      }
      return m;
    },
  });
}
