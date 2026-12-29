/** Synthetic-only PGlite tests. No production requests, identities or traffic. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const read = (name: string) =>
  readFileSync(join(process.cwd(), 'supabase', 'migrations', name), 'utf8');
const guard = read('99991795717424_personality_editorial_publication_guard.sql');
const exactFunction = (name: string) => {
  const start = guard.indexOf('CREATE OR REPLACE FUNCTION api_private.' + name + '(');
  const end = guard.indexOf('$$;', start);
  if (start < 0 || end < 0) throw new Error('Missing production contract: ' + name);
  return guard.slice(start, end + 3);
};
const ADMIN = '00000000-0000-4000-8000-000000000001';
const MOD = '00000000-0000-4000-8000-000000000002';
const MEMBER = '00000000-0000-4000-8000-000000000003';
const PERSON = '00000000-0000-4000-8000-000000000011';
const OTHER = '00000000-0000-4000-8000-000000000012';
type Row = Record<string, unknown>;
type Snapshot = { state: string; fingerprint?: string; case_id?: string };
let db: PGlite;
const owner = (sql: string, params: unknown[] = []) => db.query(sql, params);
const readOne = async <T>(sql: string, params: unknown[] = []) =>
  (await db.query<{ result: T }>(sql, params)).rows[0].result;
const act = async <T>(
  role: 'authenticated' | 'anon' | 'service_role',
  actor: string | null,
  fn: () => Promise<T>,
  extra: Row = {},
) => {
  await db.exec('set role ' + role);
  try {
    await db.query("select set_config('request.jwt.claims',$1,false)", [
      JSON.stringify({ role, sub: actor, ...extra }),
    ]);
    return await fn();
  } finally {
    await db.exec('reset role; reset request.jwt.claims;');
  }
};
const get = (id = PERSON, schema = 'public') =>
  readOne<Snapshot>('select ' + schema + '.get_personality_publication_review_request($1) result', [
    id,
  ]);
const request = (
  fingerprint: string | null | undefined,
  id = PERSON,
  confirmed = true,
  schema = 'public',
) =>
  readOne<Snapshot>(
    'select ' + schema + '.request_personality_publication_review($1,$2,$3) result',
    [id, fingerprint ?? null, confirmed],
  );
const saved = (id = PERSON) =>
  readOne<Row>('select to_jsonb(p) result from public.personalities p where p.id=$1', [id]);
const counts = () =>
  readOne<Row>(`select jsonb_build_object(
  'audit',(select count(*) from public.cms_audit_log),
  'claims',(select count(*) from public.personality_claim_sources),
  'sources',(select count(*) from public.personality_sources),
  'receipts',(select count(*) from api_private.personality_manual_receipts),
  'queue',(select count(*) from public.admin_review_src_personality_publication)
) result`);

beforeAll(async () => {
  db = await PGlite.create();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create schema api_private;
    grant usage on schema auth, api_private to anon, authenticated, service_role;
    create type public.app_role as enum ('admin','moderator','member');
    create table auth.users(id uuid primary key);
    create function auth.jwt() returns jsonb language sql stable
      as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)$$;
    create function auth.uid() returns uuid language sql stable
      as $$select nullif(auth.jwt()->>'sub','')::uuid$$;
    create table public.user_roles(user_id uuid references auth.users(id),role public.app_role,primary key(user_id,role));
    create table public.personalities (
      id uuid primary key, name text not null, wikidata_qid text unique, birth_date date,
      description text, lgbti_details text, lgbti_connection text, bio text, profession text,
      pronouns text, visibility text default 'private', review_status text default 'approved',
      verification_status text default 'pending', duplicate_of_id uuid, is_adult boolean default false,
      sanctions_status text, enrichment_status jsonb default '{}'::jsonb, updated_at timestamptz default now(),
      seo_indexable boolean default false, wikidata_status text default 'resolved',
      needs_attention boolean default false, image_status text default 'pending', image_url text
    );
    create table public.personality_sources(id uuid primary key default gen_random_uuid(),personality_id uuid,source_url text,raw jsonb);
    create table public.personality_claim_sources(id uuid primary key default gen_random_uuid(),
      personality_id uuid,source_id uuid,field_name text,verification_status text,verified_value text,
      verified_identity jsonb,verified_source_url text,verified_language text);
    create table public.cms_audit_log(id uuid primary key default gen_random_uuid(),source_table text,
      source_id uuid,action text not null,actor_id uuid references auth.users(id) on delete set null,
      metadata jsonb,timestamp timestamptz default now());
    create table public.entity_review_queue(id uuid primary key default gen_random_uuid(),entity_type text,
      entity_id uuid,status text);
    create table public.admin_review_decisions(queue_key text,item_id uuid,decision text);
    create table public.admin_review_cases(id uuid primary key default gen_random_uuid(),
      review_queue_type text,active boolean,item jsonb);
    create table public.admin_review_repairs(id uuid primary key default gen_random_uuid());
    -- Same publication source predicate as live native view.
    create view public.admin_review_src_personality_publication as
      select id from public.personalities s where duplicate_of_id is null and
        coalesce(review_status,'') not in ('archived','rejected') and coalesce(visibility,'')<>'public' and
        (needs_attention is true or exists(select 1 from public.entity_review_queue q
          where q.entity_type='personality' and q.entity_id=s.id and q.status='open'));
    alter table public.personalities enable row level security;
    grant select on public.personalities to anon,authenticated;
    create policy public_profiles on public.personalities for select using(visibility='public');
    create function public.fixture_audit_fail() returns trigger language plpgsql as $$
      begin if current_setting('app.fixture_fail_audit',true)='on' then raise exception 'Synthetic audit failure';
      end if; return new; end; $$;
    create trigger fixture_audit_fail before insert on public.cms_audit_log for each row execute function public.fixture_audit_fail();
    create function public.fixture_unexpected_change() returns trigger language plpgsql as $$
      begin if current_setting('app.fixture_change',true)='on' then new.seo_indexable:=true; end if; return new; end; $$;
    create trigger fixture_unexpected_change before update on public.personalities for each row execute function public.fixture_unexpected_change();
    insert into auth.users values ('${ADMIN}'),('${MOD}'),('${MEMBER}');
    insert into public.user_roles values ('${ADMIN}','admin'),('${MOD}','moderator'),('${MEMBER}','member');
    ${exactFunction('personality_editorial_identity')}
    ${exactFunction('personality_editorial_has_evidence')}
    ${exactFunction('personality_editorial_publication_guard')}
    create constraint trigger real_guard after update on public.personalities
      deferrable initially deferred for each row execute function api_private.personality_editorial_publication_guard();
    alter default privileges grant all on tables to anon,authenticated,service_role;
    alter default privileges grant execute on functions to anon,authenticated,service_role;
    alter default privileges grant all on sequences to anon,authenticated,service_role;
  `);
  await db.exec('begin; ' + read('99991798586468_personality_manual_receipts.sql') + ' commit;');
  await db.exec(
    'begin; ' + read('99991798586469_personality_publication_review_request.sql') + ' commit;',
  );
}, 60_000);
afterAll(async () => db?.close());
beforeEach(async () => {
  await db.exec(`delete from public.cms_audit_log; delete from public.entity_review_queue;
    delete from public.admin_review_decisions; delete from public.admin_review_cases;
    delete from public.personalities;
    insert into public.user_roles values ('${MOD}','moderator') on conflict do nothing;
    insert into public.personalities(id,name,wikidata_qid,description,bio,profession,lgbti_connection,lgbti_details)
      values ('${PERSON}','Synthetic public artist','Q123456','Fixture description','Fixture biography','Musician','representation','Synthetic cultural representation'),
      ('${OTHER}','Second synthetic public artist','Q123457','Second description','Second biography','Musician','representation','Synthetic representation');`);
});

describe('private personality publication review intake', () => {
  it('denies anonymous, ordinary, stale role, forged and service identities', async () => {
    for (const [role, actor, extra] of [
      ['anon', null, {}],
      ['authenticated', null, {}],
      ['authenticated', MEMBER, { app_metadata: { role: 'admin' } }],
      ['authenticated', ADMIN, { is_anonymous: true }],
      ['authenticated', ADMIN, { role: 'service_role' }],
      ['service_role', ADMIN, { role: 'authenticated' }],
    ] as const) {
      await act(
        role,
        actor,
        async () => {
          await expect(get()).rejects.toThrow(/permission denied|Unauthorized/i);
          await expect(request('a'.repeat(64))).rejects.toThrow(/permission denied|Unauthorized/i);
          await expect(get(PERSON, 'api_private')).rejects.toThrow(
            /permission denied|Unauthorized/i,
          );
        },
        extra,
      );
    }
    await owner('delete from public.user_roles where user_id=$1', [MOD]);
    await act('authenticated', MOD, async () => {
      await expect(get()).rejects.toThrow(/Unauthorized/);
    });
    expect(await counts()).toEqual({ audit: 0, claims: 0, sources: 0, receipts: 0, queue: 0 });
  });

  it('creates only attention and minimal audit; native source selects exact private record; retry idempotent', async () => {
    const before = await saved();
    const other = await saved(OTHER);
    await act('authenticated', MOD, async () => {
      const snapshot = await get();
      expect(snapshot.state).toBe('eligible');
      expect(await request(snapshot.fingerprint)).toEqual({ state: 'requested', case_id: null });
      expect(await request(snapshot.fingerprint)).toEqual({
        state: 'already_queued',
        case_id: null,
      });
      expect((await get()).state).toBe('already_queued');
    });
    expect(await saved()).toEqual({ ...before, needs_attention: true });
    expect(await saved(OTHER)).toEqual(other);
    expect(await counts()).toEqual({ audit: 1, claims: 0, sources: 0, receipts: 0, queue: 1 });
    expect(
      await readOne<Row>('select to_jsonb(a) result from public.cms_audit_log a'),
    ).toMatchObject({
      source_id: PERSON,
      actor_id: MOD,
      action: 'personality_publication_review_requested',
      metadata: { event: 'publication_review_intake', state: 'requested' },
    });
    // The real guard still rejects a later unverified attempted public promotion.
    await expect(
      owner("update public.personalities set visibility='public' where id=$1", [PERSON]),
    ).rejects.toThrow();
    expect((await saved()).visibility).toBe('private');
  });

  it('rejects confirmation omission and changed or changed-then-reverted source/identity/status', async () => {
    const snapshot = await act('authenticated', ADMIN, () => get());
    await act('authenticated', ADMIN, async () => {
      await expect(request(snapshot.fingerprint, PERSON, false)).rejects.toThrow(/Confirm/);
    });
    await owner("update public.personalities set description='changed' where id=$1", [PERSON]);
    await owner("update public.personalities set description='Fixture description' where id=$1", [
      PERSON,
    ]);
    await act('authenticated', ADMIN, async () => {
      await expect(request(snapshot.fingerprint)).rejects.toThrow(/changed/);
    });
    const fresh = await act('authenticated', ADMIN, () => get());
    await owner("update public.personalities set wikidata_status='needs_review' where id=$1", [
      PERSON,
    ]);
    await owner("update public.personalities set wikidata_status='resolved' where id=$1", [PERSON]);
    await act('authenticated', ADMIN, async () => {
      await expect(request(fresh.fingerprint)).rejects.toThrow(/changed/);
      await expect(request((await get()).fingerprint, OTHER)).rejects.toThrow(/changed/);
    });
    expect((await saved()).needs_attention).toBe(false);
  });

  it.each([
    ["visibility='restricted'"],
    ["review_status='archived'"],
    ["review_status='rejected'"],
    ["verification_status='rejected'"],
    ['is_adult=true'],
    ["sanctions_status='hold'"],
    ["duplicate_of_id='" + OTHER + "'"],
    ['enrichment_status=\'{"personhood":{"verdict":"non_person"}}\''],
    ['enrichment_status=\'{"personhood":{"verdict":"uncertain"}}\''],
    ["wikidata_status='needs_review'"],
    ['wikidata_qid=null'],
    ['profession=null'],
    ["lgbti_connection='unclear'"],
    ['lgbti_details=null'],
  ])('fails closed on %s', async (change) => {
    await owner('update public.personalities set ' + change + ' where id=$1', [PERSON]);
    await act('authenticated', ADMIN, async () => {
      expect(await get()).toEqual({ state: 'unavailable' });
      await expect(request('a'.repeat(64))).rejects.toThrow(/unavailable/);
    });
    expect((await counts()).audit).toBe(0);
  });

  it('never reopens prior native rejected or inactive review histories', async () => {
    await owner(
      "insert into public.admin_review_decisions values ('personality-publication',$1,'reject')",
      [PERSON],
    );
    await act('authenticated', ADMIN, async () =>
      expect(await get()).toEqual({ state: 'unavailable' }),
    );
    await owner('delete from public.admin_review_decisions');
    await owner(
      "insert into public.admin_review_cases(review_queue_type,active,item) values ('personality-publication',false,jsonb_build_object('entity_id',$1::text))",
      [PERSON],
    );
    await act('authenticated', ADMIN, async () =>
      expect(await get()).toEqual({ state: 'unavailable' }),
    );
    await owner('delete from public.admin_review_cases');
    await owner(
      "insert into public.entity_review_queue(entity_type,entity_id,status) values ('personality',$1,'rejected')",
      [PERSON],
    );
    await act('authenticated', ADMIN, async () =>
      expect(await get()).toEqual({ state: 'unavailable' }),
    );
    expect((await counts()).audit).toBe(0);
  });

  it('recognizes already active native review, without setting attention or inserting audit', async () => {
    await owner(
      "insert into public.entity_review_queue(entity_type,entity_id,status) values ('personality',$1,'open')",
      [PERSON],
    );
    await act('authenticated', ADMIN, async () => {
      const current = await get();
      expect(current.state).toBe('already_queued');
      expect((await request(current.fingerprint)).state).toBe('already_queued');
    });
    expect((await saved()).needs_attention).toBe(false);
    expect((await counts()).audit).toBe(0);
  });

  it('never reopens a cleared prior request', async () => {
    await act('authenticated', ADMIN, async () => request((await get()).fingerprint));
    await owner('update public.personalities set needs_attention=false where id=$1', [PERSON]);
    await act('authenticated', ADMIN, async () =>
      expect(await get()).toEqual({ state: 'unavailable' }),
    );
    expect((await counts()).audit).toBe(1);
  });

  it('rolls back unintended trigger changes or audit failure atomically', async () => {
    const before = await saved();
    for (const fixture of ['app.fixture_change', 'app.fixture_fail_audit']) {
      await owner("select set_config($1,'on',false)", [fixture]);
      try {
        await act('authenticated', ADMIN, async () =>
          expect(request((await get()).fingerprint)).rejects.toThrow(
            /rolled back|Synthetic audit failure/,
          ),
        );
      } finally {
        await owner("select set_config($1,'off',false)", [fixture]);
      }
      expect(await saved()).toEqual(before);
      expect(await counts()).toEqual({ audit: 0, claims: 0, sources: 0, receipts: 0, queue: 0 });
    }
  });

  it('limits new global pilot requests, independent of actor; no bulk writes', async () => {
    await owner(
      "insert into public.cms_audit_log(source_table,source_id,action) select 'personalities',gen_random_uuid(),'personality_publication_review_requested' from generate_series(1,5)",
    );
    await act('authenticated', MOD, async () =>
      expect(request((await get()).fingerprint)).rejects.toThrow(/five new requests/),
    );
    expect((await saved()).needs_attention).toBe(false);
    expect((await counts()).audit).toBe(5);
  });
});
