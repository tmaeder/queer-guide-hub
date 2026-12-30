import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WebPerformancePanel } from '../WebPerformancePanel';

const { invoke, identity } = vi.hoisted(() => ({ invoke: vi.fn(), identity: { id: 'admin-one' } }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: identity.id } }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke } } }));
beforeEach(() => {
  invoke.mockReset();
  identity.id = 'admin-one';
});
function show(client = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={client}>
      <WebPerformancePanel />
    </QueryClientProvider>,
  );
}
it('shows measured p75 values with device, build and sample counts', async () => {
  invoke.mockResolvedValue({
    data: {
      days: 7,
      sampledEvents: 16,
      atLimit: false,
      rows: [
        {
          metric: 'LCP',
          route: '/marketplace/:slug',
          device: 'mobile',
          build: 'abcdef123456',
          samples: 4,
          p75: 3250,
        },
        {
          metric: 'CLS',
          route: '/marketplace/:slug',
          device: 'mobile',
          build: 'abcdef123456',
          samples: 4,
          p75: 0.032,
        },
      ],
    },
    error: null,
  });
  show();
  expect(await screen.findByText('3,250 ms')).toBeInTheDocument();
  expect(screen.getByText('0.032')).toBeInTheDocument();
  expect(invoke).toHaveBeenCalledWith('umami-dashboard', {
    body: { action: 'get_performance_stats' },
  });
});
it('shows waiting state instead of invented zero measurements', async () => {
  invoke.mockResolvedValue({ data: { days: 7, sampledEvents: 0, rows: [] }, error: null });
  show();
  expect(await screen.findByText('Waiting for consented visitor samples.')).toBeInTheDocument();
});
it('surfaces unavailable or unauthorized data instead of claiming healthy performance', async () => {
  invoke.mockResolvedValue({ data: null, error: { message: 'Forbidden' } });
  show();
  expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load');
});

it("does not reuse another account's cached analytics after an account switch", async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  invoke.mockResolvedValueOnce({ data: { days: 7, sampledEvents: 0, rows: [] }, error: null });
  const view = show(client);
  await screen.findByText('Waiting for consented visitor samples.');
  identity.id = 'different-account';
  invoke.mockResolvedValueOnce({ data: null, error: { message: 'Forbidden' } });
  view.rerender(
    <QueryClientProvider client={client}>
      <WebPerformancePanel />
    </QueryClientProvider>,
  );
  expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load');
  expect(screen.queryByText('Waiting for consented visitor samples.')).not.toBeInTheDocument();
});

it('filters by p75 rating, route and build without scoring missing timings', async () => {
  const base = { device: 'mobile', build: 'abcdef123', samples: 9, metric: 'LCP' };
  const rows = [
    { ...base, route: '/good', p75: 2500 },
    { ...base, route: '/moderate', p75: 4000 },
    { ...base, route: '/slow', p75: 4001 },
    { ...base, route: '/images', metric: 'Image failures', p75: null },
    { ...base, route: '/missing', metric: 'CLS', p75: null },
  ];
  invoke.mockResolvedValue({ data: { days: 7, sampledEvents: 45, rows } });
  show();
  expect(await screen.findByText('Showing 5 of 5 groups')).toBeTruthy();
  for (const label of ['Good', 'Needs improvement', 'Poor', 'Failed images', 'Unrated']) {
    expect(screen.getByText(label + ' · 1')).toBeTruthy();
  }
  fireEvent.click(screen.getByText('Poor · 1'));
  expect(screen.getByText('/slow')).toBeTruthy();
  expect(screen.queryByText('/moderate')).toBeNull();
  const field = screen.getByRole('searchbox');
  fireEvent.change(field, { target: { value: 'ABCDEF' } });
  expect(screen.getByText('/slow')).toBeTruthy();
  fireEvent.change(field, { target: { value: '/images' } });
  expect(screen.getByText('No matching groups.')).toBeTruthy();
  fireEvent.click(screen.getByText('Clear filters'));
  expect(screen.getByText('/images')).toBeTruthy();
});

afterEach(() => vi.unstubAllGlobals());

it('requests the deployed build before ranking groups and rechecks on refresh', async () => {
  const build = 'a'.repeat(40);
  const next = 'a'.repeat(39) + 'b';
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(new Response(build + '\n'))
      .mockResolvedValueOnce(new Response(next)),
  );
  const row = { metric: 'INP', device: 'desktop', route: '/auth', samples: 1, build, p75: 90 };
  invoke
    .mockResolvedValueOnce({
      data: { days: 7, sampledEvents: 100, rows: [{ ...row, build: next, p75: 800 }] },
    })
    .mockResolvedValueOnce({ data: { days: 7, sampledEvents: 1, rows: [row] } })
    .mockResolvedValueOnce({ data: { days: 7, sampledEvents: 0, rows: [] } });
  show();
  await screen.findByText('Poor · 1');
  fireEvent.click(screen.getByText('Current build'));
  expect(await screen.findByText('Good · 1')).toBeTruthy();
  expect(screen.getByText('Poor · 0')).toBeTruthy();
  expect(invoke).toHaveBeenLastCalledWith('umami-dashboard', {
    body: { action: 'get_performance_stats', build },
  });
  fireEvent.click(screen.getByText('Refresh'));
  expect(await screen.findByText(/No consented visitor samples for this build/)).toBeTruthy();
  expect(invoke).toHaveBeenLastCalledWith('umami-dashboard', {
    body: { action: 'get_performance_stats', build: next },
  });
  fireEvent.click(screen.getByText('All builds'));
  expect(await screen.findByText('Poor · 1')).toBeTruthy();
});

it('never presents unfiltered rows as current if the build endpoint serves HTML', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>')));
  invoke.mockResolvedValue({ data: { days: 7, sampledEvents: 0, rows: [] } });
  show();
  await screen.findByText('Waiting for consented visitor samples.');
  fireEvent.click(screen.getByText('Current build'));
  expect(await screen.findByRole('alert')).toHaveTextContent('Unable to load');
  expect(invoke).toHaveBeenCalledTimes(1);
});
