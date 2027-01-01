/** @vitest-environment jsdom */
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc }));
import { LocationStampReportPanel } from '../LocationStampReportPanel';

const show = (data: unknown) => {
  rpc.mockResolvedValue({ data, error: null });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <LocationStampReportPanel />
      </MemoryRouter>
    </QueryClientProvider>,
  );
};

describe('LocationStampReportPanel', () => {
  beforeEach(() => rpc.mockReset());

  it('lists what a lock would have stopped and who wrote it', async () => {
    show({
      recording: true,
      locations: 79,
      fields: [{ field: 'phone', automatic: 3, by_people: 1, accepted: 2 }],
      recent: [
        {
          id: 1,
          venue_id: 'v-1',
          name: 'Bar',
          city: 'Berlin',
          field: 'phone',
          stamped_value: null,
          attempted_value: '+49301',
          by_person: false,
          writer: 'public.nightly_fill',
          hits: 4,
          last_seen_at: '2027-01-02T10:00:00Z',
          accepted_at: null,
        },
      ],
    });
    expect(await screen.findByText('79')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Bar, Berlin' })).toHaveAttribute(
      'href',
      expect.stringContaining('/admin/content/venues?edit=v-1'),
    );
    expect(screen.getByText('public.nightly_fill (4x)')).toBeInTheDocument();
    expect(screen.getByText('Empty')).toBeInTheDocument();
  });

  it('says so when nothing is being recorded', async () => {
    show({ recording: false, locations: 0, fields: [], recent: [] });
    expect(await screen.findByRole('alert')).toHaveTextContent('Recording is off');
  });
});
