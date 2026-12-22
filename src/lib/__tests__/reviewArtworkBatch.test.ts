import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const migration = (name: string) => readFileSync('supabase/migrations/' + name + '.sql', 'utf8');

it('accepts selected artwork atomically and keeps audit records and remaining issues', async () => {
  const db = new PGlite();
  try {
    const original = migration('20261021175220_review_ready_cases_and_research');
    const decision = original
      .slice(
        original.indexOf('create function public.decide_admin_review_case('),
        original.indexOf('create function public.reconcile_admin_review_cases('),
      )
      .replace('public.decide_admin_review_case', 'api_private.decide_admin_review_case');
    await db.exec(`
 create schema api_private;
 create schema auth;
 create type app_role as enum ('admin');
 create function auth.uid() returns uuid language sql as 'select md5(''actor'')::uuid';
 create function public.has_role_jwt(app_role) returns boolean language sql as 'select true';
 create function public.assert_admin_or_internal() returns void language sql as 'select 1';
 create function public.review_case_can_read(text) returns boolean language sql as 'select true';
 create function public.review_case_sources_authorized(jsonb) returns boolean language sql as 'select true';
 create table admin_review_cases(id uuid,active boolean,required_role text,fingerprint text,family text,stage text,members jsonb,item jsonb,updated_at timestamptz);
 create table admin_review_research_jobs(case_id uuid,fingerprint text,outcome jsonb);
 create table venues(id uuid);
 create table events(id uuid, images text[]);
 create table event_quality_issues(id uuid primary key,event_id uuid,issue_code text,status text,severity text,reviewed_at timestamptz,reviewed_by uuid,resolved_at timestamptz,resolution text);
 create table event_quality_current(event_id uuid,open_issue_codes text[]);
 create table admin_review_decisions(queue_key text,item_id uuid,actor_id uuid,decision text,notes text);
 create view admin_review_src_event_quality as select i.id, i.event_id entity_id, jsonb_build_object('evidence',jsonb_build_object('url','art')) meta from event_quality_issues i join events e on e.id=i.event_id where i.status='open';
 insert into events values(md5('event')::uuid,'{art}');
 insert into event_quality_current values(md5('event')::uuid,null);
 insert into event_quality_issues select md5(n::text)::uuid,md5('event')::uuid,'IMAGE_REUSED','open',case when n=2 then 'critical' else 'low' end from generate_series(1,101) n;
 insert into admin_review_cases select md5('case')::uuid,true,'admin','fp','artwork','ready',jsonb_agg(to_jsonb(s)||'{"queue_type":"event-quality"}'),null,null from admin_review_src_event_quality s;
 ${decision}`);
    await db.exec(migration('99991797938057_review_artwork_batch'));
    const save = () =>
      db.exec(`select api_private.decide_admin_review_case(md5('case')::uuid,'fp','reject','reviewed',true,
 jsonb_build_object('member_ids',(select jsonb_agg(md5(n::text)::uuid) from generate_series(1,100)n)))`);
    await expect(save()).rejects.toThrow(/critical/);
    expect(
      (await db.query("select count(*)::int n from event_quality_issues where status='open'")).rows,
    ).toEqual([{ n: 101 }]);
    await db.exec("update event_quality_issues set severity='low'; update events set images='{}'");
    await expect(save()).rejects.toThrow(/artwork is no longer attached/);
    await db.exec("update events set images='{art}'");
    await save();
    expect(
      (
        await db.query(
          "select count(distinct item_id)::int n from admin_review_decisions where queue_key='event-quality' and decision='reject' and notes='reviewed'",
        )
      ).rows,
    ).toEqual([{ n: 100 }]);
    expect(
      (
        await db.query(
          'select active,jsonb_array_length(members) n,open_issue_codes from admin_review_cases cross join event_quality_current',
        )
      ).rows,
    ).toEqual([{ active: true, n: 1, open_issue_codes: ['IMAGE_REUSED'] }]);
  } finally {
    await db.close();
  }
}, 30000);
