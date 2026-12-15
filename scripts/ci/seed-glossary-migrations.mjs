import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertLocalDatabase } from './snapshot-fixtures.mjs';

export function glossaryMigrationSeedSql(databaseUrl, migrations) {
  assertLocalDatabase(databaseUrl);
  const tags = new Map();
  for (const migration of migrations) {
    const vocabulary = migration.match(/\$vocabulary\$([\s\S]*?)\$vocabulary\$/)?.[1];
    if (!vocabulary) throw new Error('Glossary migration has no vocabulary payload');
    for (const row of JSON.parse(vocabulary)) {
      if (!row.expected_id) continue;
      const previous = tags.get(row.slug);
      if (previous && previous.id !== row.expected_id) throw new Error(`Conflicting canonical IDs for ${row.slug}`);
      tags.set(row.slug, { id: row.expected_id, name: row.name, slug: row.slug, adult: Boolean(row.adult) });
    }
  }
  const payload = JSON.stringify([...tags.values()]).replaceAll("'", "''");
  return `begin;
set local session_replication_role='replica';
insert into public.unified_tags(id,name,slug,status,deprecated_at,human_reviewed,publication_role,seo_indexable,is_adult,is_sensitive)
select n.id,n.name,n.slug,'deprecated',now(),false,'utility',false,n.adult,n.adult
from jsonb_to_recordset('${payload}'::jsonb) as n(id uuid,name text,slug text,adult boolean)
where not exists(select 1 from public.unified_tags t where t.slug=n.slug or t.id=n.id)
on conflict(slug) do nothing;
commit;`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const directory = process.argv[2] || '/tmp/migrations';
  const applied = new Set(readFileSync('snapshot/versions.txt', 'utf8').trim().split('\n'));
  const migrations = readdirSync(directory)
    .filter((name) => /^\d{14}_kinktionary_explainers_\d+\.sql$/.test(name) && !applied.has(name.slice(0, 14)))
    .sort()
    .map((name) => readFileSync(join(directory, name), 'utf8'));
  process.stdout.write(glossaryMigrationSeedSql(process.env.DB_URL, migrations) + '\n');
}
