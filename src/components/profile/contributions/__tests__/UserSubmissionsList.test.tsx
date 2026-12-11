import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { describeRejection } from '@/lib/submissionRejectionReasons';

const submissions = [
  {
    id: 'a',
    content_type: 'event',
    status: 'rejected',
    submitted_at: '2026-12-10',
    name: 'Auto rejected',
    promoted: false,
    reviewer_notes: null,
  },
  {
    id: 'b',
    content_type: 'event',
    status: 'rejected',
    submitted_at: '2026-12-10',
    name: 'Human rejected',
    promoted: false,
    reviewer_notes: 'Already listed.',
  },
  {
    id: 'c',
    content_type: 'event',
    status: 'approved',
    submitted_at: '2026-12-10',
    name: 'Live',
    promoted: true,
    reviewer_notes: null,
  },
];

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/hooks/useUserSubmissions', () => ({
  useUserSubmissions: () => ({ data: submissions, isLoading: false }),
}));
vi.mock('@/hooks/useSubmissionRejectionReasons', () => ({
  useSubmissionRejectionReasons: () => ({
    data: {
      a: [{ code: 'E_NO_LOCATION', title: 'No location of any kind' }],
      b: [{ code: 'E_NO_LOCATION', title: 'No location of any kind' }],
      c: [{ code: 'E_NO_LOCATION', title: 'No location of any kind' }],
    },
  }),
}));

import { UserSubmissionsList } from '../UserSubmissionsList';

describe('UserSubmissionsList rejection reasons', () => {
  it('shows the failed check when no reviewer note exists', () => {
    render(<UserSubmissionsList />);
    expect(screen.getByText('Not published:')).toBeInTheDocument();
    expect(screen.getAllByText(/No location was given/)).toHaveLength(1);
  });

  it('prefers the reviewer note over the automatic check', () => {
    render(<UserSubmissionsList />);
    expect(screen.getByText('Already listed.')).toBeInTheDocument();
  });
});

describe('describeRejection', () => {
  it('maps known codes, falls back to the registry title, then to a generic line', () => {
    expect(
      describeRejection([
        { code: 'E_MISSING_START_DATE', title: 'x' },
        { code: 'E_UNKNOWN', title: 'Some registry title' },
        { code: 'E_NOTHING', title: null },
        { code: 'E_MISSING_START_DATE', title: 'x' },
      ]),
    ).toEqual([
      'No start date was given.',
      'Some registry title.',
      'It failed an automatic check.',
    ]);
  });
});
