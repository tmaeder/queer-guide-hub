// Association membership (Verein) — pure rules shared by create-checkout-session,
// stripe-webhook and association-membership. No I/O here, so every status
// transition is unit-tested (association-membership.test.ts).
//
// Status model (public.association_memberships.status):
//   pending   applied; not yet admitted (board decision or objection period pending)
//   active    admitted and paid (or fee waived)
//   lapsed    admitted, but the last renewal payment failed
//   cancelled resigned (effective end of fiscal year) or subscription ended
//   rejected  the board refused admission — terminal for payment events

export type MembershipStatus = 'pending' | 'active' | 'lapsed' | 'cancelled' | 'rejected';
export type Kategorie = 'aktiv' | 'foerder';
export type BeitragModus = 'standard' | 'reduziert' | 'erlassen';

/** Stripe metadata marker. Neutral on purpose: Stripe sees no category or name. */
export const MEMBERSHIP_METADATA_KIND = 'qg_membership';
/** Neutral product name shown on the receipt and the Stripe customer portal. */
export const MEMBERSHIP_PRODUCT_NAME = 'QG Verein Beitrag';

export interface MembershipRow {
  status: MembershipStatus;
  approved_at: string | null;
  paid_through: string | null;
  jahresbeitrag_cents: number;
}

export interface AssociationSettings {
  fee_aktiv_cents: number;
  fee_foerder_cents: number;
  fee_reduziert_cents: number;
  fiscal_year_end_month: number;
}

export function isMembershipEnabled(env: (k: string) => string | undefined): boolean {
  return env('ASSOCIATION_MEMBERSHIP_ENABLED') === 'true';
}

/** The fee is decided server-side; the client only picks category and mode. */
export function membershipFee(
  kategorie: Kategorie,
  modus: BeitragModus,
  s: AssociationSettings,
): number {
  if (modus === 'erlassen') return 0;
  if (modus === 'reduziert') return s.fee_reduziert_cents;
  return kategorie === 'aktiv' ? s.fee_aktiv_cents : s.fee_foerder_cents;
}

export interface ApplicationInput {
  kategorie?: unknown;
  beitrag_modus?: unknown;
  organisation_name?: unknown;
  consent_public_name?: unknown;
}

export type ParsedApplication =
  | {
      ok: true;
      kategorie: Kategorie;
      beitrag_modus: BeitragModus;
      organisation_name: string | null;
      consent_public_name: boolean;
    }
  | { ok: false; error: string };

export function parseApplication(input: ApplicationInput): ParsedApplication {
  const kategorie = input.kategorie;
  if (kategorie !== 'aktiv' && kategorie !== 'foerder') {
    return { ok: false, error: 'kategorie must be aktiv or foerder' };
  }
  const modus = input.beitrag_modus ?? 'standard';
  if (modus !== 'standard' && modus !== 'reduziert' && modus !== 'erlassen') {
    return { ok: false, error: 'invalid beitrag_modus' };
  }
  const org =
    typeof input.organisation_name === 'string' ? input.organisation_name.trim().slice(0, 200) : '';
  if (org && kategorie !== 'foerder') {
    return { ok: false, error: 'only supporting members can join as an organisation' };
  }
  return {
    ok: true,
    kategorie,
    beitrag_modus: modus,
    organisation_name: org || null,
    consent_public_name: input.consent_public_name === true,
  };
}

/** May this row start a new application? Blocks a second live membership. */
export function canApply(existing: { status: MembershipStatus; stripe_subscription_id: string | null } | null): boolean {
  if (!existing) return true;
  if (existing.status === 'active' || existing.status === 'lapsed') return false;
  if (existing.status === 'pending' && existing.stripe_subscription_id) return false;
  return true;
}

/** Last instant of the fiscal year that `now` falls in (UTC). */
export function fiscalYearEnd(now: Date, endMonth: number): Date {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth() + 1;
  const year = m <= endMonth ? y : y + 1;
  // Day 0 of the following month = last day of endMonth.
  return new Date(Date.UTC(year, endMonth, 0, 23, 59, 59));
}

function later(a: string | null, b: string | null): string | null {
  if (!a) return b;
  if (!b) return a;
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

export type MembershipPatch = Partial<{
  status: MembershipStatus;
  stripe_customer_id: string;
  stripe_subscription_id: string;
  last_payment_at: string;
  paid_through: string;
  ends_at: string;
  updated_at: string;
}>;

/** A verified payment (checkout completed or invoice paid) for this row. */
export function onPaymentSucceeded(
  row: MembershipRow,
  payment: { at: string; paidThrough: string | null; customerId?: string | null; subscriptionId?: string | null },
): MembershipPatch {
  const patch: MembershipPatch = { last_payment_at: payment.at, updated_at: payment.at };
  const paidThrough = later(row.paid_through, payment.paidThrough);
  if (paidThrough) patch.paid_through = paidThrough;
  if (payment.customerId) patch.stripe_customer_id = payment.customerId;
  if (payment.subscriptionId) patch.stripe_subscription_id = payment.subscriptionId;

  // Payment never admits on its own: admission is the board's (or the objection period's).
  if (row.status === 'lapsed') patch.status = 'active';
  else if (row.status === 'pending' && row.approved_at) patch.status = 'active';
  return patch;
}

/** A renewal payment failed. Only an admitted member can lapse. */
export function onPaymentFailed(row: MembershipRow, at: string): MembershipPatch {
  if (row.status !== 'active') return {};
  return { status: 'lapsed', updated_at: at };
}

/** The Stripe subscription ended (resignation took effect, or Stripe gave up dunning). */
export function onSubscriptionEnded(row: MembershipRow, at: string): MembershipPatch {
  if (row.status === 'rejected' || row.status === 'cancelled') return {};
  return { status: 'cancelled', updated_at: at };
}

/**
 * The member resigns (Art. 5). A pending application is simply withdrawn; an
 * admitted membership stays active until the end of the fiscal year.
 */
export function onResignation(
  row: MembershipRow,
  now: Date,
  fiscalYearEndMonth: number,
): MembershipPatch & { cancel_requested_at?: string } {
  const at = now.toISOString();
  if (row.status === 'pending') {
    return { status: 'cancelled', cancel_requested_at: at, ends_at: at, updated_at: at };
  }
  if (row.status === 'active' || row.status === 'lapsed') {
    return {
      cancel_requested_at: at,
      ends_at: fiscalYearEnd(now, fiscalYearEndMonth).toISOString(),
      updated_at: at,
    };
  }
  return {};
}

/** Read the membership id we put on the Stripe object, if any. */
export function membershipIdFromMetadata(
  metadata: Record<string, string> | null | undefined,
): string | null {
  if (!metadata || metadata.kind !== MEMBERSHIP_METADATA_KIND) return null;
  return metadata.membership_id || null;
}

/** Period end of the first invoice line, as ISO. */
export function invoicePaidThrough(invoice: {
  lines?: { data?: { period?: { end?: number | null } | null }[] } | null;
}): string | null {
  const end = invoice.lines?.data?.[0]?.period?.end;
  return typeof end === 'number' ? new Date(end * 1000).toISOString() : null;
}

/** A Stripe id field may be a string or an expanded object. */
export function stripeId(v: string | { id: string } | null | undefined): string | null {
  if (!v) return null;
  return typeof v === 'string' ? v : v.id;
}

/**
 * A row is reused when someone re-applies, so an event from an older
 * subscription must not move the new application.
 */
export function eventBelongsToRow(rowSubscriptionId: string | null, eventSubscriptionId: string | null): boolean {
  return !rowSubscriptionId || !eventSubscriptionId || rowSubscriptionId === eventSubscriptionId;
}
