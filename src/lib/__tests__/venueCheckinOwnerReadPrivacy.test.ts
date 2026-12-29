import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const suffix = '_venue_checkin_owner_read_privacy.sql';
const dir = 'supabase/migrations';
const file = readdirSync(dir)
  .filter((name) => name.endsWith(suffix))
  .sort()
  .at(-1);
if (!file) throw new Error('Missing venue check-in privacy migration');
const migration = readFileSync(`${dir}/${file}`, 'utf8');
const owner = '30000000-0000-0000-0000-000000000001';
const friend = '30000000-0000-0000-0000-000000000002';
const stranger = '30000000-0000-0000-0000-000000000003';
const venue = '20000000-0000-0000-0000-000000000001';
const inserted = '10000000-0000-0000-0000-000000000003';
// Exact previously deployed policy expression and RPC text; identity and admin
// functions are synthetic, deliberately not real auth or member information.
const fixture = `create schema auth; create schema api_private; create role authenticated; create role anon;
create type public.app_role as enum('admin');
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.test_uid',true),'')::uuid$$;
create function public.has_role_jwt(role public.app_role) returns boolean language sql stable as $$select current_setting('app.test_admin',true)='true'$$;
create function api_private.has_role_jwt(role public.app_role) returns boolean language sql stable as $$ select public.has_role_jwt(role) $$;
grant usage on schema auth,api_private to authenticated,anon;
create table public.venue_checkins(id uuid primary key,venue_id uuid not null,user_id uuid not null,checked_in_at timestamptz not null default now(),latitude numeric,longitude numeric,distance_meters numeric,is_public boolean);
create table public.user_relationships(user_id uuid,target_user_id uuid,status text);
grant select on public.user_relationships to authenticated;
alter table public.venue_checkins enable row level security;
create policy "Venue checkins read" on public.venue_checkins for select to authenticated using (((select auth.uid())=user_id) OR api_private.has_role_jwt('admin'::public.app_role) OR (((select auth.uid())<>user_id) AND is_public=true AND EXISTS(SELECT 1 FROM user_relationships ur WHERE (((ur.user_id=(select auth.uid())) AND ur.target_user_id=venue_checkins.user_id) OR (ur.user_id=venue_checkins.user_id AND ur.target_user_id=(select auth.uid()))) AND ur.status='accepted')));
create policy "Venue checkins insert" on public.venue_checkins for insert to authenticated with check((select auth.uid())=user_id);
create policy "Venue checkins update" on public.venue_checkins for update to authenticated using((select auth.uid())=user_id);
create policy "Venue checkins delete" on public.venue_checkins for delete to authenticated using((select auth.uid())=user_id);
grant select,insert,update,delete on public.venue_checkins to authenticated;
revoke select(latitude,longitude) on table public.venue_checkins from authenticated;
insert into public.venue_checkins values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',now(),12.345,67.89,42,true),('10000000-0000-0000-0000-000000000002','20000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',now(),14.345,69.89,32,false);
insert into public.user_relationships values('30000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000002','accepted');CREATE OR REPLACE FUNCTION api_private.get_secure_venue_checkins(venue_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_viewer uuid := auth.uid();
  v_result json;
BEGIN
  IF v_viewer IS NULL THEN
    RETURN '[]'::json;
  END IF;

  SELECT COALESCE(json_agg(row_data), '[]'::json) INTO v_result
  FROM (
    SELECT json_build_object(
      'id', vc.id,
      'venue_id', vc.venue_id,
      'user_id', vc.user_id,
      'checked_in_at', vc.checked_in_at,
      'distance_meters', vc.distance_meters,
      'is_public', vc.is_public,
      'can_view_precise_location', can_view_precise,
      'location_data', CASE WHEN can_view_precise
        THEN json_build_object('latitude', vc.latitude, 'longitude', vc.longitude, 'precise', true)
        ELSE NULL
      END
    ) AS row_data
    FROM public.venue_checkins vc
    CROSS JOIN LATERAL (
      SELECT (vc.user_id = v_viewer OR public.has_role_jwt('admin'::public.app_role)) AS can_view_precise
    ) perm
    WHERE (get_secure_venue_checkins.venue_id IS NULL OR vc.venue_id = get_secure_venue_checkins.venue_id)
      AND (
        vc.user_id = v_viewer
        OR public.has_role_jwt('admin'::public.app_role)
        OR (
          vc.is_public = true
          AND EXISTS (
            SELECT 1 FROM public.user_relationships ur
            WHERE (
              (ur.user_id = v_viewer AND ur.target_user_id = vc.user_id)
              OR (ur.user_id = vc.user_id AND ur.target_user_id = v_viewer)
            )
            AND ur.status = 'accepted'
          )
        )
      )
    ORDER BY vc.checked_in_at DESC
  ) sub;

  RETURN v_result;
END;
$function$
;
CREATE OR REPLACE FUNCTION public.get_secure_venue_checkins(venue_id uuid)
 RETURNS json
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$SELECT api_private.get_secure_venue_checkins(venue_id => $1)$function$
;
REVOKE ALL ON FUNCTION public.get_secure_venue_checkins(uuid) FROM PUBLIC; GRANT EXECUTE ON FUNCTION public.get_secure_venue_checkins(uuid) TO authenticated; REVOKE ALL ON FUNCTION api_private.get_secure_venue_checkins(uuid) FROM PUBLIC; GRANT EXECUTE ON FUNCTION api_private.get_secure_venue_checkins(uuid) TO authenticated;`;
type VisibleCheckin = {
  id: string;
  user_id: string;
  venue_id: string;
  is_public: boolean;
  can_view_precise_location: boolean;
  location_data: object | null;
  distance_meters: number | null;
};
async function actor(db: PGlite, user: string, admin = false) {
  await db.exec('reset role');
  await db.query(
    "select set_config('app.test_uid',$1,false),set_config('app.test_admin',$2,false)",
    [user, String(admin)],
  );
  await db.exec('set role authenticated');
}
async function secure(db: PGlite) {
  return (
    await db.query<{ rows: VisibleCheckin[] }>(
      'select public.get_secure_venue_checkins(null) as rows',
    )
  ).rows[0].rows;
}
describe('venue check-in direct and secure privacy', () => {
  it('restores direct owner/admin-only access while preserving safe accepted-contact RPC and legacy own insert', async () => {
    const db = new PGlite();
    try {
      await db.exec(fixture);
      // PostgreSQL table-level SELECT is not overridden by a column REVOKE.
      await actor(db, friend);
      expect(
        (
          await db.query<{ allowed: boolean }>(
            "select has_column_privilege('authenticated','public.venue_checkins','latitude','SELECT') allowed",
          )
        ).rows[0].allowed,
      ).toBe(true);
      expect(
        (await db.query('select latitude, longitude from public.venue_checkins')).rows,
      ).toHaveLength(1);
      await db.exec('reset role');
      // The actual migration (no fixture-only hash replacement) applies here.
      await db.exec(migration);
      await db.exec(migration); // exact reviewed post-state is safe to replay
      await actor(db, friend);
      expect((await db.query('select * from public.venue_checkins')).rows).toEqual([]);
      expect(await secure(db)).toEqual([
        expect.objectContaining({
          user_id: owner,
          is_public: true,
          can_view_precise_location: false,
          location_data: null,
          distance_meters: null,
        }),
      ]);
      await actor(db, owner);
      expect(
        (
          await db.query(
            'select venue_id,checked_in_at from public.venue_checkins where user_id=$1',
            [owner],
          )
        ).rows,
      ).toHaveLength(2);
      const own = await secure(db);
      expect(own).toHaveLength(2);
      expect(
        own.every(
          (row) =>
            row.can_view_precise_location &&
            row.location_data !== null &&
            row.distance_meters !== null,
        ),
      ).toBe(true);
      const write = await db.query<{ id: string; latitude: string }>(
        'insert into public.venue_checkins(id,venue_id,user_id,latitude,longitude,is_public) values ($1,$2,$3,10,20,false) returning *',
        [inserted, venue, owner],
      );
      expect(write.rows).toHaveLength(1);
      expect(write.rows[0]).toMatchObject({ id: inserted, latitude: '10' });
      await actor(db, stranger);
      expect((await db.query('select * from public.venue_checkins')).rows).toEqual([]);
      expect(await secure(db)).toEqual([]);
      await expect(
        db.query(
          'insert into public.venue_checkins(id,venue_id,user_id,is_public) values ($1,$2,$3,true)',
          ['10000000-0000-0000-0000-000000000004', venue, owner],
        ),
      ).rejects.toThrow(/row-level security/i);
      await actor(db, stranger, true);
      expect((await db.query('select * from public.venue_checkins')).rows).toHaveLength(3);
      expect(await secure(db)).toHaveLength(3);
      await db.exec('reset role; set role anon;');
      await expect(db.query('select latitude from public.venue_checkins')).rejects.toThrow(
        /permission denied/i,
      );
      await expect(db.query('select public.get_secure_venue_checkins(null)')).rejects.toThrow(
        /permission denied/i,
      );
    } finally {
      await db.close();
    }
  });

  it('fails closed on another permissive reader or changed exact secure wrapper', async () => {
    const db = new PGlite();
    try {
      await db.exec(fixture);
      await db.exec(
        'create policy extra_permissive_read on public.venue_checkins for select to authenticated using (true)',
      );
      await expect(db.exec(migration)).rejects.toThrow(
        /additional direct venue_checkins read policy exists/,
      );
      await db.exec('drop policy extra_permissive_read on public.venue_checkins');
      // Change nothing except the wrapper function text; guard must refuse drift.
      await db.exec(
        "create or replace function public.get_secure_venue_checkins(venue_id uuid) returns json language sql stable set search_path to '' as $$select '[]'::json$$",
      );
      await expect(db.exec(migration)).rejects.toThrow(
        /secure checkin wrapper changed since review/,
      );
      // No policy mutation on either rejection.
      const result = await db.query<{ predicate: string }>(
        "select pg_get_expr(polqual,polrelid) predicate from pg_policy where polrelid='public.venue_checkins'::regclass and polname='Venue checkins read'",
      );
      expect(result.rows[0].predicate).toContain('user_relationships');
    } finally {
      await db.close();
    }
  });
});
