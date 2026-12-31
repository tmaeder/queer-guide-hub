import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { it } from 'vitest';

const schema = `create role anon;create role authenticated;create role service_role;
create schema api_private;create schema auth;create schema extensions;
create extension pgcrypto with schema extensions;
create function public.assert_admin_or_internal() returns void language sql as 'select';
create function auth.uid() returns uuid language sql as 'select null::uuid';
create table public.admin_automations(slug text,enabled boolean);
create table public.cities(id uuid primary key,duplicate_of_id uuid,seo_indexable boolean,shell_status text,description text,
 description_i18n jsonb,field_provenance jsonb,curated_image_url text,image_flagged boolean,updated_at timestamptz,name text);
create table public.ai_suggestions(id uuid primary key default gen_random_uuid(),entity_id uuid,locale text,current_value jsonb,proposed_value jsonb,
 suggestion_type text,entity_type text,status text,created_at timestamptz);
create table public.review_queue(id uuid primary key default gen_random_uuid(),entity_id uuid,entity_type text,status text,review_type text,
 resolved_by uuid,resolved_at timestamptz,created_at timestamptz,details jsonb);
create table public.image_asset_links(entity_type text,entity_id uuid,role text,asset_id uuid);
create table public.image_assets(id uuid,is_flagged boolean,status text);
create table public.venues(id uuid,organization_id uuid,duplicate_of_id uuid,closed_at timestamptz,
 verified boolean,verified_by uuid,verification_source text,verification_evidence jsonb);
create table public.marketplace_brands(id uuid,organization_id uuid,quality_dimensions jsonb);
create table public.hotels(organization_id uuid,duplicate_of_id uuid);
create table public.marketplace_merchants(organization_id uuid);
create table public.affiliate_partners(organization_id uuid);
create table public.news_sources(organization_id uuid);
create table public.admin_review_repairs(entity_type text,entity_id uuid,reason text,previous_value jsonb,next_value jsonb);
create table public.organizations(id uuid,duplicate_of_id uuid,quality_dimensions jsonb);
create table public.entity_quality_findings(id uuid,entity_type text,entity_id uuid,dimension text,state text,
 reason_code text,waived_at timestamptz,checked_at timestamptz,evidence jsonb);
create table public.business_brand_quality_events(entity_type text,entity_id uuid,dimension text,previous_value jsonb,new_value jsonb,reason_code text);
create function public.reconcile_superseded_business_findings(integer,boolean) returns jsonb language sql as $$select '{}'::jsonb$$;
create function public.city_id(n int) returns uuid language sql immutable as $$select ('00000000-0000-0000-0000-'||lpad(n::text,12,'0'))::uuid$$;
`;

it('prioritizes complete pending city translation receipts within the original bound without starving ordinary checks', async () => {
  const db = new PGlite({ extensions: { pgcrypto } });
  try {
    const read = (path: string) =>
      readFileSync(resolve(process.cwd(), 'supabase/migrations', path), 'utf8');
    const source = read('99991796154065_drain_dead_review_groups.sql');
    const from = source.indexOf('create function api_private.reconcile_dead_review_groups');
    const to = source.indexOf('do $hook$', from);
    assert.ok(from >= 0 && to > from);
    await db.exec(
      schema + source.slice(from, to) + read('99991796158379_bound_review_business_cleanup.sql'),
    );
    const sql = async (s: string) => (await db.query<Record<string, unknown>>(s)).rows;
    const count = async (s: string) => Number((await sql(s))[0].n);
    const target = [
      1,
      2,
      3,
      4,
      5,
      6,
      7,
      45,
      55,
      ...Array.from({ length: 21 }, (_, i) => 81 + i),
      216,
    ];
    assert.equal(target.length, 31);
    async function reset(n = 216, ranks = target) {
      await db.exec(
        'truncate public.cities,public.ai_suggestions,public.review_queue,public.admin_review_repairs',
      );
      await db.exec(`insert into public.cities(id,seo_indexable,shell_status,description,description_i18n,field_provenance,updated_at,name)
      select city_id(g),true,'real','synthetic source','{"de":"synthetic translation"}','{}',now()-interval '1 day','Synthetic unchanged'
      from generate_series(1,${n}) g;
      insert into public.ai_suggestions(entity_id,locale,current_value,proposed_value,suggestion_type,entity_type,status,created_at)
      select id,'de','{"value":"synthetic source"}','{"field":"description","value":"synthetic translation"}','translation','cities','applied',now()-interval '1 day' from public.cities;`);
      for (const [i, rank] of ranks.entries())
        await db.exec(`insert into review_queue(entity_id,entity_type,status,review_type,created_at,details)
      values(city_id(${rank}),'city','pending','CITY_TRANSLATION_STALE',now()-interval '2 days'+interval '${i} minutes','{"restricted":false}');`);
    }
    const run = async (n = 40, dry = false) =>
      sql(`select api_private.reconcile_dead_review_groups(${n},${dry}) as r`);
    const checked = () =>
      count(
        "select count(*) n from cities where field_provenance#>>'{description_i18n,source_hash}' is not null",
      );
    const closed = () => count("select count(*) n from review_queue where status='resolved'");
    await reset();
    await run();
    assert.equal(await checked(), 40);
    assert.equal(await closed(), 7);
    // actual old function: 40 processed of216, 7 of31 target closed
    await db.exec(
      "create table before_meta as select proacl,proowner,proconfig,prosecdef from pg_proc where oid='api_private.reconcile_dead_review_groups(integer,boolean)'::regprocedure",
    );
    await db.exec(read('99991798680532_city_translation_review_priority.sql'));
    assert.equal(
      await count(
        "select count(*) n from before_meta b join pg_proc p on p.oid='api_private.reconcile_dead_review_groups(integer,boolean)'::regprocedure where b.proacl is distinct from p.proacl or b.proowner is distinct from p.proowner or b.proconfig is distinct from p.proconfig or b.prosecdef is distinct from p.prosecdef",
      ),
      0,
    );
    await reset();
    await run();
    assert.equal(await checked(), 40);
    assert.equal(await closed(), 30);
    assert.equal(
      await count(
        "select count(*) n from cities c where field_provenance#>>'{description_i18n,source_hash}' is not null and not exists(select 1 from review_queue q where q.entity_id=c.id)",
      ),
      10,
    );
    assert.equal(
      await count(
        "select count(*) n from cities where name<>'Synthetic unchanged' or seo_indexable is not true or shell_status<>'real' or description<>'synthetic source' or description_i18n<>'{\"de\":\"synthetic translation\"}'::jsonb",
      ),
      0,
    );
    assert.equal(
      await count(
        "select count(*) n from review_queue where entity_id=city_id(216) and status='pending'",
      ),
      1,
    );
    // new function: 30 of31 prioritized,10 ordinary; exact data untouched except provenance/audit
    await run();
    assert.equal(await closed(), 31);
    assert.equal(await checked(), 80);
    // next heavy fills ordinary remaining slots and closes last target
    await reset(216, []);
    await run();
    assert.equal(await checked(), 40);
    assert.equal(
      await count(
        "select count(*) n from cities where id>city_id(40) and field_provenance#>>'{description_i18n,source_hash}' is not null",
      ),
      0,
    );
    // no priority preserves exact ordinary selection and batch
    await reset(12, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    await run();
    assert.equal(await checked(), 12);
    assert.equal(await closed(), 12);
    // ordinary shortage fills from remaining eligible pool
    await reset(216, [200, 201, 202, 203, 204, 205]);
    await db.exec(`delete from ai_suggestions where entity_id=city_id(200);
   update ai_suggestions set current_value='{"value":"old source"}' where entity_id=city_id(201);
   update ai_suggestions set proposed_value='{"field":"description","value":"different"}' where entity_id=city_id(202);
   insert into ai_suggestions(entity_id,locale,current_value,proposed_value,suggestion_type,entity_type,status,created_at)
   select entity_id,locale,current_value,'{"field":"description","value":"conflicting tie"}',suggestion_type,entity_type,status,created_at from ai_suggestions where entity_id=city_id(203);
   update cities set field_provenance='{"description_i18n":{"human_reviewed":true}}' where id=city_id(204);
   update review_queue set details='{"restricted":true}' where entity_id=city_id(205);`);
    await run();
    assert.equal(await checked(), 40);
    assert.equal(await closed(), 0);
    assert.equal(
      await count(
        "select count(*) n from cities where id>=city_id(200) and updated_at>now()-interval '1 hour'",
      ),
      0,
    );
    // missing, stale, mismatch, tied receipt, human-reviewed or restricted priority never selected/stamped
    await reset(216, [216]);
    await run(0, false);
    assert.equal(await checked(), 0);
    assert.equal(await closed(), 0);
    await run(1, false);
    assert.equal(await checked(), 1);
    assert.equal(await closed(), 0);
    await run(40, true);
    assert.equal(await checked(), 1);
    assert.equal(await closed(), 0);
    // zero, single-batch, dry-run existing contract
    await reset(216, [200, 201]);
    await db.exec(`create function public.invalidate_second_receipt() returns trigger language plpgsql as $trigger$begin
   if new.id=public.city_id(200) then update public.ai_suggestions set proposed_value='{"field":"description","value":"changed after selection"}' where entity_id=public.city_id(201);end if;
   return new;
  end$trigger$;
  create trigger invalidate_second_receipt after update of field_provenance on cities for each row execute function public.invalidate_second_receipt();`);
    await run();
    assert.equal(
      await count(
        "select count(*) n from cities where id=city_id(201) and field_provenance#>>'{description_i18n,source_hash}' is not null",
      ),
      0,
    );
    assert.equal(
      await count(
        "select count(*) n from review_queue where entity_id=city_id(201) and status='pending'",
      ),
      1,
    );
    assert.equal(
      await count('select count(*) n from admin_review_repairs where entity_id=city_id(201)'),
      0,
    );
    assert.equal(
      await count(
        "select count(*) n from cities where id=city_id(200) and field_provenance#>>'{description_i18n,source_hash}' is not null",
      ),
      1,
    );
    // receipt changed after candidate selection: second CAS denies stamp, audit and closure
  } finally {
    await db.close();
  }
}, 30_000);
