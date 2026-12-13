// Guards check-pipeline-health.mjs against one failed read ending the run.
//
// On the 2026-12-13 06:03 nightly an HTTP 500 on admin_automation_runs threw
// out of the top level, so every later section never ran and the log showed
// 3 ✗ where the previous run had 33. This runs the ACTUAL script against a
// stubbed fetch that answers that read with 500 and checks that the failure is
// reported as a failed check, the read is retried once, and the script still
// reaches its final summary.
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const HEALTH_SCRIPT = join(process.cwd(), 'scripts/check-pipeline-health.mjs');

function run(): { out: string; err: string; calls: number } {
  const dir = mkdtempSync(join(tmpdir(), 'phrf-'));
  const stub = join(dir, 'stub.mjs');
  const countFile = join(dir, 'count.txt');
  writeFileSync(
    stub,
    `import { writeFileSync } from 'node:fs';
let calls = 0;
process.on('exit', () => writeFileSync(${JSON.stringify(countFile)}, String(calls)));
const ok = (b) => new Response(JSON.stringify(b), { status: 200, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (u) => {
  const s = String(u);
  if (s.includes('admin_automation_runs?automation_id=in.')) { calls++; return new Response('{"message":"canceling statement due to statement timeout"}', { status: 500 }); }
  if (s.includes('admin_automations?enabled=is.false&select=id,slug')) {
    return ok([{ id: '00000000-0000-0000-0000-000000000001', slug: 'x', consecutive_failures: 0, last_run_status: 'success', description: '' }]);
  }
  if (s.includes('/rpc/')) return ok({});
  return ok([]);
};`,
  );
  let out: string;
  let err = '';
  try {
    out = execFileSync(process.execPath, ['--import', stub, HEALTH_SCRIPT], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...process.env,
        SUPABASE_URL: 'https://stub',
        SUPABASE_SERVICE_ROLE_KEY: 'stub',
        PIPELINE_HEALTH_RETRY_MS: '0',
      },
    });
  } catch (e: unknown) {
    // Other sections fail against empty stubs, so exit 1 is expected.
    out = String((e as { stdout?: string }).stdout ?? '');
    err = String((e as { stderr?: string }).stderr ?? '');
  }
  return { out, err, calls: Number(readFileSync(countFile, 'utf8')) };
}

describe('check-pipeline-health survives a failed read', () => {
  const r = run();

  it('reports the failed read as a failed check', () => {
    expect(r.out).toMatch(
      /✗ auto-pause history of disabled automations: .*HTTP 500 — measured nothing/,
    );
  });

  it('retries a 5xx once before giving up', () => {
    expect(r.calls).toBe(2);
  });

  it('keeps going to the end of the script', () => {
    expect(r.out).toContain('every section above ran');
    expect(r.err).not.toMatch(/\n\s+at get \(/);
  });
});
