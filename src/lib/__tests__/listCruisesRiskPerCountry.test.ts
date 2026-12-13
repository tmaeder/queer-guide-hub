// 99991797190873: list_cruises checks a port's country risk once per
// country on the page, not once per port call (the per-port form passed the
// 8 s statement timeout once ~800 port calls existed).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  resolve(
    __dirname,
    '../../../supabase/migrations/99991797190873_list_cruises_risk_per_country.sql',
  ),
  'utf8',
);
// The function body only, without comments (the header quotes the old form).
const body = sql
  .slice(sql.indexOf('create or replace function public.list_cruises'), sql.indexOf('$fn$;'))
  .replace(/--[^\n]*/g, '');
const items = body.slice(body.indexOf("'items'"));

describe('list_cruises risk per country', () => {
  it('computes the risk once per distinct country of the page', () => {
    expect(body).toMatch(/page_risk as \(/);
    expect(body).toMatch(/select distinct country_id from page_ports/);
    expect(body.match(/cruise_country_risk\(/g)?.length).toBe(1);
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

  it('keeps the anon grant', () => {
    expect(sql).toMatch(
      /grant execute on function public\.list_cruises\([^)]*\)\s+to anon, authenticated, service_role/,
    );
  });
});
