import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const dir = resolve(__dirname, '../../../supabase/migrations');
const patch = readFileSync(
  resolve(dir, '99991797971447_translation_autoapply_slim_audit.sql'),
  'utf8',
);
const original = readFileSync(
  resolve(dir, '99991797346919_review_translation_autoapply.sql'),
  'utf8',
);
const anchor = (s: string) => s.slice(s.indexOf('$a$') + 3, s.indexOf('$a$', s.indexOf('$a$') + 3));
const replacement = (s: string) =>
  s.slice(s.indexOf('$b$') + 3, s.indexOf('$b$', s.indexOf('$b$') + 3));

describe('99991797971447_translation_autoapply_slim_audit.sql', () => {
  it('anchor matches the original definition exactly once', () => {
    const a = anchor(patch);
    expect(a.length).toBeGreaterThan(100);
    expect(original.split(a).length - 1).toBe(1);
  });

  it('replacement drops the record snapshots but keeps the changed locale', () => {
    const b = replacement(patch);
    expect(b).not.toContain("'record'");
    expect(b).toContain("'locale_value',e->col->s.locale");
    expect(b).toContain("'locale_value',coalesce(after_record,e)->col->s.locale");
    expect(b).toContain("'proposal',to_jsonb(s)");
  });

  it('aborts rather than guessing when the anchor is missing or repeated', () => {
    expect(patch).toMatch(/if v_n <> 1 then\s+raise exception/);
  });
});
