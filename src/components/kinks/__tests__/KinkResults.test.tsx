import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const cats = [
  { id: 'c1', slug: 'impact', label: 'Impact play', label_i18n: {}, axis: 'give_receive' },
  { id: 'c2', slug: 'romance', label: 'Romance', label_i18n: {}, axis: 'general' },
  { id: 'c3', slug: 'power', label: 'Power', label_i18n: {}, axis: 'dom_sub' },
];
const items = [
  { id: 'i1', category_id: 'c1', slug: 'spank', label: 'Spanking', label_i18n: {} },
  { id: 'i2', category_id: 'c2', slug: 'kiss', label: 'Kissing', label_i18n: {} },
  { id: 'i3', category_id: 'c3', slug: 'orders', label: 'Orders', label_i18n: {} },
];
vi.mock('@/hooks/useKinkTaxonomy', () => ({
  useKinkTaxonomy: () => ({
    data: {
      categories: cats,
      items,
      itemsByCategory: new Map(
        cats.map((c) => [c.id, items.filter((i) => i.category_id === c.id)]),
      ),
    },
  }),
}));
vi.mock('@/hooks/useKinkRatings', () => ({
  useMyKinkRatings: () => ({
    data: new Map([
      ['i1:giving', { item_id: 'i1', side: 'giving', rating: 'favorite', needs_discussion: false }],
      [
        'i2:general',
        { item_id: 'i2', side: 'general', rating: 'hard_limit', needs_discussion: false },
      ],
    ]),
  }),
}));
vi.mock('@/hooks/useKinkVisibleList', () => ({
  useKinkVisibleList: (owner?: string) => ({
    data: owner
      ? [
          {
            category_slug: 'impact',
            item_slug: 'spank',
            side: 'receiving',
            rating: 'like',
            needs_discussion: false,
          },
        ]
      : undefined,
  }),
}));

import { KinkResults } from '@/components/kinks/KinkResults';

describe('KinkResults', () => {
  it('own mode shows private limit count and expands a category to its items', () => {
    render(
      <MemoryRouter>
        <KinkResults />
      </MemoryRouter>,
    );
    expect(screen.getByText("No's and limits")).toBeInTheDocument();
    // Categories rank by score: impact (favorite) first, romance (limit only) next.
    fireEvent.click(screen.getAllByRole('button', { name: /^Items in/ })[1]);
    expect(screen.getByText('Kissing')).toBeInTheDocument();
    // Roles are glossary links.
    expect(screen.getAllByRole('link', { name: 'Sadist' })[0]).toHaveAttribute(
      'href',
      '/tags/sadist',
    );
  });

  it('own mode opens the list behind a count tile', () => {
    render(
      <MemoryRouter>
        <KinkResults />
      </MemoryRouter>,
    );
    expect(screen.queryByText('Kissing')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /No's and limits/ }));
    expect(screen.getByText('Kissing')).toBeInTheDocument();
    // Favorites (Spanking) are not in the limits list.
    expect(screen.queryByText('Spanking')).toBeNull();
  });

  it('peer mode shows a match percentage and never my limits', () => {
    render(
      <MemoryRouter>
        <KinkResults ownerId="other" otherName="Sam" />
      </MemoryRouter>,
    );
    expect(screen.getByText(/in common with/)).toBeInTheDocument();
    expect(screen.queryByText("No's and limits")).toBeNull();
    // Only categories they show are listed: impact, not romance.
    expect(screen.getAllByRole('button', { name: /^Items in/ })).toHaveLength(1);
  });
});
