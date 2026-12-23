import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Guards 99991798026375: venues keeps the autovacuum triggers that rebuild its
 * visibility map within days (it sat at 0 all-visible pages after the
 * 2026-12-22 rewrite, which made every index-only scan on venues hit the heap).
 */
const DIR = join(process.cwd(), 'supabase/migrations');
const VERSION = '99991798026375';
const strip = (s: string) =>
  s
    .split('\n')
    .filter((l) => !l.trimStart().startsWith('--'))
    .join('\n');
const sql = strip(
  readFileSync(join(DIR, `${VERSION}_venues_autovacuum_visibility_map.sql`), 'utf8'),
);

describe('venues autovacuum thresholds', () => {
  it('lowers the dead-tuple and insert scale factors to 0.02', () => {
    const alter = sql.slice(sql.indexOf('alter table public.venues set ('), sql.indexOf(');') + 2);
    expect(alter).toMatch(/autovacuum_vacuum_scale_factor\s+= 0\.02/);
    expect(alter).toMatch(/autovacuum_vacuum_insert_scale_factor = 0\.02/);
    expect(alter).not.toMatch(/autovacuum_enabled/);
  });

  it('verify block raises when a setting is missing or autovacuum is off', () => {
    const verify = sql.slice(sql.indexOf('do $verify$'));
    for (const k of [
      'autovacuum_vacuum_scale_factor=0.02',
      'autovacuum_vacuum_insert_scale_factor=0.02',
      'autovacuum_vacuum_threshold=1000',
    ]) {
      expect(verify).toContain(`'${k}'`);
    }
    expect(verify).toMatch(/not \(v_key = any\(v_opts\)\) then\s+raise exception 'P1 failed/);
    expect(verify).toMatch(
      /'autovacuum_enabled=false' = any\(v_opts\) then\s+raise exception 'P2 failed/,
    );
  });

  it('no later migration raises venues back above 0.02 or turns autovacuum off', () => {
    const later = readdirSync(DIR).filter((f) => f.endsWith('.sql') && f.slice(0, 14) > VERSION);
    for (const f of later) {
      const body = strip(readFileSync(join(DIR, f), 'utf8'));
      const m = body.match(/alter\s+table\s+(?:public\.)?venues\s+set\s*\(([^)]*)\)/i);
      if (!m) continue;
      expect(m[1], f).not.toMatch(/autovacuum_enabled\s*=\s*(false|off)/i);
      const scale = m[1].match(/autovacuum_vacuum_scale_factor\s*=\s*([\d.]+)/i);
      if (scale) expect(Number(scale[1]), f).toBeLessThanOrEqual(0.02);
    }
  });
});
