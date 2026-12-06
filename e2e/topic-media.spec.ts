import { test, expect } from '@playwright/test';

// Age-gate assertions must not inherit the CI admin's existing verification.
test.use({ storageState: { cookies: [], origins: [] } });

for (const width of [390, 1280]) {
  for (const slug of ['astrology', 'blues-music', 'kegel-balls', 'handcuffs', 'boot-blacking']) {
    test(`curated ${slug} topic photo loads without overflow at ${width}px`, async ({
      page,
    }, testInfo) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(`/tags/${slug}`);
      if (['kegel-balls', 'handcuffs', 'boot-blacking'].includes(slug)) {
        await expect(
          page.getByRole('button', { name: 'I am 18 or older', exact: true }),
        ).toBeVisible();
        await expect(page.locator('#photo img')).toHaveCount(0);
        await page.getByRole('button', { name: 'I am 18 or older', exact: true }).click();
      }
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
  for (const slug of ['drag', 'massage-oil', 'punk']) {
    test(`illustrative ${slug} video autoplays and fills its bento at ${width}px`, async ({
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
      const stage = await page.locator('.knowledge-topic-illustration').boundingBox();
      expect(stage!.height).toBeGreaterThan(200);
      const mediaTile = await page.locator('.knowledge-topic-photo').boundingBox();
      expect(Math.abs(stage!.height - mediaTile!.height)).toBeLessThan(2);
      expect(Math.abs(stage!.y - mediaTile!.y)).toBeLessThan(2);
      if (width < 1024) expect(stage!.width / stage!.height).toBeCloseTo(4 / 3, 1);
      else {
        const opening = await page
          .locator('.knowledge-topic .knowledge-bento-opening')
          .boundingBox();
        const tile = await page.locator('.knowledge-topic-photo').boundingBox();
        expect(Math.abs(opening!.height - tile!.height)).toBeLessThan(2);
      }
      expect(
        await page.locator('html').evaluate((element) => element.scrollWidth),
      ).toBeLessThanOrEqual(width);
      const cookies = page.getByRole('button', { name: 'Necessary Only', exact: true });
      if (await cookies.isVisible()) await cookies.click();
      await page.screenshot({ path: testInfo.outputPath('topic-video.png'), fullPage: true });
    });
  }
}

for (const slug of ['massage-oil', 'punk']) {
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
