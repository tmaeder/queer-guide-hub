/**
 * Runs the migration in PGlite: a brand counter follows its listings, old errors
 * are corrected with an audit row, findings are checked again (also those closed
 * automatically), and default deny skips errors the database proves.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';

const DIR = join(process.cwd(), 'supabase', 'migrations');
const MIGRATION = readFileSync(
  join(
    DIR,
    readdirSync(DIR).find((f) => f.endsWith('_brand_product_counts_follow_listings.sql'))!,
  ),
  'utf8',
);
const id = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`;

let db: PGlite;
const rows = async <T = Record<string, unknown>>(sql: string) => (await db.query<T>(sql)).rows;
const count = async (key: string) =>
  (
    await rows<{ product_count: number }>(
      `select product_count from public.marketplace_brands where brand_key = '${key}'`,
    )
  )[0].product_count;
const drain = () => db.exec('select api_private.run_brand_product_counts()');
const finding = async (entity: string, dimension: string) =>
  (
    await rows(`select state, reason_code, waived_at, evidence from public.entity_quality_findings
      where entity_id = '${entity}' and dimension = '${dimension}'`)
  )[0];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema api_private; create schema cron;
    create table cron.job(jobname text primary key, schedule text, command text);
    create function cron.schedule(text, text, text) returns void language sql as
      'insert into cron.job values ($1, $2, $3)';
    create function public.admin_automation_effective_command(text, text) returns text language sql as 'select $2';
    create table public.admin_automations(slug text primary key, name text, description text, managed_by text,
      enabled boolean, trigger jsonb, schedule text, action jsonb, lifecycle_state text, updated_at timestamptz);
    create table public.marketplace_listings(id uuid primary key default gen_random_uuid(), brand text,
      brand_key text generated always as (lower(brand)) stored, status text default 'active', duplicate_of_id uuid);
    create table public.marketplace_brands(id uuid primary key, brand_key text unique, slug text, display_name text,
      product_count integer default 0, updated_at timestamptz);
    create table public.entity_quality_findings(id bigint generated always as identity primary key, entity_type text,
      entity_id uuid, dimension text, state text, reason_code text, evidence jsonb default '{}', checked_at timestamptz,
      waived_at timestamptz, waived_by uuid, waiver_note text);
    create table public.event_quality_issues(id uuid, status text, issue_code text);
    create table public.admin_review_repairs(entity_type text, entity_id uuid, reason text, previous_value jsonb, next_value jsonb);
    create table public.business_brand_quality_events(entity_type text, entity_id uuid, dimension text,
      previous_value jsonb, new_value jsonb, reason_code text);
    create table public.admin_review_cases(id uuid primary key, members jsonb);
    create function api_private.run_review_default_deny(integer, boolean) returns jsonb language plpgsql as $$
    declare human_only text[] := '{}'; closed uuid[]; begin
      select array_agg(wl.id order by wl.id) into closed from (select id, '{}'::text[] source_keys from public.admin_review_cases) wl
      where true
       and not (wl.source_keys && human_only);
      return to_jsonb(closed); end $$;
    create function public.repair_admin_review_mechanical(p_batch integer, p_dry_run boolean) returns jsonb language plpgsql as $$
    declare r record; v_counts integer := 0; begin
     for r in select b.id,b.product_count from public.marketplace_brands b loop
      v_counts:=v_counts+1000;
     end loop;
     return jsonb_build_object('product_counts',v_counts);
    end $$;
    create function public.marketplace_register_brands() returns bigint language plpgsql as $$
    begin return (select count(*) from public.marketplace_listings
    WHERE status = 'active'
    ); end $$;
    insert into public.marketplace_listings(brand, status, duplicate_of_id) values
      ('Acme', 'active', null), ('Acme', 'active', null), ('Acme', 'active', '${id(90)}'), ('Acme', 'inactive', null),
      ('Gone', 'inactive', null), ('Right', 'active', null);
    insert into public.marketplace_brands(id, brand_key, slug, display_name, product_count) values
      ('${id(1)}', 'acme', 'acme', 'Acme', 9), ('${id(2)}', 'gone', 'gone', 'Gone', 4),
      ('${id(3)}', 'right', 'right', 'Right', 1);
    insert into public.entity_quality_findings(entity_type, entity_id, dimension, state, reason_code, waived_at, waiver_note) values
      ('marketplace_brand', '${id(1)}', 'product_linkage', 'fail', 'product_count_drift', now(), 'Default deny: missing_source'),
      ('marketplace_brand', '${id(1)}', 'identity', 'pass', 'identity_complete', null, null),
      ('marketplace_brand', '${id(2)}', 'product_linkage', 'source_unavailable', 'product_count_drift', null, null),
      ('marketplace_brand', '${id(2)}', 'identity', 'pass', 'identity_complete', null, null);`);
  await db.exec(MIGRATION);
}, 30000);

describe('brand product counts', () => {
  it('corrects existing errors with an audit row and leaves correct brands alone', async () => {
    expect([await count('acme'), await count('gone'), await count('right')]).toEqual([2, 0, 1]);
    expect(
      await rows(
        'select entity_id, previous_value, next_value from public.admin_review_repairs order by 1',
      ),
    ).toEqual([
      { entity_id: id(1), previous_value: 9, next_value: 2 },
      { entity_id: id(2), previous_value: 4, next_value: 0 },
    ]);
  });

  it('checks the findings again instead of closing them', async () => {
    expect(await finding(id(1), 'product_linkage')).toMatchObject({
      state: 'pass',
      reason_code: 'product_count_matches',
      waived_at: null,
      evidence: { stored: 2, actual: 2 },
    });
    // Zero products is a finding of its own, not a pass.
    expect(await finding(id(2), 'identity')).toMatchObject({
      state: 'fail',
      reason_code: 'no_active_products',
    });
    expect(await rows('select 1 from public.business_brand_quality_events')).toHaveLength(3);
  });

  it('follows status, duplicates, brand changes, new and deleted listings', async () => {
    await db.exec(
      `insert into public.marketplace_listings(brand) values ('Gone'), ('Gone'), ('Gone')`,
    );
    await drain();
    expect(await count('gone')).toBe(3);
    const listings = await rows<{ id: string }>(
      `select id from public.marketplace_listings where brand = 'Gone' and status = 'active'`,
    );
    const [a, b, c] = listings.map((l) => l.id);
    await db.exec(`update public.marketplace_listings set status = 'inactive' where id = '${a}';
      update public.marketplace_listings set duplicate_of_id = '${a}' where id = '${b}';
      update public.marketplace_listings set brand = 'Right' where id = '${c}';`);
    await drain();
    expect([await count('gone'), await count('right')]).toEqual([0, 2]);
    await db.exec(`delete from public.marketplace_listings where id = '${c}'`);
    await drain();
    expect(await count('right')).toBe(1);
    expect(await rows('select 1 from api_private.brand_count_queue')).toHaveLength(0);
  });

  it('gives a new brand its count', async () => {
    await db.exec(`insert into public.marketplace_listings(brand) values ('Late');
      insert into public.marketplace_brands(id, brand_key, slug, display_name) values ('${id(4)}', 'late', 'late', 'Late')`);
    await drain();
    expect(await count('late')).toBe(1);
  });

  it('keeps default deny away from proven errors only', async () => {
    await db.exec(`insert into public.entity_quality_findings(entity_type, entity_id, dimension, state, reason_code) values
        ('marketplace_brand', '${id(5)}', 'product_linkage', 'fail', 'product_count_drift'),
        ('marketplace_brand', '${id(5)}', 'contact', 'fail', 'website_missing');
      insert into public.event_quality_issues values ('${id(60)}', 'open', 'DESCRIPTION_HTML'), ('${id(61)}', 'open', 'SOURCE_MISSING');
      insert into public.admin_review_cases select ('00000000-0000-4000-8000-0000000001' || lpad((row_number() over (order by f.id))::text, 2, '0'))::uuid,
        jsonb_build_array(jsonb_build_object('queue_type', 'business-quality', 'id', 'x', 'meta', jsonb_build_object('finding_id', f.id)))
        from public.entity_quality_findings f where f.entity_id = '${id(5)}';
      insert into public.admin_review_cases values
        ('${id(71)}', '[{"queue_type":"event-quality","id":"${id(60)}"}]'),
        ('${id(72)}', '[{"queue_type":"event-quality","id":"${id(61)}"}]'),
        ('${id(73)}', '[{"queue_type":"tags","id":"not-a-uuid"}]')`);
    const [{ closed }] = await rows<{ closed: string[] }>(
      'select api_private.run_review_default_deny(10, false) closed',
    );
    expect(closed.sort()).toEqual([id(72), id(73), '00000000-0000-4000-8000-000000000102'].sort());
  });

  it('repairs through the same recount, and registration ignores duplicates', async () => {
    await db.exec(
      `update public.marketplace_brands set product_count = 77 where brand_key = 'acme'`,
    );
    const run = (dry: boolean) =>
      rows(`select public.repair_admin_review_mechanical(10, ${dry}) as r`);
    expect((await run(true))[0].r).toEqual({ product_counts: 1 });
    expect(await count('acme')).toBe(77);
    await run(false);
    expect(await count('acme')).toBe(2);
    const [{ n }] = await rows<{ n: number }>('select public.marketplace_register_brands() n');
    const [{ all }] = await rows<{ all: number }>(
      `select count(*) "all" from public.marketplace_listings where status = 'active' and duplicate_of_id is null`,
    );
    expect(Number(n)).toBe(Number(all));
  });
});
