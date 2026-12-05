import { test, expect } from '@playwright/test';

const bot = {
  'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
};
const destinations: Array<[string, string | null]> = [
  ['berlin', 'schoeneberg'],
  ['paris', 'le-marais'],
  ['new-york', 'greenwich-village'],
  ['san-francisco', 'castro-district'],
  ['chicago', 'boystown-northalsted'],
  ['london', 'soho-london'],
  ['barcelona', 'gaixample'],
  ['madrid', 'chueca'],
  ['los-angeles', 'silver-lake-la'],
  ['tokyo', 'shinjuku-ni-chome'],
  ['bangkok', 'silom-soi-bangkok'],
  ['amsterdam', 'reguliersdwarsstraat'],
  ['brussels', 'saint-james-quarter'],
  ['sydney', 'darlinghurst'],
  ['rio-de-janeiro', 'rua-farme-de-amoedo'],
  ['mexico-city', 'zona-rosa-mexico-city'],
  ['zuerich', null],
  ['buenos-aires', 'palermo-buenos-aires'],
  ['s-o-paulo', 'rua-frei-caneca'],
  ['rome', 'gay-street-rome'],
  ['toronto', 'church-and-wellesley'],
  ['manchester', 'canal-street-manchester'],
  ['cologne', null],
  ['puerto-vallarta', 'zona-romantica'],
  ['osaka', 'doyama'],
  ['milan', 'porta-venezia'],
  ['istanbul', null],
  ['santiago', 'barrio-lastarria'],
  ['atlanta', 'midtown-atlanta'],
  ['seattle', 'capitol-hill-seattle'],
  ['auckland', null],
  ['dallas', 'oak-lawn-dallas'],
  ['washington-d-c', 'dupont-circle'],
  ['sitges', null],
  ['lisbon', null],
  ['prague', null],
  ['vienna', null],
  ['kolkata', null],
  ['lima', null],
  ['fort-lauderdale', null],
  ['palm-springs', null],
  ['san-diego', 'hillcrest-san-diego'],
  ['denver', 'capitol-hill-denver'],
  ['hamburg', 'st-georg-hamburg'],
  ['phoenix', 'encanto-phoenix'],
  ['torremolinos', 'torremolinos-la-nogalera'],
  ['lyon', null],
  ['montreal', 'le-village-montreal'],
  ['munich', 'glockenbachviertel'],
  ['taipei', null],
  ['tel-aviv', null],
  ['maspalomas', null],
  ['portland', null],
  ['marseille', null],
  ['melbourne', 'fitzroy'],
  ['nice', null],
  ['provincetown', null],
  ['basel', null],
  ['seoul', null],
  ['boston', 'south-end-boston'],
  ['houston', 'montrose-houston'],
  ['valencia', null],
  ['miami', 'wynwood-miami'],
  ['mykonos-greece', null],
  ['brighton', null],
  ['las-vegas-united-states', null],
  ['frankfurt-germany', null],
  ['ibiza-es-fbtpv', null],
  ['athens', 'gazi-athens'],
  ['stockholm', 'sofo-stockholm'],
  ['cape-town', 'de-waterkant'],
  ['pattaya', 'boyztown-pattaya'],
  ['austin', 'travis-heights'],
  ['minneapolis', 'loring-park'],
  ['budapest', null],
  ['bordeaux-france', null],
  ['columbus', 'short-north'],
  ['san-bartolome-de-tirajana-es-dmlkn', null],
  ['montpellier-france', null],
  ['philadelphia', 'washington-square-west'],
];

for (const [city, district] of destinations) {
  test(`${city}: city → district → published venue remains crawlable`, async ({ request }) => {
    const response = await request.get(`/city/${city}`, { headers: bot });
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain(`rel="canonical" href="https://queer.guide/city/${city}"`);
    expect(html).toContain('name="description" content="Explore LGBTQ+');
    expect(html).toContain('Introduction sources:');
    if (district) expect(html).toContain(`href="/villages/${district}"`);
    expect(html).toContain('More LGBTQ+ destinations in');
    expect(html.match(/href="\/city\/[^"?#]+"/g)?.length).toBeGreaterThan(0);
    expect(html).toContain('href="/country/');
    expect(html).toContain('href="/cities"');
    expect(html).not.toContain('href="/villages"');
    const cityVenues = new Set([...html.matchAll(/href="(\/venues\/[^"?#]+)"/g)].map((m) => m[1]));
    expect(cityVenues.size).toBeGreaterThan(10);
    expect(html).not.toMatch(/<meta name="robots" content="noindex/);
    if (!district) return;
    const districtResponse = await request.get(`/villages/${district}`, { headers: bot });
    expect(districtResponse.status()).toBe(200);
    const districtHtml = await districtResponse.text();
    expect(districtHtml).toContain(`href="/city/${city}"`);
    expect(districtHtml).not.toMatch(/<meta name="robots" content="noindex/);
    const venue = districtHtml.match(/href="(\/venues\/[^"?#]+)"/);
    expect(venue, 'district exposes its own venues').toBeTruthy();
    const venueResponse = await request.get(venue![1], { headers: bot });
    expect(venueResponse.status()).toBe(200);
    expect(await venueResponse.text()).not.toMatch(/<meta name="robots" content="noindex/);
  });
}

test('Boston excludes source-corrected Lowell restroom', async ({ request }) => {
  const city = await request.get('/city/boston', { headers: bot });
  expect(city.status()).toBe(200);
  expect(await city.text()).not.toContain('href="/venues/cafe-eclipse"');
  const venue = await request.get('/venues/cafe-eclipse', { headers: bot });
  expect(venue.status()).toBe(200);
  const html = await venue.text();
  expect(html).toContain('Lowell');
  expect(html).toContain('rel="canonical" href="https://queer.guide/venues/cafe-eclipse"');
  expect(html).not.toContain('href="/city/boston"');
  expect(html).not.toMatch(/<meta name="robots" content="noindex/);
});

test('Boston introduction credits and metadata survive hydration', async ({ page }) => {
  await page.goto('/city/boston');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Boston', {
    timeout: 20_000,
  });
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    'content', /^Explore LGBTQ\+ Boston/,
  );
  await page.getByRole('button', { name: 'Read about Boston', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Introduction sources', exact: true })).toBeVisible();
  await expect(page.locator('a[href="https://www.meetboston.com/explore/lgbtq-boston/"]')).toBeVisible();
});

test('San Diego introduction credits and metadata survive hydration', async ({ page }) => {
  await page.goto('/city/san-diego');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('San Diego', {
    timeout: 20_000,
  });
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    'content', /^Explore LGBTQ\+ San Diego/,
  );
  await page.getByRole('button', { name: 'Read about San Diego', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Introduction sources', exact: true })).toBeVisible();
  await expect(page.locator('a[href="https://www.sandiego.org/beaches-neighborhoods/uptown-san-diego/hillcrest"]')).toBeVisible();
});

test('mixed Cafe Berlin identity stays excluded from Torremolinos discovery', async ({ request }) => {
  const district = await request.get('/villages/torremolinos-la-nogalera', { headers: bot });
  expect(district.status()).toBe(200);
  expect(await district.text()).not.toContain('href="/venues/cafe-berlin-10"');
  const venue = await request.get('/venues/cafe-berlin-10', { headers: bot });
  expect(venue.status()).toBe(200);
  const html = await venue.text();
  expect(html).toContain('rel="canonical" href="https://queer.guide/venues/cafe-berlin-10"');
  expect(html).toMatch(/<meta name="robots" content="noindex/);
  expect(html).not.toContain('href="/city/san-juan-1"');
});

test('Berlin introduction credits are visible and metadata survives hydration', async ({
  page,
}) => {
  await page.goto('/city/berlin');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Berlin', {
    timeout: 20_000,
  });
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    'content',
    /^Explore LGBTQ\+ Berlin/,
  );
  await expect(page.getByText(/^Explore LGBTQ\+ Berlin through/)).toBeVisible();
  await page.getByRole('button', { name: 'Read about Berlin', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Introduction sources', exact: true }),
  ).toBeVisible();
  await expect(
    page.locator('a[href="https://www.visitberlin.de/en/gay-berlin-lgbtq-guide-berlin"]'),
  ).toBeVisible();
});

test('Amsterdam source credits and city recommendations remain visible after hydration', async ({
  page,
  request,
}) => {
  const html = await (await request.get('/city/amsterdam', { headers: bot })).text();
  const peers = [...html.matchAll(/href="(\/city\/[^"?#]+)"/g)].map((m) => m[1]);
  expect(peers).toHaveLength(3);
  await page.goto('/city/amsterdam');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Amsterdam', {
    timeout: 20_000,
  });
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    'content',
    /^Explore LGBTQ\+ Amsterdam/,
  );
  await page.getByRole('button', { name: 'Read about Amsterdam', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Introduction sources', exact: true }),
  ).toBeVisible();
  await expect(
    page.locator('a[href="https://www.iamsterdam.com/en/whats-on/lgbtqi-areas-of-amsterdam"]'),
  ).toBeVisible();
  await page.locator('details#city-nearby > summary').click();
  const recommendations = page.getByText('You might also like', { exact: true }).locator('../..');
  await recommendations.scrollIntoViewIfNeeded();
  for (const href of peers)
    await expect(recommendations.locator(`a[href="${href}"]`)).toBeVisible();
});


test('Toronto introduction credits and metadata survive hydration', async ({ page }) => {
  await page.goto('/city/toronto');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Toronto', {
    timeout: 20_000,
  });
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    'content',
    /^Explore LGBTQ\+ Toronto/,
  );
  await page.getByRole('button', { name: 'Read about Toronto', exact: true }).click();
  await expect(
    page.getByRole('heading', { name: 'Introduction sources', exact: true }),
  ).toBeVisible();
  for (const source of [
    'https://www.destinationtoronto.com/leisure-blog/post/lgbtq-culture-in-toronto',
    'https://insideout.ca/',
  ]) await expect(page.locator(`a[href="${source}"]`)).toBeVisible();
});


test('Canal Street excludes source-corrected Calderdale venue', async ({ request }) => {
  const district = await request.get('/villages/canal-street-manchester', { headers: bot });
  expect(district.status()).toBe(200);
  expect(await district.text()).not.toContain('href="/venues/ashdene-naturist-club"');
  const venue = await request.get('/venues/ashdene-naturist-club', { headers: bot });
  expect(venue.status()).toBe(200);
  const html = await venue.text();
  expect(html).toContain('Calderdale');
  expect(html).toContain('HX5 9JB');
  expect(html).not.toContain('href="/city/london"');
  expect(html).not.toContain('href="/villages/canal-street-manchester"');
  expect(html).toContain('rel="canonical" href="https://queer.guide/venues/ashdene-naturist-club"');
});


test('Dallas introduction credits and metadata survive hydration', async ({ page }) => {
  await page.goto('/city/dallas');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Dallas', {
    timeout: 20_000,
  });
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    'content',
    /^Explore LGBTQ\+ Dallas/,
  );
  await page.getByRole('button', { name: 'Read about Dallas', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Introduction sources', exact: true })).toBeVisible();
  await expect(page.locator('a[href="https://www.visitdallas.com/neighborhoods/oak-lawn/"]')).toBeVisible();
});

test('Dupont Circle excludes source-corrected Riverdale Park restroom', async ({ request }) => {
  const district = await request.get('/villages/dupont-circle', { headers: bot });
  expect(district.status()).toBe(200);
  expect(await district.text()).not.toContain('href="/venues/burtons-grill-and-bar"');
  const venue = await request.get('/venues/burtons-grill-and-bar', { headers: bot });
  expect(venue.status()).toBe(200);
  const html = await venue.text();
  expect(html).toContain('20737');
  expect(html).toContain('38.9699609');
  expect(html).toContain('-76.937281');
  expect(html).not.toContain('href="/city/anchorage"');
  expect(html).not.toContain('href="/villages/dupont-circle"');
  expect(html).toContain('rel="canonical" href="https://queer.guide/venues/burtons-grill-and-bar"');
});


test('Houston introduction credits and metadata survive hydration', async ({ page }) => {
  await page.goto('/city/houston');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Houston', { timeout: 20_000 });
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /^Explore LGBTQ\+ Houston/);
  await page.getByRole('button', { name: 'Read about Houston', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Introduction sources', exact: true })).toBeVisible();
  await expect(page.locator('a[href="https://www.visithoustontexas.com/about-houston/neighborhoods/montrose/things-to-do/"]')).toBeVisible();
});


test('Mykonos excludes imported Santorini hotel association', async ({ request }) => {
  const city = await request.get('/city/mykonos-greece', { headers: bot });
  expect(city.status()).toBe(200);
  expect(await city.text()).not.toContain('href="/venues/anemomilos"');
  const venue = await request.get('/venues/anemomilos', { headers: bot });
  expect(venue.status()).toBe(200);
  const html = await venue.text();
  expect(html).toContain('Santorini');
  expect(html).toContain('rel="canonical" href="https://queer.guide/venues/anemomilos"');
  expect(html).not.toContain('href="/city/mykonos-greece"');
  expect(html).not.toMatch(/<meta name="robots" content="noindex/);
});


test('Cape Town introduction credits and metadata survive hydration', async ({ page }) => {
  await page.goto('/city/cape-town');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Cape Town', { timeout: 20_000 });
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /^Explore LGBTQ\+ Cape Town/);
  await page.getByRole('button', { name: 'Read about Cape Town', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Introduction sources', exact: true })).toBeVisible();
  await expect(page.locator('a[href="https://www.capetown.travel/your-neighbourhood-guide-to-de-waterkant/"]')).toBeVisible();
});

test('travel links every new researched destination before JavaScript for Google, Bing and unidentified crawlers', async ({ request }) => {
  for (const agent of [bot['user-agent'], 'bingbot/2.0', 'Mozilla/5.0 Chrome/131.0 Safari/537.36']) {
    const response = await request.get('/travel', { headers: { 'User-Agent': agent } });
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain('Researched destination introductions');
    for (const slug of ['cape-town','pattaya','austin','minneapolis','budapest','bordeaux-france','columbus','san-bartolome-de-tirajana-es-dmlkn','montpellier-france','philadelphia']) {
      expect(html).toContain(`href="/city/${slug}"`);
    }
    expect(html).not.toMatch(/<meta name="robots" content="noindex/);
  }
});

test('Pattaya excludes imported Ko Samet venues from city and district discovery', async ({ request }) => {
  for (const path of ['/city/pattaya','/villages/boyztown-pattaya']) {
    const response = await request.get(path, { headers: bot });
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).not.toContain('href="/venues/naga-bar"');
    expect(html).not.toContain('href="/venues/ao-phai"');
  }
  for (const slug of ['naga-bar','ao-phai']) {
    const response = await request.get(`/venues/${slug}`, { headers: bot });
    expect(response.status()).toBe(200);
    const html = await response.text();
    expect(html).toContain('Ko Samet');
    expect(html).not.toContain('href="/city/pattaya"');
    expect(html).not.toContain('href="/villages/boyztown-pattaya"');
    expect(html).not.toMatch(/<meta name="robots" content="noindex/);
  }
});

test('Budapest excludes mixed-country Club Apartman import from search discovery', async ({ request }) => {
  const city = await request.get('/city/budapest', { headers: bot });
  expect(city.status()).toBe(200);
  expect(await city.text()).not.toContain('href="/venues/club-apartman"');
  const venue = await request.get('/venues/club-apartman', { headers: bot });
  expect(venue.status()).toBe(200);
  const html = await venue.text();
  expect(html).toContain('rel="canonical" href="https://queer.guide/venues/club-apartman"');
  expect(html).toMatch(/<meta name="robots" content="noindex/);
  expect(html).not.toContain('href="/city/budapest"');
});
