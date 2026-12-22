import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const migration = (name: string) => readFileSync('supabase/migrations/' + name + '.sql', 'utf8');

it('batches selected tag writes after checking group, roles and canonical tags', async () => {
  const db = new PGlite();
  try {
    const source = migration('99991797422424_review_grouped_proposals');
    const group = source.slice(
      source.indexOf('create function api_private.decide_admin_review_group('),
      source.indexOf('create function api_private.get_admin_review_group_for_item('),
    );
    await db.exec(`
 create schema api_private;
 create schema auth;
 create role anon; create role authenticated; create role service_role;
 create type app_role as enum ('admin','moderator','editor');
 create function auth.uid() returns uuid language sql as 'select md5(''admin'')::uuid';
 create function has_any_role_jwt(app_role[]) returns boolean language sql as 'select true';
 create function has_role_jwt(app_role) returns boolean language sql as 'select current_setting(''test.admin'')=''yes''';
 create table ai_suggestions(id uuid);
 create table tag_suggestions(id uuid primary key,entity_id uuid,entity_type text,tag_id uuid,metadata jsonb,status text,reviewed_by uuid,reviewed_at timestamptz);
 create table unified_tags(id uuid primary key,slug text,status text,merged_into_id uuid,entity_kind text,usage_count int);
 create table unified_tag_assignments(tag_id uuid,entity_id uuid,entity_type text,assignment_source text,assignment_context text,evidence jsonb,reviewed_at timestamptz,unique(tag_id,entity_id,entity_type));
 create table venue_tag_assignments(venue_id uuid,tag_id uuid,unique(venue_id,tag_id));
 create table admin_review_decisions(queue_key text,item_id uuid,actor_id uuid,decision text);
 create table venues(id uuid primary key,tags text[],enrichment_status jsonb);
 create table events(like venues); create table organizations(like venues);
 create table writes(id uuid);
 create function track_write() returns trigger language plpgsql as $t$
 begin
 if current_setting('app.entity_tag_sync',true) is distinct from 'on' then raise exception 'unexpected classification'; end if;
 insert into public.writes values(new.id);
 return new;
 end $t$;
 create trigger track after update on venues for each row execute function track_write();
 create function api_private.get_admin_review_group_details(uuid) returns jsonb language sql as $t$
 select jsonb_build_object('spec',jsonb_build_object('kind','tags','table','venues','entity_id',$1),
 'fingerprint','current','members',jsonb_agg(jsonb_build_object('queue_type','tags','id',id))) from public.tag_suggestions where entity_id=$1 and status='pending'
 $t$;
 create function admin_review_action(text,uuid,text,text,boolean,jsonb) returns jsonb language plpgsql as $t$
 begin
 if $3<>'reject' then raise exception 'unexpected fallback'; end if;
 update public.tag_suggestions set status='rejected' where id=$2;
 return '{"ok":true}';
 end $t$;
 create function admin_review_item(text,uuid) returns jsonb language sql as 'select to_jsonb(s) from public.tag_suggestions s where s.id=$2 and status=''pending''';
 create function reconcile_admin_review_cases(text,uuid[]) returns integer language sql as 'select 0';
 insert into venues values(md5('venue')::uuid,'{existing}','{"tagging_v1":{"previous_tags":[],"evidence":{"existing":"keep"}}}');
 insert into unified_tags select md5(n::text)::uuid,'slug'||n,'active',null,'concept',0 from generate_series(1,3)n;
 insert into tag_suggestions select id,md5('venue')::uuid,'venue',id,'{"context":"reviewed"}','pending' from unified_tags;
 insert into unified_tag_assignments values(md5('1')::uuid,md5('venue')::uuid,'venues','legacy',null,null,null);
 set test.admin='no';
 set app.entity_tag_sync='off';
 ${group}`);
    await db.exec(migration('99991797940108_review_tag_approvals'));
    const decide = (fp = 'current') =>
      db.query(
        `select api_private.decide_admin_review_group(md5('venue')::uuid,$1,array['tags:'||md5('1')::uuid,'tags:'||md5('2')::uuid],'approve')`,
        [fp],
      );
    await expect(decide('old')).rejects.toThrow(/changed/);
    await expect(decide()).rejects.toThrow(/Admin access/);
    await db.exec(
      "set test.admin='yes'; update unified_tags set status='merged' where slug='slug2'",
    );
    await expect(decide()).rejects.toThrow(/changed/);
    await db.exec("update unified_tags set status='active';");
    await db.exec('alter table admin_review_decisions add constraint fail_audit check (false)');
    await expect(decide()).rejects.toThrow(/fail_audit/);
    expect((await db.query('select count(*)::int n from writes')).rows).toEqual([{ n: 0 }]);
    await db.exec('alter table admin_review_decisions drop constraint fail_audit');
    await decide();
    expect(
      (
        await db.query(`select tags,enrichment_status#>>'{tagging_v1,evidence,existing}' evidence,
 current_setting('app.entity_tag_sync') sync,(select count(*)::int from writes) writes from venues`)
      ).rows,
    ).toEqual([{ tags: ['existing', 'slug1', 'slug2'], evidence: 'keep', sync: 'off', writes: 1 }]);
    expect(
      (
        await db.query(`select (select count(*)::int from unified_tag_assignments where assignment_source='manual' and entity_type='venues' and assignment_context='reviewed') manual,
 (select count(*)::int from venue_tag_assignments) mirrors,(select count(*)::int from tag_suggestions where status='rejected') rejected,
 (select count(*)::int from unified_tags where usage_count=1) used,
 (select count(*)::int from admin_review_decisions where decision='approve' and actor_id=auth.uid()) audits`)
      ).rows,
    ).toEqual([{ manual: 2, mirrors: 2, rejected: 1, used: 2, audits: 2 }]);
    for (const kind of ['event', 'organization']) {
      await db.exec(`insert into ${kind}s values(md5('${kind}')::uuid,null,'{}');
        insert into tag_suggestions values(md5('${kind}')::uuid,md5('${kind}')::uuid,'${kind}',md5('1')::uuid,null,'pending');`);
      const apply = () =>
        db.query(
          `select api_private.apply_review_tag_approvals('${kind}s',md5('${kind}')::uuid,array[md5('${kind}')::uuid]) applied`,
        );
      expect((await apply()).rows).toEqual([{ applied: false }]);
      await db.exec(`update ${kind}s set enrichment_status='{"tagging_v1":{"previous_tags":[]}}'`);
      expect((await apply()).rows).toEqual([{ applied: true }]);
      expect((await db.query(`select tags from ${kind}s`)).rows).toEqual([{ tags: ['slug1'] }]);
    }
  } finally {
    await db.close();
  }
}, 30000);
