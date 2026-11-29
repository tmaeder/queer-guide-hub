import { KNOWLEDGE_SOURCE_HOSTS } from "./knowledge-source-hosts.ts";
import { knowledgeSourceUrl } from "./knowledge-source-fetch.ts";

// This path uses the existing authenticated internal extractor, never a paid
// scraping provider. The worker enforces this host boundary before every hop.
export async function extractKnowledgeSource(
  raw: string,
  getEnv: (name: string) => string | undefined,
): Promise<{ text: string; url: string; method: string }> {
  const source = knowledgeSourceUrl(raw);
  const base = getEnv("EXTRACT_WORKER_URL");
  const secret = getEnv("EXTRACT_WORKER_SECRET") ??
    getEnv("INTERNAL_INVOKE_SECRET");
  if (!base || !secret) {
    throw new Error("Internal source extraction is not configured");
  }
  const worker = new URL(base);
  if (
    worker.protocol !== "https:" || worker.username || worker.password ||
    worker.port ||
    worker.hostname !== "extract.queer.guide"
  ) throw new Error("Invalid internal source extractor");
  for (const render of [false, true]) {
    const response = await fetch(new URL("/extract", worker), {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(render ? 25000 : 20000),
      headers: {
        "Content-Type": "application/json",
        "X-Internal-Secret": secret,
      },
      body: JSON.stringify({
        url: source.href,
        render,
        crawl: false,
        allowedHosts: [...KNOWLEDGE_SOURCE_HOSTS],
      }),
    });
    if (!response.ok) {
      await response.body?.cancel();
      if (!render && response.status === 502) continue;
      throw new Error(
        `Internal source extraction failed (HTTP ${response.status})`,
      );
    }
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Empty extracted source");
    const decoder = new TextDecoder();
    let bytes = 0, body = "";
    try {
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        bytes += part.value.byteLength;
        if (bytes > 500000) {
          throw new Error("Extracted source exceeds 500 KB limit");
        }
        body += decoder.decode(part.value, { stream: true });
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }
    const data = JSON.parse(body + decoder.decode());
    if (
      data.url !== source.href ||
      data.method !== (render ? "render" : "fetch") ||
      typeof data.finalUrl !== "string" ||
      typeof data.markdown !== "string"
    ) throw new Error("Invalid extracted source receipt");
    return {
      text: data.markdown,
      url: knowledgeSourceUrl(data.finalUrl).href,
      method: render
        ? "Internal rendered main-content extraction"
        : "Internal main-content extraction",
    };
  }
  throw new Error("Source extraction unavailable");
}
