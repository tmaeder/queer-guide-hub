// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/test-utils';
import { OrgCruisesPanel } from '@/components/hub/modules/OrgCruisesPanel';
import type { ManagedCruise } from '@/lib/cruiseSubmission';

const m = vi.hoisted(() => ({ data: [] as ManagedCruise[], update: vi.fn() }));
vi.mock('@/hooks/useManagedCruises', () => ({
  useManagedCruises: () => ({ data: m.data, isPending: false, error: null, refetch: vi.fn() }),
  useUpdateManagedCruise: () => ({ mutate: m.update, isPending: false, error: null }),
  useRequestCruiseChange: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ user: { id: 'u1', email: 'ops@atlantis.example' } }),
}));
vi.mock('@/hooks/useCruises', () => ({
  useCruiseSailing: () => ({ data: null, isPending: false }),
}));
vi.mock('@/components/submission/CruiseSubmissionSteps', () => ({
  CruiseSubmissionSteps: () => <div data-testid="change-steps" />,
}));

const cruise = (over: Partial<ManagedCruise> = {}): ManagedCruise => ({
  event_id: 'ev1',
  claim_id: 'cl',
  organization_id: 'org',
  organization_name: 'Atlantis Events',
  title: 'Atlantis Caribbean',
  slug: 'atl',
  start_date: '2027-02-01T05:00:00+00:00',
  end_date: '2027-02-08T17:00:00+00:00',
  description: 'Old',
  ticket_url: 'https://a.example',
  price_min: 1999,
  currency: 'USD',
  updated_at: '2026-12-16T10:00:00+00:00',
  ship_name: 'Resilient Lady',
  booking_status: 'on_sale',
  status_checked_at: null,
  price_includes: ['taxes'],
  change_pending: false,
  ...over,
});

beforeEach(() => {
  m.update.mockReset();
  m.data = [cruise(), cruise({ event_id: 'other', organization_id: 'org2', title: 'Not ours' })];
});

describe('OrgCruisesPanel', () => {
  it('lists only the cruises of this organisation', () => {
    renderWithProviders(<OrgCruisesPanel organizationId="org" />);
    expect(screen.getByText('Atlantis Caribbean')).toBeInTheDocument();
    expect(screen.queryByText('Not ours')).toBeNull();
  });

  it('saves the live fields with the version it loaded', () => {
    renderWithProviders(<OrgCruisesPanel organizationId="org" />);
    fireEvent.click(screen.getByRole('button', { name: 'ownership.cruises.update' }));
    fireEvent.change(screen.getByLabelText('contributeForm.cruise.priceFrom'), {
      target: { value: '1799' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'ownership.cruises.save' }));
    expect(m.update).toHaveBeenCalledWith(
      {
        eventId: 'ev1',
        expectedUpdatedAt: '2026-12-16T10:00:00+00:00',
        changes: {
          booking_status: 'on_sale',
          price_min: '1799',
          currency: 'USD',
          price_includes: ['taxes'],
          ticket_url: 'https://a.example',
          description: 'Old',
        },
      },
      expect.anything(),
    );
  });

  it('offers a change request only when none is waiting', () => {
    m.data = [cruise({ change_pending: true })];
    renderWithProviders(<OrgCruisesPanel organizationId="org" />);
    expect(screen.getByText('ownership.cruises.changePending')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'ownership.cruises.requestChange' })).toBeNull();
  });

  it('opens the prefilled change request', () => {
    renderWithProviders(<OrgCruisesPanel organizationId="org" />);
    fireEvent.click(screen.getByRole('button', { name: 'ownership.cruises.requestChange' }));
    expect(screen.getByTestId('change-steps')).toBeInTheDocument();
    expect(screen.getByLabelText('ownership.cruises.cruiseTitle')).toHaveValue(
      'Atlantis Caribbean',
    );
  });
});
