import {
  corsResponse,
  getServiceClient,
  jsonResponse,
} from "../_shared/supabase-client.ts";
import { chatCompletion } from "../_shared/openai-client.ts";
import {
  ASSISTANCE_PROMPT,
  assistanceModes,
  contentPath,
  languages,
  parseAssistance,
} from "./policy.ts";
type Database = ReturnType<typeof getServiceClient>;
interface Dependencies {
  db: Database;
  complete?: typeof chatCompletion;
}
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export async function handleContactAssistance(
  req: Request,
  dependencies?: Dependencies,
): Promise<Response> {
  if (req.method === "OPTIONS") return corsResponse(req);
  const respond = (body: unknown, status = 200) => {
    const r = jsonResponse(body, status, req);
    r.headers.set("Cache-Control", "no-store");
    return r;
  };
  if (req.method !== "POST") return respond({ error: "POST required" }, 405);
  const token = /^Bearer (.+)$/i.exec(req.headers.get("Authorization") ?? "")
    ?.[1];
  if (!token) return respond({ error: "Unauthorized" }, 401);
  try {
    const db = dependencies?.db ?? getServiceClient();
    const { data: auth, error } = await db.auth.getUser(token);
    if (error || !auth.user) return respond({ error: "Unauthorized" }, 401);
    const roles = await db.from("user_roles").select("role").eq(
      "user_id",
      auth.user.id,
    ).eq("role", "admin").limit(1);
    if (roles.error || !roles.data?.length) {
      return respond({ error: "Administrator access required" }, 403);
    }
    const reader = req.body?.getReader();
    if (!reader) return respond({ error: "Invalid assistance request" }, 400);
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 32_000) {
        await reader.cancel();
        return respond({ error: "Request too large" }, 413);
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    const raw = new TextDecoder().decode(bytes);
    let input;
    try {
      input = JSON.parse(raw);
    } catch {
      return respond({ error: "Invalid assistance request" }, 400);
    }
    if (
      !input || Array.isArray(input) || Object.keys(input).some((k) =>
        !["ticket_id", "mode", "text", "language"].includes(k)
      ) || typeof input.ticket_id !== "string" || !uuid.test(input.ticket_id) ||
      !assistanceModes.includes(input.mode) ||
      !languages.includes(input.language ?? "same") ||
      typeof input.text !== "string" || input.text.length > 5000 ||
      input.text.includes("\0") ||
      (input.mode !== "draft" && !input.text.trim())
    ) {
      return respond({ error: "Invalid assistance request" }, 400);
    }
    const context = await db.rpc("contact_center_context", {
      p_ticket: input.ticket_id,
      p_actor: auth.user.id,
    });
    if (context.error || !context.data?.ticket) {
      return respond({
        error: "Ticket context unavailable. Your draft was kept.",
      }, 404);
    }
    const budget = await db.rpc("llm_budget_consume", {
      p_caller: "contact-center-assist",
      p_n: 1,
    });
    if (
      budget.error || budget.data?.allowed !== true ||
      typeof budget.data?.cap !== "number"
    ) {
      return respond({
        error: "AI allocation unavailable or exhausted. Your draft was kept.",
      }, 429);
    }
    const records = (context.data.content ?? []).slice(0, 10).map((
      item: {
        entity_type: string;
        slug: string;
        title: string;
        description: string;
      },
    ) => ({
      title: item.title,
      description: item.description,
      url: contentPath(item) ? `https://queer.guide${contentPath(item)}` : null,
    })).filter((r: { url: string | null }) =>
      r.url
    );
    const answer = await (dependencies?.complete ?? chatCompletion)(db, {
      callerFn: "contact-center-assist",
      contextKey: input.ticket_id,
      max_tokens: 1600,
      temperature: 0.2,
      response_format: { type: "json_object" },
      waitMs: 0,
      deadlineAt: Date.now() + 25_000,
      messages: [{ role: "system", content: ASSISTANCE_PROMPT }, {
        role: "user",
        content: JSON.stringify({
          mode: input.mode,
          language: input.language ?? "same",
          operator_draft: input.text,
          ticket: {
            subject: context.data.ticket.subject,
            body: String(context.data.ticket.body ?? "").slice(0, 16000),
            truncated: String(context.data.ticket.body ?? "").length > 16000,
          },
          sent_replies: (context.data.replies ?? []).slice(0, 5),
          public_records: records,
        }),
      }],
    });
    return respond({
      ...parseAssistance(
        answer.content,
        records.map((r: { url: string }) => r.url),
      ),
      model: answer.model,
    });
  } catch (error) {
    return respond({
      error: error instanceof SyntaxError
        ? "Invalid assistance response. Your draft was kept."
        : error instanceof Error && /AI (returned|included)/.test(error.message)
        ? error.message
        : "AI suggestion unavailable. Your draft was kept.",
    }, 503);
  }
}
