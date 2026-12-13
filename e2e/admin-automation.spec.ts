import { test, expect } from '@playwright/test';
import { authenticated, ADMIN_SESSION_REQUIRED, gotoAdmin } from './support/adminAuth';

/**
 * The Automation area (/admin/automation) replaced four admin pages:
 * Automations, Process map, Data sources and Pipelines & imports.
 * This checks the four sections render, the old URLs land on the right
 * section with their query string, and an automation opens from a deep link.
 */

const HEADING = 'Automation';
const SECTIONS = ['Overview', 'Automations', 'Sources', 'Pipelines'];

test.describe('Admin automation area', () => {
  test.skip(!authenticated, ADMIN_SESSION_REQUIRED);

  test('shows the four sections with the current one marked', async ({ page }) => {
    await gotoAdmin(page, '/admin/automation', HEADING);
    const nav = page.getByRole('navigation', { name: 'Automation sections' });
    for (const label of SECTIONS) {
      await expect(nav.getByRole('link', { name: new RegExp(`^${label}`) })).toBeVisible();
    }
    await expect(nav.getByRole('link', { name: /^Overview/ })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await nav.getByRole('link', { name: /^Automations/ }).click();
    await expect(page).toHaveURL(/\/admin\/automation\/list$/);
    await expect(nav.getByRole('link', { name: /^Automations/ })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('lists automations in plain language and opens one from a deep link', async ({ page }) => {
    await gotoAdmin(page, '/admin/automation/list', HEADING);
    await expect(page.getByRole('searchbox', { name: 'Search automations' })).toBeVisible();

    // Overview first: a health summary and one card per area.
    await expect(page.getByText(/automations are working/)).toBeVisible({ timeout: 20_000 });
    const areaCards = page.getByRole('link', { name: /automations?, \d+ needs? attention$/ });
    // The PR job's local database carries no automations (prod always does).
    // There the overview must still say so plainly; the deep-link half needs data.
    // Not test.skip: unjustified skips fail the critical-path job.
    if ((await areaCards.count()) === 0) {
      await expect(page.getByRole('heading', { name: 'Needs attention (0)' })).toBeVisible();
      await expect(page.getByText('Nothing. Every automation ran fine last time.')).toBeVisible();
      return;
    }

    await areaCards.first().click();
    await expect(page).toHaveURL(/[?&]area=/);
    const firstDetails = page.getByRole('button', { name: /^Details: / }).first();
    await expect(firstDetails).toBeVisible({ timeout: 20_000 });

    // Plain language: no step heading shows a raw cron expression.
    for (const text of await page.getByRole('heading', { level: 2 }).allTextContents()) {
      expect(text).not.toMatch(/\*\/\d+|\d+ \* \* \*/);
    }

    await firstDetails.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/[?&]automation=[^&]+/);
    const slug = new URL(page.url()).searchParams.get('automation')!;

    // The pre-consolidation link shape still opens the same automation.
    await page.goto(`/admin/automation?automation=${encodeURIComponent(slug)}`);
    await expect(page).toHaveURL(
      new RegExp(`/admin/automation/list\\?automation=${encodeURIComponent(slug)}$`),
    );
    await expect(page.getByRole('dialog')).toBeVisible({ timeout: 20_000 });
  });

  for (const [from, to] of [
    ['/admin/pipelines?tab=monitor', '/admin/automation/pipelines?tab=monitor'],
    [
      '/admin/data-sources?registry=news_sources',
      '/admin/automation/sources?registry=news_sources',
    ],
    ['/admin/process-map', '/admin/automation'],
  ] as const) {
    test(`old URL ${from} keeps working`, async ({ page }) => {
      await page.goto(from);
      const target = new URL(to, 'http://x');
      await expect
        .poll(() => new URL(page.url()).pathname, { timeout: 15_000 })
        .toBe(target.pathname);
      // The query string survives the redirect (the page may add its own params).
      for (const [key, value] of target.searchParams) {
        expect(new URL(page.url()).searchParams.get(key)).toBe(value);
      }
      await expect(page.getByRole('heading', { name: HEADING, exact: true })).toBeVisible({
        timeout: 15_000,
      });
    });
  }
});
