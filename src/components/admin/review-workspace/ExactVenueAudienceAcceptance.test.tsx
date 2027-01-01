import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ButtonHTMLAttributes } from 'react';
import { ExactVenueAudienceAcceptance } from './ExactVenueAudienceAcceptance';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/integrations/supabase/untyped', () => ({ untypedRpc: rpc }));
vi.mock('@/components/ui/button', () => ({
  Button: ({ children, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) => (
    <button {...props}>{children}</button>
  ),
}));
const p = {
  cohort: 1956,
  open: 1920,
  already_decided: 36,
  eligible: 76,
  public_eligible: 32,
  internal_eligible: 44,
  excluded: 1844,
  all_cited_tags_reviewed: 1,
  eligible_digest: 'a'.repeat(32),
};
describe('exact owner venue audience approval entry', () => {
  beforeEach(() => rpc.mockReset());
  afterEach(cleanup);
  it('does nothing on mount and accepts only after exact preview and explicit confirmation', async () => {
    rpc
      .mockResolvedValueOnce({ data: p, error: null })
      .mockResolvedValueOnce({
        data: { accepted: 76, accepted_public: 32, accepted_internal: 44, excluded: 1844 },
        error: null,
      });
    const done = vi.fn();
    render(<ExactVenueAudienceAcceptance onApplied={done} />);
    expect(rpc).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText('Preview exact eligible audience proposals'));
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('accept_exact_venue_audience_20270101', { p_apply: false }),
    );
    expect(await screen.findByText(/32 public, 44 internal/)).toBeTruthy();
    const apply = await screen.findByText('Approve 76 exact eligible audience proposals');
    expect((apply as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(apply);
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('accept_exact_venue_audience_20270101', {
        p_apply: true,
        p_expected_eligible: 76,
        p_expected_digest: p.eligible_digest,
      }),
    );
    expect(
      await screen.findByText('76 approved (32 public, 44 internal); 1844 still held.'),
    ).toBeTruthy();
    expect(done).toHaveBeenCalledTimes(1);
  });
  it('invalid or denied preview never renders an apply action', async () => {
    rpc.mockResolvedValueOnce({
      data: { ...p, public_eligible: 31, eligible_digest: 'wrong' },
      error: null,
    });
    render(<ExactVenueAudienceAcceptance onApplied={vi.fn()} />);
    fireEvent.click(screen.getByText('Preview exact eligible audience proposals'));
    expect(
      await screen.findByText('Exact cohort preview unavailable or authorization denied.'),
    ).toBeTruthy();
    expect(screen.queryByText(/Approve .* exact eligible/)).toBeNull();
  });
  it('stale server refusal discards old preview and requires a fresh preview', async () => {
    rpc
      .mockResolvedValueOnce({ data: p, error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'drift' } });
    const done = vi.fn();
    render(<ExactVenueAudienceAcceptance onApplied={done} />);
    fireEvent.click(screen.getByText('Preview exact eligible audience proposals'));
    const apply = await screen.findByText('Approve 76 exact eligible audience proposals');
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(apply);
    expect(
      await screen.findByText(
        'Approval unavailable or scope changed. No further action without a fresh preview.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText(/Approve .* exact eligible/)).toBeNull();
    expect(done).not.toHaveBeenCalled();
  });
});
