// Stripe client for membership fees of Verein Querverbindung.
//
// Until the association has its own Stripe account, fees run through the existing
// platform account (STRIPE_SECRET_KEY). Once STRIPE_ASSOCIATION_SECRET_KEY is set,
// membership switches to the association account and the platform key is no longer
// used for it. The webhook routes by the membership metadata marker either way.
import Stripe from "https://esm.sh/stripe@17?target=deno";

let client: Stripe | null = null;

export function associationStripe(): Stripe {
  if (client) return client;
  const key = Deno.env.get("STRIPE_ASSOCIATION_SECRET_KEY") || Deno.env.get("STRIPE_SECRET_KEY");
  if (!key) throw new Error("No Stripe key configured for membership");
  client = new Stripe(key, { apiVersion: "2024-12-18.acacia" });
  return client;
}

export { Stripe };
