/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { Route, Routes, useLocation } from 'react-router';
import { renderWithProviders, screen, fireEvent, waitFor } from '@/test/test-utils';

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedSupabase: { rpc, from } }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke: vi.fn() } } }));
vi.mock('@/components/admin/affiliate/RegistryDriftCard', () => ({
  RegistryDriftCard: () => null,
}));
vi.mock('@/components/admin/affiliate/RevenuePanel', () => ({ RevenuePanel: () => null }));
vi.mock('recharts', () => ({
  ResponsiveContainer: () => null,
  BarChart: () => null,
  Bar: () => null,
  XAxis: () => null,
  YAxis: () => null,
  Tooltip: () => null,
  Cell: () => null,
}));

import AdminAffiliate from '../AdminAffiliate';

/** A chainable PostgREST stub whose every terminal resolves to `result`. */
function chain(result: unknown) {
  const q: Record<string, unknown> = {};
  for (const m of ['select', 'eq', 'not', 'in', 'order', 'limit']) q[m] = () => q;
  q.then = (res: (v: unknown) => unknown, rej: (e: unknown) => unknown) =>
    Promise.resolve(result).then(res, rej);
  return q;
}

function Where() {
  const loc = useLocation();
  return <output data-testid="loc">{loc.search}</output>;
}

function renderAt(route: string) {
  return renderWithProviders(
    <Routes>
      <Route
        path="/admin/affiliate"
        element={
          <>
            <AdminAffiliate />
            <Where />
          </>
        }
      />
    </Routes>,
    { route },
  );
}

beforeEach(() => {
  rpc.mockReset();
  from.mockReset();
});

describe('AdminAffiliate filters', () => {
  it('names the filters and restores them from the URL', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    from.mockReturnValue(chain({ count: 10, error: null }));
    renderAt('/admin/affiliate?days=90&vertical=shopping');
    expect(screen.getByRole('combobox', { name: 'Period' })).toHaveTextContent('Last 90 days');
    expect(screen.getByRole('combobox', { name: 'Vertical' })).toHaveTextContent('Shopping only');
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('affiliate_click_summary', {
        p_days: 90,
        p_vertical: 'shopping',
      }),
    );
  });

  it('keeps the filters in the URL when switching tabs', () => {
    rpc.mockResolvedValue({ data: [], error: null });
    from.mockReturnValue(chain({ count: 0, data: [], error: null }));
    renderAt('/admin/affiliate?days=7');
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Link health' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Link health' }));
    const search = screen.getByTestId('loc').textContent ?? '';
    expect(search).toContain('days=7');
  });

  it('offers next steps when there are no clicks', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    from.mockReturnValue(chain({ count: 10, error: null }));
    renderAt('/admin/affiliate');
    const empty = await screen.findByTestId('performance-empty');
    expect(empty).toHaveTextContent('No affiliate clicks in this window yet.');
    expect(screen.getByRole('link', { name: 'Link health' })).toHaveAttribute(
      'href',
      '/admin/affiliate?tab=link-health',
    );
    expect(screen.getByRole('link', { name: 'Partner configuration' })).toBeInTheDocument();
  });

  it('shows unknown totals, not zeroes, when the performance query fails', async () => {
    rpc.mockResolvedValue({ data: null, error: new Error('boom') });
    from.mockReturnValue(chain({ count: 10, error: null }));
    renderAt('/admin/affiliate');
    expect(await screen.findByText(/Failed to load affiliate data/)).toBeInTheDocument();
    expect(screen.queryByTestId('performance-empty')).toBeNull();
    expect(screen.queryByText('0')).toBeNull();
  });
});

describe('Link health', () => {
  it('says the counts are unavailable instead of printing zero', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    from.mockReturnValue(chain({ count: null, data: [], error: { message: 'timeout' } }));
    renderAt('/admin/affiliate?tab=link-health');
    expect(await screen.findByText(/Link-health counts are unavailable/)).toBeInTheDocument();
    expect(screen.queryByText('0')).toBeNull();
    expect(screen.getByText(/Counts cover active listings only/)).toBeInTheDocument();
  });

  it('prints real zeroes when the counts are genuinely zero', async () => {
    rpc.mockResolvedValue({ data: [], error: null });
    from.mockReturnValue(chain({ count: 0, data: [], error: null }));
    renderAt('/admin/affiliate?tab=link-health');
    await waitFor(() => expect(screen.getAllByText('0')).toHaveLength(5));
    expect(screen.getByText('No broken or timed-out links.')).toBeInTheDocument();
  });
});
