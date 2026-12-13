#!/usr/bin/env node
// Scheduled IndexNow notification for recently changed public pages.
//
// Why this exists (measured 2026-12-13 in Bing Webmaster Tools): every URL
// IndexNow received for queer.guide came from Cloudflare Crawler Hints, and
// those were fonts, images, favicon.ico and robots.txt. Content pages were
// never submitted, so Bing flagged "important pages weren't submitted via
// IndexNow" (a published /news/... article first indexed a week late).
//
// What it does: read the XML sitemaps, take every URL whose <lastmod> is on or
// after the cutoff date, skip what an earlier run already submitted for that
// lastmod, verify each page with the same checks as seo-indexnow.mjs (200 HTML,
// one self canonical, no noindex) and notify IndexNow in batches of 100.
// Pages that fail a check are dropped individually rather than failing the run.
//
// Reads go to the Pages deployment (CHECK_ORIGIN) because Cloudflare bot
// management answers GitHub Actions IPs with 403 on queer.guide; the canonicals
// it serves are queer.guide URLs, which is what gets submitted.
//
// Env: INDEXNOW_KEY (required unless --dry-run), CHECK_ORIGIN, SINCE_DAYS
// (default 2), MAX_URLS (default 1000), STATE_FILE (default .indexnow-state.json).
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { checkPublicPage, isSubmittableUrl, submitIndexNow } from './seo-indexnow.mjs';

const ORIGIN = 'https://queer.guide';
const BATCH = 100;
const CONCURRENCY = 6;
const STATE_RETENTION_DAYS = 14;

const decode = (text) =>
  text.replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

export function parseSitemap(xml) {
  const entries = [];
  for (const block of xml.match(/<(?:url|sitemap)>[\s\S]*?<\/(?:url|sitemap)>/g) ?? []) {
    const loc = block.match(/<loc>\s*([^<]+?)\s*<\/loc>/)?.[1];
    if (!loc) continue;
    const lastmod = block.match(/<lastmod>\s*([^<]+?)\s*<\/lastmod>/)?.[1];
    entries.push({ loc: decode(loc), lastmod: lastmod ? lastmod.slice(0, 10) : undefined });
  }
  return entries;
}

export function cutoffDate(sinceDays, now = new Date()) {
  return new Date(now.getTime() - sinceDays * 86_400_000).toISOString().slice(0, 10);
}

// When a run's cap cuts the list, time-sensitive pages go first.
const PRIORITY = ['news', 'events', 'venues', 'spots', 'city', 'country', 'villages', 'hotels'];
const priorityOf = (loc) => {
  const i = PRIORITY.indexOf(new URL(loc).pathname.split('/')[1]);
  return i === -1 ? PRIORITY.length : i;
};

/** Recent, submittable, not yet submitted for this lastmod; newest and most time-sensitive first. */
export function selectCandidates(entries, { cutoff, state = {}, max = 1000 }) {
  const seen = new Set();
  return entries
    .filter((e) => e.lastmod && e.lastmod >= cutoff && isSubmittableUrl(e.loc))
    .filter((e) => !(state[e.loc] && state[e.loc] >= e.lastmod))
    .filter((e) => (seen.has(e.loc) ? false : seen.add(e.loc)))
    .sort((a, b) => b.lastmod.localeCompare(a.lastmod) || priorityOf(a.loc) - priorityOf(b.loc))
    .slice(0, max);
}

export function pruneState(state, now = new Date()) {
  const keepFrom = cutoffDate(STATE_RETENTION_DAYS, now);
  return Object.fromEntries(Object.entries(state).filter(([, date]) => date >= keepFrom));
}

async function fetchText(url, fetcher) {
  const res = await fetcher(url, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.text();
}

async function collectEntries(checkOrigin, fetcher) {
  const index = parseSitemap(await fetchText(`${checkOrigin}/sitemap.xml`, fetcher));
  const entries = [];
  for (const child of index) {
    try {
      const xml = await fetchText(child.loc.replace(ORIGIN, checkOrigin), fetcher);
      entries.push(...parseSitemap(xml));
    } catch (error) {
      console.warn(`skip sitemap ${child.loc}: ${error.message}`);
    }
  }
  return entries;
}

async function validate(candidates, fetcher, checkOrigin) {
  const ok = [];
  const rejected = {};
  let next = 0;
  async function worker() {
    while (next < candidates.length) {
      const entry = candidates[next++];
      try {
        await checkPublicPage(entry.loc, fetcher, checkOrigin);
        ok.push(entry);
      } catch (error) {
        rejected[error.message] = (rejected[error.message] ?? 0) + 1;
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return { ok, rejected };
}

export async function run({
  key, checkOrigin = 'https://queer-guide.pages.dev', sinceDays = 2, max = 1000,
  state = {}, dryRun = false, fetcher = fetch, now = new Date(),
}) {
  if (!dryRun && !/^[a-f0-9]{32}$/.test(key ?? '')) throw new Error('Missing or invalid IndexNow key');
  const entries = await collectEntries(checkOrigin, fetcher);
  const candidates = selectCandidates(entries, { cutoff: cutoffDate(sinceDays, now), state, max });
  const { ok, rejected } = await validate(candidates, fetcher, checkOrigin);
  const receipts = [];
  const nextState = { ...state };
  if (!dryRun) {
    for (let i = 0; i < ok.length; i += BATCH) {
      const batch = ok.slice(i, i + BATCH);
      receipts.push(await submitIndexNow(batch.map((e) => e.loc), key, fetcher,
        { checkOrigin, skipPageChecks: true }));
      for (const e of batch) nextState[e.loc] = e.lastmod;
    }
  }
  return {
    summary: { sitemap_urls: entries.length, candidates: candidates.length, valid: ok.length,
      rejected, submitted: dryRun ? 0 : ok.length, batches: receipts.length, dry_run: dryRun },
    receipts,
    state: pruneState(nextState, now),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dryRun = process.argv.includes('--dry-run');
  const stateFile = process.env.STATE_FILE ?? '.indexnow-state.json';
  try {
    const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : {};
    const result = await run({
      key: process.env.INDEXNOW_KEY,
      checkOrigin: process.env.CHECK_ORIGIN || undefined,
      sinceDays: Number(process.env.SINCE_DAYS ?? 2),
      max: Number(process.env.MAX_URLS ?? 1000),
      state,
      dryRun,
    });
    if (!dryRun) writeFileSync(stateFile, JSON.stringify(result.state));
    console.log(JSON.stringify({ ...result.summary, receipts: result.receipts }, null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
