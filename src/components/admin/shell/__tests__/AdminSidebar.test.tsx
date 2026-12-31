/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { Box, Layers } from '@/components/icons';

vi.mock('@/integrations/supabase/client', () => ({
  supabase: { auth: { signOut: vi.fn() } },
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { email: 'a@b' } }) }));
vi.mock('@/hooks/useGranularRoles', () => ({
  useGranularRoles: () => ({ effectiveRole: 'admin' }),
}));
const reviewSummary = vi.hoisted(() => ({
  data: { decisions_total: 12, overdue_total: 2, human_total: undefined as number | undefined },
}));
vi.mock('@/hooks/useAdminReview', () => ({
  useAdminReviewSummary: () => ({ data: reviewSummary.data }),
}));
const navigationCounts = vi.hoisted(() => ({
  data: {} as Record<string, { count: number; unit: string; approximate?: boolean; asOf?: string }>,
}));
vi.mock('@/hooks/useAdminNavigationCounts', () => ({
  useAdminNavigationCounts: () => ({ data: navigationCounts.data, isLoading: false }),
}));
vi.mock('@/hooks/useAdminNavPins', () => ({
  useAdminNavPins: () => ({ pins: [], togglePin: vi.fn(), isPinned: () => false }),
}));
// Two items where one route is a PREFIX of the other. That pairing is the
// whole point: `isItemActive` is a prefix match, so on /admin/x/deep both rows
// are "active", and an aria-current keyed on that claims the current page
// twice. Measured on a real route before the fix: three claims at once.
vi.mock('@/config/adminNavigation', () => ({
  adminNavSections: [
    {
      id: 's1',
      label: 'Section',
      icon: Box,
      defaultExpanded: true,
      minRole: 'editor',
      items: [
        { id: 'i1', label: 'Item', route: '/admin/x', icon: Box },
        {
          id: 'i2',
          label: 'Deep',
          route: '/admin/x/deep',
          icon: Layers,
          group: 'Content',
          keywords: ['countries'],
        },
        { id: 'i3', label: 'Trash', route: '/admin/trash', icon: Box },
        { id: 'feedback', label: 'Feedback', route: '/admin/x?queue=feedback', icon: Box },
      ],
    },
  ],
  resolveItemMinRole: () => 'editor',
}));

import { AdminSidebar } from '../AdminSidebar';
import { adminNavSections } from '@/config/adminNavigation';

const at = (path: string) => {
  const result = render(
    <MemoryRouter initialEntries={[path]}>
      <AdminSidebar />
    </MemoryRouter>,
  );
  const section = screen.getAllByRole('button', { name: /Section/ }).at(-1)!;
  if (section.getAttribute('aria-expanded') === 'false') fireEvent.click(section);
  return result;
};

describe('AdminSidebar', () => {
  it('uses the public event bullet without changing the link name', () => {
    const items = adminNavSections[0].items;
    items.push({ id: 'events', label: 'Events', route: '/admin/content/events', icon: Box });
    try {
      at('/admin/content/events');
      const link = screen.getByRole('link', { name: 'Events' });
      expect(link).toHaveAttribute('aria-current', 'page');
      expect(link.querySelector('.bg-track-blue')).toHaveAttribute('aria-hidden', 'true');
    } finally {
      items.pop();
    }
  });

  it('opens standalone Marketing directly without a second navigation toggle', () => {
    adminNavSections.push({
      id: 'marketing',
      label: 'Marketing',
      icon: Box,
      items: [
        { id: 'marketing-overview', label: 'Marketing', route: '/admin/marketing', icon: Box },
      ],
    });
    try {
      at('/admin/marketing');
      expect(screen.getByRole('link', { name: 'Marketing' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      expect(screen.queryByRole('button', { name: 'Marketing' })).toBeNull();
    } finally {
      adminNavSections.pop();
    }
  });
  it('collapses unrelated Content groups and keeps current destination visible', () => {
    const section = adminNavSections[0];
    const previousId = section.id;
    section.id = 'content';
    section.items.push({
      id: 'i4',
      label: 'Other type',
      route: '/admin/other',
      icon: Box,
      group: 'Other domain',
    });
    section.items.push({
      id: 'geography',
      label: 'Geography',
      route: '/admin/geography',
      icon: Box,
      group: 'Content',
    });
    try {
      at('/admin/x/deep');
      expect(screen.getByRole('link', { name: 'Geography' })).toBeVisible();
      expect(screen.getByRole('link', { name: 'Deep' })).toBeVisible();
      expect(screen.queryByRole('link', { name: 'Other type' })).not.toBeInTheDocument();
      const otherGroup = screen.getByRole('button', { name: 'Other domain' });
      otherGroup.focus();
      fireEvent.click(otherGroup);
      expect(otherGroup).toHaveFocus();
      expect(screen.getByRole('link', { name: 'Other type' })).toBeVisible();
      fireEvent.click(screen.getByRole('button', { name: 'Content' }));
      expect(screen.getByRole('link', { name: 'Deep' })).toHaveAttribute('aria-current', 'page');
      fireEvent.change(screen.getByRole('textbox', { name: 'Search navigation' }), {
        target: { value: 'Other type' },
      });
      expect(screen.getByRole('link', { name: 'Other type' })).toBeVisible();
    } finally {
      section.id = previousId;
      section.items.splice(-2);
    }
  });
  it('does not label human reviews with unscoped automation overdue totals', () => {
    const items = adminNavSections[0].items;
    items.push({ id: 'overview', label: 'Review queue', route: '/admin', icon: Box });
    reviewSummary.data.human_total = 230;
    reviewSummary.data.overdue_total = 50341;
    try {
      at('/admin');
      expect(screen.getByRole('link', { name: 'Review queue' })).toHaveAccessibleDescription(
        '230 pending reviews',
      );
      expect(screen.queryByText(/50341/)).not.toBeInTheDocument();
    } finally {
      items.pop();
      reviewSummary.data.human_total = undefined;
      reviewSummary.data.overdue_total = 2;
    }
  });

  it('shows real zero counts and explains estimates without hiding unconfigured items', () => {
    navigationCounts.data = {
      i1: { count: 0, unit: 'records' },
      i2: { count: 24500, unit: 'records', approximate: true },
    };
    at('/admin/x/deep');
    expect(screen.getByTitle('0 records')).toHaveTextContent('0');
    expect(screen.getByTitle('About 24,500 records')).toHaveTextContent('≈24.5K');
    expect(screen.getByRole('link', { name: 'Deep' })).toHaveAccessibleDescription(
      'About 24,500 records',
    );
    expect(screen.getByRole('link', { name: 'Trash' })).toHaveAccessibleDescription(
      'Count unavailable',
    );
    navigationCounts.data = {};
  });

  it('exposes snapshot freshness without extra row text', () => {
    const asOf = '2026-12-12T12:00:00Z';
    navigationCounts.data = { i1: { count: 7, unit: 'records', asOf } };
    at('/admin/x');
    expect(screen.getByRole('link', { name: 'Item' })).toHaveAccessibleDescription(
      `7 records · Updated ${new Date(asOf).toLocaleString('en')}`,
    );
    navigationCounts.data = {};
  });

  it('opens a labelled section from the compact navigation rail', () => {
    at('/admin/x/deep');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));
    expect(screen.queryByRole('link', { name: 'Deep' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open Section navigation' }));
    expect(screen.getByRole('link', { name: 'Deep' })).toBeVisible();
  });

  it('keeps the current destination reachable when its section is collapsed', () => {
    const { container } = at('/admin/x/deep');
    fireEvent.click(screen.getByRole('button', { name: /Section/ }));
    expect(container.querySelector('a[href="/admin/x/deep"]')).not.toBeNull();
    expect(container.querySelector('a[href="/admin/x"]')).toBeNull();
  });
  it('searches aliases and section names', () => {
    at('/admin/x/deep');
    fireEvent.change(screen.getByRole('textbox', { name: 'Search navigation' }), {
      target: { value: 'countries' },
    });
    expect(screen.getByRole('link', { name: 'Deep' })).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Item' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Search navigation' }), {
      target: { value: 'section' },
    });
    expect(screen.getByRole('link', { name: 'Item' })).toBeVisible();
  });

  it('keeps ungrouped destinations after the preceding content group', () => {
    const { container } = at('/admin/x/deep');
    const routes = [...container.querySelectorAll('a[href^="/admin"]')].map((link) =>
      link.getAttribute('href'),
    );
    expect(routes).toEqual([
      '/admin/x',
      '/admin/x/deep',
      '/admin/trash',
      '/admin/x?queue=feedback',
    ]);
    const itemGroup = screen.getByRole('link', { name: 'Item' }).parentElement?.parentElement;
    const trashGroup = screen.getByRole('link', { name: 'Trash' }).parentElement?.parentElement;
    const feedbackGroup = screen.getByRole('link', { name: 'Feedback' }).parentElement
      ?.parentElement;
    expect(trashGroup).toBeTruthy();
    expect(trashGroup).toBe(feedbackGroup);
    expect(trashGroup).not.toBe(itemGroup);
    expect(trashGroup?.querySelectorAll(':scope > .border-t')).toHaveLength(1);
  });

  it('does not merge separate ungrouped runs across a repeated named group', () => {
    const items = adminNavSections[0].items;
    items.push(
      { id: 'repeat', label: 'Repeat', route: '/admin/repeat', icon: Box, group: 'Content' },
      { id: 'next', label: 'Next', route: '/admin/next', icon: Box },
      { id: 'last', label: 'Last', route: '/admin/last', icon: Box },
    );
    try {
      at('/admin/x/deep');
      const groupOf = (name: string) =>
        screen.getByRole('link', { name }).parentElement?.parentElement;
      expect(groupOf('Deep')).toBe(groupOf('Repeat'));
      expect(groupOf('Trash')).toBe(groupOf('Feedback'));
      expect(groupOf('Next')).toBe(groupOf('Last'));
      expect(groupOf('Next')).not.toBe(groupOf('Trash'));
      expect(groupOf('Next')?.querySelectorAll(':scope > .border-t')).toHaveLength(1);
    } finally {
      items.splice(-3);
    }
  });

  it('updates the current destination when only the workspace query changes', () => {
    const { container } = at('/admin/x?queue=feedback&view=all');
    expect(screen.getByRole('link', { name: 'Feedback' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Item' })).not.toHaveAttribute('aria-current');
    fireEvent.click(screen.getByRole('link', { name: 'Item' }));
    expect(screen.getByRole('link', { name: 'Item' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Feedback' })).not.toHaveAttribute('aria-current');
    expect(container.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it('marks grouped aliases and their nested routes as the current section', () => {
    const items = adminNavSections[0].items;
    items.push(
      { id: 'content', label: 'All content', route: '/admin/content', icon: Box },
      {
        id: 'marketing',
        label: 'Marketing',
        route: '/admin/marketing',
        icon: Box,
        alsoMatches: ['/admin/content/redirects'],
      },
    );
    try {
      const view = at('/admin/content/redirects/manual');
      expect(screen.getByRole('link', { name: 'Marketing' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      expect(view.container.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
      view.unmount();
      at('/admin/content/redirects-extra');
      expect(screen.getByRole('link', { name: 'All content' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      expect(screen.getByRole('link', { name: 'Marketing' })).not.toHaveAttribute('aria-current');
    } finally {
      items.splice(-2);
    }
  });

  it('does not mark a partial path segment as current', () => {
    const { container } = at('/admin/x-extra');
    expect(container.querySelector('[aria-current="page"]')).toBeNull();
  });

  it('renders sections + items', () => {
    const { container } = at('/admin');
    expect(container).toBeTruthy();
  });

  // A <button onClick={navigate}> moves you to the route but has no
  // destination the browser can see: no cmd/middle-click into a new tab, no
  // "copy link", no status-bar preview, and the a11y tree says "button".
  // Caught by an `a[href^="/admin"]` probe of the mobile drawer returning zero
  // while the drawer was in fact fine (#3449 audit).
  it('renders each nav item as a real link to its route', () => {
    const { container } = at('/admin');
    const link = container.querySelector('a[href="/admin/x"]');
    expect(link, 'nav item is not an anchor with an href').not.toBeNull();
    expect(link!.textContent).toContain('Item');
    // Positive control: an anchor with no href is still keyboard-inert and
    // would satisfy a laxer `querySelector('a')`.
    expect(container.querySelectorAll('a:not([href])')).toHaveLength(0);
  });

  it('marks the active item with aria-current, and only when active', () => {
    const active = at('/admin/x').container.querySelector('a[href="/admin/x"]');
    expect(active?.getAttribute('aria-current')).toBe('page');

    const inactive = at('/admin/elsewhere').container.querySelector('a[href="/admin/x"]');
    expect(inactive?.getAttribute('aria-current')).toBeNull();
  });

  // `aria-current="page"` identifies ONE element. Keying it on the prefix
  // match that drives the highlight makes every ancestor row claim the page
  // too — measured on /admin/content/venues, three elements claimed it.
  it('lets exactly one row claim the current page, the most specific one', () => {
    const { container } = at('/admin/x/deep');
    const claimed = [...container.querySelectorAll('[aria-current="page"]')].map((el) =>
      el.getAttribute('href'),
    );
    expect(claimed).toEqual(['/admin/x/deep']);
  });

  // The pin sits next to the row, never inside it. Nesting a control in an
  // anchor is invalid HTML and axe `nested-interactive` (serious) — the same
  // violation it was when the row was a <button>, so the Link conversion must
  // not quietly re-introduce it.
  it('keeps the pin control outside the nav link', () => {
    const { container } = at('/admin');
    const link = container.querySelector('a[href="/admin/x"]')!;
    expect(link.querySelector('button'), 'pin is nested inside the nav link').toBeNull();
    expect(container.querySelector('button[aria-label="Pin Item"]')).not.toBeNull();
  });
});
