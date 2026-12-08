import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const signOutOne = vi.fn(async () => undefined);
const signOutOthers = vi.fn(async () => undefined);
vi.mock('@/hooks/useAccountSecurity', () => ({
  useSignedInSessions: () => ({
    list: {
      isLoading: false,
      isError: false,
      data: [
        {
          id: 's1',
          device: 'Firefox on Mac',
          signed_in_at: '2026-12-01T00:00:00Z',
          last_active: '2026-12-07',
          is_current: true,
        },
        {
          id: 's2',
          device: 'Chrome on Android',
          signed_in_at: '2026-11-01T00:00:00Z',
          last_active: '2026-11-20',
          is_current: false,
        },
      ],
    },
    signOutOne: { isPending: false, variables: undefined, mutateAsync: signOutOne },
    signOutOthers: { isPending: false, mutateAsync: signOutOthers },
  }),
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

const { SignedInSessions } = await import('../SignedInSessions');

describe('SignedInSessions', () => {
  it('marks this device and offers Sign out only for the others', () => {
    render(<SignedInSessions />);
    expect(screen.getByText('This device')).toBeInTheDocument();
    expect(screen.getByText('Chrome on Android')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^sign out$/i })).toHaveLength(1);
  });

  it('never renders an IP address', () => {
    const { container } = render(<SignedInSessions />);
    expect(container.textContent).not.toMatch(/\b\d{1,3}(\.\d{1,3}){3}\b/);
  });

  it('signs out one session and everywhere else', async () => {
    render(<SignedInSessions />);
    fireEvent.click(screen.getByRole('button', { name: /^sign out$/i }));
    await waitFor(() => expect(signOutOne).toHaveBeenCalledWith('s2'));
    fireEvent.click(screen.getByRole('button', { name: /sign out everywhere else/i }));
    await waitFor(() => expect(signOutOthers).toHaveBeenCalled());
  });
});
