/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';

const hook = vi.fn();
vi.mock('@/hooks/useCountrySubdivisions', () => ({
  useCountrySubdivisions: (id: string | null) => hook(id),
}));

import { SubdivisionSelectField } from '../SubdivisionSelectField';

const field = {
  name: 'state',
  label: 'State/Province',
  type: 'subdivision_select',
  relatedFields: { country_id: 'country_id' },
} as never;

const GERMANY = [
  { code: 'DE-BY', name: 'Bavaria' },
  { code: 'DE-BE', name: 'Berlin' },
];

describe('SubdivisionSelectField', () => {
  beforeEach(() => hook.mockReset());

  it('offers only the subdivisions of the chosen country', () => {
    hook.mockReturnValue({ data: GERMANY, isLoading: false });
    render(
      <SubdivisionSelectField
        field={field}
        value=""
        allValues={{ country_id: 'de' }}
        onChange={vi.fn()}
      />,
    );
    expect(hook).toHaveBeenCalledWith('de');
    const labels = screen.getAllByRole('option').map((o) => o.textContent);
    expect(labels).toEqual(['Select…', 'Bavaria', 'Berlin']);
  });

  it('writes the chosen name and null for the empty option', () => {
    hook.mockReturnValue({ data: GERMANY, isLoading: false });
    const onChange = vi.fn();
    render(
      <SubdivisionSelectField
        field={field}
        value=""
        allValues={{ country_id: 'de' }}
        onChange={onChange}
      />,
    );
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'Bavaria' } });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '' } });
    expect(onChange.mock.calls).toEqual([['Bavaria'], [null]]);
  });

  it('keeps a stored value that is not on the list and does not rewrite it', () => {
    hook.mockReturnValue({ data: GERMANY, isLoading: false });
    const onChange = vi.fn();
    render(
      <SubdivisionSelectField
        field={field}
        value="Bayern"
        allValues={{ country_id: 'de' }}
        onChange={onChange}
      />,
    );
    expect(screen.getByRole('combobox')).toHaveValue('Bayern');
    expect(screen.getByRole('option', { name: 'Bayern (not in list)' })).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('selects the list entry for a value that differs only in case', () => {
    hook.mockReturnValue({ data: GERMANY, isLoading: false });
    render(
      <SubdivisionSelectField
        field={field}
        value="bavaria"
        allValues={{ country_id: 'de' }}
        onChange={vi.fn()}
      />,
    );
    expect(screen.getByRole('combobox')).toHaveValue('Bavaria');
    expect(screen.queryByText(/not in list/)).toBeNull();
  });

  it('is disabled until a country is chosen', () => {
    hook.mockReturnValue({ data: undefined, isLoading: false });
    render(<SubdivisionSelectField field={field} value="" allValues={{}} onChange={vi.fn()} />);
    expect(hook).toHaveBeenCalledWith(null);
    expect(screen.getByRole('combobox')).toBeDisabled();
    expect(screen.getByRole('option', { name: 'Choose a country first' })).toBeInTheDocument();
  });

  it('falls back to a text input for a country with no subdivisions on file', () => {
    hook.mockReturnValue({ data: [], isLoading: false });
    const onChange = vi.fn();
    render(
      <SubdivisionSelectField
        field={field}
        value="Somewhere"
        allValues={{ country_id: 'xx' }}
        onChange={onChange}
      />,
    );
    const input = screen.getByRole('textbox');
    expect(input).toHaveValue('Somewhere');
    fireEvent.change(input, { target: { value: 'Elsewhere' } });
    expect(onChange).toHaveBeenCalledWith('Elsewhere');
  });
});
