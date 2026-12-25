// Runs *_venue_status_checks end to end in PGlite, together with the real
// closure trigger, the real nightly closure job and the real
// admin_review_action body it patches. Everything else is a minimal stand-in.
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const dir = resolve(process.cwd(), 'supabase/migrations');
const read = (f: string) => readFileSync(resolve(dir, f), 'utf8');
const migration = read(readdirSync(dir).find((f) => f.endsWith('_venue_status_checks.sql'))!);
const cut = (sql: string, from: string, to: string) => {
  const i = sql.indexOf(from);
  const j = sql.indexOf(to, i);
  if (i < 0 || j < 0) throw new Error(`not found: ${from}`);
  return sql.slice(i, j + to.length);
};
const closure = read('20260914130200_location_closure_reference.sql');
const closureSync = cut(
  closure,
  'CREATE OR REPLACE FUNCTION public.venues_closure_sync()',
  'FOR EACH ROW EXECUTE FUNCTION public.venues_closure_sync();',
);
const nightlyJob = cut(
  read('99991789897891_venue_closure_decision_funnel.sql'),
  'CREATE OR REPLACE FUNCTION public.run_venue_closure_decision',
  '$function$;',
);
const reviewSql = read('20261117230414_fix_general_review_resolver_profile.sql');
const reviewAction =
  reviewSql.slice(
    reviewSql.indexOf('CREATE OR REPLACE FUNCTION api_private.admin_review_action'),
    reviewSql.lastIndexOf('$function$') + '$function$'.length,
  ) + ';';

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const VENUE = uid(100);
const VENUE_OPEN = uid(101);
const VENUE_RISK = uid(102);
const VENUE_NO_COUNTRY = uid(103);
const VENUE_DUP = uid(104);
const SAFE = uid(200);
const RISK = uid(201);
const [ANN, BEN, NEWBIE, ADMIN, MOD] = [1, 2, 3, 8, 9].map(uid);

const schema = `
set check_function_bodies = off;
create role anon; create role authenticated; create role service_role;
create schema auth; create schema api_private; create schema cron;
grant usage on schema public, auth, api_private to anon, authenticated, service_role;
create type public.app_role as enum ('admin','moderator','editor','user');
create table auth.users (id uuid primary key, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
create function public.has_role_jwt(r public.app_role) returns boolean language sql stable as
  $$ select current_setting('test.role', true) = r::text $$;
create function public.has_any_role_jwt(r public.app_role[]) returns boolean language sql stable as
  $$ select current_setting('test.role', true) = any(r::text[]) $$;
create function public.assert_admin_or_internal() returns void language sql as $$ select $$;
create table public.countries (id uuid primary key, high_risk boolean);
create table public.cities (id uuid primary key, country_id uuid);
create function public.location_is_high_risk(p_country uuid, p_city uuid) returns boolean language sql stable as
  $$ select exists (select 1 from public.countries where id = p_country and high_risk) $$;
${cut(closure, 'CREATE TABLE IF NOT EXISTS public.location_closure_statuses', ');\n')}
insert into public.location_closure_statuses values
  ('open','','',false,false,true,1),('unknown','','',false,false,true,2),
  ('presumed_closed','','',true,false,true,3),('permanently_closed','','',true,true,false,4);
create table public.venues (
  id uuid primary key, name text, city text, country text, website text, city_id uuid, country_id uuid,
  closure_status text not null default 'open' references public.location_closure_statuses(slug),
  closed_at timestamptz, closed_on date, closed_on_precision text, closure_source text,
  seo_indexable boolean default true, duplicate_of_id uuid, review_status text, url_status text,
  url_checked_at timestamptz, is_featured boolean, needs_attention boolean,
  created_at timestamptz default now() - interval '2 years', updated_at timestamptz default now());
create table public.venue_sources (
  id uuid primary key default gen_random_uuid(), venue_id uuid, source_slug text, source_entity_id text,
  source_url text, payload jsonb, confidence numeric, is_primary boolean, first_seen_at timestamptz,
  last_seen_at timestamptz, unique (source_slug, source_entity_id));
create table public.venue_reviews (venue_id uuid);
create table public.venue_checkins (venue_id uuid, user_id uuid);
create table public.venue_closed_audit (id bigserial primary key, venue_id uuid, closed_at timestamptz,
  reason text, detail jsonb, reverted_at timestamptz, created_at timestamptz default now());
create table public.entity_existence_audit (id bigserial primary key, entity_type text, entity_id uuid,
  action text, reverted_at timestamptz, reverted_by uuid);
create table public.entity_review_queue (
  id uuid primary key default gen_random_uuid(), entity_type text not null, entity_id uuid not null,
  field text not null, proposed_value jsonb not null, citations jsonb not null default '[]', model text,
  status text not null default 'open', reviewer_id uuid, reviewer_note text,
  created_at timestamptz default now(), reviewed_at timestamptz);
create unique index uq_erq_open on public.entity_review_queue (entity_type, entity_id, field) where status = 'open';
create table public.admin_lifecycle_audit (entity_type text, entity_id uuid, action text);
create table public.admin_review_sources (queue_key text primary key, view_name name, label text,
  min_role public.app_role, risk text, sla_hours int, priority_weight int, can_reopen boolean default false,
  active boolean default true, lock_table name);
create table public.admin_review_decisions (queue_key text, item_id uuid, actor_id uuid, decision text, notes text);
create table public.tag_suggestions (id uuid);
create table public.admin_automations (slug text primary key, name text, description text, managed_by text,
  enabled boolean, trigger jsonb, schedule text, action jsonb, lifecycle_state text);
create function public.admin_automation_effective_command(a text, b text) returns text language sql as $$ select b $$;
create table cron.job (jobname text, schedule text, command text);
create function cron.schedule(a text, b text, c text) returns bigint language sql as
  $$ insert into cron.job values (a, b, c); select 1::bigint $$;
create function api_private.jev_context(p uuid, l boolean) returns jsonb language plpgsql as
  $$ begin if 'x' = any(array['submissions','automation','feedback','trip-geography']) then null; end if; return null; end $$;
create function api_private.run_review_default_deny(a integer, b boolean) returns jsonb language plpgsql as
  $$ declare h constant text[] := array['personality-publication','editorial','association-membership']; begin return to_jsonb(h); end $$;
create function api_private.export_my_data(p_user_id uuid) returns jsonb language sql as
  $$ select jsonb_build_object('venue_checkins', (select jsonb_agg(to_jsonb(x)) from public.venue_checkins x where x.user_id = p_user_id)) $$;
${closureSync}
${nightlyJob}
${reviewAction}
`;

let db: PGlite;
const rows = async <T>(sql: string) => (await db.query<T>(sql)).rows;
/** Run as an API role with a session, the way PostgREST does. */
async function as<T>(role: string, user: string | null, sql: string, appRole = 'user'): Promise<T> {
  await db.exec(`set test.uid = '${user ?? ''}'; set test.role = '${appRole}'; set role ${role};`);
  try {
    return (await db.query<{ r: T }>(sql)).rows[0]?.r;
  } finally {
    await db.exec(`reset role; set test.uid = ''; set test.role = '';`);
  }
}
type Submit = { ok: boolean; reason?: string };
const submit = (user: string, venue: string, answer: string, note = '', link = '') =>
  as<Submit>(
    'authenticated',
    user,
    `select public.submit_venue_status_report('${venue}', '${answer}', '${note}', '${link}') r`,
  );
const mine = (user: string, venue: string) =>
  as<Record<string, unknown>>(
    'authenticated',
    user,
    `select public.get_my_venue_status_report('${venue}') r`,
  );
const inbox = () =>
  rows<{ id: string; meta: Record<string, unknown> }>(
    'select * from public.admin_review_src_venue_status_reports',
  );
// The public wrapper is a definer-backed RPC; its own role check is what is tested here.
const decide = async (action: string, payload: object, role = 'admin') => {
  await db.exec(`set test.uid = '${ADMIN}'; set test.role = '${role}';`);
  try {
    await db.query(
      `select api_private.admin_review_action('venue-status-reports', '${VENUE}', '${action}', 'checked', false, '${JSON.stringify(payload)}')`,
    );
  } finally {
    await db.exec(`set test.uid = ''; set test.role = '';`);
  }
};
const venue = async () =>
  (
    await rows<{
      closure_status: string;
      closed_at: Date | null;
      closure_source: string | null;
      needs_attention: boolean;
    }>(`select * from public.venues where id = '${VENUE}'`)
  )[0];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(schema);
  await db.exec(`begin; ${migration} commit;`);
}, 60_000);
afterAll(() => db.close());

beforeEach(async () => {
  await db.exec(`
    delete from api_private.venue_status_reports; delete from public.venues; delete from auth.users;
    delete from public.countries; delete from public.venue_sources; delete from public.venue_closed_audit;
    delete from public.entity_review_queue; delete from public.admin_review_decisions;
    delete from public.admin_lifecycle_audit; delete from public.entity_existence_audit;
    insert into public.countries values ('${SAFE}', false), ('${RISK}', true);
    insert into auth.users select x::uuid, now() - interval '1 year' from unnest(array['${ANN}','${BEN}','${ADMIN}','${MOD}']) x;
    insert into auth.users values ('${NEWBIE}', now() - interval '2 days');
    insert into public.venues (id, name, country_id, closure_status, url_status, url_checked_at) values
      ('${VENUE}', 'Bar', '${SAFE}', 'presumed_closed', 'broken', now()),
      ('${VENUE_OPEN}', 'Open bar', '${SAFE}', 'open', 'ok', now()),
      ('${VENUE_RISK}', 'Risk bar', '${RISK}', 'presumed_closed', 'broken', now()),
      ('${VENUE_NO_COUNTRY}', 'Nowhere', null, 'presumed_closed', 'broken', now());
    insert into public.venue_closed_audit (venue_id, closed_at, reason)
      values ('${VENUE}', now(), 'multi_signal_broken_url_and_stale');`);
});

describe('who can reach member answers', () => {
  it('anon cannot call any of the functions', async () => {
    for (const call of [
      `submit_venue_status_report('${VENUE}', 'open')`,
      `get_my_venue_status_report('${VENUE}')`,
      `withdraw_venue_status_report('${VENUE}')`,
      `admin_venue_status_reports('${VENUE}')`,
    ]) {
      await expect(as('anon', null, `select public.${call} r`)).rejects.toThrow(
        /permission denied/,
      );
    }
  });

  it('no API role can read the table, the view or the inbox source, admins included', async () => {
    await submit(ANN, VENUE, 'open');
    for (const role of ['anon', 'authenticated', 'service_role']) {
      for (const rel of [
        'api_private.venue_status_reports',
        'api_private.venue_status_reports_current',
        'public.admin_review_src_venue_status_reports',
      ]) {
        await expect(as(role, ADMIN, `select 1 r from ${rel}`, 'admin')).rejects.toThrow(
          /permission denied/,
        );
      }
    }
  });

  it('a member sees and withdraws only their own answer', async () => {
    await submit(ANN, VENUE, 'closed', 'Boarded up');
    expect(await mine(ANN, VENUE)).toMatchObject({ eligible: true, answer: 'closed' });
    expect(await mine(BEN, VENUE)).toMatchObject({ eligible: true, answer: null, note: null });
    await as('authenticated', BEN, `select public.withdraw_venue_status_report('${VENUE}') r`);
    expect(await mine(ANN, VENUE)).toMatchObject({ answer: 'closed' });
    await as('authenticated', ANN, `select public.withdraw_venue_status_report('${VENUE}') r`);
    expect(await mine(ANN, VENUE)).toMatchObject({ answer: null });
  });

  it('only an admin reads the evidence, and it names nobody', async () => {
    await submit(ANN, VENUE, 'closed', 'Boarded up', 'https://example.org/a');
    await submit(BEN, VENUE, 'open');
    const call = `select public.admin_venue_status_reports('${VENUE}') r`;
    await expect(as('authenticated', ANN, call)).rejects.toThrow(/Administrator/);
    await expect(as('authenticated', MOD, call, 'moderator')).rejects.toThrow(/Administrator/);
    const evidence = await as<Record<string, unknown>>('authenticated', ADMIN, call, 'admin');
    expect(evidence).toEqual({
      open: 1,
      closed: 1,
      not_sure: 0,
      comments: [
        {
          answer: 'closed',
          note: 'Boarded up',
          link: 'https://example.org/a',
          month: expect.stringMatching(/^\d{4}-\d{2}$/),
        },
      ],
    });
  });

  it('the inbox row carries counts only', async () => {
    await submit(ANN, VENUE, 'closed', 'Boarded up', 'https://example.org/a');
    const text = JSON.stringify(await inbox());
    expect(text).toContain('"closed":1');
    for (const secret of [ANN, 'Boarded', 'example.org']) expect(text).not.toContain(secret);
  });
});

describe('answering', () => {
  it('never changes the venue, however many members agree', async () => {
    const before = await venue();
    for (const user of [ANN, BEN, ADMIN, MOD]) await submit(user, VENUE, 'open');
    expect(await venue()).toEqual(before);
  });

  it('keeps one current answer per member and venue', async () => {
    await submit(ANN, VENUE, 'closed');
    await submit(ANN, VENUE, 'open');
    expect((await inbox())[0].meta).toMatchObject({ open: 1, closed: 0 });
  });

  it.each([
    ['an open venue', VENUE_OPEN],
    ['a high-risk country', VENUE_RISK],
    ['an unknown country', VENUE_NO_COUNTRY],
  ])('is not offered for %s', async (_name, id) => {
    expect(await mine(ANN, id)).toEqual({ eligible: false });
    expect(await submit(ANN, id, 'open')).toMatchObject({ ok: false, reason: 'unavailable' });
  });

  it('is not offered to a new account', async () => {
    expect(await mine(NEWBIE, VENUE)).toEqual({ eligible: false });
    expect(await submit(NEWBIE, VENUE, 'open')).toMatchObject({ ok: false });
  });

  it('refuses unknown answers and links that are not web links', async () => {
    expect(await submit(ANN, VENUE, 'demolished')).toMatchObject({ reason: 'invalid' });
    expect(await submit(ANN, VENUE, 'open', '', 'javascript:alert(1)')).toMatchObject({
      reason: 'invalid_link',
    });
    expect(await submit(ANN, VENUE, 'open', 'x'.repeat(501))).toMatchObject({ reason: 'invalid' });
  });

  it('stops after 10 venues in a day but still lets a member correct an answer', async () => {
    await db.exec(`insert into public.venues (id, name, country_id, closure_status)
      select ('00000000-0000-4000-8000-0000000005' || lpad(g::text, 2, '0'))::uuid, 'V', '${SAFE}', 'presumed_closed'
      from generate_series(1, 11) g`);
    for (let i = 1; i <= 10; i++)
      expect(await submit(ANN, uid(500 + i), 'open')).toEqual({ ok: true });
    expect(await submit(ANN, uid(511), 'open')).toMatchObject({ reason: 'rate_limited' });
    expect(await submit(ANN, uid(501), 'closed')).toEqual({ ok: true });
  });
});

describe('the admin decision', () => {
  it('queues open/closed answers, not "not sure" alone', async () => {
    await submit(ANN, VENUE, 'not_sure');
    expect(await inbox()).toHaveLength(0);
    await submit(BEN, VENUE, 'closed');
    expect(await inbox()).toHaveLength(1);
  });

  it('confirming open survives the nightly closure job', async () => {
    await submit(ANN, VENUE, 'open');
    await decide('approve', { closure_status: 'open' });
    expect(await venue()).toMatchObject({ closure_status: 'open', closed_at: null });
    // The link is checked again after the decision and still fails.
    await db.exec(
      `update public.venues set url_checked_at = now() + interval '1 day' where id = '${VENUE}'`,
    );
    await db.query('select public.run_venue_closure_decision(false)');
    expect((await venue()).closure_status).toBe('open');
    // Control: without the sighting the same job closes it.
    await db.exec(`delete from public.venue_sources`);
    await db.query('select public.run_venue_closure_decision(false)');
    expect((await venue()).closure_status).toBe('presumed_closed');
  });

  it('confirming closed stores the source and is logged without naming members', async () => {
    await submit(ANN, VENUE, 'closed', 'Boarded up');
    await db.exec(`insert into public.entity_review_queue (entity_type, entity_id, field, proposed_value)
      values ('venue', '${VENUE}', 'closure_status', '{"value":"presumed_closed"}')`);
    await decide('approve', {
      closure_status: 'permanently_closed',
      closure_source: 'https://example.org/closed',
    });
    expect(await venue()).toMatchObject({
      closure_status: 'permanently_closed',
      closure_source: 'https://example.org/closed',
      needs_attention: false,
    });
    const log = await rows<Record<string, unknown>>(
      'select status, reviewer_id, proposed_value, citations from public.entity_review_queue order by status',
    );
    expect(log.map((r) => r.status)).toEqual(['approved', 'superseded']);
    expect(log[0]).toMatchObject({
      reviewer_id: ADMIN,
      proposed_value: { value: 'permanently_closed' },
    });
    expect(JSON.stringify(log)).not.toContain('Boarded');
    expect(JSON.stringify(log)).not.toContain(ANN);
    expect(await inbox()).toHaveLength(0);
  });

  it('"still unclear" leaves the venue alone until someone answers anew', async () => {
    await submit(ANN, VENUE, 'closed');
    const before = await venue();
    await decide('reject', {});
    expect(await venue()).toEqual(before);
    expect(await inbox()).toHaveLength(0);
    await submit(ANN, VENUE, 'closed');
    expect(await inbox()).toHaveLength(0);
    await submit(ANN, VENUE, 'open');
    expect(await inbox()).toHaveLength(1);
  });

  it('needs an explicit outcome and an admin', async () => {
    await submit(ANN, VENUE, 'closed');
    await expect(decide('approve', {})).rejects.toThrow(/Choose open or permanently closed/);
    await expect(decide('approve', { closure_status: 'demolished' })).rejects.toThrow(/Choose/);
    await expect(decide('approve', { closure_status: 'open' }, 'moderator')).rejects.toThrow(
      /cannot decide/,
    );
    expect((await venue()).closure_status).toBe('presumed_closed');
  });
});

describe('merge, export and retention', () => {
  const left = async () =>
    (await rows<{ n: number }>('select count(*)::int n from api_private.venue_status_reports'))[0]
      .n;
  const purge = () => db.query('select api_private.run_venue_status_report_purge()');

  it('counts answers on a merged duplicate once per member', async () => {
    await db.exec(`insert into public.venues (id, name, country_id, closure_status)
      values ('${VENUE_DUP}', 'Bar copy', '${SAFE}', 'presumed_closed')`);
    await submit(ANN, VENUE, 'closed');
    await submit(ANN, VENUE_DUP, 'closed');
    await submit(BEN, VENUE_DUP, 'closed');
    await db.exec(
      `update public.venues set duplicate_of_id = '${VENUE}' where id = '${VENUE_DUP}'`,
    );
    expect((await inbox()).map((r) => [r.id, r.meta.closed])).toEqual([[VENUE, 2]]);
    await decide('approve', { closure_status: 'permanently_closed' });
    expect(
      await rows('select 1 from api_private.venue_status_reports where reviewed_at is null'),
    ).toHaveLength(0);
  });

  it('exports a member’s own answers only', async () => {
    await submit(ANN, VENUE, 'closed', 'mine');
    await submit(BEN, VENUE, 'closed', 'theirs');
    const [{ r }] = await rows<{ r: unknown }>(`select api_private.export_my_data('${ANN}') r`);
    expect(JSON.stringify(r)).toContain('mine');
    expect(JSON.stringify(r)).not.toContain('theirs');
  });

  it('deletes 30 days after a decision, after 12 months, and in newly high-risk countries', async () => {
    await submit(ANN, VENUE, 'closed');
    await submit(BEN, VENUE, 'closed');
    await purge();
    expect(await left()).toBe(2);
    await db.exec(
      `update api_private.venue_status_reports set reviewed_at = now() - interval '31 days' where user_id = '${ANN}'`,
    );
    await purge();
    expect(await left()).toBe(1);
    await db.exec(
      `update api_private.venue_status_reports set updated_at = now() - interval '13 months'`,
    );
    await purge();
    expect(await left()).toBe(0);
    await submit(ANN, VENUE, 'closed');
    await db.exec(`update public.countries set high_risk = true`);
    await purge();
    expect(await left()).toBe(0);
  });

  it('starts the 30 days when the venue was decided elsewhere, and drops anonymised members', async () => {
    await submit(ANN, VENUE, 'closed');
    await submit(BEN, VENUE, 'closed');
    await db.exec(`update public.venues set closure_status = 'open' where id = '${VENUE}';
      insert into public.admin_lifecycle_audit values ('user', '${BEN}', 'anonymize')`);
    await purge();
    expect(
      await rows(
        'select user_id, reviewed_at is not null as decided from api_private.venue_status_reports',
      ),
    ).toEqual([{ user_id: ANN, decided: true }]);
    await db.exec(`delete from auth.users where id = '${ANN}'`);
    expect(await left()).toBe(0);
  });

  it('keeps member checks out of the machine paths', async () => {
    const [{ d }] = await rows<{ d: string }>(
      `select pg_get_functiondef('api_private.jev_context(uuid,boolean)'::regprocedure)
        || pg_get_functiondef('api_private.run_review_default_deny(integer,boolean)'::regprocedure) d`,
    );
    expect(d.match(/'venue-status-reports'/g)).toHaveLength(2);
  });
});
