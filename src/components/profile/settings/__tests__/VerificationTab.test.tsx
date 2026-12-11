import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderWithProviders, screen } from '@/test/test-utils';
import type { MyAuthenticity } from '@/hooks/useMyAuthenticity';

// Interpolating t(): the shared test setup returns templates unfilled.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: { language: 'en' },
    t: (_k: string, d?: string | Record<string, unknown>, o?: Record<string, unknown>) => {
      const opts = (typeof d === 'object' ? d : o) ?? {};
      const tmpl = String(typeof d === 'string' ? d : (opts.defaultValue ?? _k));
      return tmpl.replace(/\{\{(\w+)\}\}/g, (_, k: string) => String(opts[k] ?? ''));
    },
  }),
}));

const state: { data: MyAuthenticity | null } = { data: null };

vi.mock('@/hooks/useMyAuthenticity', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/hooks/useMyAuthenticity')>();
  return {
    ...actual,
    useMyAuthenticity: () => ({
      data: state.data,
      isLoading: false,
      error: null,
      refetch: vi.fn(),
    }),
  };
});

const { VerificationTab } = await import('../VerificationTab');
const { checksForLevel } = await import('@/hooks/useMyAuthenticity');

const thresholds: MyAuthenticity['thresholds'] = {
  l1: { min_account_days: 7, min_active_days: 3 },
  l2: { min_account_days: 30, min_vouches: 2, min_activity_score: 50 },
  l3: {
    min_account_days: 90,
    min_vouches: 4,
    min_independent_circles: 2,
    min_verified_actions: 1,
  },
};

function make(level: MyAuthenticity['level'], checks: Partial<MyAuthenticity['checks']> = {}) {
  return {
    level,
    level_since: '2026-11-01T00:00:00Z',
    computed_at: '2026-12-06T00:00:00Z',
    checks: {
      email_confirmed: true,
      account_days: 40,
      active_days_180d: 10,
      activity_points: 20,
      qualifying_vouches: 0,
      independent_circles: 0,
      verified_actions: 0,
      ...checks,
    },
    thresholds,
  } satisfies MyAuthenticity;
}

describe('checksForLevel', () => {
  it('takes every threshold from the server payload', () => {
    const rows = checksForLevel(make(1), 2);
    expect(rows.map((r) => [r.key, r.required, r.met])).toEqual([
      ['account_days', 30, true],
      ['vouches', 2, false],
      ['activity_points', 50, false],
    ]);
  });

  it('treats an unconfirmed email as not met', () => {
    const rows = checksForLevel(make(0, { email_confirmed: false }), 1);
    expect(rows[0]).toMatchObject({ key: 'email_confirmed', met: false });
  });
});

describe('VerificationTab', () => {
  beforeEach(() => {
    state.data = null;
  });

  it('shows the level, the next-level checklist and the vouch note', () => {
    state.data = make(1);
    renderWithProviders(<VerificationTab socialAccounts={[]} />);
    expect(screen.getByText(/Level 1 of 3/)).toBeInTheDocument();
    expect(screen.getByText('Next: level 2')).toBeInTheDocument();
    expect(screen.getByText('Members who vouch for you')).toBeInTheDocument();
    // Unmet: progress toward the target. Met: the value with its floor, never
    // "40 / 30", which reads like a fraction once the value passes the target.
    expect(screen.getByText('0 of 2')).toBeInTheDocument();
    expect(screen.getByText('20 of 50')).toBeInTheDocument();
    expect(screen.getByText('40 (min. 30)')).toBeInTheDocument();
    expect(screen.queryByText('40 / 30')).not.toBeInTheDocument();
    expect(screen.getByText(/not yet possible in the app/)).toBeInTheDocument();
    // Met and unmet checks are told apart by text, not by colour alone.
    expect(screen.getAllByText('(met)').length).toBeGreaterThan(0);
    expect(screen.getAllByText('(not met yet)').length).toBeGreaterThan(0);
  });

  it('shows no next-level card at level 3', () => {
    state.data = make(3);
    renderWithProviders(<VerificationTab />);
    expect(screen.getByText(/Level 3 of 3/)).toBeInTheDocument();
    expect(screen.queryByText(/^Next: level/)).not.toBeInTheDocument();
  });

  it('counts only verified linked accounts', () => {
    state.data = make(1);
    renderWithProviders(
      <VerificationTab
        socialAccounts={[
          { platform: 'mastodon', url: 'https://a.example/@x', verified: 'verified' },
          { platform: 'instagram', url: 'https://instagram.com/x', verified: 'unverified' },
        ]}
      />,
    );
    expect(screen.getByText('1 verified linked accounts')).toBeInTheDocument();
  });

  it('says so when there is no status yet', () => {
    renderWithProviders(<VerificationTab />);
    expect(screen.getByText(/No status yet/)).toBeInTheDocument();
  });
});
