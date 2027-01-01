import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { it } from 'vitest';

it('preserves historical evidence and stops new tag-only audience proposals', async () => {
  const db = new PGlite();
  try {
    const sql = (s: string) => db.exec(s),
      query = async (s: string) => (await db.query(s)).rows;
    let checks = 0;
    const check = (actual: unknown, expected: unknown) => {
      assert.deepEqual(actual, expected);
      checks++;
    };
    await sql(`create schema api_private; create role anon; create role authenticated; create role service_role;
create table public.venues(id uuid primary key,tags text[],target_groups text[],duplicate_of_id uuid,closed_at timestamptz,review_status text,category text,safety_gated boolean);
create table public.target_groups(slug text primary key);
create table public.review_field_registry(entity_type text,field text,label text,target_table text,target_column text,value_key text,apply_mode text,apply_args jsonb,batchable bool,risk_gate text,active bool,primary key(entity_type,field));
create table public.entity_review_queue(id bigint generated always as identity primary key,entity_type text,entity_id uuid,field text,proposed_value jsonb,citations jsonb,confidence numeric,model text,status text default 'open');
insert into public.target_groups values ('gay'),('lgbtq'),('families'),('men'),('leather-kink'),('bears'),('sex-positive');
insert into public.venues values
('00000000-0000-0000-0000-000000000001','{gay-bar}','{}',null,null,'approved','bar',false),
('00000000-0000-0000-0000-000000000002','{queer}','{lgbtq}',null,null,'approved','bar',false),
('00000000-0000-0000-0000-000000000003','{family-friendly}','{}',null,null,'approved','restaurant',false),
('00000000-0000-0000-0000-000000000004','{men-only}','{}',null,null,'approved','hotel',true),
('00000000-0000-0000-0000-000000000005','{queer-friendly}','{}',null,null,'approved','bar',false);
grant usage on schema api_private to anon,authenticated,service_role;
insert into public.entity_review_queue(entity_type,entity_id,field,proposed_value,citations,confidence,model) values ('venue','00000000-0000-0000-0000-000000000005','amenities','["wifi"]','[{"source":"external receipt"}]',0.9,'source-verifier');
`);
    await sql(
      readFileSync('supabase/migrations/20270101211846_venue_target_group_review.sql', 'utf8'),
    );
    check(
      (
        await query(
          "select count(*)::int n from public.entity_review_queue where model='tag-audience-map'",
        )
      )[0].n,
      2,
    );
    const before = {
      venues: await query('select * from public.venues order by id'),
      queue: await query('select * from public.entity_review_queue order by id'),
      registry: await query('select * from public.review_field_registry order by field'),
    };
    await sql(
      readFileSync(
        'supabase/migrations/99991798839993_guard_venue_audience_proposal_retirement.sql',
        'utf8',
      ),
    );
    check(await query('select * from public.venues order by id'), before.venues);
    check(await query('select * from public.entity_review_queue order by id'), before.queue);
    check(
      await query('select * from public.review_field_registry order by field'),
      before.registry,
    );
    await sql(
      "insert into public.venues values ('00000000-0000-0000-0000-000000000006','{gay,queer}','{}',null,null,'approved','bar',false)",
    );
    for (const expr of ['', '1', '5000', '0', '-1', 'null']) {
      check(
        (await query('select api_private.propose_venue_target_groups(' + expr + ') n'))[0].n,
        0,
      );
    }
    check(await query('select * from public.entity_review_queue order by id'), before.queue);
    check(
      (
        await query(
          "select has_function_privilege('service_role','api_private.propose_venue_target_groups(integer)','EXECUTE') ok",
        )
      )[0].ok,
      true,
    );
    for (const role of ['anon', 'authenticated'])
      check(
        (
          await query(
            "select has_function_privilege('" +
              role +
              "','api_private.propose_venue_target_groups(integer)','EXECUTE') ok",
          )
        )[0].ok,
        false,
      );
    await sql('set role service_role');
    check((await query('select api_private.propose_venue_target_groups() n'))[0].n, 0);
    await sql('reset role');
    await sql(
      readFileSync(
        'supabase/migrations/99991798839993_guard_venue_audience_proposal_retirement.sql',
        'utf8',
      ),
    );
    check(await query('select * from public.entity_review_queue order by id'), before.queue);
    check(
      await query('select * from public.review_field_registry order by field'),
      before.registry,
    );
    assert.equal(checks, 17);
  } finally {
    await db.close();
  }
});

it('retires only the closed-form original cohort, preserving all record fields and audit evidence', async () => {
  const original = readFileSync(
    'supabase/migrations/99991798839993_guard_venue_audience_proposal_retirement.sql',
    'utf8',
  );
  const db = new PGlite();
  try {
    const sql = (s: string) => db.exec(s),
      query = async (s: string) => (await db.query<Record<string, unknown>>(s)).rows;
    let checks = 0;
    const check = (actual: unknown, expected: unknown) => {
      assert.deepEqual(actual, expected);
      checks++;
    };
    const reject = async (
      s: string,
      re = /drift|mismatch|forced audit failure|permission denied/,
    ) => {
      await assert.rejects(() => query(s), re);
      checks++;
    };
    await sql(`create schema api_private;
create role anon; create role authenticated; create role service_role;
grant usage on schema api_private to anon,authenticated,service_role;
create table public.venues(id uuid primary key,target_groups text[],needs_attention boolean,tags text[]);
create table public.entity_review_queue(id uuid primary key,entity_type text,entity_id uuid,field text,proposed_value jsonb,citations jsonb,confidence numeric,model text,status text default 'open' check(status in ('open','approved','rejected','superseded')),reviewer_id uuid, reviewed_at timestamptz,reviewer_note text,created_at timestamptz);
create table public.venue_consensus_audit(id bigint generated always as identity primary key,venue_id uuid,field text,winning_value jsonb,winning_source text,confidence numeric,agreeing_sources text[] not null,conflicting_sources text[] not null default '{}',action text,details jsonb,created_at timestamptz default now());
set timezone='UTC';
insert into venues values ('00000000-0000-0000-0000-000000000001','{}',true,'{gay}'),('00000000-0000-0000-0000-000000000002','{}',false,'{queer}');
insert into entity_review_queue(id,entity_type,entity_id,field,proposed_value,citations,confidence,model,created_at) values
('00000000-0000-0000-0000-000000000011','venue','00000000-0000-0000-0000-000000000001','target_groups','["gay"]','[{"source":"venue tags","tag":"gay","target_group":"gay"}]',0.60,'tag-audience-map','2027-01-01 21:18:46.23792+00'),
('00000000-0000-0000-0000-000000000012','venue','00000000-0000-0000-0000-000000000002','target_groups','["lgbtq"]','[{"source":"venue tags","tag":"queer","target_group":"lgbtq"}]',0.60,'tag-audience-map','2027-01-01 21:18:46.23792+00'),
('00000000-0000-0000-0000-000000000013','venue','00000000-0000-0000-0000-000000000001','amenities','["wifi"]','[{"source":"official url"}]',0.85,'external-source','2027-01-01 21:18:46.23792+00'),
('00000000-0000-0000-0000-000000000014','venue','00000000-0000-0000-0000-000000000002','target_groups','["gay"]','[{"source":"venue tags","tag":"gay","target_group":"gay"}]',0.60,'tag-audience-map','2027-01-01 21:18:47+00');
`);
    const digest = async () =>
      (
        await query(
          `select md5(string_agg(id::text,E'\\n' order by id)) ids,md5(string_agg(md5(concat_ws(E'\\n',id,entity_type,entity_id,field,proposed_value::text,citations::text,confidence,model,created_at::text)),E'\\n' order by id)) content from entity_review_queue where field='target_groups' and model='tag-audience-map' and created_at='2027-01-01 21:18:46.23792+00'`,
        )
      )[0];
    const d = await digest();
    const candidate = original
      .replace('1956;', '2;')
      .replace('451e776404dfa5d5015022333bee5552', String(d.ids))
      .replace('0491e9e5350784b8b104ca24d64c5e5e', String(d.content));
    await sql(candidate);
    const invoke = 'select api_private.retire_unproven_venue_audience_20270101() result';
    const snapshot = async () => ({
      venues: await query('select * from venues order by id'),
      queue: await query('select * from entity_review_queue order by id'),
      audit: await query('select * from venue_consensus_audit order by id'),
    });
    const before = await snapshot();
    const rollbackProbe = async (mutate: string) => {
      await sql('begin');
      await sql(mutate);
      const changed = await snapshot();
      await sql('savepoint attempt');
      await reject(invoke);
      await sql('rollback to attempt');
      check(await snapshot(), changed);
      await sql('rollback');
      check(await snapshot(), before);
    };
    await rollbackProbe(
      "update entity_review_queue set status='rejected' where id='00000000-0000-0000-0000-000000000011'",
    );
    await rollbackProbe(
      "update entity_review_queue set reviewer_note='human review' where id='00000000-0000-0000-0000-000000000011'",
    );
    await rollbackProbe(
      "update entity_review_queue set proposed_value='[1]' where id='00000000-0000-0000-0000-000000000011'",
    );
    await rollbackProbe(
      "update entity_review_queue set citations='{}' where id='00000000-0000-0000-0000-000000000011'",
    );
    await rollbackProbe(
      'update entity_review_queue set citations=\'[{"source":"venue tags","tag":"gay","target_group":"gay","url":"x"}]\' where id=\'00000000-0000-0000-0000-000000000011\'',
    );
    await rollbackProbe(
      "update entity_review_queue set confidence=0.8 where id='00000000-0000-0000-0000-000000000011'",
    );
    await rollbackProbe(
      "delete from entity_review_queue where id='00000000-0000-0000-0000-000000000011'",
    );
    await rollbackProbe(
      "update entity_review_queue set created_at='2027-01-01 21:18:46.23792+00' where id='00000000-0000-0000-0000-000000000014'",
    );
    await rollbackProbe(
      "insert into entity_review_queue select '00000000-0000-0000-0000-000000000015',entity_type,entity_id,field,proposed_value,citations,confidence,model,status,reviewer_id,reviewed_at,reviewer_note,created_at from entity_review_queue where id='00000000-0000-0000-0000-000000000011'",
    );
    await rollbackProbe(
      "insert into venue_consensus_audit(venue_id,field,winning_source,confidence,agreeing_sources,action,details) values ('00000000-0000-0000-0000-000000000001','target_groups','system:tag-audience-map-retirement-20270101',0.6,'{}','no_change','{}')",
    );
    await sql(`create function fail_audit() returns trigger language plpgsql as $$ begin raise exception 'forced audit failure'; end $$;
create trigger fail_audit before insert on venue_consensus_audit for each row execute function fail_audit();`);
    await reject(invoke);
    check(await snapshot(), before);
    await sql('drop trigger fail_audit on venue_consensus_audit;');
    for (const role of ['anon', 'authenticated']) {
      check(
        (
          await query(
            "select has_function_privilege('" +
              role +
              "','api_private.retire_unproven_venue_audience_20270101()','EXECUTE') ok",
          )
        )[0].ok,
        false,
      );
    }
    check(
      (
        await query(
          "select has_function_privilege('service_role','api_private.retire_unproven_venue_audience_20270101()','EXECUTE') ok",
        )
      )[0].ok,
      true,
    );
    await sql('set role service_role');
    check((await query(invoke))[0].result, { retired: 2, already_retired: false, count: 2 });
    await sql('reset role');
    const after = await snapshot();
    check(after.venues, before.venues);
    check(after.queue.slice(2), before.queue.slice(2));
    for (let i = 0; i < 2; i++) {
      const q = after.queue[i],
        b = before.queue[i];
      check(
        { ...q, status: b.status, reviewed_at: b.reviewed_at, reviewer_note: b.reviewer_note },
        b,
      );
      check(q.status, 'superseded');
      check(q.reviewer_id, null);
      check(!!q.reviewed_at, true);
    }
    check(after.audit.length, 2);
    for (const a of after.audit) {
      check(a.action, 'no_change');
      check(a.agreeing_sources, []);
      check(a.winning_source, 'system:tag-audience-map-retirement-20270101');
      check((a.details as { reason: string }).reason, 'unsupported_internal_tag_inference');
    }
    check((await query(invoke))[0].result, { retired: 0, already_retired: true, count: 2 });
    check(await snapshot(), after);
    await sql(
      "begin; update venue_consensus_audit set action='changed' where id=(select min(id) from venue_consensus_audit); savepoint attempt;",
    );
    await reject(invoke);
    await sql('rollback to attempt; rollback;');
    check(await snapshot(), after);
    await sql(
      'begin; delete from venue_consensus_audit where id=(select min(id) from venue_consensus_audit); savepoint attempt;',
    );
    await reject(invoke);
    await sql('rollback to attempt; rollback;');
    check(await snapshot(), after);
    assert.equal(checks, 61);
  } finally {
    await db.close();
  }
});
