import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, o?: string | Record<string, unknown>) =>
      typeof o === 'string' ? o : typeof o?.defaultValue === 'string' ? o.defaultValue : key,
  }),
}));

const q = vi.hoisted(() => ({
  dating: { isSuccess: true, data: { dating_enabled: true } as unknown },
  intimate: { isSuccess: true, data: { opted_in_at: null } as unknown },
}));
vi.mock('@/hooks/useDatingMatching', () => ({ useDatingMatchingSettings: () => q.dating }));
vi.mock('@/hooks/useIntimateProfile', () => ({ useMyIntimateProfile: () => q.intimate }));

const { DatingStatus } = await import('../DatingStatus');

describe('DatingStatus', () => {
  it('states discovery and intimate-profile visibility in one line', () => {
    render(<DatingStatus />);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Dating discovery: on, shown to members who also opted in. Intimate profile: hidden.',
    );
  });

  it('says nothing when either failed to load, rather than reading as off', () => {
    q.dating = { isSuccess: false, data: undefined };
    const { container } = render(<DatingStatus />);
    expect(container).toBeEmptyDOMElement();
  });
});
