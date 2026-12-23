import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const sql = readFileSync(
  'supabase/migrations/999917980035332_kink_legacy_tags_without_evidence.sql',
  'utf8',
).replace(/^\s*--.*$/gm, '');

describe('kink legacy tag cleanup', () => {
  it('removes only tags that are still unevidenced legacy assignments', () => {
    const upd = sql.slice(sql.indexOf('update public.events'), sql.indexOf('if found'));
    expect(upd).toContain("a.assignment_source = 'legacy'");
    expect(upd).toContain('a.evidence is null');
    expect(upd).toContain('array_remove(e.tags, r.slug)');
  });

  it('touches exactly the five reviewed (event, tag) pairs', () => {
    const list = sql.slice(
      sql.indexOf('select * from (values'),
      sql.indexOf(') v(event_id, slug)'),
    );
    expect(list.match(/::uuid, '/g)).toHaveLength(5);
  });

  it('fails the migration if any of the five survives', () => {
    expect(sql).toMatch(/if v_left <> 0 then\s*raise exception/);
  });
});
