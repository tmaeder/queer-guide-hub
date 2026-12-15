import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const dir = path.resolve(__dirname, '../../../supabase/migrations');
const read = (f: string) => fs.readFileSync(path.join(dir, f), 'utf8');
const MIGRATION = '99991797356505_cruise_list_groups_departures.sql';
const sql = read(MIGRATION);
// The last full statement of list_cruises; later migrations only patch it.
const restated = read('99991797091265_cruise_list_past_and_search.sql');

/** The anchors the patch replaces, read out of the migration itself. */
function anchors(): string[] {
  const arr = sql.match(/v_a\s+text\[\] := array\[([\s\S]*?)\n {2}\];/);
  expect(arr).not.toBeNull();
  return [...arr![1].matchAll(/\$x\$([\s\S]*?)\$x\$/g)].map((m) => m[1]);
}

const count = (hay: string, needle: string) => hay.split(needle).length - 1;

describe('list_cruises groups departures into trips', () => {
  it('patches the live body instead of restating it', () => {
    expect(sql).not.toMatch(/create\s+(or\s+replace\s+)?function\s+public\.list_cruises/i);
  });

  it('finds each of its four anchors exactly once in the function body', () => {
    const a = anchors();
    expect(a).toHaveLength(4);
    for (const needle of a) expect(count(restated, needle)).toBe(1);
  });

  it('counts trips, reads one row per trip, and returns the other departures', () => {
    expect(sql).toContain("'total', (select count(*) from grp where grp_rn = 1)");
    expect(sql).toContain('join grp g on g.id = b.id and g.grp_rn = 1');
    expect(sql).toMatch(/'more_dates',[\s\S]*og\.grp_rn > 1/);
  });

  it('keys a trip on operator, ship and the title without a trailing date', () => {
    const key = sql.match(/v_key text := \$k\$([\s\S]*?)\$k\$/)![1];
    expect(key).toContain('b.organization_id');
    expect(key).toContain('b.ship_name');
    expect(key).toContain('b.title');
    // A year inside the title stays in the key: Spartacus 2027 and 2028 are
    // different trips. Only a trailing month + day (+ year) is stripped.
    expect(key).not.toMatch(/\\m(19|20)\\d/);
  });

  it('verifies that no departure is listed twice', () => {
    expect(sql).toMatch(/a departure is listed twice/);
  });
});
