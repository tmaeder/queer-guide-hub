import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

export const TRIP_PROJECT = 'xqeacpakadqfxjxjcewc';
export const TRIP_SUPABASE_URL = `https://${TRIP_PROJECT}.supabase.co`;
export const tripAuthOptions = { persistSession: false, autoRefreshToken: false };

const DISPOSABLE_ID = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const DISPOSABLE_EMAIL = /^trip-qa-(owner|viewer)-[a-f0-9]{12}@example\.test$/;
// Never touch accounts that a run still in progress may be using.
const STALE_AFTER_MS = 60 * 60 * 1000;

export interface DisposableTripAccount {
  id: string;
  email: string;
}

export function tripFixtureAdmin() {
  if (process.env.TRIP_E2E_PRODUCTION !== '1') {
    throw new Error('Set TRIP_E2E_PRODUCTION=1 to run the disposable-account suite on queer.guide');
  }
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!key) throw new Error('SUPABASE_SERVICE_ROLE_KEY is required for fixture setup and cleanup');
  return createClient(TRIP_SUPABASE_URL, key, { auth: tripAuthOptions });
}

export function recordTripAccount(account: DisposableTripAccount) {
  const file = process.env.TRIP_E2E_CLEANUP_FILE;
  if (file) appendFileSync(file, JSON.stringify(account) + '\n', { mode: 0o600 });
}

/**
 * Erase through `delete-account`, the path real members use. Every account owns
 * an avatar in `public_image_uploads_r2`, whose foreign key restricts deleting
 * the auth user until the R2 bytes are purged; only the edge function can do that.
 */
async function eraseDisposableAccount(
  admin: ReturnType<typeof tripFixtureAdmin>,
  { id, email }: DisposableTripAccount,
) {
  const profile = await admin.from('profiles').select('username').eq('user_id', id).maybeSingle();
  if (profile.error) throw new Error('Could not read the disposable profile');

  // generateLink returns the token without sending an email. The session goes
  // on a separate client so `admin` keeps its service role.
  const link = await admin.auth.admin.generateLink({ type: 'magiclink', email });
  if (link.error || link.data.user?.id !== id)
    throw new Error('Could not authorize disposable account deletion');
  const member = tripFixtureAdmin();
  const verified = await member.auth.verifyOtp({
    type: 'magiclink',
    token_hash: link.data.properties.hashed_token,
  });
  const session = verified.data.session;
  if (verified.error || !session || session.user.id !== id)
    throw new Error('Could not sign in to the disposable account');

  const erased = await member.functions.invoke('delete-account', {
    // An interrupted earlier attempt may already have removed the profile; the
    // function then expects the email instead.
    body: { confirmation: profile.data?.username ?? email },
    headers: { Authorization: `Bearer ${session.access_token}` },
  });
  if (erased.error) {
    // Under database load the function can erase everything and then time out on
    // the auth user, whose profile is gone by then, so the stale sweep could not
    // find it again. Finishing here is safe: the foreign key still refuses the
    // delete while any R2 image remains.
    const finished = await admin.auth.admin.deleteUser(id);
    if (!finished.error || finished.error.status === 404) return;
    const status = (erased.error as { context?: { status?: number } }).context?.status;
    throw new Error(`Could not delete disposable account (${status ?? 'no response'})`);
  }
}

export async function cleanupTripAccounts(
  admin: ReturnType<typeof tripFixtureAdmin>,
  accounts: DisposableTripAccount[],
) {
  const errors: unknown[] = [];
  for (const { id, email } of accounts) {
    try {
      if (!DISPOSABLE_ID.test(id) || !DISPOSABLE_EMAIL.test(email)) {
        throw new Error('Invalid disposable trip account record');
      }
      const account = await admin.auth.admin.getUserById(id);
      if (account.error?.status === 404) continue;
      if (account.error || account.data.user?.email !== email) {
        throw new Error('Could not verify ownership of the disposable account');
      }

      // Removing the trip cascades to days, stops, invitations, and shares.
      // Delete reservations first since they may otherwise become unattached.
      for (const [table, field] of [
        ['reservations', 'user_id'],
        ['trips', 'owner_id'],
      ] as const) {
        const removed = await admin.from(table).delete().eq(field, id);
        if (removed.error) throw new Error(`Could not delete disposable ${table}`);
        const remaining = await admin
          .from(table)
          .select('id', { head: true, count: 'exact' })
          .eq(field, id);
        if (remaining.error || remaining.count !== 0) {
          throw new Error(`Could not verify cleanup of disposable ${table}`);
        }
      }
      await eraseDisposableAccount(admin, { id, email });
      const remaining = await admin.auth.admin.getUserById(id);
      if (remaining.error?.status !== 404)
        throw new Error('Could not verify disposable account deletion');
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, 'Trip regression cleanup failed');
}

export async function cleanupRecordedTripAccounts() {
  const file = process.env.TRIP_E2E_CLEANUP_FILE;
  if (!file || !existsSync(file)) return;
  const accounts = readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line) as DisposableTripAccount);
  await cleanupTripAccounts(tripFixtureAdmin(), accounts);
}

/** Remove disposable accounts that earlier runs created but failed to delete. */
export async function cleanupStaleTripAccounts(admin = tripFixtureAdmin(), now = Date.now()) {
  // Not auth.admin.listUsers: one malformed auth row makes that call fail for
  // everyone. cleanupTripAccounts re-checks each email against the auth user.
  const listed = await admin
    .from('profiles')
    .select('user_id, email')
    .like('email', 'trip-qa-%@example.test')
    .lt('created_at', new Date(now - STALE_AFTER_MS).toISOString());
  if (listed.error) throw new Error('Could not list disposable accounts');
  const stale = listed.data
    .map((row) => ({ id: String(row.user_id), email: String(row.email) }))
    .filter(({ email }) => DISPOSABLE_EMAIL.test(email));
  await cleanupTripAccounts(admin, stale);
  return stale.length;
}

export async function reconcileTripAccounts() {
  const errors: unknown[] = [];
  await cleanupRecordedTripAccounts().catch((error: unknown) => errors.push(error));
  await cleanupStaleTripAccounts()
    .then((count) => console.log(`Removed ${count} stale disposable trip accounts`))
    .catch((error: unknown) => errors.push(error));
  if (errors.length) throw new AggregateError(errors, 'Trip account reconciliation failed');
}
