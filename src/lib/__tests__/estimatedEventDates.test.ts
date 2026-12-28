import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const MIGRATION = '99991798459982_estimated_event_dates.sql';
const sql = readFileSync(`supabase/migrations/${MIGRATION}`, 'utf8');
const CITY = '00000000-0000-0000-0000-0000000000c1';
const id = (n: number) => `00000000-0000-0000-0000-00000000000${n}`;
const MBB = 'agenda-misterbandb-gay-pride';
let db: PGlite;

const event = (n: number, title: string, start: string, status = 'projected', type = 'pride') =>
  db.query(
    `insert into events(id,title,city,city_id,start_date,date_status,event_type) values($1,$2,'Cologne',$3,$4,$5,$6)`,
    [id(n), title, CITY, start, status, type],
  );
const source = (n: number, slug: string, normalized: object) =>
  db.query(`insert into event_sources(event_id,source_slug,payload) values($1,$2,$3)`, [
    id(n),
    slug,
    JSON.stringify({ normalized }),
  ]);
const row = async (n: number) =>
  (
    await db.query<{ date_status: string; day: string; end_day: string | null }>(
      `select date_status, to_char(start_date at time zone 'UTC','YYYY-MM-DD') as day,
        to_char(end_date at time zone 'UTC','YYYY-MM-DD') as end_day from events where id=$1`,
      [id(n)],
    )
  ).rows[0];
const resolve = async (d: object) =>
  (
    await db.query<{ r: string | null }>(
      `select api_private.resolve_content_identity('event',$1) as r`,
      [JSON.stringify({ city_id: CITY, city: 'Cologne', ...d })],
    )
  ).rows[0].r;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    set timezone='UTC';
    create role anon; create role authenticated; create schema api_private;
    create table events(id uuid primary key,title text,city text,city_id uuid,start_date timestamptz,end_date timestamptz,
      date_status text default 'confirmed',event_type text,status text default 'active',duplicate_of_id uuid,parent_event_id uuid,field_provenance jsonb);
    create table event_sources(event_id uuid,source_slug text,source_url text,payload jsonb);
    create table event_agenda_feeds(slug text,config jsonb);
    create table content_revisions(source_table text,source_id uuid,actor_kind text,changed_fields text[]);
    create function api_private.event_name_tokens(t text,c text,m boolean) returns text[] language sql immutable as $$
      select array(select w from regexp_split_to_table(lower(regexp_replace(t,'[^[:alnum:] ]','','g')),' +') w
        where w not in ('gay','2027','') and w<>lower(c) order by w) $$;
    create function api_private.resolve_content_identity(kind text,d jsonb) returns uuid language plpgsql as $$
begin
 return null; -- Ambiguity is not an identity.
end $$;
    insert into event_agenda_feeds values('misterbandb-gay-pride','{"date_only":true}'),('other','{}');
    insert into events(id,title,start_date) values('${id(7)}','Backfill','2099-06-01'),('${id(8)}','Set by a person','2099-06-01'),('${id(9)}','Two sources','2099-06-01');
    insert into event_sources(event_id,source_slug) values('${id(7)}','${MBB}'),('${id(8)}','${MBB}'),('${id(9)}','${MBB}'),('${id(9)}','organiser');
    insert into content_revisions values('events','${id(8)}','human',array['start_date']);
  `);
  await db.exec(sql);
  await db.exec(
    `create trigger c after insert on event_sources for each row execute function tg_event_source_confirms_date()`,
  );
}, 30_000);
afterAll(() => db.close());

describe('estimated event dates', () => {
  it('marks only events that no other source and no person has dated', async () => {
    expect((await row(7)).date_status).toBe('projected');
    expect((await row(8)).date_status).toBe('confirmed');
    expect((await row(9)).date_status).toBe('confirmed');
    const feeds = await db.query(
      `select slug from event_agenda_feeds where config ? 'dates_projected'`,
    );
    expect(feeds.rows).toEqual([{ slug: 'misterbandb-gay-pride' }]);
  });

  describe('with a clean table', () => {
    beforeEach(() => db.exec('delete from event_sources; delete from events'));

    it('keeps an estimate when another estimate arrives', async () => {
      await event(1, 'Cologne Pride', '2099-06-18');
      await source(1, MBB, { start_date: '2099-07-04' });
      await source(1, 'agenda-x', {
        start_date: '2099-07-04',
        metadata: { date_status: 'projected' },
      });
      await source(1, 'no-date', {});
      expect(await row(1)).toMatchObject({ date_status: 'projected', day: '2099-06-18' });
    });

    it('takes over the date of the source that confirms it', async () => {
      await event(1, 'Cologne Pride', '2099-06-18');
      await source(1, 'organiser', { start_date: '2099-07-02', end_date: '2099-07-04' });
      expect(await row(1)).toEqual({
        date_status: 'confirmed',
        day: '2099-07-02',
        end_day: '2099-07-04',
      });
    });

    it('does not confirm with a date from another year', async () => {
      await event(1, 'Cologne Pride', '2099-06-18');
      await source(1, 'organiser', { start_date: '2098-07-02' });
      expect((await row(1)).date_status).toBe('projected');
    });

    it('finds the estimated pride when the announced date differs', async () => {
      await event(1, 'Cologne Gay Pride 2027', '2099-06-18');
      expect(
        await resolve({
          title: 'Cologne Pride',
          start_date: '2099-07-02',
          data_source: 'organiser',
        }),
      ).toBe(id(1));
    });

    it('leaves edits of stored events alone', async () => {
      await event(1, 'Cologne Pride', '2099-06-18');
      expect(
        await resolve({
          id: id(2),
          title: 'Cologne Pride',
          start_date: '2099-07-02',
          data_source: MBB,
        }),
      ).toBeNull();
    });

    it('attaches a new estimate to a confirmed pride', async () => {
      await event(1, 'Cologne Pride', '2099-07-02', 'confirmed');
      expect(
        await resolve({ title: 'Cologne Gay Pride', start_date: '2099-06-18', data_source: MBB }),
      ).toBe(id(1));
      expect(
        await resolve({
          title: 'Cologne Pride',
          start_date: '2099-06-18',
          data_source: 'organiser',
        }),
      ).toBeNull();
    });

    it('never matches another name, year, type or an ambiguous pair', async () => {
      await event(1, 'Cologne Pride', '2099-06-18');
      const d = { start_date: '2099-07-02', data_source: 'organiser' };
      expect(await resolve({ ...d, title: 'Cologne Black Pride' })).toBeNull();
      expect(await resolve({ ...d, title: 'Cologne Pride', start_date: '2098-07-02' })).toBeNull();
      await event(2, 'Pride Cologne', '2099-08-01');
      expect(await resolve({ ...d, title: 'Cologne Pride' })).toBeNull();
      await event(3, 'Cologne Trans March', '2099-06-18', 'projected', 'other');
      expect(await resolve({ ...d, title: 'Cologne Trans March' })).toBeNull();
    });
  });
});
