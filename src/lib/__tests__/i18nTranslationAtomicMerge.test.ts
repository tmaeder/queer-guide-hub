import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// Guards 99991797066841: applySuggestion('translation') merges one locale into
// <table>.<field>_i18n through apply_i18n_translation (a single `||` UPDATE)
// instead of read-merge-write, which let concurrent locales drop each other.

const root = resolve(__dirname, '../../..');
const MIGRATION = '99991797066841_i18n_translation_atomic_merge';
const sql = readFileSync(resolve(root, `supabase/migrations/${MIGRATION}.sql`), 'utf8');
const helper = readFileSync(resolve(root, 'supabase/functions/_shared/ai-suggestions.ts'), 'utf8');

// Header comments quote the old behaviour, so assert on code only.
const sqlCode = sql
  .split('\n')
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n');
const fnBody = sqlCode.slice(sqlCode.indexOf('as $fn$'), sqlCode.indexOf('$fn$;'));

function helperWhitelist(): Record<string, string[]> {
  const block = helper.slice(helper.indexOf('const TRANSLATION_FIELDS'));
  const out: Record<string, string[]> = {};
  for (const m of block.slice(0, block.indexOf('}')).matchAll(/(\w+): new Set\(\[([^\]]*)\]\)/g)) {
    out[m[1]] = [...m[2].matchAll(/'(\w+)'/g)].map((x) => x[1]).sort();
  }
  return out;
}

function sqlWhitelist(): Record<string, string[]> {
  const m = fnBody.match(/v_allowed constant jsonb := '(\{[\s\S]*?\})'::jsonb/);
  if (!m) throw new Error('v_allowed literal not found');
  const parsed = JSON.parse(m[1]) as Record<string, string[]>;
  return Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, [...v].sort()]));
}

describe('atomic i18n translation merge', () => {
  it('the SQL whitelist equals TRANSLATION_FIELDS in the helper', () => {
    const fromHelper = helperWhitelist();
    expect(Object.keys(fromHelper).length).toBeGreaterThanOrEqual(10);
    expect(sqlWhitelist()).toEqual(fromHelper);
  });

  it('merges with || in a single UPDATE, and does not touch updated_at', () => {
    expect(fnBody).toMatch(
      /update public\.%I\s+set %I = case when jsonb_typeof\(%I\) = ''object''/,
    );
    expect(fnBody).toContain('|| jsonb_build_object($1::text, $2::text)');
    expect(fnBody).not.toMatch(/updated_at/);
  });

  it('checks the whitelist before building the identifier', () => {
    const check = fnBody.indexOf('v_allowed -> p_table ? p_field');
    const exec = fnBody.indexOf('execute format');
    expect(check).toBeGreaterThan(-1);
    expect(exec).toBeGreaterThan(check);
  });

  it('raises when no row matched, instead of reporting success', () => {
    expect(fnBody).toMatch(/if v_rows = 0 then\s+raise exception/);
  });

  it('is executable by service_role only', () => {
    expect(sqlCode).toMatch(
      /revoke all on function public\.apply_i18n_translation\(text, uuid, text, text, text\) from public, anon, authenticated;/,
    );
    expect(sqlCode).toMatch(
      /grant execute on function public\.apply_i18n_translation\(text, uuid, text, text, text\) to service_role;/,
    );
    expect(sqlCode).not.toMatch(/grant execute[^;]*to [^;]*(anon|authenticated)/);
  });

  it('the helper calls the RPC and no longer reads or writes the column itself', () => {
    const start = helper.indexOf("case 'translation':");
    const branch = helper.slice(start, helper.indexOf('case ', start + 10));
    expect(branch).toContain("client.rpc('apply_i18n_translation'");
    const code = branch
      .split('\n')
      .filter((l) => !l.trim().startsWith('//'))
      .join('\n');
    expect(code).not.toMatch(/\.from\(/);
    expect(code).not.toMatch(/\.update\(/);
    expect(code).not.toMatch(/updated_at/);
  });
});
