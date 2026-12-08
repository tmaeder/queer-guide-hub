import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const e2ee = vi.hoisted(() => ({
  encrypted: false,
  canEncrypt: true,
}));
vi.mock('@/lib/e2ee/session', () => ({
  isEncrypted: async () => e2ee.encrypted,
  canEncrypt: async () => e2ee.canEncrypt,
  getPins: () => ({}),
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
});
