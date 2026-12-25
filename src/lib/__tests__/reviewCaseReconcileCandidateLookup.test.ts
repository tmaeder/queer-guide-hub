import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  'supabase/migrations/99991798213112_review_case_reconcile_candidate_lookup.sql',
  'utf8',
).replace(/^\s*--.*$/gm, '');

// E'' literal of a declared variable, unescaped to the text it matches.
const literal = (name: string) => {
  const m = sql.match(new RegExp(`${name} text := E'((?:[^']|'')*)';`));
  if (!m) throw new Error(`${name} not found`);
  return m[1].replace(/''/g, "'").replace(/\\n/g, '\n');
};

describe('review_case_reconcile candidate lookup', () => {
  const oldHead = literal('v_old_head');
  const oldTail = literal('v_old_tail');
  const newHead = literal('v_new_head');
  const newTail = literal('v_new_tail');
  const patched = `x\n${oldHead} and y${oldTail}\nz`
    .replace(oldHead, newHead)
    .replace(oldTail, newTail);

  it('removes the whole-view anti-join', () => {
    expect(oldHead).toContain('left join public.%I current_item');
    expect(patched).not.toContain('current_item');
  });

  it('reads the source view only for candidate ids', () => {
    expect(patched).toContain('with cand as materialized (');
    expect(patched).toContain('v.id = any(array(select item_id from cand))');
    expect(patched).toContain('where not exists (select 1 from live where live.id=cand.item_id)');
    // format() still takes exactly one view name
    expect(patched.match(/%I/g)).toHaveLength(1);
  });

  it('keeps the batch limit and the row lock', () => {
    expect(patched).toContain('order by c.id limit $2 for update of c skip locked');
  });

  it('patches the live definition instead of restating it, and refuses a missed anchor', () => {
    expect(sql).not.toMatch(/create or replace function/i);
    expect(sql).toContain('execute replace(replace(v_src, v_old_head, v_new_head), v_old_tail, v_new_tail)');
    expect(sql).toMatch(/<> 1[\s\S]*?raise exception 'reconcile_completed_record_cases: selector anchors/);
  });

  it('verifies the result after applying', () => {
    const verify = sql.slice(sql.indexOf('do $verify$'));
    expect(verify).toMatch(/position\('current_item' in v_src\) > 0 then\s+raise exception/);
    expect(verify).toContain("position('review_case_reconcile'' and not enabled' in v_src) = 0");
  });
});
