/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/lib/searchClient', () => ({
  fetchAutocomplete: vi.fn().mockResolvedValue([]),
}));
vi.mock('@/components/people/InterestPicker', () => ({
  InterestPicker: () => <div data-testid="interest-picker" />,
}));

import SearchPersonalization from '../SearchPersonalization';

describe('SearchPersonalization', () => {
  it('renders without crashing', () => {
    // useProfile() (added in #1482) calls useQueryClient, so a provider is required.
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <SearchPersonalization />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(container).toBeTruthy();
  });

  it('Skip returns to where the user was headed', () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/onboarding/search?redirect=%2Ftravel']}>
          <Routes>
            <Route path="/onboarding/search" element={<SearchPersonalization />} />
            <Route path="/travel" element={<p>travel page</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    // Step 1 is the shared interest picker (one list, saved per tap).
    expect(screen.getByTestId('interest-picker')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.getByText('travel page')).toBeInTheDocument();
  });
});
