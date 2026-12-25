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
  const start = sql.indexOf('venues_hub_quality_slug_idx');
  const index = sql.slice(start, sql.indexOf(';', start));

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

  it('adds one partial index for the map venue filters', () => {
    expect(sql).toMatch(
      /venues_map_points_idx\s+on public\.venues \(latitude, longitude\)\s+where duplicate_of_id is null and latitude is not null and longitude is not null;/,
    );
  });

  it('refreshes entity popularity every 6 hours', () => {
    expect(sql).toMatch(/cron_reschedule_logged\('refresh-entity-popularity', '23 \*\/6 \* \* \*'/);
  });

  it('reschedules the health snapshot rotation through the logged helper', () => {
    expect(sql).toMatch(
      /cron_reschedule_logged\('health_signal_snapshot_refresh', '1-59\/6 \* \* \* \*'/,
    );
  });
});

describe('99991797967057_review_inbox_cache_unlogged.sql', () => {
  const unlogged = readFileSync(
    resolve(
      __dirname,
      '../../../supabase/migrations/99991797967057_review_inbox_cache_unlogged.sql',
    ),
    'utf8',
  )
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n');
  const list = unlogged.slice(unlogged.indexOf('foreach t in array'), unlogged.indexOf('] loop'));

  it('converts all four cache tables, referencing table before referenced', () => {
    const order = [
      'api_private.review_inbox_source_top',
      'api_private.review_inbox_source_state',
      'api_private.review_inbox_dirty',
      'public.admin_review_queue_top',
      'public.search_reindex_queue',
    ].map((t) => list.indexOf(`'${t}'`));
    expect(order.every((i) => i >= 0)).toBe(true);
    // source_top references source_state: an unlogged table may reference a
    // logged one, not the reverse, so source_top must go first.
    expect(order[0]).toBeLessThan(order[1]);
    expect(unlogged).toMatch(/execute format\('alter table %s set unlogged', t\)/);
  });

  it('postcondition raises when any table is still logged', () => {
    expect(unlogged).toMatch(/c\.relpersistence <> 'u'[\s\S]*raise exception 'still logged/);
  });
});

describe('99991797976160_cron_load_relief_catalogue_health.sql', () => {
  const r2 = readFileSync(
    resolve(
      __dirname,
      '../../../supabase/migrations/99991797976160_cron_load_relief_catalogue_health.sql',
    ),
    'utf8',
  );

  it('slows the catalogue tag scan and the health snapshot rotation', () => {
    expect(r2).toMatch(
      /cron_reschedule_logged\('catalogue_knowledge_tag_check', '\*\/3 \* \* \* \*'/,
    );
    expect(r2).toMatch(
      /cron_reschedule_logged\('health_signal_snapshot_refresh', '1-59\/10 \* \* \* \*'/,
    );
  });

  it('health rotation still visits every probe and stays inside the 8 h reader window', () => {
    const probes = 38; // health_signal_snapshot_names() on 2026-12-23 (+catalogue_tag_link_signals)
    const stepSlots = 10 / 2; // the rotation indexes by 2-minute slot
    const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
    expect(gcd(stepSlots, probes)).toBe(1);
    expect((probes * 10) / 60).toBeLessThan(8);
  });
});
