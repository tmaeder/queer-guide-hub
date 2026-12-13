/**
 * @vitest-environment jsdom
 *
 * Festival + one of its parts in the dedup queue ("Folsom Europe" ⇄ a party
 * inside its week). Approve used to mean merge, which deletes the party's own
 * date; "part of" was a box below the merge fields. The choice is now asked
 * first and pre-selected from the dates.
 */
import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('@/hooks/useTriageDetail', () => ({
  useEntityData: () => ({ data: null, isLoading: false }),
  useStagingData: () => ({ data: null }),
  useUpdateStagingReviewFields: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock('@/hooks/useTriageSourceCapabilities', () => ({
  useTriageSourceCapabilities: () => ({
    byQueue: {},
    loading: false,
    externalConsoleFor: () => undefined,
    externalConsoleNoteFor: () => undefined,
  }),
}));
vi.mock('@/components/admin/audit/PipelineInspector', () => ({ PipelineInspector: () => null }));
vi.mock('../DedupFieldMerge', () => ({
  DedupFieldMerge: () => <div data-testid="field-merge" />,
}));
vi.mock('../ActionBar', () => ({
  ActionBar: ({ guidance }: { guidance?: { approveLabel: string; rejectLabel: string } }) => (
    <div>
      <button type="button">{guidance?.approveLabel}</button>
      <button type="button">{guidance?.rejectLabel}</button>
    </div>
  ),
}));

import { TriageDetailPanel } from '../TriageDetailPanel';

const item = {
  id: 'pair',
  queue_type: 'dedup-review',
  content_type: 'event',
  title: 'Folsom Europe ⇄ Adam party',
  confidence_score: 0.84,
  created_at: '2026-12-01T00:00:00Z',
  has_diff: false,
  meta: {
    keep_id: 'festival',
    keep: {
      id: 'festival',
      title: 'Folsom Europe',
      start_date: '2025-08-25T00:00:00+00:00',
      end_date: '2025-08-31T23:59:00+00:00',
    },
    drop: {
      id: 'party',
      title: 'Adam Offizielle Eröffnungsparty',
      start_date: '2025-08-28T00:00:00+00:00',
      end_date: '2025-08-28T23:59:00+00:00',
    },
  },
  risk_flags: {},
} as never;

function Harness() {
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  return (
    <MemoryRouter>
      <TriageDetailPanel
        item={item}
        answers={answers}
        onAnswersChange={(patch) => setAnswers((a) => ({ ...a, ...patch }))}
        onAction={vi.fn()}
        isActionLoading={false}
      />
    </MemoryRouter>
  );
}

describe('event pair: festival + part', () => {
  it('pre-selects "part of a festival" and approve links instead of merging', () => {
    render(<Harness />);
    expect(screen.getByRole('radio', { name: /^Part of a festival\s*· suggested/ })).toBeChecked();
    expect(screen.getByRole('group', { name: 'What is this pair?' })).toHaveTextContent(
      /becomes part of “Folsom Europe” \(25 Aug – 31 Aug\)/,
    );
    expect(screen.getByRole('button', { name: 'Link to festival' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Keep both separate' })).toBeInTheDocument();
    expect(screen.queryByTestId('field-merge')).toBeNull();
  });

  it('"same event" brings back the merge fields and the merge label', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('radio', { name: /Same event/ }));
    expect(screen.getByTestId('field-merge')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve merge' })).toBeInTheDocument();
  });

  it('can reverse the direction', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Swap' }));
    expect(screen.getByRole('group', { name: 'What is this pair?' })).toHaveTextContent(
      /becomes part of “Adam Offizielle Eröffnungsparty”/,
    );
  });
});
