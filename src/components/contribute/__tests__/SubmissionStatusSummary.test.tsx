/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import type { UserSubmission } from '@/hooks/useUserSubmissions';

const state = vi.hoisted(() => ({
  user: { id: 'u1' } as null | { id: string },
  data: [] as Partial<UserSubmission>[],
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: string | { defaultValue?: string; count?: number }) =>
      typeof opts === 'string'
        ? opts
        : (opts?.defaultValue ?? key).replace('{{count}}', String(opts?.count)),
  }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: state.user }) }));
vi.mock('@/hooks/useUserSubmissions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/useUserSubmissions')>()),
  useUserSubmissions: () => ({ data: state.data }),
}));

import { SubmissionStatusSummary } from '../SubmissionStatusSummary';
import { summarizeSubmissions } from '@/hooks/useUserSubmissions';

const sub = (status: string, promoted = false) => ({ status, promoted }) as UserSubmission;

describe('summarizeSubmissions', () => {
  it('buckets review states; published counts as accepted', () => {
    expect(
      summarizeSubmissions([
        sub('pending'),
        sub('needs_info'),
        sub('approved'),
        sub('pending', true),
        sub('rejected'),
        sub('duplicate'),
      ]),
    ).toEqual({ inReview: 2, accepted: 2, declined: 2 });
  });
});

describe('SubmissionStatusSummary', () => {
  it('links the counts to the profile list', () => {
    state.user = { id: 'u1' };
    state.data = [sub('pending'), sub('approved'), sub('approved')];
    render(
      <MemoryRouter>
        <SubmissionStatusSummary />
      </MemoryRouter>,
    );
    const link = screen.getByRole('link');
    expect(link).toHaveAttribute('href', '/user/u1/activity#contribution-submissions');
    expect(link.textContent).toContain('1 in review · 2 accepted');
    expect(link.textContent).not.toContain('declined');
  });

  it('renders nothing signed out or with no submissions', () => {
    state.user = null;
    const { container } = render(
      <MemoryRouter>
        <SubmissionStatusSummary />
      </MemoryRouter>,
    );
    expect(container.innerHTML).toBe('');
    state.user = { id: 'u1' };
    state.data = [];
    const again = render(
      <MemoryRouter>
        <SubmissionStatusSummary />
      </MemoryRouter>,
    );
    expect(again.container.innerHTML).toBe('');
  });
});
