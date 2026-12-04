import { test, expect } from '@playwright/test';

for (const width of [390, 1280]) {
  test(`curated topic photo loads without overflow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/tags/communication');
    const image = page.locator('#photo img');
    await expect(image).toHaveAttribute('src', '/images/knowledge/topics/communication.webp');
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
  });

  test(`curated silent video waits for playback and plays at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const videoRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/images/knowledge/topics/drag.mp4'))
        videoRequests.push(request.url());
    });
    await page.goto('/tags/drag');
    const video = page.locator('#photo video');
    await expect(video).toBeVisible({ timeout: 20_000 });
    await expect(video).toHaveAttribute('preload', 'none');
    await expect(video).toHaveAttribute('controls', '');
    await expect(video).not.toHaveAttribute('autoplay');
    const poster = await video.getAttribute('poster');
    const posterResponse = await page.request.get(poster!);
    expect(posterResponse.ok()).toBe(true);
    expect(posterResponse.headers()['content-type']).toContain('image/webp');
    expect(await video.evaluate((element: HTMLVideoElement) => element.paused)).toBe(true);
    expect(videoRequests).toHaveLength(0);
    await video.evaluate((element: HTMLVideoElement) => element.play());
    await expect
      .poll(() => video.evaluate((element: HTMLVideoElement) => element.currentTime))
      .toBeGreaterThan(0.1);
    expect(videoRequests.length).toBeGreaterThan(0);
    expect(await video.evaluate((element: HTMLVideoElement) => element.videoWidth)).toBeGreaterThan(
      0,
    );
    expect(
      await page.locator('html').evaluate((element) => element.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await video.evaluate((element: HTMLVideoElement) => element.pause());
  });
}
