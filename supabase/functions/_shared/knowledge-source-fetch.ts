import { stripRawTextElements } from "./news-quality/code-residue.ts";
import { KNOWLEDGE_SOURCE_HOSTS as SOURCE_HOSTS } from "./knowledge-source-hosts.ts";
export function knowledgeSourceUrl(raw: string) {
  const url = new URL(raw);
  if (
    // Rejects URLs that carry credentials; no secret here. ggignore
    url.protocol !== "https:" || url.username || url.password || url.port || // ggignore
    !SOURCE_HOSTS.has(url.hostname)
  ) throw new Error(`Source host needs review: ${url.hostname}`);
  return url;
}
export async function fetchKnowledgeSource(
  raw: string,
  options: {
    section?: string;
    extract?: (
      url: string,
    ) => Promise<{ text: string; url: string; method?: string }>;
  } = {},
): Promise<{ text: string; url: string; hash: string; method: string }> {
  // Validate before entering the fallback: a refused URL must never reach it.
  knowledgeSourceUrl(raw);
  if (
    options.section !== undefined &&
    (typeof options.section !== "string" || !options.section.trim() ||
      options.section.length > 200)
  ) {
    throw new Error("Evidence section must contain 1–200 characters");
  }
  try {
    return await fetchDirectKnowledgeSource(raw, options.section);
  } catch (error) {
    // Redirect-boundary failures must not be retried through another transport.
    if (
      !options.extract ||
      (error instanceof Error && /Source host needs review/.test(error.message))
    ) throw error;
    const source = await options.extract(raw);
    knowledgeSourceUrl(source.url);
    const text = source.text.replace(/\s+/g, " ").trim();
    if (new TextEncoder().encode(text).byteLength > 500000) {
      throw new Error("Extracted source exceeds 500 KB limit", { cause: error });
    }
    if (
      text.length < 200 ||
      /access denied|just a moment|security check|attention required|verify you are human/i
        .test(text.slice(0, 500))
    ) {
      throw new Error("Source has insufficient readable evidence", { cause: error });
    }
    return evidence(
      selectEvidence(text, options.section),
      source.url,
      source.method ?? "Internal main-content extraction",
    );
  }
}
async function evidence(text: string, url: string, method: string) {
  const hash = [
    ...new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)),
    ),
  ].map((n) => n.toString(16).padStart(2, "0")).join("");
  return { text, url, hash, method };
}
function selectEvidence(text: string, section?: string) {
  let start = 0;
  if (section !== undefined) {
    const index = text.toLowerCase().indexOf(
      section.trim().replace(/\s+/g, " ").toLowerCase(),
    );
    if (index < 0) throw new Error("Reviewed evidence section was not found");
    start = Math.max(0, index - 1000);
  }
  return text.slice(start, start + 22000);
}
async function fetchDirectKnowledgeSource(raw: string, section?: string) {
  let url = knowledgeSourceUrl(raw);
  for (let hop = 0; hop < 4; hop++) {
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
      headers: {
        "User-Agent": "queer.guide editorial research (https://queer.guide)",
      },
    });
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (!location) throw new Error("Source redirect has no destination");
      url = knowledgeSourceUrl(new URL(location, url).href);
      continue;
    }
    if (
      !response.ok ||
      !/(text\/html|text\/plain|application\/xhtml)/i.test(
        response.headers.get("content-type") ?? "",
      )
    ) throw new Error("Source is unavailable or not readable text");
    const reader = response.body?.getReader();
    if (!reader) throw new Error("Empty source response");
    let bytes = 0;
    const chunks: Uint8Array[] = [];
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > 500000) {
        await reader.cancel();
        throw new Error("Source exceeds 500 KB limit");
      }
      chunks.push(value);
    }
    const buffer = new Uint8Array(bytes);
    let offset = 0;
    for (const chunk of chunks) {
      buffer.set(chunk, offset);
      offset += chunk.length;
    }
    const html = new TextDecoder().decode(buffer);
    const text = stripRawTextElements(html).replace(/<[^>]+>/g, " ").replace(
      /&nbsp;/g,
      " ",
    ).replace(/&amp;/g, "&")
      .replace(/\s+/g, " ").trim();
    if (
      text.length < 200 ||
      /<title[^>]*>[^<]*(access denied|just a moment|security check|attention required|verify you are human)/i
        .test(html)
    ) throw new Error("Source has insufficient readable evidence");
    return evidence(
      selectEvidence(text, section),
      url.href,
      "Direct publisher fetch",
    );
  }
  throw new Error("Too many source redirects");
}
