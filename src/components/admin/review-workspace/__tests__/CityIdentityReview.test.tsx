import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { ReviewItem } from '@/hooks/useAdminReview';
const mocks = vi.hoisted(() => ({ save: vi.fn() }));
vi.mock('@/hooks/useReviewCase', () => ({
  useCityIdentityDecision: () => ({ mutateAsync: mocks.save, isPending: false }),
  useCityIdentityRelated: () => ({ data: [{ kind: 'Venue', id: 'v', name: 'Linked venue' }] }),
}));
vi.mock('@/hooks/useAdminReview', () => ({ useReviewLookup: () => ({ data: [] }) }));
vi.mock('@/hooks/useReviewContext', () => ({ useReviewContext: () => ({}) }));
vi.mock('@/components/admin/triage/GovernanceFieldControls', () => ({
  GovernanceLocationField: ({
    onResolvingChange,
  }: {
    onResolvingChange?: (resolving: boolean) => void;
  }) => (
    <>
      <span>Inline location</span>
      <button onClick={() => onResolvingChange?.(true)}>Start location lookup</button>
    </>
  ),
}));
import { CityIdentityReview } from '../CityIdentityReview';
const item = {
  id: 'case',
  entity_id: 'city',
  meta: { review_case: { id: 'case' } },
  risk_flags: {},
} as unknown as ReviewItem;
const city = {
  id: 'city',
  name: 'Zürich',
  country: 'Switzerland',
  updated_at: 'stamp',
  latitude: 47.37,
  longitude: 8.54,
  geography: {
    status: 'verified',
    checks: { identity_verified: true, coordinates_verified: true, country_match: true },
  },
  classification: { status: 'settlement' },
  relationship_counts: { venues: 1 },
};
beforeEach(() => {
  mocks.save.mockReset().mockResolvedValue({ closed: true, message: 'Saved' });
});
it('confirms verified place with one click and no note', async () => {
  const saved = vi.fn();
  render(
    <CityIdentityReview item={item} city={city} fingerprint="fp" busy={false} onSaved={saved} />,
  );
  expect(screen.queryByRole('textbox', { name: /note/i })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm place' }));
  await waitFor(() => expect(saved).toHaveBeenCalledWith(true));
  expect(mocks.save).toHaveBeenCalledWith(
    expect.objectContaining({
      caseId: 'case',
      fingerprint: 'fp',
      updatedAt: 'stamp',
      outcome: 'confirm',
      notes: '',
    }),
  );
  expect(screen.getByText('Linked venue')).not.toBeVisible();
  fireEvent.click(screen.getByText('View 1 linked records'));
  expect(screen.getByText('Linked venue')).toBeVisible();
});
it('keeps correction inside queue and blocks stale evidence', () => {
  const props = { item, city, fingerprint: 'fp', busy: false, onSaved: vi.fn() };
  const { rerender } = render(<CityIdentityReview {...props} />);
  fireEvent.change(screen.getByRole('combobox', { name: 'Place identity outcome' }), {
    target: { value: 'correct' },
  });
  fireEvent.change(screen.getByLabelText('Place name'), { target: { value: 'Corrected city' } });
  expect(screen.getByText('Inline location')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'Start location lookup' }));
  expect(screen.getByRole('button', { name: 'Save corrections & recheck' })).toBeDisabled();
  rerender(<CityIdentityReview {...props} fingerprint="new" />);
  expect(screen.getByLabelText('Place name')).toHaveValue('Corrected city');
  expect(screen.getByRole('button', { name: 'Save corrections & recheck' })).toBeDisabled();
  expect(mocks.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
  expect(screen.queryByText('Inline location')).toBeNull();
  expect(screen.getByRole('button', { name: 'Confirm place' })).toBeEnabled();
});
it('prevents archiving linked records without a confirmation checkbox', () => {
  render(
    <CityIdentityReview item={item} city={city} fingerprint="fp" busy={false} onSaved={vi.fn()} />,
  );
  fireEvent.change(screen.getByRole('combobox', { name: 'Place identity outcome' }), {
    target: { value: 'archive' },
  });
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Archive unused placeholder' })).toBeDisabled();
  expect(mocks.save).not.toHaveBeenCalled();
});
it('keeps linked non-city reference hidden with one decision click', async () => {
  const saved = vi.fn();
  render(
    <CityIdentityReview
      item={item}
      city={{ ...city, shell_status: 'placeholder', seo_indexable: false }}
      fingerprint="fp"
      busy={false}
      onSaved={saved}
    />,
  );
  fireEvent.change(screen.getByRole('combobox', { name: 'Place identity outcome' }), {
    target: { value: 'reference' },
  });
  const button = screen.getByRole('button', { name: 'Keep hidden reference' });
  expect(button).toBeEnabled();
  expect(screen.getByText(/All 1 linked records stay in place/)).toBeVisible();
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  fireEvent.click(button);
  await waitFor(() => expect(saved).toHaveBeenCalledWith(true));
  expect(mocks.save).toHaveBeenCalledWith(
    expect.objectContaining({
      outcome: 'reference',
      confirm: true,
      notes: '',
      fingerprint: 'fp',
      updatedAt: 'stamp',
    }),
  );
});
it('blocks hidden reference when country mismatches and condenses long description', () => {
  render(
    <CityIdentityReview
      item={item}
      city={{
        ...city,
        seo_indexable: false,
        shell_status: 'placeholder',
        geography: { checks: { country_match: false } },
        description: 'Queensland is a state. Longer supporting description.',
      }}
      fingerprint="fp"
      busy={false}
      onSaved={vi.fn()}
    />,
  );
  expect(screen.getByText('Queensland is a state.')).toBeVisible();
  expect(screen.getByText('Longer supporting description.')).not.toBeVisible();
  fireEvent.change(screen.getByRole('combobox', { name: 'Place identity outcome' }), {
    target: { value: 'reference' },
  });
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Keep hidden reference' })).toBeDisabled();
});
