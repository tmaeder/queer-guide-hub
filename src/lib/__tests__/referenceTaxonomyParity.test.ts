import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import seeds from '@/config/referenceTaxonomySeeds.json';
import {
  competitionDefinition,
  hankyDefinition,
  prideFlagDefinition,
} from '../referenceTaxonomyDefinitions';
import { competitionSchema, flagSchema, hankySchema } from '../referenceTaxonomyValidation';
import type { ReferenceTerm } from '../referenceTaxonomyStore';

type Metadata = Record<string, unknown>;

const KINDS = {
  pride_flag: { schema: flagSchema, define: prideFlagDefinition },
  hanky_code: { schema: hankySchema, define: hankyDefinition },
  competition_category: { schema: competitionSchema, define: competitionDefinition },
} as const;
type Kind = keyof typeof KINDS;

const term = (metadata: unknown): ReferenceTerm => ({
  id: 'id',
  value: 'some_term',
  name: 'Some term',
  metadata: metadata as Metadata,
  parent_id: null,
  sort_order: 0,
  is_active: true,
});

const BAD_VALUES = [null, '', 'x', 'abc', '#12', '#abcd', -1, 0, 1.5, NaN, Infinity, true, [], {}];

/** The metadata with one value, at any depth, removed or replaced. */
function variants(value: unknown): unknown[] {
  if (typeof value !== 'object' || value === null) return [];
  const out: unknown[] = [];
  for (const key of Object.keys(value)) {
    const child = (value as Metadata)[key];
    const withChild = (next: unknown) => {
      const copy = structuredClone(value) as Metadata;
      copy[key] = next;
      return copy;
    };
    out.push(withChild(undefined), ...BAD_VALUES.map(withChild), ...variants(child).map(withChild));
  }
  return out;
}

const RICH: Record<Kind, Metadata[]> = {
  pride_flag: [
    { kind: 'chevron', colors: ['#fff', '#000000'] },
    { kind: 'circle', ringHex: '#123456' },
    { kind: 'triangle', hex: '#123456ff' },
    { kind: 'heart', hex: '#abc' },
    { kind: 'paw', hex: '#abc' },
  ].map((overlay) => ({
    stripes: [{ hex: '#fff', weight: 2, meaningKey: 'k', meaningEn: 'm' }],
    overlay,
    designer: 'd',
    year: 1978,
    nameKey: 'n',
    noteKey: 'nk',
    noteEn: 'ne',
    flagTagSlug: 's',
    identityTagSlugs: ['a'],
    unknown: 1,
  })),
  hanky_code: [
    { hex: '#111111', meaningEn: 'm', meaningKey: 'k', colorKey: 'c', tier: 'classic', unknown: 1 },
  ],
  competition_category: [
    {
      slug: 'a-b',
      blurb: 'b',
      labelKey: 'l',
      blurbKey: 'bk',
      metaTitle: 't',
      metaDescription: 'd',
      hasGrid: true,
      bullet: { letter: 'S', track: 'blue' },
      icon: 'nightlife',
      unknown: 1,
    },
    {},
  ],
};

describe('public readers and admin validation accept the same reference metadata', () => {
  it.each(Object.keys(KINDS) as Kind[])('%s', (kind) => {
    const { schema, define } = KINDS[kind];
    const seeded = seeds
      .filter((row) => row.taxonomy === kind)
      .map((row) => row.metadata as Metadata);
    expect(seeded.length).toBeGreaterThan(0);
    const valid = [...seeded, ...RICH[kind]];
    const samples = [
      ...valid,
      ...RICH[kind].flatMap(variants),
      ...variants(seeded[0]),
      null,
      [],
      'x',
      { stripes: Array(33).fill({ hex: '#fff' }) },
    ];

    let accepted = 0;
    let rejected = 0;
    for (const metadata of samples) {
      const parsed = schema.safeParse(metadata);
      // The one intended difference: only the admin side knows the icon names.
      if (!parsed.success && parsed.error.issues.every((issue) => issue.path[0] === 'icon')) {
        if (typeof (metadata as Metadata).icon === 'string') continue;
      }
      const actual = define(term(metadata));
      const label = JSON.stringify(metadata);
      if (!parsed.success) {
        rejected += 1;
        expect(actual, label).toBeNull();
        continue;
      }
      accepted += 1;
      // Reading what zod parsed gives the same definition as reading the raw
      // metadata, so defaults and dropped keys agree as well.
      expect(actual, label).not.toBeNull();
      expect(actual, label).toEqual(define(term(parsed.data)));
      expect(actual, label).not.toHaveProperty('unknown');
    }
    expect(accepted).toBeGreaterThan(valid.length - 1);
    expect(rejected).toBeGreaterThan(20);
  });

  it('applies the same defaults', () => {
    const parsed = competitionSchema.parse({});
    expect(competitionDefinition(term({}))).toMatchObject(parsed);
    expect(prideFlagDefinition(term({ stripes: [{ hex: '#fff' }] }))?.identityTagSlugs).toEqual([]);
  });

  it('keeps zod and the icon drawings out of the public module', () => {
    const source = readFileSync('src/lib/referenceTaxonomyDefinitions.ts', 'utf8');
    const valueImports = source.match(/^import (?!type ).*$/gm) ?? [];
    expect(valueImports).toEqual([]);
  });
});
