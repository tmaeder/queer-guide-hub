import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const strip = (p: string) =>
  readFileSync(p, 'utf8')
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n');

describe('recovery-code alerts (99991796753016)', () => {
  const sql = strip('supabase/migrations/99991796753016_mfa_recovery_alerts.sql');

  it('widens the event list from the LIVE constraint, never a hand-written list', () => {
    expect(sql).toMatch(/pg_get_constraintdef\(oid\) into v_def/);
    expect(sql).toMatch(/regexp_matches\(v_def/);
    expect(sql).toMatch(
      /v_vals \|\| array\['MFA_RECOVERY_CODE_USED', 'MFA_RECOVERY_RATE_LIMITED'\]/,
    );
    expect(sql).not.toMatch(/'LOGIN_SUCCESS'\s*,\s*'LOGIN_FAILED'/);
  });

  it('logs and emails on a successful use, and logs a rate limit', () => {
    const consume = sql.slice(sql.indexOf('function public.mfa_recovery_code_consume('));
    const ok = consume.indexOf("return 'ok'");
    expect(consume.lastIndexOf('notify_mfa_recovery_used', ok)).toBeGreaterThan(-1);
    expect(consume.lastIndexOf("'MFA_RECOVERY_CODE_USED'", ok)).toBeGreaterThan(-1);
    const limited = consume.indexOf("return 'rate_limited'");
    expect(consume.lastIndexOf("'MFA_RECOVERY_RATE_LIMITED'", limited)).toBeGreaterThan(-1);
  });

  it('keeps consume service_role only', () => {
    expect(sql).toMatch(
      /revoke all on function public\.mfa_recovery_code_consume\(uuid, text\) from public, anon, authenticated;/,
    );
  });

  it('the email has a discreet form', () => {
    const fn = sql.slice(sql.indexOf('api_private.notify_mfa_recovery_used('));
    expect(fn).toMatch(/discreet_notifications/);
    expect(fn).toMatch(/noreply@kampa\.app/);
  });
});

describe('match chats disappear by default (99991796753098)', () => {
  const sql = strip('supabase/migrations/99991796753098_match_chats_disappear_by_default.sql');

  it('sets 7 days on new match threads only, and never overrides a chosen value', () => {
    expect(sql).toMatch(
      /if NEW\.conversation_type = 'match' and NEW\.message_ttl_seconds is null then\s+NEW\.message_ttl_seconds := 604800;/,
    );
    expect(sql).toMatch(/before insert on public\.conversations/);
    expect(sql).not.toMatch(/update public\.conversations/i);
  });
});
