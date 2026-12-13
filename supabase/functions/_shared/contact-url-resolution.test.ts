import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.168.0/testing/asserts.ts";
import {
  cleanContactUrl,
  resolveContactUrl,
} from "./contact-url-resolution.ts";

const dns = () => Promise.resolve(["93.184.216.34"]);

Deno.test("platform tracking and booking affiliates are removed while destination IDs stay", () => {
  for (
    const [input, expected] of [
      [
        "https://facebook.com/profile.php?id=123&mibextid=share",
        "https://facebook.com/profile.php?id=123",
      ],
      [
        "https://x.com/brand/status/123?s=46&t=tracking",
        "https://x.com/brand/status/123",
      ],
      [
        "https://linkedin.com/company/brand?trk=share&lipi=tracking",
        "https://linkedin.com/company/brand",
      ],
      [
        "https://tiktok.com/@brand/video/123?_r=1&_t=tracking",
        "https://tiktok.com/@brand/video/123",
      ],
      ["https://threads.com/@brand?xmt=tracking", "https://threads.com/@brand"],
      [
        "https://booking.com/hotel/brand.html?aid=123&label=partner&sid=session&checkin=2026-12-13&checkout=2026-12-20",
        "https://booking.com/hotel/brand.html?checkin=2026-12-13&checkout=2026-12-20",
      ],
      [
        "https://agoda.com/hotel.html?cid=123&tag=partner&adults=2",
        "https://agoda.com/hotel.html?adults=2",
      ],
    ]
  ) assertEquals(cleanContactUrl(input), expected);
});

Deno.test("contact cleaner unwraps affiliate destinations and strips commission parameters", () => {
  const target =
    "https://example.org/event?id=123&ref=partner&aff_id=456&utm_medium=affiliate#tickets";
  assertEquals(
    cleanContactUrl(
      `https://www.awin1.com/cread.php?awinmid=1&awinaffid=2&ued=${
        encodeURIComponent(target)
      }`,
    ),
    "https://example.org/event?id=123#tickets",
  );
  assertEquals(
    cleanContactUrl(
      "https://www.amazon.de/dp/B123?tag=commission-21&linkCode=abc&ascsubtag=test&psc=1",
    ),
    "https://www.amazon.de/dp/B123?psc=1",
  );
  assertEquals(
    cleanContactUrl(
      "https://youtube.com/watch?v=abc&si=tracking&feature=share",
    ),
    "https://youtube.com/watch?v=abc",
  );
  assertEquals(
    cleanContactUrl(
      "https://example.org/?tag=festival&id=123&referral_code=abc",
    ),
    "https://example.org/?tag=festival&id=123",
  );
});

Deno.test("affiliate wrappers cannot unwrap private or non-HTTP destinations", () => {
  let blocked = false;
  try {
    cleanContactUrl(
      "https://www.awin1.com/cread.php?ued=http%3A%2F%2F127.0.0.1%2F",
    );
  } catch {
    blocked = true;
  }
  assertEquals(blocked, true);
  assertEquals(
    cleanContactUrl("https://example.org/?url=https%3A%2F%2Fother.org%2F"),
    "https://example.org/?url=https%3A%2F%2Fother.org%2F",
  );
});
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
    "https://example.org/official?utm_source=short": new Response("ok"),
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
    "https://facebook.com/profile.php?id=123&utm_source=x": new Response(
      "profile",
    ),
  });
  assertEquals(
    await resolveContactUrl("example.org/go", { fetcher, resolveDns: dns }),
    "https://facebook.com/profile.php?id=123",
  );
});

Deno.test("tracking is removed after redirects finish, preventing synthetic loops", async () => {
  const fetcher = mockFetch({
    "https://example.org/page": new Response(null, {
      status: 302,
      headers: { location: "/page?utm_source=redirect" },
    }),
    "https://example.org/page?utm_source=redirect": new Response("ok"),
  });
  assertEquals(
    await resolveContactUrl("https://example.org/page", {
      fetcher,
      resolveDns: dns,
    }),
    "https://example.org/page",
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
      new Response(null, { status: 404 }),
      new Response(null, {
        status: 302,
        headers: {
          location:
            "https://instagram.com/accounts/login/?next=https://evil.example/",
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

Deno.test("short links retain public social profiles when platforms redirect to login", async () => {
  const fetcher = mockFetch({
    "https://bit.ly/social": new Response(null, {
      status: 302,
      headers: { location: "https://www.instagram.com/demo/?utm_source=short" },
    }),
    "https://www.instagram.com/demo/?utm_source=short": new Response(null, {
      status: 302,
      headers: {
        location: "https://www.instagram.com/accounts/login/?next=%2Fdemo%2F",
      },
    }),
  });
  assertEquals(
    await resolveContactUrl("https://bit.ly/social", {
      fetcher,
      resolveDns: dns,
    }),
    "https://www.instagram.com/demo/",
  );
});

Deno.test("bot protection preserves the resolved destination and removes tracking", async () => {
  const fetcher = mockFetch({
    "https://bit.ly/business": new Response(null, {
      status: 302,
      headers: {
        location: "https://business.example/?ref=affiliate&utm_source=short",
      },
    }),
    "https://business.example/?ref=affiliate&utm_source=short": new Response(
      null,
      { status: 403 },
    ),
  });
  assertEquals(
    await resolveContactUrl("https://bit.ly/business", {
      fetcher,
      resolveDns: dns,
    }),
    "https://business.example/",
  );
});
