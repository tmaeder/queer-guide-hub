import { assertEquals } from 'jsr:@std/assert';
import {
  canApply,
  eventBelongsToRow,
  fiscalYearEnd,
  invoicePaidThrough,
  isMembershipEnabled,
  MEMBERSHIP_METADATA_KIND,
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
  approved_at: null,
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
  assertEquals(membershipFee('foerder', 'reduziert', SETTINGS), 2000);
  assertEquals(membershipFee('aktiv', 'erlassen', SETTINGS), 0);
});

Deno.test('parseApplication validates category, mode and organisation', () => {
  assertEquals(parseApplication({ kategorie: 'x' }).ok, false);
  assertEquals(parseApplication({ kategorie: 'aktiv', beitrag_modus: 'free' }).ok, false);
  assertEquals(parseApplication({ kategorie: 'aktiv', organisation_name: 'ACME' }).ok, false);
  const ok = parseApplication({ kategorie: 'foerder', organisation_name: ' ACME ', consent_public_name: 'yes' });
  assertEquals(ok, {
    ok: true,
    kategorie: 'foerder',
    beitrag_modus: 'standard',
    organisation_name: 'ACME',
    consent_public_name: false, // only literal true counts as consent
  });
});

Deno.test('canApply blocks a second live membership only', () => {
  assertEquals(canApply(null), true);
  assertEquals(canApply({ status: 'active', stripe_subscription_id: null }), false);
  assertEquals(canApply({ status: 'lapsed', stripe_subscription_id: 'sub' }), false);
  assertEquals(canApply({ status: 'pending', stripe_subscription_id: 'sub' }), false);
  assertEquals(canApply({ status: 'pending', stripe_subscription_id: null }), true);
  assertEquals(canApply({ status: 'cancelled', stripe_subscription_id: 'sub' }), true);
  assertEquals(canApply({ status: 'rejected', stripe_subscription_id: null }), true);
});

Deno.test('fiscalYearEnd: calendar year and a shifted year', () => {
  assertEquals(fiscalYearEnd(new Date(AT), 12).toISOString(), '2026-12-31T23:59:59.000Z');
  assertEquals(fiscalYearEnd(new Date('2026-03-01T00:00:00Z'), 6).toISOString(), '2026-06-30T23:59:59.000Z');
  assertEquals(fiscalYearEnd(new Date('2026-07-01T00:00:00Z'), 6).toISOString(), '2027-06-30T23:59:59.000Z');
  assertEquals(fiscalYearEnd(new Date('2028-02-10T00:00:00Z'), 2).toISOString(), '2028-02-29T23:59:59.000Z');
});

Deno.test('payment alone never admits a pending applicant', () => {
  const p = onPaymentSucceeded(row(), { at: AT, paidThrough: NEXT_YEAR, customerId: 'cus', subscriptionId: 'sub' });
  assertEquals(p.status, undefined);
  assertEquals(p.paid_through, NEXT_YEAR);
  assertEquals(p.stripe_customer_id, 'cus');
  assertEquals(p.stripe_subscription_id, 'sub');
});

Deno.test('payment activates an applicant the board already approved', () => {
  assertEquals(onPaymentSucceeded(row({ approved_at: AT }), { at: AT, paidThrough: NEXT_YEAR }).status, 'active');
});

Deno.test('a successful renewal revives a lapsed member', () => {
  assertEquals(onPaymentSucceeded(row({ status: 'lapsed', approved_at: AT }), { at: AT, paidThrough: NEXT_YEAR }).status, 'active');
});

Deno.test('payment events never resurrect rejected or cancelled rows', () => {
  for (const status of ['rejected', 'cancelled'] as const) {
    assertEquals(onPaymentSucceeded(row({ status, approved_at: AT }), { at: AT, paidThrough: NEXT_YEAR }).status, undefined);
  }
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

Deno.test('subscription end cancels, except a rejected or already-cancelled row', () => {
  for (const status of ['pending', 'active', 'lapsed'] as const) {
    assertEquals(onSubscriptionEnded(row({ status }), AT).status, 'cancelled');
  }
  assertEquals(onSubscriptionEnded(row({ status: 'rejected' }), AT), {});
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
