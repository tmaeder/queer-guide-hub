import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import en from '@/i18n/locales/en.json';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KnowledgeTopics } from '../KnowledgeTopics';
import type { CentralizedTag } from '@/hooks/useCentralizedTags';

const i18n = createInstance();
void i18n.init({ lng: 'en', resources: { en: { translation: en } }, initAsync: false });

const state = vi.hoisted(() => ({
  tags: [] as CentralizedTag[],
  treeUnavailable: false,
  loading: false,
  error: null as string | null,
  affirmed: false,
  checking: false,
  refreshTags: vi.fn(),
  affirm: vi.fn(),
}));
vi.mock('@/hooks/useCentralizedTags', () => ({
  useCentralizedTags: () => ({
    allTags: state.tags,
    loading: state.loading,
    error: state.error,
    refreshTags: state.refreshTags,
    categoriesTree: state.treeUnavailable
      ? []
      : [
          {
            id: 'identity',
            slug: 'identity',
            name: 'Identity',
            children: [
              {
                id: 'gender',
                slug: 'gender-identity',
                name: 'Gender',
                description: 'Gender identity and expression.',
              },
              { id: 'orientation', slug: 'sexual-orientation', name: 'Orientation' },
            ],
          },
          { id: 'sex', slug: 'sex-kink', name: 'Sex & Kink', children: [] },
        ],
  }),
}));
vi.mock('@/hooks/useAgeAffirmation', () => ({
  useAgeAffirmation: () => ({
    affirmed: state.affirmed,
    checking: state.checking,
    affirm: state.affirm,
  }),
}));
vi.mock('@/providers/SafeModeProvider', () => ({
  useSafeMode: () => ({
    isAdultCategory: (name: string) => name === 'Sex & Kink',
  }),
}));

function tag(
  id: string,
  category = 'gender-identity',
  overrides: Partial<CentralizedTag> = {},
): CentralizedTag {
  return {
    id,
    name: id,
    slug: id,
    publication_role: 'article',
    status: 'active',
    usage_count: 0,
    created_at: '',
    categories: [{ id: category, slug: category, name: category, is_primary: true }],
    ...overrides,
  };
}
function Location() {
  return <output aria-label="Current URL">{useLocation().search}</output>;
}
function show(path = '/de/knowledge/identity') {
  return render(
    <I18nextProvider i18n={i18n}>
      <MemoryRouter initialEntries={[path]}>
        <KnowledgeTopics section="identity" />
        <Location />
      </MemoryRouter>
    </I18nextProvider>,
  );
}

beforeEach(() => {
  state.tags = [tag('Nonbinary'), tag('Bisexual', 'sexual-orientation')];
  state.treeUnavailable = false;
  state.loading = false;
  state.error = null;
  state.affirmed = false;
  state.checking = false;
  vi.clearAllMocks();
});

describe('Knowledge article browsing', () => {
  it('structures visible subjects with jump links, counts, context and credited photographs', () => {
    show();
    const jump = screen.getByRole('navigation', { name: 'Jump to a subject' });
    expect(within(jump).getByRole('link', { name: /^Gender\s*\(\s*1\s*\)$/ })).toHaveAttribute(
      'href',
      '#topic-group-gender-identity',
    );
    expect(screen.getByText('Gender identity and expression.')).toBeInTheDocument();
    expect(screen.getAllByRole('img')).toHaveLength(2);
    for (const photo of screen.getAllByRole('img'))
      expect(photo).toHaveAttribute('loading', 'lazy');
    expect(screen.getAllByRole('link', { name: /Pexels$/ })).toHaveLength(2);
    const group = screen.getByRole('region', { name: 'Gender' });
    expect(within(group).getByRole('link', { name: 'Nonbinary' })).toHaveAttribute(
      'href',
      '/de/tags/Nonbinary',
    );
  });

  it('clears only embedded topic filters and preserves directory state', () => {
    render(
      <MemoryRouter
        initialEntries={[
          '/personalities?q=Alan&profession=writer&topic_q=Nonbinary&topic_group=gender-identity',
        ]}
      >
        <KnowledgeTopics section="identity" queryParam="topic_q" groupParam="topic_group" />
        <Location />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getByLabelText('Current URL')).toHaveTextContent('?q=Alan&profession=writer');
    expect(screen.getByRole('searchbox')).toHaveValue('');
    expect(screen.getByRole('combobox')).toHaveValue('');
    expect(screen.getByRole('link', { name: 'Bisexual' })).toBeInTheDocument();
  });

  it('shows every published term in large subjects without requiring expansion', () => {
    state.tags = Array.from({ length: 12 }, (_, index) =>
      tag(`Term ${String(index + 1).padStart(2, '0')}`),
    );
    const view = show('/knowledge/identity');
    for (const term of state.tags) {
      expect(screen.getByRole('link', { name: term.name })).toBeVisible();
    }
    expect(document.querySelector('details')).not.toBeInTheDocument();
    view.unmount();
    show('/knowledge/identity?q=Term');
    expect(screen.getByRole('link', { name: 'Term 12' })).toBeVisible();
  });

  it('keeps matching articles readable when the aggregate category tree is unavailable', () => {
    state.treeUnavailable = true;
    show('/knowledge/identity?q=Nonbinary&topic=gender-identity');
    expect(screen.getByRole('link', { name: 'Nonbinary' })).toBeInTheDocument();
    expect(screen.getByRole('combobox')).toHaveValue('gender-identity');
    expect(screen.queryByText(/No matching topics/)).not.toBeInTheDocument();
  });

  it('keeps an embedded topic search independent from the personality directory query', () => {
    render(
      <MemoryRouter initialEntries={['/personalities?q=Alan&topic_q=Nonbinary']}>
        <KnowledgeTopics section="identity" queryParam="topic_q" groupParam="topic_group" />
        <Location />
      </MemoryRouter>,
    );
    expect(screen.getByRole('searchbox')).toHaveValue('Nonbinary');
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Bisexual' } });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'sexual-orientation' } });
    expect(screen.getByRole('link', { name: 'Bisexual' })).toBeInTheDocument();
    expect(screen.getByLabelText('Current URL')).toHaveTextContent(
      'q=Alan&topic_q=Bisexual&topic_group=sexual-orientation',
    );
  });

  it('keeps original topic URLs and hides utility, redirected, retired and unreviewed records', () => {
    state.tags.push(
      tag('Utility', 'gender-identity', { publication_role: 'utility' }),
      tag('Person redirect', 'gender-identity', { publication_role: 'entity_redirect' }),
      tag('Deprecated', 'gender-identity', { status: 'deprecated' }),
      tag('Pending', 'gender-identity', { restoration_review_required: true }),
      tag('Person', 'gender-identity', { entity_kind: 'person' }),
      tag('Elsewhere', 'sex-kink'),
    );
    show();
    expect(
      screen.getAllByRole('link').filter((link) => link.getAttribute('href')?.includes('/tags/')),
    ).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Nonbinary' })).toHaveAttribute(
      'href',
      '/de/tags/Nonbinary',
    );
  });

  it('searches within the section and restores group and query filters from the URL', () => {
    show('/knowledge/identity?q=Non&topic=gender-identity&country=ch');
    expect(screen.getByRole('searchbox')).toHaveValue('Non');
    expect(screen.getByRole('combobox')).toHaveValue('gender-identity');
    expect(screen.queryByRole('link', { name: 'Bisexual' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: '' } });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'sexual-orientation' } });
    expect(screen.getByRole('link', { name: 'Bisexual' })).toBeInTheDocument();
    expect(screen.getByLabelText('Current URL')).toHaveTextContent('country=ch');
  });

  it('assigns an article to its primary section even with secondary cross-links', () => {
    state.tags = [
      tag('Secondary identity', 'sex-kink', {
        categories: [
          { id: 'sex', slug: 'sex-kink', name: 'Sex & Kink', is_primary: true },
          { id: 'identity', slug: 'identity', name: 'Identity', is_primary: false },
        ],
      }),
    ];
    show();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('withholds adult titles by flag and secondary category before affirmation', () => {
    state.tags = [
      tag('Explicit flag', 'gender-identity', { is_adult: true }),
      tag('Secondary adult', 'gender-identity', {
        categories: [
          { id: 'gender', slug: 'gender-identity', name: 'Gender', is_primary: true },
          { id: 'sex', slug: 'sex-kink', name: 'Sex & Kink', is_primary: false },
        ],
      }),
    ];
    const view = show();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    state.affirmed = true;
    view.rerender(
      <MemoryRouter>
        <KnowledgeTopics section="identity" />
      </MemoryRouter>,
    );
    expect(
      screen.getAllByRole('link').filter((link) => link.getAttribute('href')?.includes('/tags/')),
    ).toHaveLength(2);
  });

  it('exposes loading, retry and no-match states', () => {
    state.loading = true;
    const view = show();
    expect(screen.getByRole('status', { name: 'Loading topics…' })).toBeInTheDocument();
    state.loading = false;
    state.error = 'network';
    view.rerender(
      <MemoryRouter>
        <KnowledgeTopics section="identity" />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(state.refreshTags).toHaveBeenCalledOnce();
    view.unmount();
    state.error = null;
    show('/knowledge/identity?q=missing');
    expect(screen.getByText(/No matching topics/)).toBeInTheDocument();
  });
});
