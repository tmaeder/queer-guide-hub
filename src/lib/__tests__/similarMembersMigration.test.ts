import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// similar_members names WHY two members match. The outing-safety rules live in
// the SQL, so they are asserted on the comment-stripped source: the header
// quotes every rule, and an unstripped search would pass with a rule deleted.
const MIGRATION = '99991796989088_similar_members';
const sql = readFileSync(join(__dirname, `../../../supabase/migrations/${MIGRATION}.sql`), 'utf8')
  .split('\n')
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n');

const impl = sql.slice(
  sql.indexOf('create or replace function api_private.similar_members'),
  sql.indexOf('create or replace function public.similar_members'),
);

describe('similar_members migration', () => {
  it('declares use_column, or the OUT columns raise 42702 at call time', () => {
    expect(impl).toContain('#variable_conflict use_column');
  });

  it('returns nothing without a signed-in viewer', () => {
    expect(impl).toMatch(/if v_viewer is null then\s+return;/);
  });

  it('filters blocked pairs and hidden test accounts from the pool', () => {
    const pool = impl.slice(impl.indexOf('pool as ('), impl.indexOf('facts as ('));
    expect(pool).toContain('not public.intimate_is_blocked(v_viewer, p.user_id)');
    expect(pool).toContain('not api_private.test_account_hidden(p.user_id)');
  });

  it('admits a private member only on the explicit opt-in', () => {
    const pool = impl.slice(impl.indexOf('pool as ('), impl.indexOf('facts as ('));
    expect(pool).toMatch(
      /in \('public', 'community', 'true'\)\s+or p\.privacy_settings ->> 'show_in_similar' = 'true'/,
    );
  });

  it('never names kink-adjacent vibes in a reason', () => {
    expect(impl).toMatch(/where v not in \('kink', 'cruisy', 'leather'\)/);
    // The reasons read the filtered list, not the raw intersection.
    expect(impl).toContain("'items', to_jsonb(s.vibes[1:3])");
    expect(impl).not.toMatch(/to_jsonb\(s\.filter_vibes/);
  });

  it('withholds a home city in a high-risk country', () => {
    expect(impl).toContain('and not public.location_is_high_risk(c.country_id, c.id)');
  });

  it('reports places, events and trips as counts only', () => {
    for (const kind of ['places', 'events', 'trips']) {
      expect(impl).toMatch(new RegExp(`'kind', '${kind}',\\s+'count', s\\.${kind}\\)`));
      expect(impl).not.toMatch(new RegExp(`'kind', '${kind}', 'items'`));
    }
  });

  it('drops a candidate with no nameable reason', () => {
    expect(impl).toMatch(
      /where exists \(select 1 from jsonb_array_elements\(r\.raw_reasons\) x where x <> 'null'::jsonb\)/,
    );
  });

  it('is not executable by anon', () => {
    expect(sql).toContain('revoke all on function public.similar_members(int) from public, anon;');
    expect(sql).toContain(
      'revoke all on function api_private.similar_members(int) from public, anon;',
    );
    expect(sql).not.toMatch(/grant execute on function [^;]*similar_members[^;]* to anon/);
  });
});
