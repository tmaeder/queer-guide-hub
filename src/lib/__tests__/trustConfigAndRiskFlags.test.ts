import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  RISK_REASONS,
  RISK_REASON_LABELS,
  falsePositiveRate,
  validateConfigValue,
  type TrustConfigRow,
} from '@/hooks/useTrustAdmin';

const MIGRATION = '99991796677612_trust_config_and_risk_flags';
const raw = readFileSync(
  resolve(__dirname, `../../../supabase/migrations/${MIGRATION}.sql`),
  'utf8',
);
// Comments quote phrases this test asserts on; strip them so a deleted
// statement cannot be satisfied by its own explanation.
const sql = raw
  .split('\n')
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n');

function fnBody(name: string): string {
  const start = sql.indexOf(`create or replace function public.${name}(`);
  expect(start, `${name} defined`).toBeGreaterThan(-1);
  const end = sql.indexOf('$$;', start);
  return sql.slice(start, end);
}

describe('trust config + risk flags migration', () => {
  it('every RPC checks the caller role before doing anything', () => {
    for (const name of [
      'trust_config_list',
      'trust_config_set',
      'trust_config_audit_list',
      'user_risk_flag_add',
      'user_risk_flag_resolve',
      'user_risk_flags_list',
      'trust_admin_overview',
    ]) {
      const body = fnBody(name);
      const gate = body.search(/if not public\.has_(any_)?role_jwt\(/);
      const begin = body.indexOf('begin');
      expect(gate, `${name} has a role gate`).toBeGreaterThan(begin);
      expect(body.slice(gate, gate + 400)).toMatch(/raise exception[^;]*errcode = '42501'/);
      expect(body, `${name} pins search_path`).toMatch(/set search_path = ''/);
      expect(body, `${name} is security definer`).toMatch(/security definer/);
    }
  });

  it('only admins may change rules; moderators may read and flag', () => {
    expect(fnBody('trust_config_set')).toMatch(/has_role_jwt\('admin'::public\.app_role\)/);
    expect(fnBody('trust_config_set')).not.toMatch(/moderator/);
    expect(fnBody('user_risk_flag_add')).toMatch(/'moderator'::public\.app_role/);
  });

  it('trust_config_set range-checks numbers and audits every change', () => {
    const body = fnBody('trust_config_set');
    expect(body).toMatch(/p_num < v_row\.num_min or p_num > v_row\.num_max/);
    expect(body).toMatch(/insert into public\.trust_config_audit/);
  });

  it('flags and rules are unreadable to members: RLS on, grants revoked', () => {
    for (const t of ['trust_config', 'trust_config_audit', 'user_risk_flags']) {
      expect(sql).toContain(`alter table public.${t}`);
      expect(sql).toMatch(new RegExp(`alter table public\\.${t}\\s+enable row level security`));
      expect(sql).toMatch(new RegExp(`revoke all on public\\.${t}\\s+from anon, authenticated`));
    }
    expect(sql).not.toMatch(/create policy/i);
    expect(sql).not.toMatch(/grant [a-z, ]+ on (table )?public\.(user_risk_flags|trust_config)/i);
  });

  it('every gate is seeded off', () => {
    const modeRows =
      sql.match(/'gates\.[a-z_]+', 'gates', 'mode', null, null, null, '([a-z_]+)'/g) ?? [];
    expect(modeRows.length).toBe(4);
    for (const r of modeRows) expect(r.endsWith("'off'")).toBe(true);
  });

  it('the postcondition raises on each invariant it checks', () => {
    const verify = sql.slice(sql.indexOf('do $verify$'));
    expect((verify.match(/raise exception/g) ?? []).length).toBe(5);
    expect(verify).not.toMatch(/\bwhere false\b|if \(false\)/);
  });

  it('reason codes match the CHECK constraint exactly', () => {
    const check = sql.match(/reason_code\s+text not null check \(reason_code in \(([\s\S]*?)\)\)/);
    expect(check).not.toBeNull();
    const codes = [...check![1].matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(codes.sort()).toEqual([...RISK_REASONS].sort());
    for (const r of RISK_REASONS) expect(RISK_REASON_LABELS[r]).toBeTruthy();
  });
});

describe('falsePositiveRate', () => {
  it('is null with no decisions, not 0%', () => {
    expect(falsePositiveRate({ confirmed_90d: 0, dismissed_90d: 0 })).toBeNull();
  });
  it('is dismissed over all decided', () => {
    expect(falsePositiveRate({ confirmed_90d: 3, dismissed_90d: 1 })).toBe(0.25);
  });
});

describe('validateConfigValue', () => {
  const row = { num_min: 1, num_max: 10 } as TrustConfigRow;
  it('accepts values in range including bounds', () => {
    expect(validateConfigValue(row, 1)).toBeNull();
    expect(validateConfigValue(row, 10)).toBeNull();
  });
  it('rejects out of range and non-numbers', () => {
    expect(validateConfigValue(row, 0)).toMatch(/At least 1/);
    expect(validateConfigValue(row, 11)).toMatch(/At most 10/);
    expect(validateConfigValue(row, Number.NaN)).toMatch(/number/);
  });
});
