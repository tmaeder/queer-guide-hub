import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = new URL('../typecheck-ratchet.mjs', import.meta.url);

test('cached typechecks retain diagnostics and notice both regressions and fixes', () => {
  const fixture = mkdtempSync(join(tmpdir(), 'qg-typecheck-'));
  const config = join(fixture, 'tsconfig.json');
  const source = join(fixture, 'entry.ts');
  writeFileSync(
    config,
    JSON.stringify({
      compilerOptions: {
        strict: true,
        noEmit: true,
        types: [],
        lib: ['ES2024'],
        skipLibCheck: true,
      },
      files: ['./entry.ts'],
    }),
  );
  const check = (...args) =>
    spawnSync(process.execPath, [fileURLToPath(script), ...args], {
      encoding: 'utf8',
      env: { ...process.env, TYPECHECK_PROJECT: config },
      timeout: 30_000,
    });
  const requireStatus = (result, status) => {
    assert.ifError(result.error);
    assert.equal(result.status, status, result.stdout + result.stderr);
  };
  try {
    writeFileSync(source, 'export const value: number = 1;\n');
    const cold = check('--incremental');
    requireStatus(cold, 0);
    assert.match(cold.stdout, /0 errors, none new/);

    writeFileSync(source, 'export const value: number = "wrong";\n');
    const regression = check('--incremental');
    requireStatus(regression, 1);
    assert.match(regression.stderr, /TS2322/);

    const unchangedError = check('--incremental');
    requireStatus(unchangedError, 1);
    assert.match(unchangedError.stderr, /TS2322/);

    const full = check();
    requireStatus(full, 1);
    assert.equal(unchangedError.stderr, full.stderr);

    writeFileSync(source, 'export const value: number = 2;\n');
    const fixed = check('--incremental');
    requireStatus(fixed, 0);
    assert.match(fixed.stdout, /0 errors, none new/);

    const invalid = check('--incremental', '--write');
    requireStatus(invalid, 1);
    assert.match(invalid.stderr, /Baseline updates require a full check/);
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});
