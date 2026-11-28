import { describe, expect, it } from 'vitest';
import {
  BRAND_OF,
  CLASS_LABELS,
  CLASS_ORDER,
  FOLDS_INTO,
  SUBSTANCE_CLASS,
  classOf,
} from '../substanceClasses';

/**
 * Every substance on the live chart, measured 2026-11-28 from
 * `substance_interaction_matrix()->'axis'`. When the chart gains a substance,
 * add it here AND to SUBSTANCE_CLASS — the first assertion fails until both
 * agree, which is the point: an unclassified row would otherwise sit in the
 * catch-all group unnoticed.
 */
const AXIS_SLUGS = [
  '2c-b',
  '2c-t-x',
  '3-mmc',
  '5-meo-xxt',
  'alcohol',
  'alprazolam',
  'amphetamine',
  'amt',
  'avanafil',
  'benzodiazepines',
  'caffeine',
  'cannabis',
  'cialis',
  'cocaine',
  'dextromethorphan',
  'diazepam',
  'diphenhydramine',
  'dmt',
  'dom-doi-dob-doc',
  'ephedrine',
  'fentanyl',
  'ghb',
  'heroin',
  'ketamine',
  'kratom',
  'levitra',
  'lithium',
  'lorazepam',
  'lsd',
  'maois',
  'mdma',
  'mephedrone',
  'mescaline',
  'methamphetamine',
  'methcathinone',
  'midazolam',
  'morphine',
  'mxe',
  'nbomes',
  'nitrous-oxide',
  'opioids',
  'oxycodone',
  'pcp',
  'poppers',
  'pregabalin',
  'psilocybin',
  'psychedelics',
  'sildenafil',
  'ssris',
  'synthetic-cannabinoids',
  'tadalafil',
  'tramadol',
  'vardenafil',
  'viagra',
];

describe('substance classes', () => {
  it('classifies every substance on the chart', () => {
    const missing = AXIS_SLUGS.filter((s) => !(s in SUBSTANCE_CLASS));
    expect(missing).toEqual([]);
  });

  it('has a label for every class and every class in the order', () => {
    for (const c of Object.values(SUBSTANCE_CLASS)) {
      expect(CLASS_ORDER).toContain(c);
      expect(CLASS_LABELS[c]).toBeTruthy();
    }
  });

  it('folds members into a row of the same class', () => {
    for (const [member, target] of Object.entries(FOLDS_INTO)) {
      expect(SUBSTANCE_CLASS[target], `${member} → ${target}`).toBe(SUBSTANCE_CLASS[member]);
      expect(FOLDS_INTO[target], `${target} must not itself fold`).toBeUndefined();
    }
  });

  it('every brand folds into its generic', () => {
    for (const [brand, generic] of Object.entries(BRAND_OF)) {
      expect(FOLDS_INTO[brand]).toBe(generic);
    }
  });

  it('puts an unknown substance in the catch-all group', () => {
    expect(classOf('not-a-drug')).toBe('medications');
    expect(classOf('mdma')).toBe('empathogens');
  });
});
