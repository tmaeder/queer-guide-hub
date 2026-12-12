/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import type { UserStatus } from '@/hooks/useStatus';
import { resolveDuration } from '@/lib/statusDuration';

const setStatus = vi.fn();
let status: UserStatus | null = null;

vi.mock('@/hooks/useStatus', async () => {
  const actual = await vi.importActual<typeof import('@/hooks/useStatus')>('@/hooks/useStatus');
  return { ...actual, useStatus: () => ({ status, setStatus }) };
});
vi.mock('@/components/messaging/EmojiPicker', () => ({
  EmojiPicker: ({ trigger }: { trigger: React.ReactNode }) => <>{trigger}</>,
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, d?: string | { defaultValue?: string }) =>
      (typeof d === 'string' ? d : d?.defaultValue) ?? k,
  }),
}));

import { StatusPicker } from '../StatusPicker';

const base = (over: Partial<UserStatus> = {}): UserStatus =>
  ({
    emoji: null,
    text: null,
    expiresAt: null,
    tags: [],
    dndUntil: null,
    dndActive: false,
    travel: {},
    visibility: {
      global_dot: false,
      in_directory: false,
      in_groups: false,
      in_discovery: false,
      to_friends: false,
    },
    ...over,
  }) as UserStatus;

describe('StatusPicker', () => {
  beforeEach(() => {
    setStatus.mockReset().mockResolvedValue({ error: null });
    status = base();
  });

  it('hides "Clear after" until there is a status message', () => {
    render(<StatusPicker open onOpenChange={() => {}} />);
    expect(screen.queryByRole('radiogroup', { name: 'Clear status after' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Status text'), { target: { value: 'at the bar' } });
    const group = screen.getByRole('radiogroup', { name: 'Clear status after' });
    expect(group).toBeTruthy();
    expect(screen.getByRole('radio', { name: "Don't clear" }).getAttribute('aria-checked')).toBe(
      'true',
    );
  });

  it('marks the chosen expiry as checked and saves it', async () => {
    const onOpenChange = vi.fn();
    render(<StatusPicker open onOpenChange={onOpenChange} />);
    fireEvent.change(screen.getByLabelText('Status text'), { target: { value: 'coffee?' } });
    fireEvent.click(screen.getByRole('radio', { name: '1 hour' }));
    expect(screen.getByRole('radio', { name: '1 hour' }).getAttribute('aria-checked')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(setStatus).toHaveBeenCalled());
    const patch = setStatus.mock.calls[0][0];
    expect(patch.text).toBe('coffee?');
    expect(new Date(patch.expiresAt).getTime()).toBeGreaterThan(Date.now());
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('keeps a saved expiry time instead of moving it', async () => {
    const saved = new Date(Date.now() + 2 * 3600_000).toISOString();
    status = base({ text: 'out', expiresAt: saved });
    render(<StatusPicker open onOpenChange={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(setStatus).toHaveBeenCalled());
    expect(setStatus.mock.calls[0][0].expiresAt).toBe(saved);
  });

  it('availability tags are pressable toggles', () => {
    render(<StatusPicker open onOpenChange={() => {}} />);
    const chip = screen.getByRole('button', { name: 'Coffee' });
    expect(chip.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(chip);
    expect(chip.getAttribute('aria-pressed')).toBe('true');
  });

  it('travel fields only appear when travelling is on, and an empty city saves no travel', async () => {
    render(<StatusPicker open onOpenChange={() => {}} />);
    expect(screen.queryByLabelText('City')).toBeNull();
    fireEvent.click(screen.getByRole('switch', { name: /Travelling/ }));
    expect(screen.getByLabelText('City')).toBeTruthy();
    expect(screen.getByLabelText('Until (optional)')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(setStatus).toHaveBeenCalled());
    expect(setStatus.mock.calls[0][0].travel).toBeNull();
  });

  it('summarises the audience', () => {
    render(<StatusPicker open onOpenChange={() => {}} />);
    expect(screen.getByText(/Nobody yet/)).toBeTruthy();
    fireEvent.click(screen.getByRole('switch', { name: /Friends/ }));
    expect(screen.getByText('Shown in 1 place.')).toBeTruthy();
  });

  it('shows an error and stays open when saving fails', async () => {
    setStatus.mockResolvedValue({ error: 'nope' });
    const onOpenChange = vi.fn();
    render(<StatusPicker open onOpenChange={onOpenChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('only offers "Clear status" when something is saved', () => {
    const { unmount } = render(<StatusPicker open onOpenChange={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Clear status' })).toBeNull();
    unmount();
    status = base({ text: 'hi' });
    render(<StatusPicker open onOpenChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Clear status' })).toBeTruthy();
  });
});

describe('resolveDuration', () => {
  const now = new Date(2026, 11, 11, 15, 21);
  it('keeps the saved value', () => {
    expect(resolveDuration('keep', 'x', now)).toBe('x');
  });
  it('resolves relative and calendar presets', () => {
    expect(resolveDuration('1h', null, now)).toBe(new Date(2026, 11, 11, 16, 21).toISOString());
    expect(resolveDuration('day', null, now)).toBe(new Date(2026, 11, 11, 23, 59).toISOString());
    expect(resolveDuration('tomorrow', null, now)).toBe(new Date(2026, 11, 12, 8, 0).toISOString());
    expect(resolveDuration('never', 'x', now)).toBeNull();
    expect(resolveDuration('off', 'x', now)).toBeNull();
  });
});
