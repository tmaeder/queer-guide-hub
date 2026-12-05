/** @vitest-environment jsdom */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Loading, InlineLoading } from '../loading';
import { LoadingRegion } from '../loading-region';
import { PageLoadingState } from '@/components/layout/PageLoadingState';
import {
  AdminCardSkeleton,
  AdminTableSkeleton,
  AdminTableRowSkeleton,
  AdminTextSkeleton,
} from '@/components/admin/primitives/AdminLoading';

const variants = [
  ['public indicator', Loading],
  ['public inline indicator', InlineLoading],
  ['public page', PageLoadingState],
  ['admin card', AdminCardSkeleton],
  ['admin table', AdminTableSkeleton],
  ['admin text', AdminTextSkeleton],
] as const;

describe('shared public and admin loading behavior', () => {
  afterEach(() => vi.useRealTimers());

  it.each(variants)(
    '%s reserves layout, delays visual feedback, then explains a slow request',
    (_, Component) => {
      vi.useFakeTimers();
      const { container } = render(<Component />);
      const status = screen.getByRole('status');
      expect(status).toHaveAttribute('data-loading-phase', 'pending');
      act(() => void vi.advanceTimersByTime(399));
      expect(status).toHaveAttribute('data-loading-phase', 'pending');
      act(() => void vi.advanceTimersByTime(1));
      expect(status).toHaveAttribute('data-loading-phase', 'loading');
      expect(container.querySelector('[stroke="hsl(var(--track-pink))"]')).toBeNull();
      act(() => void vi.advanceTimersByTime(7600));
      expect(screen.getByText(/taking longer than expected/i)).toBeInTheDocument();
      expect(status).toHaveAttribute('data-loading-phase', 'slow');
      expect(container.querySelector('[data-loading-visuals]')).toHaveClass('invisible');
      expect(screen.getAllByRole('status')).toHaveLength(1);
    },
  );

  it('keeps placeholder nodes mounted when a slow request needs recovery', () => {
    vi.useFakeTimers();
    const { container } = render(
      <LoadingRegion label="Loading places">
        <div data-testid="reserved-placeholder" style={{ height: 320 }} />
      </LoadingRegion>,
    );
    const placeholder = screen.getByTestId('reserved-placeholder');
    expect(screen.getByRole('status', { name: 'Loading places' })).not.toHaveClass('invisible');
    act(() => void vi.advanceTimersByTime(8000));
    expect(screen.getByTestId('reserved-placeholder')).toBe(placeholder);
    expect(container.querySelector('[data-loading-visuals]')).toHaveClass('invisible');
  });

  it('offers an actual retry callback in the shared slow state', () => {
    vi.useFakeTimers();
    const retry = vi.fn();
    render(
      <LoadingRegion label="Loading records" onRetry={retry}>
        <div>Placeholder</div>
      </LoadingRegion>,
    );
    act(() => void vi.advanceTimersByTime(8000));
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it('keeps table loading markup valid during both phases', () => {
    vi.useFakeTimers();
    const { container } = render(
      <table>
        <tbody>
          <AdminTableRowSkeleton columns={4} rows={2} />
        </tbody>
      </table>,
    );
    expect(container.querySelectorAll('tbody > tr')).toHaveLength(2);
    expect(container.querySelector('tr')).toHaveAttribute('data-loading-phase', 'pending');
    act(() => void vi.advanceTimersByTime(400));
    expect(container.querySelector('tr')).toHaveAttribute('data-loading-phase', 'loading');
    act(() => void vi.advanceTimersByTime(7600));
    expect(container.querySelectorAll('tbody > tr')).toHaveLength(2);
    expect(container.querySelector('td')).toHaveAttribute('colspan', '4');
    expect(screen.getByRole('status')).toHaveTextContent(/taking longer than expected/i);
  });
});
