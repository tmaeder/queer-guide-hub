import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const dir = resolve(__dirname, '../../../supabase/migrations');
const sql = readFileSync(
  resolve(dir, '99991797972952_gated_location_policy_slim_input.sql'),
  'utf8',
)
  .split('\n')
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n');
const original = readFileSync(
  resolve(dir, '99991797885056_protect_gated_content_location.sql'),
  'utf8',
);

// The address-like columns gated_legacy_read_is_safe rejects on.
const ADDRESS = original
  .match(/unnest\(array\[([^\]]+)\]\) col/)![1]
  .split(',')
  .map((s) => s.trim().replace(/'/g, ''));

const policy = (table: string) => {
  const start = sql.indexOf(`alter policy ${table}_hide_pending_gated_location`);
  return sql.slice(start, sql.indexOf(');\n', start));
};
const COLUMNS: Record<string, string[]> = {
  venues: [
    'address',
    'street',
    'house_number',
    'address_extra',
    'address_normalized',
    'postal_code',
    'city_raw',
  ],
  events: ['address', 'postal_code', 'city_raw'],
  organizations: ['address', 'postal_code', 'city_raw'],
};

describe('99991797972952_gated_location_policy_slim_input.sql', () => {
  it('reads the function address list from its source', () => {
    expect(ADDRESS).toEqual(COLUMNS.venues);
  });

  for (const [table, cols] of Object.entries(COLUMNS)) {
    it(`${table}: pre-checks every address column the table has and passes each to the function`, () => {
      const p = policy(table);
      for (const c of cols) {
        expect(p).toContain(`nullif(btrim(${c}), '') is null`);
        expect(p).toContain(`'${c}', ${c}`);
      }
      for (const c of ['enrichment_status', 'latitude', 'longitude', 'city_id']) {
        expect(p).toContain(`'${c}', ${c}`);
      }
      expect(p).not.toContain('to_jsonb(');
      expect(p).toMatch(/safety_gated is not true or gated_location_private or \(/);
    });
  }

  it('verify block fails if the function list drifts or a policy still passes the whole row', () => {
    expect(sql).toMatch(/raise exception 'gated_legacy_read_is_safe address list changed/);
    expect(sql).toMatch(/like '%to_jsonb\(%'\) then\s+raise exception/);
  });
});
