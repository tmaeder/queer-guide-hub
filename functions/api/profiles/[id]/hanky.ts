import {
  privateJson,
  verifyAdultAffirmation,
  type AdultAffirmationEnv,
} from '../../../_lib/adultAffirmation';
import type { Env as SupabaseEnv } from '../../../_lib/sitemap';

type Env = AdultAffirmationEnv & SupabaseEnv;
type JsonRow = Record<string, unknown>;

async function restRows(
  env: Env,
  table: string,
  query: URLSearchParams,
): Promise<JsonRow[] | null> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
  const response = await fetch(
    `${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/${table}?${query.toString()}`,
    {
      headers: {
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
        Accept: 'application/json',
      },
    },
  );
  if (!response.ok) return null;
  return (await response.json()) as JsonRow[];
}

export const onRequestGet: PagesFunction<Env> = async ({ request, env, params }) => {
  if (!env.AGE_AFFIRMATION_SECRET) return privateJson({ error: 'not_configured' }, 503);
  const safeMode = (request.headers.get('cookie') ?? '')
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith('qg_safe_mode='))
    ?.slice('qg_safe_mode='.length);
  if (safeMode !== 'off') {
    return privateJson({ error: 'safe_mode_blocks_signals' }, 403);
  }
  if (!(await verifyAdultAffirmation(request, env.AGE_AFFIRMATION_SECRET))) {
    return privateJson({ error: 'adult_affirmation_required' }, 401);
  }

  const profileId = String(params.id ?? '');
  if (!/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(profileId)) {
    return privateJson({ error: 'invalid_profile' }, 400);
  }

  const profileQuery = new URLSearchParams({
    select: 'user_id,privacy_settings,moderation_status',
    user_id: `eq.${profileId}`,
    limit: '1',
  });
  const profiles = await restRows(env, 'profiles', profileQuery);
  const profile = profiles?.[0];
  const privacy = (profile?.privacy_settings ?? {}) as Record<string, unknown>;
  const visibility = privacy.profile_visibility ?? 'public';
  if (
    !profile ||
    visibility === false ||
    visibility === 'private' ||
    profile.moderation_status === 'suspended'
  ) {
    return privateJson({ error: 'profile_not_public' }, 404);
  }

  const signalQuery = new URLSearchParams({
    select:
      'id,variant_id,side,region_code,cultural_variants!inner(label,render_spec,node_id,cultural_nodes!inner(name,status))',
    user_id: `eq.${profileId}`,
    visibility: 'eq.public_adult',
    revoked_at: 'is.null',
    'cultural_variants.status': 'eq.published',
    'cultural_variants.cultural_nodes.status': 'eq.published',
    order: 'created_at.asc',
  });
  const rows = await restRows(env, 'user_hanky_signals', signalQuery);
  if (!rows) return privateJson({ error: 'signals_unavailable' }, 502);

  const revealMeaning = new URL(request.url).searchParams.get('reveal') === 'meaning';
  const nodeIds = rows
    .map((row) => (row.cultural_variants as JsonRow | null)?.node_id)
    .filter((id): id is string => typeof id === 'string');
  const meanings = new Map<
    string,
    Array<{
      value: string;
      geography: string | null;
      validFrom: string | null;
      validThrough: string | null;
    }>
  >();
  if (revealMeaning && nodeIds.length > 0) {
    const claimQuery = new URLSearchParams({
      select: 'subject_node_id,value_text,geography_code,valid_from,valid_through',
      subject_node_id: `in.(${nodeIds.join(',')})`,
      predicate: 'eq.meaning',
      status: 'eq.published',
    });
    const claims = await restRows(env, 'cultural_claims', claimQuery);
    for (const claim of claims ?? []) {
      if (typeof claim.subject_node_id === 'string' && typeof claim.value_text === 'string') {
        const validFrom = typeof claim.valid_from === 'string' ? claim.valid_from : null;
        const validThrough = typeof claim.valid_through === 'string' ? claim.valid_through : null;
        const today = new Date().toISOString().slice(0, 10);
        if ((validFrom && validFrom > today) || (validThrough && validThrough < today)) continue;
        const entries = meanings.get(claim.subject_node_id) ?? [];
        entries.push({
          value: claim.value_text,
          geography: typeof claim.geography_code === 'string' ? claim.geography_code : null,
          validFrom,
          validThrough,
        });
        meanings.set(claim.subject_node_id, entries);
      }
    }
  }

  return privateJson({
    signals: rows.map((row) => {
      const variant = (row.cultural_variants ?? {}) as JsonRow;
      const renderSpec = (variant.render_spec ?? {}) as JsonRow;
      const node = (variant.cultural_nodes ?? {}) as JsonRow;
      const nodeId = typeof variant.node_id === 'string' ? variant.node_id : '';
      const regionCode = typeof row.region_code === 'string' ? row.region_code : null;
      const meaning = (meanings.get(nodeId) ?? []).find(
        (claim) => !regionCode || !claim.geography || claim.geography === regionCode,
      );
      return {
        id: row.id,
        variantId: row.variant_id,
        registryId: renderSpec.registryId,
        colorName: variant.label ?? node.name,
        side: row.side,
        regionCode,
        ...(revealMeaning
          ? {
              meaning: meaning?.value ?? null,
              meaningRegion: meaning?.geography ?? null,
              meaningValidFrom: meaning?.validFrom ?? null,
              meaningValidThrough: meaning?.validThrough ?? null,
            }
          : {}),
      };
    }),
  });
};
