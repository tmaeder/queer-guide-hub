/**
 * The DB has to know which tables are versioned — the trigger reads its own
 * configuration from `content_versioned_tables`, the revert RPC refuses any
 * table absent from it, and the sentinel fails when a registered table has no
 * trigger. Every `src/config/contentTypes` entry must be covered. The database
 * also journals backend-only records whose editors are not registered yet;
 * those extra entries do not remove revision coverage from an editor.
 *
 * Read all registry seeds, including incremental additions. Scoped collections
 * use their canonical editor's history and never register a duplicate table.
 */

import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contentTypeRegistry, internalContentTypeRegistry } from '@/config/contentTypes';

const MIGRATIONS = join(process.cwd(), 'supabase/migrations');

/** Registry seeds accumulate; later migrations may add a single physical type. */
function seedMigrations(): { file: string; sql: string }[] {
  return readdirSync(MIGRATIONS)
    .filter((file) => file.endsWith('.sql'))
    .sort()
    .map((file) => ({ file, sql: readFileSync(join(MIGRATIONS, file), 'utf8') }))
    .filter(({ sql }) =>
      /INSERT INTO public\.content_versioned_tables\s*\(registry_key, table_name\)/i.test(sql),
    );
}

/** `('registry_key', 'table_name'),` pairs from the VALUES list. */
function seededPairs(sql: string): Map<string, string> {
  const start = sql.search(
    /INSERT INTO public\.content_versioned_tables\s*\(registry_key, table_name\)/i,
  );
  expect(start).toBeGreaterThan(-1);
  const end = sql.indexOf('ON CONFLICT', start);
  expect(end).toBeGreaterThan(start);
  const block = sql.slice(start, end);

  const pairs = new Map<string, string>();
  for (const m of block.matchAll(/\(\s*'([^']+)'\s*,\s*'([^']+)'\s*\)/g)) {
    pairs.set(m[1], m[2]);
  }
  return pairs;
}

describe('content_versioned_tables covers the content type registry', () => {
  const seeds = seedMigrations();
  const file = seeds.map((seed) => seed.file).join(', ');
  const seeded = new Map(seeds.flatMap(({ sql }) => [...seededPairs(sql)]));

  it('found a real seed block', () => {
    expect(seeded.size, `no pairs parsed out of ${file}`).toBeGreaterThan(20);
  });

  it('versions registered content and internal location details', () => {
    const inRegistry = Object.values({
      ...contentTypeRegistry,
      ...internalContentTypeRegistry,
    })
      .map((config) => config.editorContentType ?? config.id)
      .sort();
    const inDb = [...seeded.keys()].sort();
    expect(
      inDb,
      `drift between src/config/contentTypes and ${file}. ` +
        `A registry key missing here is a content type whose edits are never recorded.`,
    ).toEqual(expect.arrayContaining(inRegistry));
  });

  it('maps each key to the table the registry says it writes', () => {
    // The registry key is not always the table name — `feedback` writes
    // `community_submissions`. Getting this wrong registers a table nothing
    // edits and leaves the real one unversioned.
    for (const [key, config] of Object.entries({
      ...contentTypeRegistry,
      ...internalContentTypeRegistry,
    })) {
      const revisionKey = config.editorContentType ?? key;
      expect(seeded.get(revisionKey), `${key} has no canonical history in ${file}`).toBe(
        config.tableName,
      );
    }
  });

  it('arms nothing — every row ships disabled', () => {
    // Turning 26 triggers on in one migration skips the measured, table-by-table
    // rollout the disk budget depends on.
    for (const { sql } of seeds) {
      const statements = sql.split(/^DO \$verify\$/m)[0];
      expect(statements).not.toMatch(/enabled\s*\)\s*VALUES/i);
      expect(statements).not.toMatch(/SET\s+enabled\s*=\s*true/i);
    }
  });
});
