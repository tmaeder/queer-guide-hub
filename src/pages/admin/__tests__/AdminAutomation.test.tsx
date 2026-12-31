/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mocks = vi.hoisted(() => ({ isAdmin: true, loading: false, rows: [] as unknown[] }));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: { rpc: vi.fn().mockResolvedValue({ data: null, error: null }) },
}));
vi.mock('@/integrations/supabase/untyped', () => ({
  untypedFrom: () => {
    const q = {
      select: () => q,
      order: () => Promise.resolve({ data: mocks.rows, error: null }),
      eq: () => q,
      limit: () => Promise.resolve({ data: [], error: null }),
    };
    return q;
  },
}));
vi.mock('@/hooks/useAdminRoles', () => ({
  useAdminRoles: () => ({ isAdmin: mocks.isAdmin, loading: mocks.loading }),
}));
vi.mock('@/components/admin/command-palette/useAdminCommandActions', () => ({
  useRegisterAdminCommandAction: () => {},
}));
vi.mock('../ProcessMap', () => ({ default: () => <div data-testid="process-map" /> }));
vi.mock('../AdminDataSources', () => ({ default: () => <div data-testid="sources" /> }));
vi.mock('@/components/admin/pipeline-builder/UnifiedDataOps', () => ({
  default: () => <div data-testid="pipelines" />,
}));

import AdminAutomation from '../AdminAutomation';
import { filterItems, type Item } from '@/components/admin/automation/automationFilter';

const row = (slug: string, extra: Record<string, unknown> = {}) => ({
  id: slug,
  slug,
  name: slug,
  description: null,
  enabled: true,
  schedule: '*/5 * * * *',
  last_run_at: new Date(Date.now() - 60_000).toISOString(),
  last_run_status: 'success',
  consecutive_failures: 0,
  auto_pause_threshold: 3,
  lifecycle_state: null,
  trigger: { type: 'schedule' },
  conditions: [],
  action: { type: 'cron', job: { function: `source-${slug.split('_').pop()}` } },
  ...extra,
});

function renderAt(path: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/admin/automation" element={<AdminAutomation section="overview" />} />
          <Route path="/admin/automation/list" element={<AdminAutomation section="list" />} />
          <Route path="/admin/automation/sources" element={<AdminAutomation section="sources" />} />
          <Route
            path="/admin/automation/pipelines"
            element={<AdminAutomation section="pipelines" />}
          />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('Automation area', () => {
  beforeEach(() => {
    mocks.isAdmin = true;
    mocks.loading = false;
    mocks.rows = [];
  });

  it('opens on the overview with exactly one h1', async () => {
    renderAt('/admin/automation');
    expect(await screen.findByTestId('process-map')).toBeInTheDocument();
    const h1s = screen.getAllByRole('heading', { level: 1 });
    expect(h1s).toHaveLength(1);
    expect(h1s[0]).toHaveTextContent('Automation');
  });

  it.each([
    ['/admin/automation/sources', 'sources'],
    ['/admin/automation/pipelines', 'pipelines'],
  ])('renders %s', async (path, testId) => {
    renderAt(path);
    expect(await screen.findByTestId(testId)).toBeInTheDocument();
  });

  it('waits for roles before deciding on pipeline access', () => {
    mocks.isAdmin = false;
    mocks.loading = true;
    renderAt('/admin/automation/pipelines');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByTestId('pipelines')).toBeNull();
  });

  it('hides admin-only sections from moderators', async () => {
    mocks.isAdmin = false;
    renderAt('/admin/automation/pipelines');
    expect(await screen.findByRole('alert')).toHaveTextContent('only available to administrators');
    expect(screen.queryByRole('link', { name: /Pipelines/ })).toBeNull();
    expect(screen.getByRole('link', { name: /Automations/ })).toBeInTheDocument();
  });

  it('opens on an overview: health, what needs attention, then one card per area', async () => {
    mocks.rows = [
      row('ev_fill_eventbrite'),
      row('ev_fill_qcal', { last_run_status: 'error', consecutive_failures: 2 }),
    ];
    renderAt('/admin/automation/list');
    expect(await screen.findByText(/automations are working/)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Needs attention (1)' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Failed 2 times in a row')).toBeInTheDocument();
    // Working automations stay behind their area card on the overview.
    expect(screen.queryByText('Fetches new events from Eventbrite')).toBeNull();
    expect(
      // The card's accessible name is its visible text (WCAG 2.5.3): no aria-label override.
      screen.getByRole('link', { name: /^Events\s*2 automations.*1 needs attention/ }),
    ).toBeInTheDocument();
  });

  it('shows one area grouped by step', async () => {
    mocks.rows = [
      row('ev_fill_eventbrite'),
      row('ev_fill_qcal', { last_run_status: 'error', consecutive_failures: 2 }),
    ];
    renderAt('/admin/automation/list?area=events');
    expect(await screen.findByText('Fetches new events from Eventbrite')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Events (2)' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 2, name: /Fetch sources \(2\)/ }),
    ).toBeInTheDocument();
  });

  it('sends old ?automation= links to the list', async () => {
    mocks.rows = [row('ev_fill_eventbrite')];
    renderAt('/admin/automation?automation=ev_fill_eventbrite');
    await waitFor(() =>
      expect(screen.getAllByText('Fetches new events from Eventbrite').length).toBeGreaterThan(0),
    );
  });
});

describe('filterItems', () => {
  const item = (slug: string, extra: Partial<Item> = {}): Item =>
    ({
      slug,
      name: slug,
      description: null,
      enabled: true,
      schedule: null,
      last_run_at: '2026-12-01T00:00:00Z',
      last_run_status: 'success',
      consecutive_failures: 0,
      lifecycle_state: null,
      action_type: 'cron',
      trigger_type: 'schedule',
      uses_job: true,
      target: null,
      row: {} as Item['row'],
      ...extra,
    }) as Item;
  const all = [
    item('ev_fill_eventbrite', { target: 'source-eventbrite' }),
    item('news_fill_rss', { target: 'source-rss-news' }),
    item('vn_drain_validate', { target: 'pipeline-validate', enabled: false }),
    item('push_dm', { last_run_status: 'error' }),
  ];
  const f = { q: '', status: 'all' as const, area: 'all' as const, step: 'all' as const };

  it('filters by search text, area, step and status', () => {
    expect(filterItems(all, { ...f, q: 'eventbrite' }).map((a) => a.slug)).toEqual([
      'ev_fill_eventbrite',
    ]);
    expect(filterItems(all, { ...f, area: 'news' }).map((a) => a.slug)).toEqual(['news_fill_rss']);
    expect(filterItems(all, { ...f, step: 'source' })).toHaveLength(2);
    expect(filterItems(all, { ...f, status: 'paused' }).map((a) => a.slug)).toEqual([
      'vn_drain_validate',
    ]);
    expect(filterItems(all, { ...f, status: 'attention' }).map((a) => a.slug)).toEqual(['push_dm']);
  });

  it('treats an automation the system paused after failures as needing attention', () => {
    const a = item('x', {
      enabled: false,
      last_run_status: 'auto_paused',
      consecutive_failures: 3,
    });
    expect(filterItems([a], { ...f, status: 'attention' })).toHaveLength(1);
  });
});
