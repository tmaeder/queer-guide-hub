import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { untypedRpc } from '@/integrations/supabase/untyped';
import { useAuth } from '@/hooks/useAuth';
import { listOwnDevices, revokeOwnDevice } from '@/lib/e2ee/session';

export interface TotpFactor {
  id: string;
  status: 'verified' | 'unverified';
  createdAt: string;
}

export interface Enrollment {
  factorId: string;
  qrCode: string;
  secret: string;
}

/** The member's authenticator-app (TOTP) factors, with enrol / confirm / remove. */
export function useTwoFactor() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const key = ['mfa-factors', user?.id];

  const factors = useQuery({
    queryKey: key,
    enabled: !!user,
    queryFn: async (): Promise<TotpFactor[]> => {
      const { data, error } = await supabase.auth.mfa.listFactors();
      if (error) throw error;
      return (data?.all ?? [])
        .filter((f) => f.factor_type === 'totp')
        .map((f) => ({
          id: f.id,
          status: f.status as TotpFactor['status'],
          createdAt: f.created_at,
        }));
    },
  });

  const enroll = useMutation({
    mutationFn: async (): Promise<Enrollment> => {
      // An abandoned enrolment leaves an unverified factor behind; clear it first.
      for (const f of (factors.data ?? []).filter((x) => x.status === 'unverified')) {
        await supabase.auth.mfa.unenroll({ factorId: f.id });
      }
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        friendlyName: `Authenticator app ${new Date().toISOString().slice(0, 10)}`,
      });
      if (error) throw error;
      return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
    },
  });

  const confirm = useMutation({
    mutationFn: async ({ factorId, code }: { factorId: string; code: string }) => {
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
      if (error) throw error;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });

  const remove = useMutation({
    mutationFn: async (factorId: string) => {
      const { error } = await supabase.auth.mfa.unenroll({ factorId });
      if (error) throw error;
      // Drop the AAL2 claim from the current token so the app state matches.
      await supabase.auth.refreshSession();
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });

  return { factors, enroll, confirm, remove };
}

/** Enter the code for an enrolled member whose session has not passed it yet. */
export async function verifyTwoFactorCode(code: string): Promise<void> {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) throw error;
  const factor = (data?.totp ?? []).find((f) => f.status === 'verified');
  if (!factor) throw new Error('No authenticator app is set up for this account.');
  const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({
    factorId: factor.id,
    code,
  });
  if (verifyError) throw verifyError;
}

export interface SignedInSession {
  id: string;
  device: string;
  signed_in_at: string;
  last_active: string;
  is_current: boolean;
}

/** Where the member is signed in (never IP addresses), with per-session sign-out. */
export function useSignedInSessions() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const key = ['my-sessions', user?.id];

  const list = useQuery({
    queryKey: key,
    enabled: !!user,
    queryFn: async () => {
      const { data, error } = await untypedRpc<SignedInSession[]>('my_sessions');
      if (error) throw new Error(error.message);
      return data ?? [];
    },
  });

  const signOutOne = useMutation({
    mutationFn: async (sessionId: string) => {
      const { error } = await untypedRpc<boolean>('revoke_my_session', { p_session: sessionId });
      if (error) throw new Error(error.message);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });

  return { list, signOutOne };
}

/**
 * The one "Sign out everywhere else": ends every other session AND removes
 * every other browser's message key.
 *
 * Until 2026-12-08 Settings → Security had two such buttons, one on the
 * sessions list (sessions only) and one on the encryption-device list (both).
 * The first left other browsers able to read new messages once signed back
 * in; a member could not tell the two apart. Both lists now point here.
 */
export function useSignOutEverywhereElse() {
  const { user } = useAuth();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (): Promise<{ devices: number }> => {
      if (!user) throw new Error('Not signed in.');
      const own = await listOwnDevices(user.id);
      const others = own.filter((d) => !d.thisDevice);
      // Keys first: a session ended before its key is revoked could still
      // receive a wrap in between.
      for (const d of others) await revokeOwnDevice(user.id, d.id);
      const { error } = await supabase.auth.signOut({ scope: 'others' });
      if (error) throw error;
      return { devices: others.length };
    },
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['my-sessions', user?.id] }),
        qc.invalidateQueries({ queryKey: ['message-devices', user?.id] }),
      ]),
  });
}

/**
 * Two-factor recovery codes: how many are left, and making a new set (shown
 * once). Generating needs a two-factor session; the server checks it.
 */
export function useRecoveryCodes(enabled: boolean) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const key = ['mfa-recovery-codes', user?.id];

  const remaining = useQuery({
    queryKey: key,
    enabled: !!user && enabled,
    queryFn: async () => {
      const { data, error } = await untypedRpc<number>('mfa_recovery_codes_remaining');
      if (error) throw new Error(error.message);
      return data ?? 0;
    },
  });

  const generate = useMutation({
    mutationFn: async (): Promise<string[]> => {
      const { data, error } = await untypedRpc<string[]>('mfa_recovery_codes_generate');
      if (error) throw new Error(error.message);
      return data ?? [];
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  });

  return { remaining, generate };
}

export type RecoveryResult = 'ok' | 'wrong_code' | 'rate_limited' | 'unavailable';

/**
 * Use a recovery code on the two-factor prompt. On success the server has
 * removed the authenticator, and a refreshed token no longer needs a code.
 */
export async function redeemRecoveryCode(code: string): Promise<RecoveryResult> {
  const { data, error } = await supabase.functions.invoke('mfa-recover', { body: { code } });
  if (!error && (data as { ok?: boolean } | null)?.ok) {
    await supabase.auth.refreshSession();
    return 'ok';
  }
  // functions.invoke puts the JSON body of a non-2xx answer on error.context.
  let reason: string | undefined;
  try {
    const ctx = (error as { context?: Response } | null)?.context;
    reason = ctx ? ((await ctx.json()) as { error?: string }).error : undefined;
  } catch {
    reason = undefined;
  }
  if (reason === 'wrong_code' || reason === 'rate_limited') return reason;
  return 'unavailable';
}
