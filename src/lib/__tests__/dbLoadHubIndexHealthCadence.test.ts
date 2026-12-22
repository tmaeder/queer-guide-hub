import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const MIGRATION = '99991797966791_db_load_hub_index_health_cadence.sql';
const sql = readFileSync(resolve(__dirname, '../../../supabase/migrations', MIGRATION), 'utf8')
  .split('\n')
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n');
const hub = readFileSync(resolve(__dirname, '../../../functions/_lib/hubLinks.ts'), 'utf8');

describe(MIGRATION, () => {
  const index = sql.slice(
    sql.indexOf('create index'),
    sql.indexOf(';', sql.indexOf('create index')),
  );

  it('indexes the /venues hub order', () => {
    expect(index).toMatch(/\(quality_score desc nulls last, slug\) include \(name\)/);
    expect(hub).toContain("order: 'quality_score.desc.nullslast,slug.asc'");
  });

  it('predicate matches the hub filter and omits the NOT NULL slug clause', () => {
    expect(index).toMatch(/where seo_indexable and not safety_gated and duplicate_of_id is null/);
    // slug is NOT NULL; PG17 drops that clause from the query, so a predicate
    // containing it can no longer be proven and the index goes unused.
    expect(index).not.toMatch(/slug is not null/);
    expect(hub).toContain('seo_indexable=eq.true&safety_gated=eq.false&duplicate_of_id=is.null');
  });

  it('reschedules the health snapshot rotation through the logged helper', () => {
    expect(sql).toMatch(
      /cron_reschedule_logged\('health_signal_snapshot_refresh', '1-59\/6 \* \* \* \*'/,
    );
  });
});
