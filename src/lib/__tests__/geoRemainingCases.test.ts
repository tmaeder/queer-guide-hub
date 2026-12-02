import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  join(process.cwd(), 'supabase/migrations/99991796105920_geo_remaining_cases.sql'),
  'utf8',
)
  .replace(/^\s*--.*$/gm, '')
  .toLowerCase();
const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('end $patch$'));

describe('99991796105920: remaining geography cases', () => {
  it('accepts a disputed area only for one of its claimants', () => {
    expect(patch).toContain('b.iso_a2 is null and b.name=v_disp');
    expect(patch).toContain("when 'n. cyprus' then array['cy']");
    expect(patch).toContain('else array[]::text[] end');
    expect(patch).toContain("'disputed:'||v_disp");
  });
  it('lets an equivalent polygon (France for French Guiana) satisfy the border tolerance', () => {
    expect(patch).toContain("'public.geo_countries_equivalent(b.iso_a2,co.code)'");
    expect(patch).toMatch(/v_n <> 2 then raise/);
  });
  it('does not mark linked non-city records not_applicable (the applicability trigger owns that)', () => {
    expect(sql).not.toContain('not_applicable');
  });
  it('never writes cities from the verifier and asserts the patch landed', () => {
    expect(patch).not.toMatch(/update\s+public\.cities/);
    expect(sql).toContain("raise exception 'p1 failed");
  });
  it('promotes a placeholder only when every venue names the town and they sit within 30 km', () => {
    expect(sql).toContain('v_mismatch > 0 or v_lat is null or v_spread > 30000');
  });
});
