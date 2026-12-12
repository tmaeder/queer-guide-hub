/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, opts?: string | Record<string, unknown>) => {
      if (typeof opts === 'string') return opts;
      if (opts && typeof opts === 'object' && 'defaultValue' in opts) {
        return String(opts.defaultValue).replace('{{name}}', String(opts.name ?? ''));
      }
      return key;
    },
  }),
}));
vi.mock('@/components/profile/AvatarDecor', () => ({
  AvatarDecor: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/components/moderation/ReportContentDialog', () => ({
  ReportContentDialog: () => null,
}));

import { visibleOnly, type Message } from '@/hooks/useMessaging';
import { MessageItem } from '../MessageItem';

const msg = (over: Partial<Message> = {}): Message => ({
  id: 'm1',
  conversation_id: 'c1',
  sender_id: 'me',
  content: 'hello',
  message_type: 'text',
  created_at: '2026-12-01T10:00:00Z',
  updated_at: '2026-12-01T10:00:00Z',
  edited_at: null,
  deleted_at: null,
  reply_to_id: null,
  attachments: null,
  metadata: null,
  ...over,
});

describe('visibleOnly', () => {
  const rows = [
    msg({ id: 'a', created_at: '2026-12-01T09:00:00Z' }),
    msg({ id: 'b', created_at: '2026-12-01T10:00:00+00:00' }),
    msg({ id: 'c', created_at: '2026-12-01T11:00:00Z' }),
  ];

  it('keeps everything when nothing was deleted', () => {
    expect(visibleOnly(rows, { clearedAt: null, hidden: new Set() })).toHaveLength(3);
  });

  it('drops messages at or before the cleared watermark', () => {
    const out = visibleOnly(rows, { clearedAt: '2026-12-01T10:00:00Z', hidden: new Set() });
    expect(out.map((m) => m.id)).toEqual(['c']);
  });

  it('drops messages hidden one by one', () => {
    const out = visibleOnly(rows, { clearedAt: null, hidden: new Set(['b']) });
    expect(out.map((m) => m.id)).toEqual(['a', 'c']);
  });
});

function renderItem(isOwn: boolean, message = msg({ sender_id: isOwn ? 'me' : 'them' })) {
  const onDelete = vi.fn();
  const onDeleteForMe = vi.fn();
  render(
    <MessageItem
      message={message}
      isOwn={isOwn}
      currentUserId="me"
      onReaction={vi.fn()}
      onReply={vi.fn()}
      onEdit={vi.fn()}
      onDelete={onDelete}
      onDeleteForMe={onDeleteForMe}
      onScrollToMessage={vi.fn()}
    />,
  );
  return { onDelete, onDeleteForMe };
}

async function openMenu(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'More' }));
}

describe('MessageItem delete menu', () => {
  it('offers both delete options on an own message', async () => {
    const user = userEvent.setup();
    renderItem(true);
    await openMenu(user);
    expect(screen.getByRole('menuitem', { name: /Delete for me/ })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /Delete for everyone/ })).toBeTruthy();
  });

  it("offers only 'Delete for me' on someone else's message", async () => {
    const user = userEvent.setup();
    renderItem(false);
    await openMenu(user);
    expect(screen.getByRole('menuitem', { name: /Delete for me/ })).toBeTruthy();
    expect(screen.queryByRole('menuitem', { name: /Delete for everyone/ })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: /Edit/ })).toBeNull();
  });

  it('asks before deleting for everyone, then calls onDelete', async () => {
    const user = userEvent.setup();
    const { onDelete, onDeleteForMe } = renderItem(true);
    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: /Delete for everyone/ }));
    expect(onDelete).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Delete for everyone' }));
    expect(onDelete).toHaveBeenCalledWith('m1');
    expect(onDeleteForMe).not.toHaveBeenCalled();
  });

  it('deletes for me after confirming', async () => {
    const user = userEvent.setup();
    const { onDelete, onDeleteForMe } = renderItem(false);
    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: /Delete for me/ }));
    await user.click(screen.getByRole('button', { name: 'Delete for me' }));
    expect(onDeleteForMe).toHaveBeenCalledWith(expect.objectContaining({ id: 'm1' }));
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('cancel deletes nothing', async () => {
    const user = userEvent.setup();
    const { onDelete, onDeleteForMe } = renderItem(true);
    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: /Delete for everyone/ }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onDelete).not.toHaveBeenCalled();
    expect(onDeleteForMe).not.toHaveBeenCalled();
  });

  it('shows no menu on a message still sending', () => {
    renderItem(true, msg({ id: 'temp-123', status: 'sending' }));
    expect(screen.queryByRole('button', { name: 'More' })).toBeNull();
  });
});
