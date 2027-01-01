import { render, screen, fireEvent } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { MerchantsManager } from './MerchantsManager';

const mocks = vi.hoisted(() => ({ overview: vi.fn(), invalidateQueries: vi.fn() }));
vi.mock('./useMerchantOverview', () => ({ useMerchantOverview: mocks.overview }));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }),
}));
vi.mock('@/hooks/useAffiliateLinks', () => ({ useAffiliateLinks: () => ({ partners: [] }) }));
vi.mock('@/hooks/useMarketplaceMerchants', () => ({
  useMarketplaceMerchants: () => ({
    data: [
      { id: '1', display_name: 'One', organization_id: 'a', config: { hidden: true } },
      { id: '2', display_name: 'Two', organization_id: 'b' },
    ],
    isLoading: false,
  }),
  useOrganizationOptions: () => ({ data: [] }),
}));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedSupabase: {} }));
vi.mock('./MerchantDrawer', () => ({ MerchantDrawer: () => null }));
vi.mock('@/components/cms/fields/structured/StructuredValueEditor', () => ({
  StructuredValueEditor: () => null,
}));
vi.mock('@/components/cms/ContentListPanel', () => ({
  ContentListPanel: ({
    source,
    rowActions,
  }: {
    source: { rows: Record<string, unknown>[] };
    rowActions: (row: Record<string, unknown>) => { label: string }[];
  }) => (
    <>
      <output data-testid="list">{JSON.stringify(source)}</output>
      <output data-testid="actions">
        {JSON.stringify(source.rows.map((row) => rowActions(row).map((action) => action.label)))}
      </output>
    </>
  ),
}));
const list = () => JSON.parse(screen.getByTestId('list').textContent!);
test('slow statistics leave scoped registry visible without config or invented counts', () => {
  mocks.overview.mockReturnValue({ isLoading: true });
  render(<MerchantsManager organizationId="a" />);
  expect(list().loading).toBe(false);
  expect(list().rows.map((m: { id: string }) => m.id)).toEqual(['1']);
  expect(list().rows[0]).not.toHaveProperty('config');
  expect(list().rows[0]).not.toHaveProperty('link_broken');
});
test('failed overview offers retry and keeps the registry', () => {
  mocks.overview.mockReturnValue({ error: new Error('timeout') });
  render(<MerchantsManager />);
  expect(list().rows).toHaveLength(2);
  fireEvent.click(screen.getByText('Retry statistics'));
  expect(mocks.invalidateQueries).toHaveBeenCalledWith({ queryKey: ['merchant-overview'] });
});
test('reports dead links separately from inconclusive timeouts', () => {
  mocks.overview.mockReturnValue({
    data: [{ merchant_id: '1', link_broken: '2', link_timeout: '3' }],
  });
  render(<MerchantsManager />);
  expect(list().rows[0]).toMatchObject({ link_broken: 2, link_timeout: 3 });
});

test('failed refresh never enables mutations from retained stale counts', () => {
  mocks.overview.mockReturnValue({
    data: [{ merchant_id: '1', listings_total: 0, link_broken: 0, is_enabled: true }],
    error: new Error('timeout'),
  });
  render(<MerchantsManager organizationId="a" />);
  expect(list().rows.map((m: { id: string }) => m.id)).toEqual(['1']);
  expect(list().rows[0]).not.toHaveProperty('listings_total');
  expect(screen.getByText('Merchant statistics unavailable.')).toBeTruthy();
  expect(JSON.parse(screen.getByTestId('actions').textContent!)).toEqual([['Retry statistics']]);
});

test('in-flight refresh suppresses actions until current statistics succeed', () => {
  const retained = [{ merchant_id: '1', listings_total: 0, is_enabled: true }];
  mocks.overview.mockReturnValue({ data: retained, isFetching: true });
  const { rerender } = render(<MerchantsManager organizationId="a" />);
  expect(list().rows[0]).not.toHaveProperty('listings_total');
  expect(JSON.parse(screen.getByTestId('actions').textContent!)).toEqual([['Retry statistics']]);
  mocks.overview.mockReturnValue({ data: retained, isFetching: false });
  rerender(<MerchantsManager organizationId="a" />);
  expect(list().rows[0]).toHaveProperty('listings_total', 0);
  expect(JSON.parse(screen.getByTestId('actions').textContent!)[0]).toContain('Delete…');
});
