/**
 * How the drug interaction chart groups its substances.
 *
 * Code, not data: ~54 substances that change a few times a year. The test next
 * to this file fails when the chart gains a substance with no class, so a new
 * row can never silently fall into the catch-all group.
 */

export type SubstanceClass =
  | 'depressants'
  | 'stimulants'
  | 'empathogens'
  | 'psychedelics'
  | 'cannabinoids'
  | 'dissociatives'
  | 'medications';

export const CLASS_ORDER: readonly SubstanceClass[] = [
  'depressants',
  'stimulants',
  'empathogens',
  'psychedelics',
  'cannabinoids',
  'dissociatives',
  'medications',
];

export const CLASS_LABELS: Record<SubstanceClass, string> = {
  depressants: 'Depressants',
  stimulants: 'Stimulants',
  empathogens: 'Empathogens',
  psychedelics: 'Psychedelics',
  cannabinoids: 'Cannabinoids',
  dissociatives: 'Dissociatives',
  medications: 'Medications & other',
};

/** Every substance slug on the chart → its group. */
export const SUBSTANCE_CLASS: Record<string, SubstanceClass> = {
  alcohol: 'depressants',
  benzodiazepines: 'depressants',
  alprazolam: 'depressants',
  diazepam: 'depressants',
  lorazepam: 'depressants',
  midazolam: 'depressants',
  opioids: 'depressants',
  heroin: 'depressants',
  morphine: 'depressants',
  oxycodone: 'depressants',
  fentanyl: 'depressants',
  tramadol: 'depressants',
  kratom: 'depressants',
  ghb: 'depressants',
  pregabalin: 'depressants',

  amphetamine: 'stimulants',
  methamphetamine: 'stimulants',
  cocaine: 'stimulants',
  mephedrone: 'stimulants',
  '3-mmc': 'stimulants',
  methcathinone: 'stimulants',
  caffeine: 'stimulants',
  ephedrine: 'stimulants',

  mdma: 'empathogens',

  psychedelics: 'psychedelics',
  lsd: 'psychedelics',
  psilocybin: 'psychedelics',
  dmt: 'psychedelics',
  mescaline: 'psychedelics',
  '2c-b': 'psychedelics',
  '2c-t-x': 'psychedelics',
  'dom-doi-dob-doc': 'psychedelics',
  nbomes: 'psychedelics',
  '5-meo-xxt': 'psychedelics',
  amt: 'psychedelics',

  cannabis: 'cannabinoids',
  'synthetic-cannabinoids': 'cannabinoids',

  ketamine: 'dissociatives',
  mxe: 'dissociatives',
  pcp: 'dissociatives',
  dextromethorphan: 'dissociatives',
  'nitrous-oxide': 'dissociatives',

  ssris: 'medications',
  maois: 'medications',
  lithium: 'medications',
  diphenhydramine: 'medications',
  sildenafil: 'medications',
  viagra: 'medications',
  tadalafil: 'medications',
  cialis: 'medications',
  vardenafil: 'medications',
  levitra: 'medications',
  avanafil: 'medications',
  poppers: 'medications',
};

/** Brand slug → generic slug. A brand is the same drug under another name. */
export const BRAND_OF: Record<string, string> = {
  viagra: 'sildenafil',
  cialis: 'tadalafil',
  levitra: 'vardenafil',
};

/**
 * Member slug → the row it folds into on the chart. Brands fold into their
 * generic; individual benzodiazepines and opioids fold into the class row whose
 * TripSit rating they inherit (`99991795877929`).
 */
export const FOLDS_INTO: Record<string, string> = {
  ...BRAND_OF,
  alprazolam: 'benzodiazepines',
  diazepam: 'benzodiazepines',
  lorazepam: 'benzodiazepines',
  midazolam: 'benzodiazepines',
  heroin: 'opioids',
  morphine: 'opioids',
  oxycodone: 'opioids',
  fentanyl: 'opioids',
};

/** A substance the list does not know yet lands in the catch-all group. */
export function classOf(slug: string): SubstanceClass {
  return SUBSTANCE_CLASS[slug] ?? 'medications';
}
