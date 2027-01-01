import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { it } from 'vitest';

type VenueRow = Record<string, unknown> & { id: string; target_groups: string[] | null };
type ProposalRow = Record<string, unknown> & {
  id: string;
  status: string;
  reviewer_id: string | null;
  reviewed_at: unknown;
  reviewer_note: string | null;
};
type AuditRow = Record<string, unknown> & {
  details: { visibility_scope: string; individual_source_verification: boolean };
  winning_source: string;
  agreeing_sources: string[];
};
type PreviewResult = {
  eligible: number;
  public_eligible: number;
  internal_eligible: number;
  excluded: number;
  already_decided: number;
  open: number;
  all_cited_tags_reviewed: number;
  eligible_digest: string;
};
type AcceptanceResult = {
  accepted: number;
  accepted_public: number;
  accepted_internal: number;
  excluded: number;
  already_decided: number;
};

it('accepts only exact owner-authorized current ordinary public and zero-doc held venue audience facets', async () => {
  const db = new PGlite();
  try {
    const sql = (s: string) => db.exec(s);
    const query = async <T = Record<string, unknown>>(s: string) => (await db.query<T>(s)).rows;
    let checks = 0;
    const check = (a: unknown, b: unknown) => {
      assert.deepEqual(a, b);
      checks++;
    };
    const reject = async (s: string, re: RegExp) => {
      await assert.rejects(() => query(s), re);
      checks++;
    };
    await sql(`create schema api_private; create schema auth;
create role anon;create role authenticated;create role service_role;
create type public.app_role as enum('admin','member');
create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('app.actor',true),'')::uuid $$;
create function public.has_any_role_jwt(public.app_role[]) returns bool language sql as $$ select current_setting('app.admin',true)='yes' $$;
create table public.venues(id uuid primary key,category text,review_status text,seo_indexable bool,closed_at timestamptz,duplicate_of_id uuid,country_id uuid,city_id uuid,safety_gated bool,gated_location_private bool,booking_url text,website text,tags text[],target_groups text[],needs_attention bool,updated_at timestamptz, field_provenance jsonb,enrichment_status jsonb,high_risk bool, catalog_indexable bool,sensitivity_flags jsonb,amenities text[],services text[]);
create table public.entity_review_queue(id uuid primary key,entity_type text,entity_id uuid,field text,proposed_value jsonb,citations jsonb,confidence numeric,model text,status text default 'open',reviewer_id uuid,reviewed_at timestamptz,reviewer_note text,created_at timestamptz);
create table public.venue_consensus_audit(id bigint generated always as identity primary key,venue_id uuid,field text,winning_value jsonb,winning_source text,confidence numeric,agreeing_sources text[],action text,details jsonb);
create table api_private.directory_decisions(kind text,entity_id uuid,verdict text,locked bool,revision int,primary key(kind,entity_id));
create table public.search_documents(entity_type text,entity_id uuid,facets jsonb);
create table public.venue_quality_rollout(id int);
create table public.venue_quality_snapshots(id int);
create table public.geo_country_profiles(place_id uuid primary key,lgbti_criminalization jsonb);
create function public.death_penalty_risk(j jsonb) returns text language sql as $d$ select case when lower(coalesce(j->>'death_penalty',''))='no' then 'none' else 'possible' end $d$;
insert into public.geo_country_profiles values(md5('country')::uuid,'{"legal":true,"death_penalty":"No"}');
create table public.target_groups(slug text primary key);
create table public.review_field_registry(entity_type text,field text,target_table text,target_column text,value_key text,apply_mode text,apply_args jsonb,batchable bool,risk_gate text,active bool);
create table public.unified_tags(id uuid primary key,slug text,status text);
create table public.unified_tag_assignments(entity_id uuid,tag_id uuid,entity_type text,reviewed_at timestamptz);
create table public.tag_suggestions(entity_id uuid,entity_type text,suggested_tag_name text,status text);
create view public.venue_catalog_public as select id,catalog_indexable from public.venues;
create function public.location_is_high_risk(c uuid,ci uuid) returns bool language sql as $$ select high_risk from public.venues where city_id=ci $$;
create function public.is_private_host_listing(b text,w text) returns bool language sql as $$ select coalesce(b='private',false) $$;
create function api_private.directory_visible(k text,i uuid) returns bool language sql as $$ select not exists(select 1 from api_private.directory_decisions where kind=k and entity_id=i and verdict<>'supported') $$;
create function public.test_venue(n int) returns uuid language sql as $$ select md5('venue'||n)::uuid $$;
create function public.test_proposal(n int) returns uuid language sql as $$ select md5('proposal'||n)::uuid $$;
insert into public.venues select public.test_venue(i),'bar','approved',true,null,null,md5('country')::uuid,md5('city'||i)::uuid,false,false,null,'public.example','{gay}', '{}',true,now(),'{}','{}',false,true,null,'{}','{}' from generate_series(1,36)i;
insert into public.entity_review_queue(id,entity_type,entity_id,field,proposed_value,citations,confidence,model,created_at)
 select public.test_proposal(i),'venue',public.test_venue(i),'target_groups','["gay"]','[{"source":"venue tags","tag":"gay","target_group":"gay"}]',0.60,'tag-audience-map','2027-01-01 21:18:46.23792+00' from generate_series(1,36)i;
insert into public.target_groups values ('gay'),('leather-kink'),('sex-positive'),('men');
update public.entity_review_queue set proposed_value='["leather-kink"]',citations='[{"source":"venue tags","tag":"leather","target_group":"leather-kink"}]' where id=public.test_proposal(17);
update public.venues set tags='{leather}' where id=public.test_venue(17);
update public.entity_review_queue set proposed_value='["men"]',citations='[{"source":"venue tags","tag":"men-only","target_group":"men"}]' where id=public.test_proposal(18);
update public.venues set tags='{men-only}' where id=public.test_venue(18);
update public.venues set sensitivity_flags='{"manual_hold":true}' where id=public.test_venue(19);
update public.venues set category='shop' where id=public.test_venue(20);
insert into public.review_field_registry values ('venue','target_groups','venues','target_groups','value','text_array_union','{}',false,null,true);
insert into public.unified_tags values (md5('gay')::uuid,'gay','active');
insert into public.unified_tag_assignments values(public.test_venue(1),md5('gay')::uuid,'venue',now());
update public.venues set safety_gated=true where id=public.test_venue(3);
update public.venues set gated_location_private=true where id=public.test_venue(4);
update public.venues set seo_indexable=false where id=public.test_venue(5);
update public.venues set catalog_indexable=false where id=public.test_venue(6);
update public.venues set booking_url='private' where id=public.test_venue(7);
update public.venues set high_risk=true where id=public.test_venue(8);
update public.venues set review_status='pending' where id=public.test_venue(9);
update public.venues set category='cruising' where id=public.test_venue(10);
update public.venues set tags='{}' where id=public.test_venue(11);
update public.venues set target_groups='{lgbtq}' where id=public.test_venue(12);
update public.venues set field_provenance='{"target_groups":{"manual_hold":true}}' where id=public.test_venue(13);
insert into public.tag_suggestions values(public.test_venue(14),'venue','gay','rejected');
insert into api_private.directory_decisions values('venue',public.test_venue(15),'review',false,1),('venue',public.test_venue(21),'unchecked',false,1),('venue',public.test_venue(22),'unchecked',true,1),('venue',public.test_venue(23),'unsupported',true,2),('venue',public.test_venue(24),'review',false,1),('venue',public.test_venue(26),'unchecked',false,1),('venue',public.test_venue(28),'review',false,1);
insert into public.search_documents values('venue',public.test_venue(24),'{"target_groups":[]}');
update public.venues set tags='{gay,adult-entertainment}' where id=public.test_venue(25);
update public.venues set amenities='{private-cabins}' where id=public.test_venue(26);
update public.venues set amenities='{private-events}' where id=public.test_venue(27);
update public.venues set closed_at=now() where id=public.test_venue(28);
update public.venues set closed_at=now() where id=public.test_venue(16);
set timezone='UTC';
`);
    const d = (
      await query<{ ids: string; content: string }>(
        `select md5(string_agg(id::text,E'\\n' order by id)) ids,md5(string_agg(md5(concat_ws(E'\\n',id,entity_type,entity_id,field,proposed_value::text,citations::text,confidence,model,created_at::text)),E'\\n' order by id)) content from public.entity_review_queue`,
      )
    )[0];
    const holds = [
      '44472025-b1ae-4538-a6d5-e53bc00b7d1b',
      '0508cf05-2e97-4ba9-972b-5a914740c876',
      'ad9693a3-df67-4a05-a507-2c6c8669526a',
      'bc52bded-46c4-4f3a-81d4-8ecbb46fe80e',
      'c79fcbc0-43f8-453b-bcb5-aa6de7e01e6d',
      '5ecbad5c-d7f4-4b92-a045-8856c93444e0',
      '8f5a943b-9120-45a2-bd3f-438bf7f7a0be',
      '4008a63e-2468-4965-8d74-10ecfd152d3d',
    ];
    const holdIds = (
      await query<{ id: string }>(
        'select public.test_proposal(i) id from generate_series(29,36)i order by i',
      )
    ).map((r) => String(r.id));
    const candidate = holds
      .reduce(
        (text, id, n) => text.replace(id, holdIds[n]!),
        readFileSync('supabase/migrations/99991798839993_accept_exact_venue_audience.sql', 'utf8'),
      )
      .replace('1956;', '36;')
      .replace('451e776404dfa5d5015022333bee5552', d.ids)
      .replace('0491e9e5350784b8b104ca24d64c5e5e', d.content);
    await sql(candidate);
    const snap = async () => ({
      venues: await query<VenueRow>('select * from venues order by id'),
      proposals: await query<ProposalRow>('select * from entity_review_queue order by id'),
      audit: await query<AuditRow>('select * from venue_consensus_audit order by id'),
      directory: await query('select * from api_private.directory_decisions order by entity_id'),
      search: await query('select * from public.search_documents order by entity_id'),
    });
    await sql(
      "update public.entity_review_queue set status='rejected',reviewer_note='historical terminal',reviewed_at=now() where id=public.test_proposal(16)",
    );
    const before = await snap();
    const preview = 'select public.accept_exact_venue_audience_20270101() result';
    await reject(preview, /admin authorization required/);
    await sql("set app.actor='00000000-0000-0000-0000-000000000001';set app.admin='no'");
    await reject(preview, /admin authorization required/);
    await sql("set app.admin=''");
    await reject(preview, /admin authorization required/);
    await sql("set app.admin='yes'");
    for (const role of ['anon', 'service_role'])
      check(
        (
          await query<{ ok: boolean }>(
            "select has_function_privilege('" +
              role +
              "','public.accept_exact_venue_audience_20270101(boolean,integer,text)','EXECUTE') ok",
          )
        )[0].ok,
        false,
      );
    check(
      (
        await query<{ ok: boolean }>(
          "select has_function_privilege('authenticated','public.accept_exact_venue_audience_20270101(boolean,integer,text)','EXECUTE') ok",
        )
      )[0].ok,
      true,
    );
    const p = (await query<{ result: PreviewResult }>(preview))[0].result;
    check(p.eligible, 5);
    check(p.public_eligible, 3);
    check(p.internal_eligible, 2);
    check(p.excluded, 30);
    check(p.already_decided, 1);
    check(p.open, 35);
    check(p.all_cited_tags_reviewed, 1);
    check(await snap(), before);
    const invoke =
      "select public.accept_exact_venue_audience_20270101(true,5,'" +
      p.eligible_digest +
      "') result";
    const probe = async (m: string, re: RegExp) => {
      await sql('begin');
      await sql(m);
      const s = await snap();
      await sql('savepoint attempt');
      await reject(invoke, re);
      await sql('rollback to attempt');
      check(await snap(), s);
      await sql('rollback');
      check(await snap(), before);
    };
    await probe(
      "update public.venues set tags='{}' where id=public.test_venue(2)",
      /preview drift/,
    );
    await probe(
      'update public.venues set safety_gated=true where id=public.test_venue(2)',
      /preview drift/,
    );
    await probe(
      "update public.entity_review_queue set status='approved' where id=public.test_proposal(2)",
      /preview drift/,
    );
    await probe(
      "update public.entity_review_queue set reviewer_note='human' where id=public.test_proposal(2)",
      /status drift/,
    );
    await probe(
      "update public.entity_review_queue set citations='[]' where id=public.test_proposal(2)",
      /cohort drift/,
    );
    await probe('update public.review_field_registry set batchable=true', /registry drift/);
    await probe('delete from public.geo_country_profiles', /preview drift/);
    await probe(
      "update public.geo_country_profiles set lgbti_criminalization='{}'",
      /preview drift/,
    );
    await probe(
      "update api_private.directory_decisions set verdict='supported',revision=revision+1 where entity_id=public.test_venue(15)",
      /preview drift/,
    );
    await probe(
      'update api_private.directory_decisions set locked=true where entity_id=public.test_venue(15)',
      /preview drift/,
    );
    await probe(
      "insert into public.search_documents values('venue',public.test_venue(15),'{}')",
      /preview drift/,
    );
    await probe(
      'update public.geo_country_profiles set lgbti_criminalization=\'{"legal":false,"death_penalty":"no"}\'',
      /preview drift/,
    );
    await probe(
      'update public.geo_country_profiles set lgbti_criminalization=\'{"legal":true,"death_penalty":"yes"}\'',
      /preview drift/,
    );
    await reject(
      "select public.accept_exact_venue_audience_20270101(true,1,'" + p.eligible_digest + "')",
      /preview drift/,
    );
    check(await snap(), before);
    await sql(
      'create function bad_trigger() returns trigger language plpgsql as $$begin new.needs_attention:=false;return new;end$$;create trigger bad_trigger before update on venues for each row execute function bad_trigger();',
    );
    await reject(invoke, /mutation mismatch/);
    check(await snap(), before);
    await sql(
      "drop trigger bad_trigger on venues;create function fail_audit() returns trigger language plpgsql as $$begin raise exception 'forced audit failure';end$$;create trigger fail_audit before insert on venue_consensus_audit for each row execute function fail_audit();",
    );
    await reject(invoke, /forced audit failure/);
    check(await snap(), before);
    await sql('drop trigger fail_audit on venue_consensus_audit');
    await sql(
      "create function expose_search() returns trigger language plpgsql as $tr$ begin if new.id=public.test_venue(15) then insert into public.search_documents values('venue',new.id,'{}');end if;return new;end $tr$;create trigger expose_search after update on public.venues for each row execute function expose_search();",
    );
    await reject(invoke, /directory or index visibility drift/);
    check(await snap(), before);
    await sql('drop trigger expose_search on public.venues');
    await sql(
      "create function promote_directory() returns trigger language plpgsql as $tr$ begin if new.id=public.test_venue(15) then update api_private.directory_decisions set verdict='supported' where entity_id=new.id;end if;return new;end $tr$;create trigger promote_directory after update on public.venues for each row execute function promote_directory();",
    );
    await reject(invoke, /directory or index visibility drift/);
    check(await snap(), before);
    await sql('drop trigger promote_directory on public.venues');
    await sql('set role authenticated');
    const a = (await query<{ result: AcceptanceResult }>(invoke))[0].result;
    await sql('reset role');
    check(a.accepted, 5);
    check(a.accepted_public, 3);
    check(a.accepted_internal, 2);
    check(a.excluded, 30);
    check(a.already_decided, 1);
    const after = await snap();
    check(after.audit.length, 5);
    check(after.directory, before.directory);
    check(after.search, before.search);
    for (const v of after.venues) {
      const b = before.venues.find((x) => x.id === v.id);
      assert.ok(b);
      check({ ...v, target_groups: b.target_groups }, b);
    }
    const terminal = before.proposals.find((y) => y.status === 'rejected');
    assert.ok(terminal);
    check(
      after.proposals.find((x) => x.id === terminal.id),
      terminal,
    );
    for (const id of holdIds)
      check(
        after.proposals.find((x) => x.id === id),
        before.proposals.find((x) => x.id === id),
      );
    const applied = after.proposals.filter((x) => x.status === 'approved');
    check(applied.length, 5);
    check(
      applied.every((x) => x.reviewer_id === null && x.reviewer_note?.includes('Owner approved')),
      true,
    );
    for (const p of after.proposals) {
      const b = before.proposals.find((x) => x.id === p.id);
      assert.ok(b);
      check(
        { ...p, status: b.status, reviewed_at: b.reviewed_at, reviewer_note: b.reviewer_note },
        b,
      );
    }
    check(
      after.audit.filter((x) => x.details.visibility_scope === 'internal_directory_held').length,
      2,
    );
    check(after.audit.filter((x) => x.details.visibility_scope === 'public').length, 3);
    for (const a of after.audit) {
      check(a.winning_source, 'owner-approved-existing-tags:20270101');
      check(a.details.individual_source_verification, false);
      check(a.agreeing_sources, []);
    }
    await reject(invoke, /already applied/);
    check(await snap(), after);
    assert.equal(checks, 173);
  } finally {
    await db.close();
  }
});
