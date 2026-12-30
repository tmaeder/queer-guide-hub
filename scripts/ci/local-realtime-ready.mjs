// CI-only genuine private-channel readiness. No live credentials, no mock transport.
import { pathToFileURL } from 'node:url';
import { assertLocalApi, assertLocalTestEnvironment } from './local-test-backend.mjs';

const UUID = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const FOREIGN = '00000000-0000-4000-8000-000000000002';

class LocalReadinessError extends Error {}

function requireValue(condition, message) {
  if (!condition) throw new LocalReadinessError(message);
}

export function localAuthRequest(input, api) {
  assertLocalApi(api);
  const target = new URL(input instanceof Request ? input.url : input);
  requireValue(
    target.origin === new URL(api).origin &&
      target.pathname === '/auth/v1/token' &&
      !target.username &&
      !target.password &&
      !target.hash,
    'Local realtime readiness attempted to leave its local login endpoint',
  );
}

export function localSocketUrl(value, api) {
  assertLocalApi(api);
  const expected = new URL(api);
  expected.protocol = 'ws:';
  const target = new URL(value);
  requireValue(
    target.origin === expected.origin &&
      target.pathname === '/realtime/v1/websocket' &&
      !target.username &&
      !target.password &&
      !target.hash,
    'Local realtime readiness attempted to leave its local websocket endpoint',
  );
}

export function joinResult(status, error, expected) {
  if (status === 'SUBSCRIBED') return expected === 'owner';
  if (status === 'CHANNEL_ERROR') {
    // Realtime returns the explicit topic authorization error. A timeout,
    // disconnect or unrelated channel error is not evidence of denial.
    return (
      expected === 'foreign' &&
      /permissions to read|not authorized|unauthorized|permission denied/i.test(
        String(error?.message || ''),
      )
    );
  }
  return false;
}

export async function verifyPrivateInbox(client, ownerId, timeout = 20_000) {
  requireValue(UUID.test(ownerId) && ownerId !== FOREIGN, 'Invalid disposable inbox owner');
  async function check(uid, expected) {
    const channel = client
      .channel(`inbox:${uid}`, { config: { private: true } })
      .on('broadcast', { event: 'inbox_changed' }, () => {});
    try {
      const result = await new Promise((resolve) => {
        const timer = setTimeout(() => resolve({ status: 'TIMED_OUT' }), timeout);
        channel.subscribe((status, error) => {
          if (!['SUBSCRIBED', 'CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) return;
          clearTimeout(timer);
          resolve({ status, error });
        }, timeout);
      });
      requireValue(
        joinResult(result.status, result.error, expected),
        `Local private inbox ${expected} channel verification failed (${result.status})`,
      );
    } finally {
      await client.removeChannel(channel);
    }
  }
  // An allowed join before and after the explicit denial rules out a dead socket.
  await check(ownerId, 'owner');
  await check(FOREIGN, 'foreign');
  await check(ownerId, 'owner');
}

async function main() {
  assertLocalTestEnvironment(process.env);
  requireValue(
    process.env.NODE_USE_ENV_PROXY !== '1',
    'Local realtime readiness disallows environment proxies',
  );
  const api = process.env.VITE_SUPABASE_URL;
  const { createClient } = await import('@supabase/supabase-js');
  // The SDK still provides the actual auth and Phoenix channel protocol.
  // Restrict its transport before any HTTP or WebSocket request.
  const client = createClient(api, process.env.VITE_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: {
      fetch: (input, init) => {
        localAuthRequest(input, api);
        return fetch(input, { ...init, redirect: 'error' });
      },
    },
    realtime: {
      transport: class LocalSocket extends WebSocket {
        constructor(url, protocols) {
          localSocketUrl(url, api);
          super(url, protocols);
        }
      },
    },
  });
  try {
    const { data, error } = await client.auth.signInWithPassword({
      email: process.env.E2E_ADMIN_EMAIL,
      password: process.env.E2E_ADMIN_PASSWORD,
    });
    const uid = data?.user?.id;
    requireValue(
      !error &&
        uid === process.env.E2E_INBOX_OWNER_ID &&
        UUID.test(uid) &&
        data?.session?.access_token,
      'Disposable local inbox login did not return the expected user',
    );
    await client.realtime.setAuth(data.session.access_token);
    await verifyPrivateInbox(client, uid);
    console.log('Local Realtime: owner inbox subscribed; foreign inbox denied; owner rejoined.');
  } finally {
    client.realtime.disconnect();
  }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    // Do not print a raw SDK error, URL, token or a disposable user's identifier.
    console.error(
      error instanceof LocalReadinessError
        ? error.message
        : 'Genuine local private Realtime readiness failed.',
    );
    process.exitCode = 1;
  });
}
