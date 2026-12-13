// 99991797190873: list_cruises checks a port's country risk once per
// country on the page, not once per port call (the per-port form passed the
// 8 s statement timeout once ~800 port calls existed). The migration patches
// the live body with two exactly-once anchors; this test applies the same
// replacements to the last restated body and checks the result.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (f: string) =>
  readFileSync(resolve(__dirname, '../../../supabase/migrations', f), 'utf8');
const migration = read('99991797190873_list_cruises_risk_per_country.sql');
const restated = read('99991797091265_cruise_list_past_and_search.sql');

const literal = (name: string) => {
  const m = migration.match(new RegExp(`${name}\\s+text := \\$x\\$([\\s\\S]*?)\\$x\\$;`));
  if (!m) throw new Error(`literal ${name} not found`);
  return m[1];
};
const [a1, r1, a2, r2] = ['v_a1', 'v_r1', 'v_a2', 'v_r2'].map(literal);

const before = restated.slice(
  restated.indexOf('create or replace function public.list_cruises'),
  restated.indexOf('$fn$;'),
);
const count = (hay: string, needle: string) => hay.split(needle).length - 1;
const after = before.replace(a1, r1).replace(a2, r2);
// Comments stripped: they name the functions being asserted on.
const body = after.replace(/--[^\n]*/g, '');
const items = body.slice(body.indexOf("'items'"));

describe('list_cruises risk per country (patch)', () => {
  it('finds each anchor exactly once in the live body', () => {
    expect(count(before, a1)).toBe(1);
    expect(count(before, a2)).toBe(1);
  });

  it('leaves the review_status anchor of 99991797192000 untouched', () => {
    expect(count(after, 'where e.duplicate_of_id is null')).toBe(1);
  });

  it('computes the risk once per distinct country of the page', () => {
    expect(body).toMatch(/page_risk as \(/);
    expect(body).toMatch(/select distinct country_id from page_ports/);
    expect(count(body, 'cruise_country_risk(')).toBe(1);
  });

  it('builds route and high_risk_ports from the page port calls', () => {
    expect(items).toMatch(/'route',\s+\(select coalesce\(jsonb_agg\(pp\.name order by pp\.seq\)/);
    expect(items).toMatch(
      /'high_risk_ports',\s+\(select count\(\*\)\s+from page_ports pp\s+join page_risk r/,
    );
    expect(items).not.toMatch(/cruise_country_risk/);
  });

  it('keeps sea days and cancelled calls out of route and risk', () => {
    const pagePorts = body.slice(body.indexOf('page_ports as ('), body.indexOf('page_risk as ('));
    expect(pagePorts).toMatch(/where not p\.is_sea_day and p\.status <> 'cancelled'/);
  });

  it('skips when already patched instead of failing', () => {
    expect(migration).toMatch(/if position\('page_risk' in v_src\) > 0 then[\s\S]*?return;/);
  });
});
