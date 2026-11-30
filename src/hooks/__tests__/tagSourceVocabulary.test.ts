import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  LEGAL_SOURCE_TYPES,
  CLINICAL_SOURCE_TYPES,
  SOFT_LAW_SOURCE_TYPES,
  CITABLE_SOURCE_TYPES,
  INSTRUMENT_STATUSES,
} from '../useTagSources';

/**
 * The TS vocabularies and the Postgres CHECK constraints have to agree.
 *
 * They live in two files that are edited months apart, and the failure is quiet:
 * the admin editor offers a value Postgres rejects, so a save 400s with a
 * constraint name in the toast and nothing explains why. This is the same
 * drift-test shape as tokenCatalog vs index.css.
 *
 * EACH CONSTRAINT IS READ FROM THE FILE THAT CURRENTLY DEFINES IT, which is not
 * one file. `source_type` and `public_requires_citation` were both redefined by
 * 20261013110300 when `clinical_guideline` was added; `instrument_status` was not
 * touched and still lives in the 2026-09 legal-citations migration. Reading a
 * superseded definition is the failure mode here — the test passes while asserting
 * against SQL that no longer runs — so a constraint moved by a later migration
 * must be repointed below, not left to resolve against whichever file happens to
 * mention it first. Same hazard as the venueCategories drift test.
 */

const migration = (file: string) =>
  readFileSync(resolve(__dirname, `../../../supabase/migrations/${file}`), 'utf8');

/**
 * Redefined by the SOFT-LAW migration, which is the latest file to restate both
 * `source_type` and `public_requires_citation`. It was `20261013110300` (the
 * clinical-guideline migration) until `soft_law` was added, and repointing it is the
 * load-bearing half of that change: left alone, every assertion below would keep
 * passing against SQL that no longer runs.
 */
const CLINICAL_MIGRATION = '99991796064042_tag_sources_soft_law_yogyakarta.sql';
/** Still defined where it was introduced. */
const LEGAL_MIGRATION = '20260906100000_tag_sources_legal_citations.sql';
/**
 * The crawler's own copy of the three vocabularies. `tsconfig.functions.json` is
 * `"include": ["functions"]`, so `functions/_lib/detail.ts` cannot import the TS
 * consts and duplicates them — which is a drift surface, pinned here.
 */
const EDGE_DETAIL = resolve(__dirname, '../../../functions/_lib/detail.ts');

/** Pull the quoted values out of the named CHECK constraint's ARRAY[...]. */
function checkValues(sql: string, constraintMarker: RegExp): string[] {
  const at = sql.search(constraintMarker);
  expect(at, `constraint ${constraintMarker} not found in the migration`).toBeGreaterThan(-1);
  const array = sql.slice(at).match(/ARRAY\[([^\]]*)\]/);
  expect(array, 'no ARRAY[...] after the constraint').toBeTruthy();
  return [...(array as RegExpMatchArray)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
}

describe('tag_sources vocabularies match the migration', () => {
  const sql = migration(CLINICAL_MIGRATION);

  it('every LEGAL_SOURCE_TYPES value is accepted by the source_type CHECK', () => {
    const allowed = checkValues(sql, /ADD CONSTRAINT tag_sources_source_type_check/);
    expect(allowed).toEqual(expect.arrayContaining([...LEGAL_SOURCE_TYPES]));
  });

  it('the citable types are exactly the non-provenance half of the CHECK', () => {
    // The other five (wikipedia/wikidata/editorial/llm/manual) are backfill
    // provenance, not citations, and must never appear in the editor's dropdown.
    // Everything else is citable — legal instruments plus clinical guidance.
    const allowed = checkValues(sql, /ADD CONSTRAINT tag_sources_source_type_check/);
    const provenance = ['wikipedia', 'wikidata', 'editorial', 'llm', 'manual'];
    expect(allowed.filter((v) => !provenance.includes(v)).sort()).toEqual(
      [...CITABLE_SOURCE_TYPES].sort(),
    );
  });

  it('legal and clinical vocabularies do not overlap', () => {
    // They render as different cards and publish under different completeness
    // rules, so a value belonging to both would be ambiguous at every call site.
    const overlap = [...LEGAL_SOURCE_TYPES].filter((v) =>
      ([...CLINICAL_SOURCE_TYPES] as string[]).includes(v),
    );
    expect(overlap).toEqual([]);
  });

  it('every INSTRUMENT_STATUSES value is accepted by the instrument_status CHECK', () => {
    // Read from the legal-citations migration: this constraint was not touched by
    // the clinical-guideline change, so that is still where it is defined.
    const allowed = checkValues(
      migration(LEGAL_MIGRATION),
      /ADD CONSTRAINT tag_sources_instrument_status_check/,
    );
    expect(allowed.sort()).toEqual([...INSTRUMENT_STATUSES].sort());
  });

  it('only a legal source_type may be published as law', () => {
    // The public-read policy hangs off is_public, so if this CHECK ever stopped
    // constraining source_type a backfill row could be flipped public.
    // `checkValues` reads the FIRST ARRAY[...] after the constraint name, which is
    // the legal branch — the clinical branch is deliberately written after it so
    // this assertion keeps meaning what it did.
    expect(sql).toMatch(/ADD CONSTRAINT tag_sources_public_requires_citation/);
    const allowed = checkValues(sql, /ADD CONSTRAINT tag_sources_public_requires_citation/);
    expect(allowed.sort()).toEqual([...LEGAL_SOURCE_TYPES].sort());
  });

  it('the clinical branch requires an edition year instead of a jurisdiction', () => {
    // A guideline has a publisher and a year, not a jurisdiction — stamping UCSF's
    // guidelines 'US' would assert a scope the document does not claim. The year is
    // required in its place because clinical guidance goes stale.
    const at = sql.search(/ADD CONSTRAINT tag_sources_public_requires_citation/);
    const body = sql.slice(at, sql.indexOf(';', at));
    const clinicalBranch = body.slice(body.indexOf('clinical_guideline') - 400);
    expect(clinicalBranch).toMatch(/adopted_year IS NOT NULL/);
    expect(clinicalBranch).toMatch(/official_title IS NOT NULL/);
    expect(clinicalBranch).toMatch(/source_url IS NOT NULL/);
    // and must NOT have quietly picked up the legal jurisdiction requirement
    expect(clinicalBranch.slice(clinicalBranch.indexOf('clinical_guideline'))).not.toMatch(
      /jurisdiction/,
    );
  });

  it('every SOFT_LAW_SOURCE_TYPES value is accepted by the source_type CHECK', () => {
    const allowed = checkValues(sql, /ADD CONSTRAINT tag_sources_source_type_check/);
    expect(allowed).toEqual(expect.arrayContaining([...SOFT_LAW_SOURCE_TYPES]));
  });

  it('the three citable vocabularies do not overlap', () => {
    // They render as three different cards and publish under different completeness
    // rules, so a value belonging to two of them would be ambiguous at every call
    // site. Asserted pairwise rather than by total length, because two vocabularies
    // could both gain the same value and still sum correctly.
    const legal = [...LEGAL_SOURCE_TYPES] as string[];
    const clinical = [...CLINICAL_SOURCE_TYPES] as string[];
    const soft = [...SOFT_LAW_SOURCE_TYPES] as string[];
    expect(legal.filter((v) => soft.includes(v))).toEqual([]);
    expect(clinical.filter((v) => soft.includes(v))).toEqual([]);
    expect(legal.filter((v) => clinical.includes(v))).toEqual([]);
  });

  it('the soft-law branch requires an adoption year and REFUSES a jurisdiction', () => {
    // The Yogyakarta Principles were adopted by an experts' meeting, not by a state
    // or an intergovernmental body. `tag_sources_jurisdiction_shape` only permits an
    // ISO-3166 code or 'INT', and 'INT' is exactly the intergovernmental implication
    // this type exists to deny — so the branch demands the YEAR instead, which is
    // also the fact a reader needs, there being two Yogyakarta documents eleven
    // years apart.
    //
    // Branches are split on `OR (` rather than sliced by offset: `adopted_year`
    // precedes `'soft_law'` inside its own branch, so a forward slice from the type
    // name finds nothing and a backward slice by a fixed width reaches into the
    // branch above — the anchor-wider-than-the-claim trap.
    const at = sql.search(/ADD CONSTRAINT tag_sources_public_requires_citation/);
    const body = sql.slice(at, sql.indexOf(';', at));
    const branches = body.split(/\bOR\s*\(/);
    const softBranch = branches.find((b) => b.includes("'soft_law'"));
    expect(softBranch, 'no branch of the CHECK mentions soft_law').toBeTruthy();
    expect(softBranch).toMatch(/adopted_year IS NOT NULL/);
    expect(softBranch).toMatch(/official_title IS NOT NULL/);
    expect(softBranch).toMatch(/source_url IS NOT NULL/);
    expect(softBranch).not.toMatch(/jurisdiction/);

    // Mirror: the LEGAL branch still demands one. Asserting only the absence above
    // would pass just as well against a CHECK that had stopped requiring a
    // jurisdiction anywhere.
    const legalBranch = branches.find((b) => b.includes("'statute'"));
    expect(legalBranch).toMatch(/jurisdiction IS NOT NULL/);
  });

  it('the crawler mirrors all three vocabularies, since it cannot import them', () => {
    // functions/_lib/detail.ts duplicates the three arrays because
    // tsconfig.functions.json cannot see src/. Two copies of one vocabulary is a
    // drift surface; this is the pin.
    const edge = readFileSync(EDGE_DETAIL, 'utf8');
    const arrayAfter = (name: string): string[] => {
      const at = edge.indexOf(`const ${name} = [`);
      expect(at, `${name} not found in the crawler`).toBeGreaterThan(-1);
      const slice = edge.slice(at, edge.indexOf('];', at));
      return [...slice.matchAll(/'([^']+)'/g)].map((m) => m[1]);
    };
    expect(arrayAfter('LEGAL_TYPES').sort()).toEqual([...LEGAL_SOURCE_TYPES].sort());
    expect(arrayAfter('CLINICAL_TYPES').sort()).toEqual([...CLINICAL_SOURCE_TYPES].sort());
    expect(arrayAfter('SOFT_LAW_TYPES').sort()).toEqual([...SOFT_LAW_SOURCE_TYPES].sort());
  });

  it('both reader surfaces partition by ALLOWLIST, never by "not clinical"', () => {
    // Both surfaces used to read `source_type !== 'clinical_guideline'` as "legal",
    // so a third publishable type joined the "Source of law" card with no code
    // change at all — which for an experts' document is a false claim about what
    // authority it carries. An allowlist means a NEW type renders nowhere until
    // someone gives it a home, which is the safe direction to fail in.
    // Asserted over COMMENT-STRIPPED source. Both files explain the old denylist in
    // their own comments and quote it verbatim, so a negative assertion over the raw
    // text fails on correct code — and the mirror form would pass with the denylist
    // restored. Scope the assertion to what executes.
    const code = (p: string) =>
      readFileSync(p, 'utf8')
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('//'))
        .join('\n');

    for (const [label, src] of [
      ['crawler', code(EDGE_DETAIL)],
      ['page', code(resolve(__dirname, '../../pages/TagDetail.tsx'))],
    ] as const) {
      expect(src, `${label} still denylists clinical_guideline`).not.toMatch(
        /!==\s*'clinical_guideline'/,
      );
      expect(src, `${label} has no soft-law partition`).toMatch(/SOFT_LAW/);
    }
  });
});
