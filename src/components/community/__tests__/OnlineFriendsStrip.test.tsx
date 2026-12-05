/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

const start = vi.fn(async () => 'conv-1');
const navigate = vi.fn();

vi.mock('@/hooks/useStartDirectConversation', () => ({
  useStartDirectConversation: () => ({ start, pendingId: null }),
}));
vi.mock('@/hooks/useLocalizedNavigate', () => ({ useLocalizedNavigate: () => navigate }));
vi.mock('@/components/status/StatusPicker', () => ({
  StatusPicker: ({ open }: { open: boolean }) => (open ? <div>status picker</div> : null),
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, fallback?: string, opts?: Record<string, unknown>) =>
      (fallback ?? _k).replace(/\{\{(\w+)\}\}/g, (_, name) => String(opts?.[name] ?? '')),
  }),
}));

import { OnlineFriendsStrip } from '../OnlineFriendsStrip';

const friends = Array.from({ length: 5 }, (_, i) => ({
  user_id: `f-${i}`,
  display_name: `Friend ${i}`,
  avatar_url: null,
}));

function renderStrip(ui: React.ReactElement) {
  return render(<MemoryRouter>{ui}</MemoryRouter>);
}

describe('OnlineFriendsStrip', () => {
  it('renders nothing while loading', () => {
    const { container } = renderStrip(
      <OnlineFriendsStrip friends={null} variant="list" showEmpty />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders nothing when nobody is online unless asked for the empty state', () => {
    const { container } = renderStrip(<OnlineFriendsStrip friends={[]} variant="row" />);
    expect(container).toBeEmptyDOMElement();
  });

  it('explains the opt-in and offers the own switch when empty', async () => {
    renderStrip(<OnlineFriendsStrip friends={[]} variant="list" showEmpty />);
    expect(screen.getByText(/Only friends who share their online status/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Your online status' }));
    expect(screen.getByText('status picker')).toBeInTheDocument();
  });

  it('caps the row and links the overflow to the friends page', () => {
    renderStrip(<OnlineFriendsStrip friends={friends} variant="row" max={3} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByRole('link', { name: 'Friend 0, online' })).toHaveAttribute(
      'href',
      '/user/f-0',
    );
    expect(screen.getByRole('link', { name: '2 more online' })).toHaveAttribute(
      'href',
      '/hub/friends',
    );
  });

  it('hands a row click to onSelect instead of linking', async () => {
    const onSelect = vi.fn();
    renderStrip(
      <OnlineFriendsStrip friends={friends.slice(0, 1)} variant="row" onSelect={onSelect} />,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Friend 0, online' }));
    expect(onSelect).toHaveBeenCalledWith('f-0');
  });

  it('opens a direct conversation from the list', async () => {
    renderStrip(<OnlineFriendsStrip friends={friends.slice(0, 1)} variant="list" />);
    await userEvent.click(screen.getByRole('button', { name: 'Message Friend 0' }));
    expect(start).toHaveBeenCalledWith('f-0');
    expect(navigate).toHaveBeenCalledWith('/messages?conversation=conv-1');
  });
});
