/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor, act } from '@testing-library/react';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { usePersonalityEditorial } from '../usePersonalityEditorial';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc }));

describe('personality editorial batch loading', () => {
  it('deduplicates, batches and reloads in the selected language', async () => {
    rpc.mockImplementation(async (_name, args) => ({
      data: args.p_ids.map((id: string) => ({
        personality_id: id,
        translations: { description: args.p_lang },
        sources: [],
      })),
      error: null,
    }));
    const i18n = createInstance();
    await i18n.init({
      lng: 'de',
      fallbackLng: 'en',
      resources: { de: { translation: {} }, en: { translation: {} } },
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </I18nextProvider>
    );
    const ids = Array.from({ length: 101 }, (_, index) => `id-${index}`);
    const { result } = renderHook(() => usePersonalityEditorial([...ids, ids[0]]), { wrapper });
    await waitFor(() => expect(result.current.size).toBe(101));
    // 101 unique ids in chunks of 24: 24+24+24+24+5.
    expect(rpc).toHaveBeenCalledTimes(5);
    expect(rpc.mock.calls[0][1].p_ids).toHaveLength(24);
    expect(result.current.get(ids[0])?.translations.description).toBe('de');
    await act(() => i18n.changeLanguage('en'));
    await waitFor(() => expect(result.current.get(ids[0])?.translations.description).toBe('en'));
    expect(rpc).toHaveBeenCalledTimes(10);
  });

  it('loading another page fetches only the new ids', async () => {
    rpc.mockReset();
    rpc.mockImplementation(async (_name, args) => ({
      data: args.p_ids.map((id: string) => ({ personality_id: id, translations: {}, sources: [] })),
      error: null,
    }));
    const i18n = createInstance();
    await i18n.init({ lng: 'en', resources: { en: { translation: {} } } });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <I18nextProvider i18n={i18n}>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </I18nextProvider>
    );
    const page1 = Array.from({ length: 24 }, (_, index) => `p1-${index}`);
    const page2 = Array.from({ length: 24 }, (_, index) => `p2-${index}`);
    const { result, rerender } = renderHook(({ ids }) => usePersonalityEditorial(ids), {
      wrapper,
      initialProps: { ids: page1 },
    });
    await waitFor(() => expect(result.current.size).toBe(24));
    rerender({ ids: [...page1, ...page2] });
    await waitFor(() => expect(result.current.size).toBe(48));
    expect(rpc).toHaveBeenCalledTimes(2);
    expect(rpc.mock.calls[1][1].p_ids).toEqual(page2);
  });
});
