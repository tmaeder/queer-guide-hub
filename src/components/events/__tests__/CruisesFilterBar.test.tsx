import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CruisesFilterBar } from '../CruisesFilterBar';
import { EMPTY_CRUISE_FILTERS, type CruiseListFilters } from '@/lib/cruise';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (_key: string, fallback: string) => fallback,
    i18n: { language: 'en' },
  }),
}));

describe('CruisesFilterBar search', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('waits for typing to stop and preserves the latest filters', () => {
    const onChange = vi.fn();
    const filters = { ...EMPTY_CRUISE_FILTERS };
    const { rerender } = render(<CruisesFilterBar filters={filters} onChange={onChange} />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: ' Atlantis ' } });
    act(() => vi.advanceTimersByTime(299));
    expect(onChange).not.toHaveBeenCalled();
    const past: CruiseListFilters = { ...filters, when: 'past' };
    rerender(<CruisesFilterBar filters={past} onChange={onChange} />);
    act(() => vi.advanceTimersByTime(1));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ ...past, q: 'Atlantis' });
    rerender(<CruisesFilterBar filters={{ ...past, q: 'Atlantis' }} onChange={onChange} />);
    act(() => vi.advanceTimersByTime(300));
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('does not restore stale search when the URL query is cleared', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <CruisesFilterBar filters={{ ...EMPTY_CRUISE_FILTERS, q: 'Atlantis' }} onChange={onChange} />,
    );
    rerender(<CruisesFilterBar filters={EMPTY_CRUISE_FILTERS} onChange={onChange} />);
    expect(screen.getByRole('searchbox')).toHaveValue('');
    act(() => vi.advanceTimersByTime(300));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('clears the month and sold-out filter when switching to Past', () => {
    const onChange = vi.fn();
    render(
      <CruisesFilterBar
        filters={{ ...EMPTY_CRUISE_FILTERS, month: '2027-02', hideSoldOut: true }}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Past' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({
      ...EMPTY_CRUISE_FILTERS,
      when: 'past',
      month: null,
      hideSoldOut: false,
    });
  });
});
