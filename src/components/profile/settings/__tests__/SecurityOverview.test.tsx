import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// The suite has no i18n instance, so defaults come back uninterpolated; this
// test reads the counts, so it interpolates.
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
  useTwoFactor: () => ({ factors: { data: [{ id: 'f', status: 'verified' }] } }),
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

const { SecurityOverview } = await import('../SecurityOverview');

describe('SecurityOverview', () => {
  it('shows each protection and counts what else can read messages', () => {
    render(<SecurityOverview privacy={{}} hasPasskey={false} onPrivacyChange={vi.fn()} />);
    expect(screen.getByText('Passkey')).toBeInTheDocument();
    expect(screen.getByText('Two-factor sign-in')).toBeInTheDocument();
    expect(screen.getByText(/1 other sign-in\(s\), 2 other browser\(s\)/)).toBeInTheDocument();
  });

  it('has exactly one Sign out everywhere else, which ends sessions AND keys', async () => {
    render(<SecurityOverview privacy={{}} hasPasskey onPrivacyChange={vi.fn()} />);
    const buttons = screen.getAllByRole('button', { name: /sign out everywhere else/i });
    expect(buttons).toHaveLength(1);
    fireEvent.click(buttons[0]);
    const confirm = screen.getAllByRole('button', { name: /sign out everywhere else/i });
    fireEvent.click(confirm[confirm.length - 1]);
    await waitFor(() => expect(signOutOthers).toHaveBeenCalledTimes(1));
  });

  it('toggles discreet notifications and the quick exit button', () => {
    const onPrivacyChange = vi.fn();
    render(
      <SecurityOverview
        privacy={{ discreet_notifications: true }}
        hasPasskey
        onPrivacyChange={onPrivacyChange}
      />,
    );
    expect(screen.getByRole('switch', { name: /discreet notifications/i })).toBeChecked();
    fireEvent.click(screen.getByRole('switch', { name: /quick exit button/i }));
    expect(onPrivacyChange).toHaveBeenCalledWith('quick_exit', true);
  });
});
