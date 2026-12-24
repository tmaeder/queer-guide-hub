/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const toggle = vi.fn();
const state = { signedIn: true, picked: new Set<string>() };

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (k: string, d?: string | Record<string, unknown>) =>
      typeof d === 'object'
        ? String(d.defaultValue).replace(/\{\{(\w+)\}\}/g, (_, v) => String(d[v]))
        : (d ?? k),
  }),
}));

const terms = [
  ...['nightlife', 'dancing', 'drag'].map((s) => ({ category: 'going_out', slug: s })),
  ...['coffee', 'books', 'sober'].map((s) => ({ category: 'quieter', slug: s })),
  ...['art', 'film', 'music'].map((s) => ({ category: 'culture', slug: s })),
  ...['hiking', 'yoga', 'sport'].map((s) => ({ category: 'active', slug: s })),
  ...['travel', 'gaming'].map((s) => ({ category: 'out_in_the_world', slug: s })),
].map((t, i) => ({
  tagId: `id-${i}`,
  name: t.slug,
  slug: t.slug,
  category: t.category,
  sortOrder: i,
}));
const vocab = { data: terms as unknown[] };

vi.mock('@/hooks/useUserInterests', () => ({
  MAX_INTERESTS: 12,
  useInterestVocabulary: () => vocab,
  useMyInterests: () => ({
    tagIds: [...state.picked],
    has: (id: string) => state.picked.has(id),
    toggle,
    signedIn: state.signedIn,
    atLimit: state.picked.size >= 12,
    isLoading: false,
  }),
}));

vi.mock('@/components/routing/LocalizedLink', () => ({
  LocalizedLink: ({ to, children, ...rest }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));

import { InterestPicker } from '../InterestPicker';
import { VibesEditor } from '@/components/profile/settings/VibesEditor';

describe('InterestPicker', () => {
  it('renders one chip per term, grouped under every category heading', () => {
    render(<InterestPicker />);
    expect(screen.getAllByRole('button')).toHaveLength(terms.length);
    for (const heading of ['Going out', 'Quieter', 'Culture', 'Active', 'Out in the world']) {
      expect(screen.getByText(heading)).toBeInTheDocument();
    }
  });

  it('saves a tap through the hook', () => {
    toggle.mockClear();
    render(<InterestPicker />);
    fireEvent.click(screen.getByRole('button', { name: 'hiking' }));
    expect(toggle).toHaveBeenCalledWith(terms.find((t) => t.slug === 'hiking')!.tagId);
  });

  it('shows a sign-in prompt instead of a dead picker when signed out', () => {
    state.signedIn = false;
    render(<InterestPicker />);
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByRole('link', { name: /sign in/i })).toHaveAttribute(
      'href',
      '/auth?redirect=/settings/profile',
    );
    state.signedIn = true;
  });

  it('caps picks at 12 and disables the rest', () => {
    state.picked = new Set(terms.slice(0, 12).map((t) => t.tagId));
    render(<InterestPicker />);
    expect(screen.getByText('12 of 12 picked')).toBeInTheDocument();
    const disabled = screen.getAllByRole('button').filter((b) => b.hasAttribute('disabled'));
    expect(disabled).toHaveLength(terms.length - 12);
    state.picked = new Set();
  });

  it('renders nothing when the vocabulary is empty', () => {
    vocab.data = [];
    const { container } = render(<InterestPicker />);
    expect(container).toBeEmptyDOMElement();
    vocab.data = terms;
  });

  it('holds the Vibes section inside the same card, and saves a vibe tap', () => {
    const onUpdate = vi.fn().mockResolvedValue(undefined);
    render(
      <InterestPicker>
        <VibesEditor embedded profile={{ interests: [] } as never} onUpdate={onUpdate} />
      </InterestPicker>,
    );
    const card = document.getElementById('settings-interests')!;
    const vibes = screen.getByRole('region', { name: 'Vibes' });
    expect(card).toContainElement(vibes);
    fireEvent.click(screen.getByRole('button', { name: /cozy/i }));
    expect(onUpdate).toHaveBeenCalledWith({ interests: ['cozy'] });
  });

  it('keeps Vibes visible when the interest vocabulary is empty', () => {
    vocab.data = [];
    render(
      <InterestPicker>
        <VibesEditor embedded profile={null} onUpdate={vi.fn()} />
      </InterestPicker>,
    );
    expect(screen.getByRole('region', { name: 'Vibes' })).toBeInTheDocument();
    vocab.data = terms;
  });
});
