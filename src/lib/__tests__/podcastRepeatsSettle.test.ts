import { PGlite } from '@electric-sql/pglite';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const DIR = 'supabase/migrations';
const read = (suffix: string) =>
  readFileSync(
    join(
      DIR,
      readdirSync(DIR).find((f) => f.endsWith(suffix))!,
    ),
    'utf8',
  );

const id = (n: number) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const url = 'https://publisher.example/podcast/episode-one';
const text = 'This is the complete public publisher episode description.';
const raw = {
  source_id: id(1),
  url,
  title: 'Episode One',
  content: text,
  published_at: '2026-12-20T12:00:00Z',
  media_type: 'podcast',
  audio_url: 'https://publisher.example/audio/one.mp3',
  podcast_transcript_links: [],
};
const norm = {
  sourceId: url,
  name: raw.title,
  description: text,
  urls: [url],
  metadata: {
    source_id: id(1),
    url,
    media_type: 'podcast',
    audio_url: raw.audio_url,
    podcast_transcript_links: [],
    published_at: raw.published_at,
  },
};

it('stops reading a podcast episode after three identical finished captures', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema api_private;create role anon;create role authenticated;create role service_role;
 create table news_sources(id uuid primary key,feed_type text,source_type text,is_active bool,auto_paused bool,is_aggregator bool);
 create table ingestion_staging(id uuid primary key,source_name text,source_type text,target_table text,source_entity_id text,raw_data jsonb,normalized_data jsonb,disposition text,review_status text,reviewed_by uuid,reviewed_at timestamptz,target_record_id uuid,enriched_data jsonb,dedup_details jsonb,created_at timestamptz,ai_validation_status text);
 create table news_articles(id uuid primary key,source_id uuid,url text,title text,content text,excerpt text,image_url text,author text,published_at timestamptz,media_type text,audio_url text,duration_seconds integer,podcast_transcript_links jsonb,podcast_transcript_feed_links jsonb,duplicate_of_id uuid,archived_at timestamptz,seo_indexable bool,quality_status text,quality_decision jsonb,auto_publish_blocked_reasons text[],integrity_flags text[],sensitivity_flags jsonb,needs_attention bool,editorial_note text,podcast_transcript_pending bool,podcast_text_pending_since timestamptz,has_code_residue bool,canonical_url text);
 create table content_revisions(source_table text,source_id uuid,actor_kind text);
 create function api_private.review_news_machine_outcome(jsonb) returns text language sql stable as $$select 'review'$$;
 insert into news_sources values('${id(1)}','podcast','rss',true,false,false);`);
    await db.exec(read('_news_settled_rejections.sql'));
    await db.exec(read('_rss_podcast_exact_capture_replay.sql'));
    const migration = read('_podcast_repeats_settle_after_three_reads.sql');
    await db.exec(migration);
    await db.exec(migration);

    let n = 1;
    const capture = (disposition: string, r: object = raw, normalized: object = norm) =>
      db.query(
        `insert into ingestion_staging values($1,'rss-news','rss-news','news_articles',$2,$3,$4,$5,$6,null,null,null,'{}','{}',timestamptz '2026-12-20' + $7 * interval '1 hour','approved')`,
        [
          id(100 + ++n),
          url,
          r,
          normalized,
          disposition,
          disposition === 'pending'
            ? 'pending_review'
            : disposition === 'rejected'
              ? 'rejected'
              : 'approved',
          n,
        ],
      );
    const settled = async (r: object = raw, normalized: object = norm, sid = url) =>
      (
        await db.query('select * from public.rss_podcast_settled_captures($1)', [
          JSON.stringify([{ id: sid, raw: r, normalized }]),
        ])
      ).rows.length;

    await capture('inserted');
    await capture('updated');
    expect(await settled()).toBe(0);

    // the outcome does not matter, only that nothing changed
    await capture('rejected');
    expect(await settled()).toBe(1);

    // a changed episode is read again
    expect(await settled({ ...raw, content: text + ' New paragraph.' })).toBe(0);
    expect(await settled({ ...raw, image_url: 'https://publisher.example/new.jpg' })).toBe(0);
    for (const [key, value] of Object.entries({
      audio_url: 'https://publisher.example/audio/two.mp3',
      image_url: 'https://publisher.example/new.jpg',
      podcast_transcript_links: [{ url: 'https://publisher.example/transcript' }],
      published_at: '2026-12-21T12:00:00Z',
    })) {
      expect(
        await settled(
          { ...raw, [key]: value },
          { ...norm, metadata: { ...norm.metadata, [key]: value } },
        ),
      ).toBe(0);
    }

    // nothing is skipped while a capture is still being checked
    await capture('pending');
    expect(await settled()).toBe(0);
    await db.exec(`delete from ingestion_staging where disposition = 'pending'`);
    expect(await settled()).toBe(1);

    // Publisher-derived normalized content changing without a publisher raw
    // change can be a parser repair. The repeat arm must fail open.
    expect(await settled(raw, { ...norm, description: text + ' Repaired parser output.' })).toBe(0);
    expect(await settled(raw, { ...norm, name: 'Refined episode title' })).toBe(0);
    expect(
      await settled(raw, { ...norm, metadata: { ...norm.metadata, excerpt: 'New excerpt' } }),
    ).toBe(0);
    expect(
      await settled(raw, { ...norm, metadata: { ...norm.metadata, author: 'New author' } }),
    ).toBe(0);
    expect(await settled(raw, { ...norm, tags: ['derived-tag'] })).toBe(1);
    expect(await settled(raw, norm, url + '#different-id')).toBe(0);
    expect(await settled(raw, { ...norm, urls: [url, url + '/different'] })).toBe(0);

    // A terminal disposition alone is insufficient when review is open,
    // the source identity is untrustworthy, or an explicit hold remains.
    for (const [change, undo] of [
      [
        "update ingestion_staging set review_status='pending_review' where disposition='updated'",
        "update ingestion_staging set review_status='approved' where disposition='updated'",
      ],
      [
        `update ingestion_staging set enriched_data='{"manual_hold":true}' where disposition='updated'`,
        "update ingestion_staging set enriched_data='{}' where disposition='updated'",
      ],
      [
        `update ingestion_staging set enriched_data='{"manual_review_required":true}' where disposition='updated'`,
        "update ingestion_staging set enriched_data='{}' where disposition='updated'",
      ],
      [
        `update ingestion_staging set dedup_details='{"manual_hold":true}' where disposition='updated'`,
        "update ingestion_staging set dedup_details='{}' where disposition='updated'",
      ],
      [
        "update ingestion_staging set source_type='other-source' where disposition='updated'",
        "update ingestion_staging set source_type='rss-news' where disposition='updated'",
      ],
    ]) {
      await db.exec(change);
      expect(await settled()).toBe(0);
      await db.exec(undo);
      expect(await settled()).toBe(1);
    }

    // Changed publisher values and a literal reversion must not inherit a
    // previous version's three-capture threshold.
    const changed = { ...raw, title: 'Working title' };
    const changedNorm = { ...norm, name: changed.title };
    expect(await settled(changed, changedNorm)).toBe(0);
    await capture('updated', changed, changedNorm);
    expect(await settled(changed, changedNorm)).toBe(0);
    expect(await settled()).toBe(0);
    await capture('updated');
    await capture('updated');
    expect(await settled()).toBe(0);
    await capture('updated');
    expect(await settled()).toBe(1);
    const before = (await db.query('select * from ingestion_staging order by id')).rows;
    expect(await settled()).toBe(1);
    expect((await db.query('select * from ingestion_staging order by id')).rows).toEqual(before);
  } finally {
    await db.close();
  }
}, 30000);
