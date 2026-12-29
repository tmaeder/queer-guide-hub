import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
const migration = readFileSync(
  'supabase/migrations/99991798536543_protected_venue_tag_human_review.sql',
  'utf8',
);
const id = (n: number) => `ff000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
it('protected venue tag cases route to admin safety review; identity-stale and machine/group/bulk writes fail before assignment', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema api_private;create schema auth;create role anon;create role authenticated;create role service_role;
 create type public.app_role as enum('admin','moderator','editor');
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('t.actor',true),'')::uuid$$;
 create function public.has_role_jwt(public.app_role) returns boolean language sql stable as $$select current_setting('t.role',true)=$1::text$$;
 create function public.review_case_can_read(text) returns boolean language sql stable as $$select public.has_role_jwt('admin') or $1=current_setting('t.role',true)$$;
 create table venues(id uuid primary key,duplicate_of_id uuid,review_status text default 'approved',seo_indexable bool default true,closed_at timestamptz,closed_on date,closure_status text default 'open',safety_gated bool default false,gated_location_private bool default false,category text default 'bar',country_id uuid,city_id uuid,sensitivity_flags jsonb,booking_url text,website text,tags text[]);
 create function public.venue_is_safety_gated(uuid,uuid,text,jsonb) returns boolean language sql stable as $$select coalesce($4 @> '{"keep_cruising_gate":true}',false)$$;
 create function public.is_private_host_listing(text,text) returns boolean language sql immutable as $$select coalesce($1 like 'https://airbnb.com/rooms/%',false) or coalesce($2 like 'https://airbnb.com/rooms/%',false)$$;
 create table tag_suggestions(id uuid primary key,entity_type text,entity_id uuid,tag_id uuid,status text default 'pending',confidence numeric,suggested_tag_name text,suggested_name text,source text,reason text,ai_model text,created_at timestamptz default now(),metadata jsonb,reviewed_by uuid);
 create table unified_tags(id uuid primary key,name text,usage_count integer,slug text);
 create table unified_tag_assignments(tag_id uuid,entity_id uuid,entity_type text);
 create table admin_review_decisions(item_id uuid,actor_id uuid,decision text);
 create table admin_review_sources(queue_key text,active bool,min_role text,view_name text);
 create table admin_review_cases(id uuid primary key,item jsonb,fingerprint text);
 create table projection_log(stage text);
 insert into admin_review_sources values('tags',true,'moderator','triage_src_tags');insert into unified_tags values('${id(99)}','Fixture tag',0,'fixture');
 create function public.refresh_admin_review_worklist() returns jsonb language plpgsql as $f$
 declare d text;result jsonb;
 begin
 -- %L::text min_role from public.%I u
 select format('select jsonb_agg(to_jsonb(x)) from (select u.id,u.meta,u.risk_flags,%L::text min_role from public.%I u) x',r.min_role,r.view_name) into d from admin_review_sources r where r.queue_key='tags';execute d into result;return result;end $f$;
 create function api_private.review_proposal_group_spec(p_item jsonb) returns jsonb language plpgsql immutable as $f$
 declare q text:=p_item->>'queue_type';m jsonb:=p_item->'meta';t text:=p_item->>'entity_table';kind text;
 begin
 if q='tags' and m->>'tag_id' is not null and t<>'unified_tags' then kind:='tags';end if;return jsonb_build_object('kind',kind);end $f$;
 create function api_private.admin_review_human_reason(p_source_keys text[],p_item jsonb,p_read_risk text,p_work_stage text,p_escalated bool) returns text language sql immutable as $f$
 select case when p_work_stage='research' then null when p_read_risk='safety' then 'safety' end
 $f$;
 create function api_private.assert_jev_internal() returns void language plpgsql as $f$begin return;end$f$;
 -- Exact post-Lila staging block fixture: the protected-tag patch must retain
 -- this separate earlier migration's staging branch and blocker unchanged.
 create function api_private.lila_programme_occurrence_hold(p_id uuid) returns jsonb language sql stable as $$select case when p_id='${id(77)}' then '{"reason":"lila_programme_occurrence_requires_identity_review"}'::jsonb else null end$$;
 create function api_private.jev_context(p_case uuid,p_lock boolean default false) returns jsonb language plpgsql as $f$
 declare c public.admin_review_cases;q text;s jsonb;rawrel jsonb;full_input jsonb:='{}';
 begin select * into c from public.admin_review_cases where id=p_case;
 q:=c.item->>'queue_type';
 insert into projection_log values('outer source/record projection');s:=jsonb_build_object('id',c.item->>'id','source_name','festival-programme');
 if q='staging' then
 if (s->>'source_name')='festival-programme' and api_private.lila_programme_occurrence_hold((s->>'id')::uuid) is not null then
  return jsonb_build_object('item',jsonb_build_object('queue_type',q),'record',null,'proposal',null,'related','{}'::jsonb,
    'research',null,'candidates','[]'::jsonb,'urls','[]'::jsonb,'input_hash',md5(c.fingerprint),
    'blocker','lila_programme_occurrence_requires_identity_review');
 end if;
 end if;
 if q='tags' then
  rawrel:=api_private.tag_review_automation_context((c.item->>'id')::uuid,p_lock);
  if rawrel->>'blocker' is not null then
   return jsonb_build_object('item',c.item-'reporter_id','record',null,'proposal',null,'related','{}'::jsonb,
    'research',null,'candidates','[]'::jsonb,'urls','[]'::jsonb,'input_hash',md5(full_input::text),'blocker',rawrel->>'blocker');
  end if;
 end if;return '{"normal":true}'::jsonb;end $f$;
 create function api_private.tag_review_automation_context(p_id uuid,p_lock bool default false) returns jsonb language plpgsql as $f$
 begin
 -- perform api_private.assert_jev_internal();
 perform api_private.assert_jev_internal();
 if current_setting('t.inner_blocker',true)='yes' then return '{"blocker":"protected_review"}'::jsonb;end if;
 insert into projection_log values('inner projection');return '{"normal":true}'::jsonb;end $f$;
 create function api_private.tag_review_automation_context(p_id uuid,p_lock bool,p_literal bool) returns jsonb language plpgsql as $f$
 begin
 perform api_private.assert_jev_internal();
 insert into projection_log values('literal projection');return '{"normal":true}'::jsonb;end $f$;
 create function api_private.approve_tag_suggestions(p_suggestion_ids uuid[],p_reviewer_id uuid default null) returns int language plpgsql as $f$
 declare suggestion record;n int:=0;
 begin if not public.has_role_jwt('admin') then raise exception 'unauthorized';end if;
 for suggestion in select * from tag_suggestions s where s.id=any(p_suggestion_ids) and s.status='pending' order by s.id loop
    INSERT INTO public.unified_tag_assignments (tag_id, entity_id, entity_type) values(suggestion.tag_id,suggestion.entity_id,suggestion.entity_type);
    update tag_suggestions set status='approved',reviewed_by=p_reviewer_id where id=suggestion.id;n:=n+1;
 end loop;return n;end $f$;
 create function api_private.triage_action(p_item_id uuid,p_queue_type text,p_action text,p_user_id uuid,p_notes text,p_canned_slug text,p_notify bool,p_confirm bool,p_payload jsonb) returns jsonb language plpgsql as $f$
 begin case p_queue_type
    WHEN 'tags' THEN
      IF p_action = 'approve' THEN
       perform api_private.approve_tag_suggestions(array[p_item_id],p_user_id);
      elsif p_action='reject' then update tag_suggestions set status='rejected',reviewed_by=p_user_id where id=p_item_id;
       insert into admin_review_decisions values(p_item_id,p_user_id,'reject');end if;
 else null;end case;return '{"ok":true}'::jsonb;end $f$;
 create function api_private.apply_review_tag_approvals(p_table text,p_entity uuid,p_ids uuid[]) returns bool language plpgsql as $f$
 declare kind text:=case when p_table='venues' then 'venue' else null end;
 begin
 if kind is null or coalesce(cardinality(p_ids),0)=0 then return false; end if;
 insert into unified_tag_assignments select tag_id,p_entity,p_table from tag_suggestions where id=any(p_ids);return true;end $f$;
 create function api_private.decide_admin_review_group(p_group_id uuid,p_fingerprint text,p_selected text[],p_action text,p_payload jsonb,p_reviewed_values jsonb) returns jsonb language plpgsql as $f$
 declare spec jsonb:=jsonb_build_object('kind','tags','table','venues');target_id uuid:=p_group_id;locked_count int;
 begin perform 1 from venues where id=target_id for update;
 get diagnostics locked_count=row_count;
 insert into projection_log values('group decision');return '{"ok":true}'::jsonb;end $f$;
 `);
    for (let n = 1; n <= 18; n++)
      await db.exec(
        `insert into venues(id) values('${id(n)}');insert into tag_suggestions(id,entity_type,entity_id,tag_id,suggested_tag_name) values('${id(20 + n)}','${n === 3 ? 'venues' : 'venue'}','${id(n)}','${id(99)}','Fixture tag');insert into admin_review_cases values('${id(40 + n)}','{"queue_type":"tags","id":"${id(20 + n)}","entity_table":"venues","entity_id":"${id(n)}"}','fingerprint');`,
      );
    await db.exec(
      `update venues set safety_gated=true where id='${id(2)}';update venues set gated_location_private=true where id='${id(3)}';update venues set category='cruising' where id='${id(4)}';update venues set sensitivity_flags='{"keep_cruising_gate":true}' where id='${id(5)}';update venues set review_status='archived' where id='${id(6)}';update venues set duplicate_of_id='${id(1)}' where id='${id(7)}';update venues set booking_url='https://airbnb.com/rooms/123' where id='${id(8)}';delete from venues where id='${id(9)}';
update venues set review_status='pending' where id='${id(10)}';
update venues set review_status='rejected' where id='${id(11)}';
update venues set review_status='draft' where id='${id(12)}';
update venues set review_status=null where id='${id(13)}';
update venues set seo_indexable=false where id='${id(14)}';
update venues set seo_indexable=null where id='${id(15)}';
update venues set closed_at=now() where id='${id(16)}';
update venues set closure_status='permanently_closed' where id='${id(17)}';
update venues set closed_on=current_date where id='${id(18)}';
insert into admin_review_cases values('${id(76)}','{"queue_type":"staging","id":"${id(77)}"}','fingerprint');select set_config('t.role','admin',false);select set_config('t.actor','${id(900)}',false);`,
    );
    await db.exec(migration);
    await db.exec(migration);
    const installed = (
      await db.query<{ definition: string }>(
        "select pg_get_functiondef('api_private.tag_review_automation_context(uuid,boolean)'::regprocedure) definition",
      )
    ).rows[0].definition;
    expect(installed).toContain('-- perform api_private.assert_jev_internal();');
    expect(installed).toContain('if api_private.protected_venue_tag_suggestion(p_id,p_lock)');

    const rows = (
      await db.query<{
        id: string;
        meta: Record<string, unknown>;
        risk_flags: Record<string, unknown>;
      }>('select id,meta,risk_flags from triage_src_tags order by id')
    ).rows;
    expect(rows).toHaveLength(18);
    expect(rows[0].meta).not.toHaveProperty('protected_venue_tag');
    expect(rows[0].risk_flags).toEqual({});
    for (const row of rows.slice(1)) {
      expect(row.meta).toHaveProperty('protected_venue_tag', true);
      expect(row.risk_flags).toMatchObject({
        risk: 'safety',
        requires_confirm: true,
        confirm_rejection: true,
        protected_venue_tag: true,
      });
    }
    const w = (
      await db.query<{ w: Array<{ id: string; min_role: string }> }>(
        'select public.refresh_admin_review_worklist() w',
      )
    ).rows[0].w;
    expect(w.filter((x) => x.min_role === 'admin')).toHaveLength(17);
    expect(w.find((x) => x.id === id(21))?.min_role).toBe('moderator');
    expect(
      (
        await db.query<{ reason: string }>(
          `select api_private.admin_review_human_reason(array['tags'],'{"meta":{"protected_venue_tag":true}}','safety','research',false) reason`,
        )
      ).rows[0].reason,
    ).toBe('safety');
    const item = {
      queue_type: 'tags',
      id: id(22),
      entity_table: 'venues',
      entity_id: id(2),
      meta: { tag_id: id(99), protected_venue_tag: true },
    };
    expect(
      (
        await db.query<{ g: unknown }>('select api_private.review_proposal_group_spec($1) g', [
          item,
        ])
      ).rows[0].g,
    ).toBeNull();
    expect(
      (
        await db.query<{ g: unknown }>('select api_private.review_proposal_group_spec($1) g', [
          { ...item, meta: { tag_id: id(99) } },
        ])
      ).rows[0].g,
    ).toEqual({ kind: 'tags' });
    for (let n = 2; n <= 18; n++) {
      const outer = (
        await db.query<{ c: Record<string, unknown> }>(
          'select api_private.jev_context($1,false) c',
          [id(40 + n)],
        )
      ).rows[0].c;
      expect(outer).toMatchObject({
        blocker: 'protected_review',
        record: null,
        proposal: null,
        urls: [],
        candidates: [],
      });
      expect(outer.item).toEqual({ queue_type: 'tags' });
      for (const fn of [
        'select api_private.tag_review_automation_context($1,false) c',
        'select api_private.tag_review_automation_context($1,true,true) c',
      ])
        expect((await db.query<{ c: unknown }>(fn, [id(20 + n)])).rows[0].c).toEqual({
          blocker: 'protected_review',
        });
    }
    expect((await db.query('select count(*)::int n from projection_log')).rows[0]).toEqual({
      n: 0,
    });
    expect(
      (await db.query<{ c: unknown }>('select api_private.jev_context($1,false) c', [id(76)]))
        .rows[0].c,
    ).toMatchObject({ blocker: 'lila_programme_occurrence_requires_identity_review' });
    expect(
      (await db.query('select api_private.jev_context($1,false) c', [id(41)])).rows[0],
    ).toEqual({ c: { normal: true } });
    await db.exec("select set_config('t.inner_blocker','yes',false)");
    expect(
      (await db.query<{ c: unknown }>('select api_private.jev_context($1,false) c', [id(41)]))
        .rows[0].c,
    ).toMatchObject({
      item: { queue_type: 'tags' },
      blocker: 'protected_review',
      urls: [],
      record: null,
    });
    await db.exec("select set_config('t.inner_blocker','no',false)");
    await db.exec(`revoke all on function public.review_case_sources_authorized(jsonb) from public,anon,authenticated;
      revoke all on function public.review_case_can_read(text) from public,anon,authenticated;
      grant usage on schema api_private to authenticated;
      create function api_private.fixture_staff_read(p_case_id uuid) returns boolean language sql stable security definer set search_path='' as $f$
        select public.review_case_can_read('moderator') and public.review_case_sources_authorized(jsonb_build_array(c.item))
        from public.admin_review_cases c where c.id=p_case_id $f$;
      revoke all on function api_private.fixture_staff_read(uuid) from public,anon;
      grant execute on function api_private.fixture_staff_read(uuid) to authenticated;
      create function public.fixture_staff_read(p_case_id uuid) returns boolean language sql stable set search_path='' as $f$
        select api_private.fixture_staff_read(p_case_id) $f$;
      revoke all on function public.fixture_staff_read(uuid) from public,anon;
      grant execute on function public.fixture_staff_read(uuid) to authenticated;
      select set_config('t.role','moderator',false);set role authenticated;`);
    expect((await db.query('select public.fixture_staff_read($1) ok', [id(41)])).rows[0]).toEqual({
      ok: true,
    });
    for (let n = 2; n <= 18; n++)
      expect(
        (await db.query('select public.fixture_staff_read($1) ok', [id(40 + n)])).rows[0],
      ).toEqual({ ok: false });
    await expect(
      db.query('select api_private.protected_venue_tag_entity($1,$2)', ['venue', id(2)]),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.query('select public.review_case_sources_authorized($1)', [[]]),
    ).rejects.toThrow(/permission denied/);
    await db.exec('reset role');
    // Existing stale cases cannot be read by a moderator even before next refresh.
    await db.exec("select set_config('t.role','moderator',false)");
    expect(
      (
        await db.query<{ ok: boolean }>('select public.review_case_sources_authorized($1) ok', [
          [{ ...item, meta: {} }],
        ])
      ).rows[0].ok,
    ).toBe(false);
    await db.exec("select set_config('t.role','admin',false)");
    expect(
      (
        await db.query<{ ok: boolean }>('select public.review_case_sources_authorized($1) ok', [
          [item],
        ])
      ).rows[0].ok,
    ).toBe(true);
    const approve = (ids: string[], reviewer: string | null) =>
      db.query('select api_private.approve_tag_suggestions($1,$2)', [ids, reviewer]);
    await expect(approve([id(22)], null)).rejects.toThrow(/Protected venue/);
    await expect(approve([id(21), id(22)], id(900))).rejects.toThrow(/Protected venue/);
    expect((await db.query('select count(*)::int n from unified_tag_assignments')).rows[0]).toEqual(
      { n: 0 },
    );
    await expect(
      db.query('select api_private.apply_review_tag_approvals($1,$2,$3)', [
        'venues',
        id(2),
        [id(22)],
      ]),
    ).rejects.toThrow(/Protected venue/);
    for (const action of ['approve', 'reject'])
      await expect(
        db.query('select api_private.decide_admin_review_group($1,$2,$3,$4,$5,$6)', [
          id(2),
          'x',
          [],
          action,
          {},
          {},
        ]),
      ).rejects.toThrow(/individually/);
    const reject = (reviewer: string | null, confirmed: boolean) =>
      db.query('select api_private.triage_action($1,$2,$3,$4,null,null,false,$5,$6)', [
        id(22),
        'tags',
        'reject',
        reviewer,
        confirmed,
        {},
      ]);
    await expect(reject(id(900), false)).rejects.toThrow(/confirmed administrator/);
    await expect(reject(id(901), true)).rejects.toThrow(/confirmed administrator/);
    await db.exec("select set_config('t.role','moderator',false)");
    await expect(reject(id(900), true)).rejects.toThrow(/confirmed administrator/);
    await db.exec(
      "select set_config('t.role','admin',false);select set_config('t.actor','',false)",
    );
    await expect(reject(id(900), true)).rejects.toThrow(/confirmed administrator/);
    await db.exec(`select set_config('t.actor','${id(900)}',false)`);
    await reject(id(900), true);
    expect((await db.query('select * from admin_review_decisions')).rows).toEqual([
      { item_id: id(22), actor_id: id(900), decision: 'reject' },
    ]);
    expect((await db.query('select count(*)::int n from unified_tag_assignments')).rows[0]).toEqual(
      { n: 0 },
    );
    await db.exec(
      `update venues set seo_indexable=false where id='${id(1)}';select set_config('t.role','moderator',false);set role authenticated;`,
    );
    expect((await db.query('select public.fixture_staff_read($1) ok', [id(41)])).rows[0]).toEqual({
      ok: false,
    });
    await db.exec(
      `reset role;update venues set seo_indexable=true where id='${id(1)}';select set_config('t.role','admin',false);`,
    );
    await approve([id(21)], id(900));
    expect((await db.query('select count(*)::int n from unified_tag_assignments')).rows[0]).toEqual(
      { n: 1 },
    );
    // Venue turns private after initial public proposal; fresh locked decision refuses.
    await db.exec(
      `insert into tag_suggestions(id,entity_type,entity_id,tag_id) values('${id(80)}','venue','${id(1)}','${id(99)}');update venues set gated_location_private=true where id='${id(1)}'`,
    );
    await expect(approve([id(80)], id(900))).rejects.toThrow(/Protected venue/);
    expect(
      (await db.query(`select status from tag_suggestions where id='${id(80)}'`)).rows[0],
    ).toEqual({ status: 'pending' });
  } finally {
    await db.close();
  }
}, 30000);

