import { probeWebsite } from "./probe.ts";

type LinkKey = { entity_type: string; entity_id: string; field: string };
type LinkTarget = LinkKey & { url: string };

interface Env {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY: string;
  LINK_CHECKS_ENABLED?: string;
  LINK_SHORT_REDIRECT_APPLY?: string;
  LINK_QUEUE: { sendBatch(entries: { body: LinkKey }[]): Promise<unknown> };
}
interface Batch {
  messages: readonly {
    body: LinkKey;
    ack(): void;
    retry(): void;
  }[];
}

async function db(env: Env, path: string, body?: object): Promise<Response> {
  const response = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": "QueerGuideLinkChecker/1.0 (+https://queer.guide/about)",
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Link check database request returned HTTP ${response.status}`);
  return response;
}

export default {
  async scheduled(_event: unknown, env: Env) {
    if (env.LINK_CHECKS_ENABLED !== "true") return;
    const response = await db(env, "content_link_checks_due?select=entity_type,entity_id,field&order=last_checked_at.asc.nullsfirst,entity_id,field&limit=75");
    const candidates = await response.json() as LinkKey[];
    if (candidates.length) await env.LINK_QUEUE.sendBatch(candidates.map(body => ({ body })));
    console.info(JSON.stringify({ event: "content_links_queued", count: candidates.length }));
  },
  async queue(batch: Batch, env: Env) {
    for (const message of batch.messages) {
      if (env.LINK_CHECKS_ENABLED !== "true") {
        message.ack();
        continue;
      }
      let probed = false;
      try {
        const key = message.body;
        const query = new URLSearchParams({
          entity_type: `eq.${key.entity_type}`,
          entity_id: `eq.${key.entity_id}`,
          field: `eq.${key.field}`,
          limit: "1",
        });
        const response = await db(env, `content_link_checks_due?${query}`);
        const [target] = await response.json() as LinkTarget[];
        if (target) {
          probed = true;
          const result = await probeWebsite(target.url);
          const recorded = await db(env, "rpc/record_content_link_check", {
            p_entity_type: target.entity_type,
            p_entity_id: target.entity_id,
            p_field: target.field,
            p_input_url: target.url,
            p_link_status: result.status,
            p_final_url: result.final_url,
            p_suspicious: result.suspicious,
            p_apply_redirect: env.LINK_SHORT_REDIRECT_APPLY === "true",
          });
          await recorded.body?.cancel();
          console.info(JSON.stringify({ event: "content_link_checked", status: result.status, suspicious: result.suspicious }));
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
        message.ack();
      } catch {
        console.warn("Content link check database operation failed");
        if (probed) message.ack();
        else message.retry();
      }
    }
  },
};
