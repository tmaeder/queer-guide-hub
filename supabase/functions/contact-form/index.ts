import {
  corsResponse,
  errorResponse,
  getServiceClient,
  jsonResponse,
} from "../_shared/supabase-client.ts";
import { checkIpRateLimit } from "../_shared/ip-rate-limit.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return corsResponse(req);
  if (req.method !== "POST") {
    return errorResponse("Method not allowed", 405, req);
  }

  try {
    const { name, email, category, message } = await req.json();

    if (!name || typeof name !== "string" || name.length < 2) {
      return errorResponse("Name is required", 400, req);
    }
    if (!email || typeof email !== "string" || !email.includes("@")) {
      return errorResponse("Valid email is required", 400, req);
    }
    if (!category || typeof category !== "string") {
      return errorResponse("Category is required", 400, req);
    }
    if (!message || typeof message !== "string" || message.length < 10) {
      return errorResponse("Message must be at least 10 characters", 400, req);
    }

    // Email addresses are caller-controlled; cap each client address too.
    if (!(await checkIpRateLimit(req, "contact-form", 5, 3600))) {
      return errorResponse(
        "Too many submissions. Please try again later.",
        429,
        req,
      );
    }

    const serviceClient = getServiceClient();

    // Rate limit: max 3 submissions per email per hour
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count } = await serviceClient
      .from("contact_submissions")
      .select("*", { count: "exact", head: true })
      .eq("email", email)
      .gte("created_at", oneHourAgo);

    if (count && count >= 3) {
      return errorResponse(
        "Too many submissions. Please try again later.",
        429,
        req,
      );
    }

    // Get user_id from auth header if present
    let userId: string | null = null;
    const authHeader = req.headers.get("Authorization");
    if (authHeader) {
      const token = authHeader.replace("Bearer ", "");
      const { data } = await serviceClient.auth.getUser(token);
      userId = data.user?.id ?? null;
    }

    // Insert submission
    const { error: insertError } = await serviceClient
      .from("contact_submissions")
      .insert({ name, email, category, message, user_id: userId });

    if (insertError) throw insertError;

    // Contact-center intake is triggered by the insert. A support email would
    // be imported again as a separate customer ticket.
    return jsonResponse({ success: true }, 200, req);
  } catch (err) {
    return errorResponse(
      err instanceof Error ? err.message : "Internal error",
      500,
      req,
    );
  }
});
