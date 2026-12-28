import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LISTING_SOURCE_HOSTS, matchBlockedDomain } from '@/lib/sanitizeWebsiteBlocklist';

const MIGRATIONS = [
  '99991797690238_listing_source_url_guard.sql',
  '99991798454924_pinkuk_listing_host.sql',
].map((f) => resolve(__dirname, '../../../supabase/migrations', f));

describe('listing source URL guard', () => {
  it('client mirror matches the registry rows the migration seeds', () => {
    const rows = MIGRATIONS.flatMap((file) => {
      const sql = readFileSync(file, 'utf8');
      const block = sql.slice(
        sql.indexOf('insert into public.listing_source_hosts'),
        sql.indexOf('on conflict (host, path_prefix)'),
      );
      return [...block.matchAll(/\('([^']+)', '([^']*)', '(listing|booking|ticketing)'/g)].map(
        (m) => `${m[1]}|${m[2]}|${m[3]}`,
      );
    });
    expect(rows.length).toBeGreaterThan(30);
    expect(LISTING_SOURCE_HOSTS.map((h) => `${h.host}|${h.path}|${h.kind}`).sort()).toEqual(
      rows.sort(),
    );
  });

  it('blocks the scraped listing page and keeps the entity’s own page', () => {
    expect(matchBlockedDomain('https://sanfrancisco.gaycities.com/events/1-x', 'events')).toBe(
      'gaycities.com',
    );
    expect(matchBlockedDomain('https://qcal.app/event/x', 'events')).toBe('qcal.app');
    expect(matchBlockedDomain('www.agendaq.fr/fr/agenda/x', 'organizations')).toBe('agendaq.fr');
    expect(matchBlockedDomain('https://www.google.com/maps/place/x', 'venues')).toBe('google.com');
    expect(matchBlockedDomain('https://www.google.com/search?q=x', 'venues')).toBeNull();
    expect(matchBlockedDomain('https://heavenclub.ch/?ref=gaycities.com', 'events')).toBeNull();
    expect(matchBlockedDomain('https://notgaycities.com/', 'events')).toBeNull();
  });

  it('allows an organizer ticket page on events but not on venues', () => {
    expect(matchBlockedDomain('https://www.eventbrite.com/e/1', 'events')).toBeNull();
    expect(matchBlockedDomain('https://www.eventbrite.com/e/1', 'venues')).toBe('eventbrite.com');
  });

  it('a PinkUK event page is a listing, not a ticket; organizer pages stay', () => {
    const pink = 'https://pinkuk.com/events/north-america/usa/arizona/quartzsite/vanlife-pride-2027';
    expect(matchBlockedDomain(pink, 'events')).toBe('pinkuk.com');
    expect(matchBlockedDomain('https://pinkuk.com/', 'events')).toBeNull();
    expect(matchBlockedDomain('https://www.nortic.se/ticket/event/1', 'events')).toBeNull();
    expect(matchBlockedDomain('https://www.eventbrite.co.uk/e/1', 'events')).toBeNull();
  });
});

describe('news aggregator hosts', () => {
  it('the importer drop list and the SQL noindex list name the same hosts', () => {
    const hosts = (src: string, re: RegExp) =>
      (src.match(re)?.[1] ?? '')
        .replace(/\\\\?\./g, '.')
        .split('|')
        .sort();
    const ts = readFileSync(
      resolve(__dirname, '../../../supabase/functions/source-rss-news/publisher-url.ts'),
      'utf8',
    );
    const sql = readFileSync(
      resolve(
        __dirname,
        '../../../supabase/migrations/99991797690258_news_aggregator_links_hidden.sql',
      ),
      'utf8',
    );
    const fromTs = hosts(ts, /UNRESOLVABLE = \/\(\^\|\\\.\)\(([^)]+)\)\$/);
    const fromSql = hosts(sql, /\(\[a-z0-9-\]\+\\\.\)\*\(([^)]+)\)/);
    expect(fromTs.length).toBeGreaterThan(2);
    expect(fromSql).toEqual(fromTs);
  });
});

describe('event liveness checker', () => {
  const src = readFileSync(
    resolve(__dirname, '../../../supabase/functions/event-liveness-checker/index.ts'),
    'utf8',
  )
    .split('\n')
    .filter((l) => !l.trim().startsWith('//'))
    .join('\n');
  it('orders by its own cursor, not the shared last_verified_at', () => {
    expect(src).toMatch(/\.order\('liveness_checked_at'/);
    expect(src).not.toMatch(/\.order\('last_verified_at'/);
  });
  it('never probes a listing-site URL', () => {
    expect(src).toMatch(/rpc\('listing_source_kind'/);
  });
});

describe('news link checker', () => {
  const src = readFileSync(
    resolve(__dirname, '../../../supabase/functions/news-link-checker/index.ts'),
    'utf8',
  )
    .split('\n')
    .filter((l) => !l.trim().startsWith('//'))
    .join('\n');
  it('orders by its own cursor and probes the publisher page, not the aggregator', () => {
    expect(src).toMatch(/\.order\('link_checked_at'/);
    expect(src).not.toMatch(/\.order\('last_verified_at'/);
    expect(src).toMatch(/publisherArticleUrl\(row\.url\)/);
  });
});
