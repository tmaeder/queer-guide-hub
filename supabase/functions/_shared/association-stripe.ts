// Stripe client for the association's own account. Membership fees must land in
// the Verein's account, not the platform's donation account, so it has its own
// key. Until that account exists STRIPE_ASSOCIATION_SECRET_KEY is unset and the
// feature flag (ASSOCIATION_MEMBERSHIP_ENABLED) keeps every membership path closed.
import Stripe from "https://esm.sh/stripe@17?target=deno";

let client: Stripe | null = null;

export function associationStripe(): Stripe {
  if (client) return client;
  const key = Deno.env.get("STRIPE_ASSOCIATION_SECRET_KEY");
  if (!key) throw new Error("STRIPE_ASSOCIATION_SECRET_KEY is not configured");
  client = new Stripe(key, { apiVersion: "2024-12-18.acacia" });
  return client;
}

export { Stripe };
