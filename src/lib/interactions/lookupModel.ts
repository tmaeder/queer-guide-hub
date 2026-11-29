/**
 * Pure functions behind the interaction lookup and the grouped chart. No React,
 * no fetching: the page hands in the matrix it already loaded.
 */
import { tr } from '@/lib/knowledgeI18n';
import {
  INTERACTION_ORDER,
  type InteractionStatus,
  isInteractionStatus,
} from '@/lib/substanceRisk';
import {
  BRAND_OF,
  CLASS_LABELS,
  CLASS_ORDER,
  FOLDS_INTO,
  classOf,
  type SubstanceClass,
} from './substanceClasses';

export interface Substance {
  id: string;
  slug: string;
  name: string;
  /** The English name, kept searchable when `name` is translated. */
  nameEn?: string;
}

export interface Rating {
  a: string;
  b: string;
  status: string;
  severity: number;
  note: string | null;
  source: string;
  source_url: string;
}

/** Undirected key: the RPC returns one row per pair, in uuid order. */
export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function indexRatings(cells: readonly Rating[]): Map<string, Rating> {
  const m = new Map<string, Rating>();
  for (const c of cells) m.set(pairKey(c.a, c.b), c);
  return m;
}

export function answerFor(
  a: Substance,
  b: Substance,
  byPair: ReadonlyMap<string, Rating>,
): Rating | undefined {
  return byPair.get(pairKey(a.id, b.id));
}

export interface PartnerRow {
  partner: Substance;
  rating: Rating;
}
export interface PartnerGroup {
  status: InteractionStatus;
  rows: PartnerRow[];
}

/**
 * Everything one substance is rated against, worst first. Unrated partners are
 * returned too, never dropped: "no rating" must stay visible, because a reader
 * scanning for danger reads absence as safety.
 */
export function ratingsFor(
  subject: Substance,
  axis: readonly Substance[],
  byPair: ReadonlyMap<string, Rating>,
): { groups: PartnerGroup[]; unrated: Substance[] } {
  const byStatus = new Map<InteractionStatus, PartnerRow[]>();
  const unrated: Substance[] = [];
  for (const partner of axis) {
    if (partner.id === subject.id) continue;
    const rating = byPair.get(pairKey(subject.id, partner.id));
    if (!rating || !isInteractionStatus(rating.status)) {
      unrated.push(partner);
      continue;
    }
    const list = byStatus.get(rating.status) ?? [];
    list.push({ partner, rating });
    byStatus.set(rating.status, list);
  }
  const byName = (x: Substance, y: Substance) => x.name.localeCompare(y.name);
  const groups = INTERACTION_ORDER.filter((st) => byStatus.has(st)).map((status) => ({
    status,
    rows: byStatus.get(status)!.sort((x, y) => byName(x.partner, y.partner)),
  }));
  return { groups, unrated: unrated.sort(byName) };
}

/** A picked slug → the substance to look up; a brand resolves to its generic. */
export function resolvePick(
  slug: string,
  axis: readonly Substance[],
): { substance: Substance; brand: Substance | null } | null {
  const picked = axis.find((x) => x.slug === slug);
  if (!picked) return null;
  const genericSlug = BRAND_OF[slug];
  if (!genericSlug) return { substance: picked, brand: null };
  const generic = axis.find((x) => x.slug === genericSlug);
  return generic ? { substance: generic, brand: picked } : { substance: picked, brand: null };
}

export interface ChartRow {
  substance: Substance;
  /** Substances folded into this row (collapsed). Empty for members. */
  members: Substance[];
  /** True when this row is a member shown because its group was expanded. */
  isMember: boolean;
  /** How many members fold into this row, expanded or not. */
  memberCount: number;
  expanded: boolean;
  ratedCount: number;
}
export interface ChartGroup {
  cls: SubstanceClass;
  label: string;
  rows: ChartRow[];
}

/**
 * The chart's rows, grouped by class in CLASS_ORDER, members folded into the
 * row they inherit from unless that row is in `expanded`. Rows with fewer than
 * `minRatings` ratings are dropped (0 keeps everything); a group left empty is
 * dropped too. Columns use the same flattened order.
 */
export function buildChartGroups(
  axis: readonly Substance[],
  byPair: ReadonlyMap<string, Rating>,
  opts: { expanded: ReadonlySet<string>; minRatings: number },
): ChartGroup[] {
  const ratedCount = (x: Substance) =>
    axis.reduce((n, y) => (y.id !== x.id && byPair.has(pairKey(x.id, y.id)) ? n + 1 : n), 0);
  const byName = (x: Substance, y: Substance) => x.name.localeCompare(y.name);
  const present = new Set(axis.map((x) => x.slug));

  const heads = axis.filter((x) => !(FOLDS_INTO[x.slug] && present.has(FOLDS_INTO[x.slug])));
  const membersOf = (head: Substance) =>
    axis.filter((x) => FOLDS_INTO[x.slug] === head.slug).sort(byName);

  return CLASS_ORDER.map((cls) => {
    const rows: ChartRow[] = [];
    for (const head of heads.filter((x) => classOf(x.slug) === cls).sort(byName)) {
      const members = membersOf(head);
      const expanded = opts.expanded.has(head.slug);
      rows.push({
        substance: head,
        members: expanded ? [] : members,
        isMember: false,
        memberCount: members.length,
        expanded,
        ratedCount: ratedCount(head),
      });
      if (expanded) {
        for (const m of members) {
          rows.push({
            substance: m,
            members: [],
            isMember: true,
            memberCount: 0,
            expanded: false,
            ratedCount: ratedCount(m),
          });
        }
      }
    }
    const kept = rows.filter((row) => row.ratedCount >= opts.minRatings);
    return { cls, label: tr(`knowledge.class.${cls}`, CLASS_LABELS[cls]), rows: kept };
  }).filter((g) => g.rows.length > 0);
}
