import {
  loadEmailTemplate,
  recipientEmailLocale,
} from "../_shared/email-content.ts";
import { renderEmailTemplate } from "../_shared/email-render.ts";
// Send welcome email after a user verifies their account.
//
// Triggered by Supabase auth webhook on email confirmation, OR by an
// internal call after the profile row is created. Idempotent: checks
// profiles.welcome_email_sent_at before sending.
//
// Reuses the existing 'welcome' template in public.email_templates and
// the shared sendEmail() helper (Cloudflare backend).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.50.5";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.50.5";
import { sendEmail } from "../_shared/email.ts";
import { fromHeader, getEmailBranding, wrapHtml } from "../_shared/branding.ts";
import {
  getCorsHeaders,
  getServiceClient,
  hasInternalSecret,
  requireAdmin,
} from "../_shared/supabase-client.ts";
import { safeErrCode } from '../_shared/safe-error.ts'

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

interface RequestBody {
  user_id?: string;
  email?: string;
  display_name?: string;
  journey?: { runId: string; leaseId: string; stepId: string };
  /** Batch mode (job runtime): send to up to this many due users. */
  batch?: number;
}

type SendOutcome = { status: number; result: Record<string, unknown> };

/** Send one user's welcome email. Idempotent on profiles.welcome_email_sent_at. */
async function sendWelcome(
  supabase: SupabaseClient,
  userId: string,
  overrides: Pick<RequestBody, "email" | "display_name" | "journey"> = {},
): Promise<SendOutcome> {
  const { data: profile, error: profileErr } = await supabase
    .from("profiles")
    .select("user_id, email, display_name, welcome_email_sent_at")
    .eq("user_id", userId)
    .maybeSingle();

  if (profileErr) {
    console.error("profile lookup failed", profileErr);
    return { status: 500, result: { error: safeErrCode(profileErr, [], 'send-welcome-email') } };
  }
  if (!profile) return { status: 404, result: { error: "profile not found" } };
  if (profile.welcome_email_sent_at) return { status: 200, result: { status: "already_sent" } };

  const toEmail = overrides.email ?? profile.email;
  if (!toEmail) return { status: 400, result: { error: "no email on profile" } };

  // Load template from existing email_templates table
  let tpl;
  try {
    tpl = await loadEmailTemplate(
      supabase,
      "welcome",
      await recipientEmailLocale(supabase, profile.user_id),
    );
  } catch {
    return { status: 503, result: { error: "Active email content unavailable" } };
  }

  const vars = {
    display_name: overrides.display_name ?? profile.display_name ?? "there",
    site_url: Deno.env.get("SITE_URL") ?? "https://queer.guide",
  };

  try {
    const branding = await getEmailBranding();
    const rendered = renderEmailTemplate(tpl, {
      ...vars,
      site_name: branding.from_name,
    });
    await sendEmail({
      idempotencyKey: `welcome:${profile.user_id}`,
      templateKey: "welcome",
      recipientUserId: profile.user_id,
      journey: overrides.journey,
      from: fromHeader(branding),
      to: [toEmail],
      subject: rendered.subject,
      html: wrapHtml(rendered.html, branding),
      text: rendered.text,
    });
  } catch (e) {
    console.error("welcome email send failed", e);
    return { status: 500, result: { error: safeErrCode(e, [], 'send-welcome-email') } };
  }

  await supabase
    .from("profiles")
    .update({ welcome_email_sent_at: new Date().toISOString() })
    .eq("user_id", userId);

  return { status: 200, result: { status: "sent" } };
}

const handler = async (req: Request): Promise<Response> => {
  const cors = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }

  // Internal-only: pg_cron dispatch (X-Internal-Secret) or admin/service-role.
  if (!hasInternalSecret(req)) {
    const gate = await requireAdmin(req, getServiceClient());
    if (gate instanceof Response) return gate;
  }

  const supabase = createClient(SUPABASE_URL, SERVICE_KEY);

  let body: RequestBody;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON" }), {
      status: 400,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }

  const json = (status: number, payload: Record<string, unknown>) =>
    new Response(JSON.stringify(payload), {
      status,
      headers: { ...cors, "Content-Type": "application/json" },
    });

  if (body.user_id) {
    const one = await sendWelcome(supabase, body.user_id, body);
    return json(one.status, one.result);
  }

  // Batch mode for the job runtime: one call sends to every due user (the
  // selection welcome_email_dispatch used to loop over in SQL).
  if (body.batch !== undefined) {
    const limit = Math.max(1, Math.min(50, Math.trunc(Number(body.batch)) || 20));
    const { data: due, error: dueErr } = await supabase.rpc("welcome_email_due", {
      p_limit: limit,
    });
    if (dueErr) {
      console.error("welcome_email_due failed", dueErr);
      return json(500, { error: safeErrCode(dueErr, [], 'send-welcome-email') });
    }
    const counts = { sent: 0, already_sent: 0, failed: 0 };
    const failures: Array<{ user_id: string; status: number }> = [];
    for (const row of (due ?? []) as Array<{ user_id: string }>) {
      const r = await sendWelcome(supabase, row.user_id);
      if (r.status === 200 && r.result.status === "sent") counts.sent++;
      else if (r.status === 200) counts.already_sent++;
      else {
        counts.failed++;
        failures.push({ user_id: row.user_id, status: r.status });
      }
    }
    const examined = (due ?? []).length;
    // Only a batch where nothing went out and something failed is a failure.
    const status = examined > 0 && counts.failed === examined ? 500 : 200;
    return json(status, {
      success: status === 200,
      examined,
      changed: counts.sent,
      ...counts,
      failures: failures.slice(0, 10),
    });
  }

  return json(400, { error: "user_id or batch required" });
};

Deno.serve(handler);
