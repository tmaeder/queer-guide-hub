import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import KnowledgeSection from '../KnowledgeSection';
import type { EditorialKnowledgeSection } from '@/config/knowledgeEditorial';

vi.mock('@/hooks/useMeta', () => ({ useMeta: vi.fn() }));
vi.mock('@/components/knowledge/KnowledgeTopics', () => ({
  KnowledgeTopics: ({ section }: { section: string }) => <h2>All {section} topics</h2>,
}));

const routes = [
  ['identity', '/knowledge/identity', 'Identity'],
  ['culture', '/knowledge/culture-community', 'Culture & community'],
  ['rights', '/knowledge/rights-society', 'Rights & society'],
  ['safety', '/knowledge/safety-support', 'Safety & support'],
] as const;
function show(section: EditorialKnowledgeSection, path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <KnowledgeSection section={section} />
    </MemoryRouter>,
  );
}

describe('Editorial knowledge section pages', () => {
  it.each(routes)(
    'gives %s two credited photographs, reading paths and its full topic index',
    (section, path, title) => {
      show(section, path);
      expect(screen.getByRole('heading', { level: 1, name: title })).toBeInTheDocument();
      const photos = screen.getAllByRole('img');
      expect(photos).toHaveLength(2);
      expect(photos[0]).toHaveAttribute('loading', 'eager');
      expect(photos[1]).toHaveAttribute('loading', 'lazy');
      for (const photo of photos) {
        expect(photo).toHaveAttribute(
          'src',
          expect.stringMatching(/^\/images\/knowledge\/.*\.webp$/),
        );
        expect(photo.getAttribute('alt')?.length).toBeGreaterThan(15);
      }
      expect(screen.getAllByRole('link', { name: /Pexels$/ })).toHaveLength(2);
      expect(screen.getByRole('heading', { name: 'Explore by subject' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: `All ${section} topics` })).toBeInTheDocument();
      const nav = screen.getByRole('navigation', { name: 'Knowledge sections' });
      expect(within(nav).getByRole('link', { name: title })).toHaveAttribute(
        'aria-current',
        'page',
      );
    },
  );
  it('keeps locale and existing search state when jumping within a section', () => {
    show('identity', '/de/knowledge/identity?q=ace&topic=sexual-orientation');
    expect(screen.getByRole('link', { name: 'Browse all topics' })).toHaveAttribute(
      'href',
      '/de/knowledge/identity?q=ace&topic=sexual-orientation#all-topics',
    );
    expect(screen.getByRole('link', { name: 'Find a starting point' })).toHaveAttribute(
      'href',
      '/de/knowledge/identity?q=ace&topic=sexual-orientation#start-reading',
    );
    expect(screen.getByRole('link', { name: /Coming out, on your terms/ })).toHaveAttribute(
      'href',
      '/de/tags/coming-out',
    );
  });
  it('puts support access in the Safety hero and country context in the Rights hero', () => {
    const view = show('safety', '/knowledge/safety-support');
    const hero = screen.getByRole('banner');
    expect(within(hero).getByRole('link', { name: 'Help & crisis support' })).toHaveAttribute(
      'href',
      '/help',
    );
    view.unmount();
    show('rights', '/knowledge/rights-society');
    expect(
      within(screen.getByRole('banner')).getByRole('link', { name: 'Rights by country' }),
    ).toHaveAttribute('href', '/tags/rights-by-country');
  });
});
