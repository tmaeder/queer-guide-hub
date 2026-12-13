import { assertPublicHttpUrl } from "./ssrf-guard.ts";
import { isLoginWallUrl } from "./social.ts";

export function cleanContactUrl(raw: string): string {
  const url = assertPublicHttpUrl(
    /^https?:\/\//i.test(raw.trim()) ? raw.trim() : `https://${raw.trim()}`,
  );
  if (url.username || url.password) {
    throw new Error("URL credentials are not allowed");
  }
  for (const key of [...url.searchParams.keys()]) {
    if (
      /^(utm_.+|fbclid|gclid|dclid|msclkid|igshid|igsh|mc_cid|mc_eid)$/i.test(
        key,
      )
    ) url.searchParams.delete(key);
  }
  return url.href;
}

export interface ResolutionOptions {
  fetcher?: typeof fetch;
  resolveDns?: (host: string, type: "A" | "AAAA") => Promise<string[]>;
  timeoutMs?: number;
}

async function publicTarget(
  raw: string,
  resolveDns: NonNullable<ResolutionOptions["resolveDns"]>,
) {
  const url = assertPublicHttpUrl(raw);
  if (url.username || url.password) {
    throw new Error("URL credentials are not allowed");
  }
  if (!/^[\d.]+$/.test(url.hostname) && !url.hostname.startsWith("[")) {
    const records = await Promise.allSettled([
      resolveDns(url.hostname, "A"),
      resolveDns(url.hostname, "AAAA"),
    ]);
    const ips = records.flatMap((r) => r.status === "fulfilled" ? r.value : []);
    if (!ips.length) throw new Error("DNS lookup failed");
    for (const ip of ips) {
      assertPublicHttpUrl(`https://${ip.includes(":") ? `[${ip}]` : ip}/`);
    }
  }
  return url;
}

/** Bounded manual redirects; never persist login walls, failed probes or loops. */
export async function resolveContactUrl(
  raw: string,
  options: ResolutionOptions = {},
): Promise<string> {
  const fetcher = options.fetcher ?? fetch;
  const resolveDns = options.resolveDns ??
    ((host, type) => Deno.resolveDns(host, type));
  const signal = AbortSignal.timeout(options.timeoutMs ?? 8000);
  let current = cleanContactUrl(raw);
  const visited = new Set<string>();
  for (let hop = 0; hop <= 8; hop++) {
    if (visited.has(current)) throw new Error("Redirect loop");
    visited.add(current);
    const url = await publicTarget(current, resolveDns);
    if (signal.aborted) throw new Error("Resolution timed out");
    if (
      isLoginWallUrl(current) ||
      /\/(?:login|signin|consent|checkpoint|challenge)(?:[/.?]|$)/i.test(
        url.pathname,
      )
    ) {
      throw new Error("Login or consent redirect");
    }
    const response = await fetcher(current, {
      redirect: "manual",
      signal,
      headers: {
        "User-Agent": "QueerGuide-LinkChecker/1.0 (+https://queer.guide/about)",
        Range: "bytes=0-16383",
      },
    });
    let target = response.status >= 300 && response.status < 400
      ? response.headers.get("location")
      : null;
    if (response.status >= 300 && response.status < 400 && !target) {
      await response.body?.cancel();
      throw new Error("Redirect without target");
    }
    if (!target && !response.ok) {
      await response.body?.cancel();
      throw new Error(`HTTP ${response.status}`);
    }
    if (!target) {
      const refresh = response.headers.get("refresh");
      target =
        refresh?.match(/^\s*\d+(?:\.\d+)?\s*;\s*url\s*=\s*["']?([^"']+)/i)?.[1]
          ?.trim() ?? null;
      if (
        !target &&
        /text\/html/i.test(response.headers.get("content-type") ?? "")
      ) {
        const reader = response.body?.getReader();
        let html = "";
        if (reader) {
          try {
            const decoder = new TextDecoder();
            let bytes = 0;
            while (bytes < 16384) {
              const chunk = await reader.read();
              if (chunk.done) break;
              const part = chunk.value.subarray(0, 16384 - bytes);
              bytes += part.length;
              html += decoder.decode(part, { stream: true });
            }
          } finally {
            await reader.cancel();
          }
        }
        for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
          if (!/http-equiv\s*=\s*["']?refresh\b/i.test(tag)) continue;
          const content = tag.match(/content\s*=\s*(["'])(.*?)\1/i)?.[2];
          target =
            content?.match(/^\s*\d+(?:\.\d+)?\s*;\s*url\s*=\s*(.+)/i)?.[1]
              ?.replace(/^["']|["']$/g, "").replace(/&amp;/gi, "&") ?? null;
          if (target) break;
        }
        const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
        if (
          /just a moment|access denied|checking your browser|domain (?:for sale|expired)|sign in|log in/i
            .test(title)
        ) throw new Error("Interstitial page");
      }
    }
    if (!response.bodyUsed) await response.body?.cancel();
    if (!target) return cleanContactUrl(current);
    current = cleanContactUrl(new URL(target, current).href);
  }
  throw new Error("Too many redirects");
}
