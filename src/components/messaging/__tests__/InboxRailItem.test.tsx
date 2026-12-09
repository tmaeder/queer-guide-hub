/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { InboxItem } from '@/hooks/useInboxFeed';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, defaultOrVars?: string | Record<string, unknown>) => {
      if (typeof defaultOrVars === 'string') return defaultOrVars;
      if (defaultOrVars && typeof defaultOrVars === 'object' && 'defaultValue' in defaultOrVars) {
        return defaultOrVars.defaultValue as string;
      }
      return key;
    },
  }),
}));

import { InboxRailItem } from '../InboxRailItem';
import { railTime } from '@/lib/railTime';

const baseItem: InboxItem = {
  id: 'conv_1',
  kind: 'chat',
  subtype: 'direct',
  title: 'Alex',
  preview: 'hey!',
  avatar_url: null,
  ts: '2026-07-01T00:00:00Z',
  unread: false,
  open_target: '/messages?conversation=1',
  other_user_id: 'u2',
  is_muted: false,
  is_pinned: false,
  is_archived: false,
  unread_count: 0,
  last_sender_is_me: false,
  last_message_subtype: 'text',
};

describe('InboxRailItem — match indicator', () => {
  it('does not show a Match tag for a regular chat', () => {
    render(<InboxRailItem item={baseItem} active={false} onSelect={() => {}} />);
    expect(screen.queryByText('Match')).toBeNull();
  });

  it('shows a Match tag for a match-subtype chat', () => {
    render(
      <InboxRailItem item={{ ...baseItem, subtype: 'match' }} active={false} onSelect={() => {}} />,
    );
    expect(screen.getByText('Match')).toBeTruthy();
  });
});

describe('railTime', () => {
  const now = new Date(2026, 11, 9, 15, 0);
  const fmt = (o: Intl.DateTimeFormatOptions, d: Date) =>
    new Intl.DateTimeFormat('en', o).format(d);

  it('shows the time for today', () => {
    const d = new Date(2026, 11, 9, 8, 5);
    expect(railTime(d, now, 'en')).toBe(fmt({ hour: 'numeric', minute: '2-digit' }, d));
  });

  it('shows the weekday within the last week', () => {
    const d = new Date(2026, 11, 3, 23, 0);
    expect(railTime(d, now, 'en')).toBe(fmt({ weekday: 'short' }, d));
  });

  it('shows month and day earlier this year', () => {
    const d = new Date(2026, 11, 2, 12, 0);
    expect(railTime(d, now, 'en')).toBe('Dec 2');
  });

  it('adds the year for older items', () => {
    expect(railTime(new Date(2025, 0, 5), now, 'en')).toBe('Jan 5, 2025');
  });
});
