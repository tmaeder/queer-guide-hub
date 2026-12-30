import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Routes, Route } from 'react-router';
import { SafeModeProvider } from '@/providers/SafeModeProvider';
import type { ReactNode } from 'react';

vi.mock('@/hooks/useMeta', () => ({ useMeta: vi.fn() }));
vi.mock('@/components/tags/TagRelationshipGraph', () => ({ default: () => <div>graph</div> }));

// The page now renders GatedTagsNotice, which reads useAuth — and useAuth
// THROWS outside an AuthProvider, so without this every case here dies before
// asserting anything. Signed-out is the state the notice exists for, and the
// state these cases already assume.
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: null, session: null, loading: false }),
}));

// `gated_tag_count` for that notice. 0 keeps it out of the way of the cases
// below, which are about the grid; GatedTagsNotice.test.tsx owns its behaviour.
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedRpc: () => Promise.resolve({ data: { total: 0, non_adult: 0 }, error: null }),
}));

let aliasHits: unknown[] = [];
vi.mock('@/hooks/useTagAliasSearch', () => ({
  useTagAliasSearch: () => ({ hits: aliasHits, loading: false }),
}));

const cat = (id: string, name: string, parent: string) => [
  { id, name, is_primary: true, level: 1, parent_name: parent },
];

const tag = (over: Record<string, unknown> = {}) => ({
  publication_role: 'article',
  id: 'a',
  name: 'Bear',
  slug: 'bear',
  usage_count: 3,
  created_at: '2026-01-01',
  updated_at: '2026-01-01',
  categories: cat('c1', 'Slang & Terminology', 'Community & Culture'),
  ...over,
});

const PLAIN = [
  tag({ id: '1', name: 'Bear', slug: 'bear' }),
  tag({
    id: '2',
    name: 'Drag',
    slug: 'drag',
    categories: cat('c2', 'Expression & Style', 'Identity'),
  }),
];

/** Filed under the one parent the age gate covers. */
const ADULT = tag({
  id: '3',
  name: 'Puppy play',
  slug: 'puppy-play',
  categories: cat('c3', 'Practices & Play', 'Sex & Kink'),
});

let corpus: unknown[] = PLAIN;
// Mutable so a test can hold the page in its loading state, the same way
// `corpus` and `aliasHits` are swapped above.
let tagsLoading = false;
// Mutable for the same reason as `corpus`: the definition tier is a comparison
// between two tags, so a case that exercises it has to set both sides' counts.
let usageCounts: Record<string, number> = { Bear: 5, Drag: 2 };
vi.mock('@/hooks/useCentralizedTags', () => ({
  useCentralizedTags: () => ({
    allTags: tagsLoading ? [] : corpus,
    categoriesTree: [
      {
        id: 'p1',
        name: 'Identity',
        slug: 'identity',
        level: 0,
        sort_order: 0,
        tag_count: 1,
        total_tag_count: 1,
        children: [
          {
            id: 'c2',
            name: 'Expression & Style',
            slug: 'expression-presentation',
            level: 1,
            sort_order: 0,
            parent_id: 'p1',
            tag_count: 1,
          },
        ],
      },
    ],
    loading: tagsLoading,
    error: null,
  }),
  useTagUsageCounts: () => ({ data: usageCounts }),
}));

import TagsIndex from '../TagsIndex';

const wrap = (route: string) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const W = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[route]}>
        <SafeModeProvider>{children}</SafeModeProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
  return W;
};

const renderAt = (route: string) =>
  render(
    <Routes>
      <Route path="/tags" element={<TagsIndex />} />
      <Route path="/tags/c/:categorySlug" element={<TagsIndex />} />
      <Route path="/personalities" element={<div>personalities</div>} />
    </Routes>,
    { wrapper: wrap(route) },
  );

beforeEach(() => {
  corpus = PLAIN;
  aliasHits = [];
  tagsLoading = false;
  usageCounts = { Bear: 5, Drag: 2 };
  localStorage.clear();
});

describe('TagsIndex', () => {
  // A page must be able to say what it is before its data arrives.
  //
  // The loading branch used to render the spinner alone, so /tags had no `h1`
  // until `useCentralizedTags()` resolved — which made the page's identity a
  // function of database latency. `e2e/intent-nav.spec.ts` asserts `main h1`
  // is visible within 5s, and on 2026-08-24 that failed three times running on
  // a PR that had not touched tags, while the tag tables were slow enough that
  // `tag_hygiene_stats()` was returning 57014 statement timeouts. The right fix
  // is a heading that does not wait, not a longer timeout — a screen reader on
  // a slow connection got an unlabelled spinner too.
  it('names itself while still loading, so the heading never waits on the query', () => {
    tagsLoading = true;
    renderAt('/tags');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/The glossary/i);
  });

  it('leads with browse and search, not a help hub', () => {
    // The regression this guards: the page it replaces was headlined "Help &
    // resources." and hid the glossary behind a collapsed disclosure.
    renderAt('/tags');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(/The glossary/i);
    expect(screen.getByRole('searchbox')).toBeInTheDocument();
    expect(screen.queryByText(/help & resources/i)).not.toBeInTheDocument();
  });

  it('renders the result set immediately — no disclosure to open', () => {
    renderAt('/tags');
    expect(screen.getByRole('link', { name: /Bear/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Drag/ })).toBeInTheDocument();
  });

  it('shows published concept and descriptor articles but excludes utilities and places', () => {
    corpus = [
      ...PLAIN,
      tag({
        id: 'gay',
        name: 'Gay',
        slug: 'gay',
        entity_kind: 'concept',
        publication_role: 'utility',
      }),
      tag({
        id: 'cruising',
        name: 'Cruising',
        slug: 'cruising',
        entity_kind: 'descriptor',
        publication_role: 'article',
      }),
      tag({
        id: 'size',
        name: 'M',
        slug: 'size-m',
        entity_kind: 'attribute',
        publication_role: 'utility',
      }),
      tag({ id: 'city', name: 'Zurich', slug: 'zurich', entity_kind: 'place' }),
    ];
    const { container } = renderAt('/tags');
    expect(
      within(screen.getByRole('group', { name: 'Filters' })).getByRole('button', { name: 'All' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('link', { name: /Cruising/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Gay/ })).not.toBeInTheDocument();
    expect(container.querySelector('a[href="/tags/size-m"]')).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Zurich/ })).not.toBeInTheDocument();
  });

  it('offers all kinds explicitly, including unused labels', () => {
    corpus = [
      ...PLAIN,
      tag({ id: 'size', name: 'M', slug: 'size-m', entity_kind: 'attribute' }),
      tag({ id: 'city', name: 'Zurich', slug: 'zurich', entity_kind: 'place' }),
    ];
    const { container } = renderAt('/tags');
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Filters' })).getByRole('button', {
        name: 'All',
      }),
    );
    expect(container.querySelector('a[href="/tags/size-m"]')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Bear/ })).toBeInTheDocument();
    // Place tags 301 to /city or /country, so even "All" never lists them.
    expect(screen.queryByRole('link', { name: /Zurich/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Places' })).not.toBeInTheDocument();
  });

  it('keeps a kind selection when search changes before the router commits it', () => {
    corpus = [...PLAIN, tag({ id: 'size', name: 'M', slug: 'size-m', entity_kind: 'attribute' })];
    const { container } = renderAt('/tags');
    const labels = screen.getByRole('button', { name: 'Labels' });
    const search = screen.getByRole('searchbox');
    act(() => {
      fireEvent.click(labels);
      fireEvent.change(search, { target: { value: 'size-m' } });
    });
    expect(labels).toHaveAttribute('aria-pressed', 'true');
    expect(search).toHaveValue('size-m');
    expect(container.querySelector('a[href="/tags/size-m"]')).toBeInTheDocument();
  });

  it.each(['grid', 'list'])(
    'keeps curated previews but suppresses imported attribute prose in %s view',
    (view) => {
      corpus = [
        tag({
          id: 'size',
          name: 'M',
          slug: 'size-m',
          entity_kind: 'attribute',
          description: 'M is the thirteenth letter of the alphabet.',
        }),
        tag({
          id: 'large',
          name: 'L',
          slug: 'size-l',
          entity_kind: 'attribute',
          short_description: 'Large clothing size',
          description: 'An unrelated encyclopedia entry.',
        }),
        tag({ description: 'An identity in gay bear culture.' }),
      ];
      renderAt(`/tags?kind=all&view=${view}`);
      expect(
        screen.queryByText('M is the thirteenth letter of the alphabet.'),
      ).not.toBeInTheDocument();
      expect(screen.queryByText('An unrelated encyclopedia entry.')).not.toBeInTheDocument();
      expect(screen.getByText('Large clothing size')).toBeInTheDocument();
      expect(screen.getByText('An identity in gay bear culture.')).toBeInTheDocument();
    },
  );

  it('counts the selected kind on the category rail rather than using whole-table totals', () => {
    corpus = [
      PLAIN[0],
      tag({
        id: 'size',
        name: 'M',
        slug: 'size-m',
        entity_kind: 'attribute',
        categories: cat('c2', 'Expression & Style', 'Identity'),
      }),
    ];
    renderAt('/tags?kind=concept');
    const rail = () =>
      within(screen.getAllByRole('navigation', { name: 'Browse Knowledge sections' })[0]);
    expect(rail().getByRole('link', { name: /Identity\s*0/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Labels' }));
    expect(rail().getByRole('link', { name: /Identity\s*1/ })).toBeInTheDocument();
  });

  it('carries no crisis strip, topic hubs or org directory', () => {
    renderAt('/tags');
    expect(screen.queryByText(/hotline/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/topic hubs/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/support organisations/i)).not.toBeInTheDocument();
  });

  it('offers all four display modes as tabs', () => {
    renderAt('/tags');
    const tabs = screen.getAllByRole('tab').map((el) => el.getAttribute('aria-label'));
    expect(tabs.join(' ')).toMatch(/Grid/);
    expect(tabs.join(' ')).toMatch(/List/);
    expect(tabs.join(' ')).toMatch(/Chips/);
    expect(tabs.join(' ')).toMatch(/Graph/);
  });

  it('narrows to one line on /tags/c/:categorySlug and drops the site-wide stats', () => {
    renderAt('/tags/c/identity');
    expect(screen.getByRole('heading', { level: 1, name: 'Identity' })).toHaveTextContent(
      /Identity/,
    );
    expect(
      within(document.getElementById('all-topics')!).getByRole('link', { name: /Drag/ }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Bear/ })).not.toBeInTheDocument();
    // The ink scale-board is site-wide; restating it on a category is a lie.
    expect(screen.queryByText(/the corpus/i)).not.toBeInTheDocument();
  });

  it('replaces taxonomy sidebar with editorial subjects and keeps section navigation', () => {
    renderAt('/tags/c/identity');
    expect(
      screen.queryByRole('navigation', { name: 'Browse Knowledge sections' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Explore by subject' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^Expression/ })).toHaveAttribute(
      'href',
      '/tags/c/expression-presentation',
    );
    expect(screen.getByRole('link', { name: 'Browse all topics' })).toHaveAttribute(
      'href',
      '/tags/c/identity#all-topics',
    );
    expect(screen.getByRole('img', { name: /Two people posing together/ })).toBeInTheDocument();
  });

  it('keeps gated and unpublished articles out of editorial starting points and subjects', () => {
    const identity = cat('c2', 'Expression & Style', 'Identity');
    corpus = [
      tag({ id: 'one', name: 'First article', slug: 'first', categories: identity }),
      tag({ id: 'two', name: 'Second article', slug: 'second', categories: identity }),
      tag({
        id: 'adult',
        name: 'Adult article',
        slug: 'adult',
        categories: identity,
        is_adult: true,
      }),
      tag({
        id: 'draft',
        name: 'Draft article',
        slug: 'draft',
        categories: identity,
        status: 'draft',
      }),
      tag({
        id: 'utility',
        name: 'Utility facet',
        slug: 'facet',
        categories: identity,
        publication_role: 'utility',
      }),
    ];
    renderAt('/tags/c/identity');
    const starters = screen.getByRole('region', { name: 'Find a starting point' });
    expect(within(starters).getByRole('link', { name: /First article/ })).toBeInTheDocument();
    expect(within(starters).getByRole('link', { name: /Second article/ })).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /Adult article|Draft article|Utility facet/ }),
    ).not.toBeInTheDocument();
  });

  it('gives child categories their own editorial heading', () => {
    renderAt('/tags/c/expression-presentation?q=drag');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Expression & Style' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Find a starting point' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Drag/ })).toBeInTheDocument();
    const navigation = screen.getByRole('navigation', { name: 'Category navigation' });
    expect(
      within(navigation)
        .getAllByRole('link', { name: /^Identity$/ })
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/tags/c/identity?q=drag']);
  });

  it('paginates category articles without window virtualization and exposes the rest', () => {
    corpus = Array.from({ length: 60 }, (_, index) =>
      tag({
        id: `article-${index}`,
        name: `Article ${index}`,
        slug: `article-${index}`,
        categories: cat('c2', 'Expression & Style', 'Identity'),
      }),
    );
    renderAt('/tags/c/identity');
    const topics = within(document.getElementById('all-topics')!);
    expect(topics.getAllByRole('link')).toHaveLength(48);
    fireEvent.click(topics.getByRole('button', { name: /Show.*more/ }));
    expect(topics.getAllByRole('link')).toHaveLength(60);
    expect(topics.queryByRole('button', { name: /Show.*more/ })).not.toBeInTheDocument();
  });

  it('allows switching category reading list to grid and back', () => {
    renderAt('/tags/c/identity');
    fireEvent.click(screen.getByText('Search the glossary', { selector: 'summary' }));
    const display = screen.getByRole('tablist', { name: 'Display' });
    expect(within(display).getByRole('tab', { name: 'List' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.click(within(display).getByRole('tab', { name: 'Grid' }));
    expect(within(display).getByRole('tab', { name: 'Grid' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    fireEvent.click(within(display).getByRole('tab', { name: 'List' }));
    expect(within(display).getByRole('tab', { name: 'List' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('puts ONLY the count in the live region, never the grid itself', () => {
    // Announcing a whole list of cards on every keystroke is what makes a live
    // region hostile with a screen reader, so the structural assertion (no
    // links inside the region) is the one that matters here. The number itself
    // is covered by the filter tests — i18next is not initialised under vitest,
    // so `t()` returns the raw default and `{{count}}` never interpolates.
    renderAt('/tags');
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent(/terms/);
    expect(within(status).queryByRole('link')).toBeNull();
    expect(within(status).queryByRole('article')).toBeNull();
  });

  it('renders only article-role tags in the glossary', () => {
    corpus = [
      tag({ id: '1', name: 'Bear', slug: 'bear', publication_role: 'article' }),
      tag({ id: '2', name: 'Blue', slug: 'color-blue', publication_role: 'utility' }),
      tag({ id: '3', name: 'Berlin', slug: 'berlin', publication_role: 'entity_redirect' }),
    ];
    renderAt('/tags');
    expect(screen.getByRole('link', { name: /Bear/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Blue/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Berlin/ })).not.toBeInTheDocument();
  });

  it('does not expose an article restored into editorial quarantine', () => {
    corpus = [
      tag({ id: '1', name: 'Bear', slug: 'bear', publication_role: 'article' }),
      tag({
        id: '2',
        name: 'Restored candidate',
        slug: 'restored-candidate',
        publication_role: 'article',
        restoration_review_required: true,
      }),
    ];
    renderAt('/tags');
    expect(screen.getByRole('link', { name: /Bear/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Restored candidate/ })).not.toBeInTheDocument();
  });

  it('filters by letter from the URL', () => {
    renderAt('/tags?letter=D');
    expect(screen.getByRole('link', { name: /Drag/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Bear/ })).not.toBeInTheDocument();
  });

  it('renders alias-only hits under their own heading, never interleaved', () => {
    // A fuzzy trigram hit must not be presented as a direct match.
    aliasHits = [{ id: '1', name: 'Bear', slug: 'bear', match_via: 'alias', match_score: 0.9 }];
    renderAt('/tags?q=ursine');
    expect(screen.getByText(/also found under other names/i)).toBeInTheDocument();
  });

  it('does not repeat a term in the alias block when it already matched directly', () => {
    aliasHits = [{ id: '1', name: 'Bear', slug: 'bear', match_via: 'alias', match_score: 0.9 }];
    renderAt('/tags?q=bear');
    expect(screen.queryByText(/also found under other names/i)).not.toBeInTheDocument();
  });

  it('shows an empty state rather than a bare page when nothing matches', () => {
    renderAt('/tags?q=zzzznotathing');
    expect(screen.getByText(/no terms match/i)).toBeInTheDocument();
  });

  it('hides 18+ terms by default, and offers an explicit way in after account resolution', async () => {
    // Behaviour change: the index did NO safe-mode filtering at all, so 18+
    // terms sat in the grid for signed-out visitors while the detail page
    // dutifully gated them.
    corpus = [...PLAIN, ADULT];
    renderAt('/tags');
    expect(screen.queryByRole('link', { name: /Puppy play/ })).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /include 18\+/i })).toBeInTheDocument();
  });

  it('shows 18+ terms when the reader opts in with ?adult=1', () => {
    corpus = [...PLAIN, ADULT];
    renderAt('/tags?adult=1');
    expect(screen.getByRole('link', { name: /Puppy play/ })).toBeInTheDocument();
  });

  it('keeps 18+ terms included for a previously affirmed reader without a URL flag', () => {
    localStorage.setItem('qg_age_affirmation', JSON.stringify({ affirmedAt: Date.now() }));
    corpus = [...PLAIN, ADULT];
    renderAt('/tags?q=puppy');
    expect(screen.getByRole('link', { name: /Puppy play/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /include 18\+/i })).not.toBeInTheDocument();
  });

  it('records shared 18+ confirmation when adult terms are included', async () => {
    corpus = [...PLAIN, ADULT];
    renderAt('/tags');
    fireEvent.click(await screen.findByRole('button', { name: /include 18\+/i }));
    expect(localStorage.getItem('qg_age_affirmation')).toBeTruthy();
  });
});
