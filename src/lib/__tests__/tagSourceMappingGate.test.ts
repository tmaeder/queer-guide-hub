import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const actorMigration = read('supabase/migrations/99991798394379_tag_review_actor_and_source_check.sql');
const sourceMigration = read('supabase/migrations/99991798398407_tag_editorial_source_editor.sql');
const patch = read('supabase/migrations/99991798462000_require_current_tag_source_mappings.sql');

it('runs the common verification RPC with current, stale, missing and rejected source evidence', async () => {
  const db = new PGlite();
  const tag = '11111111-1111-4111-8111-111111111111';
  const savedSentence = 'A saved entry sentence.';
  const ids = Array.from({ length: 8 }, (_, i) => `22222222-2222-4222-8222-22222222222${i}`);
  try {
    await db.exec(`
      create schema auth;
      create schema api_private;
      create type public.app_role as enum ('admin','moderator','editor');
      create function auth.uid() returns uuid language sql stable as
        'select case when current_setting(''app.test_staff'', true) = ''yes'' then ''33333333-3333-4333-8333-333333333333''::uuid end';
      create function api_private.has_any_role_jwt(public.app_role[]) returns boolean
        language sql stable as 'select auth.uid() is not null';
      create table public.unified_tags (
        id uuid primary key, status text, short_description text, description text,
        long_description text, source_review_status text, source_reviewed_at timestamptz, source_review_note text
      );
      create table public.tag_sources (
        id uuid primary key, tag_id uuid, source_type text, is_public boolean,
        source_url text, claim_summary text, claim_passages text[],
        rejected_at timestamptz, verified_at timestamptz
      );
    `);
    const rpcStart = actorMigration.indexOf('create or replace function api_private.review_tag_sources');
    const rpcEnd = actorMigration.indexOf('revoke all on function api_private.review_tag_sources', rpcStart);
    // Apply the exact rejection change installed by the source editor migration.
    const baseRpc = actorMigration.slice(rpcStart, rpcEnd).replace(
      "and nullif(btrim(s.claim_summary), '') is not null));",
      "and nullif(btrim(s.claim_summary), '') is not null\n           and s.rejected_at is null));",
    );
    const helpersStart = sourceMigration.indexOf('create or replace function api_private.tag_text_key');
    const helpersEnd = sourceMigration.indexOf('create or replace function api_private.assert_source_editor', helpersStart);
    await db.exec(sourceMigration.slice(helpersStart, helpersEnd));
    await db.exec(baseRpc);
    await db.exec(patch);
    await db.exec(patch);
    await db.query("insert into unified_tags values ($1,'active',null,null,$2,'pending',null,null)", [tag, '<p>' + savedSentence + '</p>']);
    const fixtures = [
      { kind: 'editorial:medical', public: false, mappings: null },
      { kind: 'editorial:medical', public: false, mappings: [] },
      { kind: 'editorial:medical', public: false, mappings: ['External source excerpt.'] },
      { kind: 'editorial:medical', public: true, mappings: [] },
      { kind: 'editorial:medical', public: false, mappings: [''] },
      { kind: 'statute', public: true, mappings: [], rejected: '2026-12-28' },
      { kind: 'editorial:medical', public: false, mappings: [savedSentence] },
      { kind: 'statute', public: true, mappings: null },
    ];
    for (let i = 0; i < fixtures.length; i++) {
      const f = fixtures[i];
      await db.query(
        "insert into tag_sources values ($1,$2,$3,$4,'https://example.test/source','A claim',$5,$6,null)",
        [ids[i], tag, f.kind, f.public, f.mappings, f.rejected ?? null],
      );
    }
    const check = (sources: string[]) => db.query(
      'select api_private.review_tag_sources($1,$2::uuid[])',
      [tag,sources],
    );
    await expect(check([ids[6]])).rejects.toThrow('signed-in staff account');
    await db.exec("select set_config('app.test_staff','yes',false)");
    for (const id of ids.slice(0, 6)) {
      // A mixed selection must not partially stamp the valid source either.
      await expect(check([id, ids[6]])).rejects.toThrow('These sources cannot support the entry');
      expect((await db.query('select count(*)::int as n from tag_sources where verified_at is not null')).rows)
        .toEqual([{n: 0}]);
      expect((await db.query('select source_reviewed_at from unified_tags')).rows)
        .toEqual([{source_reviewed_at: null}]);
    }
    await check([ids[6], ids[7]]);
    expect((await db.query('select count(*)::int as n from tag_sources where verified_at is not null')).rows)
      .toEqual([{n: 2}]);
    expect((await db.query('select source_review_status from unified_tags')).rows)
      .toEqual([{source_review_status: 'complete'}]);
  } finally {
    await db.close();
  }
}, 30_000);
