/**
 * WebAuthn PRF: ask a passkey for a 32-byte secret tied to (passkey, salt).
 * Only the authenticator can produce it, after the member's face, fingerprint
 * or PIN, so it can unwrap the backup key without anything being typed.
 *
 * This is NOT a sign-in: there is no server challenge to verify. The output
 * is only useful to unwrap a backup-key wrap made with the same passkey and
 * salt, which the server stores but cannot open.
 *
 * Support varies (Chrome and Safari with platform passkeys, not every
 * security key or older browser). Callers treat `null` as "use the
 * passphrase", never as an error.
 */
import { fromB64 } from './crypto';

type Bytes = Uint8Array<ArrayBuffer>;

export function toB64Url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64Url(s: string): Bytes {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
  return fromB64(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
}

/** Passkeys are registered for queer.guide (secure-passkey-operations RP_ID). */
function rpId(): string {
  const h = location.hostname;
  return h === 'queer.guide' || h.endsWith('.queer.guide') ? 'queer.guide' : h;
}

export interface PrfTarget {
  credentialId: string;
  salt: Bytes;
}

export interface PrfResult {
  credentialId: string;
  output: Bytes;
}

/** Whether this browser can try PRF at all. A true here can still yield null. */
export function prfMaybeSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.PublicKeyCredential !== 'undefined';
}

/**
 * Evaluate PRF.
 *  - `targets` given: only those passkeys, each with its own salt (unlock).
 *  - `newSalt` given instead: any of the member's passkeys (setup), with that salt.
 * Returns null when the browser or passkey cannot do PRF, or the member cancels.
 */
export async function evaluatePrf(
  opts: { targets: PrfTarget[] } | { newSalt: Bytes },
): Promise<PrfResult | null> {
  if (!prfMaybeSupported()) return null;
  const challenge = crypto.getRandomValues(new Uint8Array(32));
  const prf =
    'targets' in opts
      ? {
          evalByCredential: Object.fromEntries(
            opts.targets.map((t) => [t.credentialId, { first: t.salt }]),
          ),
        }
      : { eval: { first: opts.newSalt } };
  try {
    const cred = (await navigator.credentials.get({
      publicKey: {
        challenge,
        rpId: rpId(),
        userVerification: 'required',
        timeout: 60000,
        allowCredentials:
          'targets' in opts
            ? opts.targets.map((t) => ({
                type: 'public-key' as const,
                id: fromB64Url(t.credentialId),
              }))
            : [],
        // `prf` is not in every TypeScript DOM lib yet.
        extensions: { prf } as AuthenticationExtensionsClientInputs,
      },
    })) as PublicKeyCredential | null;
    if (!cred) return null;
    const results = (
      cred.getClientExtensionResults() as { prf?: { results?: { first?: ArrayBuffer } } }
    ).prf?.results?.first;
    if (!results) return null;
    return { credentialId: toB64Url(new Uint8Array(cred.rawId)), output: new Uint8Array(results) };
  } catch {
    return null;
  }
}
