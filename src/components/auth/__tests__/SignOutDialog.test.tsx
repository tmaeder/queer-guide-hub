import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { SignOutDialog, SHARED_COMPUTER_KEY } from '../SignOutDialog';

beforeEach(() => localStorage.clear());

describe('SignOutDialog', () => {
  it('keeps the message key by default (own device)', () => {
    const onConfirm = vi.fn();
    render(<SignOutDialog onCancel={vi.fn()} onConfirm={onConfirm} />);
    expect(screen.getByRole('checkbox')).not.toBeChecked();
    expect(screen.getByText(/stays on this browser/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /sign out/i }));
    expect(onConfirm).toHaveBeenCalledWith(false);
  });

  it('erases the key on a shared computer and remembers that for this browser', () => {
    const onConfirm = vi.fn();
    render(<SignOutDialog onCancel={vi.fn()} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.getByText(/erased from this browser/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /sign out/i }));
    expect(onConfirm).toHaveBeenCalledWith(true);
    expect(localStorage.getItem(SHARED_COMPUTER_KEY)).toBe('1');
  });

  it('starts ticked when this browser was a shared computer last time', () => {
    localStorage.setItem(SHARED_COMPUTER_KEY, '1');
    render(<SignOutDialog onCancel={vi.fn()} onConfirm={vi.fn()} />);
    expect(screen.getByRole('checkbox')).toBeChecked();
  });

  it('cancel signs nobody out', () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(<SignOutDialog onCancel={onCancel} onConfirm={onConfirm} />);
    fireEvent.click(screen.getByRole('button', { name: /cancel/i }));
    expect(onCancel).toHaveBeenCalled();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
