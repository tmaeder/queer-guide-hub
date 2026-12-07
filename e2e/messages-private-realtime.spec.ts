import { test, expect } from '@playwright/test';
import { preventMessageDelivery } from './support/noMessageDelivery';
import { preserveInboxFixtures } from './support/inboxFixtureTransport';

/**
 * Private Realtime topics of an open conversation must join as PRIVATE and be
 * accepted for a participant. Without the realtime.messages policy the join
 * answers "error".
 *
 * Deliberately NOT in messages.spec.ts: that file is on the PR critical-path
 * list, which runs on a local backend with no Realtime, and a skip there must
 * be allowlisted AND pass in the post-deploy production check, which runs
 * before the database migration that adds the policy has applied. This file
 * runs in the nightly suite against production instead.
 *
 * Same guards as messages.spec.ts: key sync and fixture writes stay in the
 * browser, so the run never registers a device or touches production rows.
 */
const SIGNED_IN = Boolean(process.env.E2E_ADMIN_EMAIL || process.env.E2E_STORAGE_STATE);
const CONVERSATION = 'e2e00000-0000-4000-8000-0000000000c0';
const OWNER = process.env.E2E_INBOX_OWNER_ID || 'dfec8c70-5b7d-4e31-bf0e-1fc1521a0720';

/** Topic prefix (without `realtime:`) for each private channel a chat opens. */
const TOPICS = [
  ['typing', 'typing'],
  ['presence', 'presence:conversation'],
] as const;

test.use({ serviceWorkers: 'block' });

test.describe('/messages — private realtime topics', () => {
  test.skip(!SIGNED_IN, 'Needs a signed-in session');
  test.skip(process.env.MODE === 'local', 'Needs hosted Realtime');

  test.beforeEach(async ({ page }) => {
    await preventMessageDelivery(page.context(), CONVERSATION);
    await preserveInboxFixtures(page.context(), {
      ownerId: OWNER,
      conversationId: CONVERSATION,
      mailIds: [],
    });
  });

  for (const [label, prefix] of TOPICS) {
    test(`the ${label} channel joins its private conversation topic`, async ({ page }) => {
      const topic = `realtime:${prefix}:${CONVERSATION}`;
      const joins: string[] = [];
      const replies: string[] = [];
      page.on('websocket', (ws) => {
        ws.on('framesent', ({ payload }) => {
          const text = typeof payload === 'string' ? payload : payload.toString();
          if (text.includes(topic) && text.includes('phx_join')) joins.push(text);
        });
        ws.on('framereceived', ({ payload }) => {
          const text = typeof payload === 'string' ? payload : payload.toString();
          if (text.includes(topic) && text.includes('phx_reply')) replies.push(text);
        });
      });
      await page.goto(`/messages?conversation=${CONVERSATION}`, { waitUntil: 'domcontentloaded' });
      await expect.poll(() => replies.length, { timeout: 30_000 }).toBeGreaterThan(0);
      expect(joins.some((j) => j.includes('"private":true'))).toBe(true);
      expect(replies.some((r) => r.includes('"status":"ok"'))).toBe(true);
    });
  }
});
