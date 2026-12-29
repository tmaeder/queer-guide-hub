/** Synthetic-only PGlite contract: never uses a live database or network. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const read = (name: string) =>
  readFileSync(join(process.cwd(), 'supabase', 'migrations', name), 'utf8');
const migration = read('99991798587634_personality_manual_receipts.sql');
const existingGuard = read('99991795717424_personality_editorial_publication_guard.sql');
const exactFunction = (name: string) => {
  const start = existingGuard.indexOf('CREATE OR REPLACE FUNCTION api_private.' + name + '(');
  if (start < 0) throw new Error('Missing production contract: ' + name);
  const end = existingGuard.indexOf('$$;', start);
  if (end < 0) throw new Error('Missing production contract end: ' + name);
  return existingGuard.slice(start, end + 3);
};

const ADMIN = '00000000-0000-4000-8000-000000000001';
const MOD = '00000000-0000-4000-8000-000000000002';
const MEMBER = '00000000-0000-4000-8000-000000000003';
const PERSON = '00000000-0000-4000-8000-000000000011';
const OTHER = '00000000-0000-4000-8000-000000000012';
const UNKNOWN = '00000000-0000-4000-8000-000000000099';
const URL = 'https://music-foundation.org/synthetic/artist';
const TITLE = 'Synthetic public artist interview';
const QUOTE = 'The artist discusses public representation.';
const STALE_CONFLICT = { code: 'PT409', message: expect.stringMatching(/stale/i) };
const DESCRIPTION =
  'A synthetic artist whose career includes several documented performances. This description is deliberately long enough to reach the editorial source gate.';
const CONNECTION =
  'The artist has publicly discussed representation through cultural work. This is only a fictional test fixture, not a real person.';

type Row = Record<string, unknown>;
type Receipt = {
  id: string;
  state: string;
  stale: boolean;
  field_value: string;
  identity_snapshot: Row;
  snapshot_fingerprint: string;
  source_url: string;
  quote_excerpts: string[];
};
type Read = {
  snapshot: {
    fingerprint: string;
    field_value: string;
    field_name: string;
    identity: Row;
    connection_basis: string | null;
    record_version: string;
  };
  receipts: Receipt[];
  has_more: boolean;
};
type Submission = { id: string; already_submitted: boolean; state: string; scope: string };
let db: PGlite;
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
    await db.query("select set_config('request.jwt.claims', $1, false)", [
      JSON.stringify({ role, sub: actor, ...extra }),
    ]);
    return await fn();
  } finally {
    await db.exec('reset role; reset request.jwt.claims;');
  }
};
const get = (id = PERSON, field = 'description', schema = 'public') =>
  readOne<Read>('select ' + schema + '.get_personality_manual_receipts($1,$2) as result', [
    id,
    field,
  ]);
const submit = (
  fingerprint: string | null,
  overrides: {
    id?: string;
    field?: string;
    url?: string | null;
    title?: string | null;
    language?: string | null;
    quotes?: (string | null)[] | null;
    basis?: string | null;
    schema?: string;
  } = {},
) =>
  readOne<Submission>(
    'select ' +
      (overrides.schema ?? 'public') +
      '.submit_personality_manual_receipt($1,$2,$3,$4,$5,$6,$7,$8) as result',
    [
      overrides.id ?? PERSON,
      overrides.field ?? 'description',
      fingerprint,
      overrides.url === undefined ? URL : overrides.url,
      overrides.title === undefined ? TITLE : overrides.title,
      overrides.language === undefined ? 'en' : overrides.language,
      overrides.quotes === undefined ? [QUOTE] : overrides.quotes,
      overrides.basis ?? null,
    ],
  );
const owner = (sql: string, params: unknown[] = []) => db.query(sql, params);
const counts = async () =>
  readOne<Row>(`select jsonb_build_object(
    'receipts',(select count(*) from api_private.personality_manual_receipts),
    'audits',(select count(*) from public.cms_audit_log),
    'sources',(select count(*) from public.personality_sources),
    'claims',(select count(*) from public.personality_claim_sources)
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
    create table auth.users (id uuid primary key);
    create function auth.jwt() returns jsonb language sql stable
      as $$select coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb,'{}'::jsonb)$$;
    create function auth.uid() returns uuid language sql stable
      as $$select nullif(auth.jwt()->>'sub','')::uuid$$;
    create table public.user_roles (user_id uuid references auth.users(id), role public.app_role,
      primary key(user_id,role));
    create table public.personalities (
      id uuid primary key, name text not null, wikidata_qid text unique, birth_date date,
      description text, lgbti_details text, lgbti_connection text, bio text, profession text, pronouns text,
      visibility text default 'private', review_status text default 'approved', verification_status text default 'pending',
      duplicate_of_id uuid, is_adult boolean not null default false, sanctions_status text,
      enrichment_status jsonb default '{}'::jsonb, updated_at timestamptz not null default now(),
      seo_indexable boolean default false
    );
    create table public.personality_sources (
      id uuid primary key default gen_random_uuid(), personality_id uuid, source_url text, raw jsonb
    );
    create table public.personality_claim_sources (
      id uuid primary key default gen_random_uuid(), personality_id uuid, source_id uuid,
      field_name text, verification_status text, verified_value text, verified_identity jsonb,
      verified_source_url text, verified_language text
    );
    create table public.cms_audit_log (
      id uuid primary key default gen_random_uuid(), source_table text, source_id uuid, action text not null,
      actor_id uuid references auth.users(id) on delete set null, metadata jsonb, timestamp timestamptz default now()
    );
    create table public.admin_review_repairs (id uuid primary key default gen_random_uuid());
    alter table public.cms_audit_log enable row level security;
    alter table public.personalities enable row level security;
    grant select on public.personalities to anon, authenticated;
    create policy public_profiles on public.personalities for select using (visibility = 'public');
    create function public.fixture_audit_fail() returns trigger language plpgsql as $$
      begin if current_setting('app.fixture_fail_audit',true) = 'on' then
        raise exception 'Synthetic audit failure';
      end if; return new; end; $$;
    create trigger fixture_audit_fail before insert on public.cms_audit_log
      for each row execute function public.fixture_audit_fail();
    insert into auth.users values ('${ADMIN}'), ('${MOD}'), ('${MEMBER}');
    insert into public.user_roles values ('${ADMIN}','admin'), ('${MOD}','moderator'), ('${MEMBER}','member');
    ${exactFunction('personality_editorial_identity')}
    ${exactFunction('personality_editorial_has_evidence')}
    ${exactFunction('personality_editorial_publication_guard')}
    create constraint trigger real_guard after update on public.personalities
      deferrable initially deferred for each row execute function api_private.personality_editorial_publication_guard();
    -- Model broad default grants on older Supabase projects, for BOTH schemas.
    alter default privileges grant all on tables to anon, authenticated, service_role;
    alter default privileges grant execute on functions to anon, authenticated, service_role;
    alter default privileges grant all on sequences to anon, authenticated, service_role;
  `);
  await db.query(
    'insert into public.personalities (id,name,wikidata_qid,birth_date,description,lgbti_details,lgbti_connection,bio,profession,pronouns) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
    [
      PERSON,
      'Synthetic artist one',
      'Q100001',
      '1980-01-01',
      DESCRIPTION,
      CONNECTION,
      'representation',
      'A fictional career biography.',
      'Musician',
      'they/them',
    ],
  );
  await db.query(
    'insert into public.personalities (id,name,wikidata_qid,description,lgbti_details,lgbti_connection) values ($1,$2,$3,$4,$5,$6)',
    [OTHER, 'Synthetic artist two', 'Q100002', DESCRIPTION, CONNECTION, 'community_member'],
  );
  await db.exec('begin; ' + migration + ' commit;');
}, 60_000);
afterAll(async () => db?.close());

describe('private manual personality receipt intake', () => {
  it('deny RPC and direct table access for anonymous, regular, service and forged staff requests', async () => {
    for (const [role, actor, extras] of [
      ['anon', null, {}],
      ['authenticated', null, {}],
      [
        'authenticated',
        MEMBER,
        { app_metadata: { role: 'admin' }, user_metadata: { role: 'admin' } },
      ],
      ['authenticated', ADMIN, { is_anonymous: true }],
      ['authenticated', ADMIN, { role: 'service_role' }],
      ['service_role', ADMIN, { role: 'authenticated' }],
    ] as const) {
      await act(
        role,
        actor,
        async () => {
          await expect(get()).rejects.toThrow(/permission denied|Unauthorized/i);
          await expect(submit('a'.repeat(64))).rejects.toThrow(/permission denied|Unauthorized/i);
          await expect(get(PERSON, 'description', 'api_private')).rejects.toThrow(
            /permission denied|Unauthorized/i,
          );
          await expect(
            owner('select * from api_private.personality_manual_receipts'),
          ).rejects.toThrow(/permission denied/i);
        },
        extras,
      );
    }
    expect(await counts()).toEqual({ receipts: 0, audits: 0, claims: 0, sources: 0 });
  });

  it('permits only authenticated RPC execution; no service or direct table grants; private RLS enabled', async () => {
    const result = await readOne<Row>(`select jsonb_build_object(
      'private_table_public', has_table_privilege('anon','api_private.personality_manual_receipts','select'),
      'private_table_staff', has_table_privilege('authenticated','api_private.personality_manual_receipts','insert'),
      'private_table_service', has_table_privilege('service_role','api_private.personality_manual_receipts','select'),
      'anonymous_rpc', has_function_privilege('anon','public.get_personality_manual_receipts(uuid,text)','execute'),
      'service_rpc', has_function_privilege('service_role','public.get_personality_manual_receipts(uuid,text)','execute'),
      'staff_rpc', has_function_privilege('authenticated','public.get_personality_manual_receipts(uuid,text)','execute'),
      'private_helper', has_function_privilege('authenticated','api_private.personality_manual_receipt_snapshot(uuid,text,boolean)','execute'),
      'version_table_anon', has_table_privilege('anon','api_private.personality_manual_receipt_versions','select'),
      'version_table_staff', has_table_privilege('authenticated','api_private.personality_manual_receipt_versions','update'),
      'version_table_service', has_table_privilege('service_role','api_private.personality_manual_receipt_versions','insert'),
      'version_sequence_staff', has_sequence_privilege('authenticated','api_private.personality_manual_receipt_version_seq','usage'),
      'version_sequence_service', has_sequence_privilege('service_role','api_private.personality_manual_receipt_version_seq','update'),
      'version_function_staff', has_function_privilege('authenticated','api_private.advance_personality_manual_receipt_version()','execute'),
      'version_rls',(select relrowsecurity from pg_class where oid='api_private.personality_manual_receipt_versions'::regclass),
      'version_nocycle',(select not seqcycle from pg_sequence where seqrelid='api_private.personality_manual_receipt_version_seq'::regclass),
      'rls',(select relrowsecurity from pg_class where oid='api_private.personality_manual_receipts'::regclass),
      'public_wrapper_definers',(select count(*) from pg_proc where pronamespace='public'::regnamespace and proname in ('get_personality_manual_receipts','submit_personality_manual_receipt') and prosecdef),
      'public_table_exists',to_regclass('public.personality_manual_receipts') is not null
    ) result`);
    expect(result).toEqual({
      private_table_public: false,
      private_table_staff: false,
      private_table_service: false,
      anonymous_rpc: false,
      service_rpc: false,
      staff_rpc: true,
      private_helper: false,
      version_table_anon: false,
      version_table_staff: false,
      version_table_service: false,
      version_sequence_staff: false,
      version_sequence_service: false,
      version_function_staff: false,
      version_rls: true,
      version_nocycle: true,
      rls: true,
      public_wrapper_definers: 0,
      public_table_exists: false,
    });
  });

  it('stores own staff actor, immutable saved value/identity, exact excerpts, one minimal audit; no other writes', async () => {
    const before = await readOne<Row>(
      'select to_jsonb(p) result from public.personalities p where id=$1',
      [PERSON],
    );
    let id = '';
    await act('authenticated', ADMIN, async () => {
      const { snapshot } = await get();
      expect(snapshot.field_value).toBe(DESCRIPTION);
      expect(snapshot.identity).toEqual({
        name: 'Synthetic artist one',
        wikidata_qid: 'Q100001',
        birth_date: '1980-01-01',
      });
      expect(snapshot.fingerprint).toMatch(/^[a-f0-9]{64}$/);
      expect(snapshot.record_version).toBe('0');
      const saved = await submit(snapshot.fingerprint, {
        url: 'https://MUSIC-FOUNDATION.ORG/synthetic/artist',
      });
      id = saved.id;
      expect(saved.already_submitted).toBe(false);
      expect(saved.state).toBe('pending');
      expect((await get()).receipts).toEqual([
        expect.objectContaining({
          id,
          state: 'pending',
          stale: false,
          field_value: DESCRIPTION,
          source_url: URL,
          quote_excerpts: [QUOTE],
        }),
      ]);
      expect(await get(OTHER)).toMatchObject({ receipts: [] });
      expect(await get(PERSON, 'bio')).toMatchObject({ receipts: [] });
      expect((await submit(snapshot.fingerprint)).already_submitted).toBe(true);
      await expect(
        owner("update api_private.personality_manual_receipts set state='rejected'"),
      ).rejects.toThrow(/permission denied/i);
    });
    expect(
      await readOne<Row>('select to_jsonb(p) result from public.personalities p where id=$1', [
        PERSON,
      ]),
    ).toEqual(before);
    expect(await counts()).toEqual({ receipts: 1, audits: 1, claims: 0, sources: 0 });
    const audit = await readOne<Row>('select to_jsonb(a) result from public.cms_audit_log a');
    expect(audit).toMatchObject({
      action: 'personality_manual_receipt_submitted',
      source_table: 'personalities',
      source_id: PERSON,
      actor_id: ADMIN,
      metadata: {
        receipt_id: id,
        field_name: 'description',
        state: 'pending',
        event: 'evidence_intake',
      },
    });
    expect(JSON.stringify(audit)).not.toContain(QUOTE);
    expect(JSON.stringify(audit)).not.toContain(URL);
    expect(JSON.stringify(audit)).not.toContain(TITLE);
    expect(JSON.stringify(audit)).not.toContain(DESCRIPTION);
    const actor = await readOne<string>(
      'select submitted_by::text result from api_private.personality_manual_receipts where id=$1',
      [id],
    );
    expect(actor).toBe(ADMIN);
    expect(
      await readOne<number>('select count(*)::int result from public.admin_review_repairs'),
    ).toBe(0);
  });

  it('moderator can add another field, but URL/quote retry never alters original or creates another audit', async () => {
    await act('authenticated', MOD, async () => {
      const saved = await submit((await get()).snapshot.fingerprint);
      expect(saved.already_submitted).toBe(true);
      const snapshot = (await get(PERSON, 'lgbti_connection')).snapshot;
      expect(snapshot.connection_basis).toBe('cultural_work');
      await expect(
        submit(snapshot.fingerprint, { field: 'lgbti_connection', basis: 'identity' }),
      ).rejects.toThrow(/basis/i);
      await expect(submit(snapshot.fingerprint, { field: 'lgbti_connection' })).rejects.toThrow(
        /basis/i,
      );
      const added = await submit(snapshot.fingerprint, {
        field: 'lgbti_connection',
        basis: 'cultural_work',
      });
      expect(added.already_submitted).toBe(false);
      expect((await get(PERSON, 'lgbti_connection')).receipts).toHaveLength(1);
      expect((await get()).receipts).toHaveLength(1);
    });
    expect(await counts()).toEqual({ receipts: 2, audits: 2, claims: 0, sources: 0 });
  });

  it('rejects malformed, local, literal, metadata, credential, port, reserved and query URLs', async () => {
    const urls = [
      null,
      '',
      'http://music-foundation.org/source',
      'https://127.0.0.1/source',
      'https://127.1/source',
      'https://[::1]/source',
      'https://169.254.169.254/source',
      'https://2130706433/source',
      'https://0x7f000001/source',
      'https://localhost/source',
      'https://test.local/source',
      'https://music.example/source',
      'https://music.example.org/source',
      'https://music.internal/source',
      'https://user:pass@music-foundation.org/source',
      'https://music-foundation.org:8443/source',
      'https://music-foundation.org:443/source',
      'https://music-foundation.org/source?token=secret',
      'https://music-foundation.org/source#section',
      'https://music-foundation.org/a%0db',
      'https://music-foundation.org/a%zz',
      'https://music-foundation.org/a%5Cb',
      'https://music-foundation.org/a%252f',
      'https://music-foundation.org/a b',
      'https://music-foundation.org/' + 'a'.repeat(2048),
    ];
    const before = await counts();
    await act('authenticated', ADMIN, async () => {
      const fingerprint = (await get()).snapshot.fingerprint;
      for (const url of urls) {
        await expect(submit(fingerprint, { url })).rejects.toThrow(/invalid source url/i);
      }
      // Public-shaped encoded path is allowed as text; no fetch or verification.
      const valid = await submit(fingerprint, {
        url: 'https://music-foundation.org/source/entrevista-%C3%A9',
      });
      expect(valid.already_submitted).toBe(false);
    });
    expect(await counts()).toEqual({ ...before, receipts: 3, audits: 3 });
  });

  it('rejects invalid fields, stale/missing fingerprints, cross-record fingerprints and invalid content', async () => {
    const before = await counts();
    await act('authenticated', ADMIN, async () => {
      const f = (await get()).snapshot.fingerprint;
      for (const fingerprint of [null, 'a'.repeat(64)]) {
        await expect(submit(fingerprint)).rejects.toMatchObject(STALE_CONFLICT);
      }
      await expect(submit(f, { id: OTHER })).rejects.toMatchObject(STALE_CONFLICT);
      await expect(submit(f, { field: 'bio' })).rejects.toMatchObject(STALE_CONFLICT);
      await expect(get(PERSON, 'image_url')).rejects.toThrow(/unsupported/i);
      await expect(submit(f, { field: 'image_url' })).rejects.toThrow(/unsupported/i);
      await expect(get(UNKNOWN)).rejects.toThrow(/unavailable/i);
      for (const invalid of [
        { title: null },
        { title: '  ' },
        { title: '<script>test</script>' },
        { title: 'x'.repeat(251) },
        { language: null },
        { language: 'english' },
        { quotes: null },
        { quotes: [] },
        { quotes: [null] },
        { quotes: ['   '] },
        { quotes: ['<script>test</script>'] },
        { quotes: ['x'.repeat(1001)] },
        { quotes: ['a'.repeat(900), 'b'.repeat(900), 'c'.repeat(900)] },
        { quotes: [QUOTE, QUOTE, QUOTE, QUOTE, QUOTE] },
        { basis: 'identity' },
      ])
        await expect(submit(f, invalid)).rejects.toThrow(/invalid|basis/i);
    });
    expect(await counts()).toEqual(before);
  });

  it('detects identity/field drift and ABA without a caller timestamp update; old receipts immutable and stale', async () => {
    const baseline = (await act('authenticated', ADMIN, () => get())).snapshot.fingerprint;
    const old = (await act('authenticated', ADMIN, () => get())).receipts[0];
    for (const [column, value, back] of [
      ['name', 'Renamed synthetic artist', 'Synthetic artist one'],
      ['birth_date', '1980-02-01', '1980-01-01'],
      ['wikidata_qid', 'Q100003', 'Q100001'],
      ['description', 'Changed fictional summary', DESCRIPTION],
    ]) {
      await owner('update public.personalities set ' + column + '=$1 where id=$2', [value, PERSON]);
      await act('authenticated', ADMIN, async () => {
        await expect(submit(baseline)).rejects.toMatchObject(STALE_CONFLICT);
        const state = await get();
        expect(state.snapshot.fingerprint).not.toBe(baseline);
        expect(state.receipts).toContainEqual({ ...old, stale: true });
      });
      await owner('update public.personalities set ' + column + '=$1 where id=$2', [back, PERSON]);
      await act(
        'authenticated',
        ADMIN,
        async () => await expect(submit(baseline)).rejects.toMatchObject(STALE_CONFLICT),
      );
    }
    expect(await counts()).toEqual({ receipts: 3, audits: 3, claims: 0, sources: 0 });
  });

  it('keeps unrelated and no-op edits bounded, but persists a new token for real changes and same-transaction ABA', async () => {
    const getSnapshot = async () => (await act('authenticated', ADMIN, () => get())).snapshot;
    const prior = await getSnapshot();
    const priorCounts = await counts();
    // No write to the private sidecar or sequence for a no-op or unrelated edit.
    const beforeSeq = await readOne<string>(
      'select last_value::text result from api_private.personality_manual_receipt_version_seq',
    );
    await owner(
      "update public.personalities set updated_at=updated_at+interval '1 second',seo_indexable=not seo_indexable,description=description where id=$1",
      [PERSON],
    );
    expect(await getSnapshot()).toEqual(prior);
    expect(
      await readOne<string>(
        'select last_value::text result from api_private.personality_manual_receipt_version_seq',
      ),
    ).toBe(beforeSeq);

    // The trigger detects actual changes, even if both happen in one transaction.
    await db.exec('begin');
    try {
      await owner(
        "update public.personalities set description='Transient fictional summary' where id=$1",
        [PERSON],
      );
      await owner('update public.personalities set description=$1 where id=$2', [
        DESCRIPTION,
        PERSON,
      ]);
      await db.exec('commit');
    } catch (error) {
      await db.exec('rollback');
      throw error;
    }
    const after = await getSnapshot();
    expect(after.field_value).toBe(prior.field_value);
    expect(after.identity).toEqual(prior.identity);
    expect(BigInt(after.record_version)).toBeGreaterThan(BigInt(prior.record_version));
    expect(after.fingerprint).not.toBe(prior.fingerprint);
    await act(
      'authenticated',
      ADMIN,
      async () => await expect(submit(prior.fingerprint)).rejects.toMatchObject(STALE_CONFLICT),
    );
    expect(await counts()).toEqual(priorCounts);
  });

  it('detects all eligible scope change-and-revert cases, even though the final values and timestamp match', async () => {
    const getSnapshot = async () => (await act('authenticated', ADMIN, () => get())).snapshot;
    const before = await counts();
    for (const [column, invalid, restore] of [
      ['visibility', 'draft', 'private'],
      ['review_status', 'archived', 'approved'],
      ['verification_status', 'verified', 'pending'],
      ['is_adult', true, false],
      ['duplicate_of_id', OTHER, null],
      ['enrichment_status', JSON.stringify({ personhood: { verdict: 'non_person' } }), '{}'],
      ['sanctions_status', 'restricted', null],
    ] as const) {
      const prior = await getSnapshot();
      // Both draft/private are eligible; other transitions are deliberately
      // ineligible. Public transitions still use the separate publication guard.
      await owner('update public.personalities set ' + column + '=$1 where id=$2', [
        invalid,
        PERSON,
      ]);
      if (column === 'visibility') {
        expect((await getSnapshot()).fingerprint).not.toBe(prior.fingerprint);
      } else {
        await act(
          'authenticated',
          ADMIN,
          async () => await expect(get()).rejects.toThrow(/unavailable/i),
        );
      }
      await owner('update public.personalities set ' + column + '=$1 where id=$2', [
        restore,
        PERSON,
      ]);
      const latest = await getSnapshot();
      expect(BigInt(latest.record_version)).toBeGreaterThan(BigInt(prior.record_version));
      expect(latest.fingerprint).not.toBe(prior.fingerprint);
      await act(
        'authenticated',
        ADMIN,
        async () => await expect(submit(prior.fingerprint)).rejects.toMatchObject(STALE_CONFLICT),
      );
    }
    expect(await counts()).toEqual(before);
  });

  it('assigns unique insert tokens and does not revalidate a historical snapshot after delete/recreate', async () => {
    const id = '00000000-0000-4000-8000-000000000013';
    const insert = () =>
      owner(
        'insert into public.personalities(id,name,wikidata_qid,description) values ($1,$2,$3,$4)',
        [id, 'Synthetic replacement artist', 'Q100004', DESCRIPTION],
      );
    const getSnapshot = async () => (await act('authenticated', ADMIN, () => get(id))).snapshot;
    const before = await counts();
    await insert();
    const first = await getSnapshot();
    expect(BigInt(first.record_version)).toBeGreaterThan(0n);
    await owner('delete from public.personalities where id=$1', [id]);
    expect(
      await readOne<number>(
        'select count(*)::int result from api_private.personality_manual_receipt_versions where personality_id=$1',
        [id],
      ),
    ).toBe(0);
    await insert();
    const recreated = await getSnapshot();
    expect(recreated.identity).toEqual(first.identity);
    expect(recreated.field_value).toBe(first.field_value);
    expect(BigInt(recreated.record_version)).toBeGreaterThan(BigInt(first.record_version));
    await act(
      'authenticated',
      ADMIN,
      async () => await expect(submit(first.fingerprint, { id })).rejects.toMatchObject(STALE_CONFLICT),
    );
    await owner('delete from public.personalities where id=$1', [id]);
    expect(await counts()).toEqual(before);
  });

  it('denies archived, rejected, duplicate, adult, non-person, sanctions, absent QID and verified rows', async () => {
    for (const [column, value, back] of [
      ['review_status', 'archived', 'approved'],
      ['review_status', 'rejected', 'approved'],
      ['duplicate_of_id', PERSON, null],
      ['is_adult', true, false],
      ['enrichment_status', JSON.stringify({ personhood: { verdict: 'non_person' } }), '{}'],
      ['sanctions_status', 'restricted', null],
      ['wikidata_qid', null, 'Q100002'],
      ['verification_status', 'verified', 'pending'],
    ]) {
      await owner('update public.personalities set ' + column + '=$1 where id=$2', [value, OTHER]);
      await act('authenticated', MOD, async () => {
        await expect(get(OTHER)).rejects.toThrow(/unavailable/i);
        await expect(submit('a'.repeat(64), { id: OTHER })).rejects.toThrow(/unavailable/i);
      });
      await owner('update public.personalities set ' + column + '=$1 where id=$2', [back, OTHER]);
    }
  });

  it('rolls receipt back when audit insert fails, allows legitimate retry, live role membership revocation is honoured', async () => {
    const before = await counts();
    await db.exec("set app.fixture_fail_audit = 'on'");
    try {
      await act('authenticated', ADMIN, async () => {
        const snapshot = (await get(OTHER)).snapshot;
        await expect(submit(snapshot.fingerprint, { id: OTHER })).rejects.toThrow(
          /synthetic audit failure/i,
        );
      });
    } finally {
      await db.exec('reset app.fixture_fail_audit');
    }
    expect(await counts()).toEqual(before);
    await act('authenticated', ADMIN, async () => {
      const s = await get(OTHER);
      expect((await submit(s.snapshot.fingerprint, { id: OTHER })).already_submitted).toBe(false);
    });
    await owner('delete from public.user_roles where user_id=$1', [MOD]);
    await act('authenticated', MOD, async () => {
      await expect(get()).rejects.toThrow(/unauthorized/i);
      await expect(submit('a'.repeat(64))).rejects.toThrow(/unauthorized/i);
    });
    await owner("insert into public.user_roles values ($1,'moderator')", [MOD]);
  });

  it('actual editorial publication guard stays closed despite manual receipt, including public projection isolation', async () => {
    await expect(
      owner("update public.personalities set visibility='public' where id=$1", [OTHER]),
    ).rejects.toThrow(/current verified evidence/i);
    expect(
      await readOne<string>('select visibility result from public.personalities where id=$1', [
        OTHER,
      ]),
    ).toBe('private');
    // Only normal canonical verified claims satisfy the existing guard. Synthetic
    // fixtures simulate those independently, not the new staff intake endpoint.
    await db.exec(`
      insert into public.personality_sources(personality_id,source_url) values ('${OTHER}','${URL}');
      insert into public.personality_claim_sources(personality_id,source_id,field_name,verification_status,
        verified_value,verified_identity,verified_source_url,verified_language)
      select p.id,s.id,f,'verified',to_jsonb(p)->>f,
        api_private.personality_editorial_identity(to_jsonb(p)),s.source_url,'en'
      from public.personalities p join public.personality_sources s on s.personality_id=p.id
      cross join unnest(array['description','lgbti_details','lgbti_connection']) f
      where p.id='${OTHER}';
      update public.personalities set visibility='public' where id='${OTHER}';
    `);
    expect(
      await readOne<string>('select visibility result from public.personalities where id=$1', [
        OTHER,
      ]),
    ).toBe('public');
    await act(
      'authenticated',
      ADMIN,
      async () => await expect(get(OTHER)).rejects.toThrow(/unavailable/i),
    );
    await act('anon', null, async () => {
      expect(
        (await owner('select id from public.personalities where id=$1', [OTHER])).rows,
      ).toEqual([{ id: OTHER }]);
      await expect(get(OTHER)).rejects.toThrow(/permission denied/i);
      await expect(owner('select * from api_private.personality_manual_receipts')).rejects.toThrow(
        /permission denied/i,
      );
    });
    expect(
      await readOne<number>(
        'select count(*)::int result from api_private.personality_manual_receipts where personality_id=$1',
        [OTHER],
      ),
    ).toBe(1);
  });

  it('returns at most 50 exact-field receipts with an explicit truncation flag and no cross-entity data', async () => {
    const before = await counts();
    await act('authenticated', ADMIN, async () => {
      const snapshot = (await get()).snapshot;
      for (let i = 0; i < 51; i++) {
        await submit(snapshot.fingerprint, { quotes: ['Bounded synthetic evidence excerpt ' + i] });
      }
      const result = await get();
      expect(result.has_more).toBe(true);
      expect(result.receipts).toHaveLength(50);
      expect(
        result.receipts.every((receipt) => receipt.identity_snapshot.wikidata_qid === 'Q100001'),
      ).toBe(true);
      const otherField = await get(PERSON, 'lgbti_connection');
      expect(otherField.has_more).toBe(false);
      expect(otherField.receipts).toHaveLength(1);
    });
    const after = await counts();
    expect(Number(after.receipts) - Number(before.receipts)).toBe(51);
    expect(Number(after.audits) - Number(before.audits)).toBe(51);
    expect(after.claims).toBe(before.claims);
    expect(after.sources).toBe(before.sources);
  });
});
