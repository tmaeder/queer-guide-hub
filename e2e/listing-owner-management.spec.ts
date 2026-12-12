import { test, expect, type Page } from '@playwright/test';

// External APIs are intercepted. These UI checks create no real claims or edits.
test.use({
  serviceWorkers: 'block',
  storageState: { cookies: [], origins: [] },
  channel: process.env.E2E_BROWSER_CHANNEL,
});
const origin = new URL(process.env.E2E_BASE_URL || 'https://queer.guide').origin;
const ownerId = '10000000-0000-4000-8000-000000000001';
const listingId = '20000000-0000-4000-8000-000000000001';
const claimId = '30000000-0000-4000-8000-000000000001';
const target = `/hub/listings?type=venues&id=${listingId}&name=Test+venue`;

async function fixture(page: Page, mode: 'anonymous' | 'pending' | 'verified' | 'admin') {
  const user = {
    id: mode === 'admin' ? '10000000-0000-4000-8000-000000000002' : ownerId,
    aud: 'authenticated',
    role: 'authenticated',
    email: 'fixture@example.invalid',
    email_confirmed_at: '2026-01-01T00:00:00Z',
    app_metadata: { provider: 'email', providers: ['email'] },
    user_metadata: {},
    created_at: '2026-01-01T00:00:00Z',
  };
  await page.addInitScript(
    ({ user, signedIn }) => {
      localStorage.setItem('i18nextLng', 'en');
      localStorage.setItem(
        'queer-guide-cookie-consent',
        JSON.stringify({
          version: '1.0',
          timestamp: new Date().toISOString(),
          preferences: { necessary: true, functional: false, analytics: false, marketing: false },
        }),
      );
      if (signedIn) {
        const encode = (value: object) =>
          btoa(JSON.stringify(value)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
        const token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, aud: 'authenticated', role: 'authenticated', exp: 4102444800 })}.fixture`;
        localStorage.setItem(
          'sb-xqeacpakadqfxjxjcewc-auth-token',
          JSON.stringify({
            access_token: token,
            refresh_token: 'fixture',
            token_type: 'bearer',
            expires_at: 4102444800,
            user,
          }),
        );
      }
    },
    { user, signedIn: mode !== 'anonymous' },
  );
  let claim =
    mode === 'pending' || mode === 'anonymous'
      ? null
      : {
          id: claimId,
          entity_type: 'venues',
          entity_id: listingId,
          user_id: ownerId,
          contact_email: 'fixture@example.invalid',
          listing_name: 'Test venue',
          evidence_url: 'https://example.org/team',
          evidence_notes: 'Official team page confirms my role.',
          status: mode === 'admin' ? 'pending' : 'verified',
          review_notes: null,
          created_at: '2026-12-12T12:00:00Z',
        };
  let listing = {
    name: 'Test venue',
    slug: 'test-venue',
    values: { name: 'Test venue', description: 'Before' },
    updated_at: '2026-12-12T12:00:00Z',
  };
  const actions: { rpc: string; payload: Record<string, unknown> }[] = [];
  await page.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin && !url.pathname.startsWith('/api/')) return route.continue();
    let data: unknown = [];
    if (url.pathname.includes('/auth/v1/')) data = user;
    else if (url.pathname.endsWith('/user_roles'))
      data = mode === 'admin' ? [{ id: 'role', user_id: user.id, role: 'admin' }] : [];
    else if (url.pathname.endsWith('/listing_owner_claims')) data = claim ? [claim] : [];
    else if (url.pathname.endsWith('/rpc/get_owned_listing')) data = listing;
    else if (
      /\/(request_listing_ownership|update_owned_listing|review_listing_ownership|withdraw_listing_ownership)$/.test(
        url.pathname,
      )
    ) {
      const rpc = url.pathname.split('/').pop()!;
      const payload = route.request().postDataJSON();
      actions.push({ rpc, payload });
      if (rpc === 'request_listing_ownership') {
        claim = {
          id: claimId,
          entity_type: 'venues',
          entity_id: listingId,
          user_id: ownerId,
          contact_email: user.email,
          listing_name: 'Test venue',
          evidence_url: payload.p_evidence_url,
          evidence_notes: payload.p_notes,
          status: 'pending',
          review_notes: null,
          created_at: '2026-12-12T12:00:00Z',
        };
        data = claimId;
      } else if (rpc === 'update_owned_listing') {
        listing = {
          ...listing,
          values: { ...listing.values, ...payload.p_changes },
          updated_at: '2026-12-12T12:01:00Z',
        };
        data = listing;
      } else if (rpc === 'review_listing_ownership')
        claim = { ...claim!, status: payload.p_decision };
      else claim = { ...claim!, status: 'withdrawn' };
    } else if (url.pathname.endsWith('/profiles'))
      data = [
        {
          user_id: user.id,
          display_name: 'Fixture member',
          username: 'fixture',
          profile_completed: true,
        },
      ];
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(data),
      headers: { 'access-control-allow-origin': '*', 'content-range': '0-0/1' },
    });
  });
  return actions;
}

test('sign-in retains claim destination', async ({ page }) => {
  await fixture(page, 'anonymous');
  await page.goto(target);
  await page.getByRole('link', { name: 'Sign In', exact: true }).click();
  expect(await page.evaluate(() => window.history.state.usr.from)).toBe(target);
});

for (const width of [1440, 390]) {
  test(`member requests verification on ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const actions = await fixture(page, 'pending');
    await page.goto(target);
    await page.getByLabel('Official evidence URL').fill('https://example.org/team');
    await page
      .getByLabel('Your role and how we can verify it')
      .fill('Official team page confirms my role.');
    await page.getByRole('button', { name: 'Request verification' }).click();
    await expect(page.getByText('Awaiting verification', { exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Edit listing', exact: true })).toHaveCount(0);
    expect(actions[0]).toMatchObject({
      rpc: 'request_listing_ownership',
      payload: { p_type: 'venues', p_id: listingId },
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });

  test(`verified owner edits on ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const actions = await fixture(page, 'verified');
    await page.goto('/hub/listings');
    await page.getByRole('button', { name: 'Edit listing', exact: true }).click();
    await page
      .getByRole('textbox', { name: 'Description', exact: true })
      .fill('Verified owner update');
    await page.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Description', exact: true })).toHaveValue(
      'Verified owner update',
    );
    await expect(page.getByRole('button', { name: 'Save changes', exact: true })).toBeDisabled();
    expect(actions[0]).toEqual({
      rpc: 'update_owned_listing',
      payload: {
        p_claim_id: claimId,
        p_changes: { description: 'Verified owner update' },
        p_expected_updated_at: '2026-12-12T12:00:00Z',
      },
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
  });
}

test('independent admin verifies ownership with findings', async ({ page }) => {
  const actions = await fixture(page, 'admin');
  await page.goto('/admin/ownership');
  await expect(page.getByRole('heading', { name: 'Ownership review', exact: true })).toBeVisible();
  await expect(page.getByText('Verified account email: fixture@example.invalid')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Verify owner', exact: true })).toBeDisabled();
  await page
    .getByLabel('Verification findings / reason')
    .fill('Confirmed identity through official venue contact.');
  await page.getByRole('button', { name: 'Verify owner', exact: true }).click();
  await expect(page.getByText('Verified owner', { exact: false })).toBeVisible();
  expect(actions[0]).toMatchObject({
    rpc: 'review_listing_ownership',
    payload: { p_claim_id: claimId, p_decision: 'verified' },
  });
});
