/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { TrustTier } from '@/hooks/useTrustTier';

const tierState: { data: TrustTier | undefined } = { data: undefined };

vi.mock('@/hooks/useTrustTier', () => ({
  usePublicTier: () => ({ data: tierState.data }),
}));

import { TrustTierBadge } from '../TrustTierBadge';

describe('TrustTierBadge', () => {
  beforeEach(() => {
    tierState.data = undefined;
  });

  it('shows nothing on a profile whose fetched tier is visitor, even with a label', () => {
    tierState.data = 'visitor';
    const { container } = render(<TrustTierBadge userId="u1" showLabel />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows nothing while the tier is loading or unreadable', () => {
    const { container } = render(<TrustTierBadge userId="u1" showLabel />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows a fetched tier above visitor', () => {
    tierState.data = 'local';
    render(<TrustTierBadge userId="u1" showLabel />);
    expect(screen.getByText('Local')).toBeInTheDocument();
  });

  it('still shows an explicitly passed visitor tier with a label (tier ladder)', () => {
    render(<TrustTierBadge tier="visitor" showLabel />);
    expect(screen.getByText('Visitor')).toBeInTheDocument();
  });
});
