import { describe, it, expect } from 'vitest';
import {
  generateDeviceKeyPair,
  exportPublicKey,
  newConversationKey,
  wrapConversationKey,
  unwrapConversationKey,
  encryptJson,
  decryptJson,
  messageAad,
  encryptBlob,
  decryptBlob,
  safetyNumber,
  toB64,
  frankingTag,
} from '../crypto';

async function device() {
  const pair = await generateDeviceKeyPair();
  return { ...pair, pub: await exportPublicKey(pair.publicKey) };
}

describe('e2ee crypto', () => {
  it('device private key is not extractable; public key is 65-byte P-256 base64', async () => {
    const d = await device();
    expect(d.privateKey.extractable).toBe(false);
    expect(d.pub).toMatch(/^[A-Za-z0-9+/]{87}=$/);
  });

  it('wrap → unwrap round-trips and has the DB-checked length', async () => {
    const [alice, bob] = [await device(), await device()];
    const ck = await newConversationKey();
    const wrapped = await wrapConversationKey({
      raw: ck.raw,
      senderPrivate: alice.privateKey,
      senderPublic: alice.pub,
      recipientPublic: bob.pub,
      context: 'c1|1',
    });
    expect(wrapped).toHaveLength(168);
    const got = await unwrapConversationKey({
      wrapped,
      recipientPrivate: bob.privateKey,
      recipientPublic: bob.pub,
      senderPublic: alice.pub,
      context: 'c1|1',
    });
    expect(toB64(got.raw)).toBe(toB64(ck.raw));
  });

  it('unwrap fails for the wrong claimed sender, wrong recipient, or moved context', async () => {
    const [alice, bob, mallory] = [await device(), await device(), await device()];
    const ck = await newConversationKey();
    const wrapped = await wrapConversationKey({
      raw: ck.raw,
      senderPrivate: mallory.privateKey,
      senderPublic: mallory.pub,
      recipientPublic: bob.pub,
      context: 'c1|1',
    });
    const base = {
      wrapped,
      recipientPrivate: bob.privateKey,
      recipientPublic: bob.pub,
      senderPublic: mallory.pub,
      context: 'c1|1',
    };
    await expect(unwrapConversationKey(base)).resolves.toBeTruthy(); // control
    // server claims Alice made it: authentication fails
    await expect(unwrapConversationKey({ ...base, senderPublic: alice.pub })).rejects.toThrow();
    // replayed into another conversation / epoch
    await expect(unwrapConversationKey({ ...base, context: 'c2|1' })).rejects.toThrow();
    await expect(unwrapConversationKey({ ...base, context: 'c1|2' })).rejects.toThrow();
    // a different device cannot open it
    await expect(
      unwrapConversationKey({
        ...base,
        recipientPrivate: alice.privateKey,
        recipientPublic: alice.pub,
      }),
    ).rejects.toThrow();
  });

  it('a wrap that names Alice as sender cannot be made without Alice’s private key', async () => {
    const [alice, bob, mallory] = [await device(), await device(), await device()];
    const ck = await newConversationKey();
    // Mallory claims alice.pub but can only use her own private key.
    const forged = await wrapConversationKey({
      raw: ck.raw,
      senderPrivate: mallory.privateKey,
      senderPublic: alice.pub,
      recipientPublic: bob.pub,
      context: 'c1|1',
    });
    await expect(
      unwrapConversationKey({
        wrapped: forged,
        recipientPrivate: bob.privateKey,
        recipientPublic: bob.pub,
        senderPublic: alice.pub,
        context: 'c1|1',
      }),
    ).rejects.toThrow();
  });

  it('message payload round-trips; AAD binds conversation, sender and epoch', async () => {
    const { key } = await newConversationKey();
    const aad = messageAad('c1', 'u1', 1);
    const ct = await encryptJson(key, { c: 'hello 🏳️‍🌈', m: { a: 1 } }, aad);
    expect(ct).not.toContain('hello');
    expect(await decryptJson(key, ct, aad)).toEqual({ c: 'hello 🏳️‍🌈', m: { a: 1 } });
    await expect(decryptJson(key, ct, messageAad('c1', 'u2', 1))).rejects.toThrow();
    await expect(decryptJson(key, ct, messageAad('c2', 'u1', 1))).rejects.toThrow();
    await expect(decryptJson(key, ct, messageAad('c1', 'u1', 2))).rejects.toThrow();
  });

  it('tampered ciphertext is rejected', async () => {
    const { key } = await newConversationKey();
    const aad = messageAad('c1', 'u1', 1);
    const ct = await encryptJson(key, { c: 'x' }, aad);
    const bytes = Uint8Array.from(atob(ct), (c) => c.charCodeAt(0));
    bytes[bytes.length - 1] ^= 1;
    await expect(decryptJson(key, toB64(bytes), aad)).rejects.toThrow();
  });

  it('two encryptions of the same text differ (fresh IV)', async () => {
    const { key } = await newConversationKey();
    const aad = messageAad('c', 'u', 1);
    expect(await encryptJson(key, { c: 'same' }, aad)).not.toBe(
      await encryptJson(key, { c: 'same' }, aad),
    );
  });

  it('blob round-trips', async () => {
    const data = new TextEncoder().encode('image bytes').buffer;
    const { bytes, key } = await encryptBlob(data);
    expect(new TextDecoder().decode(await decryptBlob(bytes, key))).toBe('image bytes');
  });

  it('safety number is symmetric and changes when a device key changes', async () => {
    const a = { userId: 'a', keys: ['k1', 'k2'] };
    const b = { userId: 'b', keys: ['k3'] };
    const n1 = await safetyNumber(a, b);
    expect(n1).toMatch(/^(\d{5} ){11}\d{5}$/);
    expect(await safetyNumber(b, { ...a, keys: ['k2', 'k1'] })).toBe(n1);
    expect(await safetyNumber(a, { ...b, keys: ['k4'] })).not.toBe(n1);
  });

  it('franking tag matches the SQL test vector in 99991796663892_message_reports.sql', async () => {
    // Same constant is asserted by that migration's P3 against pgcrypto's hmac().
    expect(await frankingTag('A'.repeat(43) + '=', 'c', 's', 'hi 🏳️‍🌈')).toBe(
      'T9AruxFnER34d4mI29BN2BE3HplFB1wCKP+JyBxhrFo=',
    );
  });
});
