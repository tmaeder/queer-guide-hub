/**
 * Substances that can kill on their own, without any combination. Shown
 * whenever one of them is picked in the lookup or opened in the chart, so a
 * "low risk" pairing never reads as "this is safe".
 *
 * Every text says only what its source says; read the source before editing.
 * Checked 2026-11-28.
 */

export interface StandaloneWarning {
  text: string;
  source: string;
  url: string;
}

const FRANK = 'FRANK';
const CDC = 'CDC';

const CDC_OPIOIDS: StandaloneWarning = {
  text: 'Opioid overdose can kill on its own: too much stops the body’s drive to breathe. The risk rises with higher or more frequent doses.',
  source: CDC,
  url: 'https://www.cdc.gov/overdose-prevention/about/prescription-opioids.html',
};

/** Substance slug → its standalone warning. */
export const STANDALONE_WARNINGS: Record<string, StandaloneWarning> = {
  ghb: {
    text: 'Very easy to overdose on, even alone. There is only a very small difference between the dose you want and one that causes unconsciousness, coma or death. Measure every dose.',
    source: FRANK,
    url: 'https://www.talktofrank.com/drug/ghb',
  },
  heroin: {
    text: 'High risk of overdose and death on its own. Street drugs are increasingly cut with nitazenes, synthetic opioids that have killed hundreds of people in the UK.',
    source: FRANK,
    url: 'https://www.talktofrank.com/drug/heroin',
  },
  fentanyl: {
    text: 'Even small doses can be deadly. It can be in other drugs without you being able to see, taste or smell it; fentanyl test strips can detect it.',
    source: CDC,
    url: 'https://www.cdc.gov/stop-overdose/caring/fentanyl-facts.html',
  },
  opioids: CDC_OPIOIDS,
  morphine: CDC_OPIOIDS,
  oxycodone: CDC_OPIOIDS,
  tramadol: {
    text: 'Like other opioids, a tramadol overdose can kill. It slows breathing.',
    source: FRANK,
    url: 'https://www.talktofrank.com/drug/tramadol',
  },
  'synthetic-cannabinoids': {
    text: 'Linked to a number of deaths, on their own or with other substances, and to many overdoses needing hospital care.',
    source: FRANK,
    url: 'https://www.talktofrank.com/drug/synthetic-cannabinoids',
  },
  nbomes: {
    text: 'Associated with many deaths and hospitalisations. Extremely potent: never snort it.',
    source: 'PsychonautWiki',
    url: 'https://psychonautwiki.org/wiki/25I-NBOMe',
  },
};

export function standaloneWarning(slug: string): StandaloneWarning | undefined {
  return STANDALONE_WARNINGS[slug];
}
