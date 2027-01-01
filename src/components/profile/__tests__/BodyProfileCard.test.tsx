import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_k: string, o?: { defaultValue?: string }) => o?.defaultValue }),
}));
const q = vi.hoisted(() => ({ body: null as unknown }));
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('@/hooks/useBodyProfile', () => ({ useBodyProfile: () => ({ data: q.body }) }));

const { BodyProfileCard } = await import('../BodyProfileCard');

const sizes = { size_top: 'XL', size_bottom: '32/32', size_shoe: 'EU 43', size_underwear: 'M' };

describe('BodyProfileCard', () => {
  beforeEach(() => {
    q.body = null;
  });

  it.each([undefined, 'you', 'community'] as const)(
    'shows build and height but no clothing sizes (lens: %s)',
    (ownerLens) => {
      q.body = { visibility: 'members', body_type: 'bear', height_cm: 180, ...sizes };
      render(<BodyProfileCard userId="u1" ownerLens={ownerLens} />);
      expect(screen.getByText('bear')).toBeInTheDocument();
      expect(screen.getByText('180 cm')).toBeInTheDocument();
      for (const size of Object.values(sizes)) expect(screen.queryByText(size)).toBeNull();
    },
  );

  it('renders nothing when only sizes are set', () => {
    q.body = { visibility: 'members', body_type: null, height_cm: null, weight_kg: null, ...sizes };
    const { container } = render(<BodyProfileCard userId="u1" />);
    expect(container).toBeEmptyDOMElement();
  });
});
