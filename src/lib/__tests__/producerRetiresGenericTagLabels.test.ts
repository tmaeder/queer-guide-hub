import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 99991798223607: queue_entity_tag writes generic imported labels
 * (lgbtq, queer, queer-friendly ...) as superseded instead of pending, so the
 * 15-minute retirement job no longer churns them through the review queue.
 * Comment lines are stripped so the header cannot satisfy an assertion.
 */
const sql = readFileSync(
  join(__dirname, '../../../supabase/migrations/99991798223607_producer_retires_generic_tag_labels.sql'),
  'utf8',
)
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');
const block = sql.slice(sql.indexOf('$blk$'), sql.lastIndexOf('$blk$'));
const verify = sql.slice(sql.indexOf('do $verify$'), sql.indexOf('$verify$;'));

describe('producer retires generic tag labels', () => {
  it('reuses the job classifier, limited to the two premise groups', () => {
    expect(block).toContain('api_private.tag_proposal_group(');
    expect(block).toMatch(/IN \('generic_label','queer_friendly'\)/);
    expect(block).not.toMatch(/type_redundant|location_label|ownership_claim|unmapped/);
  });

  it('writes superseded with the job policy and never overwrites an existing row', () => {
    expect(block).toContain("'superseded'");
    expect(block).toContain("'tag_proposal_group:v1:'||g");
    expect(block).toMatch(/ON CONFLICT \(entity_id,entity_type,suggested_tag_name\) DO NOTHING;\s*RETURN;/);
    expect(block).not.toMatch(/DO UPDATE/);
  });

  it('respects held flags and the job kill switches', () => {
    expect(block).toContain("'manual_hold'");
    expect(block).toContain("'human_reviewed'");
    expect(block).toMatch(/'review_automatic_resolution','review_tag_proposal_groups'\) AND NOT a\.enabled/);
  });

  it('is inserted before the existing import checks and verified in order', () => {
    expect(sql).toContain('execute replace(v_src, v_anchor, v_block || v_anchor)');
    expect(verify).toMatch(/if position\('DO NOTHING' in v_src\) = 0 then\s*raise exception/);
    expect(verify).toMatch(/entity_tag_machine_verdict' in v_src\) > position/);
  });
});
