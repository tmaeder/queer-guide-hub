import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Guards 99991796889662_cruise_is_not_a_fetish and the ladder fix beside it.
// Behaviour of the ladder itself is tested in
// supabase/functions/_shared/berlin-events-parse.test.ts (Deno).

const root = resolve(__dirname, '../../..');
const stripComments = (s: string) =>
  s
    .split('\n')
    .filter((l) => !/^\s*(--|\/\/)/.test(l))
    .join('\n');

const ladder = stripComments(
  readFileSync(resolve(root, 'supabase/functions/_shared/berlin-events-parse.ts'), 'utf8'),
);
const sql = stripComments(
  readFileSync(
    resolve(root, 'supabase/migrations/99991796889662_cruise_is_not_a_fetish.sql'),
    'utf8',
  ),
);

describe('EVENT_TYPE_LADDER: cruise before fetish', () => {
  const cruiseRung = ladder.indexOf("'cruise']");
  // The ladder's own fetish rung, after the cruise rung. Since 99991796899616 a
  // fetish-on-a-boat rung (`[BOAT_FETISH, 'fetish']`) sits before the cruise
  // rung, so the first `'fetish']` is no longer this one.
  const fetishRung = ladder.indexOf("'fetish']", cruiseRung);

  it('has a cruise rung ahead of the fetish rung', () => {
    expect(cruiseRung).toBeGreaterThan(0);
    expect(fetishRung).toBeGreaterThan(cruiseRung);
  });

  it('no longer matches the bare `cruis` stem in the fetish rung', () => {
    const fetishLine = ladder.slice(ladder.lastIndexOf('\n', fetishRung), fetishRung);
    expect(fetishLine).toMatch(/cruising\|cruisen/);
    expect(fetishLine).not.toMatch(/\|cruis\|/);
  });
});

describe('99991796889662 data repair', () => {
  const scope = sql.slice(
    sql.indexOf('create temporary table _cruise_scope'),
    sql.indexOf('create temporary table _fetish_untouched'),
  );

  it('scopes on a cruise title and leaves the cruising sense alone', () => {
    expect(scope).toContain("e.event_type = 'fetish'");
    expect(scope).toMatch(/e\.title ~\* '\\mcruises\?\\M/);
    expect(scope).toContain("not (e.title ~* 'cruising|cruisen')");
  });

  it('excludes rows with a real fetish token in their own text', () => {
    expect(scope).toMatch(/not \(\(coalesce\(e\.title[\s\S]*\\mleather\\M\|fetish/);
  });

  it('moves the type to cruise and drops only the fetish tag', () => {
    expect(sql).toContain("event_type = 'cruise'");
    expect(sql).toContain("array_remove(coalesce(e.tags, '{}'::text[]), 'fetish')");
  });

  it('raises when a postcondition fails, and never on an empty scope', () => {
    expect(sql).toMatch(/if v_bad <> 0 then\s+raise exception 'P1 failed/);
    expect(sql).toMatch(/if v_stamped <> v_scope then\s+raise exception 'P2 failed/);
    expect(sql).toMatch(/if v_bad <> 0 then\s+raise exception 'P3 failed/);
    expect(sql).toMatch(/if v_scope = 0 then\s+raise notice/);
  });
});
