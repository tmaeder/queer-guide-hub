import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = join(process.cwd(), 'supabase/migrations');
const file = readdirSync(dir).find((f) => /_rule_accuracy\.sql$/.test(f));
const sql = file ? readFileSync(join(dir, file), 'utf8').replace(/^\s*--.*$/gm, '') : '';
const health = readFileSync(join(process.cwd(), 'scripts/check-pipeline-health.mjs'), 'utf8');

const SQL_RULES = ['autonomy_city_identity_settlement', 'autonomy_event_placeholder_removed'];
const PERSON_RULES = [
  'invariant_venue_far_from_city',
  'venue_cross_country_merge_aligned',
  'autonomy_venue_category_accepted',
  'autonomy_city_placeholder_promoted',
  'venue_cross_country_merge_detached',
  'autonomy_staging_approved',
  'autonomy_news_teaser_committed',
];

describe('rule accuracy migration', () => {
  it('exists', () => expect(file).toBeTruthy());
  it('registers every measured rule with its verifier kind', () => {
    for (const r of SQL_RULES) expect(sql).toContain(`('${r}', 'sql'`);
    for (const r of PERSON_RULES) expect(sql).toContain(`('${r}', 'person'`);
  });
  it('every SQL rule has a verifier branch', () => {
    for (const r of SQL_RULES) expect(sql).toContain(`when '${r}' then`);
  });
  it('pause is a BEFORE INSERT trigger on admin_review_repairs that raises', () => {
    expect(sql).toMatch(/before insert on public\.admin_review_repairs/i);
    const fn = sql.slice(
      sql.indexOf('function api_private.refuse_paused_rule'),
      sql.indexOf('create trigger'),
    );
    expect(fn).toMatch(/raise exception/i);
  });
  it('pause needs at least 20 verdicts and a 0.95 lower bound', () => {
    expect(sql).toMatch(/>=\s*20/);
    expect(sql).toMatch(/<\s*0\.95/);
  });
  it('pauses on the Wilson UPPER bound (confident the rule is below 95 %)', () => {
    expect(sql).toContain('+ 1.9208 / v_n + 1.96 * sqrt(');
  });
  it('unverifiable verdicts are excluded from precision', () => {
    expect(sql).toMatch(/verdict\s+in\s+\('agree',\s*'disagree'\)/i);
  });
  it('spot checks get their own human reason', () => {
    expect(sql).toContain("'AUTOMATION_SPOT_CHECK' then 'spot_check'");
  });
  it('staging spot checks are relabelled so the review page shows them', () => {
    expect(sql).toContain("'staging_record'");
  });
  it('signals are service_role only', () => {
    expect(sql).toMatch(
      /revoke all on function public\.rule_accuracy_signals\(\) from public, anon, authenticated/i,
    );
  });
  it('health check wired before terminal exit', () => {
    const at = health.indexOf('rpc/rule_accuracy_signals');
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(health.lastIndexOf('process.exit(1)'));
  });
});
