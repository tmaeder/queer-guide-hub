import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const load = (url: string) =>
  readFileSync(new URL(url, import.meta.url), "utf8");
const id = (n: number) =>
  `10000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const db = new PGlite();
const q = async <Row = unknown>(sql: string, args: unknown[] = []) =>
  (await db.query<Row>(sql, args)).rows;
const run = async (sql: string) => db.exec(sql);
const insert = async (
  n: number,
  input: object,
  offset = "0 seconds",
  checked = false,
) =>
  q(
    `insert into api_private.cms_relevance(source_table,source_id,web_due,web_input,web_revision,updated_at,score,web_checked_at)
     values ('events',$1,now()-interval '1 day',$2,now()+$3::interval,now(),1,
      case when $4::boolean then now()-interval '1 day' end)`,
    [id(n), JSON.stringify(input), offset, checked],
  );
const discover = {
  kind: "events",
  discover: true,
  links: ["https://example.invalid/event"],
};

beforeAll(async () => {
  await run(load("./fixtures/cms_web_historical.sql"));
  await run(
    load(
      "../../../supabase/migrations/99991798680531_cms_source_discovery.sql",
    ),
  );
  for (let i = 1; i <= 35; i++) await insert(i, discover);
  await insert(36, { kind: "events", discover: true, links: [] });
  await insert(37, discover, "1 hour");
  await insert(38, discover, "0 seconds", true);
  await run(
    load("../../../supabase/migrations/99991798706663_cms_web_run.sql"),
  );
});
afterAll(() => db.close());

describe("exact historical CMS discovery and fixed cohort originals", () => {
  it("uses a synthetic observer and never activates or executes a scheduler", async () => {
    expect(
      await q("select count(*)::int n from cron.job where active"),
    ).toEqual([{ n: 0 }]);
    expect(
      await q(
        "select count(*)::int n from api_private.synthetic_observed_schedule",
      ),
    ).toEqual([{ n: 5 }]);
    expect(
      await q(
        "select count(*)::int n from pg_extension where extname in ('pg_cron','pg_net','http')",
      ),
    ).toEqual([{ n: 0 }]);
    expect(await q("select public.cms_web_run_claim()")).toEqual([]);
  });

  it("keeps protected identity guards and direct link filtering", async () => {
    const input = async (t: string, row: object) =>
      (
        await q<{ x: unknown }>("select api_private.web_input($1,$2::jsonb) x", [
          t,
          JSON.stringify(row),
        ])
      )[0].x;
    const event = {
      id: id(1),
      is_public: true,
      review_status: "approved",
      name: "Synthetic event",
      enrichment_status: {
        listing_url_removed: {
          website: "https://example.invalid/event",
          ticket_url: "https://queer.guide/own",
        },
      },
    };
    expect(await input("events", event)).toMatchObject({
      discover: true,
      links: ["https://example.invalid/event"],
    });
    expect(await input("events", { ...event, is_public: false })).toEqual({
      skip: "protected",
    });
    expect(await input("events", { ...event, duplicate_of_id: id(2) })).toEqual(
      { skip: "protected" },
    );
    expect(
      await input("organizations", { ...event, status: "active" }),
    ).toMatchObject({ noSearch: true });
    expect(
      await input("personalities", { ...event, visibility: "private" }),
    ).toEqual({ skip: "protected" });
    expect(
      await input("events", {
        ...event,
        website: "https://example.invalid/direct",
      }),
    ).toEqual({ url: "https://example.invalid/direct" });
  });

  it("exposes claim/save only to the service role, not the cohort or status view", async () => {
    for (const fn of [
      "cms_web_claim()",
      "cms_web_save(jsonb)",
      "cms_web_run_claim()",
    ]) {
      expect(
        await q(
          "select has_function_privilege('anon',$1,'execute') a,has_function_privilege('authenticated',$1,'execute') b,has_function_privilege('service_role',$1,'execute') c",
          [`public.${fn}`],
        ),
      ).toEqual([{ a: false, b: false, c: true }]);
    }
    for (const relation of ["cms_web_run_20261231", "cms_web_run_status"]) {
      expect(
        await q(
          "select has_table_privilege('anon',$1,'select') a,has_table_privilege('authenticated',$1,'select') b,has_table_privilege('service_role',$1,'select') c",
          [`api_private.${relation}`],
        ),
      ).toEqual([{ a: false, b: false, c: false }]);
    }
  });

  it("fixes cohort membership and requires both registry and scheduler state for the extra direct claim", async () => {
    await insert(39, discover);
    expect(
      await q(
        "select total::int,attempted::int from api_private.cms_web_run_status",
      ),
    ).toEqual([{ total: 38, attempted: 1 }]);
    await run(
      "update cron.job set active=true where jobname='cms_web_relevance'; update public.admin_automations set enabled=false",
    );
    expect(await q("select public.cms_web_run_claim()")).toEqual([]);
    await run(
      "update public.admin_automations set enabled=true,lifecycle_state='active'",
    );
    const claims = await q<{ x: { id: string; table: string; lease: string } }>(
      "select public.cms_web_run_claim() x",
    );
    expect(claims).toHaveLength(24);
    expect(new Set(claims.map((r) => r.x.id)).size).toBe(24);
    expect(claims.map((r) => r.x.id)).not.toContain(id(36));
    expect(claims.map((r) => r.x.id)).not.toContain(id(37));
    expect(claims.map((r) => r.x.id)).not.toContain(id(38));
    expect(claims.map((r) => r.x.id)).not.toContain(id(39));
    expect(
      await q("select attempted::int from api_private.cms_web_run_status"),
    ).toEqual([{ attempted: 1 }]);
    await run("update cron.job set active=false");
    expect(await q("select public.cms_web_run_claim()")).toEqual([]);
    const claim = claims[0].x;
    const payload = {
      id: claim.id,
      t: claim.table,
      lease: claim.lease,
      verdict: "confirmed",
      url: "https://example.invalid/evidence",
      excerpt: "Synthetic evidence phrase",
    };
    const save = async (item: object) =>
      (
        await q<{ n: number }>("select public.cms_web_save($1::jsonb) n", [
          JSON.stringify([item]),
        ])
      )[0].n;
    expect(await save({ ...payload, lease: id(99) })).toBe(0);
    expect(await save({ ...payload, excerpt: "tiny" })).toBe(0);
    expect(await save(payload)).toBe(1);
    expect(await save(payload)).toBe(0);
    expect(
      await q(
        "select attempted::int,confirmed::int from api_private.cms_web_run_status",
      ),
    ).toEqual([{ attempted: 2, confirmed: 1 }]);
    // The historical base claim is not paused by this later extra-claim guard.
    // Document its original behavior rather than treating the test as a release authorization.
    const regular = await q("select public.cms_web_claim() x");
    expect(regular.length).toBeGreaterThan(0);
    expect(regular.length).toBeLessThanOrEqual(32);
  });
});
