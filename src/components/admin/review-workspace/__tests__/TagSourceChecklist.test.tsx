/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { TagSourceChecklist } from '../TagSourceChecklist';

const state = vi.hoisted(() => ({
  sources: [] as Record<string, unknown>[],
  passages: [] as Record<string, unknown>[],
  passagesError: false,
}));
vi.mock('@/hooks/useTagSources', () => ({
  useTagSources: () => ({ sources: state.sources, isLoading: false }),
  useTagPassages: () => ({ data: state.passages, isError: state.passagesError }),
}));
vi.mock('@/components/admin/TagEditorialSourcesSection', () => ({
  TagEditorialSourcesSection: () => <div>Source editor</div>,
}));

const good = {
  id: 'draft',
  source_type: 'editorial:medical',
  source_url: 'https://authority.example/current',
  claim_summary: 'Current draft medical source',
  claim_passages: ['Current sentence.'],
};

beforeEach(() => {
  state.passagesError = false;
  state.passages = [
    { text: 'Current sentence.', field: 'description' },
    { text: 'Other sentence.', field: 'long_description' },
  ];
  state.sources = [
    good,
    {
      ...good,
      id: 'legacy',
      verified_at: '2026-12-01',
      claim_summary: 'Historical source without mapping',
      claim_passages: [],
    },
    {
      ...good,
      id: 'stale',
      verified_at: '2026-12-01',
      claim_summary: 'Historical source with obsolete mapping',
      claim_passages: ['Old sentence.'],
    },
  ];
});

describe('source review readiness', () => {
  it('shows recorded complete separately from current checked/draft and unmapped evidence', () => {
    const change = vi.fn();
    const before = JSON.stringify(state.sources);
    render(
      <TagSourceChecklist tagId="tag" selected={[]} onChange={change} recordedStatus="complete" />,
    );
    const readiness = screen.getByRole('region', { name: 'Source review readiness' });
    expect(readiness).toHaveTextContent('Recorded source status: complete');
    expect(readiness).toHaveTextContent(
      'Checked current editorial sources: 0. Current draft sources: 1.',
    );
    expect(readiness).toHaveTextContent('Missing mappings: 1. Stale mappings: 1.');
    expect(readiness).toHaveTextContent('Mapped saved-entry sentences: 1 of 2.');
    expect(within(readiness).getByText('Other sentence.')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Current draft medical source' })).toBeEnabled();
    expect(
      screen.getByRole('checkbox', { name: 'Historical source without mapping' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('checkbox', { name: 'Historical source with obsolete mapping' }),
    ).toBeDisabled();
    expect(change).not.toHaveBeenCalled();
    expect(JSON.stringify(state.sources)).toBe(before);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Current draft medical source' }));
    expect(change).toHaveBeenCalledWith(['draft']);
  });

  it('fails closed if refreshing the current entry text fails, even with cached passages', async () => {
    const change = vi.fn();
    state.passagesError = true;
    render(
      <TagSourceChecklist
        tagId="tag"
        selected={['draft']}
        onChange={change}
        recordedStatus="complete"
      />,
    );
    expect(screen.getByRole('region', { name: 'Source review readiness' })).toHaveTextContent(
      'Editorial mapping readiness cannot be determined',
    );
    expect(screen.getByRole('checkbox', { name: 'Current draft medical source' })).toBeDisabled();
    await waitFor(() => expect(change).toHaveBeenCalledWith([]));
  });
});

it('opens repairs directly when no source qualifies and keeps historical status secondary', () => {
  state.sources = state.sources.slice(1);
  render(
    <TagSourceChecklist tagId="tag" selected={[]} onChange={vi.fn()} recordedStatus="complete" />,
  );
  expect(screen.getByText('No source can be confirmed yet')).toBeVisible();
  expect(screen.getByText('Source editor')).toBeVisible();
  expect(screen.getByText('complete')).not.toBeVisible();
  expect(screen.getByText('Historical source without mapping')).not.toBeVisible();
  fireEvent.click(screen.getByText('Unavailable sources (2)'));
  expect(
    screen.getByRole('checkbox', { name: 'Historical source without mapping' }),
  ).toBeDisabled();
});
