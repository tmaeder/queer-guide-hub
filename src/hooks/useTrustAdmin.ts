/**
 * Admin side of user trust: editable thresholds (`trust_config`) and
 * suspicious-user flags (`user_risk_flags`).
 *
 * Every read and write goes through a SECURITY DEFINER RPC that checks the
 * caller's role (migration 99991796670989). Both tables carry RLS with no
 * policies, so a direct `from()` would return nothing — that is deliberate:
 * a flag must never be readable by the flagged member or anyone else.
 *
 * `untypedRpc` because the functions are not in the generated types.ts.
 */
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { untypedRpc } from '@/integrations/supabase/untyped';

export type TrustConfigCategory = 'ladder' | 'vouching' | 'detector' | 'gates';
export type GateMode = 'off' | 'dry_run' | 'on';

export interface TrustConfigRow {
  key: string;
  category: TrustConfigCategory;
  kind: 'number' | 'mode';
  num_value: number | null;
  num_min: number | null;
  num_max: number | null;
  mode_value: GateMode | null;
  label: string;
  description: string;
  sort_order: number;
  updated_by: string | null;
  updated_at: string;
}

export interface TrustConfigAuditRow {
  id: number;
  key: string;
  old_num: number | null;
  new_num: number | null;
  old_mode: GateMode | null;
  new_mode: GateMode | null;
  reason: string | null;
  changed_by: string | null;
  changed_at: string;
}

export const RISK_REASONS = [
  'fake_profile',
  'spam',
  'scam',
  'harassment',
  'bot',
  'ban_evasion',
  'impersonation',
  'underage_suspected',
  'other',
] as const;
export type RiskReason = (typeof RISK_REASONS)[number];

export const RISK_REASON_LABELS: Record<RiskReason, string> = {
  fake_profile: 'Fake profile',
  spam: 'Spam',
  scam: 'Scam',
  harassment: 'Harassment',
  bot: 'Bot / automated',
  ban_evasion: 'Ban evasion',
  impersonation: 'Impersonation',
  underage_suspected: 'Suspected underage',
  other: 'Other',
};

export type RiskFlagStatus = 'open' | 'confirmed' | 'dismissed';
export type RiskFlagSource = 'manual' | 'rule' | 'graph' | 'ai';

export interface RiskFlagRow {
  id: string;
  user_id: string;
  display_name: string | null;
  username: string | null;
  avatar_url: string | null;
  source: RiskFlagSource;
  reason_code: RiskReason;
  severity: number;
  status: RiskFlagStatus;
  note: string | null;
  evidence: Record<string, unknown>;
  created_by: string | null;
  created_by_name: string | null;
  created_at: string;
  expires_at: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
}

export interface TrustOverview {
  open: number;
  open_expired: number;
  open_users: number;
  new_24h: number;
  new_7d: number;
  confirmed_90d: number;
  dismissed_90d: number;
  by_source: Record<string, number>;
  by_reason: Record<string, number>;
  contribution_tiers: Record<string, number>;
}

/**
 * Share of resolved flags that turned out wrong. Null when nothing was
 * resolved — a 0% rate over zero decisions would read as a perfect detector.
 */
export function falsePositiveRate(o: Pick<TrustOverview, 'confirmed_90d' | 'dismissed_90d'>) {
  const resolved = o.confirmed_90d + o.dismissed_90d;
  return resolved === 0 ? null : o.dismissed_90d / resolved;
}

/** Client-side mirror of trust_config_set's range check, for inline feedback. */
export function validateConfigValue(row: TrustConfigRow, value: number): string | null {
  if (!Number.isFinite(value)) return 'Enter a number.';
  if (row.num_min != null && value < row.num_min) return `At least ${row.num_min}.`;
  if (row.num_max != null && value > row.num_max) return `At most ${row.num_max}.`;
  return null;
}

const KEYS = {
  config: ['trust-admin', 'config'] as const,
  audit: ['trust-admin', 'audit'] as const,
  overview: ['trust-admin', 'overview'] as const,
  flags: (status: RiskFlagStatus | null, userId: string | null) =>
    ['trust-admin', 'flags', status, userId] as const,
};

async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await untypedRpc<T>(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}

export function useTrustConfig() {
  return useQuery({
    queryKey: KEYS.config,
    queryFn: () => rpc<TrustConfigRow[]>('trust_config_list'),
  });
}

export function useTrustConfigAudit(limit = 30) {
  return useQuery({
    queryKey: [...KEYS.audit, limit],
    queryFn: () => rpc<TrustConfigAuditRow[]>('trust_config_audit_list', { p_limit: limit }),
  });
}

export function useTrustOverview() {
  return useQuery({
    queryKey: KEYS.overview,
    queryFn: () => rpc<TrustOverview>('trust_admin_overview'),
  });
}

export function useRiskFlags(status: RiskFlagStatus | null = 'open', userId: string | null = null) {
  return useQuery({
    queryKey: KEYS.flags(status, userId),
    queryFn: () =>
      rpc<RiskFlagRow[]>('user_risk_flags_list', {
        p_status: status,
        p_user_id: userId,
        p_limit: 200,
      }),
  });
}

function useInvalidateTrust() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['trust-admin'] });
}

export function useSetTrustConfig() {
  const invalidate = useInvalidateTrust();
  return useMutation({
    mutationFn: (args: { key: string; num?: number; mode?: GateMode; reason?: string }) =>
      rpc<TrustConfigRow>('trust_config_set', {
        p_key: args.key,
        p_num: args.num ?? null,
        p_mode: args.mode ?? null,
        p_reason: args.reason ?? null,
      }),
    onSuccess: invalidate,
  });
}

export function useAddRiskFlag() {
  const invalidate = useInvalidateTrust();
  return useMutation({
    mutationFn: (args: {
      userId: string;
      reason: RiskReason;
      severity: number;
      note?: string;
      expiresAt?: string | null;
    }) =>
      rpc<string>('user_risk_flag_add', {
        p_user_id: args.userId,
        p_reason_code: args.reason,
        p_severity: args.severity,
        p_note: args.note ?? null,
        p_expires_at: args.expiresAt ?? null,
      }),
    onSuccess: invalidate,
  });
}

export function useResolveRiskFlag() {
  const invalidate = useInvalidateTrust();
  return useMutation({
    mutationFn: (args: { id: string; status: RiskFlagStatus; note?: string }) =>
      rpc<void>('user_risk_flag_resolve', {
        p_id: args.id,
        p_status: args.status,
        p_note: args.note ?? null,
      }),
    onSuccess: invalidate,
  });
}

// ---------------------------------------------------------------------------
// Authenticity ladder (phase 1, migration 99991796674871)
// ---------------------------------------------------------------------------

export const AUTHENTICITY_LEVEL_LABELS: Record<number, string> = {
  0: 'New',
  1: 'Active',
  2: 'Connected',
  3: 'Vouched',
};

export interface AuthenticityDistribution {
  levels: Record<string, number>;
  computed: number;
  members: number;
  manual: number;
  frozen: number;
  would_freeze: number;
  vouches: number;
  liability_locks: number;
  oldest_computed_at: string | null;
}

export interface UserAuthenticity {
  user_id: string;
  level: number;
  computed_level: number;
  manual_level: number | null;
  manual_note: string | null;
  manual_set_at: string | null;
  frozen: boolean;
  components: {
    email_confirmed?: boolean;
    account_days?: number;
    active_days_180d?: number;
    activity_points?: number;
    qualifying_vouches?: number;
    independent_circles?: number;
    verified_actions?: number;
    flag_freeze?: boolean;
    would_freeze?: boolean;
  };
  level_since: string;
  computed_at: string | null;
  vouches_given: number;
  vouches_received: number;
  liability_locked_until: string | null;
}

/** Members never reached by the hourly recompute yet. Never negative. */
export function uncomputedMembers(d: Pick<AuthenticityDistribution, 'members' | 'computed'>) {
  return Math.max(0, d.members - d.computed);
}

export function useAuthenticityDistribution() {
  return useQuery({
    queryKey: ['trust-admin', 'authenticity-distribution'],
    queryFn: () => rpc<AuthenticityDistribution>('trust_authenticity_distribution'),
  });
}

/** Null when the member has no row yet (not yet computed). */
export function useUserAuthenticity(userId: string | null) {
  return useQuery({
    queryKey: ['trust-admin', 'user-authenticity', userId],
    enabled: !!userId,
    queryFn: () => rpc<UserAuthenticity | null>('trust_user_authenticity', { p_user_id: userId }),
  });
}

export function useSetManualLevel() {
  const invalidate = useInvalidateTrust();
  return useMutation({
    mutationFn: (args: { userId: string; level: number | null; note?: string }) =>
      rpc<number>('trust_set_manual_level', {
        p_user_id: args.userId,
        p_level: args.level,
        p_note: args.note ?? null,
      }),
    onSuccess: invalidate,
  });
}
