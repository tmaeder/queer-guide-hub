/** @vitest-environment jsdom */
import { useState } from 'react';
import { MemoryRouter } from 'react-router';
import { DedupPairCompare } from '../DedupPairCompare';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DedupFieldMerge, type MergePreview } from '../DedupFieldMerge';
import { resolveDecision, type TriageAnswers } from '../resolveDecision';
import type { TriageItem } from '@/hooks/useUnifiedTriageQueue';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc }));

const preview: MergePreview = {
  keep_id: 'keep',
  drop_id: 'drop',
  revision: 'revision-1',
  keep: { name: 'Club A', address: 'Old address', description: null, phone: '123', tags: ['bar'] },
  drop: {
    name: 'Club B',
    address: 'New address',
    description: 'New summary',
    phone: '123',
    tags: ['club'],
  },
  automatic: {
    name: 'Club A',
    address: 'Old address',
    description: 'New summary',
    phone: '123',
    tags: ['bar'],
  },
};
const pair = {
  id: 'pair',
  queue_type: 'dedup-review',
  meta: { keep_id: 'keep' },
} as unknown as TriageItem;

function mount(initial: TriageAnswers = {}, manual = false) {
  const action = vi.fn();
  function Harness() {
    const [answers, setAnswers] = useState(initial);
    return (
      <>
        <DedupFieldMerge
          reviewId="pair"
          keepId="keep"
          answers={answers}
          onChange={(patch) => setAnswers((old) => ({ ...old, ...patch }))}
          requireExactPreview={manual}
        />
        <button
          onClick={() =>
            action(
              resolveDecision(
                manual
                  ? {
                      ...pair,
                      content_type: 'venue',
                      meta: { keep_id: 'keep', manual_venue_pair: true },
                    }
                  : pair,
                'approve',
                answers,
              ),
            )
          }
        >
          Merge
        </button>
      </>
    );
  }
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <Harness />
    </QueryClientProvider>,
  );
  return action;
}

beforeEach(() => {
  rpc.mockReset();
  rpc.mockResolvedValue({ data: preview, error: null });
});

describe('per-field merge', () => {
  it('refreshes stale queue data without retrying a closed pair', async () => {
    rpc.mockResolvedValue({ data: null, error: { message: 'review pair is no longer open' } });
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    render(
      <QueryClientProvider client={client}>
        <DedupFieldMerge reviewId="closed" keepId="keep" answers={{}} onChange={() => {}} />
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('alert')).toHaveTextContent('already reviewed or merged');
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['admin-review'] });
    expect(rpc).toHaveBeenCalledTimes(1);
  });
  it('previews automatic fills, preserves independent choices, and sends them through the shared decision path', async () => {
    const action = mount();
    const address = await screen.findByRole('group', { name: 'address' });
    const description = screen.getByRole('group', { name: 'description' });
    // Pre-selects the record the automatic merge would use, not a separate "Automatic" option.
    expect(
      within(address).getByRole('radio', { name: /Keeping record · Suggested/ }),
    ).toBeChecked();
    expect(
      within(description).getByRole('radio', { name: /Other record · Suggested/ }),
    ).toBeChecked();
    fireEvent.click(within(address).getByRole('radio', { name: /Other record/ }));
    fireEvent.click(within(description).getByRole('radio', { name: /Keeping record/ }));
    expect(within(address).getByRole('radio', { name: /Other record/ })).toBeChecked();
    expect(within(description).getByRole('radio', { name: /Keeping record/ })).toBeChecked();
    const unchanged = screen
      .getByText('1 unchanged field · same in both records')
      .closest('details')!;
    expect(unchanged).not.toHaveAttribute('open');
    expect(within(unchanged).getByText('123')).toBeInTheDocument();
    // The selection already shows the outcome; no separate result line per field.
    expect(screen.queryByText(/Final value|Merged value/)).toBeNull();
    fireEvent.click(screen.getByText('Merge'));
    expect(action).toHaveBeenLastCalledWith(
      expect.objectContaining({
        payload: {
          field_choices: { address: 'drop', description: 'keep' },
          merge_revision: 'revision-1',
        },
      }),
    );
    fireEvent.click(within(address).getByRole('radio', { name: /Keeping record · Suggested/ }));
    fireEvent.click(screen.getByText('Merge'));
    expect(action).toHaveBeenLastCalledWith(
      expect.objectContaining({
        payload: {
          field_choices: { description: 'keep' },
          merge_revision: 'revision-1',
        },
      }),
    );
    fireEvent.click(screen.getByText('Reset choices'));
    fireEvent.click(screen.getByText('Merge'));
    expect(action).toHaveBeenLastCalledWith(expect.objectContaining({ payload: undefined }));
  });

  it('does not apply choices from a stale revision', async () => {
    mount({ mergeFields: { address: 'drop' }, mergeRevision: 'old-revision' });
    const address = await screen.findByRole('group', { name: 'address' });
    expect(
      within(address).getByRole('radio', { name: /Keeping record · Suggested/ }),
    ).toBeChecked();
    expect(within(address).queryByRole('radio', { name: 'Automatic' })).toBeNull();
    expect(screen.getByRole('alert')).toHaveTextContent('Records changed');
  });

  it('offers retry when fields cannot load', async () => {
    rpc.mockResolvedValue({ data: null, error: new Error('offline') });
    mount();
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load field choices');
    rpc.mockResolvedValue({ data: preview, error: null });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('group', { name: 'address' })).toBeInTheDocument();
  });
});

describe('surviving record', () => {
  it('moves the selected canonical into the keeping column', () => {
    render(
      <MemoryRouter>
        <DedupPairCompare
          entityType="venue"
          meta={{ keep: { id: 'keep', title: 'Club A' }, drop: { id: 'drop', title: 'Club B' } }}
          keepId="drop"
        />
      </MemoryRouter>,
    );
    expect(screen.getByText('Keeping').parentElement).toHaveTextContent('Club B');
    expect(screen.getByText('Merging away').parentElement).toHaveTextContent('Club A');
  });

  it('names both records on the swap button', () => {
    const onFlip = vi.fn();
    render(
      <MemoryRouter>
        <DedupPairCompare
          entityType="venue"
          meta={{ keep: { id: 'keep', title: 'Club A' }, drop: { id: 'drop', title: 'Club B' } }}
          keepId="keep"
          onFlip={onFlip}
        />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Keep “Club B”, merge “Club A” into it' }));
    expect(onFlip).toHaveBeenCalledWith('drop');
  });
});

describe('image values', () => {
  it('shows an image as a picture, not its URL', async () => {
    rpc.mockResolvedValueOnce({
      data: {
        ...preview,
        keep: { ...preview.keep, image_url: 'https://img.queer.guide/venues/a.webp' },
        drop: { ...preview.drop, image_url: 'https://example.com/photos/b.jpg' },
        automatic: { ...preview.automatic, image_url: 'https://img.queer.guide/venues/a.webp' },
      },
      error: null,
    });
    mount();
    const group = await screen.findByRole('group', { name: 'image url' });
    expect(within(group).getAllByRole('img')).toHaveLength(2);
    expect(within(group).queryByText(/img\.queer\.guide\/venues/)).toBeNull();
  });
});

it('requires the current preview even without manual field overrides', async () => {
  const action = mount({}, true);
  const address = await screen.findByRole('group', { name: /address/i });
  expect(within(address).getByRole('radio', { name: /Other record/ })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Merge' }));
  expect(action).toHaveBeenCalledWith(
    expect.objectContaining({
      ok: true,
      payload: { keep_id: 'keep', field_choices: {}, merge_revision: 'revision-1' },
    }),
  );
});

it('puts conflicting event dates before long descriptions', async () => {
  rpc.mockResolvedValueOnce({
    data: {
      ...preview,
      keep: { ...preview.keep, start_date: '2027-06-07' },
      drop: { ...preview.drop, start_date: '2027-06-11' },
    },
    error: null,
  });
  mount();
  const date = await screen.findByRole('group', { name: 'start date' });
  expect(
    date.compareDocumentPosition(screen.getByRole('group', { name: 'description' })) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});
