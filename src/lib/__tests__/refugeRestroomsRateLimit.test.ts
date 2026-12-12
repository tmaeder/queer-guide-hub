/**
 * Guards the per-IP rate limit on `get-refuge-restrooms`.
 *
 * The function runs with verify_jwt = false and is a public relay to the free
 * Refuge Restrooms API. Without a limit, an anonymous script could send
 * unlimited requests through our egress to that API.
 *
 * Assertions run over COMMENT-STRIPPED source, because the header comment
 * names checkIpRateLimit while explaining it.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const RAW = readFileSync(
  resolve(__dirname, '../../../supabase/functions/get-refuge-restrooms/index.ts'),
  'utf8',
);
const SRC = RAW.replace(/\/\*[\s\S]*?\*\//g, ' ')
  .split('\n')
  .map((l) => l.replace(/(^|[^:])\/\/.*$/, '$1'))
  .join('\n');

describe('get-refuge-restrooms rate limit', () => {
  it('positive control: the header comment really names the limiter', () => {
    expect(RAW).toMatch(/\/\/[^\n]*checkIpRateLimit/);
  });

  it('imports and calls checkIpRateLimit under its own key', () => {
    expect(SRC).toMatch(
      /import\s*\{\s*checkIpRateLimit\s*\}\s*from\s*'\.\.\/_shared\/ip-rate-limit\.ts'/,
    );
    expect(SRC).toMatch(/await checkIpRateLimit\(\s*req,\s*'get-refuge-restrooms',/);
  });

  it('answers 429 when the limit is hit', () => {
    const gate = SRC.search(/if\s*\(\s*!\s*\(\s*await checkIpRateLimit\(/);
    expect(gate).toBeGreaterThan(-1);
    const branch = SRC.slice(gate, SRC.indexOf('try {', gate));
    expect(branch).toMatch(/return new Response\(/);
    expect(branch).toMatch(/status:\s*429/);
  });

  it('checks the limit after OPTIONS and before the upstream fetch', () => {
    const options = SRC.indexOf("req.method === 'OPTIONS'");
    const gate = SRC.search(/await checkIpRateLimit\(/);
    const upstream = SRC.indexOf('await fetch(');
    expect(options).toBeGreaterThan(-1);
    expect(upstream).toBeGreaterThan(-1);
    expect(gate).toBeGreaterThan(options);
    expect(upstream).toBeGreaterThan(gate);
  });

  it('uses a positive, bounded limit', () => {
    const max = Number(SRC.match(/const RATE_LIMIT_MAX = (\d+)/)?.[1]);
    const win = Number(SRC.match(/const RATE_LIMIT_WINDOW_SECONDS = (\d+)/)?.[1]);
    expect(max).toBeGreaterThan(0);
    expect(win).toBeGreaterThan(0);
    // No more than 2 requests per second on average per IP.
    expect(max / win).toBeLessThanOrEqual(2);
  });
});
