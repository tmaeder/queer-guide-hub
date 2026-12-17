import {
  assert,
  assertEquals,
} from "https://deno.land/std@0.224.0/assert/mod.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.50.5";
import {
  dispatchEmail,
  type OutboxRow,
} from "../functions/_shared/email-outbox.ts";

const fakeKey = "campaign-fixture-only";
const actor = "a1688111-0000-4000-8000-000000000001";
const address = (name: string) => `${name}@campaign-fixture.invalid`;
const literal = (value: unknown): string => {
  if (value === null) return "null";
  if (typeof value === "number") return String(value);
  const str = typeof value === "string" ? value : JSON.stringify(value);
  return "'" + str.replaceAll("'", "''") + "'";
};

interface FixtureOutbox extends OutboxRow {
  attempts: number;
  available_at: string;
  updated_at: string;
}

async function postgres<T>(sql: string, asService = true): Promise<T> {
  const env: Record<string, string> = {};
  for (
    const key of ["PGHOST", "PGPORT", "PGUSER", "PGPASSWORD", "PGDATABASE"]
  ) {
    const value = Deno.env.get(key);
    if (value !== undefined) env[key] = value;
  }
  const command = await new Deno.Command("psql", {
    args: [
      "-XqAt",
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      (asService ? "set role service_role;" : "") + sql,
    ],
    env,
    clearEnv: true,
    stdout: "piped",
    stderr: "piped",
  }).output();
  const decoder = new TextDecoder();
  assert(command.success, decoder.decode(command.stderr));
  return JSON.parse(decoder.decode(command.stdout).trim() || "null") as T;
}

const db = {
  async rpc(name: string, args: Record<string, unknown>) {
    assert(
      name === "email_campaign_dispatch_authorize" || name === "email_finish",
      name,
    );
    const values = Object.entries(args).map(([parameter, value]) =>
      `${parameter} => ${literal(value)}`
    )
      .join(", ");
    return {
      data: await postgres<boolean>(
        `select to_jsonb(public.${name}(${values}));`,
      ),
      error: null,
    };
  },
} as unknown as SupabaseClient;

async function launch(
  name: string,
  locale: string,
  scheduledAt: string | null = null,
) {
  await postgres(`
    insert into public.email_subscribers(email,status,topics,source,consent_version,confirmed_at,locale)
    values (${
    literal(address(name))
  },'subscribed',array['newsletter'],'fixture','v1',now(),${literal(locale)});
  `);
  const data = literal({
    name,
    topic: "newsletter",
    locale,
    template_key: "newsletter_starter",
    scheduled_at: scheduledAt,
  });
  const campaign = await postgres<{ id: string; version: number }>(
    `select public.email_campaign_save(${data},'${actor}');`,
  );
  const args = `${literal(campaign.id)},${campaign.version}`;
  await postgres(`
    do $$ begin
      perform public.email_campaign_review(${args},'submit','${actor}');
      perform public.email_campaign_review(${args},'approve','${actor}');
      perform public.email_campaign_snapshot_batch(public.email_campaign_snapshot_begin(${args},'${actor}'));
    end $$;
  `);
  const launched = await postgres<{ queued_count: number; send_at: string }>(`
    select public.email_campaign_launch(${args},'${actor}','Fixture newsletter',
      '<p>Fixture message</p>','Fixture message','newsletter@example.invalid',
      'https://campaign-fixture.invalid/functions/v1/email-subscriptions');
  `);
  assertEquals(launched.queued_count, 1);
  if (scheduledAt) {
    assertEquals(Date.parse(launched.send_at), Date.parse(scheduledAt));
  }
  return campaign;
}

type Campaign = Awaited<ReturnType<typeof launch>>;

function outbox(campaign: Campaign) {
  return postgres<FixtureOutbox>(`
    select to_jsonb(o) from public.email_outbox o where campaign_id=${
    literal(campaign.id)
  };
  `);
}

function cancel(campaign: Campaign) {
  return postgres<boolean>(
    `select to_jsonb(public.email_campaign_cancel(${
      literal(campaign.id)
    },${campaign.version},'${actor}'));`,
  );
}

function claim(id: string | null = null) {
  return postgres<OutboxRow[]>(
    `select coalesce(jsonb_agg(to_jsonb(o)), '[]'::jsonb) from public.email_claim(5,${
      literal(id)
    }) o;`,
  );
}

async function dispatch() {
  const rows = await claim();
  await Promise.all(rows.map((row) => dispatchEmail(db, row)));
  return rows.length;
}

// Move only this fixture's deadline after proving the original one blocked claims.
async function reachDeadline(campaign: Campaign) {
  const { id } = await outbox(campaign);
  await postgres(
    `update public.email_outbox set available_at=now() where id=${
      literal(id)
    };`,
  );
}

async function delivered(campaign: Campaign, providerId: string) {
  const row = await outbox(campaign);
  assertEquals(row.provider_id, `resend:${providerId}`);
  await postgres<boolean>(`select to_jsonb(public.email_campaign_provider_event(
    ${literal(row.id)},${literal(crypto.randomUUID())},${literal(providerId)},
    ${literal(row.payload.to)},'delivered',now(),false,false));`);
  const report = await postgres<{ outcomes: Record<string, number> }>(
    `select public.email_campaign_delivery_report(${literal(campaign.id)});`,
  );
  assertEquals(report.outcomes, { delivered: 1 });
}

Deno.test("scheduled campaign delivery against disposable PostgreSQL and a fake provider", async (t) => {
  assertEquals(Deno.env.get("PGHOST"), "127.0.0.1");
  assert(
    /^(?:email_platform|qg_email_[a-z_]+)$/.test(
      Deno.env.get("PGDATABASE") ?? "",
    ),
  );
  assertEquals(Deno.env.get("RESEND_API_KEY"), fakeKey);
  assertEquals(
    await postgres<boolean>(
      "select to_jsonb(to_regnamespace('email_contract_fixture') is not null);",
      false,
    ),
    true,
  );
  await postgres(
    `
    insert into auth.users(id,email) values ('${actor}',${
      literal(address("admin"))
    });
    insert into public.user_roles(user_id,role) values ('${actor}','admin');
  `,
    false,
  );

  const requests: { to: string; key: string; body: string }[] = [];
  const receipts = new Map<string, string>();
  const unexpected: string[] = [];
  const requestsFor = (name: string) =>
    requests.filter(({ to }) => to === address(name));
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    if (
      request.url !== "https://api.resend.com/emails" ||
      request.headers.get("authorization") !== `Bearer ${fakeKey}`
    ) {
      unexpected.push(request.url);
      throw new Error("Network request outside the fake email provider");
    }
    const body = await request.text();
    const { to, tags } = JSON.parse(body);
    assertEquals(to.length, 1);
    assert(String(to[0]).endsWith("@campaign-fixture.invalid"));
    const key = request.headers.get("idempotency-key") ?? "";
    assertEquals(key, `crm-campaign/${tags[0].value}`);
    const first = !requests.some((item) => item.key === key);
    requests.push({ to: to[0], key, body });
    if (
      first &&
      (to[0] === address("rate-limit") || to[0] === address("cancel-retry"))
    ) {
      return Response.json({}, {
        status: 429,
        headers: { "Retry-After": "90" },
      });
    }
    const priorReceipt = receipts.get(key);
    if (priorReceipt) return Response.json({ id: priorReceipt });
    const id = crypto.randomUUID();
    receipts.set(key, id);
    if (first && to[0] === address("lost-response")) {
      throw new Error("Fixture loses the response after provider acceptance");
    }
    return Response.json({ id });
  };

  try {
    await t.step(
      "waits for its schedule and leaves cancelled campaigns unsent",
      async () => {
        const future = new Date(Date.now() + 3600000).toISOString();
        const scheduled = await launch("scheduled", "en-Sched", future);
        const cancelled = await launch("cancel-scheduled", "en-Canc", future);
        assertEquals(
          Date.parse((await outbox(scheduled)).available_at),
          Date.parse(future),
        );
        assertEquals(await dispatch(), 0);
        assertEquals(requests.length, 0);
        assertEquals((await outbox(scheduled)).attempts, 0);
        assertEquals(await cancel(cancelled), true);
        assertEquals(await cancel(cancelled), true);
        assertEquals((await outbox(cancelled)).status, "suppressed");

        await reachDeadline(scheduled);
        await reachDeadline(cancelled);
        assertEquals(await dispatch(), 1);
        assertEquals(requestsFor("cancel-scheduled").length, 0);
        const submitted = requestsFor("scheduled");
        assertEquals(submitted.length, 1);
        await delivered(scheduled, receipts.get(submitted[0].key)!);
        assertEquals(await dispatch(), 0);
      },
    );

    await t.step(
      "a cancelled worker claim stops before the provider",
      async () => {
        const campaign = await launch("cancel-claimed", "en-Clmd");
        const [row] = await claim((await outbox(campaign)).id);
        assert(row, "Expected worker to acquire a lease");
        assertEquals(await cancel(campaign), true);
        await dispatchEmail(db, row);
        assertEquals(requestsFor("cancel-claimed").length, 0);
        assertEquals((await outbox(campaign)).status, "suppressed");
      },
    );

    await t.step(
      "retries keep their submission identity and honour backoff",
      async () => {
        const cases = [
          {
            name: "rate-limit",
            campaign: await launch("rate-limit", "en-Rate"),
            seconds: 90,
            error: "resend_http_429",
          },
          {
            name: "lost-response",
            campaign: await launch("lost-response", "en-Lost"),
            seconds: 60,
            error: "resend_unavailable",
          },
          {
            name: "cancel-retry",
            campaign: await launch("cancel-retry", "en-Crty"),
            seconds: 90,
            error: "resend_http_429",
          },
        ];
        assertEquals(await dispatch(), cases.length);
        for (const { name, campaign, seconds, error } of cases) {
          const row = await outbox(campaign);
          assertEquals(row.status, "queued");
          assertEquals(row.last_error, error);
          assertEquals(row.attempts, 1);
          assertEquals(
            Date.parse(row.available_at) - Date.parse(row.updated_at),
            seconds * 1000,
          );
          assertEquals(requestsFor(name).length, 1);
        }
        assertEquals(await dispatch(), 0);
        const acceptedBeforeRetry = receipts.get(
          requestsFor("lost-response")[0].key,
        );
        assert(acceptedBeforeRetry);
        const cancelled = cases[2].campaign;
        assertEquals(await cancel(cancelled), true);
        await reachDeadline(cancelled);
        for (const { name, campaign } of cases.slice(0, 2)) {
          await reachDeadline(campaign);
          const workers = await Promise.all([dispatch(), dispatch()]);
          assertEquals(workers[0] + workers[1], 1);
          const submitted = requestsFor(name);
          assertEquals(submitted.length, 2);
          assertEquals(submitted[0], submitted[1]);
          const id = receipts.get(submitted[0].key);
          assert(id);
          if (name === "lost-response") assertEquals(id, acceptedBeforeRetry);
          await delivered(campaign, id);
        }
        assertEquals(requestsFor("cancel-retry").length, 1);
        assertEquals(receipts.has(requestsFor("cancel-retry")[0].key), false);
        assertEquals((await outbox(cancelled)).status, "suppressed");
        assertEquals(await dispatch(), 0);
        assertEquals(receipts.size, 3);
      },
    );
    assertEquals(unexpected, []);
  } finally {
    globalThis.fetch = realFetch;
  }
});
