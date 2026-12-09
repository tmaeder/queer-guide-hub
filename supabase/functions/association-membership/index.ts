// Membership actions that need the Stripe account of Verein Querverbindung:
//   portal  -> Stripe customer portal link (invoices, payment method)
//   resign  -> Art. 5: one click; subscription ends with the fiscal year
//   decide  -> board (admin): confirm a fee waiver, reject a pending application, or
//              revoke an admission within the window (Art. 4 Abs. 3) — revoking
//              refunds every paid fee in full and ends the subscription at once.
// Closed (404) while ASSOCIATION_MEMBERSHIP_ENABLED is not "true".
import { associationStripe } from "../_shared/association-stripe.ts";
import {
  checkoutSessionAdmits,
  eventBelongsToRow,
  onPaymentSucceeded,
  fiscalYearEnd,
  isMembershipEnabled,
  type MembershipRow,
  onResignation,
} from "../_shared/association-membership.ts";
import {
  corsResponse,
  errorResponse,
  getServiceClient,
  getUserClient,
  jsonResponse,
  trustedOrigin,
} from "../_shared/supabase-client.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return corsResponse(req);
  if (req.method !== "POST") return errorResponse("Method not allowed", 405, req);
  if (!isMembershipEnabled((k) => Deno.env.get(k))) return errorResponse("Not found", 404, req);

  try {
    const token = req.headers.get("Authorization")?.replace("Bearer ", "");
    const db = getServiceClient();
    const { data: auth } = token ? await db.auth.getUser(token) : { data: null };
    const user = auth?.user;
    if (!user) return errorResponse("Sign in required", 401, req);

    const body = await req.json().catch(() => ({}));
    const action = body?.action;

    if (action === "decide") {
      // The RPC checks the board role and the revocation window from the caller's JWT.
      const { data: row, error } = await getUserClient(req).rpc("association_membership_decide", {
        p_id: body.id,
        p_decision: body.decision,
        p_note: typeof body.note === "string" ? body.note.slice(0, 1000) : null,
      });
      if (error) return errorResponse(error.message, error.code === "42501" ? 403 : 400, req);

      if (row?.status === "revoked" && row.stripe_subscription_id && !row.refunded_at) {
        try {
          await refundAndEnd(row.stripe_subscription_id);
        } catch (err) {
          console.error("association-membership refund failed:", err);
          // The revocation stands; repeating "revoke" retries only the refund.
          return errorResponse("Admission revoked, but the refund failed. Try again.", 502, req);
        }
        const { error: upd } = await db.from("association_memberships")
          .update({ refunded_at: new Date().toISOString(), updated_at: new Date().toISOString() })
          .eq("id", row.id);
        if (upd) throw new Error("Refunded, but failed to record it");
        return jsonResponse({ status: row.status, refunded: true }, 200, req);
      }
      return jsonResponse({ status: row?.status }, 200, req);
    }

    const { data: row } = await db.from("association_memberships")
      .select("id, status, admitted_at, paid_through, jahresbeitrag_cents, stripe_customer_id, stripe_subscription_id")
      .eq("user_id", user.id).maybeSingle();
    if (!row) return errorResponse("No membership", 404, req);

    if (action === "confirm") {
      // The member is back from Stripe checkout: ask Stripe whether that session is
      // paid and admit on it. Same rules as the webhook, so whichever arrives first wins.
      const sessionId = typeof body.session_id === "string" ? body.session_id : "";
      if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return errorResponse("Invalid session", 400, req);
      const session = await associationStripe().checkout.sessions.retrieve(sessionId, {
        expand: ["subscription"],
      });
      if (!checkoutSessionAdmits(session, row.id)) {
        return jsonResponse({ status: row.status, confirmed: false }, 200, req);
      }
      const sub = session.subscription && typeof session.subscription !== "string"
        ? session.subscription
        : null;
      const subscriptionId = sub?.id ?? (typeof session.subscription === "string" ? session.subscription : null);
      if (!eventBelongsToRow(row.stripe_subscription_id, subscriptionId)) {
        return jsonResponse({ status: row.status, confirmed: false }, 200, req);
      }
      const paidThrough = sub?.current_period_end
        ? new Date(sub.current_period_end * 1000).toISOString()
        : null;
      const patch = onPaymentSucceeded(row as MembershipRow, {
        at: new Date().toISOString(),
        paidThrough,
        customerId: typeof session.customer === "string" ? session.customer : session.customer?.id ?? null,
        subscriptionId,
      });
      const { data: updated, error } = await db.from("association_memberships").update(patch)
        .eq("id", row.id).select("status").single();
      if (error) throw new Error("Failed to record the confirmed payment");
      return jsonResponse({ status: updated.status, confirmed: true }, 200, req);
    }

    if (action === "portal") {
      if (!row.stripe_customer_id) return errorResponse("No payment account", 409, req);
      const portal = await associationStripe().billingPortal.sessions.create({
        customer: row.stripe_customer_id,
        return_url: `${trustedOrigin(req)}/settings/membership`,
      });
      return jsonResponse({ url: portal.url }, 200, req);
    }

    if (action === "resign") {
      const { data: settings } = await db.from("association_settings")
        .select("fiscal_year_end_month").eq("id", true).single();
      const endMonth = settings?.fiscal_year_end_month ?? 12;
      const now = new Date();
      const patch = onResignation(row as MembershipRow, now, endMonth);
      if (Object.keys(patch).length === 0) return errorResponse("Nothing to cancel", 409, req);

      if (row.stripe_subscription_id) {
        if (row.status === "pending") {
          // Not admitted yet (no fee paid): withdraw the application outright.
          await associationStripe().subscriptions.cancel(row.stripe_subscription_id);
        } else {
          await associationStripe().subscriptions.update(row.stripe_subscription_id, {
            cancel_at: Math.floor(fiscalYearEnd(now, endMonth).getTime() / 1000),
            proration_behavior: "none",
          });
        }
      }
      const { error } = await db.from("association_memberships").update(patch).eq("id", row.id);
      if (error) throw new Error("Failed to record resignation");
      return jsonResponse({ ends_at: patch.ends_at, status: patch.status ?? row.status }, 200, req);
    }

    return errorResponse("Unknown action", 400, req);
  } catch (err) {
    console.error("association-membership error:", err);
    return errorResponse("Internal server error", 500, req);
  }
});

/**
 * Art. 4 Abs. 3: paid fees are refunded in full. Idempotency keys per invoice make a
 * retry after a partial failure safe — Stripe returns the earlier refund instead of
 * refunding twice.
 */
async function refundAndEnd(subscriptionId: string): Promise<void> {
  const stripe = associationStripe();
  const invoices = await stripe.invoices.list({ subscription: subscriptionId, status: "paid", limit: 100 });
  for (const invoice of invoices.data) {
    if (invoice.amount_paid <= 0) continue;
    const charge = typeof invoice.charge === "string" ? invoice.charge : invoice.charge?.id;
    const paymentIntent = typeof invoice.payment_intent === "string"
      ? invoice.payment_intent
      : invoice.payment_intent?.id;
    if (!charge && !paymentIntent) throw new Error(`invoice ${invoice.id} has no payment to refund`);
    await stripe.refunds.create(
      charge ? { charge } : { payment_intent: paymentIntent! },
      { idempotencyKey: `qv-revoke-${invoice.id}` },
    );
  }
  const sub = await stripe.subscriptions.retrieve(subscriptionId);
  if (sub.status !== "canceled") {
    await stripe.subscriptions.cancel(subscriptionId, { prorate: false, invoice_now: false });
  }
}
