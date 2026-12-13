import type { ReviewItem } from '@/hooks/useAdminReview';
import type { ReviewFlag } from './RecordPreview';

/**
 * What a person must CHECK and EDIT for a repair finding (event-quality).
 *
 * These rows used to show only a code ("LIVENESS_STALE") and raw evidence
 * ({liveness_status: unknown, last_verified_at: null}) under "Technical details",
 * with a "Mark repaired" button. Measured 2026-12-13: 105 open, 69 of them
 * LIVENESS_STALE. Each code now says what is wrong, what to look at, and which
 * field to change; the fields are also highlighted in the record preview.
 * An unknown code falls back to its humanised name, never to nothing.
 */
export interface RepairGuidance {
  problem: string;
  checks: string[];
  /** Fields to look at or edit, highlighted in the record preview. */
  fields: ReviewFlag[];
  /** A second review item to decide first (e.g. the duplicate pair). */
  link?: { label: string; selected: string };
  /** What "Mark repaired" records, in plain words. */
  done: string;
}

const humanize = (code: string) =>
  code
    .replace(/[_-]+/g, ' ')
    .toLowerCase()
    .replace(/^./, (c) => c.toUpperCase());

const DAY_FMT = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

export function repairGuidance(item: ReviewItem): RepairGuidance | null {
  const meta = (item.meta ?? {}) as Record<string, unknown>;
  if (meta.workflow !== 'event-quality' && item.queue_type !== 'event-quality') return null;
  const code = String(meta.issue_code ?? '');
  const ev = (meta.evidence ?? {}) as Record<string, unknown>;

  switch (code) {
    case 'LIVENESS_STALE': {
      const last =
        typeof ev.last_verified_at === 'string' && !Number.isNaN(Date.parse(ev.last_verified_at))
          ? `Last confirmed ${DAY_FMT.format(new Date(ev.last_verified_at))}.`
          : 'It has never been confirmed.';
      return {
        problem: `Nobody has confirmed that this event is still happening. ${last}`,
        checks: [
          'Open the ticket page or the website.',
          'Check the date, the time and the venue.',
          'Check it is not cancelled, postponed or sold out.',
          'If anything changed, edit the event before marking it repaired.',
        ],
        fields: [
          { field: 'ticket_url', reason: 'Open this and confirm the event is still on.' },
          { field: 'website', reason: 'Open this if there is no ticket page.' },
          { field: 'start_date', reason: 'Must match the date on the event’s own page.' },
        ],
        done: 'Mark repaired records that you checked the event and it is current.',
      };
    }
    case 'DESCRIPTION_REUSED': {
      const n = typeof ev.cluster_size === 'number' ? ev.cluster_size : null;
      return {
        problem: `The same description is used on ${n ? `${n} events` : 'several events'}.`,
        checks: [
          'Read the description: is it about this event, or the venue or series in general?',
          'Rewrite it for this event (date, line-up, what happens).',
          'If it is a series that really repeats, accept it as an exception with a note.',
        ],
        fields: [
          {
            field: 'description',
            reason: `Shared with ${n ? `${n - 1} other events` : 'other events'}. Write this event’s own text.`,
          },
        ],
        done: 'Mark repaired after the description is specific to this event.',
      };
    }
    case 'DEDUP_CANDIDATE': {
      const pairs = Array.isArray(ev.pairs) ? (ev.pairs as Array<Record<string, unknown>>) : [];
      const first = pairs.find((p) => typeof p.review_id === 'string');
      return {
        problem: `This event may have ${pairs.length > 1 ? `${pairs.length} duplicates` : 'a duplicate'} waiting in the review queue.`,
        checks: [
          'Decide the duplicate pair first: same event, part of a festival, or unrelated.',
          'Then come back and mark this repaired.',
        ],
        fields: [],
        link: first
          ? {
              label: 'Open the duplicate pair',
              selected: `dedup-review:${String(first.review_id)}`,
            }
          : undefined,
        done: 'Mark repaired once the duplicate pair is decided.',
      };
    }
    case 'description_cleanup_review': {
      const issues = Array.isArray(ev.issues) ? ev.issues.map(String) : [];
      const checks: string[] = [];
      if (issues.includes('needs_english'))
        checks.push('The description is not in English. Translate it, or add an English version.');
      if (issues.includes('edition_conflict'))
        checks.push(
          'The description mentions a different year or edition than the event’s date. Remove or correct that part.',
        );
      if (checks.length === 0) checks.push('Read the description and correct what is wrong.');
      return {
        problem: 'The automatic description cleanup could not finish this text on its own.',
        checks,
        fields: [{ field: 'description', reason: 'Edit this text.' }],
        done: 'Mark repaired after the description is corrected.',
      };
    }
    case 'STALE_CATEGORY_TAG': {
      const tag = typeof ev.tag === 'string' ? ev.tag : 'a category';
      const type = typeof ev.event_type === 'string' ? ev.event_type : 'its type';
      return {
        problem: `The event is tagged “${tag}” but its type is “${type}”.`,
        checks: [
          `If it is a ${tag}, change the event type.`,
          `If it is not, remove the “${tag}” tag.`,
        ],
        fields: [
          { field: 'tags', reason: `Remove “${tag}” if it does not fit.` },
          { field: 'event_type', reason: `Or change this to ${tag}.` },
        ],
        done: 'Mark repaired once the tag and the type agree.',
      };
    }
    default:
      return {
        problem: code ? `${humanize(code)}.` : 'A data problem was reported on this event.',
        checks: ['Open the event and correct the reported problem (see evidence below).'],
        fields: [],
        done: 'Mark repaired once the event is corrected.',
      };
  }
}
