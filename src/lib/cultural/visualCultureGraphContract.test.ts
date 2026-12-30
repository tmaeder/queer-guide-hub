import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HISTORIC_SYMBOLS } from './historicSymbols';
import { WAYFINDING_CONCEPT_ICON } from './wayfindingConceptMap';
import { HANKY_CODE, PRIDE_FLAGS } from '@/lib/flags';

const migration = readFileSync(
  join(process.cwd(), 'supabase/migrations/20261003134417_visual_culture_graph_foundation.sql'),
  'utf8',
).toLowerCase();

describe('visual culture graph contract', () => {
  it('migrates the complete existing vocabularies', () => {
    expect(PRIDE_FLAGS).toHaveLength(17);
    const seededRows = migration
      .split('with hanky_rows(slug, name) as (values')[1]
      .split('insert into')[0];
    const seededIds = Array.from(seededRows.matchAll(/'hanky-([a-z-]+)'/g), (match) => match[1]);
    expect(seededIds).toHaveLength(16);
    expect(HANKY_CODE.map((entry) => entry.id)).toEqual(expect.arrayContaining(seededIds));
    expect(HANKY_CODE).toHaveLength(26);
    expect(HISTORIC_SYMBOLS).toHaveLength(15);
    expect(Object.keys(WAYFINDING_CONCEPT_ICON)).toHaveLength(18);
  });

  it('has no anonymous grant for personal hanky rows', () => {
    expect(migration).toMatch(/revoke all on table[\s\S]*user_hanky_signals[\s\S]*from anon/);
    expect(migration).not.toMatch(/grant select on (table )?public\.user_hanky_signals to anon/);
    expect(migration).toMatch(/force row level security/);
    expect(migration).toContain('user_hanky_consent_events');
  });

  it('requires publication provenance and explicit assignment approval', () => {
    expect(migration).toMatch(/status <> 'published'[\s\S]*source_id is not null/);
    expect(migration).toMatch(/status <> 'approved'[\s\S]*approved_by is not null/);
    expect(migration).toContain('suggestions only. a proposal is never public');
  });

  it('exports and erases preferences, signals, revocations and consent history', () => {
    expect(migration).toContain('export_my_cultural_data');
    expect(migration).toContain("'hankyconsentevents'");
    expect(migration).toContain('erase_my_cultural_data');
  });

  it('keeps adult culture out of global search and requires marketplace semantics', () => {
    expect(migration).toMatch(
      /search_documents_index_cultural_nodes[\s\S]*sensitivity = 'standard'/,
    );
    expect(migration).toMatch(/entity_type <> 'marketplace'[\s\S]*association_kind is not null/);
    expect(migration).toContain("'literal_artifact'");
    expect(migration).toContain("'generic_rainbow'");
  });

  it('keeps privileged trigger functions outside the exposed public schema', () => {
    expect(migration).toContain('function private.cultural_log_hanky_consent');
    expect(migration).not.toContain('function public.cultural_log_hanky_consent');
  });
});
