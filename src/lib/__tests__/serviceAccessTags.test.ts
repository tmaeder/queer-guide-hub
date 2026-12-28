/**
 * api_private.sync_service_access_tags, run from the migration that defines it.
 *
 * The commit for health directories only ever added tags, so correcting the parser
 * alone would have left "anonymous testing" on every centre that never offered it.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const DIR = join(process.cwd(), 'supabase/migrations');
const file = readdirSync(DIR).find((f) => f.endsWith('_aids_ch_access_tags.sql'))!;
const definition = readFileSync(join(DIR, file), 'utf8').match(
  /create or replace function api_private\.sync_service_access_tags[\s\S]*?\$fn\$;/,
)![0];

const ORG = '00000000-0000-0000-0000-000000000001';
const MANAGED = ['anonymous-counselling', 'anonymous-testing', 'walk-in', 'testing-by-appointment'];
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create schema api_private;
    create table unified_tags(id uuid primary key default gen_random_uuid(), slug text unique,
      status text default 'active', merged_into_id uuid);
    create table unified_tag_assignments(tag_id uuid, entity_id uuid, entity_type text,
      assignment_source text default 'legacy', assignment_context text, evidence jsonb,
      reviewed_at timestamptz, unique(tag_id, entity_id, entity_type));
    create table organizations(id uuid primary key, tags text[] not null default '{}');
    insert into unified_tags(slug) select unnest(array['hiv-testing','${MANAGED.join("','")}']);
    ${definition}
  `);
});
afterAll(() => db.close());
beforeEach(() => db.exec('truncate organizations, unified_tag_assignments'));

async function given(
  tags: string[],
  assigned: Record<string, { source: string; origin?: string }>,
) {
  await db.query('insert into organizations values ($1, $2)', [ORG, tags]);
  for (const [slug, { source, origin }] of Object.entries(assigned)) {
    await db.query(
      `insert into unified_tag_assignments(tag_id, entity_id, entity_type, assignment_source, evidence, reviewed_at)
       select id, $1, 'organization', $2, $3, now() from unified_tags where slug = $4`,
      [ORG, source, origin ? JSON.stringify({ origin }) : null, slug],
    );
  }
}

async function sync(payload: object): Promise<string[]> {
  await db.query('select api_private.sync_service_access_tags($1, $2)', [
    ORG,
    JSON.stringify(payload),
  ]);
  const { rows } = await db.query<{ tags: string[] }>('select tags from organizations');
  return [...rows[0].tags].sort();
}

const website = (slug: string) => ({
  slug,
  origin: 'website',
  source_url: 'https://x.ch',
  excerpt: 'q',
});

describe('sync_service_access_tags', () => {
  it('removes a claim the source no longer makes and keeps every other tag', async () => {
    await given(['hiv-testing', 'anonymous-testing', 'walk-in'], {
      'anonymous-testing': { source: 'manual', origin: 'imported-tag' },
      'walk-in': { source: 'manual', origin: 'delegated-source-review' },
    });
    const tags = await sync({
      managed_access_tags: MANAGED,
      access_tags: [{ slug: 'anonymous-counselling', origin: 'registry' }],
    });
    expect(tags).toEqual(['anonymous-counselling', 'hiv-testing']);
  });

  it('stores the page and the sentence with the tag', async () => {
    await given(['hiv-testing'], {});
    await sync({ managed_access_tags: MANAGED, access_tags: [website('testing-by-appointment')] });
    const { rows } = await db.query<{ evidence: object; reviewed_at: Date }>(
      'select evidence, reviewed_at from unified_tag_assignments',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].evidence).toEqual({
      origin: 'website',
      source_url: 'https://x.ch',
      excerpt: 'q',
    });
    expect(rows[0].reviewed_at).not.toBeNull();
  });

  it('keeps a tag an editor added by hand', async () => {
    await given(['walk-in'], { 'walk-in': { source: 'manual' } });
    expect(await sync({ managed_access_tags: MANAGED, access_tags: [] })).toEqual(['walk-in']);
  });

  it('takes its own earlier tag back when the evidence is gone', async () => {
    await given(['hiv-testing'], {});
    const managed = { managed_access_tags: MANAGED };
    expect(await sync({ ...managed, access_tags: [website('walk-in')] })).toContain('walk-in');
    expect(await sync({ ...managed, access_tags: [] })).toEqual(['hiv-testing']);
  });

  it('leaves sources that do not send the list alone', async () => {
    await given(['walk-in'], {});
    expect(await sync({ tags: [] })).toEqual(['walk-in']);
  });
});
