/**
 * The community_submissions feedback triggers on the job runtime
 * (99991797099397), run against PGlite on top of the runtime (99991797004762)
 * with the production trigger definitions on a stub table.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const ROOT = resolve(__dirname, '../../..');
const STUBS = resolve(__dirname, 'fixtures/jobRuntimeStubs.sql');
const RUNTIME = resolve(ROOT, 'supabase/migrations/99991797004762_job_runtime.sql');
const MIGRATION = resolve(
  ROOT,
  'supabase/migrations/99991797099397_job_runtime_feedback_triggers.sql',
);

let db: PGlite;
type Row = Record<string, unknown>;
const jobsLike = async (prefix: string) =>
  (
    await db.query(
      `select * from public.runtime_jobs where dedupe_key like $1 || '%' order by id`,
      [prefix],
    )
  ).rows as Row[];

const F1 = '11111111-1111-1111-1111-111111111111';
const A1 = '22222222-2222-2222-2222-222222222222';
const S1 = '33333333-3333-3333-3333-333333333333';
const STORY = '99999999-9999-9999-9999-999999999999';

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(readFileSync(STUBS, 'utf8'));
  await db.exec(readFileSync(RUNTIME, 'utf8'));
  await db.exec(`
    create table public.community_submissions (id uuid primary key, content_type text,
      data jsonb default '{}', embedding real[]);
    create table public.story_calls (submission_id uuid);
    -- auto_story_for_submission files the row into a story; here every
    -- feedback row joins STORY except one whose title is 'lonely'.
    create function public.auto_story_for_submission(p_id uuid) returns uuid language plpgsql as $$
    begin
      insert into public.story_calls values (p_id);
      if (select data->>'title' from public.community_submissions where id = p_id) = 'lonely' then
        return null;
      end if;
      return '${STORY}'::uuid;
    end $$;
    create function public.notify_feedback_autotriage() returns trigger language plpgsql as $$ begin return new; end $$;
    create function public.notify_feedback_embed() returns trigger language plpgsql as $$ begin return new; end $$;
    create function public.tg_auto_story_on_insert() returns trigger language plpgsql as $$ begin return new; end $$;
    CREATE TRIGGER trg_auto_story_on_insert AFTER INSERT ON public.community_submissions
      FOR EACH ROW EXECUTE FUNCTION tg_auto_story_on_insert();
    CREATE TRIGGER trg_notify_feedback_autotriage AFTER INSERT ON public.community_submissions
      FOR EACH ROW EXECUTE FUNCTION notify_feedback_autotriage();
    CREATE TRIGGER trg_notify_feedback_embed AFTER INSERT OR UPDATE OF data ON public.community_submissions
      FOR EACH ROW EXECUTE FUNCTION notify_feedback_embed();
  `);
  const sql = readFileSync(MIGRATION, 'utf8');
  await db.exec(sql);
  await db.exec(sql); // idempotent
});

afterAll(async () => {
  await db?.close();
});

describe('feedback triggers on the job runtime', () => {
  it('queues triage, embed and story narration for new feedback', async () => {
    await db.query(
      `insert into public.community_submissions (id, content_type, data) values ($1, 'feedback', '{"title":"Map broken"}')`,
      [F1],
    );
    const triage = await jobsLike(`feedback_triage:${F1}`);
    expect(triage).toHaveLength(1);
    expect(triage[0].payload).toEqual({
      function: 'feedback-autotriage',
      body: { submission_ids: [F1] },
      timeout_ms: 120000,
    });
    expect(triage[0].max_attempts).toBe(1);

    const embed = await jobsLike(`feedback_embed:${F1}:`);
    expect(embed).toHaveLength(1);
    expect((embed[0].payload as Row).function).toBe('feedback-embed');
    expect((embed[0].payload as Row).body).toEqual({ submission_ids: [F1] });
    expect(embed[0].max_attempts).toBe(3);

    const story = await jobsLike(`story_narrate:${STORY}:${F1}`);
    expect(story).toHaveLength(1);
    expect(story[0].payload).toEqual({
      function: 'story-narrate',
      body: { story_id: STORY },
      timeout_ms: 90000,
    });
    expect(story[0].max_attempts).toBe(1);
  });

  it('does not narrate api errors or feedback that joins no story', async () => {
    await db.query(
      `insert into public.community_submissions (id, content_type, data) values ($1, 'api_error', '{"message":"500"}')`,
      [A1],
    );
    await db.query(
      `insert into public.community_submissions (id, content_type, data) values ($1, 'feedback', '{"title":"lonely"}')`,
      [S1],
    );
    expect(await jobsLike(`feedback_triage:${A1}`)).toHaveLength(1);
    expect(await jobsLike(`feedback_embed:${A1}:`)).toHaveLength(1);
    expect(await jobsLike(`story_narrate:${STORY}:${A1}`)).toHaveLength(0);
    expect(await jobsLike(`story_narrate:${STORY}:${S1}`)).toHaveLength(0);
    // auto_story_for_submission still runs for feedback, and only for feedback.
    const calls = (await db.query(`select submission_id from public.story_calls`)).rows;
    expect(calls.map((r) => (r as Row).submission_id).sort()).toEqual([F1, S1].sort());
  });

  it('ignores other content types entirely', async () => {
    await db.query(
      `insert into public.community_submissions (id, content_type) values (gen_random_uuid(), 'venue')`,
    );
    const n = (await db.query(`select count(*)::int n from public.runtime_jobs`)).rows[0] as Row;
    expect(n.n).toBe(7); // 3 for F1, 2 for A1, 2 for S1
  });

  it('skips a recurrence that changes data but not the embedded text', async () => {
    await db.query(`update public.runtime_jobs set status = 'succeeded', finished_at = now()`);
    await db.query(`update public.community_submissions set embedding = '{1,2}' where id = $1`, [
      A1,
    ]);
    await db.query(
      `update public.community_submissions set data = data || '{"occurrence_count":7}' where id = $1`,
      [A1],
    );
    expect(await jobsLike(`feedback_embed:${A1}:`)).toHaveLength(1);
  });

  it('re-embeds when the embedded text changes', async () => {
    await db.query(
      `update public.community_submissions set data = data || '{"message":"502"}' where id = $1`,
      [A1],
    );
    expect(await jobsLike(`feedback_embed:${A1}:`)).toHaveLength(2);
  });

  it('queues a text edit made while an earlier embed job is still open', async () => {
    // A1's re-embed job from the previous test is still queued.
    await db.query(
      `update public.community_submissions set data = data || '{"message":"503"}' where id = $1`,
      [A1],
    );
    expect(await jobsLike(`feedback_embed:${A1}:`)).toHaveLength(3);
  });

  it('keeps retrying a row with no embedding, but collapses repeats while a job is open', async () => {
    // F1 still has no embedding: an update with unchanged text queues again
    // (its first job finished), and a second one while that is open does not.
    await db.query(`update public.community_submissions set data = data where id = $1`, [F1]);
    await db.query(`update public.community_submissions set data = data where id = $1`, [F1]);
    expect(await jobsLike(`feedback_embed:${F1}:`)).toHaveLength(2);
  });

  it('builds the same text feedback-embed embeds, dropping empty and non-string fields', async () => {
    const r = (
      await db.query(
        `select public.feedback_embed_text('{"title":"T","description":"","message":5,"service":"svc","function_name":"fn","url":"x"}') t`,
      )
    ).rows[0] as Row;
    expect(r.t).toBe('T\nsvc\nfn');
  });

  it('no trigger function posts through pg_net', async () => {
    for (const fn of [
      'notify_feedback_autotriage',
      'notify_feedback_embed',
      'tg_auto_story_on_insert',
    ]) {
      const r = (
        await db.query(`select pg_get_functiondef(('public.' || $1 || '()')::regprocedure) d`, [fn])
      ).rows[0] as Row;
      expect(r.d).not.toMatch(/net\.http_post/);
    }
  });

  it('rejects an unknown kind and a story without a story id', async () => {
    await expect(
      db.query(`select public.job_enqueue_feedback('bogus', gen_random_uuid())`),
    ).rejects.toThrow(/bad kind/);
    await expect(
      db.query(`select public.job_enqueue_feedback('story', gen_random_uuid())`),
    ).rejects.toThrow(/story id/);
  });
});
