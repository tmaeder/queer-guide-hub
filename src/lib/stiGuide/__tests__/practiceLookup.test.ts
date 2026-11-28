import { describe, expect, it } from 'vitest';
import { exposuresFor, PRACTICE_DESCRIPTIONS } from '../practiceLookup';
import type { Cell, Practice, Sti } from '@/lib/stiGuideModel';

const p = (slug: string, label = slug, group = 'anorectal'): Practice => ({ slug, label, group });
const sti = (slug: string, name = slug): Sti => ({
  id: `id-${slug}`,
  slug,
  name,
  pathogen: 'virus',
});
const c = (
  s: Sti,
  practice: string,
  risk: string,
  severity: number,
  blood = false,
  source?: string,
): Cell => ({
  tag: s.id,
  practice,
  risk,
  severity,
  blood,
  source,
});

const RIMMING = p('rimming', 'Rimming');
const FISTING = p('fisting', 'Fisting');
const KISSING = p('kissing', 'Kissing', 'oral_touching');
const HEP_A = sti('hepatitis-a', 'Hepatitis A');
const HIV = sti('hiv', 'HIV');
const SYPH = sti('syphilis', 'Syphilis');
const STIS = [HEP_A, HIV, SYPH];
const PRACTICES = [RIMMING, FISTING, KISSING];
const CELLS = [
  c(HEP_A, 'rimming', 'high', 1),
  c(HEP_A, 'fisting', 'medium', 2),
  c(HIV, 'rimming', 'low', 3, false, 'CDC'),
  c(HIV, 'fisting', 'low', 3, true),
  c(SYPH, 'kissing', 'low', 3),
];
const METHODS = new Map([['id-hepatitis-a', [{ slug: 'vaccine', label: 'Vaccine' }]]]);

describe('exposuresFor', () => {
  it('lists every infection the picked practices can pass on, worst first', () => {
    const { rows, none } = exposuresFor(['rimming'], STIS, PRACTICES, CELLS, METHODS);
    expect(rows.map((r) => [r.sti.name, r.risk])).toEqual([
      ['Hepatitis A', 'high'],
      ['HIV', 'low'],
    ]);
    expect(rows[0].methods.map((m) => m.label)).toEqual(['Vaccine']);
    expect(rows[1].source).toBe('CDC');
    // An infection with no documented route is listed, never dropped.
    expect(none.map((s) => s.name)).toEqual(['Syphilis']);
  });

  it('merges several practices: worst risk wins, blood if any route has it', () => {
    const { rows } = exposuresFor(['rimming', 'fisting'], STIS, PRACTICES, CELLS, METHODS);
    const hiv = rows.find((r) => r.sti.slug === 'hiv')!;
    expect(hiv.blood).toBe(true);
    expect(hiv.practices.map((x) => x.label)).toEqual(['Rimming', 'Fisting']);
    const hepA = rows.find((r) => r.sti.slug === 'hepatitis-a')!;
    expect(hepA.risk).toBe('high');
  });

  it('returns nothing when nothing is picked', () => {
    expect(exposuresFor([], STIS, PRACTICES, CELLS, METHODS)).toEqual({ rows: [], none: [] });
  });
});

describe('practice descriptions', () => {
  // The 13 practices on the live chart, measured 2026-11-28 from sti_practices.
  const LIVE = [
    'anal-penetration',
    'fisting',
    'rimming',
    'toy-sharing',
    'fellatio',
    'kissing',
    'sexual-caress',
    'syringe-sharing',
    'straw-sharing',
    'vaginal-penetration',
    'cunnilingus',
    'mutual-masturbation',
    'scat',
  ];
  it('describes every practice on the chart in plain language', () => {
    expect(LIVE.filter((slug) => !PRACTICE_DESCRIPTIONS[slug])).toEqual([]);
  });
});
