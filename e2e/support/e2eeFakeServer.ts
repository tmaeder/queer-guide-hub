import type { BrowserContext, Route } from '@playwright/test';

/**
 * In-browser stand-in for the E2EE key tables + RPCs (supabase/migrations/
 * *_messaging_e2ee.sql). Without it every signed-in run would register a new
 * device for the test account and publish a key epoch on the production
 * fixture thread: the 20-active-device cap would be hit after ~20 runs.
 *
 * The browser still does all the real cryptography; only key storage is local.
 * Exposes `state` so specs can assert what a server would have received.
 */
type Row = Record<string, unknown>;
const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, HEAD, POST, OPTIONS',
  'access-control-allow-headers':
    'authorization, apikey, content-type, x-client-info, prefer, accept-profile, content-profile',
};

/** Apply the PostgREST filters this client uses: eq., in.(…), is.null. */
function matches(row: Row, params: URLSearchParams): boolean {
  for (const [col, expr] of params) {
    if (col === 'select' || col === 'order' || col === 'limit') continue;
    const v = row[col] ?? null;
    if (expr.startsWith('eq.')) {
      if (String(v) !== expr.slice(3)) return false;
    } else if (expr.startsWith('in.(')) {
      const list = expr
        .slice(4, -1)
        .split(',')
        .map((s) => s.replace(/^"|"$/g, ''));
      if (!list.includes(String(v))) return false;
    } else if (expr === 'is.null') {
      if (v !== null) return false;
    } else {
      throw new Error(`e2eeFakeServer: unsupported filter ${col}=${expr}`);
    }
  }
  return true;
}

export async function fakeE2EEServer(context: BrowserContext) {
  const state = {
    e2ee_devices: [] as Row[],
    e2ee_conversation_epochs: [] as Row[],
    e2ee_key_wraps: [] as Row[],
    rpcCalls: [] as string[],
  };
  let n = 0;

  await context.route(
    /\/rest\/v1\/(?:e2ee_devices|e2ee_conversation_epochs|e2ee_key_wraps|rpc\/e2ee_[a-z_]+)(?:\?|$)/,
    async (route: Route) => {
      const req = route.request();
      const url = new URL(req.url());
      const name = url.pathname.split('/').at(-1)!;
      if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS });
      if (req.method() === 'GET' || req.method() === 'HEAD') {
        const rows = (state[name as keyof typeof state] as Row[]).filter((r) =>
          matches(r, url.searchParams),
        );
        return route.fulfill({ status: 200, headers: CORS, json: rows });
      }
      const a = (req.postDataJSON() ?? {}) as Row;
      state.rpcCalls.push(name);
      // The caller's user id, from the bearer JWT (as auth.uid() would read it).
      const jwt =
        (req.headers()['authorization'] ?? '').replace(/^Bearer /i, '').split('.')[1] ?? '';
      const owner = JSON.parse(Buffer.from(jwt, 'base64url').toString() || '{}').sub as string;
      if (name === 'e2ee_register_device') {
        const id = `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
        state.e2ee_devices.push({
          id,
          user_id: owner,
          public_key: a.p_public_key,
          revoked_at: null,
        });
        return route.fulfill({ status: 200, headers: CORS, json: id });
      }
      if (name === 'e2ee_set_signing_key') {
        const d = state.e2ee_devices.find((r) => r.id === a.p_device && r.user_id === owner);
        if (!d || (d.signing_key && d.signing_key !== a.p_signing_key))
          return route.fulfill({
            status: 403,
            headers: CORS,
            json: { message: 'e2ee_signing_key_not_set' },
          });
        d.signing_key = a.p_signing_key;
        return route.fulfill({ status: 200, headers: CORS, json: null });
      }
      if (name === 'e2ee_revoke_device') {
        const d = state.e2ee_devices.find((r) => r.id === a.p_device);
        if (d) d.revoked_at = new Date().toISOString();
        return route.fulfill({ status: 200, headers: CORS, json: null });
      }
      const wraps = (a.p_wraps as Row[]) ?? [];
      if (name === 'e2ee_publish_epoch') {
        const max = Math.max(
          0,
          ...state.e2ee_conversation_epochs
            .filter((e) => e.conversation_id === a.p_conversation)
            .map((e) => Number(e.epoch)),
        );
        if (a.p_epoch !== max + 1)
          return route.fulfill({
            status: 400,
            headers: CORS,
            json: { message: 'e2ee_epoch_conflict' },
          });
        state.e2ee_conversation_epochs.push({
          conversation_id: a.p_conversation,
          epoch: a.p_epoch,
        });
        for (const w of wraps)
          state.e2ee_key_wraps.push({
            ...w,
            conversation_id: a.p_conversation,
            epoch: a.p_epoch,
            wrapper_device_id: a.p_device,
          });
        return route.fulfill({ status: 200, headers: CORS, json: null });
      }
      if (name === 'e2ee_add_wraps') {
        for (const w of wraps)
          state.e2ee_key_wraps.push({
            ...w,
            conversation_id: a.p_conversation,
            wrapper_device_id: a.p_device,
          });
        return route.fulfill({ status: 200, headers: CORS, json: wraps.length });
      }
      return route.abort('blockedbyclient');
    },
  );
  return state;
}
