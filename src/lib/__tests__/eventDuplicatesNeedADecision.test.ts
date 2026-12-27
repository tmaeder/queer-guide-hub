/** Real pairs review_default_deny closed as "not a duplicate" because the AI was unsure. */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { afterAll, beforeAll, expect, it } from 'vitest';

const DIR = join(process.cwd(), 'supabase', 'migrations');
const SQL = readFileSync(
  join(
    DIR,
    readdirSync(DIR).find((f) => f.endsWith('_event_duplicates_need_a_decision.sql'))!,
  ),
  'utf8',
);
const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
let db: PGlite;

beforeAll(async () => {
  db = new PGlite({ extensions: { unaccent } });
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema api_private; create schema extensions; create schema cron; create extension unaccent schema extensions;
    create function dedup_despace(t text) returns text language sql immutable as $$select regexp_replace(lower(extensions.unaccent('extensions.unaccent'::regdictionary,t)),'[^a-z0-9]+','','g')$$;
    create table events(id uuid primary key,title text,start_date timestamptz,city_id uuid,venue_id uuid,venue_name text,duplicate_of_id uuid);
    create table dedup_review_queue(id uuid primary key default gen_random_uuid(),entity_type text default 'event',keep_id uuid,drop_id uuid,status text,
      reviewer_id uuid,reviewer_note text,reviewed_at timestamptz,decision_kind text default 'none',created_at timestamptz default now());
    create table admin_automations(slug text,enabled boolean,schedule text,action jsonb);
    insert into admin_automations values('review_default_deny',false,'*/5 * * * *','{"command":"select 1"}');
    create table cron.job(jobname text);
    create function cron.schedule(n text,s text,c text) returns bigint language sql as 'insert into cron.job values(n) returning 1::bigint';
    create function api_private.same_verified_festival_occurrence(uuid,uuid) returns boolean language sql as 'select false';
    create function run_dedup_review_autoapprove(numeric,integer) returns bigint language sql as $f$
      select count(*) from public.dedup_review_queue q where status='open' and (false
        or (q.entity_type = 'event' and api_private.same_verified_festival_occurrence(q.keep_id, q.drop_id))) $f$;
    create function api_private.run_review_default_deny(integer,boolean) returns bigint language sql as $f$
      select count(*) from (values ('{"queue_type":"dedup-review","content_type":"event","meta":{"reason":"x"}}'::jsonb),('{"queue_type":"dedup-review","content_type":"venue","meta":{"reason":"x"}}'),('{"queue_type":"tags","content_type":"event"}')) wl(item) where true
   and not (wl.item->>'queue_type' = 'dedup-review' and wl.item#>>'{meta,reason}' = 'google_place_id') $f$;`);
  await db.query(`insert into events(id,title) select x,'e' from unnest($1::uuid[]) x; `, [
    [id(1), id(2), id(3), id(4)],
  ]);
  await db.query('update events set duplicate_of_id=$1 where id=$2', [id(1), id(4)]);
  await db.query(
    `insert into dedup_review_queue(id,keep_id,drop_id,status,reviewer_note,reviewer_id) values
      ($1,$1,$2,'rejected','Default deny: automated research',null),
      ($2,$1,$3,'rejected','Different events',$1),
      ($3,$1,$4,'rejected','Default deny: automated research',null)`,
    [id(1), id(2), id(3), id(4)],
  );
  await db.exec(SQL);
}, 60_000);
afterAll(() => db.close());

const same = async (
  a: [string, string | null],
  b: [string, string | null],
  over: { start?: string; city?: string; venueIds?: [string, string] } = {},
) => {
  const t = '2027-01-23T21:00:00Z';
  await db.query(
    `insert into events(id,title,venue_name,start_date,city_id,venue_id) values($1,$2,$3,$7,$8,$10),($4,$5,$6,$9,$11,$12)
     on conflict(id) do update set title=excluded.title,venue_name=excluded.venue_name,start_date=excluded.start_date,city_id=excluded.city_id,venue_id=excluded.venue_id`,
    [
      id(11),
      a[0],
      a[1],
      id(12),
      b[0],
      b[1],
      t,
      id(20),
      over.start ?? t,
      over.venueIds?.[0] ?? null,
      over.city ?? id(20),
      over.venueIds?.[1] ?? null,
    ],
  );
  const { rows } = await db.query<{ r: boolean }>(
    'select api_private.event_pair_clearly_same($1,$2) r',
    [id(11), id(12)],
  );
  return rows[0].r;
};

it.each<[[string, string], [string, string]]>([
  [
    ['GOLDEN TOLERDANCE – EURO-DISCO', 'ISC'],
    ['Golden Tolerdance – Eurodisco', 'ISC Club'],
  ],
  [
    ['Ring in 2027 in the Napoleon Room', 'Club Café'],
    ['Ring in 2027 in the Napoleon Room at Club Café', 'Club Café'],
  ],
  [
    ['Born This Way', 'Gaskessel'],
    ['Born this way // Gaskessel', 'Gaskessel'],
  ],
  [
    ['Dragged From The Grave', 'Anthem Orlando'],
    ['Dragged From The Grave (Jan 18)', 'Anthem Orlando'],
  ],
  [
    ['Coward', 'Kino Rex'],
    ['Coward', 'Rex 2'],
  ],
  [
    ['Stamm SnKx', 'Stammbar'],
    ['STAMM SnKx', 'Stamm Bar'],
  ],
])('%j and %j are one event', async (a, b) => {
  expect(await same(a, b)).toBe(true);
});

it.each<[[string, string | null], [string, string | null]]>([
  [
    ['All Things Britney & Rihanna', 'Sidetrack'],
    ['All Things Gaga', 'Sidetrack'],
  ],
  [
    ['Soirée Lausanne Pride', 'Le Bourg'],
    ['Soirée Lausanne Pride', 'Le Romandie'],
  ],
  [
    ['Querelle', 'Folklor Club'],
    ['Querelle II', 'Folklor Club'],
  ],
  [
    ['Flesh & Fuel', 'Rex 1'],
    ['Flesh & Fuel', 'Rex 2'],
  ],
  [
    ['Flesh & Fuel', 'Kino Rex'],
    ['Flesh & Fuel', 'Kellerkino'],
  ],
  [
    ['GayDays Expo', 'Holiday Inn'],
    ['GayDays After Dark', 'Holiday Inn'],
  ],
  [
    ['Heldenbar', 'Provitreff'],
    ['Heldenbar: Pink Apple Bingo', 'Provitreff'],
  ],
  [
    ['Workshop (Group A)', 'Center'],
    ['Workshop (Group B)', 'Center'],
  ],
  [
    ['Watch Party Wednesday', 'Dani’s Queer Bar'],
    ['Watch Party Wednesday', null],
  ],
])('%j and %j stay with a person', async (a, b) => {
  expect(await same(a, b)).toBe(false);
});

it('needs the same time, city and linked venue', async () => {
  const e: [string, string] = ['Milk Pride', 'Heaven'];
  expect(await same(e, e)).toBe(true);
  expect(await same(e, e, { start: '2027-01-30T21:00:00Z' })).toBe(false);
  expect(await same(e, e, { city: id(21) })).toBe(false);
  expect(await same(e, e, { venueIds: [id(30), id(31)] })).toBe(false);
});

it('reopens only what the AI could not decide, and keeps the default away from event pairs', async () => {
  const { rows } = await db.query(`select id from dedup_review_queue where status='open'`);
  expect(rows).toEqual([{ id: id(1) }]);
  const deny = await db.query<{ r: number }>(
    'select api_private.run_review_default_deny(1,true)::int r',
  );
  // The venue pair and the tag case; not the event pair.
  expect(deny.rows[0].r).toBe(2);
  expect(
    (
      await db.query(
        `select enabled,(select count(*)::int from cron.job) jobs from admin_automations`,
      )
    ).rows,
  ).toEqual([{ enabled: true, jobs: 1 }]);
});
