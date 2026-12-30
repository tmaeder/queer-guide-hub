import { describe, expect, it } from 'vitest';
import {
  groupByQuestion,
  isBulkSafe,
  reviewContract,
  reviewKey,
  reviewQuestion,
} from '../reviewContracts';
import { reviewRedirectUrl } from '../reviewRedirects';
import type { ReviewItem } from '@/hooks/useAdminReview';
const item = (queue_type: string, meta: Record<string, unknown> = {}) =>
  ({ queue_type, id: 'same-id', meta }) as ReviewItem;
describe('unified review contracts', () => {
  it('keeps the actual question for repeated findings and requires a group selection before approval', () => {
    const group = item('review-group', {
      issue_code: 'DESCRIPTION_MISSING',
      review_group: { kind: 'findings' },
    });
    expect(reviewQuestion(group)).toBe('Does this description accurately explain the event?');
    expect(isBulkSafe(group)).toBe(false);
  });
  it('asks the actual event and place questions even when safety confirmation is required', () => {
    expect(
      reviewQuestion({
        ...item('review-case', { review_case: { family: 'venue' } }),
        human_reason: 'safety',
      }),
    ).toBe('Where does this event take place or start?');
    expect(
      reviewQuestion({
        ...item('event-quality', { issue_code: 'LIVENESS_STALE' }),
        human_reason: 'safety',
      }),
    ).toBe('Is this event still happening as listed?');
    expect(
      reviewQuestion({
        ...item('review-case', { review_case: { family: 'city_identity' } }),
        human_reason: 'safety',
      }),
    ).toBe('Is this a city, town or village?');
    expect(reviewQuestion(item('review-case', { review_case: { family: 'business_link' } }))).toBe(
      'Check this business’s catalogue link',
    );
  });
  it('separates groups by source, record type, field and language and describes each group', () => {
    const proposal = (
      id: string,
      field: string,
      locale: string,
      queue_type = 'tag-enrichment',
      content_type = 'venues',
    ) => ({
      ...item(queue_type, { field, locale }),
      id,
      content_type,
      source_label: 'Tag proposals',
    });
    const groups = groupByQuestion([
      proposal('one', 'description', 'en'),
      proposal('two', 'description', 'en'),
      proposal('de', 'description', 'de'),
      proposal('title', 'name', 'en'),
      proposal('event', 'description', 'en', 'tag-enrichment', 'events'),
      proposal('other', 'description', 'en', 'ai-suggestions'),
    ]);
    expect(groups).toHaveLength(5);
    expect(groups[0].items.map((row) => row.id)).toEqual(['one', 'two']);
    expect(groups[0].description).toContain('English');
    expect(groups[0].description).toContain('description');
    expect(groups[1].description).toContain('German');
    expect(new Set(groups.map((group) => group.key)).size).toBe(5);
  });
  it.each([
    ['name', 'fr'],
    ['name', 'en'],
    ['description', 'de'],
  ])('keeps %s/%s separate when proposals share one detector issue', (field, locale) => {
    const first = item('ai-suggestions', {
      issue_code: 'needs_review',
      proposed_value: { field: 'description', locale: 'fr' },
    });
    const second = item('ai-suggestions', {
      issue_code: 'needs_review',
      proposed_value: { field, locale },
    });
    const groups = groupByQuestion([first, second]);
    expect(groups).toHaveLength(2);
    expect(groups[1].description).toContain(field);
    expect(groups[0].description).toContain('French');
  });
  it.each([
    'ai-suggestions',
    'automation',
    'brand-ownership',
    'business-quality',
    'cms-issues',
    'content',
    'dedup-review',
    'duplicates',
    'editorial',
    'entity-links',
    'event-quality',
    'feedback',
    'general-review',
    'geography',
    'group-requests',
    'liveness',
    'milestone-duplicates',
    'milestone-links',
    'milestone-review',
    'moderation',
    'news-quality',
    'org-link-review',
    'personality-publication',
    'quality-city',
    'quality-marketplace',
    'quality-other',
    'quality-personality',
    'quality-tag',
    'quality-venue',
    'quality-village',
    'sensitive-tags',
    'staging',
    'submissions',
    'tag-editorial',
    'tag-enrichment',
    'tag-merges',
    'tag-restoration',
    'tags',
    'trip-geography',
    'venue-category',
    'venue-kind',
  ])('%s has an explicit review question and a defined decision contract', (source) => {
    const reviewItem = {
      ...item(source),
      source_label: 'Unclear source label',
      content_type: 'venue',
      human_reason: 'machine_failed',
    } as ReviewItem;
    expect(reviewQuestion(reviewItem)).not.toMatch(/Unclear source label|Check the evidence/);
    const contract = reviewContract(reviewItem);
    expect(contract.approve).toBeTruthy();
    expect(contract.consequence).toBeTruthy();
    expect(contract.rejectDisabled || contract.reject).toBeTruthy();
  });
  it('names the actual decision when automation fails', () => {
    const failed = {
      ...item('dedup-review'),
      content_type: 'venue',
      human_reason: 'machine_failed',
    } as ReviewItem;
    expect(reviewQuestion(failed)).toBe('Same place or separate businesses?');
    expect(reviewQuestion({ ...failed, content_type: 'event' })).toBe(
      'Same event or part of a festival?',
    );
    expect(reviewQuestion({ ...failed, content_type: 'personality' })).toBe('Same person?');
    expect(
      reviewQuestion({ ...failed, queue_type: 'quality-city', meta: { field: 'editorial_hook' } }),
    ).toBe('Check editorial hook');
    expect(reviewQuestion({ ...failed, human_reason: 'safety_notes' })).toBe(
      'Safety note correct?',
    );
  });
  it('keeps independent decisions for one entity independently selectable', () => {
    expect(reviewKey(item('venue-category'))).not.toBe(reviewKey(item('venue-kind')));
  });
  it('protects individual venue tag approval without closing or grouping the suggestion', () => {
    const protectedItem = {
      ...item('tags'),
      risk: 'safety',
      risk_flags: { protected_venue_tag: true, requires_confirm: true, confirm_rejection: true },
    } as ReviewItem;
    expect(reviewContract(protectedItem)).toMatchObject({
      approveDisabled: true,
      reject: 'Dismiss unsupported suggestion',
    });
    expect(reviewContract(protectedItem).consequence).toContain('source evidence');
    expect(isBulkSafe(protectedItem)).toBe(false);
    expect(reviewContract(item('tags')).approveDisabled).not.toBe(true);
  });
  it('distinguishes keeping a sensitive tag hidden from rejecting its existence', () => {
    expect(reviewContract(item('sensitive-tags')).reject).toBe('Reviewed, keep hidden');
  });
  it('refuses acceptance of critical event issues but permits audited exceptions otherwise', () => {
    expect(reviewContract(item('event-quality', { severity: 'critical' })).rejectDisabled).toBe(
      true,
    );
    expect(reviewContract(item('event-quality', { severity: 'high' })).rejectNeedsNote).toBeFalsy();
  });
  it('keeps geography verification failures actionable rather than dismissable', () => {
    expect(reviewContract(item('geography')).rejectDisabled).toBe(true);
  });
  it('does not mislabel milestone duplicate classification as a merge', () => {
    expect(reviewContract(item('milestone-duplicates')).consequence).toContain('does not merge');
  });
  it('maps tag panel bookmarks to the relevant source', () => {
    expect(reviewRedirectUrl('?mode=tags&tagPanel=sensitive')).toBe('/admin?queue=sensitive-tags');
    expect(reviewRedirectUrl('?mode=tags&tagPanel=suggestions')).toBe(
      '/admin?queue=tag-enrichment',
    );
  });
  it('preserves the legacy inbox filter and selection', () => {
    expect(reviewRedirectUrl('?tab=staging&selected=abc', 'triage')).toBe(
      '/admin?selected=abc&queue=staging',
    );
  });
  it('opens the quality workspace without overriding explicit queues', () => {
    expect(reviewRedirectUrl('', 'engines')).toBe('/admin?view=quality');
    expect(reviewRedirectUrl('?queue=event-quality', 'engines')).toBe('/admin?queue=event-quality');
    expect(reviewRedirectUrl('?selected=abc', 'engines')).toBe('/admin?selected=abc');
    expect(reviewRedirectUrl('?view=automation', 'engines')).toBe('/admin?view=automation');
    expect(reviewRedirectUrl('?family=enrichment', 'engines')).toBe('/admin?family=enrichment');
    expect(reviewRedirectUrl('?q=Berlin&scope=ready', 'engines')).toBe(
      '/admin?q=Berlin&scope=ready',
    );
  });
  it('maps the old engines home to the same queue', () => {
    expect(reviewRedirectUrl('?mode=engines')).toBe('/admin');
  });
  it('keeps taxonomy merges as tag merge decisions', () => {
    expect(reviewRedirectUrl('?family=taxonomy', 'merge')).toBe('/admin?queue=tag-merges');
  });
});

it('explains the actual task for common review sources', () => {
  expect(
    reviewQuestion(
      item('general-review', {
        review_type: 'city_link_conflict',
        details: { reason: 'distant city' },
      }),
    ),
  ).toBe('Is the city or the map pin wrong?');
  expect(reviewQuestion(item('tag-editorial', { issue_code: 'high_risk_missing_source' }))).toBe(
    'Do the sources support this entry?',
  );
  expect(reviewQuestion(item('review-group', { field: 'content_rating_floor' }))).toBe(
    'Should the minimum content rating change?',
  );
});
