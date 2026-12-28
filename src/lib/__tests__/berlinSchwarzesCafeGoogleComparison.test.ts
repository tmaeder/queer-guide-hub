import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { isOpenNow } from '@/utils/openingHours';

const MIGRATION = '99991798483897_berlin_schwarzes_cafe_google_comparison';
const read = (name: string) =>
  readFileSync(resolve(__dirname, `../../../supabase/migrations/${name}.sql`), 'utf8');
const sql = read(MIGRATION);
// The repo's own venue tag triggers decide whether a tag survives a later import.
const beforeWrite = read('20261214130325_entity_tag_reviewed_canonical_projection');
const afterWriteFile = read('20261214101920_entity_tag_venue_namespace_compatibility');
const afterWrite = afterWriteFile.slice(
  0,
  afterWriteFile.indexOf('CREATE OR REPLACE FUNCTION api_private.get_entity_tag_facets'),
);

const CAFE = '4b3b1101-b523-4541-a487-0f8764533ba1';

type Row = {
  address: string;
  hours: Record<string, unknown> | null;
  amenities: string[];
  tags: string[];
};

let db: PGlite;
const cafe = async () =>
  (await db.query<Row>('select * from public.venues where id = $1', [CAFE])).rows[0];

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
      address text, hours jsonb,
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
    insert into public.unified_tags (slug) values ('trans-friendly'), ('queer-friendly');
    insert into public.venues (id, name, category, address, tags) values
      ('${CAFE}', 'Schwarzes Café', 'cafe', '148, Kantstraße, Berlin, 10623', '{}');
  `);
  await db.exec(beforeWrite);
  await db.exec(afterWrite);
  await db.exec(`
    create trigger b before insert or update on public.venues for each row execute function api_private.entity_tags_before_write();
    create trigger a after insert or update on public.venues for each row execute function api_private.entity_tags_after_write();
  `);
});

describe('Schwarzes Café compared with Google Maps', () => {
  it('fills the row and changes nothing on a re-run', async () => {
    await db.exec(sql);
    const before = await cafe();
    expect(before.address).toBe('Kantstraße 148');
    expect(before.amenities).toHaveLength(9);
    expect([...before.tags].sort()).toEqual(['queer-friendly', 'trans-friendly']);
    // The Sunday closing time is unknown, so the site must not claim open or closed.
    expect(before.hours?.display).toContain('Tue 10:00-02:00');
    expect(isOpenNow(before.hours, new Date('2027-01-17T12:00:00'))).toBeNull();
    await db.exec(sql);
    expect(await cafe()).toEqual(before);
    const q = await db.query('select status from public.entity_review_queue');
    expect(q.rows).toEqual([{ status: 'open' }]);
  });

  it('keeps the tags against an import write', async () => {
    await db.exec(sql);
    await db.exec(`update public.venues set tags = '{}', description = 'x' where id = '${CAFE}'`);
    expect([...(await cafe()).tags].sort()).toEqual(['queer-friendly', 'trans-friendly']);
  });

  it('keeps later edits', async () => {
    await db.exec(
      `update public.venues set address = 'x', hours = '{"source":"website"}' where id = '${CAFE}'`,
    );
    await db.exec(sql);
    expect(await cafe()).toMatchObject({ address: 'x', hours: { source: 'website' } });
  });
});
