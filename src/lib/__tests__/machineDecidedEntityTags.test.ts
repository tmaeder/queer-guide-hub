import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Guards 99991798199113: entity tag proposals a machine can decide never
 * reach the human queue. Comment lines are stripped so the header, which
 * quotes the measured cases, cannot satisfy an assertion.
 */
const sql = readFileSync(
  join(__dirname, '../../../supabase/migrations/99991798199113_machine_decided_entity_tags.sql'),
  'utf8',
)
  .split('\n')
  .filter((l) => !/^\s*--/.test(l))
  .join('\n');

const between = (from: string, to: string) => {
  const start = sql.indexOf(from);
  expect(start, from).toBeGreaterThanOrEqual(0);
  return sql.slice(start, sql.indexOf(to, start));
};
const verdict = between('create or replace function api_private.entity_tag_machine_verdict(', '\n$$;');
const queuePatch = between("v_src := pg_get_functiondef('api_private.queue_entity_tag", '$patch$;');
const queueBlock = between("v_block constant text := $blk$BEGIN", '$blk$;');
const triggerBlock = between("v_block constant text := $blk$   ELSIF", '$blk$;');
const verify = between('do $verify$', '$verify$;');

describe('entity tag machine verdict', () => {
  it('reads the refuge-restrooms flags, unisex for gender-neutral and accessible for wheelchair', () => {
    expect(verdict).toContain("source_slug = 'refuge-restrooms'");
    expect(verdict).toMatch(/when 'gender-neutral' then 'unisex' else 'accessible'/);
    expect(verdict).toContain("v_cat = 'toilet'");
    expect(verdict).toMatch(/if v_all then return 'apply'/);
    expect(verdict).toMatch(/if not v_any then return 'reject'/);
  });

  it('applies cruising tags only from the import on cruising venues', () => {
    expect(verdict).toMatch(
      /v_cat = 'cruising' and v_slug in \('cruising', 'cruising-area'\) and v_origin = 'imported-tag' then\s+return 'apply'/,
    );
  });

  it('rejects excerpt-only rubber, sneakers and piss-play, but not sex-swing', () => {
    expect(verdict).toContain("v_origin = 'catalogue-source-copy'");
    expect(verdict).toContain('kink_filter_terms');
    expect(verdict).toMatch(/v_slug not in \('rubber', 'sneakers', 'piss-play'\)/);
    expect(verdict).toMatch(/if coalesce\(v_title, ''\) ~\* \('\\m\(' \|\| v_term \|\| '\)\\M'\) then return null/);
    expect(verdict).toContain("when 'sex-swing' then 'sex[- ]?swings?|slings?'");
  });

  it('queue_entity_tag stores a reject verdict as rejected and never overrides a human', () => {
    expect(queueBlock).toContain("entity_tag_machine_verdict(p_type,p_id,p_tag_id,p_metadata)='reject'");
    expect(queueBlock).toContain("'rejected',1,'Contradicted by source'");
    expect(queueBlock).toContain('tag_suggestions.reviewed_by IS NULL');
    expect(queueBlock).toContain("tag_suggestions.status IN ('pending','rejected')");
    expect(queueBlock).toMatch(/RETURN;\s+END IF;/);
    expect(queuePatch).toContain('anchor not found exactly once');
  });

  it('the tag writer keeps an apply verdict and closes the open proposal', () => {
    expect(triggerBlock).toContain("entity_tag_machine_verdict(v_type,NEW.id,v_id,jsonb_build_object('origin','imported-tag'))='apply'");
    expect(triggerBlock).toContain('NOT v_manual');
    expect(triggerBlock).toContain("q.status='rejected'");
    expect(triggerBlock).toContain('v_out:=array_append(v_out,v_slug)');
    expect(triggerBlock).toMatch(/SET status='auto_approved'[\s\S]*status='pending' AND reviewed_by IS NULL/);
  });

  it('postconditions assert no contradicted proposal and no contradicted live tag remains', () => {
    expect(verify).toMatch(/= 'reject';\s+if v_bad <> 0 then raise exception 'P1 failed/);
    expect(verify).toMatch(/payload#>>'\{raw,unisex\}' = 'false'[\s\S]*if v_bad <> 0 then raise exception 'P2 failed/);
    expect(verify).toContain("raise exception 'P3 failed");
    expect(verify).toContain("raise exception 'P4 failed");
  });
});
