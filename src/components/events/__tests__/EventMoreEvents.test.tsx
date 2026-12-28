/**
 * @vitest-environment jsdom
 */
import '@/i18n';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/test-utils';

const { rows } = vi.hoisted(() => ({ rows: { current: [] as Record<string, unknown>[] } }));
vi.mock('@/lib/searchClient', async (original) => ({
  ...(await original<object>()),
  // A cached answer: still lists the festival that has been merged since.
  fetchTrending: vi.fn(async () => [
    {
      id: 'merged',
      entity_id: 'merged',
      slug: 'old',
      title: 'Gay8 Festival Miami Street Festival',
    },
    { id: 'hidden', entity_id: 'hidden', slug: 'hidden', title: 'Taken down' },
    { id: 'live', entity_id: 'live', slug: 'live', title: 'Winter Party Festival' },
  ]),
  fetchSimilar: vi.fn(async () => []),
}));
vi.mock('@/hooks/useRelatedByTags', () => ({ fetchRelatedByTagsClient: vi.fn(async () => []) }));
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: () => ({ select: () => ({ in: async () => ({ data: rows.current, error: null }) }) }),
  },
}));
vi.mock('@/hooks/useSearchActions', () => ({ useTrackClick: () => vi.fn() }));

import { EventMoreEvents } from '../EventMoreEvents';

describe('EventMoreEvents', () => {
  beforeEach(() => {
    rows.current = [
      { id: 'merged', start_date: '2027-02-14T00:00:00Z', duplicate_of_id: 'freedom-fest' },
      { id: 'live', start_date: '2027-03-03T00:00:00Z', duplicate_of_id: null },
    ];
  });

  it.each([true, false])(
    'never recommends a merged or removed event (compact %s)',
    async (compact) => {
      renderWithProviders(
        <EventMoreEvents
          eventId="freedom-fest"
          city="Miami"
          compact={compact}
          current={{ title: 'Freedom Fest 2027', start_date: '2027-02-13T16:00:00Z' }}
        />,
      );
      expect(await screen.findByText('Winter Party Festival')).toBeInTheDocument();
      expect(screen.queryByText(/Gay8/)).toBeNull();
      expect(screen.queryByText('Taken down')).toBeNull();
    },
  );

  it('renders nothing when only merged events were found', async () => {
    rows.current = rows.current.slice(0, 1);
    renderWithProviders(<EventMoreEvents eventId="freedom-fest" city="Miami" />);
    await waitFor(() => expect(screen.queryByRole('region')).toBeNull());
    expect(screen.queryByText(/Gay8/)).toBeNull();
  });
});
