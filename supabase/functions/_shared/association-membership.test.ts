import { assertEquals } from 'jsr:@std/assert';
import {
  canApply,
  canRevoke,
  checkoutSessionAdmits,
  eventBelongsToRow,
  isMembershipEvent,
  fiscalYearEnd,
  invoicePaidThrough,
  isMembershipEnabled,
  MEMBERSHIP_METADATA_KIND,
  MEMBERSHIP_PRODUCT_NAME,
  MEMBERSHIP_STATEMENT_DESCRIPTOR,
  membershipFee,
  membershipIdFromMetadata,
  type MembershipRow,
  onPaymentFailed,
  onPaymentSucceeded,
  onResignation,
  onSubscriptionEnded,
  parseApplication,
} from './association-membership.ts';

const AT = '2026-12-09T10:00:00.000Z';
const NEXT_YEAR = '2027-12-09T10:00:00.000Z';
const row = (o: Partial<MembershipRow> = {}): MembershipRow => ({
  status: 'pending',
  admitted_at: null,
  paid_through: null,
  jahresbeitrag_cents: 5000,
  ...o,
});
const SETTINGS = { fee_aktiv_cents: 5000, fee_foerder_cents: 10000, fee_reduziert_cents: 2000, fiscal_year_end_month: 12 };

Deno.test('flag is off unless explicitly "true"', () => {
  assertEquals(isMembershipEnabled(() => undefined), false);
  assertEquals(isMembershipEnabled(() => '1'), false);
  assertEquals(isMembershipEnabled(() => 'true'), true);
});

Deno.test('fee comes from settings, never from the client', () => {
  assertEquals(membershipFee('aktiv', 'standard', SETTINGS), 5000);
  assertEquals(membershipFee('foerder', 'standard', SETTINGS), 10000);
  assertEquals(membershipFee('aktiv', 'erlassen', SETTINGS), 0);
});

Deno.test('parseApplication validates category, mode and organisation', () => {
  assertEquals(parseApplication({ kategorie: 'x' }).ok, false);
  assertEquals(parseApplication({ kategorie: 'aktiv', beitrag_modus: 'free' }).ok, false);
  // every membership is paid: a waiver cannot be requested online
  assertEquals(parseApplication({ kategorie: 'aktiv', beitrag_modus: 'erlassen' }).ok, false);
  assertEquals(parseApplication({ kategorie: 'aktiv', organisation_name: 'ACME' }).ok, false);
  const ok = parseApplication({ kategorie: 'foerder', organisation_name: ' ACME ', consent_public_name: 'yes' });
  assertEquals(ok, {
    ok: true,
    kategorie: 'foerder',
    beitrag_modus: 'standard',
    organisation_name: 'ACME',
    consent_public_name: false, // only literal true counts as consent
    amount_cents: null,
    organization_id: null,
  });
});

Deno.test('an organisation link is a supporting membership with a real uuid', () => {
  const id = '06d8a697-3db2-4947-a6a6-8be7a1e216a7';
  const p = parseApplication({ kategorie: 'foerder', organization_id: id });
  assertEquals(p.ok && p.organization_id, id);
  assertEquals(parseApplication({ kategorie: 'aktiv', organization_id: id }).ok, false);
  assertEquals(parseApplication({ kategorie: 'foerder', organization_id: 'pink-cross' }).ok, false);
});

Deno.test('supporting members choose an amount: at least the minimum, any amount above', () => {
  assertEquals(membershipFee('foerder', 'standard', SETTINGS), 10000);
  assertEquals(membershipFee('foerder', 'standard', SETTINGS, 25000), 25000);
  assertEquals(membershipFee('foerder', 'standard', SETTINGS, 5000), 10000); // never below
  assertEquals(membershipFee('aktiv', 'standard', SETTINGS, 99999), 5000); // ignored for active
  const p = parseApplication({ kategorie: 'foerder', amount_cents: 25000 });
  assertEquals(p.ok && p.amount_cents, 25000);
  for (const bad of [0, -100, 100.5, '20000', 1_000_001]) {
    assertEquals(parseApplication({ kategorie: 'foerder', amount_cents: bad }).ok, false);
  }
  assertEquals(parseApplication({ kategorie: 'foerder', beitrag_modus: 'reduziert' }).ok, false);
  // an amount sent for an active member is ignored, not an error
  assertEquals(parseApplication({ kategorie: 'aktiv', amount_cents: 25000 }).ok && true, true);
});

Deno.test('canApply blocks a second live membership only', () => {
  assertEquals(canApply(null), true);
  assertEquals(canApply({ status: 'active', stripe_subscription_id: null }), false);
  assertEquals(canApply({ status: 'lapsed', stripe_subscription_id: 'sub' }), false);
  assertEquals(canApply({ status: 'pending', stripe_subscription_id: 'sub' }), false);
  assertEquals(canApply({ status: 'pending', stripe_subscription_id: null }), true);
  assertEquals(canApply({ status: 'cancelled', stripe_subscription_id: 'sub' }), true);
  assertEquals(canApply({ status: 'rejected', stripe_subscription_id: null }), true);
  assertEquals(canApply({ status: 'revoked', stripe_subscription_id: null }), false);
});

Deno.test('fiscalYearEnd: calendar year and a shifted year', () => {
  assertEquals(fiscalYearEnd(new Date(AT), 12).toISOString(), '2026-12-31T23:59:59.000Z');
  assertEquals(fiscalYearEnd(new Date('2026-03-01T00:00:00Z'), 6).toISOString(), '2026-06-30T23:59:59.000Z');
  assertEquals(fiscalYearEnd(new Date('2026-07-01T00:00:00Z'), 6).toISOString(), '2027-06-30T23:59:59.000Z');
  assertEquals(fiscalYearEnd(new Date('2028-02-10T00:00:00Z'), 2).toISOString(), '2028-02-29T23:59:59.000Z');
});

Deno.test('the first paid fee is the admission (Art. 4 Abs. 2)', () => {
  const p = onPaymentSucceeded(row(), { at: AT, paidThrough: NEXT_YEAR, customerId: 'cus', subscriptionId: 'sub' });
  assertEquals(p.status, 'active');
  assertEquals(p.admitted_at, AT);
  assertEquals(p.paid_through, NEXT_YEAR);
  assertEquals(p.stripe_customer_id, 'cus');
  assertEquals(p.stripe_subscription_id, 'sub');
});

Deno.test('a repeated first-payment event keeps the original admission date', () => {
  const earlier = '2026-12-01T00:00:00.000Z';
  const p = onPaymentSucceeded(row({ admitted_at: earlier }), { at: AT, paidThrough: NEXT_YEAR });
  assertEquals(p.admitted_at, undefined);
});

Deno.test('a successful renewal revives a lapsed member without moving the admission date', () => {
  const p = onPaymentSucceeded(row({ status: 'lapsed', admitted_at: AT }), { at: AT, paidThrough: NEXT_YEAR });
  assertEquals(p.status, 'active');
  assertEquals(p.admitted_at, undefined);
});

Deno.test('payment events never resurrect rejected, revoked or cancelled rows', () => {
  for (const status of ['rejected', 'revoked', 'cancelled'] as const) {
    assertEquals(onPaymentSucceeded(row({ status, admitted_at: AT }), { at: AT, paidThrough: NEXT_YEAR }).status, undefined);
  }
});

Deno.test('revocation only within the window after admission (Art. 4 Abs. 3)', () => {
  const now = new Date('2026-12-31T00:00:00.000Z');
  const admitted = (iso: string) => row({ status: 'active', admitted_at: iso });
  assertEquals(canRevoke(admitted('2026-12-01T00:00:00.000Z'), now, 30), true); // day 30
  assertEquals(canRevoke(admitted('2026-11-30T23:00:00.000Z'), now, 30), false); // day 30 + 1h
  assertEquals(canRevoke(row({ status: 'lapsed', admitted_at: '2026-12-20T00:00:00.000Z' }), now, 30), true);
  for (const status of ['pending', 'cancelled', 'rejected', 'revoked'] as const) {
    assertEquals(canRevoke(row({ status, admitted_at: '2026-12-20T00:00:00.000Z' }), now, 30), false);
  }
  assertEquals(canRevoke(row({ status: 'active', admitted_at: null }), now, 30), false);
});

Deno.test('paid_through only moves forward (out-of-order events)', () => {
  const p = onPaymentSucceeded(row({ paid_through: NEXT_YEAR }), { at: AT, paidThrough: '2027-01-01T00:00:00.000Z' });
  assertEquals(p.paid_through, NEXT_YEAR);
});

Deno.test('payment failure lapses an active member, nothing else', () => {
  assertEquals(onPaymentFailed(row({ status: 'active' }), AT), { status: 'lapsed', updated_at: AT });
  for (const status of ['pending', 'lapsed', 'cancelled', 'rejected'] as const) {
    assertEquals(onPaymentFailed(row({ status }), AT), {});
  }
});

Deno.test('subscription end cancels, except a rejected, revoked or already-cancelled row', () => {
  for (const status of ['pending', 'active', 'lapsed'] as const) {
    assertEquals(onSubscriptionEnded(row({ status }), AT).status, 'cancelled');
  }
  assertEquals(onSubscriptionEnded(row({ status: 'rejected' }), AT), {});
  assertEquals(onSubscriptionEnded(row({ status: 'revoked' }), AT), {});
  assertEquals(onSubscriptionEnded(row({ status: 'cancelled' }), AT), {});
});

Deno.test('resignation: active stays active until end of fiscal year', () => {
  const p = onResignation(row({ status: 'active' }), new Date(AT), 12);
  assertEquals(p.status, undefined);
  assertEquals(p.ends_at, '2026-12-31T23:59:59.000Z');
  assertEquals(p.cancel_requested_at, AT);
});

Deno.test('resignation: a pending application is withdrawn immediately', () => {
  assertEquals(onResignation(row(), new Date(AT), 12).status, 'cancelled');
  assertEquals(onResignation(row({ status: 'rejected' }), new Date(AT), 12), {});
});

Deno.test('membership id is read only from our own metadata marker', () => {
  assertEquals(membershipIdFromMetadata({ kind: MEMBERSHIP_METADATA_KIND, membership_id: 'm1' }), 'm1');
  assertEquals(membershipIdFromMetadata({ membership_id: 'm1' }), null);
  assertEquals(membershipIdFromMetadata(null), null);
});

Deno.test('invoicePaidThrough reads the first line period end', () => {
  assertEquals(invoicePaidThrough({ lines: { data: [{ period: { end: 1828000000 } }] } }), new Date(1828000000 * 1000).toISOString());
  assertEquals(invoicePaidThrough({}), null);
});

Deno.test('events from an older subscription do not move a re-application', () => {
  assertEquals(eventBelongsToRow('sub_new', 'sub_old'), false);
  assertEquals(eventBelongsToRow('sub_new', 'sub_new'), true);
  assertEquals(eventBelongsToRow(null, 'sub_new'), true);
  assertEquals(eventBelongsToRow('sub_new', null), true);
});

Deno.test('nothing that reaches a bank or card statement says "queer"', () => {
  assertEquals(MEMBERSHIP_STATEMENT_DESCRIPTOR, 'QUERVERBINDUNG BEITRAG');
  assertEquals(MEMBERSHIP_STATEMENT_DESCRIPTOR.length <= 22, true); // Stripe card limit
  for (const text of [MEMBERSHIP_STATEMENT_DESCRIPTOR, MEMBERSHIP_PRODUCT_NAME, MEMBERSHIP_METADATA_KIND]) {
    assertEquals(/queer|\bqg\b/i.test(text), false, text);
  }
});

Deno.test('membership events are told apart from donations by our marker only', () => {
  const m = { kind: MEMBERSHIP_METADATA_KIND, membership_id: 'm1' };
  assertEquals(isMembershipEvent({ type: 'checkout.session.completed', data: { object: { metadata: m } } }), true);
  assertEquals(isMembershipEvent({ type: 'invoice.paid', data: { object: { subscription_details: { metadata: m } } } }), true);
  assertEquals(isMembershipEvent({ type: 'customer.subscription.deleted', data: { object: { metadata: m } } }), true);
  // a donation subscription carries donor metadata, never our marker
  assertEquals(isMembershipEvent({ type: 'invoice.paid', data: { object: { subscription_details: { metadata: { donor_name: 'x' } } } } }), false);
  assertEquals(isMembershipEvent({ type: 'invoice.paid', data: { object: {} } }), false);
});

Deno.test('a returning member is admitted only by their own paid, completed session', () => {
  const ok = { mode: 'subscription', status: 'complete', payment_status: 'paid', metadata: { kind: MEMBERSHIP_METADATA_KIND, membership_id: 'm1' } };
  assertEquals(checkoutSessionAdmits(ok, 'm1'), true);
  assertEquals(checkoutSessionAdmits(ok, 'm2'), false); // someone else's session
  assertEquals(checkoutSessionAdmits({ ...ok, payment_status: 'unpaid' }, 'm1'), false);
  assertEquals(checkoutSessionAdmits({ ...ok, status: 'open' }, 'm1'), false);
  assertEquals(checkoutSessionAdmits({ ...ok, mode: 'payment' }, 'm1'), false); // a donation
  assertEquals(checkoutSessionAdmits({ ...ok, metadata: { membership_id: 'm1' } }, 'm1'), false); // no marker
});
