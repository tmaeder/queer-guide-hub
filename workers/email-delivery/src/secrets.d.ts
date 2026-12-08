// Secrets are supplied using wrangler secret put; these are not resource bindings.
interface Env {
  EMAIL_GATEWAY_SECRET: string;
  EMAIL_EVENTS_SECRET: string;
  /** Neutral second sending domain for discreet notifications. Unset until onboarded. */
  DISCREET_SENDER_DOMAIN?: string;
}
