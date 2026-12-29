import type { HumanReason, ReviewItem } from '@/hooks/useAdminReview';
import { getTriageDecisionGuidance } from '@/components/admin/triage/triageDecisionGuidance';
import { isManualVenuePair, isUnbatchablePerson } from '@/components/admin/triage/resolveDecision';
import { suggestNotVenue, suggestProgrammeParent } from '@/components/admin/triage/pairSuggestions';

export function isVenueMatchReview(item: ReviewItem) {
  return (
    item.entity_table === 'events' &&
    !!item.entity_id &&
    ((item.queue_type === 'general-review' && item.meta?.review_type === 'venue_link_candidate') ||
      (item.queue_type === 'event-quality' && item.meta?.issue_code === 'NAMED_VENUE_UNLINKED'))
  );
}
/**
 * A cruise submission (community_submissions.content_type 'cruise'). Approval
 * is a take-over: accept_cruise_submission creates or completes the event and
 * saves the itinerary, so the panel must have chosen a target and resolved
 * every port first. A plain approve is refused by a trigger.
 */
export function isCruiseSubmissionReview(item: ReviewItem) {
  const queue =
    item.queue_type === 'submissions' || item.meta?.original_queue_type === 'submissions';
  return queue && item.content_type === 'cruise';
}
export function cruiseSubmissionId(item: ReviewItem): string {
  const original = item.meta?.original_item_id;
  return typeof original === 'string' && original ? original : item.id;
}
export const isGroupedProposalSource = (item: ReviewItem) =>
  ['tags', 'ai-suggestions', 'tag-enrichment', 'event-quality'].includes(item.queue_type) ||
  item.queue_type.startsWith('quality-');

export const reviewKey = (item: Pick<ReviewItem, 'queue_type' | 'id'>) =>
  `${item.queue_type}:${item.id}`;
export const TAG_REVIEW_SOURCES = [
  'tags',
  'sensitive-tags',
  'tag-enrichment',
  'tag-merges',
  'tag-restoration',
  'tag-editorial',
  'quality-tag',
];
export const MERGE_REVIEW_SOURCES = [
  'dedup-review',
  'duplicates',
  'tag-merges',
  'milestone-duplicates',
];
export const SPECIAL_REVIEW_SOURCES = new Set([
  'editorial',
  'org-link-review',
  'sensitive-tags',
  'ai-suggestions',
  'tag-enrichment',
  'tag-merges',
  'venue-category',
  'venue-kind',
  'venue-status-reports',
  'event-quality',
  'liveness',
  'group-requests',
  'brand-ownership',
  'personality-publication',
  'tag-restoration',
  'tag-editorial',
  'quality-tag',
  'quality-other',
  'milestone-review',
  'milestone-links',
  'milestone-duplicates',
  'business-quality',
  'geography',
  'trip-geography',
  'general-review',
  'cms-issues',
  'feedback',
]);
export interface ReviewContract {
  approve: string;
  reject: string;
  consequence: string;
  rejectConsequence?: string;
  noteRequired?: boolean;
  rejectNeedsNote?: boolean;
  rejectDisabled?: boolean;
  approveDisabled?: boolean;
}
export function reviewContract(item: ReviewItem): ReviewContract {
  if (isVenueMatchReview(item))
    return {
      approve: 'Use location & approve',
      reject: '',
      rejectDisabled: true,
      consequence:
        'Match a venue or landmark, add a missing place, or use an outdoor meeting point. The location and any corrections are saved with this review decision.',
    };
  if (isCruiseSubmissionReview(item))
    return {
      approve: 'Take over cruise',
      reject: 'Reject submission',
      consequence:
        'Create the cruise event, or complete the existing event you selected, with its operator, ship and itinerary. Existing event fields are only filled where empty.',
    };
  switch (item.queue_type) {
    case 'editorial':
      return {
        approve: 'Save & publish draft',
        reject: 'Reject draft',
        consequence:
          'Save the reviewed hook and prose, then publish through the validated editorial workflow. Country drafts still require canonical prose and citations.',
      };
    case 'sensitive-tags':
      return {
        approve: 'Approve & index',
        reject: 'Reviewed, keep hidden',
        consequence:
          'Mark this tag reviewed and allow indexing. Check its wording, classification, and exposure.',
        rejectConsequence: 'Mark reviewed while keeping the tag out of the search index.',
      };
    case 'org-link-review':
      return {
        approve: 'Link business',
        reject: 'Reject link',
        consequence:
          'Attach this entity to the selected business, or create the new business you explicitly choose.',
      };
    case 'tags': {
      if (item.risk_flags?.protected_venue_tag)
        return {
          approve: 'Approval on hold',
          approveDisabled: true,
          reject: 'Dismiss unsupported suggestion',
          consequence:
            'Protected venue tags require individual administrator review with verified source evidence. This workflow does not yet support that approval.',
          rejectConsequence:
            'Explicitly dismiss only this unsupported proposal, without changing the existing venue tags.',
        };
      if (item.risk_flags?.approve_unsupported)
        return {
          approve: 'Merge tag pair',
          reject: 'Keep separate',
          consequence: `Merge ${String(item.meta.flagged_tag ?? 'the flagged tag')} into ${String(item.meta.match_tag ?? 'the proposed canonical tag')}. Check both identities first; references move to the canonical tag.`,
        };
      const guidance = getTriageDecisionGuidance(item);
      return {
        approve: guidance.approveLabel,
        reject: guidance.rejectLabel,
        consequence: guidance.approve,
      };
    }
    case 'tag-merges':
      return {
        approve: 'Merge tags',
        reject: 'Keep separate',
        consequence:
          'Merge the duplicate into the proposed canonical tag. Check both identities and their usage.',
      };
    case 'venue-category':
      return {
        approve: 'Apply category',
        reject: 'Reject suggestion',
        consequence: 'Apply the category you choose to this venue.',
      };
    case 'venue-status-reports':
      return {
        approve: 'Confirm status',
        reject: 'Still unclear',
        consequence:
          'Sets the closure status you choose. "Still unclear" keeps the venue as presumed closed until a member answers again.',
      };
    case 'venue-kind':
      return {
        approve: 'Confirm non-venue',
        reject: 'Keep as venue',
        consequence:
          'Confirm the engine’s non-venue classification through its existing review workflow.',
      };
    case 'event-quality':
      return {
        approve: 'Mark repaired',
        reject: 'Accept exception',
        consequence:
          'Record that you have repaired this issue. Edit the event first if a correction is needed.',
        rejectConsequence:
          'Accept the remaining issue and record your decision. Notes are optional. Critical issues must be repaired.',
        rejectDisabled: item.meta.severity === 'critical',
      };
    case 'liveness':
      return {
        approve: 'Archive record',
        reject: 'Keep active',
        consequence:
          'Archive this record based on the closure evidence. Do not treat an event’s past date as closure evidence.',
      };
    case 'group-requests':
      return {
        approve: 'Approve membership',
        reject: 'Reject request',
        consequence: 'Add the applicant as a member of this group.',
      };
    case 'brand-ownership':
      return {
        approve: 'Verify & publish',
        reject: 'Reject claims',
        consequence:
          'Publish the selected ownership claims to brand pages and product badges. Claims need source evidence; sensitive claims require confirmation.',
      };
    case 'personality-publication':
      return {
        approve: 'Publish personality',
        reject: 'Reject publication',
        consequence:
          'Make this personality public through the existing consent and publication gates.',
      };
    case 'tag-restoration':
      return {
        approve: 'Approve restoration',
        reject: 'Retire tag',
        consequence:
          'Restore this tag as the article or utility vocabulary you choose. Article publication still requires reviewed prose, category, and sources.',
      };
    case 'tag-editorial': {
      const issue = String(item.meta.issue_code ?? '');
      if (issue === 'high_risk_missing_source')
        return {
          approve: 'Confirm checked sources',
          reject: 'Keep as utility',
          consequence:
            'Record that you opened the ticked sources and that they support this entry. Your account is recorded as the reviewer. Add or fix missing sources in the editor.',
        };
      return {
        approve: issue.includes('indexable') ? 'Remove from index' : 'Save reviewed content',
        reject: 'Keep as utility',
        consequence:
          'Save a reviewed description, ontology disposition, or translation. Category gaps must be corrected in the editor.',
        approveDisabled: issue === 'article_missing_primary_category',
      };
    }
    case 'tag-enrichment':
    case 'ai-suggestions':
      return {
        approve: 'Approve & apply',
        reject: 'Reject suggestion',
        consequence:
          'Apply this proposal through the enrichment service. A failed application stays in the queue for retry.',
      };
    case 'milestone-links':
      return {
        approve: 'Approve link',
        reject: 'Reject link',
        consequence: 'Create the proposed milestone relationship with the selected role.',
      };
    case 'milestone-duplicates':
      return {
        approve: 'Confirm duplicate',
        reject: 'Keep separate',
        consequence:
          'Record a duplicate finding for these milestones. This decision does not merge records.',
      };
    case 'business-quality':
      return {
        approve: 'Recheck repair',
        reject: 'Waive finding',
        consequence:
          'Recheck the quality finding after correcting the record. It stays pending if the problem remains.',
      };
    case 'trip-geography':
      return {
        approve: 'Resolve destination',
        reject: '',
        rejectDisabled: true,
        consequence:
          'Set the trip’s city or country to the destination you select. This changes the trip’s location; check the proposed matches first.',
      };
    case 'geography':
      return {
        approve: 'Recheck geography',
        reject: '',
        consequence:
          'Re-run geographic verification after correcting the record. Conflicts remain in the queue until the check passes.',
        rejectDisabled: true,
      };
    case 'feedback':
      return {
        approve: 'Add to planned work',
        reject: 'Close without action',
        consequence:
          'Move reviewed feedback to planned work. This does not send a message or publish a change.',
      };
    case 'general-review':
      return {
        approve: 'Resolve finding',
        reject: 'Dismiss finding',
        consequence: item.risk_flags?.requires_confirm
          ? 'Clears this publication review blocker. Save any corrections first; publication or indexing may resume when the remaining checks pass.'
          : 'Record the reviewed outcome. Save any corrections to the record first.',
        noteRequired: true,
      };
    case 'cms-issues':
      return {
        approve: 'Resolve review',
        reject: 'Reject review',
        consequence:
          'Record your review outcome and audit note. Any content corrections must be saved first.',
        noteRequired: true,
      };
    default: {
      const guidance = getTriageDecisionGuidance(item);
      return {
        approve: guidance.approveLabel,
        reject: guidance.rejectLabel,
        consequence: guidance.approve,
        rejectConsequence: guidance.reject,
      };
    }
  }
}

export function hasSpecialReview(item: ReviewItem) {
  return (
    SPECIAL_REVIEW_SOURCES.has(item.queue_type) ||
    (item.queue_type === 'tags' && Boolean(item.risk_flags?.approve_unsupported))
  );
}

const UNSAFE_REASONS = new Set([
  'personality_duplicate',
  'namesake',
  'safety_notes',
  'accessibility',
  'safety',
]);

/**
 * May a row be decided as part of a cohort? Outing and safety rows never are: they need the
 * per-row confirmations a bulk action cannot show. Rows whose decision needs a chosen target
 * (venue link, grouped case) are excluded too, because a bulk action has no target to pass.
 */
export function isBulkSafe(item: ReviewItem) {
  const flags = item.risk_flags ?? {};
  return (
    item.risk !== 'safety' &&
    !UNSAFE_REASONS.has(item.human_reason ?? '') &&
    !flags.requires_confirm &&
    !flags.namesake &&
    !flags.accessibility &&
    !isUnbatchablePerson(item) &&
    !isManualVenuePair(item) &&
    !isVenueMatchReview(item) &&
    // A festival + one of its parts: bulk approve would merge the part away.
    !(
      item.queue_type === 'dedup-review' &&
      (suggestProgrammeParent(item.meta) || suggestNotVenue(item.meta))
    ) &&
    !['review-case', 'review-group'].includes(item.queue_type)
  );
}
/** Rows "like this": same source, same kind of record, same reason the detector raised. */
const proposalField = (item: ReviewItem) => {
  const proposal = item.meta?.proposed_value;
  return (
    item.meta?.field ??
    (proposal && typeof proposal === 'object' && 'field' in proposal ? proposal.field : '')
  );
};
export const cohortKey = (item: ReviewItem) =>
  [
    item.queue_type,
    item.content_type || item.entity_table,
    String(item.meta?.issue_code ?? item.meta?.review_type ?? item.meta?.reason_code ?? ''),
    String(proposalField(item)),
    proposalLocale(item).toLowerCase(),
  ].join('|');
const proposalLocale = (item: ReviewItem) => {
  const proposal = item.meta?.proposed_value;
  return String(
    item.meta?.locale ??
      (proposal && typeof proposal === 'object' && 'locale' in proposal ? proposal.locale : ''),
  );
};

/** Plain-language reason a person is asked. Keys come from api_private.admin_review_human_reason. */
export const HUMAN_REASON_LABEL: Record<HumanReason, string> = {
  personality_duplicate: 'A wrong merge can out someone.',
  namesake: 'Two people share this name.',
  safety_notes: 'Destination is risky for queer people.',
  accessibility: 'A wrong claim strands disabled visitors.',
  moderation: 'Report from a member.',
  brand_ownership: 'Public ownership claim.',
  personality_publication: 'The profile becomes public.',
  conflict: 'Sources disagree.',
  machine_failed: 'Automation failed three times.',
  geography_country: 'A wrong country can expose places.',
  safety: 'Safety-gated: a person decides.',
};

export type MachineRecommendation = 'approve' | 'reject' | null;

/** Queue sources report either fractions or percentages. */
export function reviewConfidence(score: number | null | undefined): number | null {
  if (typeof score !== 'number' || !Number.isFinite(score) || score < 0 || score > 100) return null;
  return score > 1 ? score / 100 : score;
}

/** Detector certainty alone does not establish which action repairs a record. */
export function machineRecommendation(item: ReviewItem): MachineRecommendation {
  const researched = item.research_recommendation?.recommendation;
  if (researched === 'approve' || researched === 'reject') return researched;
  return null;
}

/**
 * Outing and safety cases stay one click per case even when every row carries a researched
 * suggestion: a wrong batch here publishes a person or merges two people.
 */
export const NO_GROUP_SUGGESTION_REASONS: ReadonlySet<HumanReason> = new Set<HumanReason>([
  'personality_publication',
  'namesake',
  'personality_duplicate',
  'safety',
]);

/** True when "Apply suggestion to all N" may be offered for this list group. */
export function canApplySuggestionToGroup(items: ReviewItem[]): boolean {
  return (
    items.length > 1 &&
    items.every(
      (item) =>
        !!item.research_recommendation &&
        item.risk !== 'safety' &&
        !(item.human_reason && NO_GROUP_SUGGESTION_REASONS.has(item.human_reason)),
    )
  );
}

/** The one question a case asks, short enough for a list group header. */
export const HUMAN_REASON_QUESTION: Record<HumanReason, string> = {
  personality_duplicate: 'Same person?',
  namesake: 'Same person?',
  safety_notes: 'Safety note correct?',
  accessibility: 'Accessibility claim true?',
  moderation: 'Resolve this member report?',
  brand_ownership: 'Brand owner correct?',
  personality_publication: 'Publish this person?',
  conflict: 'Which version is right?',
  machine_failed: 'Check the evidence',
  geography_country: 'Country correct?',
  safety: 'Safe to change?',
};

export function cityReviewReason(item: ReviewItem) {
  const details = item.meta?.details as
    | { reason?: string; linked_region?: string; expected_region?: string; member_count?: number }
    | undefined;
  if (!details) return item.subtitle;
  if (details.member_count) return `${details.member_count} records share this mapping`;
  switch (details.reason) {
    case 'distant city':
      return 'Map pin far from city';
    case 'region conflict':
    case 'source region conflict':
      return details.linked_region && details.expected_region
        ? `${details.linked_region} vs ${details.expected_region}`
        : 'Regions disagree';
    case 'non settlement':
      return 'Region used as city';
    case 'city country boundary':
    case 'country conflict':
      return 'Countries disagree';
    case 'city region boundary':
      return 'Region boundary mismatch';
    default:
      return item.subtitle;
  }
}

export function reviewQuestion(item: ReviewItem): string {
  if (item.meta?.review_type === 'city_link_conflict') {
    const details = item.meta.details as { reason?: string; member_count?: number } | undefined;
    if (details?.member_count) return 'Is this city correct for the entire group?';
    switch (details?.reason) {
      case 'distant city':
        return 'Is the city or the map pin wrong?';
      case 'region conflict':
      case 'source region conflict':
      case 'city region boundary':
        return 'Which region is correct?';
      case 'non settlement':
        return 'Which city belongs here?';
      case 'city country boundary':
      case 'country conflict':
        return 'Which country is correct?';
    }
  }
  if (item.meta?.issue_code === 'high_risk_missing_source')
    return 'Do the sources support this entry?';
  if (item.meta?.field === 'content_rating_floor')
    return 'Should the minimum content rating change?';
  if (item.queue_type === 'venue-status-reports') return 'Is this venue open or closed?';
  if (item.queue_type === 'review-group') {
    const group = item.meta.review_group as { kind?: string; locale?: string } | undefined;
    if (group?.kind === 'tags') return 'Which tags fit this content?';
    if (group?.kind === 'fields') return 'Which corrections should be applied?';
    if (group?.kind === 'translations') return `Are these translations correct (${group.locale})?`;
    if (group?.kind === 'findings') return reviewQuestion({ ...item, queue_type: 'event-quality' });
  }
  const family = (item.meta?.review_case as { family?: string } | undefined)?.family;
  if (family === 'city_identity') return 'Is this a city, town or village?';
  if (family === 'business_link') return 'Check this business’s catalogue link';
  if (family === 'venue' || isVenueMatchReview(item))
    return 'Where does this event take place or start?';
  if (item.queue_type === 'event-quality') {
    const issue = String(item.meta?.issue_code ?? '');
    if (issue === 'LIVENESS_STALE') return 'Is this event still happening as listed?';
    if (issue.startsWith('DESCRIPTION_') || issue === 'description_cleanup_review')
      return 'Does this description accurately explain the event?';
    if (issue === 'CATEGORY_UNRESOLVED' || issue === 'STALE_CATEGORY_TAG')
      return 'Which event category matches the source?';
    if (issue === 'WEBSITE_INVALID' || issue === 'TICKET_URL_INVALID')
      return 'What is the correct event source link?';
  }
  if (!item.human_reason || item.human_reason === 'machine_failed') {
    if (family === 'artwork') return 'Check shared artwork';
    if (item.meta?.suggestion_type === 'translation') return 'Check translation';
    if (item.queue_type === 'dedup-review' || item.queue_type === 'duplicates') {
      const type = item.content_type;
      if (type === 'personality' || type === 'personalities') return 'Same person?';
      if (type === 'event' || type === 'events') return 'Same event or part of a festival?';
      if (['venue', 'venues', 'hotel', 'hotels'].includes(type))
        return 'Same place or separate businesses?';
      if (['organization', 'organizations'].includes(type)) return 'Same business?';
      if (
        ['city', 'cities', 'country', 'countries', 'queer_village', 'queer_villages'].includes(type)
      )
        return 'Same place?';
      if (['tag', 'unified_tags'].includes(type)) return 'Same tag?';
      if (['marketplace', 'marketplace_listings', 'marketplace_products'].includes(type))
        return 'Same product?';
      if (['milestone', 'milestones'].includes(type)) return 'Same milestone?';
      return 'Same record?';
    }
    if (typeof item.meta?.field === 'string')
      return `Check ${item.meta.field.replace(/[_-]+/g, ' ')}`;
    const questions: Record<string, string> = {
      'org-link-review': 'Verify business relationship',
      'venue-category': 'Venue category correct?',
      'venue-kind': 'Is this a physical venue?',
      'event-quality': 'Repair event issue',
      liveness: 'Has this place closed?',
      'tag-merges': 'Same tag?',
      'tag-enrichment': 'Suggested tags correct?',
      tags: 'Suggested tags correct?',
      staging: 'Import this source record?',
      content: 'Ready to publish?',
      editorial: 'Publish this draft?',
      'ai-suggestions': 'Apply this proposed change?',
      automation: 'Resolve this automation flag?',
      'brand-ownership': 'Brand owner correct?',
      'business-quality': 'Repair business record',
      'cms-issues': 'Resolve content review issue',
      'entity-links': 'Is this the entity mentioned?',
      feedback: 'Plan work for this feedback?',
      'general-review': 'Verify this record',
      geography: 'Country and location correct?',
      'group-requests': 'Accept this group member?',
      'milestone-duplicates': 'Same milestone?',
      'milestone-links': 'Milestone relationship correct?',
      'milestone-review': 'Milestone field correct?',
      moderation: 'Resolve this member report?',
      'news-quality': 'Article meets quality requirements?',
      'personality-publication': 'Publish this person?',
      'quality-city': 'Proposed city fields correct?',
      'quality-marketplace': 'Proposed product fields correct?',
      'quality-other': 'Proposed fields correct?',
      'quality-personality': 'Proposed person fields correct?',
      'quality-tag': 'Proposed tag fields correct?',
      'quality-venue': 'Proposed venue fields correct?',
      'quality-village': 'Proposed village fields correct?',
      'sensitive-tags': 'Make this tag searchable?',
      submissions: 'Accept this community submission?',
      'tag-editorial': 'Glossary content ready?',
      'tag-restoration': 'Restore this tag?',
      'trip-geography': 'Which destination is correct?',
    };
    if (questions[item.queue_type]) return questions[item.queue_type];
    return item.source_label || 'Check the evidence';
  }
  return HUMAN_REASON_QUESTION[item.human_reason];
}

export const reviewGroupKey = (item: ReviewItem) => `${reviewQuestion(item)}|${cohortKey(item)}`;
export function reviewGroupDescription(item: ReviewItem) {
  const issue = item.meta?.issue_code || item.meta?.review_type || item.meta?.reason_code;
  let language = proposalLocale(item);
  if (language)
    try {
      language = new Intl.DisplayNames(['en'], { type: 'language' }).of(language) || language;
    } catch {
      language = language.toUpperCase();
    }
  return [
    ...new Set(
      [
        item.source_label,
        reviewTypeLabel(item),
        ...[proposalField(item), issue]
          .filter((value): value is string => typeof value === 'string')
          .map((value) => value.replace(/_/g, ' ').toLowerCase()),
        language,
      ].filter(Boolean),
    ),
  ].join(' · ');
}
/** Keep visible groups and group actions on the same source, record, issue and language. */
export function groupByQuestion(
  items: ReviewItem[],
): { key: string; question: string; description: string; items: ReviewItem[] }[] {
  const groups = new Map<string, ReviewItem[]>();
  for (const item of items) {
    const key = reviewGroupKey(item);
    const list = groups.get(key);
    if (list) list.push(item);
    else groups.set(key, [item]);
  }
  return [...groups].map(([key, list]) => ({
    key,
    question: reviewQuestion(list[0]),
    description: reviewGroupDescription(list[0]),
    items: list,
  }));
}

const TYPE_LABEL: Record<string, string> = {
  venues: 'Venue',
  events: 'Event',
  news_articles: 'News',
  personalities: 'Person',
  cities: 'City',
  countries: 'Country',
  queer_villages: 'Village',
  marketplace_brands: 'Brand',
  marketplace_listings: 'Product',
  organizations: 'Business',
  hotels: 'Hotel',
  unified_tags: 'Tag',
};

export function reviewTypeLabel(item: ReviewItem): string {
  const table = item.entity_table ?? item.content_type ?? '';
  return TYPE_LABEL[table] ?? item.source_label;
}

export function reviewAge(createdAt: string | null | undefined, nowMs = Date.now()): string {
  const at = createdAt ? Date.parse(createdAt) : NaN;
  if (!Number.isFinite(at)) return '';
  const hours = Math.floor((nowMs - at) / 3_600_000);
  if (hours < 1) return 'new';
  if (hours < 24) return `${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} d`;
  if (days < 365) return `${Math.floor(days / 30)} mo`;
  return `${Math.floor(days / 365)} y`;
}

/** An http(s) image for the row and record card, or null. */
export function reviewImage(item: ReviewItem): string | null {
  const url = item.meta?.image_url;
  return typeof url === 'string' && /^https?:\/\//i.test(url) ? url : null;
}
