import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { ReviewTaskDetail } from '../ReviewTaskDetail';
import { isBulkSafe, reviewQuestion } from '../reviewContracts';

vi.mock('@/hooks/useReviewContext', () => ({
  useReviewContext: () => ({ data: undefined, isError: false, isFetching: false }),
  useSaveReviewFields: () => ({ mutate: vi.fn(), isPending: false, error: null }),
  reviewInlineFields: () => [],
}));
vi.mock('../ReviewEvidencePanel', () => ({ ReviewEvidencePanel: () => null }));
vi.mock('@/hooks/useCruiseSubmission', () => ({ useCruiseSubmission: () => ({}) }));
vi.mock('@/components/admin/shell/AdminShell', () => ({
  useAdminShell: () => ({ openEditor: vi.fn() }),
}));
vi.mock('@/hooks/useVenueStatusCheck', () => ({
  useVenueStatusEvidence: () => ({
    data: {
      open: 0,
      closed: 2,
      not_sure: 1,
      comments: [
        { answer: 'closed', note: 'Boarded up', link: 'javascript:alert(1)', month: '2026-12' },
        { answer: 'closed', note: null, link: 'https://example.org/news', month: '2026-12' },
      ],
    },
  }),
}));

const item = {
  id: 'venue-1',
  queue_type: 'venue-status-reports',
  content_type: 'venues',
  title: 'Bar',
  entity_id: 'venue-1',
  entity_table: 'venues',
  risk: 'safety',
  human_reason: 'safety',
  risk_flags: {},
  meta: {},
} as unknown as ReviewItem;
const onDecision = vi.fn();
beforeEach(() => {
  onDecision.mockClear();
  render(
    <ReviewTaskDetail
      item={item}
      busy={false}
      onDecision={onDecision}
      onSkip={vi.fn()}
      onBack={vi.fn()}
    />,
  );
});

describe('member checks in the review inbox', () => {
  it('shows notes and links, but links only web addresses', () => {
    expect(screen.getByText('Boarded up')).toBeInTheDocument();
    expect(screen.getAllByRole('link').map((a) => a.getAttribute('href'))).toEqual([
      'https://example.org/news',
    ]);
  });

  it('confirms only after an admin picks open or closed', () => {
    const confirm = screen.getByRole('button', { name: 'Confirm status' });
    expect(confirm).toBeDisabled();
    fireEvent.click(screen.getByRole('radio', { name: 'Permanently closed' }));
    fireEvent.click(confirm);
    expect(onDecision.mock.calls[0][0]).toMatchObject({
      action: 'approve',
      payload: { closure_status: 'permanently_closed', closure_source: '' },
    });
  });

  it('can be left unclear, and is never decided in bulk', () => {
    fireEvent.click(screen.getByRole('button', { name: 'Still unclear' }));
    expect(onDecision.mock.calls[0][0]).toMatchObject({ action: 'reject' });
    expect(isBulkSafe(item)).toBe(false);
    expect(reviewQuestion(item)).toBe('Is this venue open or closed?');
  });
});
