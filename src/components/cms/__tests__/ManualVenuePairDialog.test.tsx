/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ManualVenuePairDialog } from '../ManualVenuePairDialog';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc }));

const preview = {
  revision: 'exact-revision',
  existing_review_id: null,
  keep: {
    id: 'keep',
    name: 'Poste House',
    city: 'Liverpool',
    postal_code: 'L1 6BU',
    address: '23 Cumberland Street',
    phone: '+441512364130',
  },
  drop: {
    id: 'drop',
    name: 'The Poste House',
    city: 'Alnwick',
    postal_code: 'NE64 6EG',
    address: 'Cumberland Street 23',
    phone: '+441512364130',
  },
};
function mount() {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ManualVenuePairDialog venueIds={['keep', 'drop']} onClose={vi.fn()} />
    </QueryClientProvider>,
  );
}
beforeEach(() => rpc.mockReset());
it('only submits the selected exact pair after independent source and confirmation, not a merge', async () => {
  rpc
    .mockResolvedValueOnce({ data: preview, error: null })
    .mockResolvedValueOnce({ data: { review_id: 'review-id', existing: false }, error: null });
  mount();
  await screen.findByText('Keep in review: Poste House');
  const button = screen.getByRole('button', { name: 'Submit for duplicate review' });
  expect(button).toBeDisabled();
  expect(rpc).toHaveBeenCalledTimes(1);
  fireEvent.change(screen.getByLabelText('Authoritative public source URL'), {
    target: { value: 'https://publisher.example/poste' },
  });
  fireEvent.change(screen.getByLabelText('Evidence of the same business'), {
    target: { value: 'Official same street number, name and telephone; city error.' },
  });
  expect(button).toBeDisabled();
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(button);
  await waitFor(() =>
    expect(rpc).toHaveBeenCalledWith('admin_submit_venue_pair_proposal', {
      p_keep_id: 'keep',
      p_drop_id: 'drop',
      p_revision: 'exact-revision',
      p_source_url: 'https://publisher.example/poste',
      p_evidence_note: 'Official same street number, name and telephone; city error.',
      p_confirm: true,
    }),
  );
  expect(await screen.findByRole('link', { name: 'Open duplicate review' })).toHaveAttribute(
    'href',
    '/admin?selected=dedup-review:review-id',
  );
  expect(screen.getByText('Pair submitted for human review. No venue changed.')).toBeTruthy();
  expect(rpc).toHaveBeenCalledTimes(2);
});
it('opens the existing review rather than submitting another pair', async () => {
  rpc.mockResolvedValue({ data: { ...preview, existing_review_id: 'existing-id' }, error: null });
  mount();
  expect(await screen.findByRole('link', { name: 'Open duplicate review' })).toHaveAttribute(
    'href',
    '/admin?selected=dedup-review:existing-id',
  );
  expect(screen.queryByRole('button', { name: 'Submit for duplicate review' })).toBeNull();
  expect(rpc).toHaveBeenCalledTimes(1);
});
