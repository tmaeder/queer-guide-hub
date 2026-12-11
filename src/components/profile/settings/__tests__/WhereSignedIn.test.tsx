import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: string | Record<string, unknown>) =>
      typeof o === 'string'
        ? o
        : typeof o?.defaultValue === 'string'
          ? o.defaultValue.replace(/{{(\w+)}}/g, (_m, n: string) => String(o[n]))
          : key,
  }),
}));

const signOutOthers = vi.fn(async () => ({ devices: 2 }));
vi.mock('@/hooks/useAccountSecurity', () => ({
  useSignedInSessions: () => ({
    list: {
      data: [
        { id: 's1', is_current: true },
        { id: 's2', is_current: false },
      ],
    },
  }),
  useSignOutEverywhereElse: () => ({ isPending: false, mutateAsync: signOutOthers }),
}));
vi.mock('@/hooks/useMessageDevices', () => ({
  useMessageDevices: () => ({
    list: {
      data: [
        { id: 'd1', thisDevice: true },
        { id: 'd2', thisDevice: false },
        { id: 'd3', thisDevice: false },
      ],
    },
  }),
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('../SignedInSessions', () => ({ SignedInSessions: () => <div>Sign-ins list</div> }));
vi.mock('../MessageDevicesSettings', () => ({
  MessageDevicesSettings: () => <div>Devices list</div>,
}));

const { WhereSignedIn } = await import('../WhereSignedIn');

describe('WhereSignedIn', () => {
  it('counts the other sign-ins and browsers, and holds both lists', () => {
    render(<WhereSignedIn />);
    expect(screen.getByText(/1 other sign-in\(s\), 2 other browser\(s\)/)).toBeInTheDocument();
    expect(screen.getByText('Sign-ins list')).toBeInTheDocument();
    expect(screen.getByText('Devices list')).toBeInTheDocument();
  });

  it('has exactly one Sign out everywhere else, which ends sessions AND keys', async () => {
    render(<WhereSignedIn />);
    const buttons = screen.getAllByRole('button', { name: /sign out everywhere else/i });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);
    const confirm = screen.getAllByRole('button', { name: /sign out everywhere else/i });
    fireEvent.click(confirm[confirm.length - 1]);
    await waitFor(() => expect(signOutOthers).toHaveBeenCalledTimes(1));
  });
});
