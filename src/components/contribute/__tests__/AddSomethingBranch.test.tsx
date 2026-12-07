/** @vitest-environment jsdom */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';

const auth = vi.hoisted(() => ({ user: null as null | { id: string } }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: auth.user }) }));
const navigateFn = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useLocalizedNavigate', () => ({ useLocalizedNavigate: () => navigateFn }));
vi.mock('@/pages/SubmitForm', () => ({
  default: () => <div data-testid="entity-form">Entity form</div>,
}));
vi.mock('@/components/contribute/FlyerScanBranch', () => ({
  default: ({ onBack }: { onBack: () => void }) => (
    <button type="button" onClick={onBack}>
      scan branch
    </button>
  ),
}));

import AddSomethingBranch from '../AddSomethingBranch';

describe('AddSomethingBranch auth boundary', () => {
  it('does not render an entity form for a signed-out deep link', () => {
    auth.user = null;
    render(
      <MemoryRouter>
        <AddSomethingBranch initialType="venue" onBack={vi.fn()} />
      </MemoryRouter>,
    );

    expect(screen.getByText('Sign in to contribute')).toBeTruthy();
    expect(screen.queryByTestId('entity-form')).toBeNull();
  });

  it('nests flyer scanning inside the signed-in add branch', async () => {
    auth.user = { id: 'user-1' };
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <AddSomethingBranch onBack={vi.fn()} />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('button', { name: /Add from a photo, file or link/i }));
    expect(await screen.findByText('scan branch')).toBeTruthy();
  });

  it('opens scanning directly for /submit/scan and Back leaves the branch', async () => {
    auth.user = { id: 'user-1' };
    const user = userEvent.setup();
    const onBack = vi.fn();
    render(
      <MemoryRouter>
        <AddSomethingBranch initialType="scan" onBack={onBack} />
      </MemoryRouter>,
    );

    await user.click(await screen.findByRole('button', { name: 'scan branch' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('keeps a shared link through sign-in', async () => {
    auth.user = null;
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/submit/scan?url=https%3A%2F%2Fx.com%2Fe']}>
        <AddSomethingBranch initialType="scan" onBack={vi.fn()} />
      </MemoryRouter>,
    );

    await user.click(screen.getByRole('button', { name: /Sign in or create an account/i }));
    expect(navigateFn).toHaveBeenCalledWith(
      `/auth?redirect=${encodeURIComponent('/submit/scan?url=https%3A%2F%2Fx.com%2Fe')}`,
    );
  });
});
