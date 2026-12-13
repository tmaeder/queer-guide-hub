import { assertPublicHttpUrl } from "./ssrf-guard.ts";
import { detectPlatform, isLoginWallUrl, unwrapLoginWall } from "./social.ts";

function contactTargetUrl(raw: string): URL {
  const normalized = /^https?:\/\//i.test(raw.trim())
    ? raw.trim()
    : `https://${raw.trim()}`;
  let url = assertPublicHttpUrl(unwrapLoginWall(normalized) ?? normalized);
  for (let hop = 0; hop < 5; hop++) {
    const host = url.hostname.toLowerCase();
    const targetKey = /(^|\.)awin1\.com$/.test(host)
      ? "ued"
      : /(^|\.)linksynergy\.com$/.test(host)
      ? "murl"
      : /(^|\.)(anrdoezrs|dpbolvw|jdoqocy|kqzyfj|tkqlhce)\.net$/.test(host)
      ? "url"
      : /(^|\.)(redirectingat\.com|tradedoubler\.com)$/.test(host)
      ? "url"
      : /(^|\.)viglink\.com$/.test(host)
      ? "u"
      : host === "prf.hn"
      ? "destination"
      : /^(?:l|lm)\.facebook\.com$/.test(host) && url.pathname === "/l.php"
      ? "u"
      : /^(?:www\.)?google\.com$/.test(host) && url.pathname === "/url"
      ? (url.searchParams.has("url") ? "url" : "q")
      : null;
    if (!targetKey) break;
    let target = url.searchParams.get(targetKey);
    if (!target) break;
    for (
      let decode = 0;
      decode < 2 && !/^https?:\/\//i.test(target);
      decode++
    ) {
      try {
        target = decodeURIComponent(target);
      } catch {
        break;
      }
    }
    if (!/^https?:\/\//i.test(target)) break;
    url = assertPublicHttpUrl(target);
  }
  if (url.username || url.password) {
    throw new Error("URL credentials are not allowed");
  }
  return url;
}

export function cleanContactUrl(raw: string): string {
  const url = contactTargetUrl(raw);
  for (const key of [...url.searchParams.keys()]) {
    if (
      /^(utm_.+|mtm_.+|pk_(campaign|kwd|source|medium|content)|hsa_.+|fbclid|gclid|dclid|msclkid|gbraid|wbraid|igshid|igsh|mc_cid|mc_eid|_ga|_gl|srsltid|mkt_tok|vero_id|aff|affid|aff_id|affiliate|affiliate_id|affiliateid|aff_sub\d*|ref|ref_|refid|ref_id|referrer|referral|referral_code|refcode|partner|partner_id|partnerid|clickid|click_id|clickref|click_ref|irclickid|irgwc|ranmid|ranear|raneaid|ransiteid|zanpid|awc|subid|sub_id|tracking|tracking_id)$/i
        .test(
          key,
        ) ||
      /(^|\.)amazon\.[a-z.]+$/i.test(url.hostname) &&
        /^(tag|linkcode|camp|creative|creativeasin|ascsubtag|pf_rd_.+|pd_rd_.+)$/i
          .test(key) ||
      /(^|\.)(youtube\.com|youtu\.be|spotify\.com)$/i.test(url.hostname) &&
        /^(si|feature)$/i.test(key) ||
      /(^|\.)facebook\.com$/i.test(url.hostname) &&
        /^(mibextid|fb_source|fb_action_ids|fb_action_types)$/i.test(key) ||
      /(^|\.)(twitter|x)\.com$/i.test(url.hostname) && /^(s|t)$/i.test(key) ||
      /(^|\.)linkedin\.com$/i.test(url.hostname) &&
        /^(trk|trkinfo|lipi|li_fat_id|original_referer)$/i.test(key) ||
      /(^|\.)tiktok\.com$/i.test(url.hostname) && /^(_r|_t)$/i.test(key) ||
      /(^|\.)threads\.(net|com)$/i.test(url.hostname) && /^xmt$/i.test(key) ||
      /(^|\.)booking\.com$/i.test(url.hostname) &&
        /^(aid|label|sid)$/i.test(key) ||
      /(^|\.)agoda\.com$/i.test(url.hostname) &&
        /^(cid|tag|site_id|ckuid)$/i.test(key)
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

/** Resolve bounded redirects without persisting login walls or dead destinations. */
export async function resolveContactUrl(
  raw: string,
  options: ResolutionOptions = {},
): Promise<string> {
  const fetcher = options.fetcher ?? fetch;
  const resolveDns = options.resolveDns ??
    ((host, type) => Deno.resolveDns(host, type));
  const signal = AbortSignal.timeout(options.timeoutMs ?? 8000);
  let current = contactTargetUrl(raw).href;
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
      // Auth/bot walls establish a reachable destination, not a dead short link.
      if ([401, 403, 405, 429, 999].includes(response.status)) {
        return cleanContactUrl(current);
      }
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
    const redirected = new URL(target, current).href;
    if (isLoginWallUrl(redirected)) {
      const platform = detectPlatform(current);
      if (platform === "instagram" || platform === "facebook") {
        return cleanContactUrl(current);
      }
      const guarded = unwrapLoginWall(redirected);
      if (guarded) return cleanContactUrl(guarded);
      throw new Error("Login redirect without a public profile");
    }
    const next = contactTargetUrl(redirected).href;
    if (next === current && response.ok) return cleanContactUrl(current);
    current = next;
  }
  throw new Error("Too many redirects");
}
