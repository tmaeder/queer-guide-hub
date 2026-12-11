/**
 * Guards the auth posture of `refresh-watched-urls`.
 *
 * config.toml sets `verify_jwt = false` so pg_cron can reach it without a user
 * JWT, so the platform checks nothing and the handler must gate itself. Until
 * 2026-12-11 it did not: an anonymous POST loaded up to 50 due `watched_urls`
 * rows, crawled each URL, called `analyze-flyer` with the service-role bearer +
 * X-Internal-Secret (skipping per-user auth and rate limits), and auto-imported
 * the results. Crawling users' watch lists and spending LLM budget on demand.
 *
 * Assertions run over COMMENT-STRIPPED source: the function's own header names
 * `requireInternalOrAdmin` while explaining the gate, so a raw `toContain`
 * would pass with the executable call deleted.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = (p: string) => resolve(__dirname, '../../../', p);

function stripTs(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .split('\n')
    .map((l) => l.replace(/\/\/.*$/, ''))
    .join('\n');
}

const FN_RAW = readFileSync(root('supabase/functions/refresh-watched-urls/index.ts'), 'utf8');
const FN = stripTs(FN_RAW);
const TOML = readFileSync(root('supabase/config.toml'), 'utf8');

/** The handler body only, from `Deno.serve(` to the end of the file. */
const HANDLER = (() => {
  const i = FN.indexOf('Deno.serve(');
  if (i === -1) throw new Error('Deno.serve( not found');
  return FN.slice(i);
})();

describe('refresh-watched-urls auth gate', () => {
  it('positive control: the header really does quote the gate name', () => {
    // If this fails, comment stripping is guarding nothing.
    expect(FN_RAW).toMatch(/\*[^\n]*requireInternalOrAdmin/);
    expect(FN_RAW.length).toBeGreaterThan(FN.length);
  });

  it('imports requireInternalOrAdmin from the shared client', () => {
    expect(FN).toMatch(
      /import\s*\{[^}]*\brequireInternalOrAdmin\b[^}]*\}\s*from\s*'\.\.\/_shared\/supabase-client\.ts'/,
    );
  });

  it('awaits the gate and returns its Response', () => {
    expect(HANDLER).toMatch(
      /const\s+(\w+)\s*=\s*await\s+requireInternalOrAdmin\(\s*req\s*,\s*\w+\s*\)/,
    );
    const name = HANDLER.match(/const\s+(\w+)\s*=\s*await\s+requireInternalOrAdmin\(/)![1];
    // The Response branch must actually return, or the gate is decorative.
    expect(HANDLER).toMatch(
      new RegExp(`if\\s*\\(\\s*${name}\\s+instanceof\\s+Response\\s*\\)\\s*return\\s+${name}\\b`),
    );
  });

  it('gates after OPTIONS and before any read, crawl or LLM call', () => {
    const gate = HANDLER.search(/await\s+requireInternalOrAdmin\(/);
    const options = HANDLER.indexOf("req.method === 'OPTIONS'");
    expect(options).toBeGreaterThanOrEqual(0);
    expect(gate).toBeGreaterThan(options);

    // Every expensive or data-revealing step must sit after the gate. Each
    // anchor is asserted present first, so a renamed call cannot make the
    // ordering check pass vacuously.
    for (const anchor of [
      ".from('watched_urls')",
      'extractContent(',
      'importNewItems(',
      'INTERNAL_INVOKE_SECRET',
      'SUPABASE_SERVICE_ROLE_KEY',
    ]) {
      const at = HANDLER.indexOf(anchor);
      expect(at, `${anchor} not found in handler`).toBeGreaterThan(-1);
      expect(at, `${anchor} runs before the auth gate`).toBeGreaterThan(gate);
    }
  });

  it('stays verify_jwt = false, which is what makes the self-gate necessary', () => {
    // The cron posts X-Internal-Secret with no JWT; a true here would 401 it.
    expect(TOML).toMatch(/\[functions\.refresh-watched-urls\]\s*\nverify_jwt\s*=\s*false/);
  });
});
