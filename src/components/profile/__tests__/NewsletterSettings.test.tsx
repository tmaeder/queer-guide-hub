import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NewsletterSettings } from '../NewsletterSettings';

const api = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: { functions: { invoke: api.invoke } },
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback: string) => fallback,
    i18n: { resolvedLanguage: 'en' },
  }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <NewsletterSettings />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  api.invoke.mockReset();
  api.invoke.mockResolvedValue({ data: { subscription: null }, error: null });
});

describe('NewsletterSettings', () => {
  it('never enrolls a member automatically', async () => {
    renderCard();
    expect(await screen.findByRole('checkbox', { name: 'Newsletter' })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Request email subscription' })).toBeDisabled();
    expect(api.invoke.mock.calls.every((c) => c[1]?.method === 'GET')).toBe(true);
  });

  it('requests confirmation only after an explicit choice and a click', async () => {
    renderCard();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Newsletter' }));
    expect(api.invoke.mock.calls.some((c) => c[1]?.body)).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Request email subscription' }));
    await waitFor(() =>
      expect(api.invoke).toHaveBeenCalledWith('email-subscriptions', {
        body: {
          action: 'subscribe',
          topics: ['newsletter'],
          locale: 'en',
          consent: true,
          unsubscribe: false,
        },
      }),
    );
    expect(await screen.findByRole('status')).toHaveTextContent('confirm your subscription');
  });

  it('unsubscribes an existing member', async () => {
    api.invoke.mockResolvedValue({
      data: { subscription: { status: 'subscribed', topics: ['events'], locale: 'de' } },
      error: null,
    });
    renderCard();
    expect(await screen.findByRole('button', { name: 'Save email preferences' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Unsubscribe from updates' }));
    await waitFor(() =>
      expect(api.invoke).toHaveBeenCalledWith('email-subscriptions', {
        body: {
          action: 'preferences',
          topics: ['events'],
          locale: 'de',
          consent: true,
          unsubscribe: true,
        },
      }),
    );
  });

  it('offers a retry when settings cannot load', async () => {
    api.invoke.mockResolvedValueOnce({ data: null, error: new Error('offline') });
    renderCard();
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('checkbox', { name: 'Newsletter' })).toBeTruthy();
  });
});
