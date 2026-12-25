import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Rooms in private homes name their host and must stay out of the public site.
// The rule lives in the database; a later migration may redefine it, so read the
// newest definition instead of pinning one file.
const DIR = join(process.cwd(), 'supabase/migrations');
const strip = (sql: string) => sql.replace(/--[^\n]*/g, '');

function latest(marker: RegExp): string {
  const file = readdirSync(DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort()
    .reverse()
    .find((f) => marker.test(strip(readFileSync(join(DIR, f), 'utf8'))));
  expect(file, String(marker)).toBeDefined();
  return strip(readFileSync(join(DIR, file as string), 'utf8'));
}

describe('private guest rooms', () => {
  const rule = latest(/create or replace function public\.is_private_host_listing\(/i);
  const pattern = rule.match(/p_booking_url ~\* '([^']+)'/)?.[1] ?? '';
  const isPrivate = (url: string) => new RegExp(pattern, 'i').test(url);

  it.each([
    'https://www.misterbandb.com/rooms/38992',
    'https://fr.misterbandb.com/rooms/77?ref=x',
    'https://www.airbnb.co.uk/rooms/12345',
  ])('matches %s', (url) => expect(isPrivate(url)).toBe(true));

  it.each([
    'https://www.misterbandb.com/rooms/i5606180-hotel',
    'https://www.misterb.com/en/berlin',
    'https://example.com/rooms/12',
  ])('leaves %s alone', (url) => expect(isPrivate(url)).toBe(false));

  it.each(['venues', 'hotels', 'organizations'])('guards %s on insert and update', (table) => {
    const sql = latest(
      new RegExp(`create trigger zzzz_private_host_listing_guard[^;]+on public\\.${table}\\b`, 'i'),
    );
    expect(sql).toMatch(
      new RegExp(
        `create trigger zzzz_private_host_listing_guard before insert or update[^;]*on public\\.${table}\\b`,
        'i',
      ),
    );
  });

  it('hides archived rooms from the API, not only in the app', () => {
    const sql = latest(/create policy venues_hide_private_host_listing/i);
    expect(sql).toMatch(
      /venues_hide_private_host_listing on public\.venues as restrictive for select/i,
    );
  });
});
