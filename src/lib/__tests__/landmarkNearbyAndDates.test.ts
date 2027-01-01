import { describe, it, expect } from 'vitest';
import { formatLandmarkDate } from '@/lib/landmarkContent';
import { rankLandmarkNearby } from '@/hooks/useGeoPlaces';

describe('formatLandmarkDate', () => {
  it('prints only the precision the record has', () => {
    expect(formatLandmarkDate('1993-01-01', 'year', 'en')).toBe('1993');
    expect(formatLandmarkDate('1990-01-01', 'decade', 'en')).toBe('1990s');
    expect(formatLandmarkDate('2016-06-01', 'month', 'en')).toBe('June 2016');
    expect(formatLandmarkDate('2016-06-12', 'day', 'en')).toBe('June 12, 2016');
    expect(formatLandmarkDate(null, 'year')).toBeNull();
  });
});

describe('rankLandmarkNearby', () => {
  const row = (id: string, lat: number | null, lng: number | null, slug: string | null = id) => ({
    id,
    name: id,
    slug,
    category: 'bar',
    latitude: lat,
    longitude: lng,
  });

  it('keeps venues inside 1.5 km, nearest first, and drops unroutable rows', () => {
    const out = rankLandmarkNearby(52.52, 13.4, [
      row('far', 52.6, 13.4), // ~8.9 km
      row('mid', 52.525, 13.4), // ~556 m
      row('near', 52.521, 13.4), // ~111 m
      row('nocoords', null, null),
      row('noslug', 52.52, 13.4, null),
    ]);
    expect(out.map((v) => v.id)).toEqual(['near', 'mid']);
    expect(out[0].distanceM).toBeGreaterThan(100);
    expect(out[0].distanceM).toBeLessThan(120);
  });

  it('caps at six', () => {
    const rows = Array.from({ length: 10 }, (_, i) => row(`v${i}`, 52.52 + i * 0.0001, 13.4));
    expect(rankLandmarkNearby(52.52, 13.4, rows)).toHaveLength(6);
  });
});
