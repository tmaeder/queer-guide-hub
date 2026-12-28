import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(process.cwd(), 'supabase', 'migrations');
const file = readdirSync(DIR).find((f) =>
  f.endsWith('_marketplace_plus_titles_and_paused_job_repairs.sql'),
)!;
const sql = readFileSync(join(DIR, file), 'utf8')
  .split('\n')
  .map((l) => l.replace(/^\s*--.*$/, ''))
  .join('\n');
const statements = sql.slice(0, sql.indexOf('do $verify$'));

describe('marketplace titles that differ by a plus sign', () => {
  it('turns the plus sign into a word before other signs are removed', () => {
    expect(statements).toContain(
      "public.dedup_despace(replace(coalesce(p_title, ''), '+', ' plus '))",
    );
  });

  it('patches both duplicate checks and the venue repair', () => {
    expect(statements.match(/execute replace\(v_src, v_from, v_to\);/g)).toHaveLength(3);
    expect(statements.match(/<> 1 then/g)).toHaveLength(3);
  });
});

describe('paused jobs', () => {
  it('skips venues whose countries disagree instead of stopping the batch', () => {
    expect(statements).toMatch(
      /AND \(v\.country_id IS NULL OR[\s\S]{0,300}geo_countries_equivalent/,
    );
  });

  it('switches no automation on', () => {
    expect(statements).not.toMatch(/enabled\s*=\s*true/i);
    expect(statements).not.toContain('cron.schedule');
  });

  it('gives the contact link job more time than one run takes', () => {
    expect(statements).toContain("set schedule = '*/2 * * * *'");
    const fn = readFileSync('supabase/functions/contact-url-normalizer/index.ts', 'utf8');
    const budget = Number(/Date\.now\(\) - started < (\d+)/.exec(fn)?.[1]);
    expect(budget).toBeGreaterThan(0);
    expect(budget).toBeLessThanOrEqual(60_000);
  });
});

describe('venue_centroid_repair and gated venues', () => {
  const guard = readdirSync(DIR).find((f) => f.endsWith('_venue_centroid_repair_skips_gated.sql'))!;
  const body = readFileSync(join(DIR, guard), 'utf8').replace(/^\s*--.*$/gm, '');
  const patch = body.slice(0, body.indexOf('do $verify$'));

  it('leaves the deliberate city-centre position of a gated venue in place', () => {
    expect(patch).toContain('AND v.safety_gated IS NOT TRUE');
    expect(patch).toContain('execute replace(v_src, v_from, v_to);');
    expect(patch).toContain('<> 1 then');
  });

  it('does not switch the job on', () => {
    expect(body).not.toMatch(/enabled\s*=\s*true|cron\.schedule/i);
  });
});
