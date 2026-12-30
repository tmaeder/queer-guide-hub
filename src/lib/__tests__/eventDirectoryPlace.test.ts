import { test } from 'vitest';
import assert from 'node:assert/strict';
import { withDirectoryEventPlace } from '../eventDirectoryPlace';

const event = {
  id: '6d822977-7aa8-407b-86b3-58a9ac12fad1',
  venue_id: 'd5d45cef-7c89-4d1f-81ed-8c0855b2115f',
  venues: null,
  is_public: true,
  review_status: 'approved',
  status: 'active',
  duplicate_of_id: null,
  safety_gated: false,
  gated_location_private: false,
  venue_name: null,
  address: null,
  latitude: null,
  longitude: null,
  ticket_url: 'https://example.test/tickets',
};

const data = { name: ' Example Hall ', address: ' 10 Example Street ' };
const read = async () => ({ data, error: null });

test('only fills event-scoped text without changing the loaded event or any other field', async () => {
  const row = Object.freeze({ ...event });
  const calls: string[] = [];
  const result = await withDirectoryEventPlace(row, async (id) => {
    calls.push(id);
    return read();
  });
  assert.deepEqual(calls, [row.id]);
  assert.deepEqual(result, { ...row, venue_name: 'Example Hall', address: '10 Example Street' });
  assert.equal(row.venue_name, null);
  assert.equal(row.address, null);
  assert.equal(result.venues, null);
});

test('completed historical public events also retain the event-only location', async () => {
  const row = { ...event, status: 'completed' };
  assert.deepEqual(await withDirectoryEventPlace(row, read), {
    ...row,
    venue_name: 'Example Hall',
    address: '10 Example Street',
  });
});

test('existing event-owned name and address take precedence independently', async () => {
  const ownName = { ...event, venue_name: 'Official Event Hall' };
  assert.deepEqual(await withDirectoryEventPlace(ownName, read), {
    ...ownName,
    address: '10 Example Street',
  });
  const ownAddress = { ...event, address: 'Official Event Address' };
  assert.deepEqual(await withDirectoryEventPlace(ownAddress, read), {
    ...ownAddress,
    venue_name: 'Example Hall',
  });
  const both = { ...ownName, address: ownAddress.address };
  let called = false;
  const result = await withDirectoryEventPlace(both, async () => {
    called = true;
    return read();
  });
  assert.equal(called, false);
  assert.equal(result, both);
});

test('nullable or blank fallback address never manufactures an address', async () => {
  for (const address of [null, '   ']) {
    const result = await withDirectoryEventPlace(event, async () => ({
      data: { name: 'Example Hall', address },
      error: null,
    }));
    assert.deepEqual(result, { ...event, venue_name: 'Example Hall' });
  }
});

test('existing visible relation, missing FK, private, duplicate and other status events never call the RPC', async () => {
  const ineligible = [
    { venues: { id: 'existing-public-venue' } },
    { venues: undefined },
    { venue_id: null },
    { is_public: false },
    { is_public: null },
    { review_status: null },
    { review_status: 'pending' },
    { review_status: 'archived' },
    { status: 'cancelled' },
    { status: 'postponed' },
    { status: 'unconfirmed' },
    { status: null },
    { duplicate_of_id: 'merged-event' },
    { safety_gated: true },
    { safety_gated: null },
    { gated_location_private: true },
    { gated_location_private: null },
  ];
  for (const patch of ineligible) {
    const row = { ...event, ...patch };
    let called = false;
    const result = await withDirectoryEventPlace(row, async () => {
      called = true;
      return read();
    });
    assert.equal(called, false, JSON.stringify(patch));
    assert.equal(result, row);
  }
});

test('strict runtime shape rejects missing, malformed and additional venue-profile fields', async () => {
  const invalid = [
    null,
    [],
    'Example Hall',
    { name: 'Example Hall' },
    { name: 'Example Hall', address: 7 },
    { name: '', address: null },
    { name: 7, address: null },
    { name: 'Example Hall', address: 'Example Street', slug: 'hidden-venue' },
    { name: 'Example Hall', address: 'Example Street', id: 'hidden-venue' },
    { name: 'Example Hall', address: 'Example Street', phone: '555-0100' },
    { name: 'Example Hall', address: 'Example Street', latitude: 1 },
  ];
  for (const data of invalid) {
    assert.equal(await withDirectoryEventPlace(event, async () => ({ data, error: null })), event);
  }
});

test('unavailable RPC result or rejected read preserves the original public event', async () => {
  assert.equal(
    await withDirectoryEventPlace(event, async () => ({
      data,
      error: { message: 'temporarily unavailable' },
    })),
    event,
  );
  assert.equal(
    await withDirectoryEventPlace(event, async () => {
      throw new Error('transient network error');
    }),
    event,
  );
});
