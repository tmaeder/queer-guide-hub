import { describe, it, expect, vi } from 'vitest';

vi.mock('@/integrations/supabase/client', () => ({ supabase: {} }));

import { groupStolpersteine, type StolpersteinItem } from '@/hooks/useGeoPlaces';

const stone = (name: string, city: string | null, country: string | null): StolpersteinItem => ({
  id: name,
  name,
  slug: name.toLowerCase(),
  description: null,
  address: null,
  city,
  country,
});

describe('groupStolpersteine', () => {
  it('groups by country then city, both sorted, and keeps unknown places', () => {
    const groups = groupStolpersteine([
      stone('B', 'Hamburg', 'Germany'),
      stone('A', 'Berlin', 'Germany'),
      stone('C', 'Vienna', 'Austria'),
      stone('D', 'Berlin', 'Germany'),
      stone('E', null, null),
    ]);
    expect(groups.map((g) => g.country)).toEqual(['', 'Austria', 'Germany']);
    const germany = groups.find((g) => g.country === 'Germany')!;
    expect(germany.cities.map((c) => c.city)).toEqual(['Berlin', 'Hamburg']);
    expect(germany.cities[0].stones.map((s) => s.name)).toEqual(['A', 'D']);
  });
});
