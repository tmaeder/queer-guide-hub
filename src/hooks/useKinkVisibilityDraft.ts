import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useToast } from '@/hooks/use-toast';
import { useMyKinkVisibility, useSetKinkVisibility } from '@/hooks/useKinkVisibility';
import type { KinkCategoryVisibility, KinkTier } from '@/lib/kinks/types';

type Row = Omit<KinkCategoryVisibility, 'category_id'>;
type Patch = { category_id: string; tier?: KinkTier; include_in_share?: boolean };

/**
 * Saved per-category visibility plus optimistic edits that save immediately.
 * `save` writes only the given categories; the column a patch leaves out keeps
 * its saved value (the upsert needs full rows). Saves run one after another,
 * in order. A failed save drops only the edits it wrote that nothing newer has
 * replaced, refetches the stored rows and toasts.
 */
export function useKinkVisibilityDraft() {
  const { toast } = useToast();
  const qc = useQueryClient();
  const { data: saved, isError } = useMyKinkVisibility();
  const mutation = useSetKinkVisibility();
  const [edits, setEdits] = useState<Map<string, Row>>(new Map());
  const [pending, setPending] = useState(0);
  const chain = useRef<Promise<unknown>>(Promise.resolve());

  const get = (categoryId: string): Row => {
    const s = saved?.get(categoryId);
    return (
      edits.get(categoryId) ?? {
        tier: s?.tier ?? 'private',
        include_in_share: s?.include_in_share ?? false,
      }
    );
  };

  /** Whether the category has a stored row or an edit (no row = private by default). */
  const has = (categoryId: string) => edits.has(categoryId) || !!saved?.has(categoryId);

  /** Resolves once this save (and every earlier one) settled; true if this one was stored. */
  const save = (patches: Patch[]): Promise<boolean> => {
    if (!patches.length) return chain.current.then(() => true);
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
    setPending((n) => n + 1);
    const run = chain.current
      .then(() => mutation.mutateAsync(rows))
      .then(
        () => true,
        (error: unknown) => {
          setEdits((prev) => {
            const next = new Map(prev);
            for (const { category_id, tier, include_in_share } of rows) {
              const current = next.get(category_id);
              if (current?.tier === tier && current.include_in_share === include_in_share) {
                next.delete(category_id);
              }
            }
            return next;
          });
          void qc.invalidateQueries({ queryKey: ['kink-visibility', 'me'] });
          toast({ title: 'Could not save', description: (error as Error).message });
          return false;
        },
      )
      .finally(() => setPending((n) => n - 1));
    chain.current = run;
    return run;
  };

  return {
    get,
    has,
    save,
    loaded: saved !== undefined,
    loadFailed: isError,
    isSaving: pending > 0,
  };
}
