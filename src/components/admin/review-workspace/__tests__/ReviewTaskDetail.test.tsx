import { render, screen, fireEvent } from '@testing-library/react';
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { ReviewTaskDetail } from '../ReviewTaskDetail';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { SPECIAL_REVIEW_SOURCES, reviewContract } from '../reviewContracts';
const mocks = vi.hoisted(() => ({ context: vi.fn(), openEditor: vi.fn(), save: vi.fn() }));
vi.mock('@/hooks/useReviewContext', () => ({
  useReviewContext: mocks.context,
  useSaveReviewFields: () => ({ mutate: mocks.save, isPending: false, error: null }),
  reviewInlineFields: () => ['description', 'website', 'ticket_url', 'event_type', 'tags'],
}));
beforeEach(() => {
  mocks.context.mockReturnValue({ data: undefined, isError: false, isFetching: false });
  mocks.openEditor.mockClear();
});
vi.mock('../VenueMatchPanel', () => ({
  VenueMatchPanel: ({
    onConfirm,
    busy,
  }: {
    onConfirm: (value: unknown) => void;
    busy: boolean;
  }) => (
    <button
      disabled={busy}
      onClick={() => onConfirm({ venue_id: 'venue', expected_updated_at: 'timestamp' })}
    >
      Link verified venue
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
// Loads member answers itself; covered in VenueStatusReports.test.tsx.
vi.mock('../VenueStatusReportsPanel', () => ({ VenueStatusReportsPanel: () => null }));
const cruiseRow = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('@/hooks/useCruiseSubmission', () => ({
  useCruiseSubmission: (id: string | null) => ({
    data: id ? cruiseRow.current : undefined,
    isLoading: false,
    error: null,
  }),
}));
// The take-over panel is stubbed; it exposes a button that resolves the one
// unresolved port so tests can see the approve button unlock.
vi.mock('../CruiseSubmissionPanel', () => ({
  CruiseSubmissionPanel: ({
    onChange,
  }: {
    onChange: (c: { eventId: string | null; resolved: Record<number, unknown> }) => void;
  }) => (
    <button
      onClick={() =>
        onChange({
          eventId: 'existing-event',
          resolved: { 1: { city_id: 'roatan', city_name: 'Roatán', country_name: 'Honduras' } },
        })
      }
    >
      Resolve cruise ports
    </button>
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
  content_type: 'venues',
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
  it('keeps utility vocabulary hidden without offering an index action the server cannot apply', () => {
    mocks.context.mockReturnValue({
      data: { record: { publication_role: 'utility' } },
      isLoading: false,
      isError: false,
    });
    const decide = renderTask('sensitive-tags');
    const approve = screen.getByRole('button', { name: 'Approve & index' });
    expect(approve).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Utility vocabulary stays unindexed');
    expect(screen.getByRole('button', { name: 'Reviewed, keep hidden' })).toBeEnabled();
    fireEvent.click(approve);
    expect(decide).not.toHaveBeenCalled();
  });
  it('uses the current article role rather than stale utility metadata', () => {
    mocks.context.mockReturnValue({
      data: { record: { publication_role: 'article' } },
      isLoading: false,
      isError: false,
    });
    renderTask('sensitive-tags', { meta: { publication_role: 'utility' } });
    expect(screen.getByRole('button', { name: 'Approve & index' })).toBeEnabled();
    expect(screen.queryByText(/Utility vocabulary stays unindexed/)).not.toBeInTheDocument();
  });
  it('binds event confirmation to the current record version and allows an empty note', () => {
    mocks.context.mockReturnValue({
      data: { record: { updated_at: '2026-12-15T16:00:00Z' } },
      isError: false,
      isFetching: false,
    });
    const decide = renderTask('event-quality', { meta: { issue_code: 'LIVENESS_STALE' } });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm event is current' }));
    expect(decide).toHaveBeenCalledWith(
      expect.objectContaining({
        notes: '',
        payload: expect.objectContaining({ expected_updated_at: '2026-12-15T16:00:00Z' }),
      }),
    );
  });
  it('accepts no decision while the record of this case is still loading', () => {
    mocks.context.mockReturnValue({
      data: { record: { updated_at: '2026-12-15T16:00:00Z' } },
      isError: false,
      isFetching: true,
    });
    const decide = renderTask('event-quality', { meta: { issue_code: 'DESCRIPTION_SHORT' } });
    const buttons = screen
      .getAllByRole('button')
      .filter((b) => /approve|confirm|reject|accept|dismiss|not a problem/i.test(b.textContent!));
    expect(buttons.length).toBeGreaterThan(0);
    for (const button of buttons) {
      expect(button).toBeDisabled();
      fireEvent.click(button);
    }
    expect(decide).not.toHaveBeenCalled();
  });
  it('names the record version the reviewer saw', () => {
    mocks.context.mockReturnValue({
      data: { record: { updated_at: '2026-12-15T16:00:00Z' } },
      isError: false,
      isFetching: false,
    });
    const decide = renderTask('event-quality', {
      entity_table: 'event',
      entity_id: 'event-1',
      meta: { issue_code: 'LIVENESS_STALE' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm event is current' }));
    expect(decide).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({
          record_version: { table: 'events', id: 'event-1', updated_at: '2026-12-15T16:00:00Z' },
        }),
      }),
    );
  });
  it('requires a loaded event version before confirmation', () => {
    const decide = renderTask('event-quality', { meta: { issue_code: 'LIVENESS_STALE' } });
    expect(screen.getByRole('button', { name: 'Confirm event is current' })).toBeDisabled();
    expect(decide).not.toHaveBeenCalled();
  });
  it('blocks protected tag approval and requires explicit confirmation for individual dismissal', () => {
    mocks.context.mockReturnValue({
      data: { record: { name: 'Fixture venue', updated_at: '2026-12-28T12:00:00Z' } },
      isLoading: false,
      isError: false,
      isFetching: false,
    });
    const decide = renderTask('tags', {
      risk_flags: { protected_venue_tag: true, requires_confirm: true, confirm_rejection: true },
      meta: { tag_id: 'fixture' },
    });
    const approve = screen.getByRole('button', { name: 'Approval on hold' });
    expect(approve).toBeDisabled();
    fireEvent.click(approve);
    expect(decide).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss unsupported suggestion' }));
    expect(decide).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'reject', confirm: true }),
    );
  });
  it('withholds merge approval until both live tag records are loaded', () => {
    mocks.context.mockReturnValue({
      data: { record: { name: 'Canonical tag' } },
      isLoading: false,
      isError: false,
    });
    const decide = renderTask('tag-merges', {
      meta: { canonical_name: 'Canonical tag', duplicate_name: 'Duplicate tag' },
    });
    const approve = screen.getByRole('button', { name: 'Merge tags' });
    expect(approve).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent('Load both sides');
    fireEvent.click(approve);
    expect(decide).not.toHaveBeenCalled();
  });
  it.each([...SPECIAL_REVIEW_SOURCES])(
    '%s renders evidence and locks decisions while saving',
    (queue_type) => {
      const reviewItem = { ...base, queue_type };
      const onDecision = vi.fn();
      const onSkip = vi.fn();
      render(
        <ReviewTaskDetail
          item={reviewItem}
          busy
          decisionPending
          onDecision={onDecision}
          onSkip={onSkip}
          onBack={vi.fn()}
        />,
      );
      const contract = reviewContract(reviewItem);
      expect(screen.getByRole('button', { name: 'Skip' })).toBeDisabled();
      expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
      if (!contract.rejectDisabled)
        expect(screen.getByRole('button', { name: contract.reject })).toBeDisabled();
      expect(onDecision).not.toHaveBeenCalled();
      expect(onSkip).not.toHaveBeenCalled();
    },
  );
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
  const machineClaim = (field_name: string, verified_value: string) => ({
    field_name,
    verified_value,
    verification_status: 'pending',
    verified_source_url: 'https://en.wikipedia.org/wiki/Example',
    verified_language: 'en',
    reviewed_by: 'machine:personality-source-verify',
  });
  it.each([120, 240])(
    'allows human publication review after valid %i-character summary loads',
    (length) => {
      const record = {
        description: '😀'.repeat(length),
        lgbti_details: 'x'.repeat(80),
        lgbti_connection: 'ally',
      };
      mocks.context.mockReturnValue({
        data: {
          record,
          claims: Object.entries(record).map(([field, value]) => machineClaim(field, value)),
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
  it('shows the grounded quote and link per field, and withholds publish while a field has no source', () => {
    const record = {
      description: 'x'.repeat(130),
      lgbti_details: 'y'.repeat(90),
      lgbti_connection: 'activist',
      enrichment_status: {
        personality_source_verify: {
          fields: {
            lgbti_details: { value: 'y'.repeat(90), quotes: ['is a gay rights activist'] },
          },
        },
      },
    };
    mocks.context.mockReturnValue({
      data: {
        record,
        claims: [
          machineClaim('description', record.description),
          machineClaim('lgbti_details', record.lgbti_details),
        ],
      },
      isFetching: false,
    });
    renderTask('personality-publication');
    expect(screen.getByText(/is a gay rights activist/)).toBeVisible();
    expect(
      screen.getAllByRole('link', { name: 'https://en.wikipedia.org/wiki/Example' }),
    ).toHaveLength(2);
    expect(screen.getByText('No source')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Publish personality' })).toBeDisabled();
  });
  it('does not count a machine claim for a value the admin has since changed', () => {
    const record = {
      description: 'x'.repeat(130),
      lgbti_details: 'y'.repeat(90),
      lgbti_connection: 'ally',
    };
    mocks.context.mockReturnValue({
      data: {
        record,
        claims: [
          machineClaim('description', 'an older summary'),
          machineClaim('lgbti_details', record.lgbti_details),
          machineClaim('lgbti_connection', 'ally'),
        ],
      },
      isFetching: false,
    });
    renderTask('personality-publication');
    expect(screen.getByRole('button', { name: 'Publish personality' })).toBeDisabled();
  });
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
    expect(screen.queryByRole('button', { name: 'Link selected venue' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Dismiss finding' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Link verified venue' }));
    expect(decide).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ venue_id: 'venue', expected_updated_at: 'timestamp' }),
      }),
    );
  });
  it('takes a cruise over only once every port has a city, with the chosen target', () => {
    cruiseRow.current = {
      id: 'sub-1',
      status: 'pending',
      submitted_at: '2026-12-12T00:00:00Z',
      promoted_to_id: null,
      data: {
        title: 'Atlantis Caribbean',
        start_date: '2027-02-01',
        end_date: '2027-02-08',
        cruise: {
          ports: [
            { is_sea_day: false, city_id: 'miami', city_name: 'Miami' },
            { is_sea_day: false, city_id: null, city_name: 'Roatán' },
          ],
        },
      },
    };
    const decide = renderTask('submissions', { id: 'sub-1', content_type: 'cruise' });
    expect(screen.getByRole('button', { name: 'Take over cruise' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Resolve cruise ports' }));
    fireEvent.click(screen.getByRole('button', { name: 'Take over cruise' }));
    expect(decide).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'approve',
        payload: expect.objectContaining({
          cruise_event_id: 'existing-event',
          cruise_data: expect.objectContaining({
            cruise: expect.objectContaining({
              ports: [
                expect.objectContaining({ city_id: 'miami' }),
                expect.objectContaining({ city_id: 'roatan', country_name: 'Honduras' }),
              ],
            }),
          }),
        }),
      }),
    );
    cruiseRow.current = null;
  });
  it("an operator's change request goes to its own event without the reviewer picking it", () => {
    cruiseRow.current = {
      id: 'sub-2',
      status: 'pending',
      submitted_at: '2026-12-16T00:00:00Z',
      promoted_to_id: null,
      data: {
        title: 'Atlantis Caribbean 2027',
        change_request: true,
        target_event_id: 'operator-event',
        cruise: { ports: [{ is_sea_day: false, city_id: 'miami', city_name: 'Miami' }] },
      },
    };
    const decide = renderTask('submissions', { id: 'sub-2', content_type: 'cruise' });
    fireEvent.click(screen.getByRole('button', { name: 'Take over cruise' }));
    expect(decide).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ cruise_event_id: 'operator-event' }),
      }),
    );
    cruiseRow.current = null;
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
  it('requires explicit source evidence before publishing a sensitive ownership claim', () => {
    const decide = renderTask('brand-ownership', { meta: { suggested_tags: ['queer_owned'] } });
    const approve = screen.getByRole('button', { name: 'Verify & publish' });
    expect(approve).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Queer Owned supporting evidence'), {
      target: { value: 'The brand identifies itself as queer owned.' },
    });
    fireEvent.change(screen.getByLabelText('Queer Owned source URL'), {
      target: { value: 'javascript:alert(1)' },
    });
    expect(approve).toBeDisabled();
    fireEvent.click(approve);
    expect(decide).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Queer Owned source URL'), {
      target: { value: ' https://brand.example/about ' },
    });
    expect(approve).toBeEnabled();
    fireEvent.click(approve);
    expect(decide).toHaveBeenCalledWith(
      expect.objectContaining({
        confirm: true,
        notes:
          'queer_owned: https://brand.example/about\nThe brand identifies itself as queer owned.',
        payload: expect.objectContaining({ tags: ['queer_owned'] }),
      }),
    );
  });
  it('requires evidence for every selected claim and submits only evidenced selected claims', () => {
    const decide = renderTask('brand-ownership', {
      meta: { suggested_tags: ['queer_owned', 'women_owned'] },
    });
    const approve = screen.getByRole('button', { name: 'Verify & publish' });
    fireEvent.change(screen.getByLabelText('Queer Owned source URL'), {
      target: { value: 'https://brand.example/about' },
    });
    fireEvent.change(screen.getByLabelText('Queer Owned supporting evidence'), {
      target: { value: 'The brand publicly identifies as queer owned.' },
    });
    expect(approve).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Women owned' }));
    expect(approve).toBeEnabled();
    fireEvent.click(approve);
    expect(decide).toHaveBeenCalledWith(
      expect.objectContaining({
        notes:
          'queer_owned: https://brand.example/about\nThe brand publicly identifies as queer owned.',
        payload: expect.objectContaining({ tags: ['queer_owned'] }),
      }),
    );
  });
  it('allows rejecting brand claims without evidence or confirmation of publication', () => {
    const decide = renderTask('brand-ownership', { meta: { suggested_tags: ['queer_owned'] } });
    fireEvent.click(screen.getByRole('button', { name: 'Reject claims' }));
    expect(decide).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'reject', notes: '', confirm: false }),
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
  it('accepts an event quality exception without a typed note', () => {
    const decide = renderTask('event-quality', { meta: { severity: 'high' } });
    fireEvent.click(screen.getByRole('button', { name: 'Accept exception' }));
    expect(decide).toHaveBeenCalled();
  });
  it('tells the reviewer what to check and edit for a repair', () => {
    renderTask('event-quality', {
      meta: {
        severity: 'high',
        issue_code: 'LIVENESS_STALE',
        evidence: { liveness_status: 'unknown', last_verified_at: null },
      },
    });
    const steps = screen.getByRole('region', { name: 'What to do' });
    expect(steps).toHaveTextContent('Nobody has confirmed that this event is still happening');
    expect(steps).toHaveTextContent('Compare date, time and location with the official source.');
  });
  it('allows an optional note when waiving a business quality finding', () => {
    const decide = renderTask('business-quality');
    fireEvent.click(screen.getByRole('button', { name: 'Waive finding' }));
    expect(decide).toHaveBeenCalledWith(expect.objectContaining({ action: 'reject', notes: '' }));
  });
});

it('blocks both terminal actions on a stale original event mapping', () => {
  const item = {
    entity_table: 'cities',
    entity_id: 'long-island',
    meta: {
      review_type: 'city_link_conflict',
      details: {
        member_type: 'event',
        member_count: 55,
        restricted: false,
        reason: 'non settlement',
        evidence: 'snapshot',
      },
    },
  } as Partial<ReviewItem>;
  mocks.context.mockReturnValue({
    data: {
      record: { name: 'Long Island' },
      cityMappingScope: {
        assessment: 'changed',
        evidence_current: false,
        original_count: 55,
        still_linked_count: 34,
      },
    },
    isLoading: false,
    isError: false,
    isFetching: false,
  });
  const decide = renderTask('general-review', item);
  const approve = screen.getByRole('button', { name: 'Resolve finding' });
  const reject = screen.getByRole('button', { name: 'Dismiss finding' });
  expect(approve).toBeDisabled();
  expect(reject).toBeDisabled();
  expect(screen.getByText(/Mapping membership or evidence changed/)).toBeVisible();
  fireEvent.click(approve);
  fireEvent.click(reject);
  expect(decide).not.toHaveBeenCalled();
});
