import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const revoke = vi.fn(async () => undefined);
const removeAllOthers = vi.fn(async () => 1);
vi.mock('@/hooks/useMessageDevices', () => ({
  useMessageDevices: () => ({
    list: {
      isLoading: false,
      data: [
        {
          id: 'd1',
          createdAt: '2026-12-01T00:00:00Z',
          keyId: 'AAAA BBBB CCCC DDDD',
          thisDevice: true,
        },
        {
          id: 'd2',
          createdAt: '2026-06-01T00:00:00Z',
          keyId: '1111 2222 3333 4444',
          thisDevice: false,
        },
      ],
    },
    revoke: { isPending: false, mutateAsync: revoke },
    removeAllOthers: { isPending: false, mutateAsync: removeAllOthers },
  }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

const { MessageDevicesSettings } = await import('../MessageDevicesSettings');

describe('MessageDevicesSettings', () => {
  it('marks this browser and offers Remove only for the others', () => {
    render(<MessageDevicesSettings />);
    expect(screen.getByText('This browser')).toBeInTheDocument();
    expect(screen.getByText(/AAAA BBBB CCCC DDDD/)).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^remove device/i })).toHaveLength(1);
  });

  it('removes another device only after confirming', async () => {
    render(<MessageDevicesSettings />);
    fireEvent.click(screen.getByRole('button', { name: /^remove device/i }));
    expect(revoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: /^remove$/i }));
    await waitFor(() => expect(revoke).toHaveBeenCalledWith('d2'));
  });

  it('signs out everywhere else after confirming', async () => {
    render(<MessageDevicesSettings />);
    fireEvent.click(screen.getByRole('button', { name: /sign out everywhere else/i }));
    const buttons = screen.getAllByRole('button', { name: /sign out everywhere else/i });
    fireEvent.click(buttons[buttons.length - 1]);
    await waitFor(() => expect(removeAllOthers).toHaveBeenCalled());
  });
});
