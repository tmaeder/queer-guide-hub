import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

vi.mock('@/lib/featureFlags', () => ({ ASSOCIATION_MEMBERSHIP_ENABLED: false }));
vi.mock('@/hooks/useAssociationMembership', () => ({
  formatChf: (c: number) => String(c),
  useBoardMemberships: () => ({ data: [], isLoading: false, error: null }),
  useDecideMembership: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

import AdminVerein from '../AdminVerein';

describe('AdminVerein', () => {
  // e2e/a11y-admin.spec.ts requires exactly one <h1> on every admin route, and
  // CI runs with the membership flag off.
  it('keeps exactly one page heading when the feature is switched off', () => {
    render(
      <MemoryRouter initialEntries={['/admin/verein']}>
        <AdminVerein />
      </MemoryRouter>,
    );
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByText(/switched off/)).toBeInTheDocument();
  });
});
