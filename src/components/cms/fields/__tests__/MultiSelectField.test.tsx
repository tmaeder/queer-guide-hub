/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MultiSelectField } from '../MultiSelectField';

const field = {
  name: 'roles',
  label: 'Roles',
  type: 'multiselect',
  options: [
    { value: 'a', label: 'A' },
    { value: 'b', label: 'B' },
  ],
} as never;

describe('MultiSelectField', () => {
  it('renders one toggle per option inside a labelled group', () => {
    render(<MultiSelectField field={field} value={[]} onChange={vi.fn()} />);
    expect(screen.getByRole('group', { name: 'Roles' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'A' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'B' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('shows each selection exactly once — no duplicate chip row', () => {
    render(<MultiSelectField field={field} value={['a']} onChange={vi.fn()} />);
    expect(screen.getAllByText('A')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'A' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('button', { name: /remove/i })).toBeNull();
    expect(screen.getByText('1 selected')).toBeInTheDocument();
  });

  it('toggles on and off', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <MultiSelectField field={field} value={['a']} onChange={onChange} />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'B' }));
    expect(onChange).toHaveBeenLastCalledWith(['a', 'b']);
    rerender(<MultiSelectField field={field} value={['a', 'b']} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'A' }));
    expect(onChange).toHaveBeenLastCalledWith(['b']);
  });

  it('keeps a stored value with no matching option visible and removable', () => {
    const onChange = vi.fn();
    render(<MultiSelectField field={field} value={['legacy']} onChange={onChange} />);
    const legacy = screen.getByRole('button', { name: 'legacy' });
    expect(legacy).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(legacy);
    expect(onChange).toHaveBeenLastCalledWith([]);
  });

  it('does not toggle when disabled', () => {
    const onChange = vi.fn();
    render(<MultiSelectField field={field} value={[]} onChange={onChange} disabled />);
    fireEvent.click(screen.getByRole('button', { name: 'A' }));
    expect(onChange).not.toHaveBeenCalled();
  });
});
