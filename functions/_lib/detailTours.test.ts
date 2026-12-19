import { afterEach, describe, expect, it, vi } from 'vitest';
import { isDetailPath, resolveDetailRoute } from './detail';

const id = '11111111-1111-4111-8111-111111111111';
const path = `/events/tours/${id}`;
const env = {
  SUPABASE_URL: 'https://db.example',
  SUPABASE_ANON_KEY: 'test',
  ASSETS: { fetch: globalThis.fetch },
};
const tour = {
  id,
  title: 'Alpine trip',
  title_i18n: { de: 'Alpenreise' },
  description: 'Group trip.',
  description_i18n: { de: 'Gruppenreise.' },
  published: true,
  source_url: 'https://operator.example/trip',
  source_name: 'Operator',
  image_url: 'https://img.queer.guide/trip.jpg',
};
afterEach(() => vi.unstubAllGlobals());

describe('tour detail crawler routes', () => {
  it('recognizes trip details and reserves catalogue route', () => {
    expect(isDetailPath(path)).toBe(true);
    expect(isDetailPath('/events/tours')).toBe(false);
  });
  it('serves retreat details under /events/retreats with a Retreats back link', async () => {
    expect(isDetailPath(`/events/retreats/${id}`)).toBe(true);
    expect(isDetailPath('/events/retreats')).toBe(false);
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify([{ ...tour, tour_type: 'retreat' }]), { status: 200 }),
        ),
    );
    const result = await resolveDetailRoute(env, `/events/retreats/${id}`);
    expect(result?.body).toContain('href="/events/retreats"');
    expect(result?.jsonLd).toContain(`/events/retreats/${id}`);
  });
  it('publishes localized trip metadata and internal canonical', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify([tour]), { status: 200 })),
    );
    const result = await resolveDetailRoute(env, path, 'de');
    expect(result?.meta.title).toContain('Alpenreise');
    expect(result?.meta.description).toContain('Gruppenreise.');
    expect(result?.body).toContain('https://operator.example/trip');
    expect(result?.jsonLd).toContain(path);
  });
  it('withholds hidden departures and safety-gated parent content', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify([{ ...tour, published: false }]), { status: 200 }),
        ),
    );
    expect(await resolveDetailRoute(env, path)).toBeNull();
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify([{ ...tour, event_id: id }]), { status: 200 }),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify([{ safety_gated: true }]), { status: 200 }),
        ),
    );
    const gated = await resolveDetailRoute(env, path);
    expect(gated?.indexable).toBe(false);
    expect(gated?.body).not.toContain('Alpine trip');
  });
});
