import robotsParser from "robots-parser";
import { assertPublicHttpUrl } from "../../../supabase/functions/_shared/ssrf-guard.ts";

export type LinkStatus =
  | "ok" | "redirected" | "gone_404" | "dns_dead" | "ssl_error"
  | "blocked_403_429" | "blocked_access" | "blocked_robots" | "timeout" | "unknown" | "unsafe";

type Result = { status: LinkStatus; final_url: string | null; suspicious: boolean };

const agent = "QueerGuideLinkChecker";
const shortHosts = new Set(["bit.ly", "tinyurl.com", "t.co"]);
const headers = { "User-Agent": `${agent}/1.0 (+https://queer.guide/about)` };

export function normalizeLink(raw: string): URL {
  const url = assertPublicHttpUrl(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  if (url.username || url.password || url.port || !url.hostname.includes('.')) throw new Error("Unsupported URL");
  const query = url.search.slice(1);
  const clean = query.split("&").filter(param => !/^(fbclid$|gclid$|utm_|_branch_|dice_)/i.test(param.split("=", 1)[0])).join("&");
  if (query !== clean) url.search = clean;
  url.hash = "";
  return url;
}

function classifyStatus(status: number): LinkStatus {
  if (status === 403 || status === 429) return "blocked_403_429";
  if (status === 401) return "blocked_access";
  if (status === 404 || status === 410) return "gone_404";
  if (status === 525 || status === 526) return "ssl_error";
  if (status >= 200 && status < 300) return "ok";
  if (status >= 300 && status < 400) return "redirected";
  return "unknown";
}

async function readPrefix(response: Response, limit: number): Promise<{text: string; truncated: boolean}> {
  const reader = response.body?.getReader();
  if (!reader) return { text: "", truncated: false };
  const decoder = new TextDecoder();
  let remaining = limit;
  let text = "";
  try {
    while (remaining > 0) {
      const { value, done } = await reader.read();
      if (done) break;
      text += decoder.decode(value.subarray(0, remaining), { stream: true });
      remaining -= value.byteLength;
    }
    return { text: text + decoder.decode(), truncated: remaining <= 0 };
  } finally {
    await reader.cancel();
  }
}

function relatedHosts(a: string, b: string): boolean {
  return a === b || a.endsWith(`.${b}`) || b.endsWith(`.${a}`);
}

export async function probeWebsite(raw: string, doFetch: typeof fetch = fetch, pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))): Promise<Result> {
  let url: URL;
  try {
    url = normalizeLink(raw.trim());
  } catch {
    return { status: "unsafe", final_url: null, suspicious: false };
  }
  const initialHost = url.hostname;
  const signal = AbortSignal.timeout(25_000);
  const robots = new Map<string, ReturnType<typeof robotsParser> | null>();
  let requests = 0;
  const get = async (target: URL, delay = 1000) => {
    if (requests++ > 0) await pause(delay);
    return doFetch(target, { redirect: "manual", headers, signal });
  };
  let suspicious = false;
  const result = (status: LinkStatus): Result => ({ status, final_url: url.href, suspicious });
  const redirectLimit = shortHosts.has(initialHost) ? 1 : 3;

  try {
    for (let redirects = 0; redirects <= redirectLimit; redirects++) {
      if (!robots.has(url.origin)) {
        const robotsUrl = new URL("/robots.txt", url);
        const response = await get(robotsUrl);
        const status = classifyStatus(response.status);
        if (response.ok) {
          const { text, truncated } = await readPrefix(response, 512 * 1024);
          if (truncated) return result("blocked_robots");
          robots.set(url.origin, robotsParser(robotsUrl.href, text));
        } else {
          await response.body?.cancel();
          if (status === "blocked_403_429" || status === "blocked_access" || status === "ssl_error") return result(status);
          if (status !== "gone_404") return result("blocked_robots");
          robots.set(url.origin, null);
        }
      }
      const rules = robots.get(url.origin);
      if (rules?.isAllowed(url.href, agent) === false) return result("blocked_robots");
      const delay = Math.max(1000, (rules?.getCrawlDelay(agent) ?? 0) * 1000);
      if (delay > 10_000) return result("blocked_robots");

      const response = await get(url, delay);
      const status = classifyStatus(response.status);
      if (response.headers.get("cf-mitigated") === "challenge") {
        await response.body?.cancel();
        return result("blocked_access");
      }
      if (status === "redirected" && response.headers.has("location")) {
        await response.body?.cancel();
        if (redirects === redirectLimit) return { status: "redirected", final_url: null, suspicious };
        let next: URL;
        try {
          next = normalizeLink(new URL(response.headers.get("location")!, url).href);
        } catch {
          return result("unsafe");
        }
        if (/(?:^|\/)(?:log-?in|sign-?in)(?:\/|$)/i.test(next.pathname)) return result("blocked_access");
        suspicious ||= !shortHosts.has(initialHost) && !relatedHosts(initialHost, next.hostname);
        url = next;
        continue;
      }
      if (status === "ok" && response.headers.get("content-type")?.includes("text/html")) {
        const { text: html } = await readPrefix(response, 32 * 1024);
        const title = html.match(/<title\b[^>]*>([^<]*)<\/title>/i)?.[1] ?? "";
        const keywords = html.match(/<meta\b[^>]*name=["']keywords["'][^>]*content=["']([^"']*)/i)?.[1] ?? "";
        suspicious ||= /\b(casino|slots|sports betting)\b/i.test(`${title} ${keywords}`);
      } else {
        await response.body?.cancel();
      }
      return result(status === "ok" && redirects > 0 ? "redirected" : status);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (/ENOTFOUND|NXDOMAIN/i.test(message)) return result("dns_dead");
    if (/certificate|ERR_TLS|ERR_SSL/i.test(message)) return result("ssl_error");
    return result("timeout");
  }
  return result("unknown");
}
