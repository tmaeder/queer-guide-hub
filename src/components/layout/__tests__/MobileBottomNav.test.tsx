/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

let mockUser: { id: string; email?: string } | null = null;
let mockUnread = 0;
let mockTrips = 0;
let mockOnlineFriendIds: string[] | null = null;
const navigateSpy = vi.fn();
const hapticSpy = vi.fn();

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: mockUser }) }));
vi.mock('@/hooks/useFriendIds', () => ({ useOnlineFriendIds: () => mockOnlineFriendIds }));
vi.mock('@/hooks/useProfile', () => ({ useProfile: () => ({ profile: null }) }));
vi.mock('@/hooks/useInboxFeed', () => ({
  useInboxRealtime: () => undefined,
  useInboxUnreadCounts: () => ({ all: mockUnread, alerts: 0 }),
}));
// Reads friends and SOS settings; covered by SosSendBar.test.tsx.
vi.mock('@/components/safety/SosSendBar', () => ({
  SosSendBar: () => <div data-testid="sos-bar" />,
}));
// The inbox panel has its own spec; here only its presence matters.
vi.mock('@/components/hub/HubPanel', () => ({
  HubPanel: () => <div data-testid="hub-panel" />,
}));
vi.mock('@/hooks/useInboxBadge', () => ({ useInboxBadge: () => mockTrips }));
vi.mock('@/hooks/useLocalizedNavigate', () => ({ useLocalizedNavigate: () => navigateSpy }));
vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => true }));
vi.mock('@/components/people/GoLiveSwitch', () => ({ GoLiveSwitch: () => null }));
vi.mock('@/hooks/useHaptics', () => ({ useHaptics: () => ({ trigger: hapticSpy }) }));
// Reduced motion → static pills, no motion/react layout animation in jsdom.
vi.mock('@/lib/motion', () => ({ useMotionTokens: () => ({ reduced: true }) }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_k: string, fallback?: string, opts?: { count?: number }) => {
      const s = fallback ?? _k;
      return opts?.count != null ? s.replace('{{count}}', String(opts.count)) : s;
    },
  }),
}));
// The heavy sheets are exercised in their own specs; here we only
// care that they mount when their open flag flips.
vi.mock('@/components/layout/MobileNavSheet', () => ({
  MobileNavSheet: ({ open }: { open: boolean }) => (open ? <div data-testid="nav-sheet" /> : null),
}));
vi.mock('@/components/layout/MobileYouSheet', () => ({
  MobileYouSheet: ({ open }: { open: boolean }) => (open ? <div>You sheet</div> : null),
}));

import { MobileBottomNav } from '../MobileBottomNav';

function renderAt(path = '/') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <MobileBottomNav />
    </MemoryRouter>,
  );
}

describe('MobileBottomNav', () => {
  beforeEach(() => {
    mockUser = null;
    mockUnread = 0;
    mockTrips = 0;
    mockOnlineFriendIds = null;
    navigateSpy.mockClear();
    hapticSpy.mockClear();
  });

  it('renders the four destination tabs (Home, Explore, Hub, You)', () => {
    renderAt('/');
    expect(screen.getByText('Home')).toBeInTheDocument();
    expect(screen.getByText('Explore')).toBeInTheDocument();
    expect(screen.getByText('Hub')).toBeInTheDocument();
    expect(screen.getByText('You')).toBeInTheDocument();
    // Four links and no buttons: Contribute lives in the Hub menu now.
    expect(screen.getAllByRole('link')).toHaveLength(4);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('Explore deep-links to the discovery surface (/search)', () => {
    renderAt('/');
    expect(screen.getByText('Explore').closest('a')).toHaveAttribute('href', '/search');
  });

  it('lights the Explore tab on any discovery route', () => {
    renderAt('/venues');
    expect(screen.getByText('Explore').closest('a')).toHaveAttribute('aria-current', 'page');
    expect(screen.getByText('Home').closest('a')).not.toHaveAttribute('aria-current');
  });

  it('opens the intent sheet from a plain Explore tap, no gesture required', async () => {
    // The sheet used to open only on long-press, with a 24px chevron as its
    // sole affordance. An undiscoverable gesture cannot be the entry to
    // primary navigation, so the tab's own tap now opens it.
    renderAt('/');
    expect(screen.queryByTestId('nav-sheet')).toBeNull();
    const notCancelled = fireEvent.click(screen.getByText('Explore'));
    expect(await screen.findByTestId('nav-sheet')).toBeInTheDocument();
    // preventDefault() ran → the tap opened the sheet instead of navigating.
    expect(notCancelled).toBe(false);
  });

  it('announces Explore as a dialog trigger', () => {
    renderAt('/');
    const explore = screen.getByText('Explore').closest('a')!;
    expect(explore).toHaveAttribute('aria-haspopup', 'dialog');
    expect(explore).toHaveAttribute('aria-expanded', 'false');
  });

  it.each([null, { id: 'u-1' }])(
    'opens the Hub sheet from outside the Hub for user %j',
    async (user) => {
      mockUser = user;
      renderAt('/going-out');
      const hub = screen.getByRole('link', { name: 'Hub' });
      expect(hub).toHaveAttribute('aria-haspopup', 'dialog');
      expect(hub).not.toHaveAttribute('aria-current');
      fireEvent.click(hub);
      const sheet = await screen.findByRole('dialog', { name: 'Hub' });
      expect(sheet).toBeInTheDocument();
      expect(sheet.querySelector('[aria-current]')).toBeNull();
      expect(navigateSpy).not.toHaveBeenCalled();
    },
  );

  // Meet is public discovery, not the Hub: on /meet/* the dock lights Explore.
  it.each(['/meet', '/meet/groups/g1', '/de/meet/dating'])(
    'lights Explore, not Hub, on %s',
    (path) => {
      renderAt(path);
      expect(screen.getByRole('link', { name: 'Explore' })).toHaveAttribute('aria-current', 'page');
      expect(screen.getByRole('link', { name: 'Hub' })).not.toHaveAttribute('aria-current');
    },
  );

  it('opens Hub navigation from the active dock tab for a signed-out visitor', async () => {
    renderAt('/hub/feed');
    const hub = screen.getByRole('link', { name: 'Hub' });
    expect(hub).toHaveAttribute('aria-haspopup', 'dialog');
    expect(screen.getByRole('link', { name: 'Explore' })).not.toHaveAttribute('aria-current');
    fireEvent.click(hub);
    expect(await screen.findByRole('dialog', { name: 'Hub' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Feed' })).toHaveAttribute('aria-current', 'page');
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('fires a haptic nudge on tab tap', () => {
    renderAt('/');
    fireEvent.click(screen.getByText('Home'));
    expect(hapticSpy).toHaveBeenCalledWith('nudge');
  });

  // The inbox lives in the Hub sheet on phones, so its unread count badges the Hub tab.
  it('badges the Hub tab with the unread inbox count', () => {
    mockUser = { id: 'u-1' };
    mockUnread = 5;
    renderAt('/');
    expect(screen.getByText('5')).toBeInTheDocument();
  });

  it('shows no Hub badge when nothing is unread', () => {
    mockUser = { id: 'u-1' };
    renderAt('/');
    expect(screen.queryByText('0')).toBeNull();
  });

  it('marks the Hub tab with a dot when a friend is online', () => {
    mockUser = { id: 'u-1' };
    mockOnlineFriendIds = ['f-1', 'f-2'];
    renderAt('/');
    expect(screen.getByTestId('nav-status-dot')).toBeInTheDocument();
    expect(screen.getByText('2 friends online')).toBeInTheDocument();
  });

  it('shows no online dot when no friend is online or the list is loading', () => {
    mockUser = { id: 'u-1' };
    mockOnlineFriendIds = [];
    const { unmount } = renderAt('/');
    expect(screen.queryByTestId('nav-status-dot')).toBeNull();
    unmount();
    mockOnlineFriendIds = null;
    renderAt('/');
    expect(screen.queryByTestId('nav-status-dot')).toBeNull();
  });

  it('puts the Hub panel (inbox + sections) in the Hub sheet for signed-in members', async () => {
    mockUser = { id: 'u-1' };
    renderAt('/');
    fireEvent.click(screen.getByRole('link', { name: /^Hub/ }));
    expect(await screen.findByTestId('hub-panel')).toBeInTheDocument();
  });

  it('marks the active destination with aria-current=page', () => {
    renderAt('/hub');
    const hub = screen.getByText('Hub').closest('a');
    expect(hub).toHaveAttribute('aria-current', 'page');
    const home = screen.getByText('Home').closest('a');
    expect(home).not.toHaveAttribute('aria-current');
  });

  it('hides on the full-bleed map route', () => {
    const { container } = renderAt('/map');
    expect(container).toBeEmptyDOMElement();
  });
});
