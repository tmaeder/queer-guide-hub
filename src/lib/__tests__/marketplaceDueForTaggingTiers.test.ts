import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const MIGRATION = resolve(
  ROOT,
  'supabase/migrations/99991797087844_marketplace_due_for_tagging_tiers.sql',
);
const CALLER = resolve(ROOT, 'supabase/functions/marketplace-tag-backfill/index.ts');

const strip = (s: string) =>
  s
    .split('\n')
    .map((l) => l.replace(/--.*$/, ''))
    .join('\n');
const sql = strip(readFileSync(MIGRATION, 'utf8'));
const statements = sql.slice(0, sql.indexOf('do $verify$'));
const body = statements.slice(
  statements.indexOf('create or replace function public.marketplace_due_for_tagging'),
  statements.indexOf('revoke all on function public.marketplace_due_for_tagging'),
);
const tiers = body.split('return query').slice(1);

describe('marketplace_due_for_tagging reads tier by tier', () => {
  it('builds the tagged-order index for tiers 3 and 4', () => {
    expect(statements).toMatch(
      /create index if not exists marketplace_listings_tagged_order_idx\s+on public\.marketplace_listings \(tagged_at, updated_at, id\)\s+where status = 'active' and tagged_at is not null;/,
    );
  });

  it('has four tiers in the old sort order, each bounded by what is left', () => {
    expect(tiers).toHaveLength(4);
    const expected = [
      { tagged: 'is null', attr: 'not in', order: 'order by l.updated_at asc, l.id' },
      { tagged: 'is null', attr: 'in', order: 'order by l.updated_at asc, l.id' },
      {
        tagged: 'is not null',
        attr: 'not in',
        order: 'order by l.tagged_at asc, l.updated_at asc, l.id',
      },
      {
        tagged: 'is not null',
        attr: 'in',
        order: 'order by l.tagged_at asc, l.updated_at asc, l.id',
      },
    ];
    tiers.forEach((tier, i) => {
      const e = expected[i];
      expect(tier).toContain(`l.status = 'active' and l.tagged_at ${e.tagged}`);
      expect(tier).toMatch(new RegExp(`and l\\.id ${e.attr} \\(`));
      if (e.attr === 'in') expect(tier).not.toMatch(/and l\.id not in \(/);
      expect(tier).toContain(e.order);
      expect(tier).toContain('limit v_left;');
      // NOT IN over a set holding a NULL returns nothing: every subquery
      // excludes NULL ids.
      expect(tier).toContain('a.entity_id is not null');
      expect(tier).toMatch(/t\.slug ~ '\^\(mat\|occ\|vibe\)-'/);
    });
    // Tiers 1-3 stop the read once the limit is filled.
    expect((body.match(/get diagnostics v_got = row_count;/g) ?? []).length).toBe(3);
    expect((body.match(/if v_left <= 0 then return; end if;/g) ?? []).length).toBe(3);
  });

  it('never sorts all listings by an EXISTS again', () => {
    expect(body).not.toMatch(/ORDER BY\s*\(\s*l\.tagged_at IS NOT NULL\s*\)/i);
    expect(body).not.toMatch(/order by\s+exists/i);
  });

  it('keeps the function service_role only', () => {
    expect(sql).toMatch(
      /revoke all on function public\.marketplace_due_for_tagging\(integer\) from public, anon, authenticated;/,
    );
    expect(sql).toMatch(
      /grant execute on function public\.marketplace_due_for_tagging\(integer\) to service_role;/,
    );
  });

  it('is still the work list marketplace-tag-backfill reads', () => {
    const src = readFileSync(CALLER, 'utf8');
    expect(src).toMatch(/rpc\('marketplace_due_for_tagging', \{ p_limit: remaining \}\)/);
  });
});
