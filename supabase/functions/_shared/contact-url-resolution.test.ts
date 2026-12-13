import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  cleanContactUrl,
  resolveContactUrl,
} from "./contact-url-resolution.ts";

const dns = () => Promise.resolve(["93.184.216.34"]);
function mockFetch(routes: Record<string, Response>): typeof fetch {
  return ((url: string | URL | Request, init?: RequestInit) => {
    assertEquals(init?.redirect, "manual");
    const response = routes[String(url)];
    if (!response) throw new Error(`Unexpected fetch: ${url}`);
    return Promise.resolve(response.clone());
  }) as typeof fetch;
}

Deno.test("contact URL cleaning preserves profile IDs, query data and fragments", () => {
  assertEquals(
    cleanContactUrl(
      " Facebook.com/profile.php?id=123&utm_source=foo&fbclid=abc#details ",
    ),
    "https://facebook.com/profile.php?id=123#details",
  );
  assertEquals(
    cleanContactUrl("https://example.org/?event=123&lang=de"),
    "https://example.org/?event=123&lang=de",
  );
});

Deno.test("contact resolver follows shortener chain and relative redirects", async () => {
  const fetcher = mockFetch({
    "https://bit.ly/demo": new Response(null, {
      status: 301,
      headers: { location: "https://example.org/go" },
    }),
    "https://example.org/go": new Response(null, {
      status: 302,
      headers: { location: "/official?utm_source=short" },
    }),
    "https://example.org/official": new Response("ok"),
  });
  assertEquals(
    await resolveContactUrl("bit.ly/demo", { fetcher, resolveDns: dns }),
    "https://example.org/official",
  );
});

Deno.test("contact resolver follows meta refresh and keeps Facebook ID", async () => {
  const fetcher = mockFetch({
    "https://example.org/go": new Response(
      '<meta content="0; URL=https://facebook.com/profile.php?id=123&amp;utm_source=x" http-equiv="refresh">',
      { headers: { "content-type": "text/html" } },
    ),
    "https://facebook.com/profile.php?id=123": new Response("profile"),
  });
  assertEquals(
    await resolveContactUrl("example.org/go", { fetcher, resolveDns: dns }),
    "https://facebook.com/profile.php?id=123",
  );
});

Deno.test("contact resolver refuses private redirect before fetching target", async () => {
  await assertRejects(() =>
    resolveContactUrl("https://example.org/", {
      resolveDns: dns,
      fetcher: mockFetch({
        "https://example.org/": new Response(null, {
          status: 302,
          headers: { location: "http://169.254.169.254/" },
        }),
      }),
    })
  );
  await assertRejects(() =>
    resolveContactUrl("https://example.org/", {
      resolveDns: () => Promise.resolve(["127.0.0.1"]),
      fetcher: mockFetch({}),
    })
  );
});

Deno.test("contact resolver refuses loops, unavailable targets and login walls", async () => {
  for (
    const response of [
      new Response(null, {
        status: 302,
        headers: { location: "https://example.org/" },
      }),
      new Response(null, { status: 403 }),
      new Response(null, {
        status: 302,
        headers: {
          location: "https://instagram.com/accounts/login/?next=/demo",
        },
      }),
      new Response("<title>Domain for sale</title>", {
        headers: { "content-type": "text/html" },
      }),
    ]
  ) {
    await assertRejects(() =>
      resolveContactUrl("https://example.org/", {
        resolveDns: dns,
        fetcher: mockFetch({ "https://example.org/": response }),
      })
    );
  }
});
