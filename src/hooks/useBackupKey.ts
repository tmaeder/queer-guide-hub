import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import { untypedFrom } from '@/integrations/supabase/untyped';
import {
  cacheBackupKey,
  importBackupKey,
  loadCachedBackupKey,
  MIN_PASSPHRASE_LENGTH,
  newBackupKeyBytes,
  unwrapWithPassphrase,
  unwrapWithPrf,
  wrapWithPassphrase,
  wrapWithPrf,
  type KeyWrap,
  type PassphraseWrap,
} from '@/lib/e2ee/backupKey';
import { evaluatePrf, fromB64Url, toB64Url } from '@/lib/e2ee/passkeyPrf';

interface PasskeyWrapRow {
  credential_id: string;
  prf_salt: string;
  wrap: KeyWrap;
}

export interface BackupKeyStatus {
  /** none: never set up. locked: set up, not on this device. unlocked: usable here. */
  state: 'none' | 'locked' | 'unlocked';
  passkeyWraps: PasskeyWrapRow[];
  passphraseWrap: PassphraseWrap | null;
  key: CryptoKey | null;
}

export const backupKeyQueryKey = (userId: string | undefined) => ['backup-key', userId] as const;

/** Thrown for a wrong passphrase, so the UI can say exactly that. */
export class WrongPassphraseError extends Error {
  constructor() {
    super('wrong_passphrase');
  }
}

/**
 * The member's backup key: whether it exists, whether this device holds it,
 * and the actions to set it up, unlock it here, or add a passkey to it.
 */
export function useBackupKey() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const key = backupKeyQueryKey(user?.id);

  const status = useQuery({
    queryKey: key,
    enabled: !!user,
    queryFn: async (): Promise<BackupKeyStatus> => {
      const uid = user!.id;
      const [{ data: row, error }, { data: wraps, error: wErr }, cached] = await Promise.all([
        untypedFrom('e2ee_backup_keys').select('passphrase_wrap').eq('user_id', uid).maybeSingle(),
        untypedFrom('e2ee_backup_key_passkey_wraps')
          .select('credential_id, prf_salt, wrap')
          .eq('user_id', uid),
        loadCachedBackupKey(uid),
      ]);
      if (error) throw error;
      if (wErr) throw wErr;
      const passphraseWrap = (row?.passphrase_wrap as PassphraseWrap | undefined) ?? null;
      if (!passphraseWrap)
        return { state: 'none', passkeyWraps: [], passphraseWrap: null, key: null };
      return {
        state: cached ? 'unlocked' : 'locked',
        passkeyWraps: (wraps ?? []) as PasskeyWrapRow[],
        passphraseWrap,
        key: cached ?? null,
      };
    },
  });

  const done = () => qc.invalidateQueries({ queryKey: key });

  /** Make the key, wrap it with the passphrase (and a passkey if asked), keep it here. */
  const setup = useMutation({
    mutationFn: async ({
      passphrase,
      withPasskey,
    }: {
      passphrase: string;
      withPasskey: boolean;
    }) => {
      if (!user) throw new Error('not signed in');
      if (passphrase.normalize('NFKC').length < MIN_PASSPHRASE_LENGTH) {
        throw new Error('passphrase_too_short');
      }
      const raw = newBackupKeyBytes();
      try {
        const passphraseWrap = await wrapWithPassphrase(raw, passphrase, user.id);
        const { error } = await untypedFrom('e2ee_backup_keys').insert({
          user_id: user.id,
          passphrase_wrap: passphraseWrap,
        });
        if (error) throw error;
        let passkeyAdded = false;
        if (withPasskey) passkeyAdded = await addPasskeyWrap(user.id, raw);
        await cacheBackupKey(user.id, await importBackupKey(raw));
        return { passkeyAdded };
      } finally {
        raw.fill(0);
      }
    },
    onSettled: done,
  });

  const unlockWithPassphrase = useMutation({
    mutationFn: async (passphrase: string) => {
      const s = status.data;
      if (!user || !s?.passphraseWrap) throw new Error('no backup key');
      let raw: Uint8Array<ArrayBuffer>;
      try {
        raw = await unwrapWithPassphrase(s.passphraseWrap, passphrase, user.id);
      } catch {
        throw new WrongPassphraseError();
      }
      try {
        await cacheBackupKey(user.id, await importBackupKey(raw));
      } finally {
        raw.fill(0);
      }
    },
    onSettled: done,
  });

  /** Resolves false when no passkey could do it (unsupported, cancelled, wrong one). */
  const unlockWithPasskey = useMutation({
    mutationFn: async (): Promise<boolean> => {
      const s = status.data;
      if (!user || !s?.passkeyWraps.length) return false;
      const r = await evaluatePrf({
        targets: s.passkeyWraps.map((w) => ({
          credentialId: w.credential_id,
          salt: fromB64Url(w.prf_salt),
        })),
      });
      if (!r) return false;
      const w = s.passkeyWraps.find((x) => x.credential_id === r.credentialId);
      if (!w) return false;
      let raw: Uint8Array<ArrayBuffer>;
      try {
        raw = await unwrapWithPrf(w.wrap, r.output, user.id, r.credentialId);
      } catch {
        return false;
      }
      try {
        await cacheBackupKey(user.id, await importBackupKey(raw));
      } finally {
        raw.fill(0);
      }
      return true;
    },
    onSettled: done,
  });

  /** Adding a passkey later needs the passphrase: the cached key cannot be read out. */
  const addPasskey = useMutation({
    mutationFn: async (passphrase: string): Promise<boolean> => {
      const s = status.data;
      if (!user || !s?.passphraseWrap) throw new Error('no backup key');
      let raw: Uint8Array<ArrayBuffer>;
      try {
        raw = await unwrapWithPassphrase(s.passphraseWrap, passphrase, user.id);
      } catch {
        throw new WrongPassphraseError();
      }
      try {
        return await addPasskeyWrap(user.id, raw);
      } finally {
        raw.fill(0);
      }
    },
    onSettled: done,
  });

  return { status, setup, unlockWithPassphrase, unlockWithPasskey, addPasskey };
}

async function addPasskeyWrap(userId: string, raw: Uint8Array<ArrayBuffer>): Promise<boolean> {
  const salt = crypto.getRandomValues(new Uint8Array(32));
  const r = await evaluatePrf({ newSalt: salt });
  if (!r) return false;
  const wrap = await wrapWithPrf(raw, r.output, userId, r.credentialId);
  const { error } = await untypedFrom('e2ee_backup_key_passkey_wraps').upsert(
    { user_id: userId, credential_id: r.credentialId, prf_salt: toB64Url(salt), wrap },
    { onConflict: 'user_id,credential_id' },
  );
  if (error) throw error;
  return true;
}
