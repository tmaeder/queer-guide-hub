import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: string | { defaultValue?: string }) =>
      typeof o === 'string' ? o : (o?.defaultValue ?? key),
  }),
}));

const auth = { hasPasskey: true, removePasskey: vi.fn() };
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => auth }));
const toast = vi.fn();
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast }) }));

const { RemovePasskeyButton } = await import('../RemovePasskeyButton');

describe('RemovePasskeyButton', () => {
  beforeEach(() => {
    auth.hasPasskey = true;
    auth.removePasskey.mockReset();
    toast.mockReset();
  });

  it('renders nothing without a passkey', () => {
    auth.hasPasskey = false;
    const { container } = render(<RemovePasskeyButton />);
    expect(container).toBeEmptyDOMElement();
  });

  it('removes only after confirming', async () => {
    auth.removePasskey.mockResolvedValue({ error: null });
    render(<RemovePasskeyButton />);

    fireEvent.click(screen.getByRole('button', { name: 'Remove passkey' }));
    expect(auth.removePasskey).not.toHaveBeenCalled();

    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(auth.removePasskey).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Passkey removed' })),
    );
  });

  it('reports a failure', async () => {
    auth.removePasskey.mockResolvedValue({ error: new Error('nope') });
    render(<RemovePasskeyButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove passkey' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Remove' }));
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Passkey not removed', variant: 'destructive' }),
      ),
    );
  });
});
