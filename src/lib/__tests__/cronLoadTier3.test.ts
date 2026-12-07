import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = resolve(__dirname, '../../../supabase/migrations');
const read = (suffix: string) => {
  const file = readdirSync(dir).find((f) => f.endsWith(`_${suffix}.sql`));
  if (!file) throw new Error(`migration ${suffix} not found`);
  // Strip line comments: the headers quote the old code verbatim.
  return readFileSync(resolve(dir, file), 'utf8').replace(/--[^\n]*/g, '');
};

describe('search_reindex_upsert_in_place', () => {
  const sql = read('search_reindex_upsert_in_place');
  const drain = sql.slice(0, sql.indexOf('search_documents_index_marketplace(p_id'));
  const market = sql.slice(
    sql.indexOf('search_documents_index_marketplace(p_id'),
    sql.indexOf('do $verify$'),
  );

  it('drain no longer deletes the document before indexing', () => {
    expect(drain).toContain('select d.ctid into v_ctid');
    expect(drain).toMatch(/and d\.ctid = v_ctid;/);
    expect(drain.indexOf('select d.ctid into v_ctid')).toBeLessThan(
      drain.indexOf('case r.entity_type'),
    );
    expect(drain.indexOf('d.ctid = v_ctid')).toBeGreaterThan(drain.indexOf('end case;'));
  });

  it('marketplace indexer deletes a single listing only when it no longer qualifies', () => {
    expect(market).toMatch(/p_id IS NULL OR \(entity_id = p_id AND NOT EXISTS/);
    expect(market).not.toMatch(/AND \(p_id IS NULL OR entity_id = p_id\);/);
  });
});

describe('admin_review_top_defer_dirty', () => {
  const sql = read('admin_review_top_defer_dirty');
  it('reuses any source rebuilt within 19 minutes and writes deferred dirty marks back', () => {
    expect(sql).toContain("interval ''19 minutes''");
    expect(sql).toContain("interval ''60 minutes''");
    expect(sql).toContain('v_deferred := v_deferred || v_source.queue_key');
    expect(sql).toContain('from unnest(v_deferred) k');
    expect(sql).toMatch(/if v_count <> 1 then\s+raise exception/);
  });
});

describe('event_quality_scan_recent_mode', () => {
  const sql = read('event_quality_scan_recent_mode');
  it('adds an index-driven recent scope and replaces the daily re-assessment', () => {
    expect(sql).toContain("if p_scope = ''recent'' then");
    expect(sql).toContain("e.updated_at > v_now - interval ''30 minutes''");
    expect(sql).toContain("qc.event_scope=''current'' and coalesce(e.end_date,e.start_date)<now()");
    expect(sql).toContain("qc.assessed_at<now()-interval ''7 days''");
    expect(sql).toMatch(/if v_count <> 1 then\s+raise exception/);
  });
  it('cron runs the full selector on one tick in three', () => {
    expect(sql).toContain("extract(minute from now())::int / 5 % 3 = 0 then 'all' else 'recent'");
  });
});

describe('release_gate_city_repair_index', () => {
  it('indexes exactly the gate predicate', () => {
    const sql = read('release_gate_city_repair_index');
    expect(sql).toContain("(enrichment_status #>> '{country_repair,state}')");
    expect(sql).toContain("in ('proposed', 'blocked_coord_name_conflict', 'data_unavailable')");
  });
});
