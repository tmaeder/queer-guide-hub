import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';

const e2ee = vi.hoisted(() => ({
  encrypted: false,
  canEncrypt: true,
  pins: {} as Record<string, { changed?: boolean; verified?: boolean }>,
}));
vi.mock('@/lib/e2ee/session', () => ({
  isEncrypted: async () => e2ee.encrypted,
  canEncrypt: async () => e2ee.canEncrypt,
  getPins: () => e2ee.pins,
  onTrustChange: () => () => undefined,
  acknowledgeChange: vi.fn(),
  setVerified: vi.fn(),
  deviceKeys: async () => new Map(),
}));

const { EncryptionStatus } = await import('../EncryptionStatus');

const props = { me: 'me', conversationId: 'c1', others: [{ userId: 'u2', name: 'Alex' }] };

beforeEach(() => {
  e2ee.encrypted = false;
  e2ee.canEncrypt = true;
  e2ee.pins = {};
});

// A missing icon used to be the only sign a chat was not encrypted, which looks
// the same as "still loading" and the same as a feature that is not there.
describe('EncryptionStatus', () => {
  it('says plainly when a chat is not end-to-end encrypted', async () => {
    render(<EncryptionStatus {...props} />);
    fireEvent.click(await screen.findByRole('button', { name: /not end-to-end encrypted/i }));
    expect(await screen.findByText(/Queer Guide can read messages sent here/i)).toBeInTheDocument();
  });

  it('names the private-browsing case when this browser cannot hold a key', async () => {
    e2ee.canEncrypt = false;
    render(<EncryptionStatus {...props} />);
    fireEvent.click(await screen.findByRole('button', { name: /not end-to-end encrypted/i }));
    expect(await screen.findByText(/cannot store a message key/i)).toBeInTheDocument();
  });

  it('shows the lock for an encrypted chat', async () => {
    e2ee.encrypted = true;
    render(<EncryptionStatus {...props} />);
    expect(
      await screen.findByRole('button', { name: /^end-to-end encrypted/i }),
    ).toBeInTheDocument();
  });

  // The banner was absolutely positioned under the header and covered the
  // first messages (the header is a stacking context, so the message list
  // painted over it). It now renders into a slot in the chat's normal flow.
  it('renders the new-device banner into the slot, not over the header', async () => {
    e2ee.encrypted = true;
    e2ee.pins = { me: { changed: true } };
    const slot = document.createElement('div');
    document.body.appendChild(slot);
    const { container } = render(<EncryptionStatus {...props} bannerContainer={slot} />);
    const banner = await screen.findByRole('status');
    expect(banner).toHaveTextContent(/new device added to your account/i);
    expect(slot).toContainElement(banner);
    expect(container).not.toContainElement(banner);
    expect(banner.className).not.toMatch(/\babsolute\b/);
    slot.remove();
  });

  // The banner hides itself after a few seconds. Hiding must not acknowledge
  // the change: the header shield keeps its alert state.
  it('hides the banner after a few seconds without acknowledging the change', async () => {
    e2ee.encrypted = true;
    e2ee.pins = { u2: { changed: true } };
    const session = await import('@/lib/e2ee/session');
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<EncryptionStatus {...props} />);
    try {
      expect(await screen.findByRole('status')).toHaveTextContent(/security code changed/);
      // The banner can be in the DOM before React has run the effect that starts
      // its timer; advancing the clock then skips a timer that is not set yet.
      await act(async () => {});
      act(() => vi.advanceTimersByTime(6100));
    } finally {
      vi.useRealTimers();
    }
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(session.acknowledgeChange).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: /^end-to-end encrypted/i })).toBeInTheDocument();
  });

  it('stays open while the pointer is on it', async () => {
    e2ee.encrypted = true;
    e2ee.pins = { u2: { changed: true } };
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(<EncryptionStatus {...props} />);
    try {
      fireEvent.mouseEnter(await screen.findByRole('status'));
      act(() => vi.advanceTimersByTime(10_000));
    } finally {
      vi.useRealTimers();
    }
    expect(screen.getByRole('status')).toBeInTheDocument();
  });
});
