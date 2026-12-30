import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import KnowledgeIndex from '../KnowledgeIndex';
import { KNOWLEDGE_SECTIONS } from '@/config/knowledgeSections';
import { KNOWLEDGE_PHOTOS_BY_SECTION } from '@/config/knowledgeEditorial';

vi.mock('@/hooks/useMeta', () => ({ useMeta: vi.fn() }));
vi.mock('../TagsIndex', () => ({ default: () => <p>Topic search results</p> }));

function Location() {
  return <output aria-label="Current URL">{useLocation().pathname + useLocation().search}</output>;
}
function show(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/:locale?/tags" element={<KnowledgeIndex />} />
      </Routes>
      <Location />
    </MemoryRouter>,
  );
}

describe('Knowledge landing and existing bookmarks', () => {
  it('replaces Terms navigation with ten sections and an accessible search', () => {
    show('/tags');
    const navigation = screen.getByRole('navigation', { name: 'Knowledge sections' });
    expect(
      within(navigation)
        .getAllByRole('link')
        .filter((link) => link.getAttribute('href')?.startsWith('/')),
    ).toHaveLength(10);
    expect(within(navigation).queryByRole('link', { name: 'Terms' })).not.toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search Knowledge' })).toBeInTheDocument();
  });

  it('gives every canonical section a photographic entry and a separate source credit', () => {
    show('/de/tags');
    const nav = screen.getByRole('navigation', { name: 'Knowledge sections' });
    for (const section of KNOWLEDGE_SECTIONS) {
      const link = within(nav).getByRole('link', {
        name: `${KNOWLEDGE_PHOTOS_BY_SECTION[section.id].alt} ${section.label} ${section.description}`,
      });
      expect(link).toHaveAttribute('href', `/de${section.to}`);
      expect(within(link).getByRole('img')).toHaveAttribute('loading', 'lazy');
      expect(link.querySelector('a')).toBeNull();
    }
    expect(screen.getAllByRole('img')).toHaveLength(11);
    expect(
      screen.getAllByRole('img').filter((image) => image.getAttribute('loading') === 'eager'),
    ).toHaveLength(1);
    expect(screen.getAllByRole('link', { name: /Pexels$/ })).toHaveLength(11);
    const groups = within(nav).getAllByRole('heading', { level: 3 });
    expect(groups).toHaveLength(3);
    for (const heading of groups) {
      const target = heading.closest('section')!;
      expect(target.id).toBeTruthy();
      expect(screen.getByRole('link', { name: heading.textContent! })).toHaveAttribute(
        'href',
        '/de/tags#' + target.id,
      );
    }
  });

  it.each(['q=consent', 'dir=asc', 'profession=writer', 'category=Gender', 'adult=1', 'view=list'])(
    'preserves existing %s bookmarks',
    (query) => {
      show(`/tags?${query}`);
      expect(screen.getByText('Topic search results')).toBeInTheDocument();
      expect(screen.getByLabelText('Current URL')).toHaveTextContent(`/tags?${query}`);
    },
  );

  it('keeps campaign parameters on the landing page and the locale on search submission', () => {
    show('/de/tags?utm_source=guide');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'chosen family' } });
    fireEvent.submit(screen.getByRole('search'));
    expect(screen.getByLabelText('Current URL')).toHaveTextContent('/de/tags?q=chosen+family');
    expect(screen.getByText('Topic search results')).toBeInTheDocument();
  });
});

it('opens the index from a format link without requiring a search query', () => {
  show('/tags?format=glossary');
  expect(screen.getByText('Topic search results')).toBeInTheDocument();
});
