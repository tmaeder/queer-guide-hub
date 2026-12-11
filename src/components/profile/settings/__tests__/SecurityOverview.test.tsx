import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: string | Record<string, unknown>) =>
      typeof o === 'string' ? o : typeof o?.defaultValue === 'string' ? o.defaultValue : key,
  }),
}));

const { SecurityOverview } = await import('../SecurityOverview');

describe('SecurityOverview (Staying safe)', () => {
  it('holds the three safety switches and nothing else', () => {
    render(<SecurityOverview privacy={{}} onPrivacyChange={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Staying safe' })).toBeInTheDocument();
    expect(screen.getAllByRole('switch')).toHaveLength(3);
    // Sign-in state and Sign out everywhere else live in their own cards now.
    expect(screen.queryByText('Passkey')).toBeNull();
    expect(screen.queryByRole('button', { name: /sign out everywhere else/i })).toBeNull();
  });

  it('toggles discreet notifications, the quick exit button and sign-in alerts', () => {
    const onPrivacyChange = vi.fn();
    render(
      <SecurityOverview
        privacy={{ discreet_notifications: true }}
        onPrivacyChange={onPrivacyChange}
      />,
    );
    expect(screen.getByRole('switch', { name: /discreet notifications/i })).toBeChecked();
    fireEvent.click(screen.getByRole('switch', { name: /quick exit button/i }));
    expect(onPrivacyChange).toHaveBeenCalledWith('quick_exit', true);
    // Sign-in alerts are on unless turned off.
    const alerts = screen.getByRole('switch', { name: /new sign-ins/i });
    expect(alerts).toBeChecked();
    fireEvent.click(alerts);
    expect(onPrivacyChange).toHaveBeenCalledWith('login_alerts', false);
  });
});
