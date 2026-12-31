import { describe, expect, it, vi } from 'vitest';
import { fireEvent, renderWithProviders, screen, waitFor } from '@/test/test-utils';
import type { TripWithDetails } from '@/hooks/useTrips';

const authUser = vi.hoisted(() => ({ current: { id: 'user-1' } as { id: string } | null }));
const deleteMutateSpy = vi.hoisted(() => vi.fn());
const navigateSpy = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: authUser.current }) }));
vi.mock('@/hooks/useLocalizedNavigate', () => ({ useLocalizedNavigate: () => navigateSpy }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: vi.fn() }) }));
vi.mock('@/hooks/useTrips', () => ({
  canDeleteTrip: (trip: { owner_id: string }, userId?: string | null) =>
    Boolean(userId) && trip.owner_id === userId,
  TripNotDeletedError: class TripNotDeletedError extends Error {},
  useTripMutations: () => ({ deleteTrip: { mutate: deleteMutateSpy, isPending: false } }),
}));
import { TripWorkspaceHero } from '../TripWorkspaceHero';

function makeTrip(overrides: Partial<TripWithDetails> = {}): TripWithDetails {
  return {
    id: 'trip-42',
    owner_id: 'user-1',
    title: 'Berlin after dark',
    description: null,
    cover_image_url: null,
    start_date: '2026-06-01',
    end_date: '2026-06-05',
    currency: 'EUR',
    status: 'planning',
    is_public: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    primary_city_id: 'berlin',
    primary_country_id: 'de',
    primary_city_name: 'Berlin',
    primary_country_code: 'DE',
    timezone: 'Europe/Berlin',
    trip_members: [],
    trip_days: [],
    trip_places: [],
    ...overrides,
  };
}

describe('TripWorkspaceHero', () => {
  it('leads with trip identity and useful context', () => {
    renderWithProviders(
      <TripWorkspaceHero
        trip={makeTrip()}
        dateRange="Jun 1 – Jun 5, 2026 · 5 days"
        statusLabel="Planning"
      />,
    );
    expect(screen.getByRole('heading', { name: 'Berlin after dark' })).toBeInTheDocument();
    expect(screen.getAllByText('Berlin')).toHaveLength(2);
    expect(screen.getByText(/Jun 1 – Jun 5/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /choose a place to stay/i })).toBeInTheDocument();
  });

  it('uses a saved event photo when the trip has no explicit cover', () => {
    const { container } = renderWithProviders(
      <TripWorkspaceHero
        trip={makeTrip({
          trip_places: [
            {
              id: 'place-1',
              events: { images: ['https://images.example/berlin.jpg'] },
            } as TripWithDetails['trip_places'][number],
          ],
        })}
        dateRange={null}
        statusLabel="Planning"
      />,
    );
    const cover = container.querySelector('header img')!;
    expect(cover).toHaveClass('object-cover', 'absolute', 'h-full', 'w-full');
    expect(cover).toHaveAttribute('src', 'https://images.example/berlin.jpg');
    expect(cover.parentElement).toHaveClass('h-[22rem]', 'w-full', 'overflow-hidden');
    expect(cover.parentElement).toHaveAttribute('aria-hidden', 'true');
    expect(cover.parentElement).not.toContainElement(
      screen.getByRole('heading', { name: 'Berlin after dark' }),
    );
    expect(cover.parentElement).not.toContainElement(
      screen.getByRole('link', { name: /choose a place to stay/i }),
    );
    expect(cover.parentElement).not.toContainElement(
      screen.getByRole('button', { name: /trip actions/i }),
    );
  });

  it('lets the owner delete the trip and then leaves its page', async () => {
    deleteMutateSpy.mockImplementation((_id: string, opts: { onSuccess?: () => void }) =>
      opts.onSuccess?.(),
    );
    renderWithProviders(
      <TripWorkspaceHero trip={makeTrip()} dateRange={null} statusLabel="Planning" />,
    );
    const menuBtn = screen.getByRole('button', { name: /trip actions/i });
    fireEvent.pointerDown(menuBtn, { button: 0, pointerType: 'mouse' });
    fireEvent.click(menuBtn);
    await waitFor(() => expect(screen.getByRole('menuitem')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('menuitem'));
    const dialog = await screen.findByRole('dialog');
    const confirm = Array.from(dialog.querySelectorAll('button')).find(
      (b) => !/cancel/i.test(b.textContent ?? '') && b.textContent?.trim(),
    );
    expect(confirm).toBeTruthy();
    fireEvent.click(confirm!);
    expect(deleteMutateSpy).toHaveBeenCalledWith('trip-42', expect.any(Object));
    expect(navigateSpy).toHaveBeenCalledWith('/hub/plans');
  });

  it('shows no trip actions to members who are not the owner', () => {
    authUser.current = { id: 'someone-else' };
    try {
      const { container } = renderWithProviders(
        <TripWorkspaceHero
          trip={makeTrip({ cover_image_url: 'https://images.example/private-cover.jpg' })}
          dateRange={null}
          statusLabel="Planning"
        />,
      );
      expect(container.querySelector('header img')).toHaveAttribute(
        'src',
        'https://images.example/private-cover.jpg',
      );
      expect(screen.queryByRole('button', { name: /trip actions/i })).not.toBeInTheDocument();
    } finally {
      authUser.current = { id: 'user-1' };
    }
  });
});
