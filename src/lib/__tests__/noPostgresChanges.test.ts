import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// postgres_changes keeps Supabase Realtime's wal2json poller decoding ALL WAL
// for as long as one client subscribes (~8% of DB time, 2026-12). Use
// database-sent Broadcast via src/lib/topicBroadcast.ts instead.
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' ? [] : files(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });
}

describe('realtime', () => {
  it('no source file subscribes to postgres_changes', () => {
    const scanned = files('src');
    expect(scanned.length).toBeGreaterThan(100);
    const offenders = scanned.filter((f) =>
      /\.on\(\s*['"`]postgres_changes['"`]/.test(readFileSync(f, 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});
