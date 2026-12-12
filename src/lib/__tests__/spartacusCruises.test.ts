import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Guards 99991797070258_spartacus_cruises_vasco_da_gama: the five Spartacus
// Cruise sailings on the VASCO DA GAMA, 2023-2027. Comments are stripped
// because the header quotes ports, dates and decisions that the statements
// must carry on their own.

const sql = readFileSync(
  resolve(
    __dirname,
    '../../../supabase/migrations/99991797070258_spartacus_cruises_vasco_da_gama.sql',
  ),
  'utf8',
)
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');

const statements = sql.slice(0, sql.indexOf('do $verify$'));
const verify = sql.slice(sql.indexOf('do $verify$'));

const SLUGS = [
  'spartacus-gay-cruise-2023-france-italy',
  'spartacus-gay-cruise-2024-aegean-egypt',
  'spartacus-gay-cruise-2025-adriatic-italy',
  'spartacus-gay-cruise-2026-baltic-sea',
  'spartacus-gay-cruise-2027-spain-morocco',
];

const portRows = (slug: string) =>
  statements
    .split('\n')
    .filter((l) => l.trimStart().startsWith(`('${slug}', `) && /date '/.test(l));

describe('Spartacus Cruise sailings', () => {
  it('adds all five sailings as cruise events on the Vasco da Gama', () => {
    for (const slug of SLUGS) expect(statements).toContain(`('${slug}',`);
    expect(statements).toMatch(/select s\.slug, s\.title, s\.description, 'cruise'/);
    expect(statements).toMatch(/'Vasco da Gama', 'nicko cruises', 'full_charter'/);
  });

  it('records 2026 as cancelled and 2027 as on sale', () => {
    expect(statements).toMatch(
      /'kiel', null, 'Europe\/Berlin', 'DE', 5, 'northern_europe', 'cancelled', 'cancelled'/,
    );
    expect(statements).toMatch(
      /'palma', null, 'Europe\/Madrid', 'ES', 7, 'mediterranean', 'active'/,
    );
    expect(statements).toContain("'limited', date '2026-12-12'");
  });

  it('carries a full day-by-day itinerary for every sailing, sea days included', () => {
    const expected: Record<string, number> = {
      [SLUGS[0]]: 8,
      [SLUGS[1]]: 8,
      [SLUGS[2]]: 8,
      [SLUGS[3]]: 6,
      [SLUGS[4]]: 8,
    };
    for (const slug of SLUGS) expect(portRows(slug)).toHaveLength(expected[slug]);
    // Sea days: 2023 x1, 2024 x2, 2026 x1, 2027 x1, 2025 none.
    const seaDays = (slug: string) => portRows(slug).filter((l) => /date '[^']+', null,/.test(l));
    expect(seaDays(SLUGS[0])).toHaveLength(1);
    expect(seaDays(SLUGS[1])).toHaveLength(2);
    expect(seaDays(SLUGS[2])).toHaveLength(0);
    expect(seaDays(SLUGS[3])).toHaveLength(1);
    expect(seaDays(SLUGS[4])).toHaveLength(1);
    expect(statements).toMatch(/p\.city_key is null, c\.city_id/);
  });

  it('names only port keys that the city table defines', () => {
    const defined = new Set(
      [...statements.matchAll(/\('([a-z]+)',\s+(?:'[0-9a-f-]{36}'|'[^']+',\s+'[A-Z]{2}')/g)].map(
        (m) => m[1],
      ),
    );
    expect(defined.size).toBe(28);
    for (const slug of SLUGS) {
      for (const row of portRows(slug)) {
        const m = row.match(/date '[^']+', (?:'([^']+)'|null)/);
        expect(m, row).not.toBeNull();
        const key = m?.[1];
        if (key) expect(defined, `${slug}: ${key}`).toContain(key);
      }
    }
  });

  it('creates missing port towns only through the city resolver', () => {
    expect(statements).toContain('public.city_resolve_or_create(');
    expect(statements).not.toMatch(/insert into public\.cities/i);
    expect(statements).toMatch(/raise exception 'spartacus cruises: city % \(%\) not resolved/);
  });

  it('skips the whole load, never half of it, where the port cities are absent', () => {
    expect(statements).toMatch(/select \(select count\(\*\) from _sc_city\) = 24 as ok/);
    // The notice, the resolver, the organization and the three inserts all read one flag.
    expect(statements.match(/\(select ok from _sc_ready\)/g)).toHaveLength(6);
    expect(verify).toMatch(/^\s*if not \(select ok from _sc_ready\) then\s+return;/m);
    expect(statements).not.toContain('5761c6c4-3ed6-4429-832b-025e508db544');
  });

  it('never writes NULL into the NOT NULL event columns it names', () => {
    // events.liveness_status is NOT NULL DEFAULT 'unknown'; naming the column
    // in the INSERT with a NULL value bypasses the default (prod deploy failed
    // on exactly this). events.city is NOT NULL too and is set from the city.
    expect(statements).toContain("coalesce(s.liveness, 'unknown')");
    expect(statements).toMatch(/c\.city_id, ci\.name, s\.tz/);
  });

  it('writes the tables directly, not through the admin-JWT RPC', () => {
    expect(statements).not.toContain('admin_save_cruise');
  });

  it('never duplicates a sailing on a re-run', () => {
    expect(statements).toMatch(/on conflict \(slug\) do nothing/);
    expect(statements).toMatch(/on conflict \(event_id\) do nothing/);
    expect(statements).toMatch(/where website_domain = 'spartacus\.cruises'/);
  });

  it('keeps every postcondition raising', () => {
    for (const n of ['P1', 'P2', 'P3', 'P4', 'P5', 'P6']) {
      expect(verify).toMatch(new RegExp(`raise exception 'spartacus cruises ${n} failed`));
    }
    expect(verify).toMatch(/if v_bad <> 5 then/);
    expect(verify).not.toMatch(/where false|if \(?false\)?/i);
  });
});
