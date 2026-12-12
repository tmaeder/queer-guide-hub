import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Guards 99991797091265_cruise_list_past_and_search: the archive mode and the
// free-text query on list_cruises. Comment lines are stripped, because the
// header quotes the very things asserted here.

const sql = readFileSync(
  resolve(__dirname, '../../../supabase/migrations/99991797091265_cruise_list_past_and_search.sql'),
  'utf8',
)
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');

const start = sql.indexOf('create or replace function public.list_cruises(');
const fn = sql.slice(start, sql.indexOf('$fn$;', start));
const verify = sql.slice(sql.indexOf('do $verify$'));

describe('list_cruises past mode and search', () => {
  it('drops the old signature instead of leaving an overload', () => {
    expect(
      sql.indexOf(
        'drop function if exists public.list_cruises(date, date, text, text, text, uuid, int, int, boolean, int, int);',
      ),
    ).toBeGreaterThan(-1);
    expect(sql.indexOf('drop function')).toBeLessThan(start);
    expect(verify).toMatch(
      /proname = 'list_cruises'[\s\S]*?<> 1 then\s+raise exception 'P1 failed/,
    );
  });

  it('adds p_past and p_q with safe defaults', () => {
    expect(fn).toContain('p_past            boolean default false');
    expect(fn).toContain('p_q               text    default null');
  });

  it('keeps running as the caller', () => {
    expect(fn).toMatch(/security invoker/);
    expect(fn).not.toMatch(/security definer/);
  });

  it('past mode admits only ended sailings and sorts newest first', () => {
    expect(fn).toContain('and (not q.past or coalesce(e.end_date, e.start_date) < current_date)');
    expect(fn).toMatch(/case when \(select past from q\) then b\.start_date end desc/);
    expect(fn).toMatch(/case when not \(select past from q\) then b\.start_date end asc/);
    expect(fn).toContain('order by b.rn)');
  });

  it('searches title, ship, line, operator and ports, with a trimmed and capped term', () => {
    expect(fn).toContain("nullif(left(btrim(coalesce(p_q, '')), 100), '')");
    for (const col of ['e.title', 's.ship_name', 's.cruise_line', 'o.name', 'c.name']) {
      expect(fn).toContain(`${col} ilike '%' || q.term || '%'`);
    }
    // Port names follow merges to the surviving city.
    expect(fn).toMatch(
      /from public\.cruise_ports p\s+join public\.cities c0 on c0\.id = p\.city_id\s+join public\.cities c on c\.id = coalesce\(c0\.duplicate_of_id, c0\.id\)\s+where p\.event_id = e\.id and c\.name ilike/,
    );
  });

  it('grants the new signature to anon and checks it', () => {
    const sig =
      'public.list_cruises(date, date, text, text, text, uuid, int, int, boolean, int, int, boolean, text)';
    expect(sql).toContain(`revoke all on function ${sig} from public;`);
    expect(sql).toContain(
      `grant execute on function ${sig}\n  to anon, authenticated, service_role;`,
    );
    expect(verify).toMatch(/has_function_privilege\('anon'/);
  });

  it('verifies the archive is ended-only and newest first', () => {
    expect(verify).toMatch(/>= current_date then\s+raise exception 'P3 failed/);
    expect(verify).toMatch(/v_cur > v_prev then\s+raise exception 'P3 failed/);
  });
});
