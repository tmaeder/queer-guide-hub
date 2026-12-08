import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

// A plain function rather than vi.fn(): a rejected promise returned by a vi.fn
// is reported by vitest even when the caller catches it.
const calls: string[] = [];
let outcome: 'ok' | 'wrong' = 'ok';
let recoveryOutcome = 'ok';
const recoveryCalls: string[] = [];
vi.mock('@/hooks/useAccountSecurity', () => ({
  verifyTwoFactorCode: async (code: string) => {
    calls.push(code);
    if (outcome === 'wrong') throw new Error('Invalid TOTP code');
  },
  redeemRecoveryCode: async (code: string) => {
    recoveryCalls.push(code);
    return recoveryOutcome;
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

  it('takes a recovery code instead of the app code', async () => {
    recoveryOutcome = 'ok';
    render(<MfaChallenge onSignOut={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /use a recovery code/i }));
    const input = screen.getByLabelText('Recovery code');
    fireEvent.change(input, { target: { value: 'abcde-fghjk' } });
    expect(input).toHaveValue('ABCDE-FGHJK');
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    await waitFor(() => expect(recoveryCalls.at(-1)).toBe('ABCDE-FGHJK'));
  });

  it('says when recovery is rate limited', async () => {
    recoveryOutcome = 'rate_limited';
    render(<MfaChallenge onSignOut={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /use a recovery code/i }));
    fireEvent.change(screen.getByLabelText('Recovery code'), { target: { value: 'ABCDEFGHJK' } });
    fireEvent.click(screen.getByRole('button', { name: 'Verify' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/try again in an hour/i);
  });
});
