/** @vitest-environment jsdom */
import { beforeEach, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RestoreLegacyTheatreOccurrenceDialog } from '../RestoreLegacyTheatreOccurrenceDialog';
const { rpc, success } = vi.hoisted(() => ({ rpc: vi.fn(), success: vi.fn() }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc }));
vi.mock('sonner', () => ({ toast: { success } }));
const candidate = {
  eligible: true,
  fingerprint: 'first',
  source_id: 'exact-source',
  audit_id: 'audit',
  title: 'Fixture theatre',
  venue: 'Fixture theatre venue',
  local_start: '2027-01-02 19:30',
  keep_local_start: '2027-01-03 18:00',
  source_url: 'https://example.org/publisher/date',
  official_url: 'https://example.org/official/date',
  drop_slug: 'fixture-jan2',
  keep_slug: 'fixture-jan3',
};
const onClose = vi.fn(),
  onRestored = vi.fn();
function mount() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RestoreLegacyTheatreOccurrenceDialog
        dropId="drop"
        onClose={onClose}
        onRestored={onRestored}
      />
    </QueryClientProvider>,
  );
}
let snapshot: Record<string, unknown>;
beforeEach(() => {
  vi.clearAllMocks();
  snapshot = candidate;
  rpc.mockImplementation(async (name: string) =>
    name === 'review_legacy_theatre_restore_preview'
      ? { data: snapshot, error: null }
      : { data: { restored: true }, error: null },
  );
});
async function confirm() {
  const button = await screen.findByRole('button', { name: 'Restore separate occurrence' });
  expect(button).toBeDisabled();
  expect(await screen.findByRole('link', { name: candidate.official_url })).toHaveAttribute(
    'href',
    candidate.official_url,
  );
  expect(screen.getByRole('link', { name: candidate.source_url })).toHaveAttribute(
    'href',
    candidate.source_url,
  );
  fireEvent.click(
    screen.getByRole('checkbox', { name: /verified the current official programme/ }),
  );
  fireEvent.change(screen.getByRole('textbox', { name: 'Evidence note' }), {
    target: { value: 'Verified exact venue and time on the official programme.' },
  });
  expect(button).toBeDisabled();
  fireEvent.click(
    screen.getByRole('checkbox', { name: /clear only the original publisher listing/i }),
  );
  expect(button).toBeEnabled();
  return button;
}
it('requires separate source/date and ticket confirmation and sends exact preview fingerprint only', async () => {
  mount();
  fireEvent.click(await confirm());
  await waitFor(() => expect(onRestored).toHaveBeenCalledTimes(1));
  expect(rpc).toHaveBeenCalledWith('review_legacy_theatre_restore', {
    p_drop_id: 'drop',
    p_source_id: 'exact-source',
    p_fingerprint: 'first',
    p_official_url: candidate.official_url,
    p_local_start: candidate.local_start,
    p_note: 'Verified exact venue and time on the official programme.',
    p_confirm: true,
    p_clear_publisher_ticket: true,
  });
  expect(onClose).toHaveBeenCalledTimes(1);
});
it('a changed snapshot clears confirmations and never calls an unmerge or retry without fresh review', async () => {
  mount();
  const button = await confirm();
  snapshot = { ...candidate, fingerprint: 'second' };
  rpc.mockImplementationOnce(async () => ({ data: null, error: { message: 'changed' } }));
  fireEvent.click(button);
  await screen.findByText(/Restoration could not be confirmed/);
  await waitFor(() =>
    expect(rpc).toHaveBeenLastCalledWith('review_legacy_theatre_restore_preview', {
      p_drop_id: 'drop',
    }),
  );
  expect(screen.getByRole('button', { name: 'Restore separate occurrence' })).toBeDisabled();
  expect(onRestored).not.toHaveBeenCalled();
  expect(rpc.mock.calls.some(([name]) => name === 'unmerge_entities')).toBe(false);
});
it('ineligible audit does not expose evidence or permit writes', async () => {
  snapshot = { eligible: false, reason: 'not_in_reviewed_manifest' };
  mount();
  expect(
    await screen.findByText('This event is not part of the reviewed restoration group.'),
  ).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Restore separate occurrence' })).toBeDisabled();
  expect(screen.queryByRole('link', { name: candidate.source_url })).toBeNull();
  expect(rpc.mock.calls).toHaveLength(1);
});
