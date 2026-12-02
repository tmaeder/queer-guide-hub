/**
 * @vitest-environment jsdom
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

const calls: Array<{ kind: string | null }> = [];
const state = vi.hoisted(() => ({ isError: false, isPlaceholderData: false, refetch: vi.fn() }));
const spot = (id: string, kind: 'place' | 'organization', name: string) => ({
  id,
  kind,
  slug: `s-${id}`,
  name,
  category: kind === 'place' ? 'bar' : null,
  roles: kind === 'place' ? [] : ['support'],
  city: 'Berlin',
  country_id: null,
  latitude: null,
  longitude: null,
  image_url: null,
  total_count: 100,
});

vi.mock('@/hooks/useMeta', () => ({ useMeta: () => undefined }));
vi.mock('@/contexts/BreadcrumbContext', () => ({ useBreadcrumbs: () => undefined }));
vi.mock('@/hooks/useSpotsList', () => ({
  SPOTS_PAGE_SIZE: 48,
  useSpotsList: (opts: { kind: string | null }) => {
    calls.push({ kind: opts.kind });
    return {
      isPending: false,
      ...state,
      data: [spot('1', 'place', 'SchwuZ'), spot('2', 'organization', 'Schwulenberatung')],
    };
  },
}));

import Spots from '../Spots';

const renderAt = (url = '/spots') =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <Spots />
    </MemoryRouter>,
  );

beforeEach(() => {
  calls.length = 0;
  state.isError = false;
  state.isPlaceholderData = false;
  state.refetch.mockClear();
});

describe('/spots directory', () => {
  it('lists both kinds, each linking into its own URL tree while the switch is off', () => {
    renderAt();
    expect(screen.getByRole('link', { name: 'SchwuZ' }).getAttribute('href')).toBe('/venues/s-1');
    expect(screen.getByRole('link', { name: 'Schwulenberatung' }).getAttribute('href')).toBe(
      '/organizations/s-2',
    );
  });

  it('filters by kind through the chips', async () => {
    renderAt();
    expect(calls.at(-1)?.kind).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Organizations' }));
    expect(calls.at(-1)?.kind).toBe('organization');
    expect(screen.getByRole('button', { name: 'Organizations' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    await userEvent.click(screen.getByRole('button', { name: 'Places' }));
    expect(calls.at(-1)?.kind).toBe('place');
  });

  it('reads the kind from the URL', () => {
    renderAt('/spots?kind=place');
    expect(calls.at(-1)?.kind).toBe('place');
  });

  it('shows fetch failures and lets the reader retry', async () => {
    state.isError = true;
    renderAt();
    expect(screen.getByRole('alert')).toHaveTextContent('Could not load spots.');
    expect(screen.queryByText('No spots yet.')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(state.refetch).toHaveBeenCalledOnce();
  });

  it('blocks pagination while the previous page is shown', async () => {
    state.isPlaceholderData = true;
    renderAt();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
  });
});
