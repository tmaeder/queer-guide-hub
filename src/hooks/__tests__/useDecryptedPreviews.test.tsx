import { describe, it, expect, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { InboxItem } from '../useInboxFeed';

const decryptPreviews = vi.fn(async (_me: string, _ids: string[]) => ({ c1: 'hello' }));
const keyListeners = new Set<() => void>();
vi.mock('@/lib/e2ee/session', () => ({
  decryptPreviews: (me: string, ids: string[]) => decryptPreviews(me, ids),
  onTrustChange: (fn: () => void) => {
    keyListeners.add(fn);
    return () => keyListeners.delete(fn);
  },
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'me' } }) }));

const { useDecryptedPreviews } = await import('../useDecryptedPreviews');

const item = (over: Partial<InboxItem>): InboxItem => ({
  id: 'conv_c1',
  kind: 'chat',
  subtype: 'direct',
  title: 'Sam',
  preview: '',
  avatar_url: null,
  ts: '2026-12-07T10:00:00Z',
  unread: false,
  open_target: '',
  other_user_id: null,
  is_muted: false,
  is_pinned: false,
  is_archived: false,
  unread_count: 0,
  last_sender_is_me: false,
  last_message_subtype: 'text',
  ...over,
});

const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);

describe('useDecryptedPreviews', () => {
  it('fills blank text previews and leaves everything else alone', async () => {
    const items = [
      item({}),
      item({ id: 'conv_c2', preview: 'plain text' }),
      item({ id: 'conv_c3', last_message_subtype: 'image' }),
      item({ id: 'conv_c4', last_sender_is_me: null }),
      item({ id: 'mail_1', kind: 'mail' }),
    ];
    const { result } = renderHook(() => useDecryptedPreviews(items), { wrapper });
    await waitFor(() => expect(result.current[0].preview).toBe('hello'));
    expect(decryptPreviews).toHaveBeenCalledWith('me', ['c1']);
    expect(result.current.slice(1)).toEqual(items.slice(1));
  });

  it('re-decrypts when a key arrives after the first attempt', async () => {
    decryptPreviews.mockResolvedValueOnce({} as { c1: string });
    const items = [item({ id: 'conv_c9', ts: '2026-12-08T10:00:00Z' })];
    decryptPreviews.mockResolvedValue({ c9: 'unlocked' } as never);
    const { result } = renderHook(() => useDecryptedPreviews(items), { wrapper });
    await waitFor(() => expect(decryptPreviews).toHaveBeenCalledWith('me', ['c9']));
    expect(result.current[0].preview).toBe('');
    act(() => keyListeners.forEach((fn) => fn()));
    await waitFor(() => expect(result.current[0].preview).toBe('unlocked'));
  });
});
