import { beforeEach, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PGlite } from '@electric-sql/pglite';

// Runs the migration against the repo's own venue tag triggers: an unreviewed tag
// from a migration is dropped there, so the reviewed assignment has to carry it.
const MIGRATION = '99991798323807_book_and_xxx_trans_friendly_access_note';
const read = (name: string) =>
  readFileSync(resolve(__dirname, `../../../supabase/migrations/${name}.sql`), 'utf8');
const sql = read(MIGRATION);
const beforeWrite = read('20261214130325_entity_tag_reviewed_canonical_projection');
const afterWriteFile = read('20261214101920_entity_tag_venue_namespace_compatibility');
const afterWrite = afterWriteFile.slice(
  0,
  afterWriteFile.indexOf('CREATE OR REPLACE FUNCTION api_private.get_entity_tag_facets'),
);

const VENUE = 'a7e780c7-dda9-40e6-bd39-796ba97038bf';
const TAG = '4a63e244-234d-4d1b-a9df-ec56c720230c';

let db: PGlite;
const venue = async () =>
  (
    await db.query<{ tags: string[]; accessibility_notes: string | null }>(
      'select tags, accessibility_notes from public.venues',
    )
  ).rows[0];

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
      amenities text[], target_groups text[], services text[], tags text[], accessibility_notes text,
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
    insert into public.unified_tags (id, slug) values ('${TAG}', 'trans-friendly');
    insert into public.unified_tags (slug) values ('queer-friendly');
    insert into public.venues (id, name, tags) values ('${VENUE}', 'Book & XXX', '{queer-friendly}');
  `);
  await db.exec(beforeWrite);
  await db.exec(afterWrite);
  await db.exec(`
    create trigger b before insert or update on public.venues for each row execute function api_private.entity_tags_before_write();
    create trigger a after insert or update on public.venues for each row execute function api_private.entity_tags_after_write();
  `);
});

describe('Book & XXX: trans-friendly tag and access note', () => {
  it('control: a bare tag write is dropped by the trigger', async () => {
    await db.exec("update public.venues set tags = tags || '{trans-friendly}'::text[]");
    expect((await venue()).tags).toEqual(['queer-friendly']);
  });

  it('adds both, keeps the existing tag and survives a later import write', async () => {
    await db.exec(sql);
    expect(await venue()).toEqual({
      tags: ['queer-friendly', 'trans-friendly'],
      accessibility_notes: 'No wheelchair-accessible parking (Google Maps listing, December 2026).',
    });
    await db.exec("update public.venues set tags = '{queer-friendly}', description = 'Books'");
    expect((await venue()).tags).toEqual(['queer-friendly', 'trans-friendly']);
    const { rows } = await db.query(
      'select assignment_source, reviewed_at is not null as reviewed from public.unified_tag_assignments where tag_id = $1',
      [TAG],
    );
    expect(rows).toEqual([{ assignment_source: 'manual', reviewed: true }]);
  });

  it('settles an earlier rejected proposal', async () => {
    await db.exec(`insert into public.tag_suggestions(entity_type, entity_id, tag_id, suggested_tag_name, status)
      values ('venue', '${VENUE}', '${TAG}', 'trans-friendly', 'rejected')`);
    await db.exec(sql);
    expect((await venue()).tags).toContain('trans-friendly');
  });

  it('keeps an existing note, re-runs cleanly and passes without the venue', async () => {
    await db.exec("update public.venues set accessibility_notes = 'Step at the door'");
    await db.exec(sql);
    await db.exec(sql);
    expect((await venue()).accessibility_notes).toBe('Step at the door');
    expect((await venue()).tags).toEqual(['queer-friendly', 'trans-friendly']);
    await db.exec('delete from public.venues');
    await db.exec(sql);
  });
});
