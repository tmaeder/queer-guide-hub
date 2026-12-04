import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const migration = readFileSync(
  resolve(
    process.cwd(),
    'supabase/migrations/99991796390244_distinct_podcast_episode_merge_guard.sql',
  ),
  'utf8',
);
const keep = '00000000-0000-0000-0000-000000000001';
const drop = '00000000-0000-0000-0000-000000000002';
let db: PGlite;

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(`
    create schema api_private;
    create table public.news_articles (
      id uuid primary key, title text, media_type text, url text,
      audio_url text, duplicate_of_id uuid
    );
    create table public.merge_side_effects (article_id uuid);
    create function public.attempt_merge(p_keep uuid, p_drop uuid) returns void
    language plpgsql as $$begin
      insert into public.merge_side_effects values (p_drop);
      update public.news_articles set duplicate_of_id=p_keep where id=p_drop;
    end;$$;
  `);
  await db.exec(migration);
});
afterAll(async () => {
  await db?.close();
});
beforeEach(async () => {
  await db.exec('truncate public.news_articles, public.merge_side_effects');
  await db.query(
    `insert into public.news_articles
    (id,title,media_type,url,audio_url) values
    ($1,'Same show title','podcast','https://publisher.test/episode/1','https://audio.test/1.mp3'),
    ($2,'Same show title','podcast','https://publisher.test/episode/2','https://audio.test/2.mp3')`,
    [keep, drop],
  );
});

const merge = () =>
  db.query('update public.news_articles set duplicate_of_id=$1 where id=$2', [keep, drop]);

describe('podcast episode merge guard', () => {
  it('rejects identical show titles with distinct episode URLs and audio files', async () => {
    await expect(merge()).rejects.toMatchObject({ code: '23514' });
    expect(
      (
        await db.query<{ duplicate_of_id: string | null }>(
          'select duplicate_of_id from public.news_articles where id=$1',
          [drop],
        )
      ).rows[0].duplicate_of_id,
    ).toBeNull();
  });

  it('also protects inserts carrying a duplicate pointer', async () => {
    await expect(
      db.query(
        `insert into public.news_articles
      (id,media_type,url,audio_url,duplicate_of_id)
      values ('00000000-0000-0000-0000-000000000003','podcast',
      'https://publisher.test/episode/3','https://audio.test/3.mp3',$1)`,
        [keep],
      ),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it.each([
    [
      'same episode with updated audio',
      'https://publisher.test/episode/1',
      'https://audio.test/revised.mp3',
    ],
    [
      'same audio on another episode URL',
      'https://other.test/reimport',
      'https://audio.test/1.mp3',
    ],
    [
      'rotating audio signatures',
      'https://other.test/reimport',
      'https://audio.test/1.mp3?token=new#play',
    ],
    [
      'episode slash and anchor variants',
      'https://publisher.test/episode/1/#listen',
      'https://audio.test/revised.mp3',
    ],
    ['missing audio evidence', 'https://publisher.test/episode/2', null],
    ['blank episode evidence', '  ', 'https://audio.test/2.mp3'],
  ])('allows %s', async (_label, url, audio) => {
    await db.query('update public.news_articles set url=$1,audio_url=$2 where id=$3', [
      url,
      audio,
      drop,
    ]);
    await merge();
    expect(
      (
        await db.query<{ duplicate_of_id: string | null }>(
          'select duplicate_of_id from public.news_articles where id=$1',
          [drop],
        )
      ).rows[0].duplicate_of_id,
    ).toBe(keep);
  });

  it('retains meaningful query parameters in publisher episode URLs', async () => {
    await db.query('update public.news_articles set url=$1 where id=$2', [
      'https://publisher.test/play?episode=1',
      keep,
    ]);
    await db.query('update public.news_articles set url=$1 where id=$2', [
      'https://publisher.test/play?episode=2',
      drop,
    ]);
    await expect(merge()).rejects.toMatchObject({ code: '23514' });
  });

  it.each([keep, drop])('leaves mixed-media merges on existing path (%s)', async (id) => {
    await db.query("update public.news_articles set media_type='article' where id=$1", [id]);
    await expect(merge()).resolves.toBeDefined();
  });

  it('allows unmerge and edits that retain an existing pointer', async () => {
    await db.query('update public.news_articles set audio_url=null where id=$1', [drop]);
    await merge();
    await db.query(
      'update public.news_articles set duplicate_of_id=duplicate_of_id,title=$1 where id=$2',
      ['Restored title', drop],
    );
    await db.query('update public.news_articles set duplicate_of_id=null where id=$1', [drop]);
    expect(
      (
        await db.query<{ duplicate_of_id: string | null }>(
          'select duplicate_of_id from public.news_articles where id=$1',
          [drop],
        )
      ).rows[0].duplicate_of_id,
    ).toBeNull();
  });

  it('rolls back earlier merge side effects when episode check rejects', async () => {
    await expect(
      db.query('select public.attempt_merge($1,$2)', [keep, drop]),
    ).rejects.toMatchObject({ code: '23514' });
    expect((await db.query('select * from public.merge_side_effects')).rows).toEqual([]);
    expect(
      (
        await db.query<{ duplicate_of_id: string | null }>(
          'select duplicate_of_id from public.news_articles where id=$1',
          [drop],
        )
      ).rows[0].duplicate_of_id,
    ).toBeNull();
  });
});
