/** @vitest-environment jsdom */
import '@/i18n';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { ProgrammeCoverage } from '../ProgrammeCoverage';
const state = vi.hoisted(() => ({
  data: { state: 'partial', checked_at: '2026-12-06T10:00:00Z' } as {
    state: string;
    checked_at: string | null;
  } | null,
  isLoading: false,
  isError: false,
  refetch: vi.fn(),
}));
vi.mock('@/hooks/useEventProgramme', () => ({ useFestivalProgrammeCoverage: () => state }));
beforeEach(() => {
  state.isLoading = false;
  state.isError = false;
  state.data = { state: 'partial', checked_at: '2026-12-06T10:00:00Z' };
  state.refetch.mockClear();
});
describe('ProgrammeCoverage', () => {
  it('shows imported counts, incomplete coverage and last check without claiming completeness', () => {
    render(<ProgrammeCoverage eventId="edition" count={12} />);
    expect(screen.getByText('12 sessions listed')).toBeInTheDocument();
    expect(screen.getByText(/Import incomplete/)).toBeInTheDocument();
    expect(screen.getByText(/Last checked:/)).toBeInTheDocument();
  });
  it('does not mistake missing source data for an unannounced programme', () => {
    state.data = { state: 'not_found', checked_at: null };
    render(<ProgrammeCoverage eventId="edition" count={0} />);
    expect(screen.getByText(/Announcement status is unverified/)).toBeInTheDocument();
  });
  it('does not treat an exhausted crawl as verified complete', () => {
    state.data = { state: 'unverified', checked_at: null };
    render(<ProgrammeCoverage eventId="edition" count={12} />);
    expect(screen.getByText(/completeness not verified/)).toBeInTheDocument();
  });
  it('offers retry when coverage fails', () => {
    state.isError = true;
    render(<ProgrammeCoverage eventId="edition" count={12} />);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(state.refetch).toHaveBeenCalledOnce();
    expect(screen.queryByText(/Import incomplete/)).not.toBeInTheDocument();
  });
});
