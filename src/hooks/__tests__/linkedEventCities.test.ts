import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  events: [] as Record<string, unknown>[],
  cities: [] as { id: string; name: string; country_id: string }[],
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => {
      const q: Record<string, unknown> = {};
      const chain = () => q;
      Object.assign(q, { select: chain, in: chain, eq: chain, is: chain, not: chain });
      q.then = (resolve: (r: unknown) => unknown) =>
        resolve({ data: table === 'events' ? state.events : state.cities, error: null });
      return q;
    },
  },
}));

import { linkedEventCities } from '../linkedEventCities';

const visible = {
  city_id: 'z',
  country_id: 'ch',
  is_public: true,
  safety_gated: false,
  gated_location_private: false,
};

describe('linkedEventCities', () => {
  beforeEach(() => {
    state.cities = [{ id: 'z', name: 'Zurich', country_id: 'ch' }];
  });

  it("uses the event's own city, respelled, not the rail's index text", async () => {
    state.events = [{ id: 'e1', city: 'Zürich', ...visible }];
    expect(await linkedEventCities(['e1'])).toEqual(new Map([['e1', 'Zurich']]));
  });

  it('keeps the stored text for gated events and omits events it cannot load', async () => {
    state.events = [{ id: 'e1', city: 'Zürich', ...visible, safety_gated: true }];
    expect(await linkedEventCities(['e1', 'e2'])).toEqual(new Map([['e1', 'Zürich']]));
  });
});
