import { describe, expect, it } from 'vitest';
import {
  answerFor,
  buildChartGroups,
  indexRatings,
  pairKey,
  ratingsFor,
  resolvePick,
  type Rating,
  type Substance,
} from '../lookupModel';

const s = (slug: string, name = slug): Substance => ({ id: `id-${slug}`, slug, name });
const SSRIS = s('ssris', 'SSRIs');
const MDMA = s('mdma', 'MDMA');
const TRAMADOL = s('tramadol', 'Tramadol');
const CANNABIS = s('cannabis', 'Cannabis');
const LSD = s('lsd', 'LSD');
const BENZOS = s('benzodiazepines', 'Benzodiazepines');
const DIAZEPAM = s('diazepam', 'Diazepam');
const SILDENAFIL = s('sildenafil', 'Sildenafil');
const VIAGRA = s('viagra', 'Viagra');
const POPPERS = s('poppers', 'Poppers');
const AXIS = [SSRIS, MDMA, TRAMADOL, CANNABIS, LSD, BENZOS, DIAZEPAM, SILDENAFIL, VIAGRA, POPPERS];

const r = (a: Substance, b: Substance, status: string, note: string | null = null): Rating => ({
  a: a.id,
  b: b.id,
  status,
  severity: 0,
  note,
  source: 'tripsit',
  source_url: 'https://combo.tripsit.me/',
});

const CELLS = [
  r(SSRIS, MDMA, 'dangerous', 'Serotonin syndrome.'),
  r(SSRIS, TRAMADOL, 'dangerous'),
  r(SSRIS, CANNABIS, 'low_risk_no_synergy'),
  r(SSRIS, LSD, 'low_risk_decrease'),
  r(SILDENAFIL, POPPERS, 'dangerous'),
  r(VIAGRA, POPPERS, 'dangerous'),
  r(BENZOS, MDMA, 'low_risk_decrease'),
];
const BY_PAIR = indexRatings(CELLS);

describe('pairKey', () => {
  it('is the same in both directions', () => {
    expect(pairKey('a', 'b')).toBe(pairKey('b', 'a'));
  });
});

describe('ratingsFor', () => {
  it('groups partners worst first and keeps every unrated partner', () => {
    const { groups, unrated } = ratingsFor(SSRIS, AXIS, BY_PAIR);
    expect(groups.map((g) => g.status)).toEqual([
      'dangerous',
      'low_risk_decrease',
      'low_risk_no_synergy',
    ]);
    expect(groups[0].rows.map((x) => x.partner.name)).toEqual(['MDMA', 'Tramadol']);
    expect(groups[0].rows[0].rating.note).toBe('Serotonin syndrome.');
    // Rated + unrated + self must cover the whole axis: nothing is dropped.
    const rated = groups.reduce((n, g) => n + g.rows.length, 0);
    expect(rated + unrated.length + 1).toBe(AXIS.length);
    expect(unrated.map((x) => x.name)).toContain('Poppers');
  });
});

describe('answerFor', () => {
  it('finds a rating in either order', () => {
    expect(answerFor(MDMA, SSRIS, BY_PAIR)?.status).toBe('dangerous');
  });
  it('returns undefined for an unrated pair', () => {
    expect(answerFor(LSD, POPPERS, BY_PAIR)).toBeUndefined();
  });
});

describe('resolvePick', () => {
  it('turns a brand into its generic and says which brand', () => {
    const res = resolvePick('viagra', AXIS);
    expect(res?.substance.slug).toBe('sildenafil');
    expect(res?.brand?.name).toBe('Viagra');
  });
  it('returns a generic unchanged', () => {
    expect(resolvePick('mdma', AXIS)).toEqual({ substance: MDMA, brand: null });
  });
  it('returns null for an unknown slug', () => {
    expect(resolvePick('nope', AXIS)).toBeNull();
  });
});

describe('buildChartGroups', () => {
  it('orders groups by class and folds members into their row', () => {
    const groups = buildChartGroups(AXIS, BY_PAIR, { expanded: new Set(), minRatings: 0 });
    expect(groups.map((g) => g.cls)).toEqual([
      'depressants',
      'empathogens',
      'psychedelics',
      'cannabinoids',
      'medications',
    ]);
    const dep = groups.find((g) => g.cls === 'depressants')!;
    // Diazepam folds into Benzodiazepines; Tramadol stays its own row.
    expect(dep.rows.map((x) => x.substance.name)).toEqual(['Benzodiazepines', 'Tramadol']);
    expect(dep.rows[0].members.map((m) => m.name)).toEqual(['Diazepam']);
    const med = groups.find((g) => g.cls === 'medications')!;
    expect(med.rows.map((x) => x.substance.name)).toEqual(['Poppers', 'Sildenafil', 'SSRIs']);
  });

  it('shows members as their own rows when the group is expanded', () => {
    const groups = buildChartGroups(AXIS, BY_PAIR, {
      expanded: new Set(['benzodiazepines']),
      minRatings: 0,
    });
    const dep = groups.find((g) => g.cls === 'depressants')!;
    expect(dep.rows.map((x) => x.substance.name)).toEqual([
      'Benzodiazepines',
      'Diazepam',
      'Tramadol',
    ]);
    expect(dep.rows[1].isMember).toBe(true);
    // The head row still knows it has members, so it can fold them back.
    expect(dep.rows[0].expanded).toBe(true);
    expect(dep.rows[0].memberCount).toBe(1);
  });

  it('hides sparse rows and drops groups left empty', () => {
    const groups = buildChartGroups(AXIS, BY_PAIR, { expanded: new Set(), minRatings: 2 });
    const names = groups.flatMap((g) => g.rows.map((x) => x.substance.name));
    expect(names).toContain('SSRIs'); // 4 ratings
    expect(names).toContain('MDMA'); // 2 ratings
    expect(names).not.toContain('LSD'); // 1 rating
  });
});
