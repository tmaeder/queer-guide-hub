import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * CodeQL js/stack-trace-exposure (alert 1127) found a caught exception's own message
 * reaching the HTTP response from the two newest `source-*` functions.
 *
 * `jsonResponse` in `_shared/supabase-client.ts` sanitises status 500 ONLY and
 * deliberately passes 502-504 through ("the handler's own words"), so a 503 carrying
 * `error.message` is not covered by it. The fix keeps the full message on the lease,
 * the run row and the cycle summary — the operator's only diagnostic — and sends a
 * snake_case code over HTTP.
 *
 * Assertions run over COMMENT-STRIPPED source: both files now explain the old shape
 * in prose, so an unstripped search would match the comment while the statement was gone.
 */
const root = join(__dirname, '../../..');
const strip = (s: string) =>
  s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1');

const weekly = strip(readFileSync(join(root, 'supabase/functions/source-gayout/weekly.ts'), 'utf8'));
const outxout = strip(readFileSync(join(root, 'supabase/functions/source-outxout/index.ts'), 'utf8'));

describe('source-* failure bodies carry a code, not the exception message', () => {
  it('gayout weekly returns a code on its 503 and still records the message server-side', () => {
    // positive control: the slice under test exists at all
    expect(weekly).toContain('} catch (error) {');
    expect(weekly).toContain("error instanceof Error ? error.message : 'GayOut run failed'");

    // the HTTP body is a code
    expect(weekly).toContain("error: 'gayout_weekly_source_failed'");
    // ...and the raw message no longer reaches the response builder
    expect(weekly).not.toMatch(/jsonResponse\(\{\s*success:\s*false,\s*error:\s*message/);

    // the operator diagnostics keep the full text
    expect(weekly).toContain("console.error('gayout weekly source failed:', message)");
    expect(weekly).toContain("finish(q, 'retry', message, 300)");
    expect(weekly).toContain('p_error: message');
  });

  it('outxout returns a code on its 500 and still records the message server-side', () => {
    expect(outxout).toContain('} catch (error) {');
    expect(outxout).toContain('errorResponse("outxout_source_failed", 500, req)');
    expect(outxout).not.toMatch(/errorResponse\(\s*String\(error\)/);

    // run row + retry RPC keep the full text
    expect(outxout).toContain('last_error: String(error).slice(0, 1000)');
    expect(outxout).toContain('p_error: String(error).slice(0, 1000)');
  });

  it('both codes match the shape jsonResponse accepts as a handler-chosen code', () => {
    const codeRe = /^[a-z][a-z0-9_]{0,63}$/;
    expect('gayout_weekly_source_failed').toMatch(codeRe);
    expect('outxout_source_failed').toMatch(codeRe);
  });
});
