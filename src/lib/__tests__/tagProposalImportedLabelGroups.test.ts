import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 20261219143252: imported-label tag proposals with no entity_tag_rules
 * row are either retired by group (redundant type, generic, ownership claim,
 * place name) or handed to the review automation. Comment lines are stripped so
 * the header cannot satisfy an assertion.
 */
const sql = readFileSync(
  join(
    __dirname,
    '../../..',
    'supabase/migrations/20261219143252_tag_proposal_imported_label_groups.sql',
  ),
  'utf8',
)
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');
const classifier = sql.slice(
  sql.indexOf('create or replace function api_private.tag_proposal_group'),
  sql.indexOf('$fn$;'),
);
const contextPatch = sql.slice(
  sql.indexOf("pg_get_functiondef('api_private.tag_review_automation_context"),
  sql.indexOf('do $verify$'),
);
const verify = sql.slice(sql.indexOf('do $verify$'));

describe('imported tag labels without a rule', () => {
  it('never classifies a sensitive or adult tag, and checks that before any new group', () => {
    const guard = classifier.indexOf('when t.is_sensitive or t.is_adult then null');
    expect(guard).toBeGreaterThan(0);
    for (const g of ["'generic_label'", "'ownership_claim'", "'location_label'"]) {
      expect(classifier.indexOf(g)).toBeGreaterThan(guard);
    }
    expect(verify).toMatch(
      /is not null and \(t\.is_sensitive or t\.is_adult\)\) then\s+raise exception/,
    );
  });

  it('retires a venue type label only when it restates the venue category', () => {
    expect(classifier).toContain(
      "(v.category::text = 'bar'        and t.slug in ('bar','gay-bar','lgbtq-bar','beverage'))",
    );
    expect(classifier).toContain(
      "(v.category::text = 'cafe'       and t.slug in ('cafe','coffee'))",
    );
    expect(classifier).toContain(
      "left join public.venues v on s.entity_type = 'venue' and v.id = s.entity_id",
    );
  });

  it('keeps the rule arm and adds the imported-label arm, patched in place once', () => {
    expect(sql).not.toMatch(
      /create or replace function api_private\.tag_review_automation_context/i,
    );
    expect(contextPatch).toContain(
      "v_from text := 'and exists(select 1 from public.entity_tag_rules r where r.tag_id=t.id)'",
    );
    expect(contextPatch).toContain("api_private.tag_proposal_group(s) is null))'");
    expect(contextPatch).toMatch(/<> 1 then\s+raise exception/);
    expect(contextPatch).toContain('execute replace(v_src, v_from, v_to)');
  });

  it('gives the retirement job a reason for every new group', () => {
    for (const g of ['generic_label', 'ownership_claim', 'location_label']) {
      expect(sql).toContain(`when '${g}'`);
      expect(verify).toContain(`'''${g}'''`);
    }
  });
});
