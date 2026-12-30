import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { expect, it } from 'vitest';

it('checks exact city boundary receipt schema, trusted renewal, roles, drift and producer in disposable PGlite', () => {
  const output = execFileSync(
    process.execPath,
    [join(process.cwd(), 'src/lib/__tests__/fixtures/city-boundary-renewal-sql.mjs')],
    { encoding: 'utf8', timeout: 60_000 },
  );
  expect(output).toContain('PASS 69');
}, 65_000);

it('checks default-JWT scheduler uses only existing nonprivileged gateway provisioning and no HTTP on malformed or elevated tokens', () => {
  const output = execFileSync(
    process.execPath,
    [join(process.cwd(), 'src/lib/__tests__/fixtures/city-boundary-renewal-schedule.mjs')],
    { encoding: 'utf8', timeout: 60_000 },
  );
  expect(output).toContain('PASS 12');
}, 65_000);
