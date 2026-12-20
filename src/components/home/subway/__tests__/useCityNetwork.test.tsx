import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, waitFor } from '@testing-library/react';
import { CITY_NETWORKS } from '../cityNetworkGeometry';
import { cityNetworkBucket } from '../cityNetworkBucket';

/**
 * The app build loads geometry per bucket; Vitest normally gets every city
 * preloaded (scripts/vite/city-network-split.ts). This suite replaces the
 * loader with the APP behaviour so the asynchronous path is the one tested.
 */
const load = vi.fn<(n: number) => Promise<Record<string, unknown>>>();
vi.mock('virtual:qg-city-network-loader', () => ({
  preloaded: null,
  loadCityNetworkBucket: (n: number) => load(n),
}));

const bucketOf = (n: number) =>
  Object.fromEntries(Object.entries(CITY_NETWORKS).filter(([s]) => cityNetworkBucket(s) === n));

const [slug, network] = Object.entries(CITY_NETWORKS)[0];
// A city in a DIFFERENT bucket, to prove only one bucket is requested.
const [otherSlug] = Object.entries(CITY_NETWORKS).find(
  ([s]) => cityNetworkBucket(s) !== cityNetworkBucket(slug),
)!;

async function freshModules() {
  vi.resetModules();
  const hook = await import('../useCityNetwork');
  const component = await import('../CityNetwork');
  return { ...hook, ...component };
}

afterEach(() => load.mockReset());

describe('useCityNetwork (per-bucket loading)', () => {
  it('fetches only the bucket holding this city, then draws it', async () => {
    load.mockImplementation((n) => Promise.resolve(bucketOf(n)));
    const { useCityNetwork } = await freshModules();
    const { result } = renderHook(() => useCityNetwork(slug));
    expect(result.current).toEqual({ network: null, pending: true });
    await waitFor(() => expect(result.current.pending).toBe(false));
    expect(result.current.network).toEqual(network);
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith(cityNetworkBucket(slug));
    expect(load).not.toHaveBeenCalledWith(cityNetworkBucket(otherSlug));
  });

  it('answers synchronously once the bucket is cached, and fetches it once', async () => {
    load.mockImplementation((n) => Promise.resolve(bucketOf(n)));
    const { useCityNetwork, peekCityNetwork } = await freshModules();
    const first = renderHook(() => useCityNetwork(slug));
    const second = renderHook(() => useCityNetwork(slug));
    await waitFor(() => expect(first.result.current.pending).toBe(false));
    expect(peekCityNetwork(slug)).toEqual(network);
    const later = renderHook(() => useCityNetwork(slug));
    expect(later.result.current.pending).toBe(false);
    expect(second.result.current.network).toEqual(network);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('never fetches for a city with no network', async () => {
    const { useCityNetwork } = await freshModules();
    const { result } = renderHook(() => useCityNetwork('a-city-that-does-not-exist'));
    expect(result.current).toEqual({ network: null, pending: false });
    expect(load).not.toHaveBeenCalled();
  });

  it('a failed chunk leaves the slot empty and is asked for again on the next mount', async () => {
    load.mockRejectedValueOnce(new Error('chunk 404'));
    const { useCityNetwork } = await freshModules();
    const failed = renderHook(() => useCityNetwork(slug));
    await act(async () => {
      await Promise.resolve();
    });
    expect(failed.result.current).toEqual({ network: null, pending: true });
    load.mockImplementation((n) => Promise.resolve(bucketOf(n)));
    const retry = renderHook(() => useCityNetwork(slug));
    await waitFor(() => expect(retry.result.current.pending).toBe(false));
    expect(retry.result.current.network).toEqual(network);
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('CityNetwork holds an empty box while loading, never the template line', async () => {
    let resolve!: (v: Record<string, unknown>) => void;
    load.mockImplementation(() => new Promise((r) => (resolve = r)));
    const { CityNetwork } = await freshModules();
    const { container } = render(<CityNetwork slug={slug} index={0} />);
    expect(container.querySelector('svg')).not.toBeNull();
    expect(container.querySelectorAll('path')).toHaveLength(0);
    await act(async () => resolve(bucketOf(cityNetworkBucket(slug))));
    await waitFor(() =>
      expect(container.querySelectorAll('path')).toHaveLength(network.lines.length),
    );
  });
});
