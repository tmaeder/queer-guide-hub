/** The default-deny run as production has it (base plus its patches), executed against Postgres. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const DIR = join(process.cwd(), 'supabase', 'migrations');
const read = (version: string) =>
  readFileSync(
    join(
      DIR,
      readdirSync(DIR).find((f) => f.startsWith(version))!,
    ),
    'utf8',
  );
const between = (sql: string, from: string, to: string) => {
  const start = sql.indexOf(from);
  const end = sql.indexOf(to, start + from.length);
  if (start < 0 || end < 0) throw new Error(`not found: ${from}`);
  return sql.slice(start, end + to.length);
};
const BOUNDED = read('99991798310485');

let db: PGlite;
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const run = async () =>
  (
    await db.query<{ r: Record<string, unknown> }>(
      'select api_private.run_review_default_deny(150,false) r',
    )
  ).rows[0].r;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create schema api_private; create schema auth; create schema cron;
    create role anon; create role authenticated; create role service_role;
    create function auth.uid() returns uuid language sql as 'select null::uuid';
    create function api_private.assert_jev_internal() returns void language sql as 'select';
    create function api_private.admin_review_needs_human(text[],jsonb,text,text,boolean) returns boolean language sql as 'select true';
    create table public.admin_automations(slug text primary key,enabled boolean,lifecycle_state text,
      consecutive_failures int,schedule text,action jsonb,updated_at timestamptz);
    create table public.admin_review_cases(id uuid primary key,family text,members jsonb default '[]',item jsonb,
      fingerprint text,active boolean default true,updated_at timestamptz);
    create function api_private.jev_apply(public.admin_review_cases,jsonb,jsonb,text) returns void language sql as 'select';
    create table public.admin_review_case_worklist(id uuid,fingerprint text,outcome jsonb,work_stage text,item jsonb,
      source_keys text[],read_risk text,read_escalated boolean,created_at timestamptz default now());
    create table public.admin_review_decisions(queue_key text,item_id uuid,actor_id uuid,decision text,notes text,actor_kind text);
    create table public.events(id uuid primary key,status text,duplicate_of_id uuid);
    create table public.tag_suggestions(id uuid primary key,status text default 'pending',source text default 'entity-tag-rules-v1',
      entity_type text default 'event',entity_id uuid,reviewed_by uuid,reviewed_at timestamptz);
    create function public.tag_guard() returns trigger language plpgsql as $$begin
      if new.id='${id(1)}' then raise exception 'one bad row';end if; return new;end$$;
    create trigger tag_guard before update on public.tag_suggestions for each row execute function public.tag_guard();
    create table cron.job(jobname text primary key,schedule text,command text,active boolean default true);
    create function cron.schedule(text,text,text) returns bigint language sql as $$
      insert into cron.job values($1,$2,$3,true) on conflict(jobname) do update set active=true returning 1::bigint$$;
    create function public.admin_automation_effective_command(text,text) returns text language sql as 'select $2';
    insert into public.admin_automations values
      ('review_default_deny',false,'auto_paused',3,'*/5 * * * *','{"command":"select 1"}'),
      ('review_city_identity',false,'auto_paused',3,'3-59/5 * * * *','{"command":"select 2"}'),
      ('someone_else',false,'auto_paused',3,'* * * * *','{"command":"select 3"}');
  `);
  await db.exec(
    between(
      read('99991797584879'),
      'create or replace function api_private.run_review_default_deny',
      'end $fn$;',
    ),
  );
  await db.exec(between(read('99991798035328'), 'do $patch$', 'end $patch$;'));
  await db.exec(BOUNDED);
}, 60_000);
afterAll(() => db.close());

beforeEach(async () => {
  await db.exec(
    'truncate public.tag_suggestions,public.events,public.admin_review_cases,public.admin_review_case_worklist,public.admin_review_decisions',
  );
});

async function pastEventTags(count: number) {
  await db.exec(`
    insert into public.events values('${id(900)}','completed',null),('${id(901)}','active',null);
    insert into public.tag_suggestions(id,entity_id)
      select ('00000000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid,'${id(900)}' from generate_series(1,${count}) n;
    insert into public.tag_suggestions(id,entity_id) values('${id(800)}','${id(901)}');
    insert into public.admin_review_cases(id,item) select id,jsonb_build_object('queue_type','tags','id',id) from public.tag_suggestions;
  `);
}
const pending = async () =>
  (
    await db.query<{ n: number }>(
      `select count(*)::int n from public.tag_suggestions where status='pending'`,
    )
  ).rows[0].n;

describe('review default deny, bounded', () => {
  it('works through a backlog in portions instead of all at once', async () => {
    await pastEventTags(90);
    const first = await run();
    expect(first).toMatchObject({ past_event_tags: 39, stopped_early: false });
    expect(await pending()).toBe(52);
    await run();
    await run();
    // The bad row and the upcoming event's proposal stay.
    expect(await pending()).toBe(2);
  });

  it('keeps the rest when one proposal cannot be closed', async () => {
    await pastEventTags(3);
    expect(await run()).toMatchObject({
      past_event_tags: 2,
      skipped: 1,
      errors: { 'one bad row': 1 },
    });
    const open = await db.query<{ id: string }>(
      'select id from public.admin_review_cases where active order by id',
    );
    expect(open.rows.map((r) => r.id)).toEqual([id(1), id(800)]);
  });

  it('stops by itself when the time is used up and keeps what is done', async () => {
    const def = (
      await db.query<{ d: string }>(
        `select pg_get_functiondef('api_private.run_review_default_deny(integer,boolean)'::regprocedure) d`,
      )
    ).rows[0].d;
    expect(def).toContain("interval '45 seconds'");
    await db.exec(def.replace("interval '45 seconds'", "interval '-1 second'"));
    await pastEventTags(5);
    expect(await run()).toMatchObject({ past_event_tags: 0, stopped_early: true });
    await db.exec(def);
  });

  it('switches on these two automations and no other', async () => {
    const { rows } = await db.query(
      'select slug,enabled,consecutive_failures n from public.admin_automations order by slug',
    );
    expect(rows).toEqual([
      { slug: 'review_city_identity', enabled: true, n: 0 },
      { slug: 'review_default_deny', enabled: true, n: 0 },
      { slug: 'someone_else', enabled: false, n: 3 },
    ]);
    expect((await db.query('select jobname from cron.job')).rows).toHaveLength(2);
  });

  it('can be applied twice', async () => {
    await expect(db.exec(BOUNDED)).resolves.toBeDefined();
  });
});
