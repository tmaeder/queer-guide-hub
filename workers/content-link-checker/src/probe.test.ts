import assert from "node:assert/strict";
import { test } from "node:test";
import { probeWebsite, normalizeLink } from "./probe.ts";

const noPause = async () => {};
const missing = () => new Response(null, { status: 404 });
const html = (title: string) => new Response(`<title>${title}</title>`, { headers: { "Content-Type": "text/html" } });

test("trims tracking while retaining query identity", () => {
  assert.equal(normalizeLink("https://example.org/show?id=42&utm_medium=social&fbclid=x").href, "https://example.org/show?id=42");
});

test("robots exclusion stops before page request", async () => {
  let calls = 0;
  const result = await probeWebsite("https://example.org/private", async () => {
    calls++;
    return new Response("User-agent: *\nDisallow: /private");
  }, noPause);
  assert.equal(result.status, "blocked_robots");
  assert.equal(calls, 1);
});

test("403 and 429 end the probe", async () => {
  for (const status of [403, 429]) {
    let calls = 0;
    const result = await probeWebsite("https://example.org/listing", async (url) => {
      calls++;
      return String(url).endsWith("robots.txt") ? missing() : new Response(null, { status });
    }, noPause);
    assert.equal(result.status, "blocked_403_429");
    assert.equal(calls, 2);
  }
});

test("redirects check destination robots and flag unrelated gambling title", async () => {
  const calls: string[] = [];
  const result = await probeWebsite("https://organization.example/about", async (target) => {
    const url = String(target);
    calls.push(url);
    if (url.endsWith("robots.txt")) return missing();
    return url.endsWith("/about") ? new Response(null, { status: 301, headers: {
      location: "https://unrelated.example/play",
    } }) : html("Casino and slots");
  }, noPause);
  assert.equal(result.status, "redirected");
  assert.equal(result.suspicious, true);
  assert.equal(calls[2], "https://unrelated.example/robots.txt");
});

test("short links resolve once and never suggest unverified follow-on URL", async () => {
  const result = await probeWebsite("https://bit.ly/short", async (target) => {
    const url = String(target);
    if (url.endsWith("robots.txt")) return missing();
    return new Response(null, { status: 302, headers: {
      location: url.includes("bit.ly") ? "https://example.org/next" : "https://example.org/other",
    } });
  }, noPause);
  assert.equal(result.status, "redirected");
  assert.equal(result.final_url, null);
});

test("explicit DNS and certificate errors remain distinct", async () => {
  for (const [error, expected] of [["ENOTFOUND", "dns_dead"], ["bad certificate", "ssl_error"]]) {
    const result = await probeWebsite("https://example.org", async () => { throw new Error(error); }, noPause);
    assert.equal(result.status, expected);
  }
});
