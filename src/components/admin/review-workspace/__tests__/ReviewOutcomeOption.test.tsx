import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReviewItem } from '@/hooks/useAdminReview';

const context = vi.hoisted(() => ({
  value: { data: { record: { updated_at: 'v1' } }, isFetching: false } as Record<string, unknown>,
}));
vi.mock('@/hooks/useReviewContext', () => ({ useReviewContext: () => context.value }));
import { NoFixedVenueOption, ReviewOutcomeOption } from '../ReviewOutcomeOption';

const item = (over: Record<string, unknown>) =>
  ({ id: 'r1', title: 'x', entity_id: 'e1', meta: {}, ...over }) as unknown as ReviewItem;
const stale = item({ queue_type: 'event-quality', meta: { issue_code: 'LIVENESS_STALE' } });
const place = item({ queue_type: 'geography', entity_table: 'cities' });
const photo = (source: string, queue_type = 'quality-other') =>
  item({ queue_type, meta: { field: 'cover_photo', proposed_value: { source } } });

beforeEach(() => {
  context.value = { data: { record: { updated_at: 'v1' } }, isFetching: false };
});

describe('ReviewOutcomeOption', () => {
  it.each([
    [stale, 'Save as unconfirmed date', 'date_unconfirmed', { id: 'e1', updated_at: 'v1' }],
    [place, 'Keep as hidden reference', 'not_a_city', { id: 'e1', updated_at: 'v1' }],
    [photo('venue_website'), 'Save as rights missing', 'image_rights_missing', { id: 'r1' }],
    [
      photo('venue_website', 'quality-venue'),
      'Save as rights missing',
      'image_rights_missing',
      { id: 'r1' },
    ],
  ])('sends the decision with the record it was made on %#', (row, label, outcome, target) => {
    const onDecision = vi.fn();
    render(<ReviewOutcomeOption item={row} busy={false} onDecision={onDecision} />);
    fireEvent.click(screen.getByRole('button', { name: label, hidden: true }));
    expect(onDecision).toHaveBeenCalledWith({
      item: row,
      action: 'reject',
      payload: { outcome: { outcome, targets: [target] } },
    });
  });

  it.each([
    photo('wikimedia_commons'),
    item({ queue_type: 'event-quality', meta: { issue_code: 'DESCRIPTION_THIN' } }),
    item({ queue_type: 'geography', entity_table: 'countries' }),
  ])('offers nothing where the answer does not apply %#', (row) => {
    const { container } = render(
      <ReviewOutcomeOption item={row} busy={false} onDecision={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('cannot be saved before the current record is loaded', () => {
    context.value = { data: undefined, isFetching: true };
    render(<ReviewOutcomeOption item={stale} busy={false} onDecision={vi.fn()} />);
    expect(screen.getByRole('button', { hidden: true })).toBeDisabled();
  });
});

it('no fixed venue needs a reason', () => {
  const onSave = vi.fn();
  render(<NoFixedVenueOption count={3} busy={false} onSave={onSave} />);
  const save = screen.getByRole('button', { name: 'Save 3 without venue', hidden: true });
  expect(save).toBeDisabled();
  fireEvent.click(screen.getByLabelText('The venue is not announced yet'));
  fireEvent.click(save);
  expect(onSave).toHaveBeenCalledWith('not_announced');
});
