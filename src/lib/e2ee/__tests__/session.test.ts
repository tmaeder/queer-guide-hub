/**
 * Key distribution against an in-memory fake of the server (tables + RPCs).
 * The fake does NOT enforce RLS or the RPC participant checks: it plays the
 * role of a server we do not trust, so the client-side checks are what is
 * under test.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';

type Row = Record<string, unknown>;
const db: Record<string, Row[]> = {};
let currentUser = '';
const idb = new Map<string, unknown>();

function from(table: string) {
  const filters: ((r: Row) => boolean)[] = [];
  let single = false;
  const q = {
    select: () => q,
    eq: (c: string, v: unknown) => (filters.push((r) => r[c] === v), q),
    in: (c: string, vs: unknown[]) => (filters.push((r) => vs.includes(r[c])), q),
    is: (c: string, v: unknown) => (filters.push((r) => (r[c] ?? null) === v), q),
    maybeSingle: () => ((single = true), q),
    order: () => q,
    then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => {
      const rows = (db[table] ?? []).filter((r) => filters.every((f) => f(r)));
      return Promise.resolve({ data: single ? (rows[0] ?? null) : rows, error: null }).then(
        res,
        rej,
      );
    },
  };
  return q;
}

let nextId = 0;
async function rpc(name: string, a: Record<string, unknown>) {
  if (name === 'e2ee_register_device') {
    const id = `dev-${++nextId}`;
    db.e2ee_devices.push({
      id,
      user_id: currentUser,
      public_key: a.p_public_key,
      revoked_at: null,
    });
    return { data: id, error: null };
  }
  if (name === 'e2ee_set_signing_key') {
    const d = db.e2ee_devices.find((r) => r.id === a.p_device && r.user_id === currentUser);
    if (!d || (d.signing_key && d.signing_key !== a.p_signing_key))
      return { data: null, error: { message: 'e2ee_signing_key_not_set' } };
    d.signing_key = a.p_signing_key;
    return { data: null, error: null };
  }
  if (name === 'e2ee_revoke_device') {
    const d = db.e2ee_devices.find((r) => r.id === a.p_device);
    if (d) d.revoked_at = 'now';
    return { data: null, error: null };
  }
  const wraps = a.p_wraps as Row[];
  if (name === 'e2ee_publish_epoch') {
    const max = Math.max(
      0,
      ...db.e2ee_conversation_epochs
        .filter((e) => e.conversation_id === a.p_conversation)
        .map((e) => e.epoch as number),
    );
    if (a.p_epoch !== max + 1) return { data: null, error: { message: 'e2ee_epoch_conflict' } };
    db.e2ee_conversation_epochs.push({ conversation_id: a.p_conversation, epoch: a.p_epoch });
    for (const w of wraps)
      db.e2ee_key_wraps.push({
        ...w,
        conversation_id: a.p_conversation,
        epoch: a.p_epoch,
        wrapper_device_id: a.p_device,
      });
    return { data: null, error: null };
  }
  if (name === 'e2ee_add_wraps') {
    for (const w of wraps)
      db.e2ee_key_wraps.push({
        ...w,
        conversation_id: a.p_conversation,
        wrapper_device_id: a.p_device,
      });
    return { data: 0, error: null };
  }
  if (name === 'e2ee_conversations_to_share') {
    // Mirrors the SQL: conversations where this device holds the newest epoch
    // and an active participant device lacks a wrap of an epoch it holds.
    const mine = db.e2ee_key_wraps.filter((w) => w.recipient_device_id === a.p_device);
    const out = new Set<string>();
    for (const w of mine) {
      const conv = w.conversation_id as string;
      const newest = Math.max(
        ...db.e2ee_conversation_epochs
          .filter((e) => e.conversation_id === conv)
          .map((e) => e.epoch as number),
      );
      const held = Math.max(
        ...mine.filter((x) => x.conversation_id === conv).map((x) => x.epoch as number),
      );
      if (held !== newest) continue;
      const users = db.conversation_participants
        .filter((p) => p.conversation_id === conv)
        .map((p) => p.user_id);
      const lacking = db.e2ee_devices.some(
        (d) =>
          users.includes(d.user_id) &&
          !d.revoked_at &&
          !db.e2ee_key_wraps.some(
            (x) =>
              x.conversation_id === conv && x.epoch === w.epoch && x.recipient_device_id === d.id,
          ),
      );
      if (lacking) out.add(conv);
    }
    return { data: [...out].map((conversation_id) => ({ conversation_id })), error: null };
  }
  throw new Error(`unexpected rpc ${name}`);
}

vi.mock('@/integrations/supabase/untyped', () => ({
  untypedFrom: (t: string) => from(t),
  untypedRpc: (n: string, a: Record<string, unknown>) => rpc(n, a),
}));
vi.mock('../keystore', async (orig) => ({
  ...(await orig<typeof import('../keystore')>()),
  loadDevice: async (u: string) => idb.get(u),
  saveDevice: async (u: string, d: unknown) => void idb.set(u, d),
  deleteDevice: async (u: string) => void idb.delete(u),
}));

const S = await import('../session');
const {
  generateDeviceKeyPair,
  exportPublicKey,
  newConversationKey,
  wrapConversationKey,
  unwrapConversationKey,
  encryptJson,
  messageAad,
  sign,
  signedData,
} = await import('../crypto');
type Device = import('../keystore').StoredDevice;

const CONV = 'conv-1';
const as = (u: string) => {
  currentUser = u;
  S.__resetE2EE(); // a fresh "browser tab" for this user (device stays in idb)
};
const message = (sender: string, sealed: { ciphertext: string; key_epoch: number }) => ({
  conversation_id: CONV,
  sender_id: sender,
  content: '',
  metadata: null,
  attachments: null,
  ...sealed,
});

beforeEach(() => {
  Object.assign(db, {
    conversations: [{ id: CONV, system_kind: null }],
    conversation_participants: [
      { conversation_id: CONV, user_id: 'alice' },
      { conversation_id: CONV, user_id: 'bob' },
    ],
    e2ee_devices: [],
    e2ee_conversation_epochs: [],
    e2ee_key_wraps: [],
    messages: [],
  });
  idb.clear();
  localStorage.clear();
});

describe('e2ee session', () => {
  it('first send publishes epoch 1 for every participant device; the other side decrypts', async () => {
    as('bob');
    await S.ensureDevice('bob');
    as('alice');
    const sealed = (await S.encryptMessage('alice', CONV, { c: 'hi bob', m: { x: 1 } }))!;
    expect(sealed.key_epoch).toBe(1);
    expect(sealed.ciphertext).not.toContain('hi bob');
    expect(db.e2ee_key_wraps).toHaveLength(2);

    as('bob');
    const got = await S.decryptRow('bob', message('alice', sealed));
    expect(got).toMatchObject({ content: 'hi bob', metadata: { x: 1 }, e2ee: 'ok' });
  });

  it('a recipient with no device yet gets the key (and history) once the sender heals', async () => {
    as('alice');
    const sealed = (await S.encryptMessage('alice', CONV, { c: 'early' }))!;
    as('bob');
    await S.ensureDevice('bob');
    expect((await S.decryptRow('bob', message('alice', sealed))).e2ee).toBe('pending');

    as('alice');
    await S.heal('alice', CONV);
    as('bob');
    expect(await S.decryptRow('bob', message('alice', sealed))).toMatchObject({
      content: 'early',
      e2ee: 'ok',
    });
  });

  it('shares the key from any page: a first message to a deviceless recipient opens once they appear', async () => {
    // The 2026-12-08 case: alice sends before bob has a device, bob's new device
    // opens the thread (publishing epoch 2), alice never reopens that thread.
    as('alice');
    const sealed = (await S.encryptMessage('alice', CONV, { c: 'first' }))!;
    as('bob');
    await S.heal('bob', CONV);
    expect((await S.decryptRow('bob', message('alice', sealed))).e2ee).toBe('pending');

    as('alice');
    expect(await S.shareMissingKeys('alice')).toBe(1);
    expect(await S.shareMissingKeys('alice')).toBe(0); // nothing left to share
    as('bob');
    expect(await S.decryptRow('bob', message('alice', sealed))).toMatchObject({
      content: 'first',
      e2ee: 'ok',
    });
  });

  it('keysChanged tells listeners, so locked messages retry at once', () => {
    const fn = vi.fn();
    const off = S.onTrustChange(fn);
    S.keysChanged(CONV);
    expect(fn).toHaveBeenCalledTimes(1);
    off();
  });

  it('shareMissingKeys never registers a device on a browser without one', async () => {
    as('carol');
    expect(await S.shareMissingKeys('carol')).toBe(0);
    expect(db.e2ee_devices).toHaveLength(0);
  });

  it('ensureFirstDevice gives a member with no device one at sign-in, so a first message is readable at once', async () => {
    as('bob');
    expect(await S.ensureFirstDevice('bob')).toBe(true);
    expect(await S.ensureFirstDevice('bob')).toBe(false); // this browser has it now
    as('alice');
    const sealed = (await S.encryptMessage('alice', CONV, { c: 'hi' }))!;
    as('bob');
    // No share round-trip: Alice wrapped the key for Bob's device when she sent.
    expect(await S.decryptRow('bob', message('alice', sealed))).toMatchObject({
      content: 'hi',
      e2ee: 'ok',
    });
  });

  it('ensureFirstDevice leaves a further browser alone when the member already has a device', async () => {
    as('bob');
    await S.ensureDevice('bob');
    idb.delete('bob'); // a second browser: nothing stored locally
    as('bob');
    expect(await S.ensureFirstDevice('bob')).toBe(false);
    expect(db.e2ee_devices.filter((d) => d.user_id === 'bob')).toHaveLength(1);
  });

  it('rotates to a new epoch when a member leaves; the leaver gets no new key', async () => {
    as('bob');
    await S.ensureDevice('bob');
    as('alice');
    await S.encryptMessage('alice', CONV, { c: 'one' });
    db.conversation_participants = db.conversation_participants.filter((p) => p.user_id !== 'bob');
    as('alice');
    const sealed = (await S.encryptMessage('alice', CONV, { c: 'after bob left' }))!;
    expect(sealed.key_epoch).toBe(2);
    const bobDevice = db.e2ee_devices.find((d) => d.user_id === 'bob')!.id;
    expect(
      db.e2ee_key_wraps.some((w) => w.epoch === 2 && w.recipient_device_id === bobDevice),
    ).toBe(false);
  });

  it('rejects a key wrapped by a non-participant (server key substitution) and rotates past it', async () => {
    as('bob');
    await S.ensureDevice('bob');
    as('alice');
    await S.encryptMessage('alice', CONV, { c: 'one' });
    const alice = db.e2ee_devices.find((d) => d.user_id === 'alice')!;

    // The server mints a device for an account it controls and hands Alice an
    // epoch-2 key it knows.
    const evil = await generateDeviceKeyPair();
    const evilPub = await exportPublicKey(evil.publicKey);
    db.e2ee_devices.push({ id: 'evil', user_id: 'server', public_key: evilPub, revoked_at: null });
    const known = await newConversationKey();
    db.e2ee_conversation_epochs.push({ conversation_id: CONV, epoch: 2 });
    db.e2ee_key_wraps.push({
      conversation_id: CONV,
      epoch: 2,
      recipient_device_id: alice.id,
      wrapper_device_id: 'evil',
      wrapped_key: await wrapConversationKey({
        raw: known.raw,
        senderPrivate: evil.privateKey,
        senderPublic: evilPub,
        recipientPublic: alice.public_key as string,
        context: `${CONV}|2`,
      }),
    });

    as('alice');
    const sealed = (await S.encryptMessage('alice', CONV, { c: 'secret' }))!;
    expect(sealed.key_epoch).toBe(3); // never encrypts under the injected epoch 2
  });

  it('flags a contact whose device keys changed (TOFU) until acknowledged', async () => {
    as('bob');
    await S.ensureDevice('bob');
    as('alice');
    await S.heal('alice', CONV);
    expect(S.getPins('alice').bob.changed).toBe(false);

    db.e2ee_devices.push({
      id: 'x',
      user_id: 'bob',
      public_key: 'B'.repeat(87) + '=',
      revoked_at: null,
    });
    as('alice');
    await S.heal('alice', CONV).catch(() => undefined); // fake key cannot be wrapped to; pins update first
    expect(S.getPins('alice').bob.changed).toBe(true);
    S.acknowledgeChange('alice', 'bob');
    expect(S.getPins('alice').bob.changed).toBe(false);
  });

  it('system threads stay plaintext', async () => {
    db.conversations[0].system_kind = 'travel_inbox';
    as('alice');
    expect(await S.encryptMessage('alice', CONV, { c: 'x' })).toBeNull();
  });

  it('commits to the text with a franking tag the recipient verifies', async () => {
    as('bob');
    await S.ensureDevice('bob');
    as('alice');
    const sealed = (await S.encryptMessage('alice', CONV, { c: 'you are next' }))!;
    expect(sealed.franking_tag).toMatch(/^[A-Za-z0-9+/]{43}=$/);

    as('bob');
    const row = { ...message('alice', sealed), franking_tag: sealed.franking_tag };
    const ok = await S.decryptRow('bob', row);
    expect(ok).toMatchObject({
      content: 'you are next',
      e2ee: 'ok',
      franking_key: sealed.franking_key,
    });

    // A tag that does not commit to this text: the message must not display.
    const forged = { ...row, franking_tag: 'A'.repeat(43) + '=' };
    expect(await S.decryptRow('bob', forged)).toMatchObject({ content: '', e2ee: 'failed' });
  });

  it('lists own devices without registering this browser, and refuses revoking it', async () => {
    as('alice');
    expect(await S.listOwnDevices('alice')).toEqual([]);
    expect(db.e2ee_devices).toHaveLength(0); // settings never mints a key

    const mine = await S.ensureDevice('alice');
    db.e2ee_devices.push({
      id: 'old-phone',
      user_id: 'alice',
      public_key: 'B'.repeat(87) + '=',
      revoked_at: null,
      created_at: '2026-01-01',
    });
    db.e2ee_devices.push({
      id: 'bobs',
      user_id: 'bob',
      public_key: 'C'.repeat(87) + '=',
      revoked_at: null,
    });
    const list = await S.listOwnDevices('alice');
    expect(list.map((d) => [d.id, d.thisDevice])).toEqual(
      expect.arrayContaining([
        [mine.id, true],
        ['old-phone', false],
      ]),
    );
    expect(list).toHaveLength(2);
    expect(list[0].keyId).toMatch(/^[0-9A-F]{4}( [0-9A-F]{4}){3}$/);

    await expect(S.revokeOwnDevice('alice', mine.id)).rejects.toThrow(/sign out/);
    await S.revokeOwnDevice('alice', 'old-phone');
    expect((await S.listOwnDevices('alice')).map((d) => d.id)).toEqual([mine.id]);
  });

  describe('inbox previews', () => {
    const post = (id: string, sender: string, sealed: object, extra: object = {}) => {
      db.messages = [
        ...(db.messages ?? []),
        { id, ...message(sender, sealed as never), deleted_at: null, ...extra },
      ];
      db.conversations[0].last_message_id = id;
    };

    it('decrypts the last message for the rail', async () => {
      as('bob');
      await S.ensureDevice('bob');
      as('alice');
      post('m1', 'alice', (await S.encryptMessage('alice', CONV, { c: 'see you at 8' }))!);
      as('bob');
      expect(await S.decryptPreviews('bob', [CONV])).toEqual({ [CONV]: 'see you at 8' });
    });

    it('never registers a device just to show the rail', async () => {
      as('alice');
      post('m1', 'alice', (await S.encryptMessage('alice', CONV, { c: 'hi' }))!);
      const before = db.e2ee_devices.length;
      as('bob');
      expect(await S.decryptPreviews('bob', [CONV])).toEqual({});
      expect(db.e2ee_devices).toHaveLength(before);
    });

    it('skips a deleted last message', async () => {
      as('bob');
      await S.ensureDevice('bob');
      as('alice');
      post('m1', 'alice', (await S.encryptMessage('alice', CONV, { c: 'gone' }))!, {
        deleted_at: 'now',
      });
      as('bob');
      expect(await S.decryptPreviews('bob', [CONV])).toEqual({});
    });
  });

  describe('message signatures', () => {
    beforeEach(() => {
      db.conversation_participants.push({ conversation_id: CONV, user_id: 'carol' });
    });

    it('signs every message; the recipient sees it as signed', async () => {
      as('bob');
      await S.ensureDevice('bob');
      as('alice');
      const sealed = (await S.encryptMessage('alice', CONV, { c: 'signed hi' }))!;
      expect(sealed.signed).toBe(true);
      as('bob');
      expect(await S.decryptRow('bob', message('alice', sealed))).toMatchObject({
        content: 'signed hi',
        e2ee: 'ok',
        signed: true,
      });
    });

    it('a member holding the group key cannot pass a message off as another member', async () => {
      for (const u of ['bob', 'carol']) {
        as(u);
        await S.ensureDevice(u);
      }
      as('alice');
      await S.encryptMessage('alice', CONV, { c: 'real' });

      // Carol unwraps her copy of the epoch key, then writes "as Alice".
      const carol = idb.get('carol') as Device;
      const alice = db.e2ee_devices.find((d) => d.user_id === 'alice')!;
      const wrap = db.e2ee_key_wraps.find((w) => w.recipient_device_id === carol.id)!;
      const wrapper = db.e2ee_devices.find((d) => d.id === wrap.wrapper_device_id)!;
      const { key } = await unwrapConversationKey({
        wrapped: wrap.wrapped_key as string,
        recipientPrivate: carol.privateKey,
        recipientPublic: carol.publicKey,
        senderPublic: wrapper.public_key as string,
        context: `${CONV}|1`,
      });
      const aad = messageAad(CONV, 'alice', 1);
      const b = JSON.stringify({ c: 'forged' });
      const forge = async (value: unknown) => ({
        ...message('alice', { ciphertext: await encryptJson(key, value, aad), key_epoch: 1 }),
      });

      as('bob');
      // Unsigned: readable, but marked as not signed.
      expect(await S.decryptRow('bob', await forge({ c: 'forged' }))).toMatchObject({
        content: 'forged',
        signed: false,
      });
      // Signed by Carol's own device: that device is not Alice's.
      const own = {
        v: 2,
        b,
        d: carol.id,
        s: await sign(carol.signingKey!, signedData(aad, carol.id, b)),
      };
      expect((await S.decryptRow('bob', await forge(own))).e2ee).toBe('failed');
      // Claims Alice's device, but Carol cannot make Alice's signature.
      const borrowed = {
        v: 2,
        b,
        d: alice.id,
        s: await sign(carol.signingKey!, signedData(aad, alice.id as string, b)),
      };
      expect((await S.decryptRow('bob', await forge(borrowed))).e2ee).toBe('failed');
    });

    it('a swapped signing key fails the message and flags the contact', async () => {
      as('bob');
      await S.ensureDevice('bob');
      as('alice');
      const first = (await S.encryptMessage('alice', CONV, { c: 'one' }))!;
      as('bob');
      await S.heal('bob', CONV);
      expect((await S.decryptRow('bob', message('alice', first))).signed).toBe(true);

      // The server replaces Alice's signing key with one it controls.
      const alice = db.e2ee_devices.find((d) => d.user_id === 'alice')!;
      alice.signing_key = 'Q'.repeat(87) + '=';
      as('bob');
      expect((await S.decryptRow('bob', message('alice', first))).e2ee).toBe('failed');
      expect(S.getPins('bob').alice.changed).toBe(true);
    });

    it('gives a device made before signatures a signing key', async () => {
      as('alice');
      const old = await S.ensureDevice('alice');
      const row = db.e2ee_devices.find((d) => d.id === old.id)!;
      delete row.signing_key;
      idb.set('alice', { id: old.id, publicKey: old.publicKey, privateKey: old.privateKey });
      as('alice');
      const upgraded = await S.ensureDevice('alice');
      expect(upgraded.id).toBe(old.id);
      expect(upgraded.signingKey).toBeDefined();
      expect(row.signing_key).toBe(upgraded.signingPublic);
    });
  });
});
