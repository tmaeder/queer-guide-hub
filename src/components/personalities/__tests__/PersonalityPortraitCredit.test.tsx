import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, expect, it, vi } from 'vitest';
import { PersonalityPortraitCredit } from '../PersonalityPortraitCredit';

const query = vi.hoisted(() => ({
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
}));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedFrom: () => query }));

beforeEach(() => {
  vi.clearAllMocks();
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.maybeSingle.mockResolvedValue({ data: null, error: null });
});

function show(imageUrl = 'https://upload.wikimedia.org/portrait.jpg') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <figure>
        <PersonalityPortraitCredit imageUrl={imageUrl} />
      </figure>
    </QueryClientProvider>,
  );
}

it('shows the photographer and licence linked to the original source', async () => {
  query.maybeSingle.mockResolvedValue({
    data: {
      attribution: 'Eric Silva, CC BY-SA 2.0, via Wikimedia Commons',
      license: 'CC BY-SA 2.0',
      source_ref: 'https://commons.wikimedia.org/wiki/File:Peaches.jpg',
    },
    error: null,
  });
  show();
  const link = await screen.findByRole('link', { name: /Eric Silva.*CC BY-SA 2.0/ });
  expect(link).toHaveAttribute('href', 'https://commons.wikimedia.org/wiki/File:Peaches.jpg');
  expect(link).toHaveTextContent(/^Eric Silva, CC BY-SA 2.0, via Wikimedia Commons$/);
  expect(link.closest('figcaption')).not.toBeNull();
  expect(query.eq.mock.calls).toEqual([
    ['url', 'https://upload.wikimedia.org/portrait.jpg'],
    ['status', 'active'],
    ['access_level', 'public'],
    ['is_flagged', false],
  ]);
});

it.each([null, { attribution: null, license: null, source_ref: null }])(
  'leaves no empty caption when public credit is unavailable',
  async (data) => {
    query.maybeSingle.mockResolvedValue({ data, error: null });
    const { container } = show();
    await waitFor(() => expect(query.maybeSingle).toHaveBeenCalled());
    expect(container.querySelector('figcaption')).toBeNull();
  },
);

it('renders untrusted attribution as text and rejects executable source links', async () => {
  query.maybeSingle.mockResolvedValue({
    data: {
      attribution: '<script>alert(1)</script> Photographer',
      license: 'CC BY 4.0',
      source_ref: 'javascript:alert(1)',
    },
    error: null,
  });
  const { container } = show();
  await screen.findByText(/Photographer.*CC BY 4.0/);
  expect(screen.queryByRole('link')).toBeNull();
  expect(container.querySelector('script')).toBeNull();
});

it('does not retain the previous portrait credit when the image changes', async () => {
  query.maybeSingle.mockResolvedValueOnce({
    data: { attribution: 'First photographer', license: 'CC0', source_ref: null },
    error: null,
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = (imageUrl: string) => (
    <QueryClientProvider client={client}>
      <figure>
        <PersonalityPortraitCredit imageUrl={imageUrl} />
      </figure>
    </QueryClientProvider>
  );
  const { rerender } = render(view('https://example.org/first.jpg'));
  await screen.findByText(/First photographer/);
  rerender(view('https://example.org/second.jpg'));
  expect(screen.queryByText(/First photographer/)).toBeNull();
  await waitFor(() => expect(query.maybeSingle).toHaveBeenCalledTimes(2));
});
