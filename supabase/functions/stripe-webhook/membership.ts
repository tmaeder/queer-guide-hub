// Association membership events (only ever from the association's Stripe account).
// The status rules live in _shared/association-membership.ts and are unit-tested;
// this file only finds the row and writes the patch.
import type Stripe from "https://esm.sh/stripe@17?target=deno";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.50.5";
import {
  eventBelongsToRow,
  invoicePaidThrough,
  type MembershipPatch,
  type MembershipRow,
  membershipIdFromMetadata,
  onPaymentFailed,
  onPaymentSucceeded,
  onSubscriptionEnded,
  stripeId,
} from "../_shared/association-membership.ts";

type Row = MembershipRow & { id: string; stripe_subscription_id: string | null };
const COLS = "id, status, approved_at, paid_through, jahresbeitrag_cents, stripe_subscription_id";

async function findRow(
  db: SupabaseClient,
  membershipId: string | null,
  subscriptionId: string | null,
): Promise<Row | null> {
  if (membershipId) {
    const { data } = await db.from("association_memberships").select(COLS).eq("id", membershipId).maybeSingle();
    if (data) return data as Row;
  }
  if (subscriptionId) {
    const { data } = await db.from("association_memberships").select(COLS)
      .eq("stripe_subscription_id", subscriptionId).maybeSingle();
    if (data) return data as Row;
  }
  return null;
}

async function apply(
  db: SupabaseClient,
  row: Row | null,
  subscriptionId: string | null,
  build: (row: Row) => MembershipPatch,
): Promise<void> {
  if (!row || !eventBelongsToRow(row.stripe_subscription_id, subscriptionId)) return;
  const patch = build(row);
  if (Object.keys(patch).length === 0) return;
  const { error } = await db.from("association_memberships").update(patch).eq("id", row.id);
  if (error) throw new Error("Failed to update membership: " + error.message);
}

function invoiceMembershipId(invoice: Stripe.Invoice): string | null {
  const details = (invoice as { subscription_details?: { metadata?: Record<string, string> } | null })
    .subscription_details;
  return membershipIdFromMetadata(details?.metadata ?? null);
}

export async function handleMembershipEvent(db: SupabaseClient, event: Stripe.Event): Promise<void> {
  const at = new Date(event.created * 1000).toISOString();

  switch (event.type) {
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded": {
      const session = event.data.object as Stripe.Checkout.Session;
      if (session.mode !== "subscription" || session.payment_status !== "paid") return;
      const subscriptionId = stripeId(session.subscription);
      const row = await findRow(db, membershipIdFromMetadata(session.metadata), subscriptionId);
      // Provisional one-year cover; invoice.paid refines it to the exact period end.
      const provisional = new Date(event.created * 1000);
      provisional.setUTCFullYear(provisional.getUTCFullYear() + 1);
      await apply(db, row, subscriptionId, (r) =>
        onPaymentSucceeded(r, {
          at,
          paidThrough: provisional.toISOString(),
          customerId: stripeId(session.customer),
          subscriptionId,
        }));
      return;
    }

    case "invoice.paid": {
      const invoice = event.data.object as Stripe.Invoice;
      const subscriptionId = stripeId(invoice.subscription);
      if (!subscriptionId) return;
      const row = await findRow(db, invoiceMembershipId(invoice), subscriptionId);
      await apply(db, row, subscriptionId, (r) =>
        onPaymentSucceeded(r, {
          at,
          paidThrough: invoicePaidThrough(invoice),
          customerId: stripeId(invoice.customer),
          subscriptionId,
        }));
      return;
    }

    case "invoice.payment_failed": {
      const invoice = event.data.object as Stripe.Invoice;
      const subscriptionId = stripeId(invoice.subscription);
      if (!subscriptionId) return;
      const row = await findRow(db, invoiceMembershipId(invoice), subscriptionId);
      await apply(db, row, subscriptionId, (r) => onPaymentFailed(r, at));
      return;
    }

    case "customer.subscription.deleted": {
      const subscription = event.data.object as Stripe.Subscription;
      const row = await findRow(db, membershipIdFromMetadata(subscription.metadata), subscription.id);
      await apply(db, row, subscription.id, (r) => onSubscriptionEnded(r, at));
      return;
    }

    default:
      console.log("Unhandled membership event type:", event.type);
  }
}
