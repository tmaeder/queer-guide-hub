import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const read = (file: string) => readFileSync(resolve(process.cwd(), 'supabase/migrations', file), 'utf8');
const migration = read('99991798462950_draft_bls_claim_mappings.sql');
const sourceEditor = read('99991798398407_tag_editorial_source_editor.sql');

it('maps exact draft sources only, preserves original evidence and leaves every tag and review flag unchanged', async () => {
  const db = new PGlite();
  const records = [{"tag_id":"75470d64-f266-46c1-9f99-443503ecffdb","slug":"2m2b","tag_hash":"94f28e68c9e41fc6d2d89c1c25071698","source_id":"f7f79bac-a3e3-4c12-9ebf-5b525fcd7b4e","source_hash":"d8128e9367bec428ccadf454ad03b228","mode":"match"},{"tag_id":"45c532dd-bfe4-4e13-a19c-0a8c21a7ecbf","slug":"3-ho-pce","tag_hash":"a1a7113ae0fe1c592ff8eed81fab1a6a","source_id":"29bd90af-ea63-40ce-8560-77489a3c8729","source_hash":"09110a6af856182dc5e4b20541a1b1bd","mode":"stale-tag"},{"tag_id":"9907f9b4-73cd-42c9-a235-1284d7fe205a","slug":"3-ho-pcp","tag_hash":"748818346926f87c70686c3c4d466812","source_id":"f7fbdf2a-18c6-47c7-a85f-540bb687a860","source_hash":"5dc0640bbab5450e4e70d4b9efaa5429","mode":"changed-source"},{"tag_id":"e8a678c3-71dd-440f-8211-22a176bef7f0","slug":"3-meo-pce","tag_hash":"32505159fa67d1e8052fde10232b77bf","source_id":"a7d447d0-e4a7-409a-b343-be4f4072aa38","source_hash":"db66409ce79279fc50bae58caa93e392","mode":"rejected"},{"tag_id":"57271b8b-f903-4f8a-b94d-eef549b413e8","slug":"3-meo-pcmo","tag_hash":"0b4841e698522ada2ac4378f879c1918","source_id":"56525848-cfcb-4c8c-8c53-bd551291709d","source_hash":"7df61098dbe7bcb1485fdb748cf58e21","mode":"audit"},{"tag_id":"c12d936b-a3b5-406e-9e4f-170de8d76464","slug":"4-meo-pcp","tag_hash":"afe5fb95fc6ad7efdfad1ead4fcdfad1","source_id":"377f899c-e2e2-4436-a797-56a9142c39fa","source_hash":"347ead0faafdf726f3bad003cebc2f1c","mode":"other-verified"},{"tag_id":"0fc73b76-8f71-47b1-a6a3-6375f63ae74a","slug":"am-694","tag_hash":"e7818fdd3598f79397a56036db553b77","source_id":"cca3279b-4dd7-4fb7-907e-b35b712eca50","source_hash":"d28b4d543a4f6e72ffc190c30ae2168c","mode":"reviewed-tag"},{"tag_id":"7f98eada-bb9a-4d77-9782-d0ec90c92548","slug":"apica","tag_hash":"4184878298226ba69868af5542c26d8c","source_id":"feb7bccf-446b-4dbb-8c99-27a6f7149945","source_hash":"5435b339c107b67f59f842c74023af7a","mode":"public"}];
  const bls = 'https://www.resus.org.uk/professional-library/2025-resuscitation-guidelines/adult-basic-life-support-guidelines';
  const sourceExcerpt = 'Imported evidence excerpt.';
  const sentences = [
    'If they are unresponsive and not breathing normally (including gasping), start CPR and use an AED if available.',
    'Follow the emergency dispatcher’s instructions.',
  ];
  try {
    await db.exec(`
      create schema api_private;
      create table public.unified_tags (
        id uuid primary key, slug text, status text default 'active',
        short_description text, description text, long_description text,
        seo_indexable boolean default true, human_reviewed boolean default true,
        source_review_status text default 'complete', source_reviewed_at timestamptz
      );
      create table public.tag_sources (
        id uuid primary key, tag_id uuid, source_type text, source_url text,
        claim_summary text, claim_passages text[], official_title text,
        adopted_year smallint, is_public boolean default false, fetched_at timestamptz default now(),
        verified_at timestamptz, rejected_at timestamptz, review_note text
      );
      create table public.tag_source_log (
        id bigint generated always as identity primary key, source_id uuid, tag_id uuid,
        action text, before_data jsonb, after_data jsonb, actor uuid, note text
      );
    `);
    const resetStart = sourceEditor.indexOf('create or replace function api_private.reset_changed_source_review');
    const resetEnd = sourceEditor.indexOf('-- Entry text without markup', resetStart);
    // Use the existing trigger and the exact persisted-text helper.
    const helpersStart = sourceEditor.indexOf('create or replace function api_private.tag_text_key');
    const helpersEnd = sourceEditor.indexOf('create or replace function api_private.assert_source_editor', helpersStart);
    await db.exec(sourceEditor.slice(resetStart, resetEnd));
    await db.exec(sourceEditor.slice(helpersStart, helpersEnd));

    let patched = migration;
    for (const r of records) {
      await db.query(
        "insert into unified_tags(id,slug,short_description,description,long_description,source_reviewed_at) values ($1,$2,'short','description',$3,$4)",
        [r.tag_id,r.slug,'<p>'+sentences.join(' ')+'</p>',r.mode === 'reviewed-tag' ? '2026-12-28' : null],
      );
      await db.query(
        "insert into tag_sources(id,tag_id,source_type,source_url,claim_summary,claim_passages,is_public,rejected_at) values ($1,$2,'editorial:medical',$3,'Existing summary',$4,$5,$6)",
        [r.source_id,r.tag_id,bls,[sourceExcerpt],r.mode === 'public',r.mode === 'rejected' ? '2026-12-28' : null],
      );
      const tags = await db.query<{ h: string }>(
        "select md5(coalesce(short_description,'')||'|'||coalesce(description,'')||'|'||coalesce(long_description,'')) as h from unified_tags where id=$1", [r.tag_id],
      );
      const sources = await db.query<{ h: string }>('select md5(to_jsonb(s)::text) as h from tag_sources s where id=$1',[r.source_id]);
      // Only replace captured hashes to use synthetic surrounding text;
      // real IDs, SQL logic, source URL, and mapped sentences remain intact.
      patched = patched.replace(r.tag_hash, tags.rows[0].h).replace(r.source_hash, sources.rows[0].h);
      if (r.mode === 'stale-tag')
        await db.query("update unified_tags set description='A different saved entry' where id=$1",[r.tag_id]);
      if (r.mode === 'changed-source')
        await db.query("update tag_sources set claim_summary='Human edited summary' where id=$1",[r.source_id]);
      if (r.mode === 'audit')
        await db.query("insert into tag_source_log(source_id,tag_id,action,note) values($1,$2,'pending','A person reopened this receipt')",[r.source_id,r.tag_id]);
      if (r.mode === 'other-verified')
        await db.query("insert into tag_sources(id,tag_id,source_type,source_url,verified_at) values ('99999999-9999-4999-8999-999999999999',$1,'editorial','https://example.test/other',now())",[r.tag_id]);
    }
    const tagsBefore = (await db.query('select * from unified_tags order by id')).rows;
    const sourcesBefore = (await db.query<Record<string, unknown>>('select * from tag_sources order by id')).rows;
    await db.exec(patched);
    expect((await db.query('select * from unified_tags order by id')).rows).toEqual(tagsBefore);
    const sourcesAfter = (await db.query<Record<string, unknown>>('select * from tag_sources order by id')).rows;
    for (const old of sourcesBefore) {
      const after = sourcesAfter.find(s => s.id === old.id);
      if (old.id === records[0].source_id) {
        expect(after).toEqual({ ...old, claim_passages: sentences });
      } else {
        expect(after).toEqual(old);
      }
    }
    const logs = (await db.query<Record<string, unknown>>("select * from tag_source_log where action='update'")).rows;
    expect(logs).toHaveLength(1);
    expect(logs[0].source_id).toBe(records[0].source_id);
    expect(logs[0].actor).toBeNull();
    expect(logs[0].before_data).toMatchObject({ claim_passages: [sourceExcerpt], source_url: bls, verified_at: null, is_public: false });
    expect(logs[0].after_data).toMatchObject({ claim_passages: sentences, source_url: bls, verified_at: null, is_public: false });
    await db.exec(patched);
    expect((await db.query('select * from tag_sources order by id')).rows).toEqual(sourcesAfter);
    expect((await db.query("select * from tag_source_log where action='update'")).rows).toEqual(logs);
  } finally {
    await db.close();
  }
}, 30_000);
