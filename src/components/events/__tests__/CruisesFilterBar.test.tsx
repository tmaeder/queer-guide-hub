import { describe, expect, it, vi, afterEach } from 'vitest';
import { act, fireEvent, screen } from '@testing-library/react';
import { renderWithProviders as render } from '@/test/test-utils';
import { CruisesFilterBar } from '@/components/events/CruisesFilterBar';
import { EMPTY_CRUISE_FILTERS, type CruiseListFilters } from '@/lib/cruise';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, def?: unknown) => (typeof def === 'string' ? def : key),
    i18n: { language: 'en' },
  }),
}));

afterEach(() => vi.useRealTimers());

describe('CruisesFilterBar', () => {
  it('writes the query after typing settles', () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    render(<CruisesFilterBar filters={EMPTY_CRUISE_FILTERS} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Search cruises'), { target: { value: ' Atlantis ' } });
    expect(onChange).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(350));
    expect(onChange).toHaveBeenLastCalledWith({ ...EMPTY_CRUISE_FILTERS, q: 'Atlantis' });
  });

  it('does not put the old query back after the filters are cleared', () => {
    vi.useFakeTimers();
    const onChange = vi.fn();
    const withQ: CruiseListFilters = { ...EMPTY_CRUISE_FILTERS, q: 'Atlantis' };
    const { rerender } = render(<CruisesFilterBar filters={withQ} onChange={onChange} />);
    rerender(<CruisesFilterBar filters={EMPTY_CRUISE_FILTERS} onChange={onChange} />);
    expect((screen.getByLabelText('Search cruises') as HTMLInputElement).value).toBe('');
    act(() => vi.advanceTimersByTime(350));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('switching to Past clears the month and sold-out filter', () => {
    const onChange = vi.fn();
    render(
      <CruisesFilterBar
        filters={{ ...EMPTY_CRUISE_FILTERS, month: '2027-02', hideSoldOut: true }}
        onChange={onChange}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Past' }));
    expect(onChange).toHaveBeenCalledWith({
      ...EMPTY_CRUISE_FILTERS,
      when: 'past',
      month: null,
      hideSoldOut: false,
    });
  });
});
