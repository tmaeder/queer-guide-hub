/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, d?: string | Record<string, unknown>) =>
      typeof d === 'object'
        ? String(d.defaultValue).replace(/\{\{(\w+)\}\}/g, (_, v) => String(d[v]))
        : (d ?? k),
  }),
}));
vi.mock('@/components/routing/LocalizedLink', () => ({
  LocalizedLink: ({ to, children, ...rest }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

const result: { data: unknown[] } = { data: [] };
const calls: Array<string | null | undefined> = [];
vi.mock('@/hooks/useUserInterests', () => ({
  useMemberInterests: (id: string | null | undefined) => {
    calls.push(id);
    return result;
  },
}));

import { ProfileInterests } from '../ProfileInterests';

const row = (slug: string, category: string, shared: boolean, sortOrder = 0) => ({
  tagId: slug,
  slug,
  name: slug,
  category,
  sortOrder,
  shared,
});

describe('ProfileInterests', () => {
  it('groups by category, puts shared picks first, and marks them without colour alone', () => {
    result.data = [
      row('film', 'culture', false, 1),
      row('art', 'culture', true, 2),
      row('hiking', 'active', false),
    ];
    render(<ProfileInterests userId="u1" ownView={false} />);
    expect(screen.getByText('1 in common with you')).toBeInTheDocument();
    const culture = screen.getByText('Culture').parentElement!;
    const links = within(culture).getAllByRole('link');
    expect(links[0]).toHaveTextContent('art');
    expect(links[0]).toHaveTextContent('(shared)');
    expect(links[0]).toHaveAttribute('href', '/tags/art');
    expect(links[1]).not.toHaveTextContent('(shared)');
    expect(screen.getByText('Active')).toBeInTheDocument();
  });

  it('renders nothing for a visitor when the member shares no interests', () => {
    result.data = [];
    const { container } = render(<ProfileInterests userId="u1" ownView={false} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('prompts the owner to add interests when there are none', () => {
    result.data = [];
    render(<ProfileInterests userId="u1" ownView />);
    expect(screen.getByRole('link', { name: 'Add interests' })).toHaveAttribute(
      'href',
      '/settings/profile#settings-interests',
    );
  });

  it('does not fetch when the owner previews through a lens that hides interests', () => {
    calls.length = 0;
    result.data = [row('art', 'culture', false)];
    const { container } = render(<ProfileInterests userId="u1" ownView={false} visible={false} />);
    expect(container).toBeEmptyDOMElement();
    expect(calls).toEqual([null]);
  });
});
