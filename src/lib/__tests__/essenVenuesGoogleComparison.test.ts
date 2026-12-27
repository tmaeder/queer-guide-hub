import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { isOpenNow } from '@/utils/openingHours';

const MIGRATION = '99991798376705_essen_gentlem_man_moviethek_divine';
const read = (name: string) =>
  readFileSync(resolve(__dirname, `../../../supabase/migrations/${name}.sql`), 'utf8');
const sql = read(MIGRATION);
// The repo's own venue tag triggers decide whether a removed tag can come back.
const beforeWrite = read('20261214130325_entity_tag_reviewed_canonical_projection');
const afterWriteFile = read('20261214101920_entity_tag_venue_namespace_compatibility');
const afterWrite = afterWriteFile.slice(
  0,
  afterWriteFile.indexOf('CREATE OR REPLACE FUNCTION api_private.get_entity_tag_facets'),
);

const GENTLEM = '3b28f9c9-beb9-4cee-819e-b8ba65ac8175';
const MAN = 'c3486c27-ba1f-4b52-addc-e6a13bca53c3';
const DIVINE = '202c4ecd-a418-40e7-bf92-9c8947f96420';

type Row = {
  name: string;
  category: string;
  instagram: string | null;
  hours: Record<string, unknown> | null;
  amenities: string[];
  tags: string[];
};

let db: PGlite;
const venue = async (id: string) =>
  (await db.query<Row>('select * from public.venues where id = $1', [id])).rows[0];

beforeEach(async () => {
  db = new PGlite();
  await db.exec(`
    create schema api_private; create schema auth;
    create type public.app_role as enum ('admin');
    create function auth.uid() returns uuid language sql as 'select null::uuid';
    create function public.has_role_jwt(public.app_role) returns boolean language sql as 'select false';
    create table public.unified_tags (id uuid primary key default gen_random_uuid(), slug text unique,
      status text default 'active', merged_into_id uuid, enrichment_status jsonb);
    create table public.venues (id uuid primary key, name text, description text, website text,
      amenities text[], target_groups text[], services text[], tags text[], category text,
      instagram text, hours jsonb,
      duplicate_of_id uuid, enrichment_status jsonb);
    create table public.venue_sources (venue_id uuid, source_url text, is_primary boolean, last_seen_at timestamptz);
    create table public.kink_filter_terms (tag_id uuid, enabled boolean, amenity_slug text);
    create table public.entity_tag_rules (tag_id uuid, pattern text);
    create table public.venue_tag_assignments (venue_id uuid, tag_id uuid, primary key (venue_id, tag_id));
    create table public.tag_suggestions (id uuid default gen_random_uuid(), entity_id uuid, entity_type text,
      tag_id uuid, suggested_tag_name text, source text, status text, confidence numeric, reason text,
      reviewed_by uuid, reviewed_at timestamptz, metadata jsonb, unique (entity_id, entity_type, suggested_tag_name));
    create table public.unified_tag_assignments (tag_id uuid, entity_id uuid, entity_type text,
      assignment_source text default 'legacy', assignment_context text, evidence jsonb, reviewed_at timestamptz,
      unique (tag_id, entity_id, entity_type));
    create function public.resolve_entity_tag(p text) returns uuid language sql stable
      as 'select id from public.unified_tags where slug = lower(p)';
    create function public.entity_tag_candidates(text, text, text, text)
      returns table (tag_id uuid, slug text, fingerprint text, source_url text, excerpt text, facet text,
                     context text, auto_apply boolean)
      language sql as 'select null::uuid,null,null,null,null,null,null,false where false';
    create function api_private.queue_entity_tag(t text, e uuid, tag uuid, s text, m jsonb) returns void
      language sql as $q$ insert into public.tag_suggestions(entity_type, entity_id, tag_id, suggested_tag_name, status, metadata)
        values (t, e, tag, s, 'pending', m) on conflict do nothing $q$;
    create table public.entity_review_queue (entity_type text, entity_id uuid, field text,
      proposed_value jsonb, citations jsonb, confidence numeric, model text, status text);
    insert into public.unified_tags (slug) values ('sauna'), ('trans-friendly'), ('cruising'), ('queer-friendly');
    insert into public.venues (id, name, category, hours, tags) values
      ('${GENTLEM}', 'Gentle M', 'bar', '{"source":"spartacus"}', '{queer-friendly}'),
      ('${MAN}', 'Man Moviethek', 'shop', '{"source":"spartacus"}', '{cruising,queer-friendly,sauna}'),
      ('${DIVINE}', 'DIVINE Bar', 'bar', null, '{queer-friendly}');
  `);
  await db.exec(beforeWrite);
  await db.exec(afterWrite);
  await db.exec(`
    create trigger b before insert or update on public.venues for each row execute function api_private.entity_tags_before_write();
    create trigger a after insert or update on public.venues for each row execute function api_private.entity_tags_after_write();
  `);
});

describe('Essen venues compared with Google Maps', () => {
  it('stores hours the site can evaluate, including past midnight and the closed Monday', async () => {
    await db.exec(sql);
    const gentlem = await venue(GENTLEM);
    const man = await venue(MAN);
    const at = (iso: string) => new Date(iso); // local time; 2026-12-28 is a Monday

    expect(isOpenNow(gentlem.hours, at('2026-12-27T23:50:00'))).toBe(true);
    expect(isOpenNow(gentlem.hours, at('2026-12-28T00:10:00'))).toBe(false);
    expect(isOpenNow(gentlem.hours, at('2026-12-29T00:30:00'))).toBe(true);
    expect(isOpenNow(man.hours, at('2026-12-28T00:30:00'))).toBe(true);
    expect(isOpenNow(man.hours, at('2026-12-28T15:00:00'))).toBe(false);
    expect(isOpenNow(man.hours, at('2026-12-27T13:00:00'))).toBe(false);
    // Thursday and Friday closing times are unknown, so the site must not claim open or closed.
    const divine = await venue(DIVINE);
    expect(divine.hours?.display).toContain('Sun-Tue closed');
    expect(isOpenNow(divine.hours, at('2027-01-07T20:00:00'))).toBeNull();
  });

  it('queues accessibility claims and changes nothing on a re-run', async () => {
    await db.exec(sql);
    const before = [await venue(GENTLEM), await venue(MAN), await venue(DIVINE)];
    expect(before[0].name).toBe('gentleM');
    expect(before[1].category).toBe('bar');
    expect(before[2].amenities).toEqual(['drag-shows', 'karaoke']);
    await db.exec(sql);
    expect([await venue(GENTLEM), await venue(MAN), await venue(DIVINE)]).toEqual(before);
    const q = await db.query('select status from public.entity_review_queue');
    expect(q.rows).toEqual([{ status: 'open' }, { status: 'open' }]);
  });

  it('removes the sauna tag from Man Moviethek and an importer cannot add it back', async () => {
    await db.exec(sql);
    expect((await venue(MAN)).tags).toEqual(['cruising', 'queer-friendly']);
    await db.exec(
      `update public.venues set tags = '{cruising,queer-friendly,sauna}', description = 'x' where id = '${MAN}'`,
    );
    expect((await venue(MAN)).tags).toEqual(['cruising', 'queer-friendly']);
    const q = await db.query('select suggested_tag_name, status from public.tag_suggestions');
    expect(q.rows).toEqual([{ suggested_tag_name: 'sauna', status: 'rejected' }]);
  });

  it('tags gentleM trans-friendly and the tag survives an import write', async () => {
    await db.exec(sql);
    expect((await venue(GENTLEM)).tags).toEqual(['queer-friendly', 'trans-friendly']);
    await db.exec(
      `update public.venues set tags = '{queer-friendly}', description = 'x' where id = '${GENTLEM}'`,
    );
    expect((await venue(GENTLEM)).tags).toEqual(['queer-friendly', 'trans-friendly']);
  });

  it('keeps later edits', async () => {
    await db.exec(`
      update public.venues set name = 'gentleM Bar', instagram = 'x', hours = '{"source":"website"}' where id = '${GENTLEM}';
      update public.venues set category = 'club' where id = '${MAN}';
    `);
    await db.exec(sql);
    expect(await venue(GENTLEM)).toMatchObject({
      name: 'gentleM Bar',
      instagram: 'x',
      hours: { source: 'website' },
    });
    expect((await venue(MAN)).category).toBe('club');
  });
});
