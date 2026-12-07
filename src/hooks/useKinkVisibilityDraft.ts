import { useState } from 'react';
import { useToast } from '@/hooks/use-toast';
import { useMyKinkVisibility, useSetKinkVisibility } from '@/hooks/useKinkVisibility';
import type { KinkCategoryVisibility, KinkTier } from '@/lib/kinks/types';

type Row = Omit<KinkCategoryVisibility, 'category_id'>;

/**
 * Saved per-category visibility plus optimistic edits that save immediately.
 * `save` writes only the given categories; the column a patch leaves out keeps
 * its saved value (the upsert needs full rows). A failed save reverts and toasts.
 */
export function useKinkVisibilityDraft() {
  const { toast } = useToast();
  const { data: saved } = useMyKinkVisibility();
  const mutation = useSetKinkVisibility();
  const [edits, setEdits] = useState<Map<string, Row>>(new Map());

  const get = (categoryId: string): Row => {
    const s = saved?.get(categoryId);
    return (
      edits.get(categoryId) ?? {
        tier: s?.tier ?? 'private',
        include_in_share: s?.include_in_share ?? false,
      }
    );
  };

  const save = (
    patches: { category_id: string; tier?: KinkTier; include_in_share?: boolean }[],
  ) => {
    if (!patches.length) return;
    const rows = patches.map(({ category_id, ...patch }) => ({
      category_id,
      ...get(category_id),
      ...patch,
    }));
    setEdits((prev) => {
      const next = new Map(prev);
      for (const { category_id, ...row } of rows) next.set(category_id, row);
      return next;
    });
    // mutateAsync, not mutate: mutate-level callbacks fire only for the latest call.
    mutation.mutateAsync(rows).catch((error: unknown) => {
      setEdits((prev) => {
        const next = new Map(prev);
        for (const { category_id } of rows) {
          const old = edits.get(category_id);
          if (old) next.set(category_id, old);
          else next.delete(category_id);
        }
        return next;
      });
      toast({ title: 'Could not save', description: (error as Error).message });
    });
  };

  return { get, save, loaded: saved !== undefined };
}
