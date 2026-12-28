import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const readMigration = (name: string) => readFileSync(resolve('supabase/migrations', name), 'utf8');
const sourceRecoveryMigration = readMigration(
  '99991792970955_review_news_source_text_recovery.sql',
);
const migration = readMigration('99991798481910_rss_matched_source_quality_eligibility.sql');
const codeRepair = readMigration('99991798483535_apply_enrichment_conflict_code.sql');
const receiptUrl = 'https://example.org/articles/episode';
const publisher = '10000000-0000-0000-0000-000000000001';
const id = (n: number) => `20000000-0000-0000-0000-${String(n).padStart(12, '0')}`;

it('allows exact matched RSS receipt through ordinary quality and recovery but protects held or conflicting receipts', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema api_private;
create role anon; create role authenticated; create role service_role;
create table public.ingestion_staging(
 id uuid primary key, target_table text default 'news_articles',source_name text default 'rss-news',source_type text default 'rss-news',
 source_entity_id text,raw_data jsonb,normalized_data jsonb,enriched_data jsonb default '{}',
 disposition text default 'pending',ai_validation_status text default 'approved',review_status text default 'pending_review',reviewed_by uuid,reviewed_at timestamptz,review_notes text,
 target_record_id uuid,dedup_status text default 'duplicate',dedup_match_table text default 'news_articles',dedup_match_id uuid,
 dedup_match_score numeric default 0.98,dedup_details jsonb default '{"match_type":"rss_source_url_exact"}',
 enrichment_status text default 'enriched',pipeline_run_id uuid,created_at timestamptz default now(),updated_at timestamptz,error_message text);
create table public.enrichment_audit(id uuid default gen_random_uuid(),staging_id uuid,pipeline_run_id uuid,stage text,status text,changed_fields text[],before_data jsonb,after_data jsonb,error_message text,duration_ms integer,actor text);
create function api_private.enqueue_review_news_source_recovery(p_batch integer,p_dry_run boolean) returns boolean language sql as $$
 select exists(select 1 from public.ingestion_staging s where true
 and s.dedup_status is distinct from 'duplicate' and s.enriched_data#>>'{review_source_text_recovery,status}'='recovered'); $$;
`);
    await db.exec(
      sourceRecoveryMigration.slice(
        sourceRecoveryMigration.indexOf(
          'create function api_private.review_news_source_recovery_eligible',
        ),
        sourceRecoveryMigration.indexOf(
          'create function api_private.review_news_source_recovery_due',
        ),
      ),
    );
    const apply = readMigration('20260704150000_apply_enrichment_merged_normalized.sql');
    await db.exec(apply.slice(apply.indexOf('CREATE FUNCTION public.apply_enrichment(')));
    await db.exec(migration);
    await db.exec(migration);
    for (let n = 1; n <= 10; n++) {
      await db.query(
        `insert into ingestion_staging(id, source_entity_id,raw_data,normalized_data,dedup_match_id,created_at)
        values ($1,$2,$3,$4,$5,to_timestamp($6))`,
        [
          id(n),
          receiptUrl,
          JSON.stringify({ url: receiptUrl, source_id: publisher }),
          JSON.stringify({
            sourceId: receiptUrl,
            urls: [receiptUrl],
            metadata: { url: receiptUrl, source_id: publisher, media_type: 'article' },
            name: 'A changed headline',
            description: 'A genuinely updated source body',
          }),
          id(100),
          n,
        ],
      );
    }
    await db.exec(`update ingestion_staging set dedup_status='unique' where id='${id(2)}';
      update ingestion_staging set dedup_details='{"match_type":"semantic"}' where id='${id(3)}';
      update ingestion_staging set review_status='rejected' where id='${id(4)}';
      update ingestion_staging set reviewed_by='${id(100)}' where id='${id(5)}';
      update ingestion_staging set source_entity_id='https://example.org/article/different' where id='${id(6)}';
      update ingestion_staging set dedup_match_score=0.8 where id='${id(7)}';
      update ingestion_staging set enriched_data='{"manual_hold":true}' where id='${id(8)}';
      update ingestion_staging set enrichment_status='pending' where id='${id(9)}';
      update ingestion_staging set disposition='committed' where id='${id(10)}';`);
    const selected = await db.query<{ id: string }>(
      `select id from public.news_quality_enhance_candidates(null,24)`,
    );
    expect(selected.rows.map((r) => r.id)).toEqual([id(1), id(2)]);
    expect(
      (
        await db.query<{ id: string }>(
          `select id from public.news_quality_enhance_candidates(null,1)`,
        )
      ).rows.map((r) => r.id),
    ).toEqual([id(1)]);
    const review = {
      quality_status: 'review',
      auto_publish: false,
      auto_publish_blocked_reasons: ['truncated_body'],
      quality_decision: {
        needsManualReview: false,
        shouldPublish: true,
        isRelevant: true,
        isSatire: false,
        isAdvertorial: false,
        confidence: 0.8,
        relevanceScore: 0.85,
        qualityScoreAfter: 0.8,
      },
    };
    await db.query(`update ingestion_staging set enriched_data=$1 where id=$2`, [
      JSON.stringify(review),
      id(1),
    ]);
    const recover = async () =>
      (
        await db.query<{ ok: boolean }>(
          `select api_private.review_news_source_recovery_eligible(s) ok from ingestion_staging s where id=$1`,
          [id(1)],
        )
      ).rows[0].ok;
    expect(await recover()).toBe(true);
    // The existing writer checks eligibility again under the row lock. A
    // review recorded after selection must not be overwritten.
    const applyQuality = (n: number) =>
      db.query(
        `select public.apply_enrichment($1,null,'quality-enhance','{"test_signal":true}', 'pipeline-quality-enhance')`,
        [id(n)],
      );
    await applyQuality(1);
    await expect(applyQuality(5)).rejects.toThrow(/RSS matched source review or identity changed/);
    expect(
      (
        await db.query<{ ok: boolean }>(
          `select enriched_data ? 'test_signal' ok from ingestion_staging where id=$1`,
          [id(5)],
        )
      ).rows[0].ok,
    ).toBe(false);
    // Production may have run the text that still said 40001; the follow-up repairs it.
    const conflictCode = () =>
      applyQuality(5).then(
        () => 'ok',
        (error: { code: string }) => error.code,
      );
    expect(await conflictCode()).toBe('PT409');
    await db.exec(`do $$ begin execute replace(pg_get_functiondef(
      'public.apply_enrichment(uuid,uuid,text,jsonb,text,text,text,integer,jsonb)'::regprocedure),
      'PT409', '40001'); end $$`);
    expect(await conflictCode()).toBe('40001');
    await db.exec(codeRepair);
    await db.exec(codeRepair);
    expect(await conflictCode()).toBe('PT409');
    await applyQuality(2); // Legacy unique source retains unchanged behavior.

    await db.query(`update ingestion_staging set enriched_data=$1 where id=$2`, [
      JSON.stringify({
        ...review,
        auto_publish_blocked_reasons: ['truncated_body', 'manual_review_requested'],
      }),
      id(1),
    ]);
    expect(await recover()).toBe(false);
    expect(
      (
        await db.query<{ review_status: string; disposition: string }>(
          `select review_status,disposition from ingestion_staging where id=$1`,
          [id(1)],
        )
      ).rows[0],
    ).toEqual({ review_status: 'pending_review', disposition: 'pending' });
    expect(
      (
        await db.query<{ ok: boolean }>(
          `select has_function_privilege('authenticated','api_private.rss_matched_source_quality_eligible(public.ingestion_staging)','execute') ok`,
        )
      ).rows[0].ok,
    ).toBe(false);
  } finally {
    await db.close();
  }
}, 30000);
