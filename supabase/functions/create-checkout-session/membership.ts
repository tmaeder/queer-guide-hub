// Membership mode of create-checkout-session: an annual CHF subscription on the
// account of Verein Querverbindung. The row is written here as 'pending'; the first
// paid fee admits (statutes Art. 4 Abs. 2), a waiver request waits for the board.
import { associationStripe } from "../_shared/association-stripe.ts";
import {
  canApply,
  isMembershipEnabled,
  MEMBERSHIP_METADATA_KIND,
  MEMBERSHIP_PRODUCT_NAME,
  MEMBERSHIP_PRODUCT_ID,
  MEMBERSHIP_STATEMENT_DESCRIPTOR,
  membershipFee,
  parseApplication,
} from "../_shared/association-membership.ts";
import { errorResponse, getServiceClient, jsonResponse, trustedOrigin } from "../_shared/supabase-client.ts";

export async function handleMembershipCheckout(req: Request, body: Record<string, unknown>): Promise<Response> {
  if (!isMembershipEnabled((k) => Deno.env.get(k))) {
    return errorResponse("Not found", 404, req);
  }

  const token = req.headers.get("Authorization")?.replace("Bearer ", "");
  if (!token) return errorResponse("Sign in to apply", 401, req);
  const db = getServiceClient();
  const { data: auth } = await db.auth.getUser(token);
  const user = auth?.user;
  if (!user?.email) return errorResponse("Sign in to apply", 401, req);

  const app = parseApplication(body);
  if (!app.ok) return errorResponse(app.error, 400, req);

  const [{ data: settings, error: settingsError }, { data: existing }] = await Promise.all([
    db.from("association_settings").select("*").eq("id", true).single(),
    db.from("association_memberships")
      .select("id, status, stripe_subscription_id, stripe_customer_id")
      .eq("user_id", user.id).maybeSingle(),
  ]);
  if (settingsError || !settings) throw new Error("association_settings missing");
  if (!canApply(existing)) return errorResponse("You already have a membership", 409, req);

  if (app.amount_cents != null && app.amount_cents < settings.fee_foerder_cents) {
    return errorResponse("Supporting membership starts at the minimum amount", 400, req);
  }
  const fee = membershipFee(app.kategorie, app.beitrag_modus, settings, app.amount_cents);

  // A linked organisation must exist and be visible; its own name is what the board sees.
  let organisationName = app.organisation_name;
  if (app.organization_id) {
    const { data: org } = await db.from("organizations").select("id, name")
      .eq("id", app.organization_id).eq("safety_gated", false).maybeSingle();
    if (!org) return errorResponse("Organisation not found", 400, req);
    organisationName = org.name;
  }
  // Every membership is paid; a zero fee here is a settings error, not a free membership.
  if (fee <= 0) throw new Error("association_settings: membership fee must be positive");
  const now = new Date().toISOString();
  const { data: row, error } = await db.from("association_memberships").upsert({
    user_id: user.id,
    kategorie: app.kategorie,
    beitrag_modus: app.beitrag_modus,
    jahresbeitrag_cents: fee,
    organisation_name: organisationName,
    organization_id: app.organization_id,
    consent_public_name: app.consent_public_name,
    status: "pending",
    admitted_at: null,
    approved_by: null,
    approved_at: null,
    decided_by: null,
    decided_at: null,
    revoked_at: null,
    refunded_at: null,
    decision_note: null,
    cancel_requested_at: null,
    ends_at: null,
    stripe_subscription_id: null,
    paid_through: null,
    applied_at: now,
    updated_at: now,
  }, { onConflict: "user_id" }).select("id").single();
  if (error || !row) throw new Error("Failed to record membership application");

  // Data minimisation: Stripe gets the email and an opaque id — no name, no category.
  const metadata = { kind: MEMBERSHIP_METADATA_KIND, membership_id: row.id };
  const origin = trustedOrigin(req);
  const stripe = associationStripe();
  await ensureMembershipProduct(stripe);
  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    // No payment_method_types: the account's Dashboard settings decide, so TWINT
    // appears wherever Stripe offers it for CHF subscriptions on this account.
    ...(existing?.stripe_customer_id
      ? { customer: existing.stripe_customer_id }
      : { customer_email: user.email }),
    line_items: [{
      price_data: {
        currency: "chf",
        product: MEMBERSHIP_PRODUCT_ID,
        unit_amount: fee,
        recurring: { interval: "year" },
      },
      quantity: 1,
    }],
    metadata,
    subscription_data: { metadata, description: MEMBERSHIP_PRODUCT_NAME },
    client_reference_id: row.id,
    // The return confirms the payment with Stripe directly (association-membership
    // action 'confirm'), so admission does not depend on webhook delivery.
    success_url: `${origin}/verein?status=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/verein?status=cancel`,
  });

  return jsonResponse({ url: session.url }, 200, req);
}

/**
 * The statement descriptor lives on the Product (Stripe uses it for subscription
 * payments). A fixed id makes this a one-time create; later calls only retrieve it.
 * "QUERVERBINDUNG BEITRAG": nothing on a bank or card statement may say "queer".
 */
async function ensureMembershipProduct(stripe: ReturnType<typeof associationStripe>): Promise<void> {
  try {
    const product = await stripe.products.retrieve(MEMBERSHIP_PRODUCT_ID);
    if (product.statement_descriptor !== MEMBERSHIP_STATEMENT_DESCRIPTOR || product.name !== MEMBERSHIP_PRODUCT_NAME) {
      await stripe.products.update(MEMBERSHIP_PRODUCT_ID, {
        name: MEMBERSHIP_PRODUCT_NAME,
        statement_descriptor: MEMBERSHIP_STATEMENT_DESCRIPTOR,
      });
    }
  } catch (err) {
    if ((err as { statusCode?: number }).statusCode !== 404) throw err;
    await stripe.products.create({
      id: MEMBERSHIP_PRODUCT_ID,
      name: MEMBERSHIP_PRODUCT_NAME,
      statement_descriptor: MEMBERSHIP_STATEMENT_DESCRIPTOR,
    });
  }
}
