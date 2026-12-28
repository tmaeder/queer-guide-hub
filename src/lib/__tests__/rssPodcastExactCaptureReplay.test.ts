import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
const id = (n: number) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');
const legacy = readFileSync(
  'supabase/migrations/99991798383306_news_settled_rejections.sql',
  'utf8',
);
const migration = readFileSync(
  'supabase/migrations/99991798490000_rss_podcast_exact_capture_replay.sql',
  'utf8',
);
const url = 'https://publisher.example/podcast/episode-one';
const published = '2026-12-20T12:00:00Z';
const description = 'This is the complete public publisher episode description.';
const raw = {
  source_id: id(1),
  source_name: 'Publisher',
  url,
  title: 'Episode One',
  content: description,
  excerpt: 'Episode summary',
  author: 'Host Name',
  original_author: 'Host Name',
  published_at: published,
  media_type: 'podcast',
  audio_url: 'https://publisher.example/audio/one.mp3',
  image_url: 'https://publisher.example/image.jpg',
  duration_seconds: 120,
  podcast_transcript_links: [{ url: 'https://publisher.example/transcript', type: 'text/plain' }],
};
const norm = {
  sourceId: url,
  name: raw.title,
  description,
  urls: [url],
  tags: ['tag'],
  metadata: {
    source_id: id(1),
    url,
    media_type: 'podcast',
    audio_url: raw.audio_url,
    image_url: raw.image_url,
    duration_seconds: 120,
    podcast_transcript_links: raw.podcast_transcript_links,
    published_at: published,
    author: raw.author,
    excerpt: raw.excerpt,
  },
};
it('only skips a complete exact RSS podcast capture with terminal proof and safe canonical, or exact explicit rejection without catalogue', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema api_private;create role anon;create role authenticated;create role service_role;
 create table news_sources(id uuid primary key,feed_type text,source_type text,is_active bool,auto_paused bool,is_aggregator bool);
 create table ingestion_staging(id uuid primary key,source_name text,source_type text,target_table text,source_entity_id text,raw_data jsonb,normalized_data jsonb,disposition text,review_status text,reviewed_by uuid,reviewed_at timestamptz,target_record_id uuid,enriched_data jsonb,dedup_details jsonb,created_at timestamptz,ai_validation_status text);
 create table news_articles(id uuid primary key,source_id uuid,url text,title text,content text,excerpt text,image_url text,author text,published_at timestamptz,media_type text,audio_url text,duration_seconds integer,podcast_transcript_links jsonb,podcast_transcript_feed_links jsonb,duplicate_of_id uuid,archived_at timestamptz,seo_indexable bool,quality_status text,quality_decision jsonb,auto_publish_blocked_reasons text[],integrity_flags text[],sensitivity_flags jsonb,needs_attention bool,editorial_note text,podcast_transcript_pending bool,podcast_text_pending_since timestamptz,has_code_residue bool,canonical_url text);
 create table content_revisions(source_table text,source_id uuid,actor_kind text);
 create function api_private.review_news_machine_outcome(jsonb) returns text language sql stable as $$select case when $1#>>'{quality_decision,shouldPublish}'='true' then 'publish' else 'review' end$$;
 insert into news_sources values('${id(1)}','podcast','rss',true,false,false);
 `);
    await db.exec(legacy);
    await db.exec(migration);
    await db.exec(migration);
    await db.query(
      "insert into ingestion_staging values($1,'rss-news','rss-news','news_articles',$2,$3,$4,'committed','approved',null,null,$5,'{}','{}',now(),'approved')",
      [id(2), url, raw, { ...norm, tags: ['downstream'] }, id(3)],
    );
    await db.query(
      `insert into news_articles values($1,$2,$3,$4,$5,$6,$7,$8,$9,'podcast',$10,$11,$12,$12,null,null,true,'passed','{"shouldPublish":true,"needsManualReview":false,"isRelevant":true,"isSatire":false,"isAdvertorial":false}','{}','{}','{}',false,null,false,null,false,null)`,
      [
        id(3),
        id(1),
        url,
        raw.title,
        '<p>' + description + '</p>',
        raw.excerpt,
        raw.image_url,
        raw.author,
        published,
        raw.audio_url,
        120,
        JSON.stringify(raw.podcast_transcript_links),
      ],
    );
    const check = async (r: object = raw, n: object = norm) =>
      (
        await db.query('select * from public.rss_podcast_settled_captures($1)', [
          JSON.stringify([{ id: url, raw: r, normalized: n }]),
        ])
      ).rows;
    const yes = [{ source_entity_id: url, source_id: id(1) }];
    expect(await check()).toEqual(yes);
    for (const d of ['inserted', 'updated', 'committed']) {
      await db.query('update ingestion_staging set disposition=$1', [d]);
      expect(await check()).toEqual(yes);
    }
    expect(await check(raw, { ...norm, tags: ['another-derived-tag'] })).toEqual(yes);
    for (const [field, value] of Object.entries({
      title: 'New title',
      content: description + ' New paragraph',
      published_at: '2026-12-21T12:00:00Z',
      audio_url: 'https://publisher.example/audio/two.mp3',
      duration_seconds: 121,
      image_url: 'https://publisher.example/image2.jpg',
      podcast_transcript_links: [],
      original_author: 'Different Host',
      content_scope: 'rights-change',
      source_id: id(10),
      source_name: 'Other Publisher',
    })) {
      expect(await check({ ...raw, [field]: value })).toEqual([]);
    }
    // A newer capture, even if an earlier terminal receipt matched, takes precedence.
    await db.query(
      "insert into ingestion_staging select $1,source_name,source_type,target_table,source_entity_id,raw_data||'{\"image_url\":\"https://publisher.example/changed.jpg\"}',normalized_data,'pending','pending_review',null,null,null,enriched_data,dedup_details,now()+interval '1 day',ai_validation_status from ingestion_staging where id=$2",
      [id(4), id(2)],
    );
    expect(await check()).toEqual([]);
    await db.query('delete from ingestion_staging where id=$1', [id(4)]);
    const changedRaw = { ...raw, image_url: 'https://publisher.example/changed.jpg' };
    const changedNorm = {
      ...norm,
      metadata: { ...norm.metadata, image_url: changedRaw.image_url },
    };
    await db.query(
      "insert into ingestion_staging select $1,source_name,source_type,target_table,source_entity_id,$2,$3,'updated','auto',null,null,target_record_id,enriched_data,dedup_details,now()+interval '1 day',ai_validation_status from ingestion_staging where id=$4",
      [id(4), changedRaw, changedNorm, id(2)],
    );
    await db.query('update news_articles set image_url=$1', [changedRaw.image_url]);
    expect(await check()).toEqual([]);
    expect(await check(changedRaw, changedNorm)).toEqual(yes);
    await db.query('delete from ingestion_staging where id=$1', [id(4)]);
    await db.query('update news_articles set image_url=$1', [raw.image_url]);
    // Current catalogue conditions and source eligibility are never waived.
    for (const [change, undo] of [
      ['update news_articles set archived_at=now()', 'update news_articles set archived_at=null'],
      [
        "update news_articles set quality_status='review'",
        "update news_articles set quality_status='passed'",
      ],
      [
        "update news_articles set auto_publish_blocked_reasons=array['manual_review_requested']",
        "update news_articles set auto_publish_blocked_reasons='{}'",
      ],
      [
        "update news_articles set integrity_flags=array['rights_review']",
        "update news_articles set integrity_flags='{}'",
      ],
      [
        'update news_articles set sensitivity_flags=\'{"sensitive":true}\'',
        "update news_articles set sensitivity_flags='{}'",
      ],
      [
        'update news_articles set needs_attention=true',
        'update news_articles set needs_attention=false',
      ],
      [
        'update news_articles set podcast_transcript_pending=true',
        'update news_articles set podcast_transcript_pending=false',
      ],
      [
        "update news_articles set content='Manually changed text'",
        "update news_articles set content='<p>" + description + "</p>'",
      ],
      [
        "update news_articles set editorial_note='Manual hold'",
        'update news_articles set editorial_note=null',
      ],
      ['update news_sources set is_active=false', 'update news_sources set is_active=true'],
      [
        'update ingestion_staging set enriched_data=\'{"manual_hold":true}\'',
        "update ingestion_staging set enriched_data='{}'",
      ],
    ]) {
      await db.exec(change);
      expect(await check()).toEqual([]);
      await db.exec(undo);
    }
    await db.query(
      'insert into news_articles select $1,source_id,url,title,content,excerpt,image_url,author,published_at,media_type,audio_url,duration_seconds,podcast_transcript_links,podcast_transcript_feed_links,duplicate_of_id,archived_at,seo_indexable,quality_status,quality_decision,auto_publish_blocked_reasons,integrity_flags,sensitivity_flags,needs_attention,editorial_note,podcast_transcript_pending,podcast_text_pending_since,has_code_residue,canonical_url from news_articles',
      [id(5)],
    );
    expect(await check()).toEqual([]);
    await db.query('delete from news_articles where id=$1', [id(5)]);
    const before = (await db.query('select raw_data,normalized_data from ingestion_staging')).rows;
    expect(await check()).toEqual(yes);
    expect((await db.query('select raw_data,normalized_data from ingestion_staging')).rows).toEqual(
      before,
    );
    // Explicit human rejection is durable for the same complete capture, even
    // when the editor intentionally rejected a nonexistent catalogue episode.
    await db.query(
      "update ingestion_staging set disposition='rejected',review_status='rejected',reviewed_by=$1,reviewed_at=now()",
      [id(9)],
    );
    await db.exec('delete from news_articles');
    expect(await check()).toEqual(yes);
    expect(
      await check({ ...raw, audio_url: 'https://publisher.example/audio/changed.mp3' }),
    ).toEqual([]);
    await db.exec('update ingestion_staging set reviewed_by=null');
    expect(await check()).toEqual([]);
    // Old callers cannot use a rejected podcast as text-only replay proof.
    const legacyItems = [{ id: url, title: raw.title, content: raw.content, excerpt: raw.excerpt }];
    expect(
      (
        await db.query("select * from public.news_settled_rejections('rss-news',$1)", [
          JSON.stringify(legacyItems),
        ])
      ).rows,
    ).toEqual([]);
    await db.exec(
      'update ingestion_staging set raw_data=raw_data||\'{"media_type":"article"}\', ai_validation_status=\'rejected\'',
    );
    expect(
      (
        await db.query("select * from public.news_settled_rejections('rss-news',$1)", [
          JSON.stringify(legacyItems),
        ])
      ).rows,
    ).toEqual([{ source_entity_id: url, rejections: 1 }]);
    expect(
      (
        await db.query(
          "select has_function_privilege('authenticated','public.rss_podcast_settled_captures(jsonb)','execute') allowed",
        )
      ).rows,
    ).toEqual([{ allowed: false }]);
  } finally {
    await db.close();
  }
}, 30000);
