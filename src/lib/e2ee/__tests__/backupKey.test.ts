import { describe, it, expect } from 'vitest';
import {
  decryptFile,
  encryptFile,
  generatePassphrase,
  importBackupKey,
  newBackupKeyBytes,
  PBKDF2_ITERATIONS,
  unwrapWithPassphrase,
  unwrapWithPrf,
  wrapWithPassphrase,
  wrapWithPrf,
} from '../backupKey';

// Real WebCrypto throughout. Low PBKDF2 rounds keep the suite fast; the
// default is asserted separately.
const ITER = 1000;
const enc = new TextEncoder();

describe('backup key wraps', () => {
  it('ships with 600,000 PBKDF2 rounds (the migration CHECK requires at least that)', () => {
    expect(PBKDF2_ITERATIONS).toBe(600_000);
  });

  it('a passphrase wrap opens with the passphrase and nothing else', async () => {
    const raw = newBackupKeyBytes();
    const w = await wrapWithPassphrase(raw, 'correct horse battery', 'u1', ITER);
    expect(w.kdf).toBe('pbkdf2-sha256');
    expect(await unwrapWithPassphrase(w, 'correct horse battery', 'u1')).toEqual(raw);
    await expect(unwrapWithPassphrase(w, 'correct horse batterY', 'u1')).rejects.toThrow();
  });

  it('a wrap cannot be moved to another member', async () => {
    const raw = newBackupKeyBytes();
    const w = await wrapWithPassphrase(raw, 'same passphrase here', 'u1', ITER);
    await expect(unwrapWithPassphrase(w, 'same passphrase here', 'u2')).rejects.toThrow();
  });

  it('normalises the passphrase (NFKC), so the same text from two keyboards works', async () => {
    const raw = newBackupKeyBytes();
    const w = await wrapWithPassphrase(raw, 'café passphrase!', 'u1', ITER); // precomposed é
    expect(await unwrapWithPassphrase(w, 'café passphrase!', 'u1')).toEqual(raw);
  });

  it('a PRF wrap is bound to its passkey', async () => {
    const raw = newBackupKeyBytes();
    const prf = crypto.getRandomValues(new Uint8Array(32));
    const w = await wrapWithPrf(raw, prf, 'u1', 'cred-A');
    expect(await unwrapWithPrf(w, prf, 'u1', 'cred-A')).toEqual(raw);
    await expect(unwrapWithPrf(w, prf, 'u1', 'cred-B')).rejects.toThrow();
    const other = crypto.getRandomValues(new Uint8Array(32));
    await expect(unwrapWithPrf(w, other, 'u1', 'cred-A')).rejects.toThrow();
  });

  it('the usable key cannot be read back out', async () => {
    const key = await importBackupKey(newBackupKeyBytes());
    expect(key.extractable).toBe(false);
    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow();
  });
});

describe('encrypted documents', () => {
  it('round-trips, and never stores the plaintext', async () => {
    const key = await importBackupKey(newBackupKeyBytes());
    const data = enc.encode('PASSPORT P<GBRDOE<<JANE').buffer as ArrayBuffer;
    const f = await encryptFile(key, data, 'doc-1');
    expect(new TextDecoder().decode(f.bytes)).not.toContain('PASSPORT');
    const out = await decryptFile(key, f.bytes, f.iv, f.wrappedKey, 'doc-1');
    expect(new TextDecoder().decode(out)).toBe('PASSPORT P<GBRDOE<<JANE');
  });

  it('a file cannot be swapped onto another document row', async () => {
    const key = await importBackupKey(newBackupKeyBytes());
    const f = await encryptFile(key, enc.encode('x').buffer as ArrayBuffer, 'doc-1');
    await expect(decryptFile(key, f.bytes, f.iv, f.wrappedKey, 'doc-2')).rejects.toThrow();
  });

  it('tampered ciphertext fails instead of decrypting to garbage', async () => {
    const key = await importBackupKey(newBackupKeyBytes());
    const f = await encryptFile(key, enc.encode('hello').buffer as ArrayBuffer, 'doc-1');
    f.bytes[0] ^= 1;
    await expect(decryptFile(key, f.bytes, f.iv, f.wrappedKey, 'doc-1')).rejects.toThrow();
  });

  it('another member’s backup key cannot open it', async () => {
    const mine = await importBackupKey(newBackupKeyBytes());
    const theirs = await importBackupKey(newBackupKeyBytes());
    const f = await encryptFile(mine, enc.encode('x').buffer as ArrayBuffer, 'doc-1');
    await expect(decryptFile(theirs, f.bytes, f.iv, f.wrappedKey, 'doc-1')).rejects.toThrow();
  });
});

describe('generated passphrase', () => {
  it('is 6 groups of 5 from an unambiguous alphabet (150 bits)', () => {
    const p = generatePassphrase();
    expect(p).toMatch(/^[A-HJ-NP-Z2-9]{5}(-[A-HJ-NP-Z2-9]{5}){5}$/);
    expect(generatePassphrase()).not.toBe(p);
  });
});
