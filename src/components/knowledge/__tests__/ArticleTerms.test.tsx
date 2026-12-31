import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, expect, it, vi } from 'vitest';
import { ArticleTerms } from '../ArticleTerms';

const mock = vi.hoisted(() => ({
  ready: true,
  isFetching: false,
  error: null as Error | null,
  data: [{ id: 'synthetic', slug: 'big-spoon', name: 'Synthetic link' }],
}));
vi.mock('@/hooks/knowledge/useArticleTerms', () => ({ useArticleTerms: () => mock }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_: string, fallback: string) => fallback }),
}));
vi.mock('@/components/routing/LocalizedLink', () => ({
  LocalizedLink: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}));
vi.mock('@/hooks/useTagRelationships', () => ({
  useTagReferenceLinks: () => {
    throw new Error('child source fetch');
  },
}));
vi.mock('@/components/tags/TagWikiContent', () => ({
  TagWikiContent: () => {
    throw new Error('child body render');
  },
}));
beforeEach(() => {
  mock.ready = true;
  mock.isFetching = false;
  mock.error = null;
});
const show = () =>
  render(
    <MemoryRouter>
      <ArticleTerms slug="cuddling" affirmed={false} checking={false} />
    </MemoryRouter>,
  );
it('renders only verified links to the original individual term route', () => {
  show();
  expect(screen.getByRole('link', { name: 'Synthetic link' }).getAttribute('href')).toBe(
    '/tags/big-spoon',
  );
  expect(screen.queryByRole('button')).toBeNull();
});
it.each(['not ready', 'fetching', 'error'])(
  'never displays cached link metadata while %s',
  (state) => {
    if (state === 'not ready') mock.ready = false;
    if (state === 'fetching') mock.isFetching = true;
    if (state === 'error') mock.error = new Error('fixture');
    show();
    expect(screen.queryByRole('link')).toBeNull();
  },
);
