import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

const load = (path: string) =>
  readFileSync(new URL(path, import.meta.url), "utf8");
const src1 = load(
  "../../../supabase/migrations/99991798781001_cms_web_retry.sql",
);
const src2 = load(
  "../../../supabase/migrations/99991798781002_cms_web_alternatives.sql",
);
const originalTest = load("../../../supabase/tests/cms_web_retry.sql");
const id = (n: number) =>
  `10000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const gitHash = (s: string) =>
  createHash("sha1")
    .update(`blob ${Buffer.byteLength(s)}\0`)
    .update(s)
    .digest("hex");

describe("document already-applied CMS retry SQL using synthetic records only", () => {
  it("preserves exact originals, scheduler isolation, ACL, lease accounting and source extraction", async () => {
    expect(gitHash(src1)).toBe("0b14e24ff5575b6dea07fb8a87d313e89ee7fa1c");
    expect(gitHash(src2)).toBe("06724acc4a0134555ff3d2f8785a2cccf8f4db82");
    expect(gitHash(originalTest)).toBe(
      "8e36fd4cda6b1bc855490eaeecf22f330c3f831c",
    );
    const db = new PGlite();
    const q = async (s: string, args: unknown[] = []) =>
      (await db.query(s, args)).rows;
    try {
      await db.exec(load("./fixtures/cms_web_historical.sql"));
      await db.exec(
        "alter table public.events add column description text; alter table public.event_sources add column payload jsonb",
      );
      await db.exec(
        load(
          "../../../supabase/migrations/99991798680531_cms_source_discovery.sql",
        ),
      );
      await db.exec(
        load("../../../supabase/migrations/99991798706663_cms_web_run.sql"),
      );
      await db.exec(src1);
      expect(
        await q("select count(*)::int n from api_private.cms_retry_20270101"),
      ).toEqual([{ n: 0 }]);
      // No real cron/HTTP extension or external source is installed in this
      // isolated database. Its cron.job table is only a synthetic Boolean.
      for (let n = 1; n <= 135; n++) {
        await q(
          "insert into public.events(id,is_public,review_status,safety_gated,description) values($1,true,'approved',false,$2)",
          [
            id(n),
            n === 135
              ? "Synthetic event without links"
              : "Synthetic event at www.example.org/venue",
          ],
        );
        await q(
          `insert into api_private.cms_relevance(source_table,source_id,web_due,web_input,web_revision,updated_at,score)
           values ('events',$1,now()-interval '1 day',$2,now(),now(),1)`,
          [
            id(n),
            JSON.stringify({
              kind: "events",
              discover: true,
              links: ["https://example.org/source"],
            }),
          ],
        );
        await q(
          "insert into api_private.cms_retry_20270101(source_table,source_id,original_url) values('events',$1,'https://example.org/original')",
          [id(n)],
        );
      }
      await q(
        "update api_private.cms_retry_20270101 set checked_at=now(),outcome='unavailable',reason='synthetic' where source_id in ($1,$2,$3)",
        [id(133), id(134), id(135)],
      );
      await q(
        "update api_private.cms_retry_20270101 set alternative_count=1 where source_id=$1",
        [id(134)],
      );
      const scheduleBefore = await q("select * from cron.job order by jobname");
      await db.exec(src2);
      expect(await q("select * from cron.job order by jobname")).toEqual(
        scheduleBefore,
      );
      expect(
        await q(
          "select count(*)::int n from pg_extension where extname in ('pg_cron','pg_net','http')",
        ),
      ).toEqual([{ n: 0 }]);
      expect(await q("select public.cms_web_retry_claim()")).toEqual([]);
      expect(
        await q(
          "select source_id,checked_at is null as pending from api_private.cms_retry_20270101 where source_id in ($1,$2,$3) order by source_id",
          [id(133), id(134), id(135)],
        ),
      ).toEqual([
        { source_id: id(133), pending: true },
        { source_id: id(134), pending: false },
        { source_id: id(135), pending: false },
      ]);
      // Test both synthetic scheduler and registry conditions independently.
      await db.exec(
        "update cron.job set active=true where jobname='cms_web_relevance'; update public.admin_automations set enabled=false",
      );
      expect(await q("select public.cms_web_retry_claim()")).toEqual([]);
      await db.exec("update public.admin_automations set enabled=true");
      // Original regression runs against exactly the two original migrations
      // and the actual predecessor claim/save definitions, with fake rows only.
      await db.exec(originalTest);
      expect(
        await q(
          "select count(*)::int n from api_private.cms_retry_20270101 where reason='http_404'",
        ),
      ).toEqual([{ n: 1 }]);
      expect(
        await q(
          "select has_function_privilege('anon','public.cms_web_retry_claim()','execute') a,has_function_privilege('authenticated','public.cms_web_retry_claim()','execute') b,has_function_privilege('service_role','public.cms_web_retry_claim()','execute') c",
        ),
      ).toEqual([{ a: false, b: false, c: true }]);
      // Extraction tests use reserved example domains. They never access a URL.
      const retry = await q(
        "select v->>'retry' as retry,v->'alternatives' as alternatives from public.cms_web_retry_claim() v",
      );
      expect(retry.length).toBeGreaterThan(0);
      expect(retry).toContainEqual({
        retry: "true",
        alternatives: ["https://www.example.org/venue"],
      });
      // The second original only augments an existing discovery claim with
      // a previously saved alternative, never a replacement website field.
      await db.exec("update api_private.cms_relevance set web_due=null");
      await q(
        "update api_private.cms_relevance set web_due=now()-interval '1 day',web_lease=null where source_id=$1",
        [id(135)],
      );
      await q(
        "update api_private.cms_retry_20270101 set alternative='https://example.org/verified' where source_id=$1",
        [id(135)],
      );
      expect(
        await q(
          "select v->>'id' id,v->>'retry' retry,v->'alternatives' alternatives from public.cms_web_claim() v",
        ),
      ).toEqual([
        {
          id: id(135),
          retry: "true",
          alternatives: ["https://example.org/verified"],
        },
      ]);
      expect(
        await q(
          "select v from api_private.cms_event_links('hello@example.org, www.example.org/show') v",
        ),
      ).toEqual([{ v: "https://www.example.org/show" }]);
    } finally {
      await db.close();
    }
  }, 30000);
});
