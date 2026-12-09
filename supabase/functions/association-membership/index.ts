// Association membership actions that need the association's Stripe account:
//   portal  -> Stripe customer portal link (invoices, payment method)
//   resign  -> Art. 5: one click; subscription ends with the fiscal year
//   decide  -> board (admin) approves or rejects; a rejection cancels the subscription
// Closed (404) while ASSOCIATION_MEMBERSHIP_ENABLED is not "true".
import { associationStripe } from "../_shared/association-stripe.ts";
import {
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
      // The RPC checks the board role from the caller's own JWT.
      const { data: row, error } = await getUserClient(req).rpc("association_membership_decide", {
        p_id: body.id,
        p_decision: body.decision,
        p_note: typeof body.note === "string" ? body.note.slice(0, 1000) : null,
        p_beitrag_modus: body.beitrag_modus ?? null,
      });
      if (error) return errorResponse(error.message, error.code === "42501" ? 403 : 400, req);
      if (row?.status === "rejected" && row.stripe_subscription_id) {
        // Refunds stay a manual board decision in the Stripe Dashboard.
        await associationStripe().subscriptions.cancel(row.stripe_subscription_id);
      }
      return jsonResponse({ status: row?.status }, 200, req);
    }

    const { data: row } = await db.from("association_memberships")
      .select("id, status, approved_at, paid_through, jahresbeitrag_cents, stripe_customer_id, stripe_subscription_id")
      .eq("user_id", user.id).maybeSingle();
    if (!row) return errorResponse("No membership", 404, req);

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
          // Not admitted yet: withdraw the application outright.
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
