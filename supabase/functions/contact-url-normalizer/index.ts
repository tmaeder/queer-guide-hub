import {
  boundedInt,
  corsResponse,
  errorResponse,
  getServiceClient,
  jsonResponse,
  requireInternalOrAdmin,
} from "../_shared/supabase-client.ts";
import {
  cleanContactUrl,
  resolveContactUrl,
} from "../_shared/contact-url-resolution.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return corsResponse(req);
  const db = getServiceClient();
  const auth = await requireInternalOrAdmin(req, db);
  if (auth instanceof Response) return auth;
  try {
    const body = await req.json().catch(() => ({}));
    const seed = await db.rpc("seed_contact_url_jobs", { p_limit: 50 });
    if (seed.error) throw seed.error;
    const { data: jobs, error } = await db.rpc("claim_contact_url_jobs", {
      p_limit: boundedInt(body.batch_size, 100, 500),
    });
    if (error) throw error;
    let cursor = 0, completed = 0, deferred = 0, stale = 0;
    // Below pg_net's wait and the two-minute schedule, so runs neither lose
    // their answer nor overlap. Unstarted claims return after three minutes.
    const started = Date.now();
    const resolutions = new Map<string, Promise<string>>();
    const resolve = (url: string) => {
      if (!resolutions.has(url)) resolutions.set(url, resolveContactUrl(url));
      return resolutions.get(url)!;
    };
    await Promise.all(Array.from({ length: 20 }, async () => {
      while (cursor < (jobs?.length ?? 0) && Date.now() - started < 45000) {
        const job = jobs[cursor++];
        let website = job.website;
        const social = job.social && typeof job.social === "object" &&
            !Array.isArray(job.social)
          ? { ...job.social }
          : job.social;
        const failures: string[] = [];
        if (typeof website === "string" && website.trim()) {
          try {
            const original = website;
            website = cleanContactUrl(website);
            website = await resolve(original);
          } catch (e) {
            failures.push(String(e));
          }
        }
        if (social && typeof social === "object" && !Array.isArray(social)) {
          await Promise.all(
            Object.entries(social).map(async ([key, value]) => {
              if (typeof value !== "string" || !value.trim()) return;
              try {
                social[key] = cleanContactUrl(value);
                social[key] = await resolve(value);
              } catch (e) {
                failures.push(String(e));
              }
            }),
          );
        }
        const result = await db.rpc("finish_contact_url_job", {
          p_table: job.entity_table,
          p_id: job.entity_id,
          p_generation: job.generation,
          p_website: website,
          p_social: social,
          p_error: failures.length ? failures.join("; ") : null,
        });
        if (result.error) {
          const retry = await db.from("contact_url_jobs").update({
            next_attempt_at: new Date(Date.now() + 86400000).toISOString(),
            last_error: String(result.error.message).slice(0, 500),
          }).eq("entity_table", job.entity_table).eq("entity_id", job.entity_id)
            .eq("generation", job.generation);
          if (retry.error) console.error("contact URL retry:", retry.error);
          deferred++;
          continue;
        }
        if (!result.data) stale++;
        else if (failures.length) deferred++;
        else completed++;
      }
    }));
    return jsonResponse(
      { success: true, items: jobs?.length ?? 0, completed, deferred, stale },
      200,
      req,
    );
  } catch (error) {
    console.error("contact-url-normalizer:", error);
    return errorResponse("contact_url_normalization_failed", 500, req);
  }
});
