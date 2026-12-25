import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Guards 99991798225914: queer Northalsted (Boystown) businesses + the Northalsted agenda feed. */

const MIGRATION = '99991798225914_northalsted_directory_venues';
const raw = readFileSync(join(process.cwd(), 'supabase', 'migrations', `${MIGRATION}.sql`), 'utf8');
const sql = raw
  .split('\n')
  .map((l) => l.replace(/\s--.*$/, '').replace(/^--.*$/, ''))
  .join('\n');
const insert = sql.slice(sql.indexOf('insert into public.venues'), sql.indexOf('insert into public.event_agenda_feeds'));
const feed = sql.slice(sql.indexOf('insert into public.event_agenda_feeds'), sql.indexOf('do $verify$'));
const verify = sql.slice(sql.indexOf('do $verify$'));

describe(MIGRATION, () => {
  it('inserts exactly the seven places', () => {
    for (const slug of ['sway-chicago', 'strong-hands-gym', 'han-training', 'equal-mental-health', 'double-trip-press', 'late-night-medspa', 'fluid-fades'])
      expect(insert).toContain(`'${slug}'`);
    expect(insert.match(/^\s+\('[^']/gm)?.length).toBe(7);
  });

  it('never uses the directory placeholder address', () => {
    expect(insert).not.toContain('3656 N Halsted');
  });

  it('skips a place that already has a live venue', () => {
    expect(insert).toMatch(/where not exists \(select 1 from public\.venues v\s+where v\.duplicate_of_id is null/);
    expect(insert).toMatch(/lower\(v\.name\) = lower\(x\.name\)/);
  });

  it('invents no coordinates', () => {
    expect(insert).not.toMatch(/latitude|longitude/);
  });

  it('registers the listing page as an llm_page feed in Chicago time', () => {
    expect(feed).toContain("'northalsted'");
    expect(feed).toContain("'llm_page'");
    expect(feed).toContain('"timezone":"America/Chicago"');
  });

  it('postconditions raise', () => {
    expect(verify).toMatch(/if v_missing <> 0 then\s+raise exception/);
    expect(verify).toMatch(/agenda feed missing/);
  });
});
