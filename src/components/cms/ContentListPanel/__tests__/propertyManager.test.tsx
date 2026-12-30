/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { PropertyManager } from '../filters/PropertyManager';
import type { FieldConfig } from '@/types/cms';

const f = (over: Partial<FieldConfig> & { name: string }): FieldConfig =>
  ({ label: over.name, type: 'text', group: 'basic', ...over }) as FieldConfig;

const fields: FieldConfig[] = [
  f({ name: 'name', label: 'Name', essentialInList: true }),
  f({ name: 'category', label: 'Category', type: 'select' }),
  f({ name: 'city', label: 'City' }),
  // richtext is not displayable in a list cell.
  f({ name: 'description', label: 'Description', type: 'richtext' }),
];

function setup(columns: string[]) {
  const onChange = vi.fn();
  render(<PropertyManager fields={fields} columns={columns} onChange={onChange} />);
  return { onChange };
}

describe('choosing properties', () => {
  it('splits fields into shown and hidden', () => {
    setup(['name']);
    expect(screen.getByRole('switch', { name: 'Hide Name' })).not.toBeNull();
    expect(screen.getByRole('switch', { name: 'Show Category' })).not.toBeNull();
  });

  it('never offers a field that cannot be rendered in a cell', () => {
    setup(['name']);
    expect(screen.queryByRole('switch', { name: 'Show Description' })).toBeNull();
  });

  it('appends a newly shown property rather than inserting it mid-table', () => {
    const { onChange } = setup(['name']);
    fireEvent.click(screen.getByRole('switch', { name: 'Show Category' }));
    expect(onChange).toHaveBeenCalledWith(['name', 'category']);
  });

  it('removes a hidden property from the order', () => {
    const { onChange } = setup(['name', 'category']);
    fireEvent.click(screen.getByRole('switch', { name: 'Hide Category' }));
    expect(onChange).toHaveBeenCalledWith(['name']);
  });

  it('keeps an essential property visible and explains the invariant', () => {
    setup(['name', 'category']);
    expect((screen.getByRole('switch', { name: 'Hide Name' }) as HTMLButtonElement).disabled).toBe(
      true,
    );
    expect(screen.getByText('Always shown')).not.toBeNull();
  });

  it('shows all displayable properties', () => {
    const { onChange } = setup(['name']);
    fireEvent.click(screen.getByRole('button', { name: 'Show all' }));
    // Description is excluded — "all" means all DISPLAYABLE.
    expect(onChange).toHaveBeenCalledWith(['name', 'category', 'city']);
  });

  it('hides every optional property but preserves required context', () => {
    const { onChange } = setup(['name', 'category', 'city']);
    fireEvent.click(screen.getByRole('button', { name: 'Hide all' }));
    expect(onChange).toHaveBeenCalledWith(['name']);
  });
});

describe('ordering', () => {
  it('moves an optional property down without moving it ahead of required context', () => {
    const { onChange } = setup(['name', 'category', 'city']);
    fireEvent.click(screen.getByRole('button', { name: 'Move Category down' }));
    expect(onChange).toHaveBeenCalledWith(['name', 'city', 'category']);
  });

  it('keeps an essential property ahead of optional properties', () => {
    const { onChange } = setup(['name', 'category']);
    fireEvent.click(screen.getByRole('button', { name: 'Move Name down' }));
    expect(onChange).toHaveBeenCalledWith(['name', 'category']);
  });

  it('disables the moves that would fall off the ends', () => {
    setup(['name', 'category']);
    expect(
      (screen.getByRole('button', { name: 'Move Name up' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (screen.getByRole('button', { name: 'Move Category down' }) as HTMLButtonElement).disabled,
    ).toBe(true);
  });
});

describe('search', () => {
  it('filters the lists, because a type can declare ~55 fields', () => {
    setup(['name', 'category']);
    fireEvent.change(screen.getByLabelText('Find a property'), { target: { value: 'cat' } });
    expect(screen.getByRole('switch', { name: 'Hide Category' })).not.toBeNull();
    expect(screen.queryByRole('switch', { name: 'Hide Name' })).toBeNull();
  });

  it('matches on the label, not the column name', () => {
    setup(['name']);
    fireEvent.change(screen.getByLabelText('Find a property'), { target: { value: 'Name' } });
    expect(screen.getByRole('switch', { name: 'Hide Name' })).not.toBeNull();
  });
});

describe('empty states', () => {
  it('says so when nothing is shown', () => {
    setup([]);
    expect(screen.getByText('No properties shown.')).not.toBeNull();
  });

  it('ignores a column naming a field that no longer exists', () => {
    // Config drift must not render a ghost row.
    setup(['name', 'deleted_field']);
    expect(screen.queryByText('deleted_field')).toBeNull();
  });
});

describe('drag affordance', () => {
  it('gives each shown property a named drag handle', () => {
    setup(['name', 'category']);
    expect(screen.getByRole('button', { name: 'Reorder Name' })).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Reorder Category' })).not.toBeNull();
  });

  it('keeps the up/down buttons — drag is layered on, not a replacement', () => {
    // Drag is unusable by keyboard-only and screen-reader users on its own, so
    // the buttons stay the contract and these tests drive them.
    setup(['name', 'category']);
    expect(
      (screen.getByRole('button', { name: 'Move Category up' }) as HTMLButtonElement).disabled,
    ).toBe(false);
  });

  it('does not give hidden properties a handle', () => {
    // Order is only meaningful for what is shown.
    setup(['name']);
    expect(screen.queryByRole('button', { name: 'Reorder Category' })).toBeNull();
  });
});
