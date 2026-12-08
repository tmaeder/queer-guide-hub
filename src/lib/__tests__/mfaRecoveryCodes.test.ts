import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const MIGRATION = 'supabase/migrations/99991796712710_mfa_recovery_codes.sql';
const FN = 'supabase/functions/mfa-recover/index.ts';

/** SQL with line comments removed: the header quotes what the code must do. */
const sql = readFileSync(MIGRATION, 'utf8')
  .split('\n')
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n');

function body(name: string): string {
  const start = sql.indexOf(`function public.${name}(`);
  expect(start, `${name} is defined`).toBeGreaterThan(-1);
  return sql.slice(start, sql.indexOf('$$;', start));
}

describe('two-factor recovery codes (migration)', () => {
  it('only the service role can consume a code', () => {
    expect(sql).toMatch(
      /revoke all on function public\.mfa_recovery_code_consume\(uuid, text\) from public, anon, authenticated;/,
    );
    expect(sql).toMatch(
      /grant execute on function public\.mfa_recovery_code_consume\(uuid, text\) to service_role;/,
    );
    expect(sql).not.toMatch(/mfa_recovery_code_consume\(uuid, text\) to authenticated/);
  });

  it('generating codes needs a two-factor (AAL2) session', () => {
    expect(body('mfa_recovery_codes_generate')).toMatch(
      /if coalesce\(auth\.jwt\(\)->>'aal', 'aal1'\) <> 'aal2' then\s+raise exception/,
    );
  });

  it('stores hashes only, never the codes', () => {
    const gen = body('mfa_recovery_codes_generate');
    expect(gen).toMatch(/values \(v_user, api_private\.mfa_recovery_hash\(v_user, code\)\)/);
    expect(sql).toMatch(/code_hash text not null check \(code_hash ~ '\^\[0-9a-f\]\{64\}\$'\)/);
  });

  it('refuses after 5 wrong codes in an hour, before comparing', () => {
    const c = body('mfa_recovery_code_consume');
    const limit = c.indexOf('if v_fails >= 5 then');
    expect(limit).toBeGreaterThan(-1);
    expect(c.slice(limit, limit + 60)).toMatch(/return 'rate_limited'/);
    expect(limit).toBeLessThan(c.indexOf('update public.mfa_recovery_codes'));
    expect(c).toMatch(/interval '1 hour'/);
  });

  it('a code works once', () => {
    expect(body('mfa_recovery_code_consume')).toMatch(/and used_at is null\s+returning id/);
  });

  it('no client role can read the code table', () => {
    expect(sql).toMatch(
      /revoke all on public\.mfa_recovery_codes from public, anon, authenticated;/,
    );
  });
});

describe('mfa-recover edge function', () => {
  const src = readFileSync(FN, 'utf8')
    .split('\n')
    .filter((l) => !l.trim().startsWith('//'))
    .join('\n');

  it('checks the caller before consuming, and removes factors only after an ok', () => {
    const auth = src.indexOf('admin.auth.getUser(token)');
    const consume = src.indexOf("admin.rpc('mfa_recovery_code_consume'");
    const ok = src.indexOf("if (result !== 'ok') return");
    const del = src.indexOf('admin.auth.admin.mfa.deleteFactor');
    expect(auth).toBeGreaterThan(-1);
    expect(auth).toBeLessThan(consume);
    expect(consume).toBeLessThan(ok);
    expect(ok).toBeLessThan(del);
  });

  it('consumes for the token user, never a user id from the body', () => {
    expect(src).toMatch(/p_user: user\.id/);
    expect(src).not.toMatch(/body\.(user|userId|user_id)/);
  });
});
