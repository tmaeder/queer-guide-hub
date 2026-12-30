import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Routes, Route } from 'react-router';
import { SafeModeProvider } from '@/providers/SafeModeProvider';
import { useEffect, type ReactNode } from 'react';

const useMeta = vi.fn();
vi.mock('@/hooks/useMeta', () => ({ useMeta: (o: unknown) => useMeta(o) }));

// The not-found branch renders GatedDetailFallback, which reads useAuth (it
// only probes for a gated row when nobody is signed in) — and useAuth THROWS
// outside an AuthProvider. Signed-out is the interesting state here anyway:
// it is the only one that can be shown a term that does not appear to exist.
// Same mock as EventDetail.test.tsx / QueerVillageDetail.test.tsx.
// Mutable so one case can assert the SIGNED-IN path, where the gate query is
// disabled and must not leave the title stuck on "Loading".
let authUser: { id: string } | null = null;
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: authUser, session: null, loading: false }),
}));

// `gated_entity_exists` for the tag branch. Default: nothing is gated, so the
// existing not-found cases keep asserting the not-found UI.
let gatedSlugs: string[] = [];
const gatedRpc = vi.fn();
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedRpc: (fn: string, args: Record<string, unknown>) => {
    gatedRpc(fn, args);
    return Promise.resolve({
      data: fn === 'gated_entity_exists' && gatedSlugs.includes(String(args.p_slug)),
      error: null,
    });
  },
}));

let tagRow: Record<string, unknown> | null = null;
const fetchTagWithCategories = vi.fn(() => Promise.resolve(tagRow));
vi.mock('@/hooks/usePageFetchers', () => ({
  fetchTagWithCategories: () => fetchTagWithCategories(),
}));

let usage: Record<string, number> | null = null;
vi.mock('@/hooks/useTagUsageBreakdown', async () => {
  const actual = await vi.importActual<typeof import('@/hooks/useTagUsageBreakdown')>(
    '@/hooks/useTagUsageBreakdown',
  );
  return { ...actual, useTagUsageBreakdown: () => ({ data: usage }) };
});

let tagReferences: { source_type: string; source_url: string }[] = [];
let substanceInteractions: Record<string, unknown>[] = [];
vi.mock('@/hooks/useTagRelationships', () => ({
  useSimilarTags: () => ({ data: [] }),
  useTagOntologyNetwork: () => ({ data: { lines: [], narrower: [], related: [] } }),
  useTagReferenceLinks: () => ({ data: tagReferences }),
  // Added when the interaction band landed. A partial mock of this module is
  // why the whole suite broke last time an export was added here — every hook
  // TagDetail imports from it has to be present.
  useSubstanceInteractions: () => ({ data: substanceInteractions }),
}));
vi.mock('@/hooks/useTagContent', () => ({
  useTagContent: () => ({ data: null, isLoading: true }),
  useCatalogueKnowledgeLinks: () => ({ data: [] }),
  useCatalogueKnowledgeLinkPages: () => ({}),
}));
vi.mock('@/hooks/useTagAliases', () => ({ useTagAliases: () => ({ aliases: [] }) }));
vi.mock('@/components/tags/FollowTagButton', () => ({
  FollowTagButton: () => <button>Follow</button>,
}));

vi.mock('@/components/admin/AdminEditButton', () => ({
  AdminEditButton: (p: { contentType: string; contentId: string; exportable?: boolean }) => (
    <div
      data-testid="admin-edit"
      data-type={p.contentType}
      data-id={p.contentId}
      data-exportable={String(Boolean(p.exportable))}
    />
  ),
}));

import TagDetail from '../TagDetail';
import {
  BreadcrumbProvider,
  useBreadcrumbState,
  type BreadcrumbItem,
} from '@/contexts/BreadcrumbContext';

const BASE = {
  id: 't1',
  name: 'Bear',
  slug: 'bear',
  description: 'A term of endearment.',
  usage_count: 5,
  created_at: '2026-01-01',
  updated_at: '2026-02-01',
  seo_indexable: true,
  entity_kind: 'concept',
  categories: [
    {
      id: 'c1',
      name: 'Slang & Terminology',
      slug: 'slang-terminology',
      is_primary: true,
      level: 1,
      parent_name: 'Community & Culture',
      parent_slug: 'community-culture',
    },
  ],
};

const wrap = ({ children }: { children: ReactNode }) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return (
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/tags/bear']}>
        <SafeModeProvider>{children}</SafeModeProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
};

const renderPage = () =>
  render(
    <Routes>
      <Route path="/tags/:tagName" element={<TagDetail />} />
    </Routes>,
    { wrapper: wrap },
  );

const lastMeta = () => useMeta.mock.calls.at(-1)?.[0] as Record<string, unknown>;

// The trail is published to a context the global BreadcrumbBar reads from
// LayoutShell, which this route does not mount — so read the context directly
// rather than asserting on chrome that is not in the tree.
let publishedTrail: BreadcrumbItem[] | null = null;
function TrailProbe() {
  const trail = useBreadcrumbState();
  // Captured in an effect, not during render: `react-hooks/globals` is an
  // error here, and a render-phase write is a side effect either way.
  useEffect(() => {
    publishedTrail = trail;
  }, [trail]);
  return null;
}

const renderWithTrail = () =>
  render(
    <BreadcrumbProvider>
      <Routes>
        <Route path="/tags/:tagName" element={<TagDetail />} />
      </Routes>
      <TrailProbe />
    </BreadcrumbProvider>,
    { wrapper: wrap },
  );

beforeEach(() => {
  useMeta.mockClear();
  gatedRpc.mockClear();
  fetchTagWithCategories.mockClear();
  gatedSlugs = [];
  authUser = null;
  tagReferences = [];
  substanceInteractions = [];
  tagRow = { ...BASE };
  usage = {
    venue_count: 2,
    event_count: 0,
    news_count: 3,
    post_count: 0,
    group_count: 0,
    marketplace_count: 0,
    content_count: 0,
    usage_count: 5,
  };
  localStorage.clear();
});

describe('TagDetail — SEO', () => {
  it('preserves an incoming chart fragment while the age gate is displayed', async () => {
    window.history.replaceState(null, '', '/tags/bear#chemsex-wheel');
    tagRow = {
      ...BASE,
      categories: [
        {
          id: 'c9',
          name: 'Practices & Play',
          is_primary: true,
          level: 1,
          parent_name: 'Sexuality & Kink',
        },
      ],
    };
    try {
      renderPage();
      await screen.findByRole('heading', { name: 'Adult content ahead' });
      expect(window.location.hash).toBe('#chemsex-wheel');
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });
  it('canonical and JSON-LD url agree, and both point at /tags', async () => {
    // The defect this exists for: both used to say `/resources/<slug>`, which
    // public/_redirects 301s to `/tags/<slug>` — so every glossary page
    // declared a canonical pointing at a redirect and cancelled its own
    // indexing. Asserted against EACH OTHER, not against a literal, so the two
    // can never drift apart again.
    renderPage();
    await waitFor(() => expect(lastMeta()?.canonicalPath).toBe('/tags/bear'));
    const jsonLd = lastMeta().jsonLd as Record<string, unknown>;
    expect(jsonLd.url).toBe(`https://queer.guide${lastMeta().canonicalPath}`);
    expect(JSON.stringify(lastMeta())).not.toContain('/resources/');
  });

  it('points the DefinedTermSet at the live glossary index', async () => {
    renderPage();
    await waitFor(() => expect(lastMeta()?.jsonLd).toBeTruthy());
    const set = (lastMeta().jsonLd as Record<string, Record<string, string>>).inDefinedTermSet;
    expect(set.url).toBe('https://queer.guide/tags');
  });

  it('marks a non-indexable tag noindex', async () => {
    tagRow = { ...BASE, seo_indexable: false };
    renderPage();
    await waitFor(() => expect(lastMeta()?.noIndex).toBe(true));
  });

  it('marks an adult tag noindex even when it is indexable', async () => {
    tagRow = {
      ...BASE,
      categories: [
        {
          id: 'c9',
          name: 'Practices & Play',
          is_primary: true,
          level: 1,
          parent_name: 'Sexuality & Kink',
        },
      ],
    };
    renderPage();
    await waitFor(() => expect(lastMeta()?.noIndex).toBe(true));
  });

  it('leaves an ordinary tag indexable', async () => {
    renderPage();
    await waitFor(() => expect(lastMeta()?.canonicalPath).toBe('/tags/bear'));
    expect(lastMeta().noIndex).toBe(false);
  });
});

describe('TagDetail — page', () => {
  it('routes utility vocabulary to tag search without rendering an article', async () => {
    tagRow = { ...BASE, publication_role: 'utility' };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/tags/bear']}>
          <SafeModeProvider>
            <Routes>
              <Route path="/tags/:tagName" element={<TagDetail />} />
              <Route path="/search" element={<div data-testid="tag-search-route" />} />
            </Routes>
          </SafeModeProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId('tag-search-route')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: 'Bear' })).not.toBeInTheDocument();
  });

  it('routes person redirects to the canonical personality page', async () => {
    tagRow = { ...BASE, publication_role: 'entity_redirect', entity_kind: 'person' };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/tags/bear']}>
          <SafeModeProvider>
            <Routes>
              <Route path="/tags/:tagName" element={<TagDetail />} />
              <Route
                path="/personalities/:slug"
                element={<div data-testid="personality-route" />}
              />
            </Routes>
          </SafeModeProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId('personality-route')).toBeInTheDocument();
  });

  it('uses the reviewed canonical path for non-person entity redirects', async () => {
    tagRow = {
      ...BASE,
      publication_role: 'entity_redirect',
      canonical_entity_type: 'organization',
      canonical_entity_path: '/organizations/act-up',
    };
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/tags/bear']}>
          <SafeModeProvider>
            <Routes>
              <Route path="/tags/:tagName" element={<TagDetail />} />
              <Route
                path="/organizations/:slug"
                element={<div data-testid="organization-route" />}
              />
            </Routes>
          </SafeModeProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(await screen.findByTestId('organization-route')).toBeInTheDocument();
  });

  it('redirects a place tag without rendering a false 404 or probing the gate', async () => {
    tagRow = null;
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/tags/kreuzberg']}>
          <SafeModeProvider>
            <Routes>
              <Route path="/tags/:tagName" element={<TagDetail />} />
              <Route path="/villages/:slug" element={<div data-testid="village-route" />} />
            </Routes>
          </SafeModeProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(screen.queryByTestId('tag-not-found')).not.toBeInTheDocument();
    expect(await screen.findByTestId('village-route')).toBeInTheDocument();
    expect(fetchTagWithCategories).not.toHaveBeenCalled();
    expect(gatedRpc).not.toHaveBeenCalled();
  });

  it('offers the admin menu with record export for the tag', async () => {
    renderPage();
    const menu = await screen.findByTestId('admin-edit');
    expect(menu.dataset.type).toBe('unified_tags');
    expect(menu.dataset.id).toBe('t1');
    expect(menu.dataset.exportable).toBe('true');
  });

  it('renders the term in the masthead with its human-readable classification', async () => {
    tagRow = { ...BASE, entity_kind: 'practice' };
    renderPage();
    expect(await screen.findByRole('heading', { level: 1, name: 'Bear' })).toBeInTheDocument();
    expect(screen.getByText('Practice')).toBeInTheDocument();
    expect(screen.getAllByText(BASE.description)).toHaveLength(1);
    const related = screen.getByRole('link', { name: 'More terms in this topic' });
    expect(related.getAttribute('href')).toBe('/tags/c/slang-terminology');
  });

  // `concept` is the default kind for an unclassified row, so a chip reading
  // "CONCEPT" carried no information on most of the glossary.
  it('omits the status chip for the default `concept` kind', async () => {
    renderPage();
    await screen.findByRole('heading', { level: 1, name: 'Bear' });
    expect(screen.queryByText('Concept')).not.toBeInTheDocument();
  });

  it('omits the status chip for an unknown entity_kind rather than printing the raw enum', async () => {
    tagRow = { ...BASE, entity_kind: 'something_new' };
    renderPage();
    await screen.findByRole('heading', { level: 1, name: 'Bear' });
    expect(screen.queryByText('something_new')).not.toBeInTheDocument();
  });

  it('builds stations only for bands that have content', async () => {
    renderPage();
    await screen.findByRole('heading', { level: 1, name: 'Bear' });
    const nav = screen.getByRole('navigation', { name: /^Sections$/i });
    expect(nav).toHaveTextContent(/Venues/);
    expect(nav).toHaveTextContent(/News/);
    // Zero-count bands must not become dead stations.
    expect(nav).not.toHaveTextContent(/Events/);
    expect(nav).not.toHaveTextContent(/Shop/);
  });

  it('renders the content note synchronously, while linked content is still loading', async () => {
    // The crisis-surface rule that carries over: a failed or slow fetch must not
    // be able to blank a safety block. useTagContent is mocked as permanently
    // loading here on purpose.
    tagRow = { ...BASE, is_sensitive: true, sensitive_topics: ['self-harm'] };
    renderPage();
    expect(await screen.findByRole('note')).toBeInTheDocument();
    expect(screen.getByText('self harm')).toBeInTheDocument();
  });

  it('puts the synchronous content note before a credited cover and its actions', async () => {
    tagRow = {
      ...BASE,
      slug: 'communication',
      name: 'Communication',
      long_description: 'Talk openly about your boundaries.',
      image_url: null,
      is_sensitive: true,
      sensitive_topics: ['self-harm'],
    };
    const { container } = renderPage();
    const note = await screen.findByRole('note');
    const cover = container.querySelector('.knowledge-topic .knowledge-cover')!;
    expect(cover).toContainElement(
      screen.getByRole('heading', { level: 1, name: 'Communication' }),
    );
    expect(cover.querySelector('img')).not.toBeNull();
    expect(cover.querySelector('figcaption a')).toHaveAttribute(
      'href',
      expect.stringContaining('pexels.com/photo/'),
    );
    expect(note.compareDocumentPosition(cover) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(
      note.compareDocumentPosition(screen.getByRole('button', { name: 'Follow' })) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('spends no --destructive on the content note', async () => {
    // Red is reserved for danger to the reader. A note about a topic they chose
    // to open does not qualify, and spending red here devalues it elsewhere.
    tagRow = { ...BASE, is_sensitive: true };
    renderPage();
    const note = await screen.findByRole('note');
    expect(note.className).not.toMatch(/destructive/);
  });

  it('shows no content note on an ordinary term', async () => {
    renderPage();
    await screen.findByRole('heading', { level: 1, name: 'Bear' });
    expect(screen.queryByRole('note')).not.toBeInTheDocument();
  });

  it('404s on an unknown slug instead of falling back to the index', async () => {
    tagRow = null;
    renderPage();
    expect(await screen.findByTestId('tag-not-found')).toBeInTheDocument();
  });

  // `unified_tags_public_gated_read` withholds a sensitive term from anon until
  // an editor reviews it, so `fetchTagWithCategories` returns null for a term
  // that plainly exists — 101 active tags on prod 2026-09-03, every one of them
  // telling a signed-out reader "Nothing in the glossary is filed under
  // /footjob" while a signed-in reader read the entry in full. The row being
  // withheld is right; calling it absent is not.
  it('offers a sign-in gate, not "no such term", for a gated term', async () => {
    tagRow = null;
    gatedSlugs = ['bear'];
    renderPage();
    expect(
      await screen.findByRole('heading', { name: /sign in to view this term/i }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('tag-not-found')).not.toBeInTheDocument();
    expect(gatedRpc).toHaveBeenCalledWith('gated_entity_exists', {
      p_entity_type: 'tag',
      p_slug: 'bear',
    });
  });

  it('does not borrow the high-risk-destination copy for a glossary term', async () => {
    // The venue/event gate explains a criminalising jurisdiction. Reusing it
    // here would tell a reader that a kink term is a dangerous place to travel:
    // false, and alarming in the one register this site must not get wrong.
    tagRow = null;
    gatedSlugs = ['bear'];
    renderPage();
    await screen.findByRole('heading', { name: /sign in to view this term/i });
    expect(screen.queryByText(/heightened legal risk/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/this place/i)).not.toBeInTheDocument();
  });

  it('keeps the gate out of the index — a sign-in wall is not indexable', async () => {
    tagRow = null;
    gatedSlugs = ['bear'];
    renderPage();
    await screen.findByRole('heading', { name: /sign in to view this term/i });
    await waitFor(() => expect(lastMeta()?.noIndex).toBe(true));
  });

  // The <title> is the reader's tab, bookmark and history entry. Titling a
  // gated term "No such term" is the same denial the page body stopped making:
  // observed on prod 2026-09-04 with the heading reading "Sign in to view this
  // term" and the tab reading "No such term | Queer Guide".
  it('titles a gated term as the gate, not as a 404', async () => {
    tagRow = null;
    gatedSlugs = ['bear'];
    renderPage();
    await screen.findByRole('heading', { name: /sign in to view this term/i });
    await waitFor(() => expect(lastMeta()?.title).toMatch(/sign in to view this term/i));
  });

  it('still titles a genuinely missing term "No such term"', async () => {
    // The other half of the pair. Without it the case above passes on a build
    // that titles EVERY dead glossary URL as a sign-in gate, which would be a
    // worse lie than the one being fixed.
    tagRow = null;
    gatedSlugs = [];
    renderPage();
    await screen.findByTestId('tag-not-found');
    await waitFor(() => expect(lastMeta()?.title).toBe('No such term'));
  });

  it('does not strand a SIGNED-IN reader on "Loading" for a missing term', async () => {
    // React Query v5 keeps a DISABLED query at status 'pending' forever, and
    // the gate query is disabled for every signed-in reader. Keying the title
    // on `isPending` alone therefore pins their 404 to "Loading" permanently —
    // caught here, not in review. `fetchStatus !== 'idle'` is the real
    // in-flight test.
    authUser = { id: 'u1' };
    tagRow = null;
    gatedSlugs = ['bear']; // would be gated IF asked — but signed-in never asks
    renderPage();
    await screen.findByTestId('tag-not-found');
    await waitFor(() => expect(lastMeta()?.title).toBe('No such term'));
    expect(lastMeta()?.title).not.toMatch(/loading/i);
    expect(gatedRpc).not.toHaveBeenCalled();
  });

  it('noindexes an unknown slug and does not title it "Loading"', async () => {
    // The meta memo used to branch on `!tag` alone, which conflated "still
    // loading" with "no such tag": a dead URL shipped `<title>Loading</title>`
    // and — because `noIndex` lived only on the resolved-tag branch — NO robots
    // tag at all, while `useMeta` still emitted a self-referential canonical.
    // That is an indexable soft 404, the shape that got merged slugs indexed
    // before they were 301'd. The canonical cannot be suppressed through
    // `useMeta`, so `noIndex` is the assertion that matters here.
    tagRow = null;
    renderPage();
    await screen.findByTestId('tag-not-found');
    await waitFor(() => expect(lastMeta()?.noIndex).toBe(true));
    expect(lastMeta()?.title).toBe('No such term');
    expect(lastMeta()?.title).not.toMatch(/loading/i);
  });

  it('cites an external source by host, and links out to it', async () => {
    // The label is derived from the URL rather than printed from
    // `claim_summary`, so an unvetted row cannot put prose on the page.
    tagReferences = [
      { source_type: 'editorial', source_url: 'https://en.saferparty.ch/substanzen/mdma' },
    ];
    renderPage();
    expect(await screen.findByText('en.saferparty.ch')).toBeInTheDocument();
    const shortcut = screen.getByRole('link', { name: 'Sources and references' });
    expect(shortcut.getAttribute('href')).toBe('#term-sources');
    expect(document.getElementById('term-sources')?.textContent).toContain('en.saferparty.ch');
    const link = screen
      .getAllByRole('link')
      .find((a) => a.getAttribute('href') === 'https://en.saferparty.ch/substanzen/mdma');
    expect(link).toBeDefined();
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
  });

  it('renders no Elsewhere card when a tag has neither wiki links nor sources', async () => {
    // The card must not appear empty: BASE carries no wikipedia_url/wikidata_id
    // and tagReferences is reset to [] in beforeEach.
    renderPage();
    await screen.findByRole('heading', { level: 1, name: 'Bear' });
    expect(screen.queryByText(/Elsewhere/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Sources and references' })).toBeNull();
  });
});

describe('TagDetail — breadcrumbs', () => {
  // The defect: the SUB-category crumb ("Fetishes" on /tags/denim-play) was the
  // one link in the trail that was never a link — it carried a label and no
  // href while its parent and the glossary root both linked. `/tags/c/:slug`
  // resolves child slugs too (TagsIndex scans each parent's children), so the
  // destination existed the whole time.
  it('links every crumb above the term itself', async () => {
    renderWithTrail();
    await screen.findByRole('heading', { level: 1, name: 'Bear' });
    await waitFor(() => expect(publishedTrail?.length).toBeGreaterThan(2));
    const trail = publishedTrail ?? [];
    expect(trail.map((c) => c.href)).toEqual([
      '/tags',
      '/knowledge/culture-community',
      '/tags/c/slang-terminology',
      undefined,
    ]);
    // The property, not the list: only the term itself — the page you are on —
    // may be unreachable.
    expect(trail.slice(0, -1).every((c) => Boolean(c.href))).toBe(true);
  });

  it('leaves the sub-category unlinked when the row carries no slug', async () => {
    tagRow = {
      ...BASE,
      categories: [{ ...BASE.categories[0], slug: undefined }],
    };
    renderWithTrail();
    await screen.findByRole('heading', { level: 1, name: 'Bear' });
    await waitFor(() => expect(publishedTrail?.length).toBeGreaterThan(2));
    // Positive control for the test above: a missing slug must yield no href
    // rather than `/tags/c/undefined`, which is a soft 404.
    expect(publishedTrail?.[2].href).toBeUndefined();
  });
});

describe('TagDetail — topic path and navigation layers', () => {
  it('names a top-level topic everywhere it links to it', async () => {
    tagRow = {
      ...BASE,
      categories: [
        {
          id: 'c0',
          name: 'Community & Culture',
          slug: 'community-culture',
          is_primary: true,
          level: 0,
        },
      ],
    };
    renderWithTrail();
    await screen.findByRole('heading', { level: 1, name: 'Bear' });
    await waitFor(() => expect(publishedTrail?.length).toBe(3));
    expect(publishedTrail?.[1].href).toBe('/tags/c/community-culture');
    expect(
      screen.getByRole('link', { name: 'More terms in this topic' }).getAttribute('href'),
    ).toBe('/tags/c/community-culture');
  });

  it('links each segment of the Topic fact to its own topic page', async () => {
    renderPage();
    await screen.findByRole('heading', { level: 1, name: 'Bear' });
    const hrefs = screen
      .getAllByRole('link')
      .map((a) => a.getAttribute('href'))
      .filter((h) => h?.startsWith('/tags/c/'));
    expect(hrefs).toContain('/tags/c/community-culture');
    expect(hrefs).toContain('/tags/c/slang-terminology');
  });

  it('does not repeat the tagged-items total as a fact', async () => {
    renderPage();
    await screen.findByRole('heading', { level: 1, name: 'Bear' });
    expect(screen.queryByText('Tagged items')).toBeNull();
  });

  it('groups onward exploration under one labelled region', async () => {
    renderPage();
    await screen.findByRole('heading', { level: 1, name: 'Bear' });
    expect(screen.getByRole('region', { name: 'Explore from here' })).toBeInTheDocument();
  });

  it('adds no Explore region when nothing carries the tag', async () => {
    usage = {
      venue_count: 0,
      event_count: 0,
      news_count: 0,
      post_count: 0,
      group_count: 0,
      marketplace_count: 0,
      content_count: 0,
      usage_count: 0,
    };
    renderPage();
    await screen.findByRole('heading', { level: 1, name: 'Bear' });
    expect(screen.queryByRole('region', { name: 'Explore from here' })).toBeNull();
  });
});

describe('Editorial topic layout', () => {
  it('omits the reading tile for a definition without article text or extra sections', async () => {
    usage = null;
    const { container } = renderPage();
    await screen.findByRole('heading', { level: 1, name: 'Bear' });
    expect(screen.getByText('A term of endearment.')).toBeInTheDocument();
    expect(container.querySelector('.knowledge-topic-reading')).toBeNull();
  });

  it('keeps evidence after article text and before onward exploration', async () => {
    tagRow = {
      ...BASE,
      long_description: '<h2>Understanding the term</h2><p>Published article.</p>',
    };
    const { container } = renderPage();
    await screen.findByRole('heading', { level: 1, name: 'Bear' });
    const article = container.querySelector('#about')!;
    const sources = container.querySelector('#term-sources')!;
    const exploration = screen.getByRole('region', { name: 'Explore from here' });
    expect(
      article.compareDocumentPosition(sources) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      sources.compareDocumentPosition(exploration) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(sources).toContainElement(
      screen.getByRole('heading', { name: 'Sources and references' }),
    );
    expect(container.querySelector('.knowledge-bento-pack')).toBeNull();
  });
});

describe('Article photography', () => {
  it('never borrows a category or section photo for an unmatched article', async () => {
    tagRow = {
      ...BASE,
      slug: 'unmatched-article',
      name: 'Unmatched article',
      image_url: null,
      categories: [
        {
          id: 'drag',
          name: 'Drag',
          slug: 'drag-performance',
          is_primary: true,
          level: 1,
          parent_name: null,
        },
      ],
    };
    const { container } = renderPage();
    await screen.findByRole('heading', { level: 1, name: 'Unmatched article' });
    expect(container.querySelector('.knowledge-cover')).toBeNull();
  });

  it("a term's own published photo wins over the shared article photo", async () => {
    tagRow = {
      ...BASE,
      slug: 'communication',
      name: 'Communication',
      long_description: 'Talk openly about what feels right for you.',
      image_url: 'https://example.com/own-photo.jpg',
      image_alt: 'Two mugs on a table.',
      image_source: 'wikimedia',
      image_license: 'CC BY-SA 4.0',
      image_attribution: 'Someone',
      image_explicit: false,
    };
    const { container } = renderPage();
    await screen.findByRole('heading', { level: 1, name: 'Communication' });
    const srcs = [...container.querySelectorAll('img')].map((i) => i.getAttribute('src') ?? '');
    expect(srcs.some((s) => s.includes('own-photo.jpg'))).toBe(true);
    expect(srcs.some((s) => s.includes('/images/knowledge/topics/communication'))).toBe(false);
  });

  it('pairs the credited photograph with the introduction when the term has no photo of its own', async () => {
    tagRow = {
      ...BASE,
      slug: 'communication',
      name: 'Communication',
      long_description: 'Talk openly about what feels right for you.',
      image_url: null,
    };
    const { container } = renderPage();
    await screen.findByRole('heading', { level: 1, name: 'Communication' });
    const image = container.querySelector('#photo img')!;
    expect(image).toHaveAttribute('src', '/images/knowledge/topics/communication.webp');
    expect(image).toHaveAttribute('loading', 'eager');
    expect(image.closest('figure')).toContainElement(container.querySelector('h1'));
    expect(container.querySelector('#photo figcaption a')).toHaveAttribute(
      'href',
      expect.stringContaining('pexels.com/photo/'),
    );
    expect(container.querySelectorAll('#photo')).toHaveLength(1);
    const about = container.querySelector('#about')!;
    expect(image.compareDocumentPosition(about) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const stations = screen.getByRole('navigation', { name: /^Sections$/i });
    expect(stations).toHaveTextContent(/About/);
    expect(stations).not.toHaveTextContent('Photograph');
    expect(
      screen.getByRole('navigation', { name: 'Related guides and resources' }),
    ).toContainElement(
      within(screen.getByRole('navigation', { name: 'Related guides and resources' })).getByRole(
        'link',
        { name: 'Sex & relationships' },
      ),
    );
  });

  it.each(['bondage', 'sex-toy'])('keeps %s media behind the existing adult gate', async (slug) => {
    tagRow = {
      ...BASE,
      slug,
      name: slug,
      categories: [
        {
          id: 'adult',
          name: 'Practices & Play',
          is_primary: true,
          level: 1,
          parent_name: 'Sexuality & Kink',
        },
      ],
    };
    const { container } = renderPage();
    await screen.findByRole('heading', { name: 'Adult content ahead' });
    expect(container.querySelector('#photo')).not.toBeInTheDocument();
    expect(container.querySelector('img[src*="/images/knowledge/"]')).not.toBeInTheDocument();
    expect(container.querySelector('video')).not.toBeInTheDocument();
  });
});
