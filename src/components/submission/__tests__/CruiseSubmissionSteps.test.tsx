// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/test-utils';
import { CruiseSubmissionSteps } from '@/components/submission/CruiseSubmissionSteps';

const m = vi.hoisted(() => ({ mutate: vi.fn() }));

vi.mock('@/hooks/useCruiseSubmission', () => ({
  useSubmitCruise: () => ({ mutate: m.mutate, isPending: false, error: null }),
}));
vi.mock('@/hooks/useCruiseAdmin', () => ({
  useOrganizationSearch: () => ({ data: [] }),
}));
vi.mock('@/components/trips/create/CityCountryAutocomplete', () => ({
  CityCountryAutocomplete: ({ id }: { id: string }) => <input data-testid={id} readOnly />,
}));

beforeEach(() => m.mutate.mockReset());

const render = (onBack = vi.fn()) =>
  renderWithProviders(
    <CruiseSubmissionSteps
      basics={{ title: 'Atlantis Caribbean' }}
      userId="u1"
      onBackToBasics={onBack}
      onSubmitted={vi.fn()}
    />,
  );

describe('CruiseSubmissionSteps', () => {
  it('opens on the sailing step with the operator, ship and dates', () => {
    render();
    // Tests render i18n keys, so labels are matched by key.
    expect(document.getElementById('cruise-organizer')).toBeInstanceOf(HTMLInputElement);
    expect(document.getElementById('cruise-ship')).toBeInstanceOf(HTMLInputElement);
    expect(document.getElementById('cruise-start')).toHaveAttribute('type', 'date');
  });

  it('does not advance or submit while required fields are empty', () => {
    render();
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(screen.getByRole('alert')).toBeInTheDocument();
    // Once in the summary, once under the field.
    expect(screen.getAllByText('contributeForm.cruise.errors.shipRequired')).toHaveLength(2);
    // Still on the sailing step.
    expect(document.getElementById('cruise-start')).not.toBeNull();
    expect(m.mutate).not.toHaveBeenCalled();
  });

  it('Back on the first cruise step returns to the shared Basics step', () => {
    const onBack = vi.fn();
    render(onBack);
    fireEvent.click(screen.getByRole('button', { name: /back/i }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });
});
