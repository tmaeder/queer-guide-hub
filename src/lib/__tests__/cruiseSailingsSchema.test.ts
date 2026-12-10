import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Guards 99991796890223_cruise_sailings. Behaviour (RLS, risk flags, route
// summary) was exercised against a stub schema in PGlite; these assertions
// keep the load-bearing parts from being dropped by a later rewrite.

const sql = readFileSync(
  resolve(__dirname, '../../../supabase/migrations/99991796890223_cruise_sailings.sql'),
  'utf8',
)
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');

const fn = (name: string) => {
  const start = sql.indexOf(`create or replace function public.${name}(`);
  return sql.slice(start, sql.indexOf('$fn$;', start));
};

describe('cruise satellite tables', () => {
  it('repeat the events predicate in their public read policies', () => {
    for (const t of ['cruise_sailings', 'cruise_ports']) {
      expect(sql).toMatch(
        new RegExp(
          `create policy ${t}_public_read on public\\.${t}\\s+for select using \\(exists \\(select 1 from public\\.events e`,
        ),
      );
    }
  });

  it('revoke default write grants before granting read', () => {
    for (const t of ['cruise_sailings', 'cruise_ports']) {
      expect(sql.indexOf(`revoke all on table public.${t} from anon, authenticated`)).toBeLessThan(
        sql.indexOf(`grant select on table public.${t} to anon, authenticated`),
      );
      expect(sql).not.toMatch(new RegExp(`grant (insert|update|delete)[^;]*${t} to anon`));
    }
  });

  it('allow only admins to write', () => {
    expect(sql).toMatch(
      /create policy cruise_sailings_admin_all[\s\S]*?using \(public\.has_role_jwt\('admin'\)\) with check \(public\.has_role_jwt\('admin'\)\)/,
    );
  });

  it('require a city on every non-sea-day port', () => {
    expect(sql).toContain('check (is_sea_day = (city_id is null))');
  });
});

describe('cruise RPCs', () => {
  it('port risk reuses the safety gate, never a copy of it', () => {
    const body = fn('cruise_country_risk');
    expect(body).toContain('public.location_is_high_risk(co.id, null)');
    expect(body).toContain('public.death_penalty_risk(co.lgbti_criminalization)');
  });

  it('read RPCs run as the caller so RLS decides visibility', () => {
    expect(fn('get_cruise_sailing')).toMatch(/security invoker/);
    expect(fn('list_cruises')).toMatch(/security invoker/);
  });

  it('the list keys on cruise_sailings, not on event_type', () => {
    const body = fn('list_cruises');
    expect(body).toContain('from public.cruise_sailings s');
    expect(body).not.toContain("event_type = 'cruise'");
  });

  it('postconditions call both RPCs', () => {
    expect(sql).toContain('v_res := public.list_cruises();');
    expect(sql).toMatch(/if public\.get_cruise_sailing\('0{8}-/);
  });
});
