import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KnowledgeTopics } from '../KnowledgeTopics';
import type { CentralizedTag } from '@/hooks/useCentralizedTags';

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
              { id: 'gender', slug: 'gender-identity', name: 'Gender' },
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
    <MemoryRouter initialEntries={[path]}>
      <KnowledgeTopics section="identity" />
      <Location />
    </MemoryRouter>,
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
    expect(screen.getAllByRole('link')).toHaveLength(2);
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
    expect(screen.getAllByRole('link')).toHaveLength(2);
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
