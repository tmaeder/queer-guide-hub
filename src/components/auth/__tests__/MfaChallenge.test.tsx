import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// A plain function rather than vi.fn(): a rejected promise returned by a vi.fn
// is reported by vitest even when the caller catches it.
const calls: string[] = [];
let outcome: 'ok' | 'wrong' = 'ok';
vi.mock('@/hooks/useAccountSecurity', () => ({
  verifyTwoFactorCode: async (code: string) => {
    calls.push(code);
    if (outcome === 'wrong') throw new Error('Invalid TOTP code');
  },
}));

const { MfaChallenge } = await import('../MfaChallenge');

describe('MfaChallenge', () => {
  it('submits the 6-digit code', async () => {
    outcome = 'ok';
    render(<MfaChallenge onSignOut={vi.fn()} />);
    const input = screen.getByLabelText('Code');
    fireEvent.change(input, { target: { value: '12a3456' } });
    expect(input).toHaveValue('123456');
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    await waitFor(() => expect(calls.at(-1)).toBe('123456'));
  });

  it('shows an error and clears the field on a wrong code', async () => {
    outcome = 'wrong';
    render(<MfaChallenge onSignOut={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Code'), { target: { value: '000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/did not work/i);
    expect(screen.getByLabelText('Code')).toHaveValue('');
  });

  it('can sign out instead', () => {
    const onSignOut = vi.fn();
    render(<MfaChallenge onSignOut={onSignOut} />);
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(onSignOut).toHaveBeenCalled();
  });
});
