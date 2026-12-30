import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router';
import type { ReactNode } from 'react';
import {
  GLOSSARY_LINK_FETCH_ENABLED,
  GlossaryVocabularyProvider,
} from '../useGlossaryLinkVocabulary';
import { GlossaryLinkedProse, GlossaryLinkedText } from '@/components/tags/GlossaryLinkedText';

const reader = vi.hoisted(() => {
  const limit = vi.fn<
    () => Promise<{
      data: Array<{ surface_form: string; match_mode: string; slug: string }> | null;
      error: { message: string } | null;
    }>
  >();
  const select = vi.fn((_columns: string) => ({ limit }));
  const from = vi.fn((_table: string) => ({ select }));
  return { limit, select, from };
});

vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: reader.from } }));

const clients: QueryClient[] = [];
function createClient() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  clients.push(client);
  return client;
}

function tree(client: QueryClient, children: ReactNode) {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <GlossaryVocabularyProvider>{children}</GlossaryVocabularyProvider>
      </MemoryRouter>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  reader.limit.mockResolvedValue({
    data: [{ surface_form: 'PrEP', match_mode: 'exact', slug: 'prep' }],
    error: null,
  });
});

afterEach(() => {
  cleanup();
  clients.splice(0).forEach((client) => client.clear());
});

describe('on-demand glossary vocabulary', () => {
  it('does not fetch when the app shell has no linked prose', async () => {
    render(tree(createClient(), <p>Plain navigation content</p>));
    await act(async () => {});
    expect(reader.from).not.toHaveBeenCalled();
  });

  it('does not fetch for empty or whitespace-only prose', async () => {
    render(
      tree(
        createClient(),
        <>
          <GlossaryLinkedText text={null} />
          <GlossaryLinkedText text="" />
          <GlossaryLinkedProse text={' \n\n '} />
        </>,
      ),
    );
    await act(async () => {});
    expect(reader.from).not.toHaveBeenCalled();
  });

  it.runIf(GLOSSARY_LINK_FETCH_ENABLED)(
    'shares one bounded request between multiple prose renderers',
    async () => {
      render(
        tree(
          createClient(),
          <>
            <p>
              <GlossaryLinkedText text="Ask about PrEP." />
            </p>
            <GlossaryLinkedProse text="PrEP information." />
          </>,
        ),
      );
      expect(await screen.findAllByRole('link', { name: 'PrEP' })).toHaveLength(2);
      expect(reader.from).toHaveBeenCalledExactlyOnceWith('glossary_link_terms_public');
      expect(reader.select).toHaveBeenCalledWith('surface_form,match_mode,slug');
      expect(reader.limit).toHaveBeenCalledExactlyOnceWith(5000);
    },
  );

  it('renders a fresh cached vocabulary immediately without a network request', async () => {
    const client = createClient();
    client.setQueryData(['glossary-link-vocabulary'], [{ surfaceForm: 'PrEP', slug: 'prep' }]);
    render(
      tree(
        client,
        <p>
          <GlossaryLinkedText text="Ask about PrEP." />
        </p>,
      ),
    );
    expect(screen.getByRole('link', { name: 'PrEP' })).toHaveAttribute('href', '/tags/prep');
    await act(async () => {});
    expect(reader.from).not.toHaveBeenCalled();
  });

  it.runIf(GLOSSARY_LINK_FETCH_ENABLED)(
    'activates for later prose and reuses the cache after navigation',
    async () => {
      const client = createClient();
      const view = render(tree(client, <p>Plain navigation content</p>));
      await act(async () => {});
      expect(reader.from).not.toHaveBeenCalled();
      view.rerender(
        tree(
          client,
          <p>
            <GlossaryLinkedText text="Ask about PrEP." />
          </p>,
        ),
      );
      await screen.findByRole('link', { name: 'PrEP' });
      view.rerender(tree(client, <p>Plain navigation content</p>));
      view.rerender(
        tree(
          client,
          <p>
            <GlossaryLinkedText text="Ask about PrEP again." />
          </p>,
        ),
      );
      expect(screen.getByRole('link', { name: 'PrEP' })).toHaveAttribute('href', '/tags/prep');
      expect(reader.from).toHaveBeenCalledTimes(1);
    },
  );

  it.runIf(GLOSSARY_LINK_FETCH_ENABLED)(
    'keeps prose visible if the vocabulary request fails',
    async () => {
      reader.limit.mockResolvedValue({ data: null, error: { message: 'offline' } });
      const client = createClient();
      render(
        tree(
          client,
          <p>
            <GlossaryLinkedText text="Ask about PrEP." />
          </p>,
        ),
      );
      expect(screen.getByText('Ask about PrEP.')).toBeInTheDocument();
      await waitFor(() =>
        expect(client.getQueryState(['glossary-link-vocabulary'])?.status).toBe('error'),
      );
      expect(reader.limit).toHaveBeenCalledTimes(2);
      expect(screen.getByText('Ask about PrEP.')).toBeInTheDocument();
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
    },
  );
});
