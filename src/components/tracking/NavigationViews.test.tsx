import { StrictMode } from 'react';
import { act, render } from '@testing-library/react';
import { MemoryRouter, useNavigate, type NavigateFunction } from 'react-router';
import { afterEach, expect, it, vi } from 'vitest';
import { NavigationViews } from './NavigationViews';

afterEach(() => vi.unstubAllGlobals());

it('counts each internal page once, including history traversal, without sending sensitive paths', async () => {
  const send = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('fetch', send);
  let go: NavigateFunction;
  function Control() {
    go = useNavigate();
    return <NavigationViews />;
  }
  render(
    <StrictMode>
      <MemoryRouter initialEntries={['/news']}>
        <Control />
      </MemoryRouter>
    </StrictMode>,
  );
  const visit = async (to: string, replace = false) =>
    act(async () => {
      await go(to, { replace });
    });
  await visit('/news?q=sensitive#section');
  await visit('/de/news/');
  await visit('/about', true);
  await visit('/de/admin/analytics');
  expect(send).not.toHaveBeenCalled();
  await visit('/events?secret=abc');
  await visit('/events#list');
  await visit('/venues/private-name');
  await act(async () => {
    await go(-1);
  });
  expect(send.mock.calls.map(([url, opts]) => [url, opts.headers['X-QG-Page']])).toEqual([
    ['/api/navigation', '/events'],
    ['/api/navigation', '/venues/*'],
    ['/api/navigation', '/events'],
  ]);
  expect(send.mock.calls[0][1]).toMatchObject({
    credentials: 'omit',
    referrerPolicy: 'origin',
    method: 'POST',
  });
  vi.stubGlobal('doNotTrack', '1');
  await visit('/cities');
  expect(send).toHaveBeenCalledTimes(3);
});

it.each(['1', '0'])(
  'counts link, Back and Forward once each only when eligible (DNT %s)',
  async (dnt) => {
    vi.stubGlobal('doNotTrack', dnt);
    const send = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('fetch', send);
    let go: NavigateFunction;
    function Routes() {
      go = useNavigate();
      return <NavigationViews />;
    }
    render(
      <StrictMode>
        <MemoryRouter initialEntries={['/about']}>
          <Routes />
        </MemoryRouter>
      </StrictMode>,
    );
    expect(send).not.toHaveBeenCalled();
    await act(async () => {
      await go('/privacy');
    });
    await act(async () => {
      await go(-1);
    });
    await act(async () => {
      await go(1);
    });
    await act(async () => {
      await go('/privacy#your-rights');
    });
    expect(send.mock.calls.map(([, opts]) => opts.headers['X-QG-Page'])).toEqual(
      dnt === '1' ? [] : ['/privacy', '/about', '/privacy'],
    );
  },
);

it('waits for the first page view before reading the route list', async () => {
  const readPaths = vi.fn(() => ['/events', '/events/:slug', '/about']);
  vi.resetModules();
  vi.doMock('../../../functions/_lib/appRoutes.json', () => ({
    default: {
      get paths() {
        return readPaths();
      },
    },
  }));
  try {
    const { pageLabel } = await import('@/lib/analyticsPageLabel');
    expect(readPaths).not.toHaveBeenCalled();
    expect(pageLabel('/events')).toBe('/events');
    expect(pageLabel('/events/private-slug')).toBe('/events/*');
    expect(pageLabel('/@private')).toBe('/@handle');
    expect(readPaths).toHaveBeenCalledTimes(1);
  } finally {
    vi.doUnmock('../../../functions/_lib/appRoutes.json');
    vi.resetModules();
  }
});
