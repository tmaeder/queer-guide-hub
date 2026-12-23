import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Guards the 2026-12-23 logo/photo coverage pass: inheritance between an
 * organization and its venue, the logo backlog, Commons auto-apply and the
 * coverage sentinel. Assertions run on comment-stripped SQL so header prose
 * cannot satisfy them.
 */

const read = (p: string) => readFileSync(resolve(process.cwd(), p), 'utf8');
const code = (p: string) =>
  read(p)
    .split('\n')
    .filter((l) => !/^\s*--/.test(l))
    .join('\n');

const INHERIT = code('supabase/migrations/99991798062804_media_inheritance.sql');
const BACKLOG = code('supabase/migrations/99991798063179_logo_backlog_and_priority.sql');
const COMMONS = code('supabase/migrations/99991798063291_venue_imagery_commons_auto.sql');
const SIGNALS = code('supabase/migrations/99991798063358_media_coverage_signals.sql');
const HEALTH = read('scripts/check-pipeline-health.mjs');
const IMAGERY = read('supabase/functions/venue-imagery/index.ts');

describe('media inheritance', () => {
  it('only fills empty fields', () => {
    expect(INHERIT).toMatch(/where o\.logo_url is null/);
    expect(INHERIT).toMatch(/where o\.cover_image_url is null/);
    expect(INHERIT).toMatch(/where v\.logo_url is null/);
  });

  it('never copies from a cruising area, toilet, closed, merged or gated venue', () => {
    const guards = INHERIT.match(/not in \('cruising', 'toilet'\)/g) ?? [];
    expect(guards.length).toBe(3);
    expect((INHERIT.match(/not v\.safety_gated/g) ?? []).length).toBe(3);
    expect((INHERIT.match(/v\.closed_at is null/g) ?? []).length).toBe(3);
  });

  it('never copies a denied logo mark or one still under review', () => {
    expect((INHERIT.match(/not public\.logo_mark_denied\(/g) ?? []).length).toBe(2);
    expect((INHERIT.match(/j\.status in \('review', 'quarantined'\)/g) ?? []).length).toBe(2);
  });

  it('stamps where each picture came from', () => {
    expect(INHERIT).toMatch(/'logo_url', jsonb_build_object\(\s*'source', 'inherited'/);
    expect(INHERIT).toMatch(/'cover_image_url', jsonb_build_object\(\s*'source', 'inherited'/);
    expect(INHERIT).toMatch(/'logo_inherited', jsonb_build_object\(\s*'source', 'inherited'/);
  });

  it('is not reachable by client roles', () => {
    expect(INHERIT).toMatch(/revoke all on function public\.run_media_inheritance\(integer\) from public, anon, authenticated/);
  });
});

describe('logo backlog', () => {
  it('orders event jobs after other tables', () => {
    expect(BACKLOG).toContain("order by attempts,(entity_table=''events''),updated_at,entity_table,entity_id");
  });

  it('never queues a gated, closed or cruising venue', () => {
    expect(BACKLOG).toMatch(/not v\.safety_gated/);
    expect(BACKLOG).toMatch(/not in \('cruising', 'toilet'\)/);
  });
});

describe('commons auto-apply', () => {
  it('only applies cover photos the commons tier wrote', () => {
    expect(COMMONS).toMatch(/r\.field <> 'cover_photo' or r\.model is distinct from 'venue-imagery:commons'/);
  });

  it('leaves risk-blocked destinations for a human', () => {
    expect(COMMONS).toMatch(/if public\._review_risk_blocked\([^)]*\) then\s*return/);
  });

  it('is service-role only', () => {
    expect(COMMONS).toMatch(/revoke all on function public\.auto_apply_media_review\(uuid\) from public, anon, authenticated/);
  });

  it('is only called for the commons tier', () => {
    expect(IMAGERY).toMatch(/if \(tier === 'commons' && qRow\?\.id\) \{\s*const \{ data: applied, error: aErr \} = await supabase\.rpc\('auto_apply_media_review'/);
  });
});

describe('coverage sentinel', () => {
  it('is in the health snapshot rotation', () => {
    expect(SIGNALS).toContain("array_append(v_names, 'media_coverage_signals')");
  });

  it('fails the health check when the logo queue stops draining', () => {
    const at = HEALTH.indexOf('rpc/media_coverage_signals');
    const exit = HEALTH.lastIndexOf('process.exit(1)');
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(exit);
    const block = HEALTH.slice(at, HEALTH.indexOf('if (SNAPSHOT_USED.length)', at));
    expect(block).toMatch(/Number\(m\.logo_jobs_pending\) > 0 && Number\(m\.logo_jobs_finished_24h \?\? 0\) === 0\) \{\s*console\.error\([^\n]*\n\s*FAILED = true/);
  });
});
