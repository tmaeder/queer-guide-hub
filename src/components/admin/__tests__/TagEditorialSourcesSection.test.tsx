/**
 * @vitest-environment jsdom
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const { state } = vi.hoisted(() => ({
  state: { sources: [] as unknown[], save: vi.fn(), review: vi.fn(), remove: vi.fn() },
}));
vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
vi.mock('@/hooks/useTagSources', async (original) => ({
  ...(await original<typeof import('@/hooks/useTagSources')>()),
  useTagSources: () => ({
    sources: state.sources,
    isLoading: false,
    saveEditorial: { mutateAsync: state.save, isPending: false },
    reviewEditorial: { mutateAsync: state.review, isPending: false },
    deleteEditorial: { mutateAsync: state.remove, isPending: false },
  }),
  useTagPassages: () => ({
    data: [{ field: 'Description', text: 'Found in tea.' }],
    isLoading: false,
    isError: false,
  }),
}));

import { TagEditorialSourcesSection } from '../TagEditorialSourcesSection';
import { entryPassages } from '@/lib/tags/entryPassages';

const src = (patch: object) => ({
  id: 's1',
  source_type: 'editorial:import',
  source_url: 'https://weak.example/x',
  claim_summary: 'Fact check for the whole entry',
  claim_passages: [],
  verified_at: null,
  rejected_at: null,
  ...patch,
});

beforeEach(() => {
  state.sources = [];
  for (const f of [state.save, state.review, state.remove]) f.mockReset().mockResolvedValue(null);
});

describe('TagEditorialSourcesSection', () => {
  it('saves a source only with an address, a claim and a passage', async () => {
    render(<TagEditorialSourcesSection tagId="t1" />);
    fireEvent.click(screen.getByRole('button', { name: /Add source/ }));
    const button = screen.getByRole('button', { name: 'Save source' });
    fireEvent.change(screen.getByLabelText('Web address'), {
      target: { value: 'https://pubmed.example/1' },
    });
    fireEvent.change(screen.getByLabelText('What the source says'), { target: { value: 'Claim' } });
    expect(button).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox', { name: /Found in tea/ }));
    fireEvent.click(button);
    await waitFor(() =>
      expect(state.save).toHaveBeenCalledWith(
        expect.objectContaining({
          source_url: 'https://pubmed.example/1',
          claim_passages: ['Found in tea.'],
        }),
      ),
    );
  });

  it('asks for a reason before rejecting', async () => {
    state.sources = [src({})];
    render(<TagEditorialSourcesSection tagId="t1" />);
    expect(screen.getByRole('button', { name: /Mark as checked/ })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: /^Reject:/ }));
    const confirm = screen.getByRole('button', { name: 'Reject source' });
    expect(confirm).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Why is this source rejected/), {
      target: { value: 'Not a primary source' },
    });
    fireEvent.click(confirm);
    await waitFor(() =>
      expect(state.review).toHaveBeenCalledWith({
        id: 's1',
        status: 'rejected',
        note: 'Not a primary source',
      }),
    );
  });

  it('marks a passage that was rewritten and hides legal sources', () => {
    state.sources = [
      src({ claim_passages: ['Old sentence.'] }),
      src({ id: 's2', source_type: 'statute', official_title: 'Some Act' }),
    ];
    render(<TagEditorialSourcesSection tagId="t1" />);
    expect(screen.getByText(/no longer in the entry/)).toBeInTheDocument();
    expect(screen.queryByText('Some Act')).not.toBeInTheDocument();
  });

  it('leaves confirming to the inbox when embedded there', () => {
    state.sources = [src({ claim_passages: ['Found in tea.'] })];
    render(<TagEditorialSourcesSection tagId="t1" canVerify={false} />);
    expect(screen.queryByRole('button', { name: /Mark as checked/ })).not.toBeInTheDocument();
  });
});

describe('entryPassages', () => {
  it('splits text and markup into sentences once', () => {
    expect(
      entryPassages({
        description: 'One. Two.',
        long_description: '<p>Two.</p><p>Three <b>bold</b> words &amp; more.</p>',
      }).map((p) => p.text),
    ).toEqual(['One.', 'Two.', 'Three bold words & more.']);
  });
});
