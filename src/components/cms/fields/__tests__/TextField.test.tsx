/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { TextField } from '../TextField';

const field = { group: 'basic', name: 'title', label: 'Title', type: 'text' } as const;

describe('TextField', () => {
  it('renders input', () => {
    render(<TextField field={field} value="" onChange={vi.fn()} />);
    expect(screen.getByLabelText('Title')).toBeInTheDocument();
  });
  it('calls onChange on type', () => {
    const onChange = vi.fn();
    render(<TextField field={field} value="" onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'X' } });
    expect(onChange).toHaveBeenCalledWith('X');
  });
  it('prepends https:// on url blur', () => {
    const urlField = { ...field, type: 'url' } as const;
    const onChange = vi.fn();
    render(<TextField field={urlField} value="example.com" onChange={onChange} />);
    fireEvent.blur(screen.getByLabelText('Title'));
    expect(onChange).toHaveBeenCalledWith('https://example.com');
  });
  it('reserves space for the character counter only when there is one', () => {
    const limited = { ...(field as object), maxLength: 255 } as never;
    const { rerender } = render(<TextField field={limited} value="Pride" onChange={vi.fn()} />);
    expect(screen.getByText('5/255')).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toHaveClass('pr-20');
    rerender(<TextField field={field} value="Pride" onChange={vi.fn()} />);
    expect(screen.getByLabelText('Title')).not.toHaveClass('pr-20');
  });
});
