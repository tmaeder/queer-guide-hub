import { expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

// A page AgendaQ reused for yearly editions becomes its latest edition. Real
// series and unclear pages must not move.
const sql = readFileSync(
  resolve(
    __dirname,
    '../../../supabase/migrations/99991798402749_agendaq_reused_page_latest_edition.sql',
  ),
  'utf8',
);

type Row = {
  start_date: Date;
  end_date: Date;
  ticket_url: string | null;
  field_provenance: { earlier_editions?: unknown[] } | null;
};
const cal = (start: string, end: string, extra: object = {}) => [
  'cal',
  {
    tz: 'Europe/Berlin',
    start,
    end,
    startH: '22:00',
    endH: '06:00',
    label: '',
    recurring: '',
    ...extra,
  },
];
const nye = [cal('2023-12-31', '2024-01-01'), cal('2024-12-31', '2025-01-01')];

const ID = '00000000-0000-4000-8000-000000000001';
const COPY = '00000000-0000-4000-8000-000000000002';

async function run(dates: unknown[], updatedOn: string, ticket: string | null = null, setup = '') {
  const db = new PGlite();
  await db.exec(`
    create table public.events (id uuid primary key, data_source text, duplicate_of_id uuid, schedule jsonb,
      start_date timestamptz, end_date timestamptz, ticket_url text, website text, field_provenance jsonb);
    create table public.event_sources (event_id uuid, source_slug text, source_url text, payload jsonb,
      is_primary boolean, last_seen_at timestamptz);
    insert into public.events values ('${ID}', 'agendaq', null, null, '2023-12-31T21:00Z', '2025-01-01T05:00Z');
  `);
  await db.query('update public.events set ticket_url = $1, website = $1', [ticket]);
  await db.query(
    `insert into public.event_sources values ('${ID}', 'agendaq', 'https://www.agendaq.fr/x', $1, true, now())`,
    [JSON.stringify({ raw: { dates, updatedOn } })],
  );
  await db.exec(setup + sql);
  return (await db.query<Row>(`select * from public.events where id = '${ID}'`)).rows[0];
}
const unchanged = (row: Row) =>
  expect(row.start_date.toISOString()).toBe('2023-12-31T21:00:00.000Z');

it('moves the event to the latest edition and keeps the earlier dates', async () => {
  const row = await run(nye, '2024-12-02T10:00:00+01:00', 'https://tickets.example/silvester-2024');
  expect(row.start_date.toISOString()).toBe('2024-12-31T21:00:00.000Z');
  expect(row.end_date.toISOString()).toBe('2025-01-01T05:00:00.000Z');
  expect(row.ticket_url).toBe('https://tickets.example/silvester-2024');
  expect(row.field_provenance?.earlier_editions).toHaveLength(1);
});

it('removes a ticket link that names an earlier year', async () => {
  const row = await run(nye, '2024-12-02', 'https://tickets.example/silvester-2023');
  expect(row.ticket_url).toBeNull();
  // A year in the fragment is a position on the page, not an edition.
  expect((await run(nye, '2024-12-02', 'https://x.example/agenda#2010')).ticket_url).not.toBeNull();
});

it('leaves series, recurring rules and unclear pages alone', async () => {
  unchanged(await run([...nye, cal('2024-06-01', '2024-06-02')], '2024-12-02'));
  unchanged(await run([cal('2023-12-31', '2024-12-31', { recurring: 'w' }), nye[1]], '2024-12-02'));
  // Not updated since the first edition: the content may describe either.
  unchanged(await run(nye, '2023-12-01'));
});

it('leaves a copy of an existing event for the duplicate review', async () => {
  const setup = `create unique index on public.events (start_date);
    insert into public.events values ('${COPY}', 'other', null, null, '2024-12-31T21:00Z', '2025-01-01T05:00Z');`;
  unchanged(await run(nye, '2024-12-02', null, setup));
});
