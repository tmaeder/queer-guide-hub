import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Guards the two UI halves of the governance geo fix.
 *
 * WHY TEXT AND NOT A RENDER TEST. `StructuredFieldEditor` is reached through
 * `TriageDetailPanel` → `StagingPreview`, and the existing suites for that tree
 * mock `useTriageDetail` at the module boundary and mount no QueryClient — so a
 * render test here would be testing the harness, not the behaviour. The two
 * things that can regress are both structural: the filter that hides empty
 * fields, and the select that fetches the validator's verdict. Both are
 * asserted on the source.
 *
 * Asserted over comment-stripped source, because the helper's own docblock
 * quotes the field names several assertions look for.
 */

const SRC = join(process.cwd(), 'src/components/admin/triage/StructuredDataView.tsx');
const HOOK = join(process.cwd(), 'src/hooks/useTriageDetail.ts');

function stripComments(ts: string): string {
  return ts
    .split('\n')
    .filter((l) => {
      const t = l.trimStart();
      return !t.startsWith('//') && !t.startsWith('*') && !t.startsWith('/*');
    })
    .join('\n');
}

const view = stripComments(readFileSync(SRC, 'utf8'));
const hook = stripComments(readFileSync(HOOK, 'utf8'));

describe('a geo-bearing row always offers a location control', () => {
  it('routes entries through the synthesizer rather than Object.entries', () => {
    // The defect: the filter below drops every empty value, so the rows queued
    // BECAUSE their location is empty were the exact rows that rendered no
    // location control — and a reviewer had no way to add one.
    expect(view).toContain('withExpectedLocation(data, entityType)');
    // Paired: the raw form must be gone from the editor's entry list, or both
    // paths exist and the stylesheet-order equivalent decides which wins.
    const editor = view.slice(view.indexOf('export function StructuredFieldEditor'));
    expect(editor).not.toContain('Object.entries(data)\n        .filter');
  });

  it('recomputes when the entity type changes', () => {
    // entityType is what decides whether a location is expected; leaving it out
    // of the dependency array pins the first row's verdict onto every later one.
    const memo = view.slice(view.indexOf('const entries = useMemo'));
    expect(memo.slice(0, memo.indexOf('dirtyCount'))).toContain(
      '[data, entityType, includeEmpty, inferLocation]',
    );
  });

  it('declares which entity types have geography', () => {
    for (const t of ['venue', 'event', 'stay', 'hotel', 'organization']) {
      expect(view).toContain(`'${t}'`);
    }
    expect(view).toContain('GEO_BEARING_ENTITIES');
  });

  it('normalises the plural the way fieldControlKind does', () => {
    // `entityType` arrives as both 'venue' and 'venues' depending on the
    // caller; a mismatch here silently disables the whole affordance.
    const fn = view.slice(view.indexOf('function withExpectedLocation'));
    expect(fn).toContain("replace(/s$/, '')");
    expect(fn).toContain('toLowerCase()');
  });

  it('leaves a row that already has a location alone', () => {
    const fn = view.slice(view.indexOf('function withExpectedLocation'));
    expect(fn).toContain('hasUsableLocation');
    expect(fn).toMatch(/if \(hasUsableLocation\) return entries/);
    // An empty object counts as unusable, so `location: {}` still gets the
    // control rather than rendering a blank card.
    expect(fn).toMatch(/Object\.keys\([\s\S]{0,60}\)\.length > 0/);
  });

  it('replaces rather than appends, so the key cannot appear twice', () => {
    const fn = view.slice(view.indexOf('function withExpectedLocation'));
    expect(fn).toContain("filter(([key]) => key !== 'location')");
  });

  it('does not touch a non-geo entity type', () => {
    const fn = view.slice(view.indexOf('function withExpectedLocation'));
    expect(fn).toMatch(
      /if \(!normalized \|\| !GEO_BEARING_ENTITIES\.has\(normalized\)\) return entries/,
    );
  });
});

describe('the panel can say WHY a row is queued', () => {
  it('selects the validator verdict', () => {
    // `triage_src_staging` does not project these and the unified queue's fixed
    // 15-key projection has no slot for them, so this select is the only place
    // they can come from. A grep across src/ previously matched zero triage
    // components.
    expect(hook).toContain('ai_validation_result');
    expect(hook).toContain('ai_validation_status');
  });

  it('keeps the fields the panel already relied on', () => {
    // Paired with the above: a select rewritten to fetch only the new columns
    // would blank the whole preview.
    for (const col of [
      'raw_data',
      'normalized_data',
      'enriched_data',
      'source_type',
      'target_table',
    ]) {
      expect(hook).toContain(col);
    }
  });
});
