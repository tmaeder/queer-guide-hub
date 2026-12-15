#!/usr/bin/env node
// Vocabulary and link inventory only. The non-commercial Kinktionary prose
// must not be copied or adapted into this commercial project.
import { chromium } from 'playwright';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const cache = join(here, 'out-kinktionary');
const indexFile = join(here, 'kinktionary-term-index.json');
const progressFile = join(cache, 'crawl.json');
const base = 'https://fetlife.com';
const sections = [
  'consent-anjvl', 'genders-k5umh', 'sexual-orientations-dsley',
  'romantic-orientations-xkbu6', 'relationships-cfhsp', 'roles-ujio2',
  'gay-culture-lxk9a', 'kink-activities-b2s8w', 'sexual-activities-gchon',
  'philia-fetish-9splb', 'sex-slang-hvix7', 'pop-culture-rorxm',
  'toys-equipment-kvmeb', 'pornography-nqv17', 'play-spaces-mmc4d',
  'events-66wv4', 'holidays-1fpai', 'sexual-health-knbna',
  'mental-health-wdqpk', 'disability-x3uf5', 'scene-safety-vhj5m',
  'safety-resources-nhrwz', 'glossary-pucym', 'abbreviations-bzdbd',
];
const sectionName = (section) => section.replace(/-[a-z0-9]{5}$/, '');
await mkdir(cache, { recursive: true });
let previous = { terms: [], pages: [] };
if (process.argv.includes('--resume')) {
  previous = JSON.parse(await readFile(progressFile, 'utf8'));
}
const terms = new Map(previous.terms.map((term) => [term.href, term]));
const pages = new Map(previous.pages.filter((page) => page.ok).map((page) => [page.href, page]));
const context = await chromium.launchPersistentContext(join(cache, 'browser-profile'), {
  channel: 'chrome', headless: false, viewport: { width: 1280, height: 900 },
});
const page = context.pages()[0] || await context.newPage();
let reportedArticles;

const save = () => writeFile(progressFile, `${JSON.stringify({
  terms: [...terms.values()], pages: [...pages.values()],
}, null, 2)}\n`);

async function visit(href) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const response = await page.goto(base + href, { waitUntil: 'domcontentloaded', timeout: 45_000 });
      if (response?.status() !== 200) throw new Error(`HTTP ${response?.status()}`);
      const found = await page.evaluate(() => ({
        title: document.querySelector('h1')?.textContent.trim(),
        links: Array.from(document.querySelectorAll('main a[href^="/kinktionary/"]'))
          .map((link) => ({ term: link.textContent.trim(), href: link.getAttribute('href') }))
          .filter((link) => link.term && link.href.split('/').length >= 4),
        articles: document.querySelector('#wiki-sidebar')?.textContent.match(/([\d,]+)\s+articles/)?.[1],
      }));
      if (!found.title) throw new Error('No article heading; challenge or incomplete page');
      if (found.articles) reportedArticles = Number(found.articles.replaceAll(',', ''));
      pages.set(href, { href, title: found.title, ok: true, links: found.links.map((link) => link.href) });
      for (const link of found.links) {
        if (!terms.has(link.href)) terms.set(link.href, { ...link, section: link.href.split('/')[2] });
      }
      await save();
      return;
    } catch (error) {
      if (attempt === 3) {
        pages.set(href, { href, ok: false, error: String(error) });
        await save();
        return;
      }
      await new Promise((done) => setTimeout(done, 3_000 * (attempt + 1)));
    }
  }
}

try {
  for (const section of sections) {
    const href = `/kinktionary/${section}`;
    if (!pages.has(href)) await visit(href);
    console.log(`${sectionName(section)}: ${terms.size} terms captured`);
    await new Promise((done) => setTimeout(done, 750));
  }
  // Continue until the link graph closes. Section lists omit nested articles.
  const attempted = new Set();
  for (;;) {
    const next = [...terms.values()].find((term) => !pages.get(term.href)?.ok && !attempted.has(term.href));
    if (!next) break;
    attempted.add(next.href);
    await visit(next.href);
    if (attempted.size % 25 === 0) console.log(`${pages.size} pages visited; ${terms.size} terms`);
    await new Promise((done) => setTimeout(done, 350));
  }
  const failures = [...pages.values()].filter((entry) => !entry.ok);
  if (failures.length) throw new Error(`${failures.length} pages failed; checkpoint saved, index not replaced. Retry with --resume.`);
  const old = JSON.parse(await readFile(indexFile, 'utf8'));
  await writeFile(indexFile, `${JSON.stringify({
    _license: old._license,
    _source: base + '/kinktionary',
    _captured: new Date().toISOString().slice(0, 10),
    _count: terms.size,
    _coverage: {
      scope: 'All public vocabulary pages reachable from the 24 content sections, recursively',
      section_pages: sections.length,
      term_pages: terms.size,
      visited_pages: pages.size,
      site_meta_pages: 5,
      failed_pages: 0,
      reported_site_articles: reportedArticles,
      site_counter_reconciled: reportedArticles === pages.size + 5,
    },
    terms: [...terms.values()].sort((a, b) => a.href.localeCompare(b.href)),
  }, null, 2)}\n`);
} finally {
  await context.close();
}
