import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const MIGRATION = '99991797800113_event_title_variant_dedup';
const raw = readFileSync(join(process.cwd(), 'supabase/migrations', `${MIGRATION}.sql`), 'utf8');
// Comment-stripped: the header quotes the cases the rule must refuse.
const sql = raw
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');

const classFn = sql.slice(
  sql.indexOf('create or replace function api_private.event_title_variant_class'),
  sql.indexOf('create or replace function api_private.event_title_variant_pairs'),
);
const runFn = sql.slice(
  sql.indexOf('create or replace function api_private.run_event_title_variant_dedup'),
  sql.indexOf('create or replace function public.run_event_title_variant_dedup'),
);
const verify = sql.slice(sql.indexOf('do $verify$'));

describe('event title variant dedup', () => {
  it('fingerprint drops case, punctuation, "w/" and years', () => {
    expect(sql).toMatch(/'\\mw\/', 'with '/);
    expect(sql).toMatch(/'\\m\(19\|20\)\\d\\d\\M'/);
    expect(sql).toMatch(/'\[\^a-z0-9\]'/);
  });

  it('refuses different numbers and different venues before any title test', () => {
    const digits = classFn.indexOf("regexp_replace(fa, '[^0-9]'");
    const venueId = classFn.indexOf("a->>'venue_id' <> b->>'venue_id'");
    const venueName = classFn.indexOf('position(va in vb) = 0 and position(vb in va) = 0');
    const auto = classFn.indexOf("if fa = fb then return 'auto'");
    expect(digits).toBeGreaterThan(-1);
    expect(venueId).toBeGreaterThan(-1);
    expect(venueName).toBeGreaterThan(-1);
    expect(auto).toBeGreaterThan(Math.max(digits, venueId, venueName));
  });

  it('only an equal fingerprint is auto; near-matches go to review', () => {
    expect(classFn).toMatch(/if fa = fb then return 'auto'/);
    expect(classFn).toMatch(/levenshtein\(fa, fb\) <= 1[\s\S]*then\s+return 'review'/);
  });

  it('merges only the auto class and queues review pairs for upcoming events', () => {
    expect(runFn).toMatch(
      /if r\.class = 'review' then\s+if r\.start_date < now\(\) then continue; end if;\s+insert into public\.dedup_review_queue/,
    );
    expect(runFn).toMatch(/merge_entities\(p_type => 'event'/);
  });

  it('a pair a person already decided is skipped', () => {
    expect(runFn).toMatch(
      /q\.status in \('rejected', 'open'\)[\s\S]*v_blocked := v_blocked \+ 1; continue;/,
    );
  });

  it('postconditions raise on the refused cases', () => {
    for (const p of ['P3', 'P4', 'P5']) {
      expect(verify).toMatch(new RegExp(`if t is not null then raise exception '${p} failed`));
    }
  });

  it('schedules the daily job', () => {
    expect(sql).toMatch(/cron\.schedule\('event_title_variant_dedup', '17 6 \* \* \*'/);
  });
});
