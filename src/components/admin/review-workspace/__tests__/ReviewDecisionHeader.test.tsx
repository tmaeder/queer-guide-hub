import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { ReviewDecisionHeader } from '../ReviewDecisionHeader';

vi.mock('@/components/admin/shell/AdminShell', () => ({
  useAdminShell: () => ({ openEditor: vi.fn() }),
}));
vi.mock('@/hooks/useReviewCase', () => ({ useReviewCase: () => ({ data: undefined }) }));

const base: ReviewItem = {
  id: '00000000-0000-0000-0000-000000000001',
  queue_type: 'ai-suggestions',
  content_type: 'events',
  title: 'Pending proposal',
  subtitle: 'Check proposed value',
  status: 'pending',
  confidence_score: 0.99,
  created_at: '2026-12-15T00:00:00Z',
  source: 'ai-suggestions',
  entity_id: null,
  entity_table: null,
  has_diff: false,
  reporter_id: null,
  meta: {},
  risk_flags: {},
  source_label: 'Enrichment',
  risk: 'routine',
  overdue: false,
  public_impact: false,
  can_reopen: false,
};

describe('decision recommendation provenance', () => {
  it('keeps grouped proposals in the inline decision without a separate editor save flow', () => {
    render(
      <ReviewDecisionHeader
        item={{
          ...base,
          queue_type: 'review-group',
          entity_id: 'event',
          entity_table: 'events',
          meta: { review_group: { kind: 'tags' } },
        }}
      />,
    );
    expect(
      screen.getByRole('heading', { name: 'Which tags fit this content?' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
  });
  it.each([
    [0.99, 99],
    [99, 99],
    [1, 100],
    [0.7, 70],
  ])('shows detector score %s without recommending a decision', (score, percent) => {
    render(<ReviewDecisionHeader item={{ ...base, confidence_score: score }} />);
    expect(screen.getByText(new RegExp(`Detection confidence: ${percent}%`))).toBeInTheDocument();
    expect(screen.queryByText(/suggests:|Suggested:/)).not.toBeInTheDocument();
  });

  it('explains why a duplicate with high detection confidence is on hold', () => {
    render(
      <ReviewDecisionHeader
        item={{
          ...base,
          queue_type: 'dedup-review',
          confidence_score: 0.8,
          meta: { review_case: { stage: 'blocked', outcome: { reason: 'missing_source_url' } } },
        }}
      />,
    );
    expect(screen.getByText(/Detection confidence: 80%/)).toBeInTheDocument();
    expect(screen.getByText('Automatic approval on hold.')).toBeInTheDocument();
    expect(screen.getByText(/Add an official source link/)).toBeInTheDocument();
  });

  it.each(['approve', 'reject'] as const)(
    'identifies researched %s separately',
    (recommendation) => {
      render(
        <ReviewDecisionHeader
          item={{
            ...base,
            research_recommendation: {
              recommendation,
              reason: 'Publisher confirms proposed value.',
              evidence: [{ url: 'https://example.org/event', quote: 'Public source statement.' }],
              payload: {},
            },
          }}
        />,
      );
      expect(screen.getByText(`Research suggests: ${recommendation}`)).toBeInTheDocument();
      expect(screen.getByText(/Publisher confirms proposed value/)).toBeInTheDocument();
      expect(screen.queryByText(/Detection confidence/)).not.toBeInTheDocument();
    },
  );

  it.each([null, NaN, Infinity, -1, 101])(
    'omits missing or malformed detector score %s',
    (score) => {
      render(<ReviewDecisionHeader item={{ ...base, confidence_score: score }} />);
      expect(
        screen.queryByText(/Detection confidence|suggests:|Suggested:/),
      ).not.toBeInTheDocument();
    },
  );
});
