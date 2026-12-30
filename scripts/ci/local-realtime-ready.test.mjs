import test from 'node:test';
import assert from 'node:assert/strict';
import {
  localAuthRequest,
  localSocketUrl,
  joinResult,
  verifyPrivateInbox,
} from './local-realtime-ready.mjs';

const api = 'http://127.0.0.1:54321';
const owner = '00000000-0000-4000-8000-000000000001';
const foreign = '00000000-0000-4000-8000-000000000002';
const denial = new Error('You do not have permissions to read from this Channel topic');

test('HTTP and WebSocket transports are restricted to the exact local endpoints', () => {
  localAuthRequest(api + '/auth/v1/token?grant_type=password', api);
  localAuthRequest(new Request(api + '/auth/v1/token'), api);
  localSocketUrl('ws://127.0.0.1:54321/realtime/v1/websocket?vsn=1.0.0', api);
  for (const url of [
    'https://queer.guide/auth/v1/token',
    'http://127.0.0.1:54322/auth/v1/token',
    api + '/rest/v1/token',
    'http://localhost:54321/auth/v1/token',
  ]) {
    assert.throws(() => localAuthRequest(url, api));
  }
  for (const url of [
    'wss://queer.guide/realtime/v1/websocket',
    'ws://127.0.0.1:54322/realtime/v1/websocket',
    'ws://127.0.0.1:54321/socket/websocket',
    'ws://localhost:54321/realtime/v1/websocket',
  ]) {
    assert.throws(() => localSocketUrl(url, api));
  }
  assert.throws(() =>
    localSocketUrl('ws://remote.example/realtime/v1/websocket', 'https://remote.example'),
  );
});

test('only explicit server authorization denial qualifies; timeout and transport error never do', () => {
  assert.equal(joinResult('SUBSCRIBED', undefined, 'owner'), true);
  assert.equal(joinResult('CHANNEL_ERROR', denial, 'foreign'), true);
  for (const status of ['TIMED_OUT', 'CLOSED', 'CHANNEL_ERROR', 'SUBSCRIBED']) {
    assert.equal(joinResult(status, new Error('socket disconnected'), 'foreign'), false);
  }
  assert.equal(joinResult('CHANNEL_ERROR', denial, 'owner'), false);
});

function fixture(results) {
  const calls = [],
    removed = [];
  return {
    calls,
    removed,
    client: {
      channel(topic, options) {
        const n = calls.length;
        calls.push({ topic, options });
        return {
          on(kind, filter) {
            calls[n].kind = kind;
            calls[n].filter = filter;
            return this;
          },
          subscribe(cb) {
            const [status, error] = results[n];
            queueMicrotask(() => cb(status, error));
          },
        };
      },
      async removeChannel(channel) {
        removed.push(channel);
      },
    },
  };
}

test('readiness uses real-shaped owner/foreign/owner private subscriptions and cleans each', async () => {
  const f = fixture([['SUBSCRIBED'], ['CHANNEL_ERROR', denial], ['SUBSCRIBED']]);
  await verifyPrivateInbox(f.client, owner, 100);
  assert.deepEqual(
    f.calls,
    [owner, foreign, owner].map((uid) => ({
      topic: `inbox:${uid}`,
      options: { config: { private: true } },
      kind: 'broadcast',
      filter: { event: 'inbox_changed' },
    })),
  );
  assert.equal(f.removed.length, 3);
});

test('foreign success, timeout, unrelated channel failure, and failed post-denial positive fail', async () => {
  for (const bad of [
    ['SUBSCRIBED'],
    ['TIMED_OUT'],
    ['CHANNEL_ERROR', new Error('transport failure')],
  ]) {
    const f = fixture([['SUBSCRIBED'], bad]);
    await assert.rejects(
      verifyPrivateInbox(f.client, owner, 100),
      /foreign channel verification failed/,
    );
    assert.equal(f.removed.length, 2);
  }
  const f = fixture([['SUBSCRIBED'], ['CHANNEL_ERROR', denial], ['TIMED_OUT']]);
  await assert.rejects(
    verifyPrivateInbox(f.client, owner, 100),
    /owner channel verification failed/,
  );
  assert.equal(f.removed.length, 3);
  await assert.rejects(
    verifyPrivateInbox(f.client, foreign, 100),
    /Invalid disposable inbox owner/,
  );
});
