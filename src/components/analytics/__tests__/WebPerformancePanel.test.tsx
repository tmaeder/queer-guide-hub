import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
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
