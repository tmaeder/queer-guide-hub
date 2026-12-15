import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";

let handler: (request: Request) => Promise<Response>;
const serveDescriptor = Object.getOwnPropertyDescriptor(Deno, "serve")!;
Object.defineProperty(Deno, "serve", {
  configurable: true,
  value: (callback: typeof handler) => {
    handler = callback;
    return {};
  },
});
try {
  await import("./index.ts");
} finally {
  Object.defineProperty(Deno, "serve", serveDescriptor);
}

const submission = {
  name: "Contact regression test",
  email: "contact@example.invalid",
  category: "partnerships",
  message: "Please review our private services in Ibiza.",
};

async function submit(options: {
  signedIn?: boolean;
  ipAllowed?: boolean;
  emailCount?: number;
  insertFails?: boolean;
  message?: string;
} = {}) {
  const settings = {
    SUPABASE_URL: "https://database.example",
    SUPABASE_SERVICE_ROLE_KEY: "test-only",
    EMAIL_GATEWAY_URL: "https://email.example",
    EMAIL_GATEWAY_SECRET: "test-only",
  };
  const previous = Object.fromEntries(
    Object.keys(settings).map((key) => [key, Deno.env.get(key)]),
  );
  const originalFetch = globalThis.fetch;
  const calls: string[] = [];
  const rows: unknown[] = [];
  try {
    for (const [key, value] of Object.entries(settings)) {
      Deno.env.set(key, value);
    }
    globalThis.fetch = ((input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      const method = init?.method ?? "GET";
      calls.push(`${method} ${url.pathname}`);
      if (url.pathname === "/rest/v1/rpc/rate_limit_hit") {
        return Promise.resolve(Response.json(options.ipAllowed !== false));
      }
      if (
        url.pathname === "/rest/v1/contact_submissions" && method === "HEAD"
      ) {
        return Promise.resolve(
          new Response(null, {
            headers: { "content-range": `0-0/${options.emailCount ?? 0}` },
          }),
        );
      }
      if (url.pathname === "/auth/v1/user") {
        return Promise.resolve(Response.json({ id: "member-id" }));
      }
      if (
        url.pathname === "/rest/v1/contact_submissions" && method === "POST"
      ) {
        if (options.insertFails) {
          return Promise.resolve(
            Response.json({ message: "Insert failed" }, { status: 500 }),
          );
        }
        rows.push(JSON.parse(String(init?.body)));
        return Promise.resolve(new Response(null, { status: 201 }));
      }
      return Promise.resolve(
        Response.json({ message: "Unexpected request" }, { status: 500 }),
      );
    }) as typeof fetch;
    const response = await handler(
      new Request("https://functions.example/contact-form", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-For": "192.0.2.1",
          ...(options.signedIn ? { Authorization: "Bearer test-member" } : {}),
        },
        body: JSON.stringify({
          ...submission,
          ...(options.message === undefined
            ? {}
            : { message: options.message }),
        }),
      }),
    );
    return {
      status: response.status,
      body: await response.json(),
      calls,
      rows,
    };
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
}

for (const signedIn of [false, true]) {
  Deno.test(`contact form stores one ${signedIn ? "member" : "anonymous"} submission without an email copy`, async () => {
    const result = await submit({ signedIn });
    assertEquals(result.status, 200);
    assertEquals(result.body, { success: true });
    assertEquals(result.rows, [{
      ...submission,
      user_id: signedIn ? "member-id" : null,
    }]);
    assertEquals(result.calls, [
      "POST /rest/v1/rpc/rate_limit_hit",
      "HEAD /rest/v1/contact_submissions",
      ...(signedIn ? ["GET /auth/v1/user"] : []),
      "POST /rest/v1/contact_submissions",
    ]);
  });
}

Deno.test("contact form preserves IP and per-email submission limits", async () => {
  for (const options of [{ ipAllowed: false }, { emailCount: 3 }]) {
    const result = await submit(options);
    assertEquals(result.status, 429);
    assertEquals(result.rows, []);
  }
});

Deno.test("contact form rejects invalid input before accessing storage", async () => {
  const result = await submit({ message: "short" });
  assertEquals(result.status, 400);
  assertEquals(result.calls, []);
});

Deno.test("contact form reports a failed insert rather than accepting a lost request", async () => {
  const result = await submit({ insertFails: true });
  assertEquals(result.status, 500);
  assertEquals(result.body.success, false);
  assertEquals(result.rows, []);
});
