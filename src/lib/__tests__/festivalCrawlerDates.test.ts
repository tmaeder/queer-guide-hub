import { beforeEach, describe, expect, it, vi } from 'vitest';
const { fetchRows } = vi.hoisted(() => ({ fetchRows: vi.fn() }));
vi.mock('../../../functions/_lib/sitemap', () => ({ fetchRows }));
import { resolveDetailRoute } from '../../../functions/_lib/detail';

const env = {
  SUPABASE_URL: 'https://example.test',
  SUPABASE_ANON_KEY: 'test-key',
  ASSETS: { fetch },
};

describe('festival crawler dates', () => {
  beforeEach(() => fetchRows.mockReset());

  it.each(['projected', 'confirmed'])(
    'renders %s dates without publishing guesses as structured dates',
    async (status) => {
      fetchRows.mockImplementation(async (_env, table) =>
        table === 'festivals_crawlable'
          ? [
              {
                id: 'festival',
                name: 'Test Pride',
                slug: 'test-pride',
                city: 'Test City',
                country: 'GB',
              },
            ]
          : table === 'events'
            ? [
                {
                  title: 'Test Pride 2099',
                  slug: 'test-pride-2099',
                  start_date: '2099-06-14T00:00:00Z',
                  end_date: '2099-06-16T00:00:00Z',
                  date_status: status,
                  start_date_precision: 'day',
                  start_time_status: 'pending',
                },
              ]
            : [],
      );
      const result = await resolveDetailRoute(env, '/festivals/test-pride');
      expect(result).not.toBeNull();
      expect(fetchRows.mock.calls.find((call) => call[1] === 'events')?.[2]).toContain(
        'date_status',
      );
      if (status === 'projected') {
        expect(result!.meta.description).toContain('Expected June 2099');
        expect(result!.body).toContain('Expected June 2099');
        expect(result!.jsonLd).not.toContain('startDate');
        expect(result!.body).not.toContain('2099-06-14');
      } else {
        expect(result!.body).toContain('2099-06-14');
        expect(result!.jsonLd).toContain('startDate');
        expect(result!.body).not.toContain('Expected');
      }
    },
  );
});
