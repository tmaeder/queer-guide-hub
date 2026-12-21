import assert from 'node:assert/strict';
import { test } from 'node:test';
import { crawlWebsite } from './crawl.mjs';
import { extractWebsite } from './extract.mjs';

const url = 'https://club.example.org/';
const html = `
  <script type="application/ld+json">
  {"@type":"Organization","address":{"streetAddress":"42 Example Street","addressLocality":"Zurich","addressCountry":"CH"},
   "sameAs":["https://www.instagram.com/exampleclub/"]}
  </script>
  <footer><a href="mailto:hello@example.org">Email</a><a href="tel:+41441234567">Call</a>
  <a href="/contact">Contact</a><a href="https://x.com/intent/post">Share</a>
  <a href="https://www.linkedin.com/in/example-person">Profile</a></footer>`;

test('collects structured contact evidence and excludes social share and personal links', () => {
  const result = extractWebsite(html, url);
  assert.deepEqual(result.contacts, [url + 'contact']);
  assert.deepEqual(new Set(result.suggestions.map(item => item.field)),
    new Set(['address', 'city', 'email', 'phone', 'social']));
  assert.equal(result.suggestions.filter(item => item.field === 'social').length, 1);
  assert.ok(result.suggestions.every(item => item.source_url === url));
});

test('extracts footer address candidates without structured data', () => {
  const result = extractWebsite('<footer>8 Example Road<br>hello@example.org</footer>', url);
  assert.ok(result.suggestions.some(item => item.field === 'address' &&
    item.value === '8 Example Road' && item.method === 'footer'));
});

const page = body => ({ status: 200, headers: { 'content-type': 'text/html' }, body });
const noWait = async () => {};

test('obeys robots and stops on a forbidden contact page', async () => {
  const requested = [];
  const request = async input => {
    requested.push(input.pathname);
    if (input.pathname === '/robots.txt') return page('User-agent: *\nDisallow: /contact');
    return page(html);
  };
  assert.equal((await crawlWebsite(url, { request, wait: noWait })).status, 'blocked');
  assert.deepEqual(requested, ['/robots.txt', '/']);
});

test('does not follow off-site redirects or fetch private URLs', async () => {
  const request = async input => input.pathname === '/robots.txt'
    ? { status: 404, headers: {}, body: '' }
    : { status: 302, headers: { location: 'https://other.example.org/' }, body: '' };
  await assert.rejects(crawlWebsite(url, { request, wait: noWait }), /off_site/);
  await assert.rejects(crawlWebsite('http://127.0.0.1/', { request, wait: noWait }), /unsafe/);
  const withCredentials = new URL(url);
  withCredentials.username = 'demo';
  withCredentials.password = 'fixture';
  await assert.rejects(crawlWebsite(withCredentials.href, { request, wait: noWait }), /unsafe/);
});

test('contacts stay bounded and a rate limit stops the crawl', async () => {
  const request = async input => {
    if (input.pathname === '/robots.txt') return { status: 404, headers: {}, body: '' };
    if (input.pathname === '/contact') return { status: 429, headers: {}, body: '' };
    return page(html);
  };
  assert.equal((await crawlWebsite(url, { request, wait: noWait, maxContactPages: 0 })).status, 'checked');
  assert.equal((await crawlWebsite(url, { request, wait: noWait })).status, 'blocked');
});
