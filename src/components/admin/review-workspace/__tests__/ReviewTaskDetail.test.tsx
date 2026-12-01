import { render, screen, fireEvent } from '@testing-library/react';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { ReviewTaskDetail } from '../ReviewTaskDetail';
import type { ReviewItem } from '@/hooks/useAdminReview';
const mocks = vi.hoisted(() => ({ context: vi.fn(), openEditor: vi.fn(), save: vi.fn() }));
vi.mock('@/hooks/useReviewContext', () => ({
  useReviewContext: mocks.context,
  useSaveReviewFields: () => ({ mutate: mocks.save, isPending: false, error: null }),
}));
beforeEach(() => {
  mocks.context.mockReturnValue({ data: undefined, isError: false, isFetching: false });
  mocks.openEditor.mockClear();
});
vi.mock('../VenueMatchPanel', () => ({
  VenueMatchPanel: ({ onSelect }: { onSelect: (value: unknown) => void }) => (
    <button onClick={() => onSelect({ venue_id: 'venue', expected_updated_at: 'timestamp' })}>
      Select verified venue
    </button>
  ),
}));
// The panel is stubbed, but it renders the flags it receives so tests can see what is marked.
vi.mock('../ReviewEvidencePanel', () => ({
  ReviewEvidencePanel: ({ flags }: { flags?: { field: string; reason: string }[] }) => (
    <div>
      Evidence panel
      <ul>
        {flags?.map((flag) => (
          <li key={flag.field}>{flag.reason}</li>
        ))}
      </ul>
    </div>
  ),
}));
vi.mock('@/components/admin/shell/AdminShell', () => ({
  useAdminShell: () => ({ openEditor: mocks.openEditor }),
}));
vi.mock('@/hooks/useAdminReview', () => ({
  useReviewLookup: () => ({ data: [], isFetching: false, isError: false }),
}));
const base = {
  id: 'id',
  title: 'Example',
  source_label: 'Review',
  meta: {},
  risk: 'safety',
  risk_flags: {},
  entity_table: null,
  entity_id: null,
} as ReviewItem;
function renderTask(queue_type: string, overrides: Partial<ReviewItem> = {}) {
  const onDecision = vi.fn();
  render(
    <ReviewTaskDetail
      item={{ ...base, queue_type, ...overrides }}
      busy={false}
      onDecision={onDecision}
      onSkip={vi.fn()}
      onBack={vi.fn()}
    />,
  );
  return onDecision;
}
describe('inline decisions', () => {
  it('shows missing publication fields before any publish attempt and opens their editor', () => {
    mocks.context.mockReturnValue({
      data: { record: { description: 'American composer' } },
      isFetching: false,
    });
    const decide = renderTask('personality-publication', {
      entity_table: 'personalities',
      entity_id: 'person',
    });
    // Missing fields are filled in right here, not in another page.
    const summary = screen.getByRole('textbox', { name: /Summary/ });
    expect(screen.getByRole('textbox', { name: /Community explanation/ })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Ally' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Publish personality' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Publish personality' }));
    expect(decide).not.toHaveBeenCalled();
    fireEvent.change(summary, { target: { value: 'x'.repeat(130) } });
    fireEvent.click(screen.getByRole('button', { name: 'Ally' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'x'.repeat(130), lgbti_connection: 'ally' }),
    );
  });
  it.each([120, 240])(
    'allows human publication review after valid %i-character summary loads',
    (length) => {
      mocks.context.mockReturnValue({
        data: {
          record: {
            description: '😀'.repeat(length),
            lgbti_details: 'x'.repeat(80),
            lgbti_connection: 'ally',
          },
        },
        isFetching: false,
      });
      const decide = renderTask('personality-publication');
      expect(screen.queryByRole('region', { name: 'Missing' })).not.toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Preview' })).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: 'Publish personality' }));
      expect(decide).toHaveBeenCalledWith(expect.objectContaining({ action: 'approve' }));
    },
  );
  it.each([
    { description: 'x'.repeat(119), lgbti_details: 'x'.repeat(80), lgbti_connection: 'ally' },
    { description: 'x'.repeat(241), lgbti_details: 'x'.repeat(80), lgbti_connection: 'ally' },
    { description: 'x'.repeat(120), lgbti_details: 'x'.repeat(79), lgbti_connection: 'ally' },
    {
      description: 'x'.repeat(120),
      lgbti_details: 'x'.repeat(80),
      lgbti_connection: 'free-text guess',
    },
  ])('withholds publish when current record violates publication constraints', (record) => {
    mocks.context.mockReturnValue({ data: { record }, isFetching: false });
    renderTask('personality-publication');
    expect(screen.getByRole('button', { name: 'Publish personality' })).toBeDisabled();
  });
  it.each([{ isFetching: true }, { isError: true }, { isFetching: false }])(
    'withholds publication without a loaded current record',
    (state) => {
      mocks.context.mockReturnValue(state);
      renderTask('personality-publication');
      expect(screen.getByRole('button', { name: 'Publish personality' })).toBeDisabled();
    },
  );
  it('applies venue matching through a selected live candidate, never a generic resolved flag', () => {
    const decide = renderTask('general-review', {
      entity_table: 'events',
      entity_id: 'event',
      meta: { review_type: 'venue_link_candidate' },
    });
    expect(screen.getByRole('button', { name: 'Link selected venue' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Dismiss finding' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Select verified venue' }));
    fireEvent.click(screen.getByRole('button', { name: 'Link selected venue' }));
    expect(decide).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ venue_id: 'venue', expected_updated_at: 'timestamp' }),
      }),
    );
  });
  it('preserves the full editorial prose when approving a corrected draft', () => {
    const prose = 'A complete source-grounded description. '.repeat(100);
    const decide = renderTask('editorial', {
      meta: { draft_hook: 'A reviewed hook', draft_long: prose },
    });
    expect(screen.getByLabelText('Reviewed description')).toHaveValue(prose);
    fireEvent.click(screen.getByRole('button', { name: 'Save & publish draft' }));
    expect(decide).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ draft_hook: 'A reviewed hook', draft_long: prose }),
      }),
    );
  });
  it('sends the confirmation with the approval for a sensitive tag, with no extra checkbox', () => {
    const decide = renderTask('sensitive-tags', { risk_flags: { requires_confirm: true } });
    expect(screen.queryByLabelText(/I checked the evidence/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Approve & index' }));
    expect(decide).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'approve', confirm: true }),
    );
  });
  it('allows keeping a sensitive tag hidden without pretending to approve exposure', () => {
    const decide = renderTask('sensitive-tags', { risk_flags: { requires_confirm: true } });
    fireEvent.click(screen.getByRole('button', { name: 'Reviewed, keep hidden' }));
    expect(decide).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'reject', confirm: false }),
    );
  });
  it('requires evidence before sensitive ownership claims publish', () => {
    const decide = renderTask('brand-ownership', { meta: { suggested_tags: ['queer_owned'] } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify & publish' }));
    expect(decide).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Note' }), {
      target: { value: 'Verified public ownership source' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Verify & publish' }));
    expect(decide).toHaveBeenCalledWith(
      expect.objectContaining({
        confirm: true,
        payload: expect.objectContaining({ tags: ['queer_owned'] }),
      }),
    );
  });
  it('does not mint a business without an explicit choice', () => {
    const decide = renderTask('org-link-review');
    fireEvent.click(screen.getByRole('button', { name: 'Link business' }));
    expect(decide).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Business adoption strategy'), {
      target: { value: 'new' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Link business' }));
    expect(decide).toHaveBeenCalledWith(
      expect.objectContaining({ payload: expect.objectContaining({ organization_id: null }) }),
    );
  });
  it('requires a review note before accepting an event quality exception', () => {
    const decide = renderTask('event-quality', { meta: { severity: 'high' } });
    fireEvent.click(screen.getByRole('button', { name: 'Accept exception' }));
    expect(decide).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('textbox', { name: 'Note' }), {
      target: { value: 'Documented exception' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Accept exception' }));
    expect(decide).toHaveBeenCalled();
  });
});
