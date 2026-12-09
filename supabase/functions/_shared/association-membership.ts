// Association membership (Verein Querverbindung) — pure rules shared by
// create-checkout-session, stripe-webhook and association-membership. No I/O
// here, so every status transition is unit-tested (association-membership.test.ts).
//
// Statutes Art. 4 Abs. 2-3: admission takes effect with the first paid fee (with a
// waived fee: with the board's confirmation). The board may revoke an admission
// within 30 days without giving reasons; paid fees are then refunded in full.
//
// Status model (public.association_memberships.status):
//   pending   applied; first fee not paid yet, or a fee waiver awaits the board
//   active    admitted (first fee paid, or waiver confirmed)
//   lapsed    admitted, but a renewal payment failed
//   cancelled resigned (effective end of fiscal year) or subscription ended
//   rejected  the board refused a fee-waiver application
//   revoked   the board revoked the admission within the revocation window (refunded)

export type MembershipStatus = 'pending' | 'active' | 'lapsed' | 'cancelled' | 'rejected' | 'revoked';
export type Kategorie = 'aktiv' | 'foerder';
export type BeitragModus = 'standard' | 'reduziert' | 'erlassen';

/** Stripe metadata marker. Neutral on purpose: Stripe sees no category or name. */
export const MEMBERSHIP_METADATA_KIND = 'qv_membership';
/** The legal entity. "Queer Guide" is the brand; it must never reach a bank or card
 * statement, which is why the association carries a neutral name (outing risk). */
export const ASSOCIATION_LEGAL_NAME = 'Verein Querverbindung';
/** Product name on receipts, invoices and the customer portal. */
export const MEMBERSHIP_PRODUCT_NAME = 'Verein Querverbindung Mitgliederbeitrag';
/** Fixed Stripe product id, created on first use so the descriptor is set once. */
export const MEMBERSHIP_PRODUCT_ID = 'qv_mitgliederbeitrag';
/** Text on bank and card statements: max 22 chars, no "queer". */
export const MEMBERSHIP_STATEMENT_DESCRIPTOR = 'QUERVERBINDUNG BEITRAG';

export interface MembershipRow {
  status: MembershipStatus;
  admitted_at: string | null;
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
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Upper bound for a self-chosen supporting amount (CHF 10,000) — a typo guard. */
export const MAX_SUPPORTING_CENTS = 1_000_000;

/**
 * The fee is decided server-side. Active members pay the fixed (or reduced) fee.
 * Supporting members choose their amount; `fee_foerder_cents` is the minimum.
 */
export function membershipFee(
  kategorie: Kategorie,
  modus: BeitragModus,
  s: AssociationSettings,
  chosenCents?: number | null,
): number {
  if (modus === 'erlassen') return 0;
  if (kategorie === 'foerder') return Math.max(s.fee_foerder_cents, chosenCents ?? 0);
  if (modus === 'reduziert') return s.fee_reduziert_cents;
  return s.fee_aktiv_cents;
}

export interface ApplicationInput {
  kategorie?: unknown;
  beitrag_modus?: unknown;
  organisation_name?: unknown;
  consent_public_name?: unknown;
  amount_cents?: unknown;
  organization_id?: unknown;
}

export type ParsedApplication =
  | {
      ok: true;
      kategorie: Kategorie;
      beitrag_modus: Exclude<BeitragModus, 'erlassen'>;
      organisation_name: string | null;
      consent_public_name: boolean;
      /** Supporting members only: the amount they chose (minimum checked against settings). */
      amount_cents: number | null;
      /** Supporting members: an existing organisation record they join as (verified server-side). */
      organization_id: string | null;
    }
  | { ok: false; error: string };

export function parseApplication(input: ApplicationInput): ParsedApplication {
  const kategorie = input.kategorie;
  if (kategorie !== 'aktiv' && kategorie !== 'foerder') {
    return { ok: false, error: 'kategorie must be aktiv or foerder' };
  }
  const modus = input.beitrag_modus ?? 'standard';
  // A membership is always tied to an account and a paid fee: no waiver online.
  if (modus !== 'standard' && modus !== 'reduziert') {
    return { ok: false, error: 'invalid beitrag_modus' };
  }
  const org =
    typeof input.organisation_name === 'string' ? input.organisation_name.trim().slice(0, 200) : '';
  if (org && kategorie !== 'foerder') {
    return { ok: false, error: 'only supporting members can join as an organisation' };
  }
  const orgId = typeof input.organization_id === 'string' ? input.organization_id : null;
  if (orgId !== null && (kategorie !== 'foerder' || !UUID_RE.test(orgId))) {
    return { ok: false, error: 'invalid organization_id' };
  }
  if (kategorie === 'foerder' && modus === 'reduziert') {
    return { ok: false, error: 'supporting members choose their own amount' };
  }
  let amount: number | null = null;
  if (kategorie === 'foerder' && input.amount_cents != null) {
    const a = input.amount_cents;
    if (typeof a !== 'number' || !Number.isInteger(a) || a <= 0 || a > MAX_SUPPORTING_CENTS) {
      return { ok: false, error: 'invalid amount' };
    }
    amount = a;
  }
  return {
    ok: true,
    kategorie,
    beitrag_modus: modus,
    organisation_name: org || null,
    consent_public_name: input.consent_public_name === true,
    amount_cents: amount,
    organization_id: orgId,
  };
}

/** May this row start a new application? Blocks a second live membership. */
export function canApply(existing: { status: MembershipStatus; stripe_subscription_id: string | null } | null): boolean {
  if (!existing) return true;
  if (existing.status === 'active' || existing.status === 'lapsed') return false;
  // A revoked admission is the board's decision; re-joining goes through the board.
  if (existing.status === 'revoked') return false;
  if (existing.status === 'pending' && existing.stripe_subscription_id) return false;
  return true;
}

/** Art. 4 Abs. 3: the board may revoke within `days` of admission. */
export function canRevoke(
  row: Pick<MembershipRow, 'status' | 'admitted_at'>,
  now: Date,
  days: number,
): boolean {
  if (row.status !== 'active' && row.status !== 'lapsed') return false;
  if (!row.admitted_at) return false;
  return now.getTime() - Date.parse(row.admitted_at) <= days * 86_400_000;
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
  admitted_at: string;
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

  // Art. 4 Abs. 2: the first paid fee is the admission. A renewal revives a lapse.
  if (row.status === 'pending') {
    patch.status = 'active';
    if (!row.admitted_at) patch.admitted_at = payment.at;
  } else if (row.status === 'lapsed') {
    patch.status = 'active';
  }
  return patch;
}

/** A renewal payment failed. Only an admitted member can lapse. */
export function onPaymentFailed(row: MembershipRow, at: string): MembershipPatch {
  if (row.status !== 'active') return {};
  return { status: 'lapsed', updated_at: at };
}

/** The Stripe subscription ended (resignation took effect, or Stripe gave up dunning). */
export function onSubscriptionEnded(row: MembershipRow, at: string): MembershipPatch {
  if (row.status === 'rejected' || row.status === 'cancelled' || row.status === 'revoked') return {};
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

/**
 * Is this Stripe event about a membership? Needed while membership shares the
 * platform account with donations: the metadata marker we set on the checkout
 * session and subscription is the only thing that tells them apart.
 */
export function isMembershipEvent(event: {
  type: string;
  data: { object: Record<string, unknown> };
}): boolean {
  const o = event.data.object as {
    metadata?: Record<string, string> | null;
    subscription_details?: { metadata?: Record<string, string> | null } | null;
  };
  return (
    membershipIdFromMetadata(o.metadata ?? null) !== null ||
    membershipIdFromMetadata(o.subscription_details?.metadata ?? null) !== null
  );
}

/**
 * Does this Stripe Checkout session prove a paid first fee for this membership?
 * Used when the member returns from checkout, independent of webhook delivery.
 */
export function checkoutSessionAdmits(
  session: {
    status?: string | null;
    payment_status?: string | null;
    mode?: string | null;
    metadata?: Record<string, string> | null;
  },
  membershipId: string,
): boolean {
  return (
    session.mode === 'subscription' &&
    session.status === 'complete' &&
    session.payment_status === 'paid' &&
    membershipIdFromMetadata(session.metadata) === membershipId
  );
}
