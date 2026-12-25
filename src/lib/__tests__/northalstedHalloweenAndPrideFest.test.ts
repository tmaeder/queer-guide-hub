import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/** Guards 99991798227311: Haunted Halsted festival brand + Chicago Pride Fest location. */

const MIGRATION = '99991798227311_northalsted_halloween_and_pride_fest';
const raw = readFileSync(join(process.cwd(), 'supabase', 'migrations', `${MIGRATION}.sql`), 'utf8');
const sql = raw
  .split('\n')
  .map((l) => l.replace(/\s--.*$/, '').replace(/^--.*$/, ''))
  .join('\n');
const verify = sql.slice(sql.indexOf('do $verify$'));

describe(MIGRATION, () => {
  it('creates the brand once, keyed like the linker would', () => {
    expect(sql).toContain("public.dedup_despace(public.festival_brand_name('Haunted Halsted Halloween Parade'))");
    expect(sql).toMatch(/and not exists \(select 1 from public\.festivals f\s+where f\.slug = 'haunted-halsted-halloween-parade'/);
  });

  it('moves the 2027 edition onto 31 October only if it is still the 00:00 UTC row', () => {
    expect(sql).toContain("start_date = timestamptz '2027-10-31 12:00 America/Chicago'");
    expect(sql).toContain("and start_date = timestamptz '2027-11-01 00:00+00'");
  });

  it('links one row per year and leaves the duplicates', () => {
    expect(sql).toContain("'037beac7-6ba3-44ce-81d9-a4f6331b8d3e'");
    expect(sql).not.toContain('5825547c-48df-4165-b456-c85b45ec503d');
    expect(sql).not.toContain('9c35ebbc-56eb-4542-8f99-516953d43e81');
  });

  it('moves Pride Fest off the downtown centroid only', () => {
    expect(sql).toMatch(/latitude = 41\.9486, longitude = -87\.6497[\s\S]*?and latitude = 41\.8781/);
  });

  it('postconditions raise', () => {
    expect(verify).toMatch(/and v_n <> v_expected then\s+raise exception/);
    expect(verify).toMatch(/not on 31 October/);
    expect(verify).toMatch(/downtown centroid/);
  });
});
