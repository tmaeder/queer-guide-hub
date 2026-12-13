/**
 * Is this "duplicate" pair really a festival and one of its parts?
 *
 * The event dedup arms (festival_identity_review, umbrella_overlap_containment)
 * put "Folsom Europe" (25–31 Aug) next to "PiG Die Offizielle Folsom Europe
 * Party" (one night inside that week). That is a programme relationship, not a
 * duplicate: merging it deletes the party's date, rejecting it leaves the party
 * unlinked forever. Measured 2026-12-13: Folsom Europe had 0 linked children
 * while five of its parties sat in the queue as "duplicates".
 *
 * Rule, from the dates alone: one side runs a day or more, the other is at most
 * half as long and starts inside the longer one's window (±1 day). The longer
 * one is the festival. Neither may already be someone's child: programmes are one
 * level deep (trg_events_programme_depth).
 */
export interface ProgrammeSuggestion {
  parentId: string;
  childId: string;
}

interface Side {
  id?: unknown;
  start_date?: unknown;
  end_date?: unknown;
  part_of?: unknown;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

function window(side: Side): { start: number; end: number } | null {
  if (typeof side.start_date !== 'string') return null;
  const start = Date.parse(side.start_date);
  if (Number.isNaN(start)) return null;
  const end = typeof side.end_date === 'string' ? Date.parse(side.end_date) : NaN;
  return { start, end: Number.isNaN(end) || end < start ? start : end };
}

function fits(parent: Side, child: Side): boolean {
  const p = window(parent);
  const c = window(child);
  if (!p || !c || parent.part_of || child.part_of) return false;
  const pSpan = p.end - p.start;
  return (
    pSpan >= 20 * HOUR &&
    c.end - c.start <= pSpan / 2 &&
    c.start >= p.start - DAY &&
    c.start <= p.end + DAY
  );
}

export function suggestProgrammeParent(meta: unknown): ProgrammeSuggestion | null {
  const m = (meta ?? null) as { keep?: Side; drop?: Side } | null;
  const keep = m?.keep;
  const drop = m?.drop;
  if (!keep || !drop || typeof keep.id !== 'string' || typeof drop.id !== 'string') return null;
  if (fits(keep, drop)) return { parentId: keep.id, childId: drop.id };
  if (fits(drop, keep)) return { parentId: drop.id, childId: keep.id };
  return null;
}

/**
 * The parent the decision will use. `answers.parentId`: undefined = reviewer has not
 * chosen, so the suggestion stands; null = reviewer chose "same event, merge".
 */
export function effectiveParentId(
  item: { queue_type: string; content_type: string; meta?: unknown },
  chosen: string | null | undefined,
): string | null {
  if (chosen !== undefined) return chosen;
  if (item.queue_type !== 'dedup-review' || item.content_type !== 'event') return null;
  return suggestProgrammeParent(item.meta)?.parentId ?? null;
}
