import { test, expect } from '@playwright/test';

// Age-gate assertions must not inherit the CI admin's existing verification.
test.use({ storageState: { cookies: [], origins: [] } });

// Bundled topic media is the fallback for a tag without its own photo; the page
// prefers an editor's photo (TagDetail.test.tsx covers that rule). Editors add
// photos in production at any time, so clear the field in the response instead
// of relying on these tags staying without one.
test.beforeEach(async ({ page }) => {
  await page.route('**/rest/v1/unified_tags?*', async (route) => {
    if (route.request().method() !== 'GET') return route.fallback();
    const response = await route.fetch();
    if (!response.ok()) return route.fulfill({ response });
    const body = await response.json();
    for (const tag of Array.isArray(body) ? body : [body])
      if (tag && 'image_url' in tag) tag.image_url = null;
    await route.fulfill({ response, json: body });
  });
});

test('a term outside the article index keeps its search destination', async ({ page }) => {
  await page.goto('/tags/philosopher');
  await expect(page).toHaveURL(/\/search\?q=philosopher(?:[&#]|$)/);
  await expect(page.locator('#photo video')).toHaveCount(0);
});

test('science opens its own restored article', async ({ page }) => {
  await page.goto('/tags/science');
  await expect(page.locator('.knowledge-topic .knowledge-cover h1')).toBeVisible({
    timeout: 20_000,
  });
  await expect(page).toHaveURL(/\/tags\/science(?:[?#]|$)/);
});

for (const width of [390, 1280]) {
  for (const slug of [
    'transphobia',
    'trans-children',
    'women-s-suffrage',
    'climate-justice-queer-resilience',
    'disability-rights',
    'antisemitism',
  ]) {
    test(`curated ${slug} topic photo loads without overflow at ${width}px`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/tags/${slug}`);
      const image = page.locator('#photo img');
      await expect(image).toHaveAttribute(
        'src',
        new RegExp(`/images/knowledge/topics/${slug}(?:-[a-f0-9]+)?\\.webp$`),
      );
      await expect
        .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
        .toBeGreaterThan(0);
      expect(
        await page.locator('html').evaluate((element) => element.scrollWidth),
      ).toBeLessThanOrEqual(width);
      const reading = page.locator('#about .qg-cms-body');
      await expect(reading).toBeVisible();
      if (width < 640)
        expect(
          await reading.evaluate((element) => element.getBoundingClientRect().width),
        ).toBeGreaterThanOrEqual(width - 64);
      const cookies = page.getByRole('button', { name: 'Necessary Only', exact: true });
      if (await cookies.isVisible()) await cookies.click();
      await page.screenshot({ path: testInfo.outputPath('topic-photo.png'), fullPage: true });
    });
  }
  for (const slug of ['science', 'peer-support', 'massage-oil', 'punk']) {
    test(`illustrative ${slug} video autoplays and fills article cover at ${width}px`, async ({
      page,
    }, testInfo) => {
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/tags/${slug}`);
      if (slug === 'massage-oil') {
        const confirmation = page.getByRole('button', { name: 'I am 18 or older', exact: true });
        await expect(confirmation).toBeVisible();
        await expect(page.locator('#photo video')).toHaveCount(0);
        await confirmation.click();
      }
      const video = page.locator('#photo video');
      await expect(video).toBeVisible({ timeout: 20_000 });
      await expect(page).toHaveURL((url) => url.pathname === `/tags/${slug}`);
      await expect(video).toHaveAttribute('autoplay', '');
      await expect(video).toHaveAttribute('loop', '');
      await expect(video).not.toHaveAttribute('controls');
      await expect
        .poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime))
        .toBeGreaterThan(0.1);
      const playback = await video.evaluate((element: HTMLVideoElement) => ({
        width: element.videoWidth,
        muted: element.muted,
        fit: getComputedStyle(element).objectFit,
        playing: !element.paused,
      }));
      expect(playback.width).toBeGreaterThan(0);
      expect(playback.muted).toBe(true);
      expect(playback.playing).toBe(true);
      expect(playback.fit).toBe('cover');
      const cover = page.locator('.knowledge-topic .knowledge-cover');
      await expect(cover.locator('h1')).toBeVisible();
      const stage = await cover.boundingBox();
      const frame = await video.boundingBox();
      expect(stage!.height).toBeGreaterThan(200);
      expect(Math.abs(stage!.height - frame!.height)).toBeLessThan(2);
      expect(Math.abs(stage!.width - frame!.width)).toBeLessThan(2);
      expect(
        await page.locator('html').evaluate((element) => element.scrollWidth),
      ).toBeLessThanOrEqual(width);
      const cookies = page.getByRole('button', { name: 'Necessary Only', exact: true });
      if (await cookies.isVisible()) await cookies.click();
      await page.screenshot({ path: testInfo.outputPath('topic-video.png'), fullPage: true });
    });
  }
}

for (const slug of ['massage-oil', 'peer-support']) {
  test(`reduced motion shows ${slug} poster without downloading video`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const videoRequests: string[] = [];
    page.on('request', (request) => {
      if (new RegExp(`/images/knowledge/topics/${slug}-[a-f0-9]+\\.mp4$`).test(request.url()))
        videoRequests.push(request.url());
    });
    await page.goto(`/tags/${slug}`);
    if (slug === 'massage-oil')
      await page.getByRole('button', { name: 'I am 18 or older', exact: true }).click();
    const image = page.locator('#photo img');
    await expect(image).toHaveAttribute(
      'src',
      new RegExp(`/images/knowledge/topics/${slug}-[a-f0-9]+\\.webp$`),
    );
    await expect
      .poll(() => image.evaluate((element: HTMLImageElement) => element.naturalWidth))
      .toBeGreaterThan(0);
    await expect(page.locator('#photo video')).toHaveCount(0);
    expect(videoRequests).toHaveLength(0);
  });
}
