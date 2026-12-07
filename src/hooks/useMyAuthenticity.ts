import { useQuery } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { useAuth } from './useAuth';

/** The caller's own authenticity status, from `my_authenticity()`. */
export interface MyAuthenticity {
  level: 0 | 1 | 2 | 3;
  level_since: string | null;
  computed_at: string | null;
  checks: {
    email_confirmed: boolean;
    account_days: number;
    active_days_180d: number;
    activity_points: number;
    qualifying_vouches: number;
    independent_circles: number;
    verified_actions: number;
  };
  /** Read from trust_config on the server; never copied into the client. */
  thresholds: {
    l1: { min_account_days: number; min_active_days: number };
    l2: { min_account_days: number; min_vouches: number; min_activity_score: number };
    l3: {
      min_account_days: number;
      min_vouches: number;
      min_independent_circles: number;
      min_verified_actions: number;
    };
  };
}

export function useMyAuthenticity() {
  const { user } = useAuth();
  return useQuery({
    queryKey: ['authenticity', 'me', user?.id],
    enabled: !!user?.id,
    staleTime: 60_000,
    queryFn: async (): Promise<MyAuthenticity | null> => {
      const { data, error } = await untypedRpc<MyAuthenticity | null>('my_authenticity');
      if (error) throw new Error(error.message);
      return data ?? null;
    },
  });
}

export type AuthenticityLevel = 1 | 2 | 3;

export interface AuthenticityCheck {
  key: string;
  label: string;
  current: number | boolean;
  required: number | boolean;
  met: boolean;
}

/** The checks for one level, in the order the server evaluates them. */
export function checksForLevel(a: MyAuthenticity, level: AuthenticityLevel): AuthenticityCheck[] {
  const c = a.checks;
  const num = (key: string, label: string, current: number, required: number) => ({
    key,
    label,
    current,
    required,
    met: current >= required,
  });
  if (level === 1) {
    return [
      {
        key: 'email_confirmed',
        label: 'Email address confirmed',
        current: c.email_confirmed,
        required: true,
        met: c.email_confirmed,
      },
      num(
        'account_days',
        'Days since you joined',
        c.account_days,
        a.thresholds.l1.min_account_days,
      ),
      num(
        'active_days',
        'Active days in the last 180 days',
        c.active_days_180d,
        a.thresholds.l1.min_active_days,
      ),
    ];
  }
  if (level === 2) {
    return [
      num(
        'account_days',
        'Days since you joined',
        c.account_days,
        a.thresholds.l2.min_account_days,
      ),
      num(
        'vouches',
        'Members who vouch for you',
        c.qualifying_vouches,
        a.thresholds.l2.min_vouches,
      ),
      num(
        'activity_points',
        'Activity points',
        c.activity_points,
        a.thresholds.l2.min_activity_score,
      ),
    ];
  }
  return [
    num('account_days', 'Days since you joined', c.account_days, a.thresholds.l3.min_account_days),
    num('vouches', 'Members who vouch for you', c.qualifying_vouches, a.thresholds.l3.min_vouches),
    num(
      'circles',
      'Independent circles among them',
      c.independent_circles,
      a.thresholds.l3.min_independent_circles,
    ),
    num(
      'verified_actions',
      'Verified actions (on-site check-ins, approved submissions)',
      c.verified_actions,
      a.thresholds.l3.min_verified_actions,
    ),
  ];
}
