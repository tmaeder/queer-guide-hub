import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const read = (file: string) =>
  readFileSync(resolve(process.cwd(), 'supabase/migrations', file), 'utf8');
const previous = read('99991798466060_marketplace_overwrite_repair.sql');
const identity = read('99991798466057_marketplace_product_identity.sql');
const guard = read('99991798467600_guard_marketplace_overwrite_repair.sql');
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;

it('restores only unchanged exact receipts and accounts for actual writes; refuses stale preparation, price and human edits', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create schema api_private;
      create role anon;create role authenticated;
      create function public.dedup_despace(text) returns text language sql immutable as
       $$select regexp_replace(lower(trim($1)),'[[:space:]]+',' ','g')$$;
      create table public.marketplace_listings(
       id uuid primary key, title text, external_url text, price numeric, currency text default 'USD',
       status text default 'active', duplicate_of_id uuid, source_type text default 'shop',
       source_entity_id text, review_status text default 'approved', content_rating text default 'adult',content_rating_floor text default 'adult',content_rating_override text,
       link_health text default 'ok', link_checked_at timestamptz, updated_at timestamptz default now());
      create table public.marketplace_listing_sources(
       id uuid primary key,listing_id uuid,source_slug text,source_entity_id text,source_url text,raw jsonb);
      create table public.ingestion_staging(
       id uuid primary key,target_record_id uuid,source_name text default 'shop',source_type text,
       source_entity_id text,processed_at timestamptz default now(),normalized_data jsonb,
       target_table text default 'marketplace_listings',disposition text default 'committed',
       dedup_status text default 'duplicate',dedup_match_id uuid,dedup_match_score numeric,
       classification_result jsonb default '{"lgbti_relevant":true}',review_status text default 'approved',
       reviewed_by uuid,payload_hash text,updated_at timestamptz default now());
      create table public.admin_review_decisions(queue_key text,item_id uuid,actor_kind text,decision text);
      create table public.mock_commit_calls(staging_id uuid);
      -- Record the exact native commit input, without replacing the real
      -- marketplace product-identity verdict that selects the repair cohort.
      create function public.commit_marketplace_staging_batch(integer,text)
      returns table(staging_id uuid,action text) language plpgsql as $$
      begin
       return query insert into public.mock_commit_calls
       select unnest(current_setting('app.ingestion_staging_ids')::uuid[])
       returning mock_commit_calls.staging_id,'inserted'::text;
      end$$;
    `);
    await db.exec(
      identity.match(
        /create or replace function api_private\.marketplace_url_key[\s\S]+?\$fn\$;/,
      )![0],
    );
    await db.exec(
      identity.match(
        /create or replace function api_private\.marketplace_product_verdict[\s\S]+?\$fn\$;/,
      )![0],
    );
    await db.exec(previous);
    await db.exec(guard);
    await db.exec(guard); // idempotent when the migration is retried
    for (let n = 1; n <= 13; n++) {
      const own = `https://shop.example/products/original-${n}`;
      const wrong = `https://shop.example/products/displaced-${n}`;
      await db.query(
        'insert into marketplace_listings(id,title,external_url,price,source_entity_id) values($1,$2,$3,99,$4)',
        [id(n), `Wrong Product ${n}`, wrong, `original-${n}`],
      );
      const price = n === 5 ? null : { amount: '19.50', currencyCode: n === 9 ? 'EUR' : 'USD' };
      await db.query('insert into marketplace_listing_sources values($1,$2,$3,$4,$5,$6)', [
        id(100 + n),
        id(n),
        'shop',
        `original-${n}`,
        own,
        { title: `Original Product ${n}`, variants: { nodes: [{ price }] } },
      ]);
      await db.query(
        'insert into ingestion_staging(id,target_record_id,source_entity_id,normalized_data,dedup_match_id) values($1,$2,$3,$4,$2)',
        [id(200 + n), id(n), `displaced-${n}`, { title: `Wrong Product ${n}`, urls: [wrong] }],
      );
    }
    await db.query('update ingestion_staging set reviewed_by=$1 where id=$2', [id(300), id(210)]);
    await db.query("insert into admin_review_decisions values('staging',$1,'staff','approve')", [
      id(211),
    ]);
    const prepared = (
      await db.query<{ ok: { restore: number; displaced: number } }>(
        'select api_private.prepare_marketplace_overwrite_repairs() ok',
      )
    ).rows[0].ok;
    expect(prepared).toEqual({ restore: 11, displaced: 11 });
    // These hypothetical human/source changes all occur after preparation.
    await db.query(
      "update marketplace_listings set external_url='https://shop.example/products/edited-link' where id=$1",
      [id(2)],
    );
    await db.query('update marketplace_listings set price=44.00 where id=$1', [id(3)]);
    await db.query("update marketplace_listings set status='archived' where id=$1", [id(4)]);
    await db.query(
      'update marketplace_listing_sources set raw=raw||\'{"refreshed":true}\' where listing_id=$1',
      [id(6)],
    );
    await db.query("update marketplace_listings set title='Original Product 7' where id=$1", [
      id(7),
    ]);
    await db.query(
      'update ingestion_staging set normalized_data=normalized_data||\'{"human_edit":true}\' where id=$1',
      [id(202)],
    );
    // A staff decision recorded after preparation is also a changed precondition.
    await db.query("insert into admin_review_decisions values('staging',$1,'staff','approve')", [
      id(212),
    ]);
    // A pre-migration prepared row cannot fall back to its old title-only guard.
    await db.query(
      "insert into api_private.marketplace_overwrite_repairs(listing_id,kind,title,external_url,price,overwritten_title) values($1,'restore','Stale title','https://shop.example/products/stale',1,'Wrong Product 10')",
      [id(10)],
    );
    await db.query(
      "insert into api_private.marketplace_overwrite_repairs(listing_id,kind,staging_id) values($1,'displaced',$2)",
      [id(10), id(210)],
    );
    // A DB trigger rewriting the restored price must roll the update back.
    await db.exec(`
      create function public.fixture_bad_repair() returns trigger language plpgsql as $$
       begin if new.id='00000000-0000-0000-0000-000000000008' and new.title like 'Original%' then
        new.price:=123;end if;
       if new.id='00000000-0000-0000-0000-000000000013' and new.title like 'Original%' then
        new.content_rating_floor:='sfw';end if;
       return new;end$$;
      create trigger fixture_bad_repair before update on marketplace_listings
       for each row execute function public.fixture_bad_repair();
      create temp table before_repair as select * from marketplace_listings;
    `);
    const result = (
      await db.query<{ ok: { restored: number; left: number } }>(
        'select api_private.run_marketplace_overwrite_repairs(20) ok',
      )
    ).rows[0].ok;
    expect(result.restored).toBe(1);
    expect(result.left).toBe(0);
    const receipts = (
      await db.query<{
        listing_id: string;
        result: string;
        restored_listing_fingerprint: string | null;
      }>(
        "select listing_id,result,restored_listing_fingerprint from api_private.marketplace_overwrite_repairs where kind='restore' order by listing_id",
      )
    ).rows;
    expect(receipts.map((r) => r.result)).toEqual([
      'restored',
      'changed_since',
      'changed_since',
      'changed_since',
      'needs_price_source',
      'source_changed_since',
      'changed_since',
      'restore_failed',
      'needs_price_source',
      'stale_preparation',
      'staging_changed_since',
      'restore_failed',
    ]);
    expect(receipts[0].restored_listing_fingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(receipts.slice(1).every((r) => r.restored_listing_fingerprint === null)).toBe(true);
    const restored = (
      await db.query<{
        title: string;
        external_url: string;
        price: string;
        content_rating: string;
        review_status: string;
      }>(
        'select title,external_url,price,content_rating,review_status from marketplace_listings where id=$1',
        [id(1)],
      )
    ).rows[0];
    expect(restored).toEqual({
      title: 'Original Product 1',
      external_url: 'https://shop.example/products/original-1',
      price: '19.50',
      content_rating: 'adult',
      review_status: 'approved',
    });
    const unchanged = (
      await db.query<{ n: number }>(
        'select count(*)::int n from marketplace_listings l join before_repair b using(id) where to_jsonb(l) is distinct from to_jsonb(b) and l.id<>$1',
        [id(1)],
      )
    ).rows[0].n;
    expect(unchanged).toBe(0);
    const commits = (
      await db.query<{ staging_id: string }>(
        'select staging_id from mock_commit_calls order by staging_id',
      )
    ).rows;
    expect(commits.map((r) => r.staging_id)).toEqual(
      [201, 203, 204, 205, 206, 207, 208, 209, 213].map(id),
    );
    expect(
      (
        await db.query<{ review_status: string; disposition: string }>(
          'select review_status,disposition from ingestion_staging where id=$1',
          [id(202)],
        )
      ).rows[0],
    ).toEqual({ review_status: 'approved', disposition: 'committed' });
    expect(
      (
        await db.query<{ ok: { left: number } }>(
          'select api_private.run_marketplace_overwrite_repairs(20) ok',
        )
      ).rows[0].ok,
    ).toEqual({ left: 0 });
  } finally {
    await db.close();
  }
});
