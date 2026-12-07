import { useQuery } from '@tanstack/react-query';
import { untypedFrom, untypedRpc } from '@/integrations/supabase/untyped';
import { useAuth } from '@/hooks/useAuth';
import { HANKY_CODE } from '@/lib/flags';
import {
  createDecorLoader,
  EMPTY_DECOR,
  type AvatarDecorData,
  type DecorSide,
} from '@/lib/avatarDecor';
import { fetchHankyVariants } from '@/hooks/useHankySignals';

let colorMap: Promise<Map<string, string>> | null = null;
function hankyColorMap() {
  colorMap ??= fetchHankyVariants()
    .then((vs) => new Map(vs.map((v) => [v.variantId, v.colorId])))
    .catch((e) => {
      colorMap = null; // retry on the next batch
      throw e;
    });
  return colorMap;
}

const hankyOrder = () => new Map(HANKY_CODE.map((h, i) => [h.id, i]));

/**
 * One avatar_decor call for the batch, then — only for members who allow the
 * pin — one select on user_hanky_signals. RLS on that table decides whether
 * this viewer sees any colour; anon never reaches it (show_hanky is false).
 */
export async function fetchAvatarDecorBatch(ids: string[]): Promise<Map<string, AvatarDecorData>> {
  const { data, error } = await untypedRpc<
    { user_id: string; flags: string[] | null; show_hanky: boolean }[]
  >('avatar_decor', { p_user_ids: ids });
  // Throw the PostgrestError itself: its `code` (e.g. PGRST202, function missing)
  // is what the global retry predicate reads to stop retrying.
  if (error) throw error;

  const out = new Map<string, AvatarDecorData>();
  for (const r of data ?? []) out.set(r.user_id, { flagIds: r.flags ?? [], hanky: [] });

  const hankyIds = (data ?? []).filter((r) => r.show_hanky).map((r) => r.user_id);
  if (!hankyIds.length) return out;

  const [{ data: signals, error: signalsError }, colors] = await Promise.all([
    untypedFrom('user_hanky_signals')
      .select('user_id, variant_id, side')
      .in('user_id', hankyIds)
      .is('revoked_at', null),
    // Colour-map failure must not cost the member their flag ring either.
    hankyColorMap().catch(() => null),
  ]);
  // A hanky failure must not cost the member their flag ring.
  if (signalsError || !colors) return out;

  for (const s of signals ?? []) {
    const colorId = colors.get(s.variant_id as string);
    const decor = out.get(s.user_id as string);
    if (colorId && decor) decor.hanky.push({ colorId, side: s.side as DecorSide });
  }
  const order = hankyOrder();
  for (const d of out.values())
    d.hanky.sort((a, b) => (order.get(a.colorId) ?? 999) - (order.get(b.colorId) ?? 999));
  return out;
}

export const loadAvatarDecor = createDecorLoader(fetchAvatarDecorBatch);

/** Decor for one avatar. Calls from the same render tick share one request. */
export function useAvatarDecor(userId: string | null | undefined) {
  const { user, loading } = useAuth();
  return useQuery({
    // viewer id in the key: what you may see changes when you sign in or out
    queryKey: ['avatar-decor', userId, user?.id ?? null],
    queryFn: () => loadAvatarDecor(userId!),
    // Wait for auth: an anon read first would cache the signed-out answer.
    enabled: !!userId && !loading,
    staleTime: 5 * 60 * 1000,
    placeholderData: EMPTY_DECOR,
  });
}
