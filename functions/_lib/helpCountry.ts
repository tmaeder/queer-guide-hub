/**
 * Server side of /help/:country — the per-country crisis-line page.
 *
 * Measured 2026-11-20: /help/de served the generic homepage title and body to
 * crawlers, and no /help/* URL was in any sitemap. The per-country page is the
 * one a centre or university links to ("crisis lines in Germany"), so it needs
 * its own head and body.
 *
 * Lines come from the same source as the SPA: cms_pages slug 'help',
 * body_json.hotlines. A URL whose link_status is 'broken' is left out, as the
 * SPA does.
 *
 * Fails open: if the read fails, this returns null and the SPA renders as
 * before. Only a code with no lines in a successful read is a 404, so an
 * outage can never turn real country pages into 404s.
 */
import type { Env } from './sitemap';
import { fetchRows } from './sitemap';
import type { DetailResult } from './detail';

export const HELP_COUNTRY_RE = /^\/help\/([A-Za-z]{2,3})\/?$/;

type Channel = { kind?: string; value?: string };
export type HelpLine = {
  name?: string;
  country?: string;
  phone?: string;
  hours?: string;
  url?: string;
  link_status?: string;
  description?: string;
  free?: boolean;
  anonymous?: boolean;
  verified_at?: string;
  channels?: Channel[];
};

export type HelpCountryRoute =
  { status: 404 } | { status: 301; location: string } | { status: 200; detail: DetailResult };

const CACHE_MS = 10 * 60 * 1000;
let cache: { at: number; lines: HelpLine[] } | null = null;

/** All published lines, or null when the read failed (never cached). */
export async function fetchHelpLines(env: Env): Promise<HelpLine[] | null> {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache.lines;
  try {
    const rows = await fetchRows(
      env,
      'cms_pages',
      'body_json',
      'slug=eq.help&workflow_state=eq.published&visibility_level=eq.public',
      1,
    );
    const lines = (rows[0]?.body_json as { hotlines?: unknown } | undefined)?.hotlines;
    if (!Array.isArray(lines) || lines.length === 0) return null;
    cache = { at: Date.now(), lines: lines as HelpLine[] };
    return cache.lines;
  } catch {
    return null;
  }
}

/** Test hook. */
export function _resetHelpCache(): void {
  cache = null;
}

/** Lowercase codes that have at least one line, for the sitemap. */
export function helpCountryCodes(lines: HelpLine[]): string[] {
  return [
    ...new Set(lines.map((l) => l.country?.toLowerCase()).filter(Boolean) as string[]),
  ].sort();
}

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });

/** English name for the crawler head; INT is the international list. */
export function helpCountryName(code: string): string {
  const upper = code.toUpperCase();
  if (upper === 'INT') return 'International';
  try {
    return regionNames.of(upper) ?? upper;
  } catch {
    return upper;
  }
}

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function lineHtml(l: HelpLine): string {
  const facts = [
    l.phone ? `<a href="tel:${escape(l.phone.replace(/[^\d+]/g, ''))}">${escape(l.phone)}</a>` : '',
    l.hours ? escape(l.hours) : '',
    l.free ? 'free' : '',
    l.anonymous ? 'anonymous' : '',
  ].filter(Boolean);
  const site =
    l.url && l.link_status !== 'broken'
      ? ` <a href="${escape(l.url)}" rel="noopener">Website</a>`
      : '';
  const verified = l.verified_at ? ` Checked ${escape(l.verified_at.slice(0, 10))}.` : '';
  return `<li><strong>${escape(l.name ?? '')}</strong>${facts.length ? ` — ${facts.join(' · ')}` : ''}${
    l.description ? `<br>${escape(l.description)}` : ''
  }${site}${verified}</li>`;
}

export function buildHelpCountryDetail(
  code: string,
  lines: HelpLine[],
  all: HelpLine[],
): DetailResult {
  const lower = code.toLowerCase();
  const name = helpCountryName(code);
  const isInt = lower === 'int';
  const heading = isInt
    ? 'International LGBTQ+ help lines'
    : `LGBTQ+ help and crisis lines in ${name}`;
  const n = lines.length;
  const description = isInt
    ? `${n} international support line${n === 1 ? '' : 's'} for LGBTQ+ people, with hours and when we last checked each one.`
    : `${n} support and crisis line${n === 1 ? '' : 's'} for LGBTQ+ people in ${name}, with phone numbers, hours and when we last checked each one.`;
  const others = helpCountryCodes(all).filter((c) => c !== lower);
  const body = `<main data-prerendered="bot-ua">
    <article>
      <h1>${escape(heading)}</h1>
      <p>If you are in immediate danger, call your local emergency number first. These lines are for support, not emergency dispatch.</p>
      <ul>
        ${lines.map(lineHtml).join('\n        ')}
      </ul>
      <p>If a number no longer works or does not feel safe, please <a href="/feedback">tell us</a>.</p>
    </article>
    <nav aria-label="Help lines in other countries">
      <h2>Other countries</h2>
      <ul>
        <li><a href="/help">All help lines</a></li>
        ${others.map((c) => `<li><a href="/help/${c}">${escape(helpCountryName(c))}</a></li>`).join('\n        ')}
      </ul>
    </nav>
  </main>`;
  return {
    meta: { title: `${heading} | Queer Guide`, description },
    body,
    jsonLd: '',
    indexable: true,
  };
}

export async function resolveHelpCountryRoute(
  env: Env,
  basePath: string,
): Promise<HelpCountryRoute | null> {
  const m = HELP_COUNTRY_RE.exec(basePath);
  if (!m) return null;
  const raw = m[1];
  const lower = raw.toLowerCase();
  // One URL per country: the SPA's canonical is lowercase.
  if (raw !== lower) return { status: 301, location: `/help/${lower}` };
  const all = await fetchHelpLines(env);
  if (!all) return null;
  const lines = all.filter((l) => l.country?.toLowerCase() === lower);
  if (lines.length === 0) return { status: 404 };
  return { status: 200, detail: buildHelpCountryDetail(lower, lines, all) };
}
