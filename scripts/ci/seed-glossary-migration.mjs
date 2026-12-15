import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertLocalDatabase } from './snapshot-fixtures.mjs';

const literal = (value) => "'" + String(value).replaceAll("'", "''") + "'";

export function glossaryCaptureSeedSql(databaseUrl, migration) {
  assertLocalDatabase(databaseUrl);
  const captures = [...migration.matchAll(/\$vocabulary\$([\s\S]*?)\$vocabulary\$/g)];
  if (captures.length !== 1) throw new Error('Expected one vocabulary capture');
  const rows = JSON.parse(captures[0][1]);
  if (!Array.isArray(rows)) throw new Error('Invalid vocabulary capture');
  const identities = rows
    .filter((row) => row.expected_id != null)
    .map((row) => {
      if (
        !/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(row.expected_id) ||
        typeof row.slug !== 'string' ||
        !/^[a-z0-9][a-z0-9-]*$/.test(row.slug)
      ) {
        throw new Error('Invalid captured glossary identity');
      }
      if (row.name != null && (typeof row.name !== 'string' || !row.name.trim() || row.name.length > 200)) {
        throw new Error('Invalid captured glossary name');
      }
      return { id: row.expected_id, slug: row.slug, name: row.name ?? 'CI synthetic glossary ' + row.slug };
    });
  // Only fill absent identities with vocabulary labels. Existing records stay
  // intact for the native guard; no captured prose or review state is seeded.
  return `begin;
set local session_replication_role='replica';
insert into public.unified_tags(id,name,slug,publication_role,seo_indexable)
select n.id,n.name,n.slug,'utility',false
from jsonb_to_recordset(${literal(JSON.stringify(identities))}::jsonb) n(id uuid,slug text,name text)
where not exists(select 1 from public.unified_tags t where t.id=n.id or t.slug=n.slug);
commit;`;
}

export function snapshotSequenceResetSql(databaseUrl) {
  assertLocalDatabase(databaseUrl);
  // COPY restores explicit IDs without advancing owned serial/identity counters.
  return `do $sequences$
declare counter record; boundary bigint;
begin
 for counter in
  select s.seqrelid,s.seqstart,s.seqincrement,n.nspname,t.relname,a.attname
  from pg_sequence s join pg_depend d on d.objid=s.seqrelid
   and d.classid='pg_class'::regclass and d.refclassid='pg_class'::regclass
   and d.deptype in ('a','i')
  join pg_class t on t.oid=d.refobjid
  join pg_namespace n on n.oid=t.relnamespace
  join pg_attribute a on a.attrelid=t.oid and a.attnum=d.refobjsubid
  where n.nspname='public' and t.relkind in ('r','p')
 loop
  execute format('select %s(%I) from %I.%I',
   case when counter.seqincrement>0 then 'max' else 'min' end,
   counter.attname,counter.nspname,counter.relname) into boundary;
  perform pg_catalog.setval(counter.seqrelid,coalesce(boundary,counter.seqstart),boundary is not null);
 end loop;
end $sequences$;`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const sql =
    process.argv[2] === 'reset-sequences'
      ? snapshotSequenceResetSql(process.env.DB_URL)
      : glossaryCaptureSeedSql(process.env.DB_URL, readFileSync(process.argv[2], 'utf8'));
  process.stdout.write(sql + '\n');
}
