import { isPublishedKnowledgeEntry } from '@/config/knowledgeSections';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { termsByArticle } from '@/lib/knowledge/indexPolicy';
export function useArticleTerms(slug: string, affirmed: boolean) {
  const slugs = termsByArticle.get(slug) ?? [];
  return useQuery({
    queryKey: ['knowledge-terms', slug, affirmed],
    staleTime: 300000,
    queryFn: async () => {
      const query = supabase
        .from('unified_tags')
        .select(
          'id,slug,name,description,description_i18n,long_description,is_adult,publication_role,knowledge_published_at,verification_status,entity_kind',
        )
        .in('slug', slugs)
        .eq('status', 'active')
        .eq('restoration_review_required', false)
        .order('name');
      const result = await (affirmed ? query : query.eq('is_adult', false));
      if (result.error) throw result.error;
      return result.data.filter(isPublishedKnowledgeEntry);
    },
  });
}
