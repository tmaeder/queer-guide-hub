import { test, expect } from '@playwright/test';

/**
 * A signed-out visitor must never see a hanky pin. avatar_decor returns
 * show_hanky = false for anon, so the client never even reads
 * user_hanky_signals. The member-card count is the positive control: zero pins
 * on a page that rendered zero members would prove nothing.
 *
 * The feature defaults off (one switch, privacy_settings.decorate_avatar, for
 * both the flag ring and the hanky pin), so until a member on /meet/members has
 * opted in, this spec cannot fail. It guards the selector and the zero-pin invariant for
 * when they do.
 */
test.use({ storageState: { cookies: [], origins: [] } });

test('anon sees no hanky pin on member avatars', async ({ page }) => {
  await page.goto('/meet/members');
  // Member cards specifically (each carries the card-wide /user/:id overlay link),
  // not any list item on the page.
  await expect(page.locator('main li:has(a[href*="/user/"])').first()).toBeVisible({
    timeout: 15_000,
  });
  await expect(page.locator('[data-avatar-pin]')).toHaveCount(0);
});
