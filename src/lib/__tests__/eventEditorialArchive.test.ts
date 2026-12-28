import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { expect, it } from 'vitest';

const migration = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/99991798481900_event_editorial_archive.sql'),
  'utf8',
);
const id = (n: number) => '00000000-0000-0000-0000-' + String(n).padStart(12, '0');

it('editorial event archive preserves organizer state and linked records, hides until exact reviewed restore', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
create schema auth; create schema api_private;
create role anon; create role authenticated; create role service_role;
grant usage on schema auth,api_private to anon,authenticated;
create type public.app_role as enum('admin','moderator','editor');
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('fixture.user',true),'')::uuid$$;
create function api_private.has_any_role_jwt(public.app_role[]) returns boolean language sql stable as $$select coalesce(current_setting('fixture.staff',true),'')='yes'$$;
create function public.assert_admin_or_internal() returns void language plpgsql as $$begin if not api_private.has_any_role_jwt(array['admin']::public.app_role[]) then raise exception 'staff required'; end if;end$$;
create table public.events(id uuid primary key,review_status text default 'approved',is_public boolean not null default true,
 seo_indexable boolean not null default true,status text default 'active',liveness_status text not null default 'live',
 duplicate_of_id uuid,created_by uuid,group_id uuid,updated_at timestamptz default now());
create table public.admin_lifecycle_audit(id bigserial primary key,entity_type text,entity_id uuid,action text,actor uuid,
 reason text,details jsonb,created_at timestamptz default now());
create table public.event_sources(id uuid primary key,event_id uuid references events(id));
create table public.event_attendees(id uuid primary key,event_id uuid references events(id));
create table public.trip_items(id uuid primary key,event_id uuid references events(id));
create table public.search_documents(event_id uuid primary key references events(id));
create function public.fixture_event_search() returns trigger language plpgsql as $$begin
 delete from public.search_documents where event_id=new.id;
 if new.is_public and new.review_status is distinct from 'archived' and new.status='active'
 then insert into public.search_documents values(new.id);end if;return new;end$$;
create trigger fixture_event_search after insert or update of is_public,review_status,status on public.events
 for each row execute function public.fixture_event_search();
create function public._existence_apply_archive(text,uuid,text,jsonb,uuid) returns bigint language plpgsql as $$begin raise exception 'Manual archive must not invoke liveness cancellation';end$$;
create function public._existence_apply_reopen(text,uuid,uuid) returns boolean language plpgsql as $$begin raise exception 'Manual restore must not invoke liveness reopen';end$$;
alter table public.events enable row level security;
grant select on public.events to anon,authenticated;
create policy event_read on public.events for select using(true);
create policy event_public_anon on public.events as restrictive for select to anon using(is_public);
create policy event_public_member on public.events as restrictive for select to authenticated using(
 is_public or created_by=auth.uid() or api_private.has_any_role_jwt(array['admin']::public.app_role[]));

create function api_private.archive_entity(p_type text,p_id uuid,p_reason text) returns jsonb language plpgsql security definer as $$
declare v_actor uuid:=auth.uid();v_result jsonb;
begin
 perform public.assert_admin_or_internal();
 case p_type
    when 'event' then
      perform public._existence_apply_archive('event', p_id, coalesce(p_reason, 'admin archive'), '{}'::jsonb, v_actor);
      v_result := jsonb_build_object('archived', true);
    else raise exception 'unsupported';end case;
 insert into public.admin_lifecycle_audit(entity_type,entity_id,action,actor,reason,details)
 values(p_type,p_id,'archive',v_actor,p_reason,v_result);
 return v_result;
end$$;
create function api_private.restore_entity(p_type text,p_id uuid) returns jsonb language plpgsql security definer as $$
declare v_actor uuid:=auth.uid();v_result jsonb;
begin
 perform public.assert_admin_or_internal();
 case p_type
    when 'event' then
      v_result := jsonb_build_object('restored', public._existence_apply_reopen('event', p_id, v_actor));
    else raise exception 'unsupported';end case;
 insert into public.admin_lifecycle_audit(entity_type,entity_id,action,actor,details)
 values(p_type,p_id,'restore',v_actor,v_result);
 return v_result;
end$$;
create function api_private.geo_cms_record(uuid) returns bigint language sql stable as $$
 select count(*) from events e where e.duplicate_of_id is null and e.status is distinct from 'cancelled'
$$;

`);
    await db.exec(migration);
    await db.exec(migration);
    await db.query('insert into events(id,seo_indexable) values($1,false)', [id(1)]);
    await db.query("insert into events(id,status) values($1,'cancelled')", [id(2)]);
    await db.query("insert into events(id,review_status,is_public) values($1,'archived',false)", [
      id(3),
    ]);
    await db.query('insert into events(id,is_public,created_by) values($1,false,$2)', [
      id(4),
      id(44),
    ]);
    await db.query('insert into events(id) values($1)', [id(5)]);
    for (const [n, table] of [
      [101, 'event_sources'],
      [102, 'event_attendees'],
      [103, 'trip_items'],
    ] as const) {
      await db.query('insert into ' + table + ' values($1,$2)', [id(n), id(1)]);
    }
    await db.exec("select set_config('fixture.staff','yes',false)");
    const archive = async (n: number) =>
      (
        await db.query<{ result: Record<string, unknown> }>(
          "select api_private.archive_entity('event',$1,'Wrong import') result",
          [id(n)],
        )
      ).rows[0].result;
    const restore = async (n: number) =>
      (
        await db.query<{ result: Record<string, unknown> }>(
          "select api_private.restore_entity('event',$1) result",
          [id(n)],
        )
      ).rows[0].result;
    const event = async (n: number) =>
      (
        await db.query(
          'select review_status,status,liveness_status,is_public,seo_indexable from events where id=$1',
          [id(n)],
        )
      ).rows[0];
    expect(await archive(1)).toMatchObject({
      archived: true,
      prev_is_public: true,
      prev_seo_indexable: false,
    });
    expect(await event(1)).toEqual({
      review_status: 'archived',
      status: 'active',
      liveness_status: 'live',
      is_public: false,
      seo_indexable: false,
    });
    expect(
      (await db.query('select event_id from search_documents where event_id=$1', [id(1)])).rows,
    ).toEqual([]);
    expect(await archive(1)).toMatchObject({ already_archived: true });
    expect(
      (
        await db.query('select count(*)::int n from admin_lifecycle_audit where entity_id=$1', [
          id(1),
        ])
      ).rows[0],
    ).toEqual({ n: 1 });
    for (const table of ['event_sources', 'event_attendees', 'trip_items']) {
      expect((await db.query('select event_id from ' + table)).rows).toEqual([{ event_id: id(1) }]);
    }
    expect(await archive(2)).toMatchObject({ archived: true });
    expect(await event(2)).toMatchObject({
      review_status: 'archived',
      status: 'cancelled',
      is_public: false,
    });
    expect(await restore(2)).toMatchObject({ restored: true });
    expect(await event(2)).toMatchObject({
      review_status: 'approved',
      status: 'cancelled',
      is_public: true,
    });
    // A legacy editorial archive without a reviewed snapshot must not publish.
    await expect(restore(3)).rejects.toThrow('No reviewed editorial archive snapshot');
    expect(await event(3)).toMatchObject({ review_status: 'archived', is_public: false });
    // Legitimate organizer changes while hidden survive restore.
    await db.query(
      "update events set status='postponed',seo_indexable=true,is_public=true where id=$1",
      [id(1)],
    );
    expect(await event(1)).toMatchObject({
      status: 'postponed',
      is_public: false,
      seo_indexable: false,
    });
    expect(await restore(1)).toMatchObject({ restored: true });
    expect(await event(1)).toEqual({
      review_status: 'approved',
      status: 'postponed',
      liveness_status: 'live',
      is_public: true,
      seo_indexable: false,
    });
    expect(await archive(4)).toMatchObject({ archived: true, prev_is_public: false });
    await db.exec(
      "select set_config('fixture.user','00000000-0000-0000-0000-000000000044',false);select set_config('fixture.staff','no',false);set role authenticated",
    );
    expect((await db.query('select id from events where id=$1', [id(4)])).rows).toEqual([]);
    await db.exec("select set_config('fixture.staff','yes',false)");
    expect((await db.query('select id from events where id=$1', [id(4)])).rows).toEqual([
      { id: id(4) },
    ]);
    expect(
      (
        await db.query(
          "select has_function_privilege('authenticated','api_private.archive_event_editorial(uuid)','EXECUTE') as allowed",
        )
      ).rows[0],
    ).toEqual({ allowed: false });
    await db.exec('reset role');
    expect(await restore(4)).toMatchObject({ restored: true, is_public: false });
    // Unexpected status modification rolls back the entire archive.
    await db.exec(`
      create function public.fixture_bad_archive() returns trigger language plpgsql as $$begin
        if new.id='00000000-0000-0000-0000-000000000005' and new.review_status='archived' then new.status:='cancelled';end if;return new;end$$;
      create trigger aaa_fixture_bad_archive before update on events for each row execute function public.fixture_bad_archive();
    `);
    await expect(archive(5)).rejects.toThrow('Event editorial archive postcondition failed');
    expect(await event(5)).toMatchObject({
      review_status: 'approved',
      status: 'active',
      is_public: true,
    });
    expect(
      (await db.query('select api_private.geo_cms_record($1)::int n', [id(1)])).rows[0],
    ).toEqual({ n: 4 });
  } finally {
    await db.close();
  }
});
