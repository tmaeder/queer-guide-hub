import {
  privateJson,
  verifyAdultAffirmation,
  type AdultAffirmationEnv,
} from '../../_lib/adultAffirmation';
import type { Env as SupabaseEnv } from '../../_lib/sitemap';

type Env = AdultAffirmationEnv & SupabaseEnv;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function rest(env: Env, table: string, query: URLSearchParams) {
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
  return response.ok ? ((await response.json()) as Array<Record<string, unknown>>) : null;
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  let body: { nodeIds?: unknown };
  try {
    body = (await request.json()) as { nodeIds?: unknown };
  } catch {
    return privateJson({ error: 'invalid_json' }, 400);
  }
  const nodeIds = Array.isArray(body.nodeIds)
    ? [
        ...new Set(
          body.nodeIds.filter((id): id is string => typeof id === 'string' && UUID.test(id)),
        ),
      ]
    : [];
  if (nodeIds.length === 0 || nodeIds.length > 12) {
    return privateJson({ error: 'invalid_node_ids' }, 400);
  }

  const nodes = await rest(
    env,
    'cultural_nodes',
    new URLSearchParams({
      select: 'id,sensitivity,artifact_kind,status',
      id: `in.(${nodeIds.join(',')})`,
      status: 'eq.published',
    }),
  );
  if (!nodes || nodes.length !== nodeIds.length)
    return privateJson({ error: 'nodes_unavailable' }, 404);

  const includesAdult = nodes.some((node) => node.sensitivity === 'adult');
  if (includesAdult) {
    const safeMode = (request.headers.get('cookie') ?? '')
      .split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith('qg_safe_mode='))
      ?.slice('qg_safe_mode='.length);
    if (safeMode !== 'off') return privateJson({ error: 'safe_mode_blocks_signals' }, 403);
    if (!env.AGE_AFFIRMATION_SECRET) return privateJson({ error: 'not_configured' }, 503);
    if (!(await verifyAdultAffirmation(request, env.AGE_AFFIRMATION_SECRET))) {
      return privateJson({ error: 'adult_affirmation_required' }, 401);
    }
  }

  const assignments = await rest(
    env,
    'cultural_assignments',
    new URLSearchParams({
      select: 'node_id,entity_type,entity_id',
      node_id: `in.(${nodeIds.join(',')})`,
      status: 'eq.approved',
      placement: 'in.(map,filter)',
      entity_type: 'in.(venue,event,city,country)',
    }),
  );
  if (!assignments) return privateJson({ error: 'assignments_unavailable' }, 502);
  return privateJson({ assignments });
};
