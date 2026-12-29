import type { VenueBundleCandidate, VenueBundleMember } from '@/hooks/useVenueBundles';
import { eventBoundIsDateOnly } from '@/lib/eventDatePrecision';

export function candidateEvidence(candidate: VenueBundleCandidate): string[] {
  return [
    candidate.website_match && 'Same website',
    candidate.address_match && 'Same street address',
    candidate.name_exact && 'Exact name',
    candidate.earlier_links > 0 &&
      `${candidate.earlier_links} earlier ${candidate.earlier_links === 1 ? 'event' : 'events'} linked`,
  ].filter((label): label is string => !!label);
}

/**
 * Preselected only when one venue is clearly ahead: website or address agrees, plus a second
 * signal, and no other candidate reaches that or looks like a duplicate of it.
 */
export function clearCandidate(candidates: VenueBundleCandidate[]): string | null {
  const strong = candidates.filter(
    (c) => (c.website_match || c.address_match) && candidateEvidence(c).length >= 2,
  );
  return strong.length === 1 && !strong[0].possible_duplicates.length ? strong[0].id : null;
}

export interface MemberSeries {
  key: string;
  title: string;
  members: VenueBundleMember[];
}
export function groupBySeries(members: VenueBundleMember[]): MemberSeries[] {
  const groups = new Map<string, MemberSeries>();
  for (const member of members) {
    const key = member.series_key ?? `${member.source}:${member.title.trim().toLowerCase()}`;
    const group = groups.get(key);
    if (group) group.members.push(member);
    else groups.set(key, { key, title: member.title, members: [member] });
  }
  return [...groups.values()].sort((a, b) => b.members.length - a.members.length);
}

/** Unconfirmed records stay visible, but are researched outside the batch matcher. */
export function memberCanLink(member: Pick<VenueBundleMember, 'event_status'>): boolean {
  return member.event_status === 'active';
}

export function memberDate(
  member: Pick<
    VenueBundleMember,
    'start_date' | 'end_date' | 'timezone' | 'start_date_precision' | 'end_date_precision'
  >,
): string {
  if (!member.start_date) return 'Date missing';
  const date = new Date(member.start_date);
  const bounds = {
    ...member,
    field_provenance: {
      start_date: { precision: member.start_date_precision },
      end_date: { precision: member.end_date_precision },
    },
  };
  // The displayed network payload carries the end bound and precision alongside the
  // start. For legacy callers without that contract, retain the timed display.
  if ('end_date' in member && eventBoundIsDateOnly(bounds, 'start_date')) {
    return date.toLocaleDateString([], { dateStyle: 'medium', timeZone: 'UTC' });
  }
  const options: Intl.DateTimeFormatOptions = { dateStyle: 'medium', timeStyle: 'short' };
  try {
    return date.toLocaleString([], { ...options, timeZone: member.timezone ?? 'UTC' });
  } catch {
    return `${date.toLocaleString([], { ...options, timeZone: 'UTC' })} UTC`;
  }
}
