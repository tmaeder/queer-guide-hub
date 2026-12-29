import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
const migration = readFileSync(
  'supabase/migrations/99991798536545_event_description_quality_rescan.sql',
  'utf8',
);
it('description cleanup queues the exact stale canonical snapshot and scanner preserves any later rescan token', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
    create schema api_private;create role anon;create role authenticated;create role service_role;
    create table public.events(id uuid primary key, description text,updated_at timestamptz,
      duplicate_of_id uuid,quality_score int,source_receipt text);
    create table api_private.event_quality_cluster_rescan(event_id uuid primary key references events(id),queued_at timestamptz default now() not null);
    create table public.findings(event_id uuid primary key,open_html bool,reviewer text);
    create function api_private.run_event_quality_scan(p_batch integer,p_scope text,p_dry_run boolean)
    returns int language plpgsql security definer set search_path='' as $f$
    declare v_ids uuid[];r record;begin
    select array_agg(id order by id) into v_ids from public.events;
    for r in
    select e.* from public.events e
    join unnest(v_ids) with ordinality u(id, n) on u.id = e.id
    order by u.n
    loop
      if p_dry_run then continue;end if;
      -- Simulate a newly committed queue receipt while this scan is processing
      -- an older snapshot. Its token must survive consumption.
      if current_setting('t.race',true)=r.id::text then
        update api_private.event_quality_cluster_rescan set queued_at=queued_at+interval '1 second' where event_id=r.id;
      end if;
      if current_setting('t.race_new',true)=r.id::text then
        insert into api_private.event_quality_cluster_rescan(event_id) values(r.id) on conflict do nothing;
      end if;
      update public.findings set open_html=(r.description~*'<[a-z][^>]*>') where event_id=r.id;
      update public.events set quality_score=99 where id=r.id;
    delete from api_private.event_quality_cluster_rescan where event_id=r.id;
    end loop;return 1;end $f$;
    grant update(description,updated_at,quality_score) on public.events to authenticated;
    grant select on public.events to authenticated;
    alter table public.events enable row level security;
    create policy own_fixture on public.events to authenticated using (true) with check (true);
    revoke all on api_private.event_quality_cluster_rescan from public,anon,authenticated;
    `);
    const id = (n: number) => `ff000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
    for (let n = 1; n <= 6; n++) {
      await db.query('insert into events values($1,$2,$3,$4,0,$5)', [
        id(n),
        '<p>Verified text</p>',
        '2027-01-01T10:00:00Z',
        n === 4 ? id(1) : null,
        'immutable receipt',
      ]);
      await db.query('insert into findings values($1,true,$2)', [id(n), 'existing reviewer']);
    }
    await db.exec(migration);
    await db.exec(migration);
    expect(
      (await db.query('select count(*)::int n from api_private.event_quality_cluster_rescan'))
        .rows[0],
    ).toEqual({ n: 0 });
    // Real authenticated/RLS write succeeds through the fixed trigger, with
    // no direct queue or helper privilege and no source/timestamp mutation.
    await db.exec('set role authenticated');
    await db.query('update events set description=$1 where id=$2', ['Verified text', id(1)]);
    await expect(
      db.query('select * from api_private.event_quality_cluster_rescan'),
    ).rejects.toThrow(/permission denied/);
    await expect(
      db.query('select api_private.enqueue_event_description_quality_rescan()'),
    ).rejects.toThrow(/permission denied/);
    await db.exec('reset role');
    const token = async (n: number) =>
      (
        await db.query<{ queued_at: string }>(
          'select queued_at::text from api_private.event_quality_cluster_rescan where event_id=$1',
          [id(n)],
        )
      ).rows[0]?.queued_at;
    const first = await token(1);
    expect(first).toBeDefined();
    await db.query('update events set description=$1 where id=$2', ['Verified text', id(1)]);
    await db.query('update events set quality_score=22 where id=$1', [id(1)]);
    expect(await token(1)).toBe(first);
    await db.query('update events set description=$1 where id=$2', ['Verified edited text', id(1)]);
    expect(await token(1)).not.toBe(first);
    expect(
      (await db.query('select updated_at::text,source_receipt from events where id=$1', [id(1)]))
        .rows[0],
    ).toEqual({ updated_at: '2027-01-01 10:00:00+00', source_receipt: 'immutable receipt' });
    await db.query('update events set description=$1,updated_at=$3 where id=$2', [
      'New timestamp',
      id(2),
      '2027-01-01T11:00:00Z',
    ]);
    await db.query('update events set description=$1 where id=$2', ['Duplicate alias', id(4)]);
    expect(await token(2)).toBeUndefined();
    expect(await token(4)).toBeUndefined();
    await db.query('update events set description=$1 where id=$2', ['Cleanup target', id(3)]);
    expect(await token(3)).toBeDefined();
    // A dry run never consumes pending rescan evidence.
    await db.query("select api_private.run_event_quality_scan(10,'recent',true)");
    expect(await token(1)).toBeDefined();
    // Keep newer tokens (including one not visible at loop selection); clear
    // only the observed, unchanged queue item. Quality-score writes do not loop.
    await db.query("select set_config('t.race',$1,false),set_config('t.race_new',$2,false)", [
      id(1),
      id(5),
    ]);
    await db.query("select api_private.run_event_quality_scan(10,'recent',false)");
    expect(await token(1)).toBeDefined();
    expect(await token(5)).toBeDefined();
    expect(await token(3)).toBeUndefined();
    expect(
      (await db.query('select open_html,reviewer from findings where event_id=$1', [id(1)]))
        .rows[0],
    ).toEqual({ open_html: false, reviewer: 'existing reviewer' });
    await db.exec("select set_config('t.race','',false),set_config('t.race_new','',false)");
    await db.query("select api_private.run_event_quality_scan(10,'recent',false)");
    expect(
      (await db.query('select count(*)::int n from api_private.event_quality_cluster_rescan'))
        .rows[0],
    ).toEqual({ n: 0 });
  } finally {
    await db.close();
  }
}, 30000);

