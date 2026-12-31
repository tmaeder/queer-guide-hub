import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReviewItem } from '@/hooks/useAdminReview';
import type { ReviewProposalGroup } from '@/hooks/useReviewProposalGroup';

const state = vi.hoisted(() => ({
  data: null as ReviewProposalGroup | null,
  record: {
    title: 'Berlin Pride',
    description: 'March and community festival',
    tags: ['Pride'],
  } as Record<string, unknown> | null,
  fetching: false,
  queryError: false,
  retrySuggestions: vi.fn(),
  retryContent: vi.fn(),
}));
vi.mock('@/hooks/useReviewProposalGroup', () => ({
  proposalKey: (item: ReviewItem) => `${item.queue_type}:${item.id}`,
  useReviewProposalGroup: () => ({
    data: state.data,
    isFetching: state.fetching,
    isError: state.queryError,
    refetch: state.retrySuggestions,
  }),
}));
vi.mock('@/hooks/useReviewContext', () => ({
  useReviewContext: () => ({
    data: { record: state.record },
    isFetching: false,
    refetch: state.retryContent,
  }),
}));
vi.mock('../ReviewTaskDetail', () => ({
  ReviewTaskDetail: ({ onDecision }: { onDecision: (d: unknown) => void }) => (
    <button
      onClick={() => onDecision({ action: 'approve', payload: { expected_updated_at: 'version' } })}
    >
      Repair & approve
    </button>
  ),
}));
import { ProposalGroupDetail } from '../ProposalGroupDetail';

const item = {
  id: 'group',
  queue_type: 'review-group',
  title: 'Berlin Pride',
  entity_table: 'events',
  entity_id: 'event',
  meta: {},
} as ReviewItem;
const tag = (id: string, name: string): ReviewItem => ({
  ...item,
  id,
  queue_type: 'tags',
  title: name,
  meta: { group_tag: { name } },
});
const correction = (id: string, field: string, value: string, translation = false): ReviewItem => ({
  ...item,
  id,
  queue_type: translation ? 'ai-suggestions' : 'quality-other',
  meta: {
    field,
    proposed_value: value,
    group_source: { proposed_value: translation ? { field, value } : value },
  },
});
const setup = (props: Partial<React.ComponentProps<typeof ProposalGroupDetail>> = {}) => {
  const decide = vi.fn();
  const editing = vi.fn();
  const view = render(
    <ProposalGroupDetail
      item={item}
      busy={false}
      onDecision={decide}
      onEditingChange={editing}
      onSkip={vi.fn()}
      onBack={vi.fn()}
      {...props}
    />,
  );
  return { decide, editing, ...view };
};
describe('grouped proposals', () => {
  beforeEach(() => {
    state.data = {
      item,
      spec: { kind: 'tags' },
      fingerprint: 'fresh',
      members: [tag('one', 'Dance'), tag('two', 'Community')],
    };
    state.fetching = false;
    state.queryError = false;
    vi.clearAllMocks();
    state.record = {
      title: 'Berlin Pride',
      description: 'March and community festival',
      tags: ['Pride'],
    };
  });
  it('offers only skip and explicit rejection for a place without changing the location', () => {
    state.data!.members = [
      { ...tag('vienna', 'Vienna'), meta: { group_tag: { name: 'Vienna', entity_kind: 'place' } } },
    ];
    const { decide } = setup();
    expect(screen.getByRole('status')).toHaveTextContent('location unchanged');
    expect(screen.queryByRole('button', { name: /approve/i })).toBeNull();
    expect(screen.getByRole('button', { name: 'Skip' })).toBeEnabled();
    expect(decide).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Reject place tag' }));
    expect(decide).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'reject',
        payload: { proposal_group: { fingerprint: 'fresh', selected: [], reviewed_values: {} } },
      }),
    );
  });
  it('requires explicit removal of a place before saving other tags', () => {
    state.data!.members[0].meta.group_tag = { name: 'Vienna', entity_kind: 'place' };
    const { decide } = setup();
    expect(screen.getByRole('button', { name: 'Save & approve 2 tags' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Vienna' }));
    expect(decide).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Save & approve 1 tag' }));
    expect(decide.mock.calls[0][0].payload.proposal_group.selected).toEqual(['tags:two']);
  });
  it('keeps identical links separate by evidence scope and lets a single tag be rejected directly', () => {
    state.data!.members = [tag('one', 'Dance')];
    state.data!.members[0].meta.group_source = {
      metadata: { source_url: 'https://example.org/program' },
    };
    state.record = { website: 'https://example.org/program', source_url: 'javascript:bad()' };
    const { decide } = setup();
    const proposalLinks = within(
      screen.getByRole('navigation', { name: 'Source references for Dance' }),
    ).getAllByRole('link');
    const recordLinks = within(
      screen.getByRole('navigation', { name: 'Record references' }),
    ).getAllByRole('link');
    expect(proposalLinks).toHaveLength(1);
    expect(recordLinks).toHaveLength(1);
    expect(proposalLinks[0]).toHaveAttribute('href', 'https://example.org/program');
    expect(recordLinks[0]).toHaveAttribute('href', 'https://example.org/program');
    expect(
      within(screen.getByRole('region', { name: 'Record preview' })).getByRole('link', {
        hidden: true,
      }),
    ).toHaveAttribute('href', 'https://example.org/program');
    expect(
      screen.getAllByRole('link', { hidden: true }).map((link) => link.getAttribute('href')),
    ).toEqual([
      'https://example.org/program',
      'https://example.org/program',
      'https://example.org/program',
    ]);
    expect(screen.queryByRole('button', { name: 'Remove Dance' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Reject tag' }));
    expect(decide).toHaveBeenCalledWith(expect.objectContaining({ action: 'reject' }));
  });
  it('separates exact proposal links from record references and exposes missing source copies', () => {
    state.data!.members[0].meta.group_source = {
      metadata: {
        source_url: 'https://publisher.example/program',
        title: '<script>do not render metadata</script>',
        arbitrary: 'https://private.example/not-a-source',
      },
    };
    state.data!.members[0].meta.tag_id = 'dance';
    state.data!.members.push({
      ...state.data!.members[0],
      id: 'duplicate',
      meta: { ...state.data!.members[0].meta, group_source: { metadata: {} } },
    });
    state.data!.members.push({ ...state.data!.members[0], id: 'same-url-copy' });
    state.data!.members[1].meta.group_source = {
      metadata: {
        source_url: 'javascript:alert(1)',
        sources: [{ url: 'https://secret:password@private.example/hidden' }],
      },
    };
    state.record!.website = 'https://record.example/home';
    const { decide } = setup();

    const source = screen.getByRole('navigation', { name: 'Source references for Dance' });
    const refs = screen.getByRole('navigation', { name: 'Record references' });
    expect(within(source).getByRole('link')).toHaveAttribute(
      'href',
      'https://publisher.example/program',
    );
    expect(within(source).getByRole('link')).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(refs).getByRole('link')).toHaveAttribute('href', 'https://record.example/home');
    expect(
      screen.getByText('Record references are not evidence for an individual tag.'),
    ).toBeInTheDocument();
    expect(screen.getByText('No source URL attached to 1 of 3 proposals.')).toBeInTheDocument();
    expect(screen.getByText('No source URL attached to 1 of 1 proposals.')).toBeInTheDocument();
    expect(
      screen.queryByRole('navigation', { name: 'Source references for Community' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/do not render metadata|private.example|javascript:/),
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Record preview' })).getByRole('link', {
        hidden: true,
      }),
    ).toHaveAttribute('href', 'https://record.example/home');
    expect(
      screen
        .getAllByRole('link', { hidden: true })
        .map((link) => link.getAttribute('href'))
        .sort(),
    ).toEqual([
      'https://publisher.example/program',
      'https://record.example/home',
      'https://record.example/home',
    ]);
    expect(decide).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Remove Dance' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save & approve 1 tag' }));
    expect(decide).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        action: 'approve',
        payload: {
          proposal_group: { fingerprint: 'fresh', selected: ['tags:two'], reviewed_values: {} },
        },
      }),
    );
  });

  it('keeps group rejection and selection controls unchanged for absent proposal receipts', () => {
    const { decide } = setup();
    expect(screen.getAllByText('No source URL attached to 1 of 1 proposals.')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Remove Dance' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Save & approve 2 tags' })).toBeEnabled();
    expect(decide).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Reject all' }));
    expect(decide).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        action: 'reject',
        payload: {
          proposal_group: { fingerprint: 'fresh', selected: [], reviewed_values: {} },
        },
      }),
    );
  });

  it('removes one unsuitable tag and approves remaining selection in one decision', () => {
    const { decide, editing } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Dance' }));
    expect(screen.getByText('Will be rejected')).toBeInTheDocument();
    expect(editing).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save & approve 1 tag' }));
    expect(decide).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        action: 'approve',
        payload: {
          proposal_group: { fingerprint: 'fresh', selected: ['tags:two'], reviewed_values: {} },
        },
      }),
    );
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });
  it('restores removed tags without another save button', () => {
    const { decide } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Dance' }));
    fireEvent.click(screen.getByRole('button', { name: 'Restore Dance' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save & approve 2 tags' }));
    expect(decide.mock.calls[0][0].payload.proposal_group.selected).toEqual([
      'tags:one',
      'tags:two',
    ]);
    expect(screen.queryByRole('button', { name: /^save$/i })).not.toBeInTheDocument();
  });
  it('shows repeated suggestions for the same tag once and removes all source copies together', () => {
    state.data!.members[0].meta.tag_id = 'dance';
    state.data!.members.push({ ...state.data!.members[0], id: 'duplicate' });
    const { decide } = setup();
    expect(screen.getAllByRole('button', { name: 'Remove Dance' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Dance' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save & approve 1 tag' }));
    expect(decide.mock.calls[0][0].payload.proposal_group.selected).toEqual(['tags:two']);
  });
  it('rejects all when every proposed tag is removed', () => {
    const { decide } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Dance' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Community' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reject all proposals' }));
    expect(decide.mock.calls[0][0]).toMatchObject({
      action: 'reject',
      payload: { proposal_group: { selected: [] } },
    });
  });
  it('requires an explicit choice between conflicting field values', () => {
    state.data!.spec.kind = 'fields';
    state.data!.members = [
      correction('one', 'description', 'Version A'),
      correction('two', 'description', 'Version B'),
    ];
    const { decide } = setup();
    expect(screen.getByRole('button', { name: 'Reject all proposals' })).toBeDisabled();
    fireEvent.click(screen.getAllByRole('button', { name: 'Use this version' })[1]);
    fireEvent.click(screen.getByRole('button', { name: 'Save & approve 1 change' }));
    expect(decide.mock.calls[0][0].payload.proposal_group.selected).toEqual(['quality-other:two']);
  });
  it('can keep current field value and reject both conflicting proposals', () => {
    state.data!.spec.kind = 'fields';
    state.data!.members = [
      correction('one', 'description', 'Version A'),
      correction('two', 'description', 'Version B'),
    ];
    const { decide } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Keep current value' }));
    fireEvent.click(screen.getByRole('button', { name: 'Reject all proposals' }));
    expect(decide.mock.calls[0][0].action).toBe('reject');
  });
  it('shows existing locale value and saves reviewed translations together', () => {
    state.data!.spec = { kind: 'translations', locale: 'de' };
    state.data!.members = [
      correction('one', 'title', 'Musik &amp; Tanz', true),
      correction('two', 'description', 'Fest', true),
    ];
    state.record!.title_i18n = { de: 'Alter Titel' };
    const { decide } = setup();
    expect(screen.getByText('Alter Titel')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Proposed Title (de)' })).toHaveValue(
      'Musik & Tanz',
    );
    fireEvent.change(screen.getByRole('textbox', { name: 'Proposed Description (de)' }), {
      target: { value: 'Gemeinschaftsfest' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save & approve 2 changes' }));
    expect(decide.mock.calls[0][0].payload.proposal_group.reviewed_values).toEqual({
      'ai-suggestions:one': 'Musik & Tanz',
      'ai-suggestions:two': 'Gemeinschaftsfest',
    });
  });
  it('preserves selection when approval fails', () => {
    const { rerender, decide } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Dance' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save & approve 1 tag' }));
    rerender(
      <ProposalGroupDetail
        item={item}
        busy={false}
        error="Native source refused"
        onDecision={decide}
        onSkip={vi.fn()}
        onBack={vi.fn()}
      />,
    );
    expect(screen.getByRole('alert')).toHaveTextContent('Native source refused');
    expect(screen.getByRole('button', { name: 'Restore Dance' })).toBeInTheDocument();
  });
  it('discards local choices before moving on without saving', () => {
    const { decide, editing } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Dance' }));
    expect(screen.getByRole('button', { name: 'Skip' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(screen.getByRole('button', { name: 'Save & approve 2 tags' })).toBeEnabled();
    expect(editing).toHaveBeenLastCalledWith(false);
    expect(decide).not.toHaveBeenCalled();
  });
  it('can discard local choices and skip even when refreshing failed', () => {
    const { rerender, decide, editing } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Dance' }));
    state.queryError = true;
    rerender(
      <ProposalGroupDetail
        item={item}
        busy={false}
        onDecision={decide}
        onEditingChange={editing}
        onSkip={vi.fn()}
        onBack={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: 'Discard changes' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(screen.getByRole('button', { name: 'Skip' })).toBeEnabled();
    expect(editing).toHaveBeenLastCalledWith(false);
  });
  it('keeps edited translation text when the source changes and requires an explicit reload', () => {
    state.data!.spec = { kind: 'translations', locale: 'de' };
    state.data!.members = [correction('one', 'title', 'Original proposal', true)];
    const { rerender, decide, editing } = setup();
    fireEvent.change(screen.getByRole('textbox', { name: 'Proposed Title (de)' }), {
      target: { value: 'Reviewed draft' },
    });
    state.data = {
      ...state.data!,
      fingerprint: 'changed',
      members: [correction('one', 'title', 'New source proposal', true)],
    };
    rerender(
      <ProposalGroupDetail
        item={item}
        busy={false}
        onDecision={decide}
        onEditingChange={editing}
        onSkip={vi.fn()}
        onBack={vi.fn()}
      />,
    );
    expect(screen.getByRole('textbox', { name: 'Proposed Title (de)' })).toHaveValue(
      'Reviewed draft',
    );
    expect(screen.getByRole('button', { name: 'Save & approve 1 change' })).toBeDisabled();
    expect(screen.getByRole('alert')).toHaveTextContent('Your draft is kept');
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(screen.getByRole('textbox', { name: 'Proposed Title (de)' })).toHaveValue(
      'New source proposal',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Save & approve 1 change' }));
    expect(decide.mock.calls[0][0].payload.proposal_group.fingerprint).toBe('changed');
  });
  it('blocks approval while refreshing or without readable target', () => {
    state.fetching = true;
    setup();
    expect(screen.getByRole('button', { name: 'Save & approve 2 tags' })).toBeDisabled();
  });
  it('blocks cached suggestions after a refresh failure and offers an inline retry', () => {
    state.queryError = true;
    setup();
    expect(screen.getByRole('button', { name: 'Save & approve 2 tags' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Retry suggestions' }));
    expect(state.retrySuggestions).toHaveBeenCalledOnce();
  });
  it('explains an unavailable target and offers an inline retry', () => {
    state.record = null;
    setup();
    expect(screen.getByRole('alert')).toHaveTextContent('Content preview is unavailable');
    expect(screen.getByRole('button', { name: 'Save & approve 2 tags' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Retry content preview' }));
    expect(state.retryContent).toHaveBeenCalledOnce();
  });
  it('keeps malformed numeric HTML entities editable instead of crashing the review', () => {
    state.data!.spec = { kind: 'translations', locale: 'de' };
    state.data!.members = [correction('one', 'title', '&#999999999999;', true)];
    setup();
    expect(screen.getByRole('textbox', { name: 'Proposed Title (de)' })).toHaveValue(
      '&#999999999999;',
    );
  });
  it('requires actual translation text instead of approving a malformed object value', () => {
    state.data!.spec = { kind: 'translations', locale: 'de' };
    state.data!.members = [
      {
        ...correction('one', 'title', '', true),
        meta: {
          field: 'title',
          group_source: { proposed_value: { field: 'title', value: { invalid: 'translation' } } },
        },
      },
    ];
    setup();
    expect(screen.getByRole('textbox', { name: 'Proposed Title (de)' })).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Save & approve 1 change' })).toBeDisabled();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Enter a translation, or remove this proposal.',
    );
  });
  it('moves directly to the next review when another reviewer already closed this group', () => {
    state.data = null;
    const skip = vi.fn();
    setup({ onSkip: skip });
    fireEvent.click(screen.getByRole('button', { name: 'Next review' }));
    expect(skip).toHaveBeenCalledOnce();
  });
  it('reuses native repair flow once for repeated findings', () => {
    state.data!.spec.kind = 'findings';
    state.data!.members = [
      correction('one', 'description', 'Finding'),
      correction('two', 'description', 'Finding'),
    ];
    const { decide } = setup();
    fireEvent.click(screen.getByRole('button', { name: 'Repair & approve' }));
    expect(decide.mock.calls[0][0].payload).toMatchObject({
      expected_updated_at: 'version',
      proposal_group: { selected: ['quality-other:one', 'quality-other:two'] },
    });
    expect(
      within(screen.getByText(/2 identical findings/).parentElement!).getAllByRole('button'),
    ).toHaveLength(1);
  });
});
