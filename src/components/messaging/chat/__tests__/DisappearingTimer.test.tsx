import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const setTtl = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useDisappearingMessages', () => ({
  useSetMessageTtl: () => ({ setTtl, saving: false }),
}));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));

import { DisappearingTimer } from '../DisappearingTimer';

beforeEach(() => setTtl.mockReset().mockResolvedValue(undefined));

describe('DisappearingTimer', () => {
  it('shows the current timer and sets a new one', async () => {
    render(<DisappearingTimer conversationId="c1" ttl={86400} canChange />);
    const trigger = screen.getByRole('button', { name: /^disappearing messages: /i });
    expect(trigger).toHaveTextContent('24h');
    await userEvent.click(trigger);
    await userEvent.click(await screen.findByRole('menuitemradio', { name: '7 days' }));
    expect(setTtl).toHaveBeenCalledWith(604800);
  });

  it('turns the timer off', async () => {
    render(<DisappearingTimer conversationId="c1" ttl={604800} canChange />);
    await userEvent.click(screen.getByRole('button', { name: /disappearing messages/i }));
    await userEvent.click(await screen.findByRole('menuitemradio', { name: 'Off' }));
    expect(setTtl).toHaveBeenCalledWith(null);
  });

  it('is read-only for a group member who is not an admin', async () => {
    render(<DisappearingTimer conversationId="c1" ttl={null} canChange={false} />);
    await userEvent.click(screen.getByRole('button', { name: /disappearing messages/i }));
    expect(await screen.findByText(/only group admins/i)).toBeInTheDocument();
    for (const item of screen.getAllByRole('menuitemradio')) {
      expect(item).toHaveAttribute('aria-disabled', 'true');
    }
  });
});
