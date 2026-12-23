import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Structured-field tagging (99991798051538). Every enabled map row was hand-read;
 * the guards keep the known wrong senses and adult/sensitive tags out, keep the
 * trigger patch anchored exactly once, and keep free-text matches review-only.
 */

const FILE = join(process.cwd(), 'supabase/migrations/99991798051538_entity_tag_field_map.sql');
const sql = readFileSync(FILE, 'utf8')
  .split('\n')
  .filter((l) => !l.trimStart().startsWith('--'))
  .join('\n');

/** The enabled seed: the first VALUES list, up to the rejected-rows insert. */
const enabledSeed = sql.slice(
  sql.indexOf('insert into public.entity_tag_field_map (entity_type, field, value, tag_id, note)'),
  sql.indexOf(
    'insert into public.entity_tag_field_map (entity_type, field, value, tag_id, enabled, note)',
  ),
);
const rows = [...enabledSeed.matchAll(/\('(\w+)','(\w+)','([\w-]+)','([\w-]+)'\)/g)].map((m) => ({
  type: m[1],
  field: m[2],
  value: m[3],
  slug: m[4],
}));

describe('entity tag field map migration', () => {
  it('seeds the hand-read map', () => {
    expect(rows.length).toBeGreaterThanOrEqual(60);
  });

  it('never maps a measured wrong sense or adult target', () => {
    const banned = [
      'toilet',
      'salon',
      'news-pride',
      'news-sports',
      'cruising',
      'fetish',
      'retreat',
      'darkroom',
    ];
    for (const r of rows) expect(banned, `${r.type}.${r.field}=${r.value}`).not.toContain(r.slug);
    expect(rows.some((r) => r.value === 'pride' || r.value === 'sports')).toBe(false);
  });

  it('keeps sampled-imprecise organization roles disabled, not enabled', () => {
    for (const role of ['support', 'community', 'hotel']) {
      expect(rows.some((r) => r.type === 'organization' && r.value === role)).toBe(false);
    }
    const disabled = sql.slice(sql.indexOf('enabled, note)'), sql.indexOf('B. Teach'));
    expect(disabled).toMatch(/select m\.entity_type, m\.field, m\.value, t\.id, false, m\.note/);
  });

  it('filters adult and sensitive tags at seed, in the trigger loop and in the work list', () => {
    expect(enabledSeed).toMatch(/not t\.is_adult and not t\.is_sensitive/);
    expect(sql).toMatch(/AND NOT t\.is_adult AND NOT t\.is_sensitive/);
    const pending = sql.slice(sql.indexOf('function api_private.entity_tag_field_pending'));
    expect(pending.slice(0, 800)).toMatch(/not t\.is_adult and not t\.is_sensitive/);
  });

  it('patches the trigger exactly once per anchor and refuses otherwise', () => {
    const patch = sql.slice(sql.indexOf('do $patch$'), sql.indexOf('$patch$;'));
    expect(patch.match(/<> 1 then\s+raise exception/g)?.length).toBe(2);
    expect(patch).toMatch(/execute v_src/);
  });

  it('honours rejected suggestions as tombstones in the trigger and the work list', () => {
    const loop = sql.slice(sql.indexOf('v_loop constant text'), sql.indexOf('v_ret constant text'));
    expect(loop).toMatch(/q\.status='rejected'/);
    const pending = sql.slice(
      sql.indexOf('function api_private.entity_tag_field_pending'),
      sql.indexOf('function api_private.run_entity_tag_field_backfill'),
    );
    expect(pending).toMatch(/q\.status = 'rejected'/);
  });

  it('caps the batch at 300 and isolates per-row failures', () => {
    expect(sql).toMatch(/least\(coalesce\(p_batch, 300\), 300\)/);
    expect(sql).toMatch(/exception when others then\s+v_failed := v_failed \+ 1/);
  });

  it('only queues linker matches for review, capped, never re-proposed, after the backfill drains', () => {
    const arm = sql.slice(
      sql.indexOf("if v_mode = 'full' and v_work is null"),
      sql.indexOf('v_result :='),
    );
    expect(arm.length).toBeGreaterThan(200);
    expect(arm).toMatch(/v_mode = 'full' and v_work is null/);
    expect(arm).toMatch(/limit 50(?!\d)/);
    expect(arm).toMatch(/api_private\.queue_entity_tag/);
    expect(arm).toMatch(
      /not exists \(select 1 from public\.tag_suggestions q where q\.entity_id = c\.entity_id and q\.tag_id = t\.id\)/,
    );
    expect(arm).not.toMatch(/update public\.(venues|events|organizations)/);
    expect(arm).toMatch(/not t\.is_adult and not t\.is_sensitive/);
  });

  it('registers the cron in the registry and pg_cron in the same file', () => {
    expect(sql).toMatch(/insert into public\.admin_automations[\s\S]*'entity_tag_field_backfill'/);
    expect(sql).toMatch(/cron\.schedule\('entity_tag_field_backfill'/);
  });

  it('keeps the sentinel off anon and wired into the health script', () => {
    expect(sql).toMatch(
      /revoke all on function public\.entity_tag_coverage_signals\(\) from public, anon, authenticated/,
    );
    const health = readFileSync(join(process.cwd(), 'scripts/check-pipeline-health.mjs'), 'utf8');
    const at = health.indexOf('/rest/v1/rpc/entity_tag_coverage_signals');
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(health.lastIndexOf('process.exit(1)'));
  });
});
