import { isAdultCategoryName } from '@/components/resources/categoryMeta';
import { isPublishedKnowledgeEntry } from '@/config/knowledgeSections';
import { useAuth } from '@/hooks/useAuth';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { termsByArticle } from '@/lib/knowledge/indexPolicy';

type TermMetadata = {
  id: string;
  slug: string;
  status: string | null;
  is_adult: boolean | null;
  is_sensitive: boolean | null;
  restoration_review_required: boolean | null;
  publication_role: string | null;
  knowledge_published_at: string | null;
  verification_status: string | null;
  entity_kind: string | null;
  updated_at: string | null;
};
type Assignment = {
  tag_id: string;
  category_id: string;
  tag_categories: { id: string; name: string; parent_id: string | null } | null;
};
type ParentCategory = { id: string; name: string };
type TermLink = { id: string; slug: string; name: string };

// Keep the two previously identified stricter legacy routes as additional
// protection, never as a replacement for the live flag and category gate.
const stricterLegacy = new Set(['middle-spoon', 'sexparty']);

export function eligibleArticleTermMetadata(
  rows: readonly TermMetadata[],
  assignments: readonly Assignment[],
  parents: readonly ParentCategory[],
  affirmed: boolean,
): TermMetadata[] {
  const parentNames = new Map(parents.map(({ id, name }) => [id, name]));
  return rows.filter((row) => {
    if (
      !row.id ||
      !row.slug ||
      !row.updated_at ||
      row.status !== 'active' ||
      row.restoration_review_required !== false ||
      typeof row.is_adult !== 'boolean' ||
      typeof row.is_sensitive !== 'boolean' ||
      !isPublishedKnowledgeEntry({
        publication_role: row.publication_role,
        knowledge_published_at: row.knowledge_published_at,
        verification_status: row.verification_status,
        status: row.status,
        restoration_review_required: row.restoration_review_required,
        entity_kind: row.entity_kind,
      }) ||
      (row.is_sensitive === true &&
        !['reviewed', 'locked'].includes(row.verification_status ?? '')) ||
      (!affirmed && (row.is_adult !== false || stricterLegacy.has(row.slug)))
    )
      return false;
    const categories = assignments.filter((a) => a.tag_id === row.id);
    // Never guess a missing category, assignment or parent is safe.
    if (categories.length === 0) return false;
    return categories.every(({ category_id, tag_categories: category }) => {
      if (!category || category.id !== category_id || !category.name?.trim()) return false;
      const parent = category.parent_id ? parentNames.get(category.parent_id) : null;
      if (category.parent_id && !parent?.trim()) return false;
      return affirmed || (!isAdultCategoryName(category.name) && !isAdultCategoryName(parent));
    });
  });
}

export function useArticleTerms(slug: string, affirmed: boolean, checking: boolean) {
  const { user, loading } = useAuth();
  const slugs = termsByArticle.get(slug) ?? [];
  const ready = !checking && !loading;
  const query = useQuery({
    queryKey: ['knowledge-term-links', slug, affirmed, user?.id ?? null],
    enabled: ready && slugs.length > 0,
    staleTime: 0,
    gcTime: 0,
    queryFn: async ({ signal }): Promise<TermLink[]> => {
      // This new grouping surface is links-only. No child description, HTML,
      // translation or source URL is read. The original direct term route
      // remains responsible for its existing full content gate.
      const metadata = supabase
        .from('unified_tags')
        .select(
          'id,slug,status,is_adult,is_sensitive,restoration_review_required,publication_role,knowledge_published_at,verification_status,entity_kind,updated_at',
        )
        .in('slug', slugs)
        .eq('status', 'active')
        .eq('restoration_review_required', false);
      const result = await (affirmed ? metadata : metadata.eq('is_adult', false)).abortSignal(
        signal,
      );
      signal.throwIfAborted();
      if (result.error) throw result.error;
      const rows = (result.data ?? []) as unknown as TermMetadata[];
      if (rows.length === 0) return [];
      const categoryResult = await supabase
        .from('tag_category_assignments')
        .select('tag_id,category_id,tag_categories(id,name,parent_id)')
        .in(
          'tag_id',
          rows.map((row) => row.id),
        )
        .abortSignal(signal);
      signal.throwIfAborted();
      if (categoryResult.error) throw categoryResult.error;
      const assignments = (categoryResult.data ?? []) as unknown as Assignment[];
      const parentIds = [
        ...new Set(
          assignments.flatMap((row) =>
            row.tag_categories?.parent_id ? [row.tag_categories.parent_id] : [],
          ),
        ),
      ];
      const parents = parentIds.length
        ? await supabase
            .from('tag_categories')
            .select('id,name')
            .in('id', parentIds)
            .abortSignal(signal)
        : { data: [], error: null };
      signal.throwIfAborted();
      if (parents.error) throw parents.error;
      const allowed = eligibleArticleTermMetadata(
        rows,
        assignments,
        (parents.data ?? []) as ParentCategory[],
        affirmed,
      );
      if (allowed.length === 0) return [];
      const byId = new Map(allowed.map((row) => [row.id, row]));
      // Fetch labels only after the exact metadata gate, with an updated_at
      // comparison to avoid displaying a renamed/reclassified stale record.
      const names = supabase
        .from('unified_tags')
        .select('id,slug,name,is_adult,updated_at')
        .in('id', [...byId.keys()])
        .eq('status', 'active')
        .eq('restoration_review_required', false)
        .order('name');
      const labels = await (affirmed ? names : names.eq('is_adult', false)).abortSignal(signal);
      if (labels.error) throw labels.error;
      signal.throwIfAborted();
      return (labels.data ?? []).flatMap((row) => {
        const original = byId.get(row.id);
        return original &&
          row.slug === original.slug &&
          row.updated_at === original.updated_at &&
          row.is_adult === original.is_adult &&
          typeof row.name === 'string' &&
          row.name.trim()
          ? [{ id: row.id, slug: row.slug, name: row.name }]
          : [];
      });
    },
  });
  return { ...query, ready };
}
