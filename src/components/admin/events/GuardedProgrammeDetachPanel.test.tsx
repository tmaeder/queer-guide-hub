import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { EventProgrammePanel } from './EventProgrammePanel';
import { PROGRAMME_CHILD_SNAPSHOT_FIELDS } from './guardedProgrammeDetach';

const { rpc, read, detach, mutate, toastSpy } = vi.hoisted(() => ({
  rpc: vi.fn(),
  read: vi.fn(),
  detach: vi.fn(),
  mutate: vi.fn(),
  toastSpy: vi.fn(),
}));

vi.mock('@/integrations/supabase/untyped', () => ({
  untypedSupabase: { rpc },
  untypedFrom: () => ({ select: read, update: mutate }),
}));
vi.mock('./guardedProgrammeDetach', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./guardedProgrammeDetach')>()),
  detachProgrammeChild: detach,
}));
vi.mock('@/hooks/use-toast', () => ({ toast: toastSpy }));

const child = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const parent = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const snapshot = {
  id: child,
  parent_event_id: parent,
  updated_at: '2026-12-31T07:20:25.770052+00:00',
  is_public: true,
  seo_indexable: true,
  safety_gated: false,
  gated_location_private: false,
  duplicate_of_id: null,
  age_restriction: null,
  review_status: 'approved',
  relationship: { at: '2026-12-15T05:43:03.044526+00:00', value: parent, source: 'linker' },
};
const eq = vi.fn();
const single = vi.fn();

function mount(search = '') {
  history.replaceState({}, '', '/admin/events' + search);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <EventProgrammePanel eventId={child} />
    </QueryClientProvider>,
  );
}
const guarded = '?programme-action=guarded-detach&expected-parent=' + parent;

beforeEach(() => {
  vi.resetAllMocks();
  const builder = { eq, single };
  read.mockReturnValue(builder);
  eq.mockReturnValue(builder);
  single.mockResolvedValue({ data: snapshot, error: null });
  detach.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  history.replaceState({}, '', '/');
});

describe('explicit guarded programme mode', () => {
  it('keeps the default existing programme editor exactly on its original RPC path', async () => {
    rpc.mockResolvedValue({
      data: { umbrella: { id: parent, title: 'Existing parent' }, children: [] },
      error: null,
    });
    mount();
    expect(await screen.findByText('Detach from Existing parent')).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith('event_programme', { p_event_id: child });
    expect(read).not.toHaveBeenCalled();
    expect(detach).not.toHaveBeenCalled();
  });

  it('loads only the exact child and expected parent fingerprint, then confirms one guarded detach without any programme RPC', async () => {
    mount(guarded);
    const button = await screen.findByRole('button', { name: 'Detach this event' });
    expect(button).toBeEnabled();
    expect(read).toHaveBeenCalledExactlyOnceWith(PROGRAMME_CHILD_SNAPSHOT_FIELDS);
    expect(eq.mock.calls).toEqual([
      ['id', child],
      ['parent_event_id', parent],
    ]);
    expect(single).toHaveBeenCalledTimes(1);
    expect(rpc).not.toHaveBeenCalled();
    await userEvent.click(button);
    expect(await screen.findByText('Programme link detached.')).toBeInTheDocument();
    expect(detach).toHaveBeenCalledTimes(1);
    // TanStack Query passes a mutation context as a second argument.
    expect(detach.mock.calls[0][0]).toEqual(snapshot);
    expect(rpc).not.toHaveBeenCalled();
    expect(mutate).not.toHaveBeenCalled();
  });

  it('fails closed for invalid opt-in parameters without either fetch', async () => {
    mount('?programme-action=guarded-detach');
    expect(
      await screen.findByText('An exact expected programme ID is required.'),
    ).toBeInTheDocument();
    expect(read).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('fails closed when a mixed duplicate action contains guarded intent', async () => {
    mount('?programme-action=other&programme-action=guarded-detach&expected-parent=' + parent);
    expect(
      await screen.findByText('An exact expected programme ID is required.'),
    ).toBeInTheDocument();
    expect(read).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
    expect(detach).not.toHaveBeenCalled();
    expect(mutate).not.toHaveBeenCalled();
  });

  it.each([{ parent_event_id: null }, { parent_event_id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' }])(
    'refuses missing or reassigned parent %o, no fallback programme RPC',
    async (patch) => {
      single.mockResolvedValueOnce({ data: { ...snapshot, ...patch }, error: null });
      mount(guarded);
      expect(await screen.findByText('Could not load the event relationship.')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Detach this event' })).not.toBeInTheDocument();
      expect(rpc).not.toHaveBeenCalled();
      expect(detach).not.toHaveBeenCalled();
    },
  );

  it('shows ineligible child but disables its guarded action', async () => {
    single.mockResolvedValueOnce({ data: { ...snapshot, safety_gated: true }, error: null });
    mount(guarded);
    expect(await screen.findByRole('button', { name: 'Detach this event' })).toBeDisabled();
    expect(rpc).not.toHaveBeenCalled();
    expect(detach).not.toHaveBeenCalled();
  });

  it('reports stale CAS, disables repeat and never falls back to legacy programme', async () => {
    detach.mockRejectedValueOnce(new Error('Reload'));
    mount(guarded);
    await userEvent.click(await screen.findByRole('button', { name: 'Detach this event' }));
    await waitFor(() => expect(toastSpy).toHaveBeenCalled());
    expect(await screen.findByRole('alert')).toHaveTextContent('Detach not confirmed.');
    expect(screen.getByRole('button', { name: 'Detach this event' })).toBeDisabled();
    expect(rpc).not.toHaveBeenCalled();
    expect(detach).toHaveBeenCalledTimes(1);
  });
});
