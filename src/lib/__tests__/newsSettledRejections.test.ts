/** An unchanged feed item that was rejected is not stored again (migration *_news_settled_rejections). */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const DIR = join(process.cwd(), 'supabase', 'migrations');
const file = readdirSync(DIR).find((f) => f.endsWith('_news_settled_rejections.sql'))!;
const long =
  'A sentence that is long enough to be judged by a model, with more than eighty characters in it.';

describe('news_settled_rejections', () => {
  let db: PGlite;
  const stage = (sid: string, content: string, disposition = 'rejected', extra = '') =>
    db.query(
      `insert into ingestion_staging(source_name,source_entity_id,target_table,raw_data,disposition,ai_validation_status)
       values('rss-news',$1,'news_articles',jsonb_build_object('title','T','content',$2::text),$3,$4)`,
      [sid, content, disposition, extra || 'approved'],
    );
  const settled = async (sid: string, content: string) =>
    (
      await db.query(`select * from news_settled_rejections('rss-news',$1::jsonb)`, [
        JSON.stringify([{ id: sid, title: 'T', content, excerpt: null }]),
      ])
    ).rows.length === 1;

  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table ingestion_staging(source_name text, source_entity_id text, target_table text, raw_data jsonb,
        disposition text, ai_validation_status text, reviewed_by uuid);`);
    await db.exec(readFileSync(join(DIR, file), 'utf8'));
  }, 60_000);
  afterAll(() => db.close());

  it('stops a too-short item after one rejection, until its text changes', async () => {
    await stage('short', 'queer Britannica');
    expect(await settled('short', 'queer  Britannica ')).toBe(true);
    expect(await settled('short', long)).toBe(false);
  });

  it('stops after one validator rejection, after three model rejections', async () => {
    await stage('invalid', long, 'rejected', 'rejected');
    expect(await settled('invalid', long)).toBe(true);
    await stage('model', long);
    await stage('model', long);
    expect(await settled('model', long)).toBe(false);
    await stage('model', long);
    expect(await settled('model', long)).toBe(true);
  });

  it('ignores items that are new or not rejected', async () => {
    await stage('live', 'short', 'inserted');
    expect(await settled('live', 'short')).toBe(false);
    expect(await settled('unknown', 'short')).toBe(false);
  });

  it('is callable by the service role only', async () => {
    const r = await db.query<{ a: boolean; s: boolean }>(
      `select has_function_privilege('authenticated','news_settled_rejections(text,jsonb)','execute') a,
              has_function_privilege('service_role','news_settled_rejections(text,jsonb)','execute') s`,
    );
    expect(r.rows[0]).toEqual({ a: false, s: true });
  });
});
