# Rule Accuracy (Automation Quality, part B) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every machine rule that writes public data has its accuracy measured nightly, and a rule whose accuracy falls below 95 % stops writing until a person re-enables it.

**Architecture:** Each machine decision is already a row in `admin_review_repairs` (column `reason` = the rule). A nightly SQL job samples recent rows per rule and records a verdict in `automation_accuracy_samples`. Verdicts come from (a) SQL verifiers that read a signal independent of the rule, or (b) a person spot-check raised as a `review_queue` row that the existing review page already shows. A BEFORE INSERT trigger on `admin_review_repairs` refuses new rows for any rule listed in `automation_rule_pauses`, which rolls back that rule's write — a generic pause that needs no change to the ~40 rule functions.

**Tech Stack:** Postgres 17 (plpgsql, pg_cron), Node health script, vitest guard test.

Design: `docs/plans/2026-12-01-automation-quality-design.md` section B. Part A (data invariants) is live.

---

## Scope (measured 2026-12-01, 46 rules wrote in 7 days)

Only rules that change **public** data are measured. Rules that only close an internal finding or reject a staging row are out of scope for now (YAGNI).

| Rule (`reason`) | 7-day writes | Verifier | Independent signal |
|---|---|---|---|
| `autonomy_city_identity_settlement` | 91 | SQL | audit `classes` contain no former/historical/ghost/abandoned/district word AND `distance_m` ≤ 10000 AND city still not archived |
| `invariant_venue_far_from_city` | 28 | SQL | venue's `postal_code` (if present) shares its first 2 chars with ≥ 1 other venue already in the new city; else unverifiable |
| `venue_cross_country_merge_aligned` | 55 | SQL | dropped and kept venue share the normalised address street (`left(city_name_key(address),12)`) |
| `autonomy_event_placeholder_removed` | 625 | SQL | the removed image URL is used by ≥ 3 other events (a placeholder is shared) |
| `autonomy_venue_category_accepted` | 5 | person | — |
| `autonomy_city_placeholder_promoted` | 12 | person | — |
| `venue_cross_country_merge_detached` | 460 | person | — |
| `autonomy_staging_approved` | 421 | person | — |
| `autonomy_news_teaser_committed` | 153 | person | — |

Person spot-checks: 3 per rule per week → ≤ 15 cases/week in "Needs you".

Sample size per night: 2 % of the rule's last 7 days, min 5, max 40, rows not sampled before.

Precision: Wilson lower bound (95 %) over the last 50 `agree`/`disagree` verdicts; `unverifiable` excluded. Pause when n ≥ 20 and bound < 0.95.

---

## File structure

| File | Responsibility |
|---|---|
| `supabase/migrations/<v>_rule_accuracy.sql` | tables, sampler, verifiers, spot-check raise + read-back, pause trigger, signals RPC, cron + registry, human_reason patch |
| `scripts/check-pipeline-health.mjs` | section reading `rule_accuracy_signals()` |
| `src/lib/__tests__/ruleAccuracy.test.ts` | guard test |

Migration version: `node scripts/next-migration-version.mjs --create rule_accuracy`.

---

### Task 1: Guard test (fails first)

**Files:** Create `src/lib/__tests__/ruleAccuracy.test.ts`

- [ ] **Step 1: Write the test**

```ts
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const dir = join(process.cwd(), 'supabase/migrations');
const file = readdirSync(dir).find((f) => /_rule_accuracy\.sql$/.test(f));
const sql = file ? readFileSync(join(dir, file), 'utf8').replace(/^\s*--.*$/gm, '') : '';
const health = readFileSync(join(process.cwd(), 'scripts/check-pipeline-health.mjs'), 'utf8');

const SQL_RULES = [
  'autonomy_city_identity_settlement', 'invariant_venue_far_from_city',
  'venue_cross_country_merge_aligned', 'autonomy_event_placeholder_removed',
];
const PERSON_RULES = [
  'autonomy_venue_category_accepted', 'autonomy_city_placeholder_promoted',
  'venue_cross_country_merge_detached', 'autonomy_staging_approved', 'autonomy_news_teaser_committed',
];

describe('rule accuracy migration', () => {
  it('exists', () => expect(file).toBeTruthy());
  it('registers every measured rule with its verifier kind', () => {
    for (const r of SQL_RULES) expect(sql).toContain(`('${r}', 'sql'`);
    for (const r of PERSON_RULES) expect(sql).toContain(`('${r}', 'person'`);
  });
  it('every SQL rule has a verifier branch', () => {
    for (const r of SQL_RULES) expect(sql).toContain(`when '${r}' then`);
  });
  it('pause is a BEFORE INSERT trigger on admin_review_repairs that raises', () => {
    expect(sql).toMatch(/before insert on public\.admin_review_repairs/i);
    const fn = sql.slice(sql.indexOf('function api_private.refuse_paused_rule'), sql.indexOf('create trigger'));
    expect(fn).toMatch(/raise exception/i);
  });
  it('pause needs at least 20 verdicts and a 0.95 lower bound', () => {
    expect(sql).toMatch(/>=\s*20/);
    expect(sql).toMatch(/<\s*0\.95/);
  });
  it('unverifiable verdicts are excluded from precision', () => {
    expect(sql).toMatch(/verdict\s+in\s+\('agree',\s*'disagree'\)/i);
  });
  it('signals are service_role only', () => {
    expect(sql).toMatch(/revoke all on function public\.rule_accuracy_signals\(\) from public, anon, authenticated/i);
  });
  it('health check wired before terminal exit', () => {
    const at = health.indexOf('rpc/rule_accuracy_signals');
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(health.lastIndexOf('process.exit(1)'));
  });
});
```

- [ ] **Step 2:** `npx vitest run src/lib/__tests__/ruleAccuracy.test.ts` → FAIL on `exists`.
- [ ] **Step 3:** Commit `test: guard for rule accuracy sampling`.

### Task 2: Migration

**Files:** Create via `node scripts/next-migration-version.mjs --create rule_accuracy`

- [ ] **Step 1: Write the migration**

```sql
-- Rule accuracy (automation quality, part B). Design: docs/plans/2026-12-01-automation-quality-design.md
set local lock_timeout='5s';

create table if not exists public.automation_accuracy_rules (
  reason text primary key,
  verifier text not null check (verifier in ('sql','person')),
  enabled boolean not null default true
);
create table if not exists public.automation_accuracy_samples (
  id bigint generated always as identity primary key,
  reason text not null references public.automation_accuracy_rules(reason),
  repair_id uuid not null unique,
  verdict text not null default 'pending' check (verdict in ('pending','agree','disagree','unverifiable')),
  detail jsonb not null default '{}',
  review_queue_id uuid,
  sampled_at timestamptz not null default now(),
  checked_at timestamptz
);
create index if not exists automation_accuracy_samples_reason on public.automation_accuracy_samples(reason, checked_at desc);
create table if not exists public.automation_rule_pauses (
  reason text primary key references public.automation_accuracy_rules(reason),
  paused_at timestamptz not null default now(),
  precision_bound numeric not null,
  verdicts integer not null
);
alter table public.automation_accuracy_rules enable row level security;
alter table public.automation_accuracy_samples enable row level security;
alter table public.automation_rule_pauses enable row level security;
revoke all on public.automation_accuracy_rules, public.automation_accuracy_samples, public.automation_rule_pauses from anon, authenticated;

insert into public.automation_accuracy_rules(reason, verifier) values
 ('autonomy_city_identity_settlement', 'sql'),
 ('invariant_venue_far_from_city', 'sql'),
 ('venue_cross_country_merge_aligned', 'sql'),
 ('autonomy_event_placeholder_removed', 'sql'),
 ('autonomy_venue_category_accepted', 'person'),
 ('autonomy_city_placeholder_promoted', 'person'),
 ('venue_cross_country_merge_detached', 'person'),
 ('autonomy_staging_approved', 'person'),
 ('autonomy_news_teaser_committed', 'person')
on conflict (reason) do update set verifier = excluded.verifier;

-- Generic pause: a paused rule cannot log a repair, so its write rolls back.
create or replace function api_private.refuse_paused_rule() returns trigger
language plpgsql security definer set search_path = '' as $fn$
begin
  if exists (select 1 from public.automation_rule_pauses p where p.reason = new.reason) then
    raise exception 'automation rule % is paused for low accuracy; re-enable by deleting its automation_rule_pauses row', new.reason
      using errcode = 'P0001';
  end if;
  return new;
end $fn$;
drop trigger if exists admin_review_repairs_refuse_paused on public.admin_review_repairs;
create trigger admin_review_repairs_refuse_paused before insert on public.admin_review_repairs
  for each row execute function api_private.refuse_paused_rule();

-- SQL verifier: 'agree' | 'disagree' | 'unverifiable' for one repair row.
create or replace function api_private.verify_repair(p_repair public.admin_review_repairs)
returns text language plpgsql stable security definer set search_path = '' as $fn$
declare v text;
begin
  case p_repair.reason
  when 'autonomy_city_identity_settlement' then
    select case
      when c.id is null then 'unverifiable'
      when coalesce(c.enrichment_status#>>'{disposition,state}','') = 'not_a_city' then 'disagree'
      when c.field_provenance#>>'{city_place_audit,classes}' ~* '(former|historical|defunct|dissolved|ghost town|abandoned|city district|borough|ward|quarter)' then 'disagree'
      when coalesce((c.field_provenance#>>'{city_place_audit,source_capture,distance_m}')::numeric, 1e9) > 10000 then 'disagree'
      else 'agree' end into v
    from (select 1) x left join public.cities c on c.id = p_repair.entity_id;
  when 'invariant_venue_far_from_city' then
    select case
      when v1.postal_code is null or btrim(v1.postal_code) = '' then 'unverifiable'
      when exists (select 1 from public.venues o where o.city_id = v1.city_id and o.id <> v1.id and o.duplicate_of_id is null
                     and left(btrim(o.postal_code), 2) = left(btrim(v1.postal_code), 2)) then 'agree'
      when not exists (select 1 from public.venues o where o.city_id = v1.city_id and o.id <> v1.id and coalesce(btrim(o.postal_code),'') <> '') then 'unverifiable'
      else 'disagree' end into v
    from (select 1) x left join public.venues v1 on v1.id = p_repair.entity_id;
  when 'venue_cross_country_merge_aligned' then
    select case
      when d.id is null or k.id is null or coalesce(d.address,'') = '' or coalesce(k.address,'') = '' then 'unverifiable'
      when left(public.city_name_key(d.address), 12) = left(public.city_name_key(k.address), 12) then 'agree'
      else 'disagree' end into v
    from (select 1) x left join public.venues d on d.id = p_repair.entity_id
    left join public.venues k on k.id = d.duplicate_of_id;
  when 'autonomy_event_placeholder_removed' then
    select case
      when coalesce(p_repair.previous_value->>'image_url','') = '' then 'unverifiable'
      when (select count(*) from public.events e where e.image_url = p_repair.previous_value->>'image_url') >= 3
        or (select count(*) from public.admin_review_repairs r2 where r2.reason = p_repair.reason
              and r2.previous_value->>'image_url' = p_repair.previous_value->>'image_url') >= 3 then 'agree'
      else 'disagree' end into v;
  else v := 'unverifiable';
  end case;
  return coalesce(v, 'unverifiable');
end $fn$;

create or replace function api_private.run_rule_accuracy() returns jsonb
language plpgsql security definer set search_path = '' as $fn$
declare r record; out jsonb := '{}'; v_take int; v_bound numeric; v_n int; v_agree int;
begin
  -- 1. Sample.
  for r in select ar.reason, ar.verifier from public.automation_accuracy_rules ar where ar.enabled loop
    select greatest(5, least(40, ceil(count(*) * 0.02)::int)) into v_take
      from public.admin_review_repairs where reason = r.reason and created_at > now() - interval '7 days';
    if r.verifier = 'person' then
      v_take := greatest(0, 3 - (select count(*) from public.automation_accuracy_samples
                                  where reason = r.reason and sampled_at > now() - interval '7 days'));
    end if;
    insert into public.automation_accuracy_samples(reason, repair_id)
    select r.reason, x.id from public.admin_review_repairs x
    where x.reason = r.reason and x.created_at > now() - interval '7 days'
      and not exists (select 1 from public.automation_accuracy_samples s2 where s2.repair_id = x.id)
    order by md5(x.id::text) limit v_take;
  end loop;

  -- 2. SQL verdicts.
  update public.automation_accuracy_samples s set verdict = api_private.verify_repair(x), checked_at = now()
  from public.admin_review_repairs x, public.automation_accuracy_rules ar
  where s.repair_id = x.id and ar.reason = s.reason and ar.verifier = 'sql' and s.verdict = 'pending';

  -- 3. Person spot-checks: raise a review row once, then read its decision back.
  with picked as (
    select s1.id sid, gen_random_uuid() qid, s1.reason, x.entity_type, x.entity_id, x.previous_value, x.next_value
    from public.automation_accuracy_samples s1
    join public.admin_review_repairs x on x.id = s1.repair_id
    join public.automation_accuracy_rules ar on ar.reason = s1.reason
    where ar.verifier = 'person' and s1.verdict = 'pending' and s1.review_queue_id is null),
  ins as (
    insert into public.review_queue(id, entity_type, entity_id, review_type, status, details)
    select qid, entity_type, entity_id, 'AUTOMATION_SPOT_CHECK', 'pending',
           jsonb_build_object('rule', reason, 'previous', previous_value, 'next', next_value,
                              'question', 'Was this machine decision right? Approve = right, Reject = wrong.')
    from picked returning id)
  update public.automation_accuracy_samples a set review_queue_id = p.qid
  from picked p where a.id = p.sid;
  update public.automation_accuracy_samples a set
    verdict = case q.status when 'resolved' then 'agree' when 'rejected' then 'disagree' end,
    checked_at = now()
  from public.review_queue q
  where q.id = a.review_queue_id and a.verdict = 'pending' and q.status in ('resolved','rejected');

  -- 4. Precision and pause.
  for r in select ar.reason from public.automation_accuracy_rules ar where ar.enabled loop
    select count(*), count(*) filter (where verdict = 'agree') into v_n, v_agree from (
      select verdict from public.automation_accuracy_samples
      where reason = r.reason and verdict in ('agree', 'disagree') order by checked_at desc limit 50) z;
    v_bound := case when v_n = 0 then null else
      ((v_agree::numeric / v_n) + 1.9208 / v_n - 1.96 * sqrt(((v_agree::numeric / v_n) * (1 - v_agree::numeric / v_n) + 0.9604 / v_n) / v_n))
      / (1 + 3.8416 / v_n) end;
    if v_n >= 20 and v_bound < 0.95 then
      insert into public.automation_rule_pauses(reason, precision_bound, verdicts) values (r.reason, v_bound, v_n)
      on conflict (reason) do nothing;
    end if;
    out := out || jsonb_build_object(r.reason, jsonb_build_object('verdicts', v_n, 'agree', v_agree, 'bound', round(v_bound, 3)));
  end loop;
  return out;
end $fn$;
revoke all on function api_private.run_rule_accuracy() from public, anon, authenticated;
revoke all on function api_private.verify_repair(public.admin_review_repairs) from public, anon, authenticated;
grant execute on function api_private.run_rule_accuracy() to service_role;

create or replace function public.rule_accuracy_signals() returns jsonb
language sql stable security definer set search_path = '' as $fn$
  select jsonb_build_object(
    'probe_ok', true,
    'rules', (select count(*) from public.automation_accuracy_rules where enabled),
    'last_check_at', (select max(checked_at) from public.automation_accuracy_samples),
    'paused', coalesce((select jsonb_agg(reason) from public.automation_rule_pauses), '[]'),
    'paused_still_writing', (select count(*) from public.automation_rule_pauses p
       join public.admin_review_repairs x on x.reason = p.reason and x.created_at > p.paused_at),
    'pending_person', (select count(*) from public.automation_accuracy_samples a join public.automation_accuracy_rules ar using (reason)
       where ar.verifier = 'person' and a.verdict = 'pending'));
$fn$;
revoke all on function public.rule_accuracy_signals() from public, anon, authenticated;
grant execute on function public.rule_accuracy_signals() to service_role;

insert into public.admin_automations(slug, name, managed_by, enabled, trigger, action, schedule)
values ('rule_accuracy', 'Nightly machine-rule accuracy', 'system', true, '{"type":"schedule"}',
        '{"type":"rpc","fn":"run_rule_accuracy","jobname":"rule_accuracy"}', '55 3 * * *')
on conflict (slug) do nothing;
select cron.schedule('rule_accuracy', '55 3 * * *', 'set statement_timeout = ''240s''; select api_private.run_rule_accuracy();');

do $verify$ begin
  if (select count(*) from public.automation_accuracy_rules) < 9 then raise exception 'rule registry incomplete'; end if;
  if not exists (select 1 from pg_trigger where tgname = 'admin_review_repairs_refuse_paused') then
    raise exception 'pause trigger missing'; end if;
  if has_function_privilege('authenticated', 'public.rule_accuracy_signals()', 'EXECUTE') then
    raise exception 'rule accuracy signals are client-callable'; end if;
end $verify$;
```

`review_queue` (checked on prod): columns `id, entity_type, entity_id, review_type, details, status, resolved_by, resolved_at`; statuses `pending`, `resolved` (approved), `rejected`.

- [ ] **Step 2:** `node scripts/check-migration-sql.mjs | tail -1` → all valid.
- [ ] **Step 3 (controller):** dry-run on prod in a rolled-back transaction: run the migration body, then `select api_private.run_rule_accuracy()`, read verdicts per rule and hand-read 5 `disagree` rows per SQL rule. A verifier with false `disagree`s is wrong — fix it before shipping.
- [ ] **Step 4:** guard test passes except health wiring. Commit `feat: nightly rule accuracy with generic pause`.

### Task 3: Spot-check reaches a person

**Files:** the same migration (append), via an anchor patch of `api_private.admin_review_human_reason`.

- [ ] **Step 1:** Append, before the `$verify$` block:

```sql
do $patch$
declare s text;
 a text := $a$  when coalesce(p_read_risk, '') = 'safety' then 'safety'$a$;
 b text := $a$  when coalesce(p_item->'meta'->>'review_type', '') = 'AUTOMATION_SPOT_CHECK' then 'spot_check'
  when coalesce(p_read_risk, '') = 'safety' then 'safety'$a$;
begin
 s := pg_get_functiondef('api_private.admin_review_human_reason(text[],jsonb,text,text,boolean)'::regprocedure);
 if (length(s) - length(replace(s, a, ''))) / length(a) <> 1 then raise exception 'human reason anchor changed'; end if;
 execute replace(s, a, b);
end $patch$;
```

Add to the guard test: `expect(sql).toContain("'AUTOMATION_SPOT_CHECK' then 'spot_check'")`.

- [ ] **Step 2:** Controller dry-run confirms a spot-check row appears in `admin_review_case_worklist` with human reason `spot_check`. If the worklist does not surface `review_queue` rows of this type, stop and report.
- [ ] **Step 3:** Commit.

### Task 4: Health wiring

**Files:** `scripts/check-pipeline-health.mjs` — insert immediately before the final `if (FAILED)` block, using the script's own `BASE`, `headers`, `FAILED` names.

```js
// ── Rule accuracy (automation quality B) ───────────────────────────
{
  const res = await fetch(`${BASE}/rest/v1/rpc/rule_accuracy_signals`, { method: 'POST', headers, body: '{}' });
  if (res.status === 404) console.warn('⚠ rule_accuracy_signals not deployed yet (migration pending)');
  else if (!res.ok) { console.error(`✗ rule_accuracy_signals HTTP ${res.status}`); FAILED = true; }
  else {
    const s = await res.json();
    if (!s?.probe_ok || !s.rules) { console.error('✗ rule accuracy probe empty'); FAILED = true; }
    else if (!s.last_check_at || Date.now() - Date.parse(s.last_check_at) > 36 * 3600e3) {
      console.error(`✗ rule accuracy has not checked since ${s.last_check_at}`); FAILED = true;
    } else if (s.paused_still_writing > 0) {
      console.error(`✗ ${s.paused_still_writing} repairs from paused rules`); FAILED = true;
    } else {
      if (s.paused.length) console.warn(`⚠ paused rules: ${s.paused.join(', ')}`);
      console.log(`✓ rule accuracy: ${s.rules} rules, ${s.pending_person} spot-checks waiting`);
    }
  }
}
```

- [ ] **Step 1:** add the section; **Step 2:** guard test fully passes; **Step 3:** eslint; **Step 4:** commit.

### Task 5: Ship and verify live

- [ ] Push, open PR, arm auto-merge; after deploy confirm `schema_migrations` has the name `rule_accuracy`.
- [ ] Run `select api_private.run_rule_accuracy();` once; read per-rule verdicts; confirm spot-check rows appear in "Needs you".
- [ ] `select public.rule_accuracy_signals();` shows 9 rules and a `last_check_at`.
