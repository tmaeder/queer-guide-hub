import { test, expect, type Page } from '@playwright/test';

/**
 * Online friends (PR #6280): /hub/friends, /hub and /messages show WHICH
 * friends are online, not just how many.
 *
 * Presence is opt-in (`presence_visibility.global_dot`, off by default), so the
 * test account may legitimately see nobody online. Every assertion therefore
 * accepts both states and instead pins that the surfaces AGREE with each other
 * and that the empty state explains the opt-in rather than rendering nothing.
 */
const authenticated = Boolean(
  process.env.E2E_STORAGE_STATE || (process.env.E2E_ADMIN_EMAIL && process.env.E2E_ADMIN_PASSWORD),
);

async function onlineNamesOnFriendsPage(page: Page): Promise<string[] | null> {
  await page.goto('/hub/friends');
  // Positive control: the signed-in friends panel rendered, not the sign-in gate.
  await expect(page.getByText('Please sign in to view your friends.')).toHaveCount(0);
  await expect(page.getByRole('tab', { name: /Friends/ })).toBeVisible({ timeout: 20_000 });

  const noFriends = page.getByText('No friends yet.');
  const heading = page.getByRole('heading', { name: 'Online now', exact: true });
  await expect(noFriends.or(heading)).toBeVisible({ timeout: 20_000 });
  if (await noFriends.isVisible()) return null;

  const list = page.getByRole('list', { name: 'Online now' });
  const empty = page.getByText('Only friends who share their online status appear here.');
  await expect(list.or(empty)).toBeVisible();
  if (await empty.isVisible()) {
    await expect(page.getByRole('button', { name: 'Your online status' })).toBeVisible();
    return [];
  }
  const buttons = list.getByRole('button', { name: /^Message / });
  const names = (await buttons.evaluateAll((els) =>
    els.map((e) => e.getAttribute('aria-label') ?? ''),
  )) as string[];
  expect(names.length).toBeGreaterThan(0);
  return names.map((n) => n.replace(/^Message /, '')).sort();
}

test.describe('online friends', () => {
  test.skip(!authenticated, 'Requires a signed-in session');

  test('friends page lists online friends or explains the opt-in', async ({ page }) => {
    const names = await onlineNamesOnFriendsPage(page);
    test.info().annotations.push({
      type: 'online-friends',
      description: names === null ? 'no friends' : `${names.length} online`,
    });
  });

  test('/messages strip agrees with the friends page', async ({ page }) => {
    const names = await onlineNamesOnFriendsPage(page);
    await page.goto('/messages');
    await expect(page.getByRole('textbox', { name: 'Search' })).toBeVisible({ timeout: 20_000 });
    const strip = page.getByRole('list', { name: 'Online now' });
    if (!names || names.length === 0) {
      await expect(strip).toHaveCount(0);
      return;
    }
    await expect(strip).toBeVisible();
    const labels = (await strip
      .getByRole('button')
      .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? ''))) as string[];
    const stripNames = labels.map((l) => l.replace(/, online$/, '')).sort();
    // The strip caps at 8 and links the rest as "+N"; every face shown is an online friend.
    expect(stripNames).toHaveLength(Math.min(8, names.length));
    for (const n of stripNames) expect(names).toContain(n);
  });

  test('/hub shows "Online now" exactly when someone is online', async ({ page }) => {
    const names = await onlineNamesOnFriendsPage(page);
    await page.goto('/hub');
    await expect(page.getByRole('heading', { name: 'Today', exact: true })).toBeVisible({
      timeout: 20_000,
    });
    const section = page.getByRole('heading', { name: 'Online now', exact: true });
    if (names && names.length > 0) await expect(section).toBeVisible({ timeout: 20_000 });
    else await expect(section).toHaveCount(0);
  });
});
