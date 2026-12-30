import {
  assertEquals,
  assertRejects,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  fetchQcPage,
  normalizeQc,
  preserveQcReference,
  qcEndpoint,
  qcPage,
  qcText,
  qcUrl,
} from "./queer-connect.ts";
Deno.test("URLs recover schemeless source domains and reject hijacked/unsafe destinations", () => {
  assertEquals(qcUrl("example.org/path"), "https://example.org/path");
  for (
    const u of [
      "javascript:alert(1)",
      "https://comingouthappy.com/",
      "https://user:secret@example.org",
      "https://feelgooddressbetter.com/about",
    ]
  ) assertEquals(qcUrl(u), null);
});
Deno.test("pagination requires totals and unique positive source IDs", () => {
  assertEquals(
    qcPage(
      "listings",
      [{ id: 1 }],
      new Headers({ "x-wp-total": "1", "x-wp-totalpages": "1" }),
    ).total,
    1,
  );
  for (
    const data of [{ events: [], total: 5, total_pages: 1 }, {
      error: "Redis unavailable",
    }]
  ) {
    let rejected = false;
    try {
      qcPage("events", data, new Headers());
    } catch {
      rejected = true;
    }
    assertEquals(rejected, true);
  }
  assertEquals(
    new URL(qcEndpoint("listings", 1)).searchParams.get("per_page"),
    "100",
  );
  assertEquals(
    qcPage(
      "listings",
      Array.from({ length: 100 }, (_, id) => ({ id: id + 1 })),
      new Headers({ "x-wp-total": "100", "x-wp-totalpages": "1" }),
    ).records.length,
    100,
  );
  assertEquals(
    new URL(qcEndpoint("events", 2)).searchParams.get("start_date"),
    "1900-01-01",
  );
});
Deno.test("new artists require classification and addressless default coordinates are withheld", () => {
  const n = normalizeQc("listings", {
    id: 42,
    name: "A &amp; B",
    directory: 104,
    latitude: 40.7,
    longitude: -74,
    website: "example.org",
  });
  assertEquals(n.name, "A & B");
  assertEquals((n.location as Record<string, unknown>).lat, null);
  assertEquals(
    (n.metadata as Record<string, unknown>).classification_required,
    true,
  );
  assertEquals(
    (normalizeQc("venues", { id: 2, venue: "Virtual" }).metadata as Record<
      string,
      unknown
    >).reference_kind,
    "virtual",
  );
});
Deno.test("events retain source UTC instants; reversed dates and invalid zones require review", () => {
  const n = normalizeQc("events", {
    id: 1,
    title: "Drag show",
    utc_start_date: "2026-11-18 21:00:00",
    utc_end_date: "2026-11-18 20:00:00",
    timezone: "Invalid/Zone",
  });
  assertEquals(n.start_date, "2026-11-18T21:00:00.000Z");
  assertEquals((n.metadata as Record<string, unknown>).validation_errors, [
    "invalid_event_times",
    "invalid_timezone",
  ]);
});
Deno.test("transient upstream failure retries without advancing page; persistent error fails", async () => {
  let calls = 0;
  const urls: string[] = [];
  const f = ((url: string) => {
    calls++;
    urls.push(String(url));
    return Promise.resolve(
      calls === 1
        ? new Response("failure", { status: 503 })
        : Response.json({ events: [{ id: 1 }], total: 1, total_pages: 1 }),
    );
  }) as typeof fetch;
  assertEquals((await fetchQcPage("events", 1, f, async () => {})).total, 1);
  assertEquals(calls, 2);
  assertEquals(new URL(urls[0]).pathname, "/wp-json/tribe/events/v1/events");
  assertEquals(
    new URL(urls[1]).searchParams.get("rest_route"),
    "/tribe/events/v1/events",
  );
  assertEquals(new URL(urls[1]).hostname, "queer-connect.com");
  await assertRejects(() =>
    fetchQcPage(
      "events",
      1,
      (() =>
        Promise.resolve(
          new Response("not found", { status: 404 }),
        )) as typeof fetch,
      async () => {},
    )
  );
});

Deno.test("encoded executable markup is removed and impossible calendar dates require review", () => {
  assertEquals(
    qcText("&lt;script&gt;alert(1)&lt;/script&gt;An &amp; Artist"),
    "An & Artist",
  );
  const n = normalizeQc("events", {
    id: 12,
    title: "Show",
    utc_start_date: "2026-02-30 18:00:00",
    utc_end_date: "2026-03-03 19:00:00",
    timezone: "UTC",
  });
  assertEquals((n.metadata as Record<string, unknown>).validation_errors, [
    "invalid_event_times",
  ]);
  const v = normalizeQc("listings", {
    id: 14,
    name: "Store",
    directory: 100,
    address: "20 Main Street",
  });
  assertEquals(v.entityType, "venue");
  const hidden = normalizeQc("listings", {
    id: 15,
    name: "Service",
    address: "20 Main Street",
    map_hidden: true,
  });
  assertEquals(hidden.entityType, "organization");
  assertEquals((hidden.location as Record<string, unknown>).address, null);
});

Deno.test("reviewed neighborhood references survive unchanged source addresses", () => {
  const prior = {
    reference_kind: "geographic_area",
    location: { address: "West Hollywood" },
  };
  const next = normalizeQc("venues", {
    id: 7401,
    venue: "Los Angeles Pride",
    address: "West Hollywood",
  });
  assertEquals(
    (preserveQcReference(next, prior).metadata as Record<string, unknown>)
      .reference_kind,
    "geographic_area",
  );
  const moved = normalizeQc("venues", {
    id: 7401,
    venue: "Los Angeles Pride",
    address: "123 Main Street",
  });
  assertEquals(
    (preserveQcReference(moved, prior).metadata as Record<string, unknown>)
      .reference_kind,
    null,
  );
});
