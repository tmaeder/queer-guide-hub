import {
  assert,
  assertEquals,
  assertStringIncludes,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  parseMarketingEvent,
  renderCampaign,
  sendMarketing,
  UNSUBSCRIBE_MARKER,
} from "./email-marketing.ts";

Deno.test("Campaign renders only its approved template with a private-link placeholder in both formats", () => {
  const result = renderCampaign({
    name: "Pride Guide",
    subject: "{{campaign_name}}",
    html_content:
      '<html><body><a href="{{site_url}}">Queer Guide</a></body></html>',
  }, [{ html: "<li>Public event</li>", text: "Public event" }]);
  assertEquals(result.subject, "Pride Guide");
  assertStringIncludes(result.html, UNSUBSCRIBE_MARKER);
  assertStringIncludes(result.text, UNSUBSCRIBE_MARKER);
  assertStringIncludes(result.text, "Public event");
  assert(result.html.indexOf("Unsubscribe") < result.html.indexOf("</body>"));
});

Deno.test("Resend uses one immutable request identity and preserves one-click unsubscribe", async () => {
  const id = "00000000-0000-4000-8000-000000000005";
  const payload = {
    from: "newsletter@queer.guide",
    to: "received@example.invalid",
    headers: { "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
  };
  const mock: NonNullable<Parameters<typeof sendMarketing>[3]> = (
    _endpoint,
    init,
  ) => {
    assertEquals(
      new Headers(init?.headers).get("Idempotency-Key"),
      `crm-campaign/${id}`,
    );
    const body = JSON.parse(String(init?.body));
    assertEquals(body.to, [payload.to]);
    assertEquals(body.headers, payload.headers);
    return Promise.resolve(Response.json({ id }));
  };
  assertEquals(await sendMarketing(id, payload, "test", mock), {
    status: "accepted",
    id: `resend:${id}`,
    error: null,
    retryAfter: null,
  });
  const retry = await sendMarketing(
    id,
    payload,
    "test",
    () =>
      Promise.resolve(
        Response.json({}, { status: 429, headers: { "Retry-After": "10" } }),
      ),
  );
  assertEquals(retry.status, "queued");
  assertEquals(retry.retryAfter, 10);
});

Deno.test("Provider events require a single valid mailbox and preserve bounce classification", () => {
  const id = "00000000-0000-4000-8000-000000000005";
  const data = {
    email_id: id,
    to: ["received@example.invalid"],
    tags: { crm_outbox: id },
    bounce: { type: "Permanent" },
  };
  const event = {
    type: "email.bounced",
    created_at: "2026-12-17T10:00:00Z",
    data,
  };
  const parsed = parseMarketingEvent(event, "msg_01");
  assertEquals(parsed?.p_outbox, id);
  assertEquals(parsed?.p_hard_bounce, true);
  assertEquals(
    parseMarketingEvent({
      ...event,
      data: { ...data, to: ["one@example.invalid", "two@example.invalid"] },
    }, "msg_02"),
    null,
  );
});
