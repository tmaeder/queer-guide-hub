/** @vitest-environment jsdom */
import { beforeEach, describe, it, expect, vi } from 'vitest';
import { waitFor, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';

const mocks = vi.hoisted(() => ({ order: vi.fn(), select: vi.fn(), from: vi.fn() }));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }),
}));
vi.mock('@/hooks/useCurrency', () => ({
  useCurrency: () => {
    const [currency, setCurrency] = useState('USD');
    return { currency, setCurrency };
  },
}));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { from: mocks.from },
}));

import { CurrencySelector } from '../CurrencySelector';

function setup() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  client.setQueryData(
    ['currencies-list'],
    [
      { code: 'EUR', symbol: '€', name: 'Euro' },
      { code: 'GBP', symbol: '£', name: 'Pound' },
      { code: 'USD', symbol: '$', name: 'US Dollar' },
    ],
  );
  render(
    <QueryClientProvider client={client}>
      <CurrencySelector />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

function mount() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const view = render(
    <QueryClientProvider client={client}>
      <CurrencySelector />
    </QueryClientProvider>,
  );
  return { ...view, client };
}

describe('CurrencySelector', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.from.mockReturnValue({ select: mocks.select });
    mocks.select.mockReturnValue({ order: mocks.order });
    mocks.order.mockResolvedValue({ data: [], error: null });
  });

  it('shows every currency and retains a changed selection', async () => {
    const user = setup();
    const select = screen.getByRole('combobox', { name: 'Select currency' });
    expect(select).toHaveValue('USD');
    expect(screen.getAllByRole('option')).toHaveLength(3);
    await user.selectOptions(select, 'EUR');
    expect(select).toHaveValue('EUR');
    expect((screen.getByRole('option', { name: /EUR/ }) as HTMLOptionElement).selected).toBe(true);
    expect(screen.getAllByRole('option')).toHaveLength(3);
  });

  it('keeps the control keyboard-focusable while changing currency', async () => {
    const user = setup();
    await user.tab();
    const select = screen.getByRole('combobox', { name: 'Select currency' });
    expect(select).toHaveFocus();
    await user.selectOptions(select, 'GBP');
    expect(select).toHaveValue('GBP');
    await user.selectOptions(select, 'USD');
    expect(select).toHaveValue('USD');
  });

  // The closed control is sized by the selected code, not the longest option.
  it('shows only the selected code while closed', async () => {
    const user = setup();
    const select = screen.getByRole('combobox', { name: 'Select currency' });
    expect(select.parentElement?.querySelector('span')).toHaveTextContent(/^USD$/);
    await user.selectOptions(select, 'EUR');
    expect(select.parentElement?.querySelector('span')).toHaveTextContent(/^EUR$/);
  });

  for (const failure of ['empty', 'database', 'network']) {
    it(`keeps the selector hidden for an ${failure} result`, async () => {
      if (failure === 'database')
        mocks.order.mockResolvedValue({ data: null, error: { message: 'offline' } });
      if (failure === 'network') mocks.order.mockRejectedValue(new Error('offline'));
      const { client } = mount();
      await waitFor(() =>
        expect(client.getQueryState(['currencies-list'])?.status).toBe('success'),
      );
      expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
      expect(mocks.order).toHaveBeenCalledOnce();
    });
  }
});
