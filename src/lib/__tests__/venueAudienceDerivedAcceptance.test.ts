import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

it('preserves the exact audience acceptance scope with actual taxonomy trigger semantics', () => {
  const migrationDir = resolve(process.cwd(), 'supabase/migrations');
  const migrations = readdirSync(migrationDir).filter(name => /^\d+_accept_exact_venue_audience_followup\.sql$/.test(name));
  expect(migrations).toHaveLength(1);
  const fixture = resolve(process.cwd(), 'src/lib/__tests__/fixtures/venueAudienceDerivedFixture.mjs');
  expect(existsSync(fixture)).toBe(true);
  const output = execFileSync(process.execPath, [fixture, resolve(migrationDir, migrations[0])], {
    timeout: 60_000, encoding: 'utf8', env: { ...process.env, TZ: 'UTC' }
  });
  expect(output).toContain('PASS isolated candidate RPC actual native taxonomy BEFORE/AFTER');
}, 70_000);
