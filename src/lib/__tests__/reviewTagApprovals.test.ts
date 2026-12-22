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
 create table admin_review_sources(queue_key text,view_name name,active boolean);
 insert into admin_review_sources values('tags','triage_src_tags',true);
 create view triage_src_tags as select id,metadata from tag_suggestions where status='pending';
 create function reconcile_admin_review_cases(text,uuid[]) returns integer language sql as 'select 0';
 insert into venues values(md5('venue')::uuid,'{existing}','{"tagging_v1":{"previous_tags":[],"evidence":{"existing":"keep"}}}');
 insert into unified_tags select md5(n::text)::uuid,'slug'||n,'active',null,'concept',0 from generate_series(1,3)n;
 insert into tag_suggestions select id,md5('venue')::uuid,'venue',id,'{"context":"reviewed"}','pending' from unified_tags;
 insert into unified_tag_assignments values(md5('1')::uuid,md5('venue')::uuid,'venues','legacy',null,null,null);
 set test.admin='no';
 set app.entity_tag_sync='off';
 ${group}`);
    await db.exec(migration('99991797940108_review_tag_approvals'));
    await db.exec(migration('99991797971342_review_resolved_tag_checks'));
    const lookup = () => db.query("select admin_review_item('tags',md5('1')::uuid) as item");
    expect((await lookup()).rows).toMatchObject([{ item: { metadata: { context: 'reviewed' } } }]);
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
    // Resolved items no longer open the evidence view. Remapped sources still do.
    await db.exec('alter view triage_src_tags rename to replacement_tags');
    expect((await lookup()).rows).toEqual([{ item: null }]);
    await db.exec(`create or replace view replacement_tags as select id,metadata from tag_suggestions;
    update admin_review_sources set view_name='replacement_tags'`);
    expect((await lookup()).rows).toMatchObject([{ item: { metadata: { context: 'reviewed' } } }]);
    await db.exec('update admin_review_sources set active=false');
    expect((await lookup()).rows).toEqual([{ item: null }]);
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

it('reads authorized group rows once and preserves ordered evidence', async () => {
  const db = new PGlite();
  try {
    const source = migration('99991797422424_review_grouped_proposals');
    const spec = source.slice(
      source.indexOf('create function api_private.review_proposal_group_spec('),
      source.indexOf('create function api_private.review_proposal_group_title('),
    );
    const members = source.slice(
      source.indexOf('create function api_private.review_proposal_group_members('),
      source.indexOf('create function api_private.get_admin_review_group_details('),
    );
    await db.exec(`
      create schema api_private;
      create table admin_review_sources(queue_key text,view_name text,active boolean);
      insert into admin_review_sources values ('tags','triage_src_tags',true),('quality-city','forbidden',true);
      create function admin_review_authorized_source_keys() returns text[] language sql as $$select array['tags']$$;
      create table ai_suggestions(id uuid);
      create table entity_review_queue(id uuid);
      create table unified_tags(id uuid,name text,status text,merged_into_id uuid,entity_kind text);
      insert into unified_tags values(md5('tag')::uuid,'Music','active',null,'concept');
      create table tag_suggestions(id uuid,entity_id uuid,entity_table text,reason text);
      insert into tag_suggestions select md5(n::text)::uuid,md5(case when n=4 then 'other' else 'event' end)::uuid,
        case when n=3 then 'venue' else 'event' end,'evidence' from generate_series(1,4)n;
      create view triage_src_tags as select *, 'tags'::text queue_type,jsonb_build_object('tag_id',md5('tag')::uuid) meta from tag_suggestions;
      create function admin_review_item(text,uuid) returns jsonb language sql stable as $$select to_jsonb(u) from public.triage_src_tags u where id=$2$$;
      ${spec}
      ${members}
    `);
    const read = async () =>
      (
        await db.query<{ items: unknown[] }>(
          `select api_private.review_proposal_group_members(api_private.review_proposal_group_spec(to_jsonb(u))) items from triage_src_tags u where id=md5('1')::uuid`,
        )
      ).rows[0].items;
    const before = await read();
    expect(before).toHaveLength(2);
    expect(before[0]).toMatchObject({
      meta: { group_tag: { name: 'Music' }, group_source: { reason: 'evidence' } },
    });
    await db.exec(migration('99991797960045_review_group_member_reads'));
    await db.exec('drop function admin_review_item(text,uuid)');
    expect(await read()).toEqual(before);
    await db.exec('update admin_review_sources set active=false');
    expect(await read()).toEqual([]);
  } finally {
    await db.close();
  }
}, 30000);

it('records rejected imports without rewriting unrelated tags, but keeps cleanup and evidence writes', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated;
      create schema api_private; create schema auth;
      create function auth.uid() returns uuid language sql as $$select md5('staff')::uuid$$;
      create table tag_suggestions(id int, entity_id uuid, entity_type text, tag_id uuid, status text, reviewed_by uuid, metadata jsonb);
      create table unified_tags(id uuid, slug text);
      create table entity_tag_rules(tag_id uuid);
      create table unified_tag_assignments(entity_id uuid, tag_id uuid, entity_type text);
      create table venue_tag_assignments(venue_id uuid, tag_id uuid);
      create table venues(id uuid, tags text[], enrichment_status jsonb);
      create table organizations(like venues);
      create table writes(id uuid);
      create function track_write() returns trigger language plpgsql as $t$
        begin insert into public.writes values(new.id); return new; end $t$;
      create trigger track after update on venues for each row execute function track_write();
      create trigger track after update on organizations for each row execute function track_write();
      insert into unified_tags values(md5('tag')::uuid,'music');
      insert into tag_suggestions select n,md5(n::text)::uuid,case when n in (2,5) then 'organization' else 'venue' end,
        md5('tag')::uuid,'pending',null,'{"origin":"imported-tag"}' from generate_series(1,8)n;
      insert into venues select entity_id,case when id=3 then array['keep','music'] else array['keep'] end,
        case when id=6 then '{"tagging_v1":{"previous_tags":[],"evidence":{"music":{}}}}'::jsonb
        else '{"tagging_v1":{"previous_tags":[]}}'::jsonb end from tag_suggestions where entity_type='venue';
      insert into organizations select entity_id,array['keep'],'{"tagging_v1":{"previous_tags":[]}}' from tag_suggestions where entity_type='organization';
      insert into venue_tag_assignments values(md5('4')::uuid,md5('tag')::uuid);
      insert into unified_tag_assignments values(md5('5')::uuid,md5('tag')::uuid,'organization');
    `);
    await db.exec(migration('99991797977350_review_skip_absent_imported_tags'));
    await db.exec(`
      create trigger review_changed after update of status on tag_suggestions for each row execute function api_private.entity_tag_review_changed();
      update tag_suggestions set status='rejected',reviewed_by=auth.uid() where id<=6;
      update tag_suggestions set status='rejected' where id=7;
      insert into entity_tag_rules values(md5('tag')::uuid);
      update tag_suggestions set status='rejected',reviewed_by=auth.uid() where id=8;
    `);
    expect(
      (await db.query("select count(*)::int n from tag_suggestions where status='rejected'")).rows,
    ).toEqual([{ n: 8 }]);
    expect(
      (
        await db.query<{ id: number }>(
          'select s.id from tag_suggestions s join writes w on s.entity_id=w.id order by s.id',
        )
      ).rows.map((r) => r.id),
    ).toEqual([3, 4, 5, 6, 7, 8]);
    expect((await db.query("select tags from venues where id=md5('3')::uuid")).rows).toEqual([
      { tags: ['keep'] },
    ]);
  } finally {
    await db.close();
  }
}, 30000);
