/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const api = vi.hoisted(() => ({
  saveProfile: vi.fn(),
  mutate: vi.fn(),
  guess: vi.fn(),
  travelPrefs: { preferred_transport: [], home_city_id: null } as Record<string, unknown>,
}));

vi.mock('@/hooks/useTravelPreferencesEditor', () => ({
  fetchProfileTravelPreferences: vi.fn().mockResolvedValue(null),
  fetchTravelPrefsHomeCity: vi.fn().mockResolvedValue(null),
  guessHomeCityFromProfile: (...a: unknown[]) => api.guess(...a),
  saveProfileTravelPreferences: (...a: unknown[]) => api.saveProfile(...a),
}));
vi.mock('@/hooks/useUserTravelPreferences', () => ({
  useUserTravelPreferences: () => ({ data: api.travelPrefs }),
  useUpdateUserTravelPreferences: () => ({ mutateAsync: api.mutate }),
}));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/components/trips/create/CityCountryAutocomplete', () => ({
  CityCountryAutocomplete: ({ value }: { value: { cityName: string } | null }) => (
    <input aria-label="Home city" readOnly value={value?.cityName ?? ''} />
  ),
}));

import { TravelPreferencesEditor } from '../TravelPreferencesEditor';

function renderEditor() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={qc}>
      <TravelPreferencesEditor />
    </QueryClientProvider>,
  );
}

async function ready() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  api.saveProfile.mockReset().mockResolvedValue(undefined);
  api.mutate.mockReset().mockResolvedValue({});
  api.guess.mockReset().mockResolvedValue(null);
  api.travelPrefs = { preferred_transport: [], home_city_id: null };
});
afterEach(() => {
  vi.useRealTimers();
});

describe('TravelPreferencesEditor', () => {
  it('has no Save button: a run of taps saves once, shortly after the last', async () => {
    renderEditor();
    await ready();
    expect(screen.queryByRole('button', { name: /save travel/i })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Nightlife/ }));
    fireEvent.click(screen.getByRole('button', { name: /Beach/ }));
    expect(api.saveProfile).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(api.saveProfile).toHaveBeenCalledTimes(1);
    expect(api.saveProfile.mock.calls[0][1].interests).toEqual(['nightlife', 'beach']);
    expect(api.mutate).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent('Saved.');
  });

  it('waits for a pause: each tap restarts the wait', async () => {
    renderEditor();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: /Nightlife/ }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    fireEvent.click(screen.getByRole('button', { name: /Beach/ }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(api.saveProfile).not.toHaveBeenCalled();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(200);
    });
    expect(api.saveProfile).toHaveBeenCalledTimes(1);
    expect(api.saveProfile.mock.calls[0][1].interests).toEqual(['nightlife', 'beach']);
  });

  it('sends a waiting change when the editor closes', async () => {
    const { unmount } = renderEditor();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: /Nightlife/ }));
    unmount();
    expect(api.saveProfile).toHaveBeenCalledTimes(1);
    expect(api.saveProfile.mock.calls[0][1].interests).toEqual(['nightlife']);
  });

  it('keeps a suggested home city out of saves until confirmed', async () => {
    api.guess.mockResolvedValue({ cityId: 'c1', countryId: 'k1', cityName: 'Zürich' });
    renderEditor();
    await ready();
    expect(screen.getByLabelText('Home city')).toHaveValue('Zürich');
    fireEvent.click(screen.getByRole('button', { name: /Nightlife/ }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(api.mutate.mock.calls[0][0]).toMatchObject({ home_city_id: null });

    fireEvent.click(screen.getByRole('button', { name: 'Save as home city' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(api.mutate.mock.calls[1][0]).toMatchObject({
      home_city_id: 'c1',
      home_country_id: 'k1',
    });
    expect(screen.queryByRole('button', { name: 'Save as home city' })).toBeNull();
  });

  it('says when a change did not save and retries on request', async () => {
    api.saveProfile.mockRejectedValueOnce(new Error('offline'));
    renderEditor();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: /Nightlife/ }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(800);
    });
    expect(screen.getByRole('alert')).toHaveTextContent('did not save');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    expect(api.saveProfile).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('status')).toHaveTextContent('Saved.');
  });
});
