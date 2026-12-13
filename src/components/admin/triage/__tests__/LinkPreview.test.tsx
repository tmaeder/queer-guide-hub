/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LinkPreview } from '../LinkPreview';
import { socialProfile } from '../socialProfile';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke } } }));

const wrap = (ui: React.ReactNode) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      {ui}
    </QueryClientProvider>,
  );

describe('socialProfile', () => {
  it('reads platform and handle from the URL', () => {
    expect(socialProfile('https://www.instagram.com/dtshotel/')).toEqual({
      platform: 'Instagram',
      handle: '@dtshotel',
    });
    expect(socialProfile('https://x.com/@queerguide')?.handle).toBe('@queerguide');
    expect(socialProfile('https://www.instagram.com/p/C123/')?.handle).toBeNull();
    expect(socialProfile('https://dtshotel.com.au/')).toBeNull();
  });
});

describe('LinkPreview', () => {
  it('never fetches a social profile', () => {
    wrap(<LinkPreview url="https://instagram.com/dtshotel" />);
    expect(screen.getByText('Instagram · @dtshotel')).toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalled();
  });

  it('fetches a website only when asked, then shows title, description and host', async () => {
    invoke.mockResolvedValueOnce({
      data: {
        url: 'https://dtshotel.com.au/',
        finalUrl: 'https://www.dtshotel.com.au/',
        title: "DT's Hotel",
        description: 'Pub and drag in Richmond',
        image: null,
      },
      error: null,
    });
    wrap(<LinkPreview url="https://dtshotel.com.au/" />);
    expect(invoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
    expect(await screen.findByText("DT's Hotel")).toBeInTheDocument();
    expect(screen.getByText('Pub and drag in Richmond')).toBeInTheDocument();
    expect(screen.getByText('dtshotel.com.au')).toBeInTheDocument();
    expect(invoke).toHaveBeenCalledWith('admin-link-preview', {
      body: { url: 'https://dtshotel.com.au/' },
    });
  });
});
