import type { Session } from '@supabase/supabase-js';

/** The `aal` claim of the session's access token, or null if unreadable. */
export function sessionAal(session: Session | null): string | null {
  const token = session?.access_token;
  if (!token) return null;
  try {
    const part = token.split('.')[1];
    const json = atob(part.replace(/-/g, '+').replace(/_/g, '/'));
    const aal = (JSON.parse(json) as { aal?: unknown }).aal;
    return typeof aal === 'string' ? aal : null;
  } catch {
    return null;
  }
}

/**
 * True when the member has a verified two-factor method but this session has
 * not passed it yet. The server refuses such a session (mfa_pre_request), so
 * the app asks for the code before rendering anything.
 */
export function sessionNeedsMfa(session: Session | null): boolean {
  if (!session?.user) return false;
  const enrolled = (session.user.factors ?? []).some((f) => f.status === 'verified');
  return enrolled && sessionAal(session) !== 'aal2';
}
