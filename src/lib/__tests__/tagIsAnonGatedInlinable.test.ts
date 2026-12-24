import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// tag_is_anon_gated is the per-row anon RLS predicate on unified_tags. A SET
// clause stops Postgres inlining it, and the glossary then times out for anon
// (99991798130022). Any later definition or ALTER must not bring one back.
const DIR = join(__dirname, '../../../supabase/migrations');
const FIX = '99991798130022';

const stripComments = (s: string) => s.replace(/--[^\n]*/g, '');

describe('tag_is_anon_gated stays inlinable', () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort();

  it('the fix migration resets search_path', () => {
    const f = files.find((x) => x.startsWith(FIX));
    expect(f).toBeDefined();
    expect(stripComments(readFileSync(join(DIR, f!), 'utf8'))).toMatch(
      /alter function public\.tag_is_anon_gated\(boolean, text\) reset search_path;/,
    );
  });

  it('no later migration gives it a SET clause', () => {
    for (const f of files.filter((x) => x > FIX + '_')) {
      const sql = stripComments(readFileSync(join(DIR, f), 'utf8'));
      for (const stmt of sql.split(/;\s*\n/)) {
        if (!/tag_is_anon_gated/.test(stmt)) continue;
        if (/(create|alter)\s+(or\s+replace\s+)?function\s+(public\.)?tag_is_anon_gated/i.test(stmt)) {
          expect(stmt, `${f} sets a GUC on tag_is_anon_gated`).not.toMatch(/\bset\s+\w+\s*(=|to)/i);
        }
      }
    }
  });
});
