import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

// Runs the migration on the real inbox check, so both ways of confirming a
// source stay one implementation.
const read = (name: string) =>
  readFileSync(resolve(__dirname, `../../../supabase/migrations/${name}.sql`), 'utf8');
const sql = read('99991798398407_tag_editorial_source_editor');
const inbox = read('99991798394379_tag_review_actor_and_source_check');
const reviewTagSources = inbox.slice(
  inbox.indexOf('create or replace function api_private.review_tag_sources'),
  inbox.indexOf('revoke all on function api_private.review_tag_sources'),
);

const TAG = '00000000-0000-4000-8000-000000000001';
const OLD = '00000000-0000-4000-8000-000000000002';
const LAW = '00000000-0000-4000-8000-000000000003';
const SENTENCE = 'Evidence for benefits in humans is limited & mixed.';

let db: PGlite;
const source = {
  source_type: 'editorial:medical',
  source_url: 'https://pubmed.example/1',
  claim_summary: 'No change in heart rate.',
  claim_passages: [SENTENCE],
  official_title: 'A trial',
  adopted_year: '2016',
};
const save = async (patch: object = {}, id: string | null = null) =>
  (
    await db.query<{ id: string }>('select public.save_tag_source($1, $2, $3) id', [
      TAG,
      id,
      JSON.stringify({ ...source, ...patch }),
    ])
  ).rows[0].id;
const review = (id: string, status: string, note: string | null = null) =>
  db.query('select public.review_tag_source($1, $2, $3)', [id, status, note]);
const row = async (id: string) =>
  (await db.query<Record<string, unknown>>('select * from public.tag_sources where id = $1', [id]))
    .rows[0];
const publicUrls = async () =>
  (
    await db.query<{ source_url: string }>(
      'select source_url from api_private.get_tag_reference_links($1)',
      [TAG],
    )
  ).rows.map((r) => r.source_url);

beforeEach(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema api_private; create schema auth;
    grant usage on schema api_private to authenticated;
    create type public.app_role as enum ('admin', 'moderator', 'editor');
    create function auth.uid() returns uuid language sql as
      $$select nullif(current_setting('test.uid', true), '')::uuid$$;
    create function api_private.has_any_role_jwt(public.app_role[]) returns boolean language sql as
      $$select coalesce(current_setting('test.staff', true), '') = 'yes'$$;
    create table public.unified_tags (id uuid primary key, status text, short_description text,
      description text, long_description text, source_review_status text, source_reviewed_at timestamptz,
      source_review_note text);
    create table public.tag_sources (id uuid primary key default gen_random_uuid(), tag_id uuid,
      source_type text, source_url text, claim_summary text, official_title text, adopted_year smallint,
      verified_at timestamptz, is_public boolean not null default false);
    create function api_private.get_tag_reference_links(p_tag_id uuid) returns table (source_type text, source_url text)
      language sql stable as $$ select s.source_type, s.source_url from public.tag_sources s
   where s.tag_id = p_tag_id
     and s.source_url is not null $$;
    insert into public.unified_tags values ('${TAG}', 'active', 'Tea alkaloid', 'Found in tea.',
      '<p>First line.</p><p>Evidence for <b>benefits</b> in humans is limited &amp; mixed.</p>', 'complete');
    insert into public.tag_sources (id, tag_id, source_type, source_url, claim_summary, is_public) values
      ('${OLD}', '${TAG}', 'editorial:import', 'https://weak.example/x', 'Fact check for the whole entry', false),
      ('${LAW}', '${TAG}', 'statute', 'https://law.example/x', null, true);
    ${reviewTagSources}
    ${sql}
    set test.uid = '00000000-0000-4000-8000-00000000000a'; set test.staff = 'yes';
  `);
});

describe('editorial source editor', () => {
  it('replaces a questionable source with a checked study', async () => {
    const id = await save();
    expect(await row(id)).toMatchObject({ verified_at: null, claim_passages: [SENTENCE] });
    await review(OLD, 'rejected', 'Not a primary source');
    expect(await publicUrls()).toEqual(['https://law.example/x', source.source_url]);
    await review(id, 'verified');
    expect((await row(id)).verified_at).not.toBeNull();
    const log = await db.query('select action, actor from public.tag_source_log order by id');
    expect(log.rows.map((r) => (r as { action: string }).action)).toEqual([
      'create',
      'rejected',
      'verified',
    ]);
  });

  it('ties a source to a passage of the saved entry', async () => {
    await expect(save({ claim_passages: [] })).rejects.toThrow('Select the passages');
    await expect(save({ claim_passages: ['Cures everything.'] })).rejects.toThrow(
      'not in the saved',
    );
    await expect(review(OLD, 'verified')).rejects.toThrow('Assign the source to passages');
    const id = await save();
    await db.exec(`update public.unified_tags set long_description = '<p>Rewritten.</p>'`);
    await expect(review(id, 'verified')).rejects.toThrow('Assign the source to passages');
  });

  it('refuses unusable input and a second copy of an address', async () => {
    await expect(save({ source_url: 'javascript:alert(1)' })).rejects.toThrow('full web address');
    await expect(save({ claim_summary: ' ' })).rejects.toThrow('State what the source says');
    await expect(save({ source_type: 'statute' })).rejects.toThrow('Unknown source type');
    await expect(save({ source_url: 'https://weak.example/x' })).rejects.toThrow(
      'already a source',
    );
  });

  it('clears the check when the source changes, not when it is saved unchanged', async () => {
    const id = await save();
    await review(id, 'verified');
    await save({}, id);
    expect((await row(id)).verified_at).not.toBeNull();
    await save({ source_url: 'https://pubmed.example/2' }, id);
    expect((await row(id)).verified_at).toBeNull();
  });

  it('needs a reason to reject, and a rejected source cannot be confirmed in the inbox', async () => {
    await expect(review(OLD, 'rejected')).rejects.toThrow('Say why');
    await review(OLD, 'rejected', 'Weak');
    await expect(
      db.query('select api_private.review_tag_sources($1, $2, null)', [TAG, [OLD]]),
    ).rejects.toThrow('cannot support');
    await review(OLD, 'pending');
    expect(await publicUrls()).toContain('https://weak.example/x');
  });

  it('leaves legal citations alone', async () => {
    await expect(save({}, LAW)).rejects.toThrow('Only editorial');
    await expect(review(LAW, 'rejected', 'x')).rejects.toThrow('Only editorial');
    await expect(db.query('select public.delete_tag_source($1)', [LAW])).rejects.toThrow('exists');
  });

  it('is closed to accounts without a staff role', async () => {
    await db.exec(`set test.staff = 'no'`);
    await expect(save()).rejects.toThrow('staff account');
    await expect(review(OLD, 'rejected', 'x')).rejects.toThrow('staff account');
    await expect(db.query('select public.delete_tag_source($1)', [OLD])).rejects.toThrow('staff');
  });
});
