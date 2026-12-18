import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 20261218133835: observance links auto-link on a title that names the
 * day (any date), or a description that names it inside the window, and the
 * same predicate drives the linkers' insert and their nightly demotion.
 * Comment lines are stripped so the header, which quotes the rule, cannot
 * satisfy an assertion about the statements.
 */
const root = join(__dirname, '../../..');
const code = (s: string) =>
  s
    .split('\n')
    .filter((l) => !/^\s*--/.test(l))
    .join('\n');
const sql = code(
  readFileSync(
    join(
      root,
      'supabase/migrations/20261218133835_observance_link_title_and_dated_description.sql',
    ),
    'utf8',
  ),
);
const between = (a: string, b: string) => sql.slice(sql.indexOf(a), sql.indexOf(b, sql.indexOf(a)));
const qualified = between('function public.observance_term_qualified', '$fn$;');
const qualifies = between('function public.observance_link_qualifies', '$fn$;');
const patch = between('do $patch$', 'end $patch$');
const backfill = between('do $backfill$', 'end $backfill$');
const verify = between('do $verify$', 'end $verify$');

describe('observance link rule', () => {
  it('keeps the old arm and adds title-any-date and dated-description arms', () => {
    expect(qualifies).toContain('(p_title_term is not null and coalesce(p_date_sig, false))');
    expect(qualifies).toMatch(
      /p_title_term is not null and p_title_term not like 'source:%'\s+and not public\.observance_term_qualified\(p_title, p_title_term\)/,
    );
    expect(qualifies).toMatch(
      /p_desc_term is not null and coalesce\(p_date_sig, false\)\s+and not public\.observance_term_qualified\(p_desc, p_desc_term\)/,
    );
  });

  it('refuses a term inside another observance name', () => {
    for (const q of ['disability', 'black', 'african', 'nonbinary', 'mini']) {
      expect(qualified).toContain(q);
    }
    // the term is regex-escaped: "LGBTQ+ History Month" contains a quantifier
    expect(qualified).toContain('regexp_replace(p_term');
  });

  it('patches insert and demotion of both linkers with the same predicate', () => {
    expect(patch).toContain('run_observance_news_link(text,timestamp with time zone)');
    expect(patch).toContain('run_observance_link(text,timestamp with time zone)');
    expect(patch).toMatch(/<> 1 then\s+raise exception/);
    expect(patch.match(/public\.observance_link_qualifies\(s\.link_title/g)).toHaveLength(2);
    expect(sql).not.toMatch(/create or replace function public\.run_observance/i);
  });

  it('rejects before linking, and never links the rows left in review', () => {
    expect(backfill.indexOf("status = 'rejected'")).toBeLessThan(
      backfill.indexOf("status = 'linked'"),
    );
    expect(backfill).toContain('not (nx.id = any(v_leave))');
    expect(backfill.match(/'[0-9a-f-]{36}'/g)).toHaveLength(15);
  });

  it('verifies the end state and raises on each failure', () => {
    for (const p of ['P1:', 'P2:', 'P3:', 'P4:']) expect(verify).toContain(p);
    expect(verify.match(/raise exception/g)?.length).toBeGreaterThanOrEqual(6);
    expect(verify).toContain("'Happy Disability Pride Month 2026'");
    // P3 runs twice (news, events): one surviving copy must not satisfy this.
    expect(verify.match(/if v_bad <> 0 then raise exception 'P3/g)).toHaveLength(2);
  });
});
