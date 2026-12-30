// Synthetic-only test of the actual migration, actor/ACL and minimized SOS export.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const dir = resolve(process.cwd(), 'supabase/migrations');
const migration = readFileSync(
  resolve(
    dir,
    readdirSync(dir).find((f) => f.endsWith('_export_sos_data.sql'))!,
  ),
  'utf8',
);
const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [ME, SAM, OTHER, ALERT, OTHER_ALERT, PURGED] = [1, 2, 3, 90, 91, 92].map(uid);
const base = `create function api_private.export_my_data(p_user_id uuid) returns jsonb language plpgsql security definer set search_path to 'public' as $function$
declare result jsonb;
begin
  if auth.uid() is null or auth.uid() <> p_user_id then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  result := jsonb_build_object(
    'notifications',       (select jsonb_agg(to_jsonb(x)) from notifications x where x.user_id = p_user_id),
    'venue_checkins', (select jsonb_agg(to_jsonb(x)) from public.venue_checkins x where x.user_id = p_user_id));
  return result;
end
$function$;`;
let db: PGlite;
type InboxRow = { id: string; user_id: string; metadata: unknown; future_internal?: string };
type ExportedAlert = {
  id: string;
  sender_id: string;
  recipients: string[];
  location_deleted_at: string | null;
};
type Export = {
  venue_checkins: unknown;
  notifications: InboxRow[] | null;
  sos_settings: Record<string, unknown>;
  sos_contacts: Record<string, unknown>[] | null;
  sos_alerts: ExportedAlert[] | null;
};
type Role = 'anon' | 'authenticated' | 'service_role';
const act = async <T>(role: Role, actor: string | null, fn: () => Promise<T>) => {
  await db.exec('set role ' + role);
  try {
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [actor ?? '']);
    return await fn();
  } finally {
    await db.exec('reset role; reset request.jwt.claim.sub;');
  }
};
const exported = (role: Role, actor: string | null, target: string | null, schema = 'public') =>
  act(
    role,
    actor,
    async () =>
      (await db.query<{ r: Export }>(`select ${schema}.export_my_data($1) r`, [target])).rows[0].r,
  );
const acl = async () =>
  (
    await db.query(`select n.nspname,p.proowner,p.proacl,p.prosecdef,p.proconfig
  from pg_proc p join pg_namespace n on n.oid=p.pronamespace
  where p.proname='export_my_data' and n.nspname in ('api_private','public') order by n.nspname`)
  ).rows;

const containsForeignCoordinates = (value: unknown): boolean => {
  if (value === 9.9 || value === 8.8 || value === '9.9' || value === '8.8') return true;
  if (Array.isArray(value)) return value.some(containsForeignCoordinates);
  if (value !== null && typeof value === 'object')
    return Object.values(value).some(containsForeignCoordinates);
  return false;
};
const expectNoForeignSosData = (value: unknown) => {
  expect(JSON.stringify(value)).not.toMatch(/PRIVATE-FUTURE|incoming sender private message/);
  expect(containsForeignCoordinates(value)).toBe(false);
};
let priorAcl: unknown;
beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema api_private; create schema auth;
    grant usage on schema api_private,auth to anon,authenticated,service_role;
    create function auth.uid() returns uuid language sql stable
      as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    create table public.venue_checkins (user_id uuid, venue text);
    create table public.notifications (
      id uuid,user_id uuid,type text,title text,content text,read boolean,action_url text,
      related_id uuid,metadata jsonb,created_at timestamptz default now(),updated_at timestamptz default now(),
      future_internal text default 'PRIVATE-FUTURE-NOTIFICATION');
    create table public.sos_settings (user_id uuid,audience text,updated_at timestamptz default now(),
      future_internal text default 'PRIVATE-FUTURE-SETTINGS');
    create table public.sos_trusted_contacts (user_id uuid,contact_id uuid,active boolean,
      created_at timestamptz default now(),notified_at timestamptz,
      future_internal text default 'PRIVATE-FUTURE-CONTACT');
    create table public.sos_alerts (id uuid,sender_id uuid,created_at timestamptz default now(),
      lat double precision,lng double precision,accuracy double precision,message text,resolved_at timestamptz,
      location_deleted_at timestamptz,future_internal text default 'PRIVATE-FUTURE-ALERT');
    create table public.sos_alert_recipients (alert_id uuid,user_id uuid,
      future_internal text default 'PRIVATE-FUTURE-RECIPIENT');
    ${base}
    create function public.export_my_data(p_user_id uuid) returns jsonb language sql set search_path to ''
      as $function$SELECT api_private.export_my_data(p_user_id => $1)$function$;
    revoke all on function api_private.export_my_data(uuid),public.export_my_data(uuid) from public,anon;
    grant execute on function api_private.export_my_data(uuid),public.export_my_data(uuid) to authenticated,service_role;
    insert into venue_checkins values ('${ME}','synthetic venue'),('${SAM}','other synthetic venue');
    insert into sos_settings(user_id,audience,updated_at) values
      ('${ME}','chosen','2026-12-30 10:57:08.81+00'),('${SAM}','all',now());
    insert into sos_trusted_contacts(user_id,contact_id,active) values ('${ME}','${SAM}',true),('${ME}','${OTHER}',false),('${SAM}','${ME}',true);
    insert into sos_alerts(id,sender_id,lat,lng,accuracy,message,location_deleted_at) values
      ('${ALERT}','${ME}',1.5,2.5,10,'own synthetic message',null),
      ('${OTHER_ALERT}','${SAM}',9.9,8.8,99,'incoming sender private message',null),
      ('${PURGED}','${ME}',null,null,null,'purged synthetic message',now());
    insert into sos_alert_recipients(alert_id,user_id) values
      ('${ALERT}','${SAM}'),('${ALERT}','${OTHER}'),('${OTHER_ALERT}','${ME}'),('${PURGED}','${SAM}');
    insert into notifications(id,user_id,type,title,content,read,action_url,related_id,metadata) values
      ('${uid(100)}','${ME}','sos','Received SOS','location was shared',false,'/sos/${OTHER_ALERT}','${OTHER_ALERT}',
       jsonb_build_object('sos',true,'sender_id','${SAM}','alert_id','${OTHER_ALERT}','lat',9.9,'lng',8.8,'accuracy',99,'nested',jsonb_build_object('lat',9.9))),
      ('${uid(101)}','${ME}','sos','Malformed legacy metadata',null,false,null,null,
       jsonb_build_object('sos',jsonb_build_object('lat',9.9),'sender_id',jsonb_build_object('lng',8.8),'alert_id','not-uuid')),
      ('${uid(102)}','${ME}','ordinary','Ordinary notice',null,false,null,null,jsonb_build_object('keep','yes')),
      ('${uid(103)}','${SAM}','sos','Other inbox','private',false,null,null,jsonb_build_object('lat',1.5));
  `);
  priorAcl = await acl();
  await db.exec(migration);
  await db.exec(migration); // exact repeat safe
}, 60000);
afterAll(() => db.close());
describe('SOS personal data export', () => {
  it('rejects exact foreign coordinates and private markers without matching timestamp substrings', () => {
    const timestamps = ['2026-12-30T10:57:08.81+00:00', '2026-12-30T10:57:09.91+00:00'];
    expectNoForeignSosData({ timestamps, alerts: [{ lat: 1.5, lng: 2.5 }] });
    for (const leaked of [9.9, 8.8, '9.9', '8.8']) {
      expect(() => expectNoForeignSosData({ timestamps, nested: [{ value: leaked }] })).toThrow();
    }
    for (const leaked of ['PRIVATE-FUTURE-ALERT', 'incoming sender private message']) {
      expect(() => expectNoForeignSosData({ timestamps, nested: [{ value: leaked }] })).toThrow();
    }
  });
  it('exports only own settings/contacts/sent alerts and historical recipients, no future columns', async () => {
    const e = await exported('authenticated', ME, ME);
    expect(e.venue_checkins).toEqual([{ user_id: ME, venue: 'synthetic venue' }]);
    expect(e.sos_settings).toMatchObject({ user_id: ME, audience: 'chosen' });
    expect(Object.keys(e.sos_settings).sort()).toEqual(['audience', 'updated_at', 'user_id']);
    expect(e.sos_contacts).toHaveLength(2);
    expect(e.sos_contacts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ user_id: ME, contact_id: SAM, active: true }),
        expect.objectContaining({ user_id: ME, contact_id: OTHER, active: false }),
      ]),
    );
    const sent = e.sos_alerts!.find((x) => x.id === ALERT);
    expect(sent).toMatchObject({
      sender_id: ME,
      lat: 1.5,
      lng: 2.5,
      accuracy: 10,
      message: 'own synthetic message',
    });
    expect(sent!.recipients.sort()).toEqual([SAM, OTHER].sort());
    expect(e.sos_alerts!.find((x) => x.id === PURGED)).toMatchObject({
      lat: null,
      lng: null,
      accuracy: null,
    });
    expect(e.sos_alerts!.find((x) => x.id === PURGED)!.location_deleted_at).not.toBeNull();
    expect(e.sos_alerts!.map((x) => x.id).sort()).toEqual([ALERT, PURGED].sort());
    expectNoForeignSosData({
      settings: e.sos_settings,
      contacts: e.sos_contacts,
      alerts: e.sos_alerts,
    });
    const sam = await exported('authenticated', SAM, SAM);
    expect(sam.sos_contacts).toEqual([expect.objectContaining({ user_id: SAM, contact_id: ME })]);
    expect(sam.sos_alerts).toEqual([expect.objectContaining({ id: OTHER_ALERT, sender_id: SAM })]);
  });
  it('preserves ordinary inbox data but strips historical incoming SOS location and malformed metadata', async () => {
    const e = await exported('authenticated', ME, ME);
    const received = e.notifications!.find((x) => x.id === uid(100));
    expect(received!.metadata).toEqual({ sos: true, sender_id: SAM, alert_id: OTHER_ALERT });
    expect(received).not.toHaveProperty('future_internal');
    expect(e.notifications!.find((x) => x.id === uid(101))!.metadata).toEqual({});
    const ordinary = e.notifications!.find((x) => x.id === uid(102));
    expect(ordinary!.metadata).toEqual({ keep: 'yes' });
    expect(ordinary!.future_internal).toBe('PRIVATE-FUTURE-NOTIFICATION');
    expect(e.notifications!.some((x) => x.user_id !== ME)).toBe(false);
  });
  it('rejects anon, unauthenticated, wrong and NULL targets through both endpoints', async () => {
    for (const schema of ['public', 'api_private']) {
      for (const [role, actor, target] of [
        ['anon', null, ME],
        ['authenticated', null, ME],
        ['authenticated', ME, SAM],
        ['authenticated', ME, null],
        ['service_role', null, ME],
      ] as const) {
        await expect(exported(role, actor, target, schema)).rejects.toThrow(
          /permission denied|forbidden/i,
        );
      }
      expect((await exported('authenticated', ME, ME, schema)).sos_alerts).toHaveLength(2);
    }
    expect(await acl()).toEqual(priorAcl);
  });
  it('fails closed on an unexpected partial SOS projection instead of silently accepting it', async () => {
    const result = await db.query<{ def: string }>(
      "select pg_get_functiondef('api_private.export_my_data(uuid)'::regprocedure) def",
    );
    const saved = result.rows[0].def;
    try {
      await db.exec(
        saved.replace(
          "'sos_settings', (select jsonb_build_object",
          "'other_settings', (select jsonb_build_object",
        ),
      );
      await expect(db.exec(migration)).rejects.toThrow(/unexpected existing SOS projection/);
    } finally {
      await db.exec(saved);
    }
  });
});

describe('local snapshot restore of protected export functions', () => {
  it('allows only loopback restore URLs, never libpq remote-host overrides', () => {
    const source = readFileSync(resolve(process.cwd(), 'scripts/ci/db-snapshot.sh'), 'utf8');
    const guard = source.match(/node --input-type=module -e '([\s\S]+?)' -- "\$db"/);
    expect(guard).not.toBeNull();
    for (const url of ['postgresql://127.0.0.1:54322/postgres','postgres://localhost/postgres?sslmode=require','postgresql://[::1]/postgres']) {
      expect(spawnSync(process.execPath,['--input-type=module','-e',guard![1],'--',url]).status).toBe(0);
    }
    const malformed = spawnSync(process.execPath,['--input-type=module','-e',guard![1],'--','postgresql://secret fixture invalid']);
    expect(malformed.status).not.toBe(0);
    expect(malformed.stderr.toString()).not.toContain('secret fixture invalid');
    for (const url of ['postgresql://example.invalid/postgres','postgres://localhost.example.invalid/postgres','postgresql://localhost/postgres?host=example.invalid','postgresql://127.0.0.1/postgres?hostaddr=192.0.2.1','postgresql://localhost/postgres?service=remote','https://localhost/postgres']) {
      expect(spawnSync(process.execPath,['--input-type=module','-e',guard![1],'--',url]).status).not.toBe(0);
    }
  });
  it('reproduces the inherited anon grant, then restores the exact source ACL without widening access', async () => {
    // The local bootstrap grants these browser roles on creation. The source
    // schema dump emits REVOKE PUBLIC and explicit grants, not a REVOKE for an
    // anon that never had a direct grant on the source object.
    const reset = readFileSync(resolve(process.cwd(), 'scripts/ci/db-snapshot.sh'), 'utf8')
      .match(/ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM anon, authenticated;/)?.[0];
    expect(reset).toBeDefined();
    for (const corrected of [false, true]) {
      const local = new PGlite();
      try {
        await local.exec(`
          create role anon; create role authenticated; create role service_role bypassrls;
          create schema auth; create schema api_private;
          grant usage on schema auth,api_private to anon,authenticated,service_role;
          create function auth.uid() returns uuid language sql stable
            as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
          alter default privileges for role postgres in schema public
            grant execute on functions to anon, authenticated, service_role;
          ${corrected ? reset : ''}
          create table public.venue_checkins (user_id uuid, venue text);
          create table public.notifications (
            id uuid,user_id uuid,type text,title text,content text,read boolean,action_url text,
            related_id uuid,metadata jsonb,created_at timestamptz,updated_at timestamptz);
          create table public.sos_settings (user_id uuid,audience text,updated_at timestamptz);
          create table public.sos_trusted_contacts (user_id uuid,contact_id uuid,active boolean,
            created_at timestamptz,notified_at timestamptz);
          create table public.sos_alerts (id uuid,sender_id uuid,created_at timestamptz,
            lat double precision,lng double precision,accuracy double precision,message text,
            resolved_at timestamptz,location_deleted_at timestamptz);
          create table public.sos_alert_recipients (alert_id uuid,user_id uuid);
          ${base}
          create function public.export_my_data(p_user_id uuid) returns jsonb language sql set search_path to ''
            as $function$SELECT api_private.export_my_data(p_user_id => $1)$function$;
          revoke all on function api_private.export_my_data(uuid),public.export_my_data(uuid) from PUBLIC;
          grant execute on function api_private.export_my_data(uuid),public.export_my_data(uuid) to authenticated,service_role;
          create function public.fixture_public_rpc() returns integer language sql as $$select 1$$;
          revoke all on function public.fixture_public_rpc() from PUBLIC;
          grant execute on function public.fixture_public_rpc() to anon,authenticated,service_role;
          create function public.fixture_service_rpc() returns integer language sql as $$select 1$$;
          revoke all on function public.fixture_service_rpc() from PUBLIC;
          grant execute on function public.fixture_service_rpc() to service_role;
          insert into public.sos_settings(user_id,audience) values ('${ME}','chosen'),('${SAM}','all');
          insert into public.sos_alerts(id,sender_id,lat,lng) values ('${ALERT}','${ME}',1.5,2.5),
            ('${OTHER_ALERT}','${SAM}',9.9,8.8);
          insert into public.sos_alert_recipients(alert_id,user_id) values ('${OTHER_ALERT}','${ME}');
        `);
        const readAcl = () => local.query(`
          select n.nspname,p.proowner,p.proacl,p.prosecdef,p.proconfig,
            has_function_privilege('anon',p.oid,'EXECUTE') anon_exec,
            has_function_privilege('authenticated',p.oid,'EXECUTE') auth_exec,
            has_function_privilege('service_role',p.oid,'EXECUTE') service_exec
          from pg_proc p join pg_namespace n on n.oid=p.pronamespace
          where p.proname='export_my_data' and n.nspname in ('api_private','public')
          order by n.nspname`);
        const initial = (await readAcl()).rows;
        expect(initial).toMatchObject([
          { nspname:'api_private', anon_exec:false, auth_exec:true, service_exec:true, prosecdef:true },
          { nspname:'public', anon_exec:!corrected, auth_exec:true, service_exec:true, prosecdef:false },
        ]);
        if (!corrected) {
          await expect(local.exec(migration)).rejects.toThrow(/unexpected wrapper or privilege contract/);
          expect((await readAcl()).rows).toEqual(initial);
          continue;
        }
        await local.exec(migration);
        await local.exec(migration);
        expect((await readAcl()).rows).toEqual(initial);
        expect((await local.query(`
          select has_function_privilege('anon','public.fixture_public_rpc()','EXECUTE') public_anon,
          has_function_privilege('authenticated','public.fixture_public_rpc()','EXECUTE') public_auth,
          has_function_privilege('service_role','public.fixture_public_rpc()','EXECUTE') public_service,
          has_function_privilege('anon','public.fixture_service_rpc()','EXECUTE') private_anon,
          has_function_privilege('authenticated','public.fixture_service_rpc()','EXECUTE') private_auth,
          has_function_privilege('service_role','public.fixture_service_rpc()','EXECUTE') private_service
        `)).rows).toEqual([{public_anon:true,public_auth:true,public_service:true,private_anon:false,private_auth:false,private_service:true}]);
        await local.exec('set role authenticated');
        await local.query("select set_config('request.jwt.claim.sub',$1,false)",[ME]);
        const own = (await local.query<{r:Export}>('select public.export_my_data($1) r',[ME])).rows[0].r;
        expect(own.sos_settings).toMatchObject({user_id:ME,audience:'chosen'});
        expect(own.sos_alerts).toEqual([expect.objectContaining({id:ALERT,sender_id:ME})]);
        await expect(local.query('select public.export_my_data($1)',[SAM])).rejects.toThrow(/forbidden/i);
        await expect(local.query('select public.export_my_data($1)',[null])).rejects.toThrow(/forbidden/i);
        await local.exec('reset role; set role anon');
        await expect(local.query('select public.export_my_data($1)',[ME])).rejects.toThrow(/permission denied/i);
      } finally {
        await local.close();
      }
    }
  },60000);
});
