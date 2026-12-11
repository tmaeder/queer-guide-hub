import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { handleStaffReply } from './handler.ts';
type Dependencies = NonNullable<Parameters<typeof handleStaffReply>[1]>;
const actor = '88888888-0000-4000-8000-000000000001';
const requestId = '88888888-0000-4000-8000-000000000002';
const sourceId = '88888888-0000-4000-8000-000000000003';
function fixture(options: { admin?: boolean; initial?: string; saveError?: string; statusError?: boolean; dispatchError?: boolean } = {}) {
  let status = options.initial ?? 'queued';
  let dispatches = 0;
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const receipt = () => ({ reply_id: requestId, outbox_id: sourceId, recipient: 'recipient@example.org', status, provider_id: ['accepted','delivered'].includes(status) ? 'cf-accepted' : null });
  const db = {
    auth: { getUser: () => Promise.resolve({ data: { user: { id: actor } }, error: null }) },
    from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ limit: () => Promise.resolve({ data: options.admin === false ? [] : [{ role: 'admin' }], error: null }) }) }) }) }),
    rpc: (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      if (name === 'staff_reply_prepare') return Promise.resolve({ data: options.saveError ? null : receipt(), error: options.saveError ? { message: options.saveError } : null });
      if (name === 'email_claim') return Promise.resolve({ data: [{ id: sourceId, lease_id: 'lease', status: 'processing', payload: {} }], error: null });
      if (name === 'staff_reply_status') return Promise.resolve({ data: options.statusError ? null : receipt(), error: options.statusError ? { message: 'unavailable' } : null });
      throw new Error('Unexpected RPC');
    },
  } as unknown as Dependencies['db'];
  return { deps: { db, dispatch: async () => { dispatches++; if (options.dispatchError) throw new Error('transport'); status = 'accepted'; } } as Dependencies, calls, dispatches: () => dispatches };
}
function request(extra: Record<string,unknown> = {}, auth = true) {
  return new Request('https://fixture.invalid', { method: 'POST', headers: auth ? { Authorization: 'Bearer fixture' } : {}, body: JSON.stringify({ request_id: requestId, source_type: 'email', source_id: sourceId, body: 'Reply body', ...extra }) });
}
Deno.test('rejects unauthenticated and non-admin callers before saving or sending', async () => {
  const f = fixture();
  assertEquals((await handleStaffReply(request({},false),f.deps)).status,401);
  const n = fixture({ admin: false });
  assertEquals((await handleStaffReply(request(),n.deps)).status,403);
  assertEquals(n.calls.length,0);
});
for (const source_type of ['email','contact','report']) Deno.test(`saves and dispatches ${source_type} reply with verified actor`, async () => {
  const f = fixture();
  const r = await handleStaffReply(request({ source_type }),f.deps);
  assertEquals(r.status,200);
  assertEquals((await r.json()).sent,true);
  assertEquals(f.calls[0],{ name: 'staff_reply_prepare', args: { p_actor: actor, p_request: requestId, p_source_type: source_type, p_source_id: sourceId, p_body: 'Reply body' } });
  assertEquals(f.dispatches(),1);
});
Deno.test('rejects client-chosen recipients and headers', async () => {
  for (const extra of [{ to: 'attacker@example.org' },{ headers: {} },{ body: '' },{ source_id: 'bad' }]) {
    const f = fixture();
    assertEquals((await handleStaffReply(request(extra),f.deps)).status,400);
    assertEquals(f.dispatches(),0);
  }
});
Deno.test('retry of accepted reply does not send again', async () => {
  const f = fixture({ initial: 'accepted' });
  assertEquals((await handleStaffReply(request(),f.deps)).status,200);
  assertEquals(f.dispatches(),0);
});
Deno.test('uncertain dispatch or receipt is saved but never reported as sent', async () => {
  for (const options of [{ dispatchError: true },{ statusError: true }]) {
    const f = fixture(options);
    const r = await handleStaffReply(request(),f.deps);
    assertEquals(r.status,202);
    const data = await r.json();
    assertEquals(data.saved,true); assertEquals(data.sent,false); assertEquals(data.provider_id,null);
  }
});
Deno.test('delivery failure and missing reply address are explicit errors', async () => {
  const f = fixture({ initial: 'bounced' });
  const r = await handleStaffReply(request(),f.deps);
  assertEquals(r.status,422); assertEquals((await r.json()).sent,false);
  const noAddress = fixture({ saveError: 'no_reply_address' });
  assertEquals((await handleStaffReply(request(),noAddress.deps)).status,422);
  assertEquals(noAddress.dispatches(),0);
});
Deno.test('save failure cannot send and oversized replies are rejected', async () => {
  const f = fixture({ saveError: 'database_down' });
  assertEquals((await handleStaffReply(request(),f.deps)).status,503);
  assertEquals(f.dispatches(),0);
  assertEquals((await handleStaffReply(request({ body: 'x'.repeat(40000) }),fixture().deps)).status,413);
});
