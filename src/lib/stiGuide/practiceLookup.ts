import { tr } from '@/lib/knowledgeI18n';
/**
 * "What I do" → what I'm exposed to. Pure functions over the transmission and
 * protection data the STI guide already loads.
 */
import type { Cell, Practice, Sti } from '@/lib/stiGuideModel';

/** Section names of the chart's practice groups. */
export const GROUP_LABELS: Record<string, string> = {
  anorectal: 'Anal sex & play',
  oral_touching: 'Oral & touching',
  chems: 'Chems',
  vaginal: 'Vaginal sex',
};

/** A group's heading in the reader's language; unknown groups show their key. */
export const groupLabel = (group: string): string =>
  GROUP_LABELS[group] ? tr(`stiGuide.group.${group}`, GROUP_LABELS[group]) : group;

/** A practice's plain-language meaning in the reader's language, if there is one. */
export const practiceDescription = (slug: string): string | undefined =>
  PRACTICE_DESCRIPTIONS[slug]
    ? tr(`stiGuide.practiceDesc.${slug}`, PRACTICE_DESCRIPTIONS[slug])
    : undefined;

/** Plain-language meaning of each practice, for hover/tap on column names. */
export const PRACTICE_DESCRIPTIONS: Record<string, string> = {
  'anal-penetration': 'A penis, finger or toy inside the anus',
  fisting: 'A hand inside the anus or vagina',
  rimming: 'Mouth or tongue on the anus',
  'toy-sharing': 'Using the same sex toy without washing it or changing the condom',
  fellatio: 'Mouth on a penis',
  kissing: 'Kissing on the mouth',
  'sexual-caress': 'Genitals or skin rubbing together, fingering, touching',
  'syringe-sharing': 'Sharing needles or syringes, including for slamming',
  'straw-sharing': 'Sharing straws or notes to snort drugs',
  'vaginal-penetration': 'A penis, finger or toy inside the vagina',
  cunnilingus: 'Mouth on a vulva or vagina',
  'mutual-masturbation': 'Touching each other’s genitals by hand',
  scat: 'Contact with faeces during sex',
};

export interface ExposureRow {
  sti: Sti;
  /** Worst risk across the picked practices. */
  risk: string;
  severity: number;
  blood: boolean;
  /** Picked practices that have a documented route for this infection. */
  practices: Practice[];
  /** Source of the worst route; undefined means Depistage.be. */
  source?: string;
  methods: { slug: string; label: string }[];
}

/**
 * Infections the picked practices can pass on, worst first, plus the ones with
 * no documented route for any of them. `none` is always returned: a reader
 * scanning for danger reads absence as safety, so absence is listed.
 */
export function exposuresFor(
  picked: readonly string[],
  stis: readonly Sti[],
  practices: readonly Practice[],
  cells: readonly Cell[],
  methodsBySti: ReadonlyMap<string, { slug: string; label: string }[]>,
): { rows: ExposureRow[]; none: Sti[] } {
  if (picked.length === 0) return { rows: [], none: [] };
  const pickedSet = new Set(picked);
  const order = new Map(practices.map((x, i) => [x.slug, i]));
  const bySlug = new Map(practices.map((x) => [x.slug, x]));
  const rows: ExposureRow[] = [];
  const none: Sti[] = [];

  for (const sti of stis) {
    const hits = cells
      .filter((c) => c.tag === sti.id && pickedSet.has(c.practice))
      .sort((a, b) => a.severity - b.severity);
    if (hits.length === 0) {
      none.push(sti);
      continue;
    }
    const worst = hits[0];
    rows.push({
      sti,
      risk: worst.risk,
      severity: worst.severity,
      blood: hits.some((h) => h.blood),
      practices: hits
        .map((h) => bySlug.get(h.practice))
        .filter((x): x is Practice => x !== undefined)
        .sort((a, b) => (order.get(a.slug) ?? 0) - (order.get(b.slug) ?? 0)),
      source: worst.source,
      methods: methodsBySti.get(sti.id) ?? [],
    });
  }
  rows.sort((a, b) => a.severity - b.severity || a.sti.name.localeCompare(b.sti.name));
  return { rows, none };
}
