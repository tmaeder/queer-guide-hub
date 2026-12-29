import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

const MIGRATION = '99991798573950_knowdrugs_source_passages';
const raw = readFileSync(
  resolve(__dirname, `../../../supabase/migrations/${MIGRATION}.sql`),
  'utf8',
);

// Only substitute the deployment manifest with unrelated synthetic receipts and targets.
// The exact lock, preflight, UPDATE, trigger interaction and postcondition SQL stays intact.
async function fixture() {
  const db = await PGlite.create();
  await db.exec(`
create schema api_private;
create table public.unified_tags (
 id uuid primary key, short_description text, description text, long_description text,
 status text not null, source_required boolean not null, source_review_status text not null,
 seo_indexable boolean not null, human_reviewed boolean not null, knowledge_published_at timestamptz
);
create table public.tag_sources (
 id uuid primary key, tag_id uuid not null, source_type text, source_url text,
 claim_summary text, claim_passages text[], verified_at timestamptz, rejected_at timestamptz,
 review_note text, is_public boolean, official_title text, adopted_year smallint
);
create function api_private.missing_tag_passage(p_tag_id uuid, p_passages text[])
returns text language sql stable as $f$
 select p from public.unified_tags t, unnest(p_passages) p
 where t.id=p_tag_id and not exists (
   select 1 from unnest(array[t.short_description,t.description,t.long_description]) e
   where position(p in e)>0
 ) limit 1
$f$;
-- Exact production trigger function semantics. All fixture content is non-medical.
create function api_private.reset_changed_source_review()
returns trigger language plpgsql set search_path to '' as $f$
begin
  if (new.source_url, new.claim_summary, new.claim_passages, new.official_title, new.adopted_year)
       is distinct from (old.source_url, old.claim_summary, old.claim_passages, old.official_title, old.adopted_year)
     and new.verified_at is not distinct from old.verified_at
     and new.rejected_at is not distinct from old.rejected_at then
    new.verified_at := null;
    new.rejected_at := null;
    new.review_note := null;
  end if;
  return new;
end;
$f$;
create trigger tag_sources_reset_review before update on public.tag_sources
 for each row when (new.source_type like 'editorial%')
 execute function api_private.reset_changed_source_review();
insert into public.unified_tags
select ('11111111-1111-1111-1111-'||lpad(i::text,12,'0'))::uuid,
 'Synthetic heading '||i, 'Synthetic evidence sentence '||i, 'Synthetic unchanged body '||i,
 'active',true,'complete',true,true,null from generate_series(1,159) i;
insert into public.tag_sources
select ('22222222-2222-2222-2222-'||lpad(i::text,12,'0'))::uuid,
 ('11111111-1111-1111-1111-'||lpad((((i-1)%159)+1)::text,12,'0'))::uuid,
 case when i<=159 then 'editorial:knowdrugs-2026-12-25' else 'editorial:medical' end,
 'https://example.invalid/source/'||i,'Initial source summary '||i,
 case when i<=159 then '{}'::text[] else array['Original quote '||i,'Second original quote '||i] end,
 null,null,null,false,'Synthetic source '||i,2025
from generate_series(1,404) i;
`);
  const receipts = await db.query<{ hashes: Record<string, string> }>(
    'select jsonb_object_agg(id::text,md5(to_jsonb(s)::text)) hashes from public.tag_sources s',
  );
  const targets = await db.query<{ hashes: Record<string, string> }>(
    `select jsonb_object_agg(t.id::text,md5(jsonb_build_array(t.short_description,t.description,t.long_description,t.status,t.source_required,t.source_review_status,t.seo_indexable,t.human_reviewed,t.knowledge_published_at)::text)) hashes from public.unified_tags t`,
  );
  const mapping = `insert into _map (source_id,tag_id,h,passages,old_quote)
select s.id,t.id,md5(coalesce(t.short_description,'') || '|' || coalesce(t.description,'') || '|' || coalesce(t.long_description,'')),
 array[t.description],s.claim_passages[1]
from public.tag_sources s join public.unified_tags t on s.tag_id=t.id;`;
  const mapStart = raw.indexOf(
    'insert into _map (source_id, tag_id, h, passages, old_quote) values',
  );
  const mapEnd = raw.indexOf('-- Mechanical snapshot only:', mapStart);
  expect(mapStart).toBeGreaterThan(0);
  expect(mapEnd).toBeGreaterThan(mapStart);
  const candidate = (raw.slice(0, mapStart) + mapping + '\n\n' + raw.slice(mapEnd))
    .replace(
      /\$receipts\$[\s\S]*?\$receipts\$/,
      `$receipts$${JSON.stringify(receipts.rows[0].hashes)}$receipts$`,
    )
    .replace(
      /\$targets\$[\s\S]*?\$targets\$/,
      `$targets$${JSON.stringify(targets.rows[0].hashes)}$targets$`,
    );
  // Freeze the proposed mappings before drift, just like the literal deployed map.
  const mapRows = await db.query<{ s: string; t: string; h: string; p: string; q: string | null }>(`
select s.id::text s,t.id::text t,md5(coalesce(t.short_description,'') || '|' || coalesce(t.description,'') || '|' || coalesce(t.long_description,'')) h,
 t.description p,s.claim_passages[1] q from public.tag_sources s join public.unified_tags t on s.tag_id=t.id order by s.id
`);
  const quote = (x: string) => "'" + x.replaceAll("'", "''") + "'";
  const literals = mapRows.rows
    .map(
      (x) =>
        `(${quote(x.s)},${quote(x.t)},${quote(x.h)},array[${quote(x.p)}]::text[],${x.q === null ? 'null' : quote(x.q)})`,
    )
    .join(',\n');
  const sql = candidate.replace(
    mapping,
    `insert into _map (source_id,tag_id,h,passages,old_quote) values ${literals};`,
  );
  return { db, sql };
}
const firstSource = "'22222222-2222-2222-2222-000000000001'";
const firstTag = "'11111111-1111-1111-1111-000000000001'";
async function snapshot(db: PGlite) {
  return (
    await db.query<{
      sources: unknown;
      targets: unknown;
    }>(`select (select jsonb_agg(to_jsonb(s) order by s.id) from public.tag_sources s) sources,
 (select jsonb_agg(to_jsonb(t) order by t.id) from public.unified_tags t) targets`)
  ).rows;
}

describe(MIGRATION + ' exact mechanical guard', () => {
  it('preserves every old quote and receipt metadata; confirms nothing and changes no target state', async () => {
    const { db, sql } = await fixture();
    try {
      const before = await snapshot(db);
      await db.exec(sql);
      const after = await snapshot(db);
      expect(after[0].targets).toEqual(before[0].targets);
      const oldRows = before[0].sources as Array<Record<string, unknown>>;
      const newRows = after[0].sources as Array<Record<string, unknown>>;
      expect(newRows).toHaveLength(404);
      let total = 0;
      for (let i = 0; i < oldRows.length; i++) {
        const {
          claim_summary: oldSummary,
          claim_passages: oldPassages,
          ...oldMetadata
        } = oldRows[i];
        const {
          claim_summary: newSummary,
          claim_passages: newPassages,
          ...newMetadata
        } = newRows[i];
        expect(newMetadata).toEqual(oldMetadata);
        expect(newSummary).toContain(oldSummary);
        expect(newPassages).toHaveLength(1);
        for (const p of oldPassages as string[]) {
          expect(newSummary).toContain(p);
          total++;
        }
      }
      expect(total).toBe(490);
      expect(
        (
          await db.query<{ n: number }>(
            `select count(*)::int n from public.tag_sources s where api_private.missing_tag_passage(s.tag_id,s.claim_passages) is not null`,
          )
        ).rows[0].n,
      ).toBe(0);
    } finally {
      await db.close();
    }
  }, 30000);
  it('is a no-op on a database that holds none of the entries or sources (fresh CI/local)', async () => {
    const { db, sql } = await fixture();
    try {
      await db.exec('delete from public.tag_sources; delete from public.unified_tags;');
      await db.exec(sql);
      expect(await snapshot(db)).toEqual([{ sources: null, targets: null }]);
    } finally {
      await db.close();
    }
  }, 30000);
  it('still fails closed when only the sources are gone and the entries remain', async () => {
    const { db, sql } = await fixture();
    try {
      await db.exec('delete from public.tag_sources;');
      await expect(db.exec(sql)).rejects.toThrow(
        /Stale, missing or changed source\/target snapshot/,
      );
      await db.exec('rollback');
    } finally {
      await db.close();
    }
  }, 30000);
  it('rolls back if a database trigger unexpectedly changes receipt metadata', async () => {
    const { db, sql } = await fixture();
    try {
      await db.exec(`
create function api_private.unexpected_metadata_change() returns trigger language plpgsql as $f$
begin new.official_title := 'Unexpected metadata change'; return new; end; $f$;
create trigger zzz_unexpected_metadata_change before update on public.tag_sources
for each row execute function api_private.unexpected_metadata_change();
`);
      const before = await snapshot(db);
      await expect(db.exec(sql)).rejects.toThrow(/P3 failed/);
      await db.exec('rollback');
      expect(await snapshot(db)).toEqual(before);
    } finally {
      await db.close();
    }
  }, 30000);
  for (const [label, change] of [
    [
      'changed URL',
      `update public.tag_sources set source_url='https://example.invalid/changed' where id=${firstSource}`,
    ],
    [
      'changed source type',
      `update public.tag_sources set source_type='editorial:other' where id=${firstSource}`,
    ],
    [
      'changed review note',
      `update public.tag_sources set review_note='New review note' where id=${firstSource}`,
    ],
    ['verified receipt', `update public.tag_sources set verified_at=now() where id=${firstSource}`],
    ['rejected receipt', `update public.tag_sources set rejected_at=now() where id=${firstSource}`],
    [
      'newly public receipt',
      `update public.tag_sources set is_public=true where id=${firstSource}`,
    ],
    [
      'changed historical receipt',
      `update public.tag_sources set claim_passages=array['Different prior quote'] where id=${firstSource}`,
    ],
    ['deleted receipt', `delete from public.tag_sources where id=${firstSource}`],
    [
      'changed target text',
      `update public.unified_tags set description='Edited text' where id=${firstTag}`,
    ],
    [
      'changed target indexing',
      `update public.unified_tags set seo_indexable=false where id=${firstTag}`,
    ],
    [
      'changed target review marker',
      `update public.unified_tags set source_review_status='pending' where id=${firstTag}`,
    ],
    ['deleted target', `delete from public.unified_tags where id=${firstTag}`],
  ]) {
    it(
      'fails closed on ' + label,
      async () => {
        const { db, sql } = await fixture();
        try {
          await db.exec(change);
          const before = await snapshot(db);
          await expect(db.exec(sql)).rejects.toThrow(
            /Stale, missing or changed source\/target snapshot/,
          );
          await db.exec('rollback');
          expect(await snapshot(db)).toEqual(before);
        } finally {
          await db.close();
        }
      },
      30000,
    );
  }
});
