import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import type { ReviewItem } from '@/hooks/useAdminReview';
import { VenueAddressOnlyEditor, VenueLocationOnlyReview } from '../VenueLocationOnlyReview';
import {
  isVenueLocationOnlyReview,
  venueLocationOnlyPayload,
  type LocationContext,
} from '../venueLocationOnly';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'admin' } }) }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedSupabase: { rpc } }));
const item = {
  id: 'review',
  queue_type: 'general-review',
  content_type: 'venue',
  entity_table: 'venues',
  meta: {
    review_type: 'city_link_conflict',
    details: {
      reason: 'distant city',
      restricted: false,
      hard_blocker: true,
      evidence: 'verified-current',
    },
  },
} as unknown as ReviewItem;
const context: LocationContext = {
  venue_id: 'venue',
  name: 'Existing place',
  city: 'Cologne',
  state: 'North Rhine-Westphalia',
  country: 'DE',
  postal_code: '50667',
  address: 'Example Street 18',
  updated_at: 'timestamp',
  evidence: 'verified-current',
  address_editable: true,
  candidates: [
    {
      id: 'city',
      name: 'Düsseldorf',
      region_name: 'North Rhine-Westphalia',
      region_code: 'DE-NW',
      distance_m: 500,
    },
  ],
};
const client = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });

describe('venue location-only review', () => {
  it('requests only review identity and holds the save until source and explicit evidence confirmation', async () => {
    rpc
      .mockReset()
      .mockImplementation((name: string) =>
        name === 'get_review_venue_location_only_context'
          ? { abortSignal: () => Promise.resolve({ data: context, error: null }) }
          : name === 'check_review_location_duplicate'
            ? { abortSignal: () => Promise.resolve({ data: { duplicate: false }, error: null }) }
            : Promise.resolve({ data: { venue_id: 'venue' }, error: null }),
      );
    const edit = vi.fn();
    render(
      <QueryClientProvider client={client()}>
        <VenueLocationOnlyReview item={item} onEditingChange={edit} />
      </QueryClientProvider>,
    );
    expect(rpc).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Correct location only' }));
    await screen.findByLabelText('Verified existing city');
    expect(rpc).toHaveBeenCalledWith('get_review_venue_location_only_context', {
      p_review_id: 'review',
    });
    expect(edit).toHaveBeenCalledWith(true);
    fireEvent.change(screen.getByLabelText('Verified existing city'), {
      target: { value: 'city' },
    });
    fireEvent.change(screen.getByLabelText('Verified postal code'), { target: { value: '40213' } });
    fireEvent.change(screen.getByLabelText('Verified source URL'), {
      target: { value: 'https://example.org/official' },
    });
    fireEvent.change(screen.getByLabelText('What the source verifies'), {
      target: { value: 'Official source confirms the same venue and exact street and postcode.' },
    });
    const save = screen.getByRole('button', { name: 'Save location only' });
    expect(save).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.change(screen.getByLabelText('Verified postal code'), { target: { value: '40212' } });
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Verified postal code'), { target: { value: '40213' } });
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(() =>
      expect(screen.getByText(/no organisation was created/)).toBeInTheDocument(),
    );
    expect(rpc).toHaveBeenCalledWith(
      'save_review_venue_location_only',
      venueLocationOnlyPayload('review', context, {
        cityId: 'city',
        postal: '40213',
        address: 'Example Street 18',
        source: 'https://example.org/official',
        note: 'Official source confirms the same venue and exact street and postcode.',
        confirmed: true,
      }),
    );
    expect(edit).toHaveBeenCalledWith(false);
  });
  it('blocks matching drafts and discards the warning after an address edit', async () => {
    rpc.mockReset().mockImplementation((name, args) => ({
      abortSignal: () =>
        Promise.resolve({
          data:
            name === 'get_review_venue_location_only_context'
              ? context
              : { duplicate: args.p_address === context.address, slug: 'existing-venue' },
          error: null,
        }),
    }));
    render(
      <QueryClientProvider client={client()}>
        <VenueLocationOnlyReview item={item} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Correct location only' }));
    fireEvent.change(await screen.findByLabelText('Verified existing city'), {
      target: { value: 'city' },
    });
    fireEvent.change(screen.getByLabelText('Verified postal code'), { target: { value: '40213' } });
    fireEvent.change(screen.getByLabelText('Verified source URL'), {
      target: { value: 'https://example.org' },
    });
    fireEvent.change(screen.getByLabelText('What the source verifies'), {
      target: { value: 'Official venue address and city verified.' },
    });
    fireEvent.click(screen.getByRole('checkbox'));
    const save = screen.getByRole('button', { name: 'Save location only' });
    expect(save).toBeDisabled();
    expect(await screen.findByRole('link', { name: 'Open matching venue' })).toHaveAttribute(
      'href',
      '/venues/existing-venue',
    );
    expect(save).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Street address'), {
      target: { value: 'Other Street 20' },
    });
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => expect(save).toBeEnabled());
    expect(rpc).toHaveBeenCalledTimes(3);
  });
  it('corrects address only without a review ID, city change or organisation creation', async () => {
    rpc.mockReset().mockImplementation((name: string) =>
      name === 'get_venue_address_only_context'
        ? {
            abortSignal: () =>
              Promise.resolve({
                data: { ...context, city: 'Düsseldorf', candidates: [], evidence: undefined },
                error: null,
              }),
          }
        : Promise.resolve({ data: { venue_id: 'venue' }, error: null }),
    );
    const edit = vi.fn();
    render(
      <QueryClientProvider client={client()}>
        <VenueAddressOnlyEditor venueId="venue" onEditingChange={edit} />
      </QueryClientProvider>,
    );
    expect(rpc).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Correct address/postal code only' }));
    await screen.findByLabelText('Verified postal code');
    expect(screen.queryByLabelText('Verified existing city')).not.toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith('get_venue_address_only_context', { p_venue_id: 'venue' });
    fireEvent.change(screen.getByLabelText('Verified postal code'), { target: { value: '40213' } });
    fireEvent.change(screen.getByLabelText('Verified source URL'), {
      target: { value: 'https://example.org/official' },
    });
    fireEvent.change(screen.getByLabelText('What the source verifies'), {
      target: { value: 'Official source confirms the same venue and postcode.' },
    });
    const save = screen.getByRole('button', { name: 'Save location only' });
    expect(save).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(save);
    await screen.findByText(/Address saved without creating an organisation/);
    expect(rpc).toHaveBeenCalledWith('save_venue_address_only', {
      p_venue_id: 'venue',
      p_expected_updated_at: 'timestamp',
      p_postal_code: '40213',
      p_address: 'Example Street 18',
      p_source_url: 'https://example.org/official',
      p_source_note: 'Official source confirms the same venue and postcode.',
      p_confirmed: true,
    });
  });
  it('rejects protected, generic and grouped findings before exposing a correction form', () => {
    expect(isVenueLocationOnlyReview(item)).toBe(true);
    expect(
      isVenueLocationOnlyReview({
        ...item,
        meta: {
          ...item.meta,
          details: { reason: 'distant city', restricted: true, hard_blocker: true },
        },
      }),
    ).toBe(false);
    expect(
      isVenueLocationOnlyReview({
        ...item,
        meta: {
          ...item.meta,
          details: {
            reason: 'distant city',
            restricted: false,
            hard_blocker: true,
            member_ids: ['other'],
          },
        },
      }),
    ).toBe(false);
    expect(
      isVenueLocationOnlyReview({
        ...item,
        meta: {
          ...item.meta,
          details: { reason: 'region conflict', restricted: false, hard_blocker: true },
        },
      }),
    ).toBe(false);
  });
});
