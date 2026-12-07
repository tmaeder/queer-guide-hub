import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AUTHENTICITY_LEVEL_LABELS, uncomputedMembers } from '@/hooks/useTrustAdmin';

const MIGRATION = '99991796677616_user_authenticity_ladder';
const raw = readFileSync(
  resolve(__dirname, `../../../supabase/migrations/${MIGRATION}.sql`),
  'utf8',
);
// The header quotes the defects being fixed; strip comments so a deleted
// statement cannot be satisfied by its own explanation.
const sql = raw
  .split('\n')
  .map((l) => l.replace(/--.*$/, ''))
  .join('\n');

function fnBody(name: string): string {
  const start = sql.indexOf(`create or replace function public.${name}(`);
  expect(start, `${name} defined`).toBeGreaterThan(-1);
  const end = sql.indexOf('$$;', start);
  return sql.slice(start, end);
}

const verify = sql.slice(sql.indexOf('do $verify$'));

describe('activity-points hole', () => {
  it('revokes emit_user_activity from member roles and asserts it', () => {
    expect(sql).toMatch(
      /revoke all on function public\.emit_user_activity\([^)]*\)\s+from public, anon, authenticated/,
    );
    expect(verify).toMatch(
      /has_function_privilege\('authenticated',\s*'public\.emit_user_activity/,
    );
    expect(sql).not.toMatch(
      /grant execute on function public\.emit_user_activity\([^)]*\)[^;]*\b(authenticated|anon|public)\b/,
    );
  });
});

describe('vouch rules', () => {
  const check = fnBody('trust_vouch_check');

  it('checks every rule the plan names', () => {
    for (const reason of [
      'self',
      'blocked',
      'not_friends',
      'friendship_too_new',
      'endorser_level_too_low',
      'endorser_locked',
      'budget_exhausted',
      'endorsee_restricted',
    ]) {
      expect(check, reason).toContain(`return '${reason}'`);
    }
  });

  it('reads thresholds from trust_config, not constants', () => {
    expect(check).toContain("trust_cfg_num('vouching.min_friendship_days')");
    expect(check).toContain("trust_cfg_num('vouching.monthly_budget')");
    expect(check).toMatch(/coalesce\(v_level, 0\) < 2/);
  });

  it('is enforced by a BEFORE INSERT trigger that raises', () => {
    expect(sql).toMatch(
      /create trigger trg_user_endorsements_enforce\s+before insert on public\.user_endorsements/,
    );
    expect(fnBody('tg_user_endorsements_enforce')).toMatch(/raise exception 'vouch_rejected:%'/);
  });

  it('keys the trust event on the voucher so it dedupes, and removes it on revoke', () => {
    const body = fnBody('tg_trust_on_endorsement');
    expect(body).toMatch(/'user_endorsements', new\.endorser_id\)/);
    expect(body).not.toMatch(/'user_endorsements', null\)/);
    expect(body).toMatch(/delete from public\.user_trust_events/);
    expect(sql).toMatch(/after insert or delete on public\.user_endorsements/);
  });

  it('repairs NULL-ref events and asserts none remain', () => {
    expect(sql).toMatch(/kind = 'endorsement_received' and ref_id is null;/);
    expect(verify).toMatch(/ref_id is null;\s+if v_n <> 0 then\s+raise exception/);
  });
});

describe('computation', () => {
  const comp = fnBody('trust_compute_authenticity');
  const rec = fnBody('trust_recompute_user');

  it('only counts vouchers at level 2+ who are still friends, unblocked and unlocked', () => {
    expect(comp).toMatch(/a\.level >= 2/);
    expect(comp).toMatch(/relationship_type = 'friend' and r\.status = 'accepted'/);
    expect(comp).toMatch(/relationship_type = 'block'/);
    expect(comp).toMatch(/trust_vouch_liability l/);
  });

  it('reads every ladder threshold from config', () => {
    for (const key of [
      'ladder.l1.min_account_days',
      'ladder.l1.min_active_days',
      'ladder.l2.min_account_days',
      'ladder.l2.min_vouches',
      'ladder.l2.min_activity_score',
      'ladder.l3.min_account_days',
      'ladder.l3.min_vouches',
      'ladder.l3.min_independent_circles',
      'ladder.l3.min_verified_actions',
    ]) {
      expect(comp, key).toContain(`trust_cfg_num('${key}')`);
    }
  });

  it('requires a confirmed email for level 1', () => {
    expect(comp).toMatch(/if v_confirmed\s+and v_account_days/);
  });

  it('restricted members are always 0, before manual and freeze', () => {
    const restricted = rec.indexOf("(v_res->>'restricted')::boolean");
    const manual = rec.indexOf('v_prev.manual_level is not null');
    const freeze = rec.indexOf("v_freeze and v_mode = 'on'");
    expect(restricted).toBeGreaterThan(-1);
    expect(manual).toBeGreaterThan(restricted);
    expect(freeze).toBeGreaterThan(manual);
    expect(rec.slice(restricted, manual)).toMatch(/v_new := 0;/);
  });

  it('a freeze can only hold the level, never raise it', () => {
    expect(rec).toMatch(/v_new := least\(v_comp, coalesce\(v_prev\.level, 0\)\);/);
  });
});

describe('liability', () => {
  const eff = fnBody('tg_user_risk_flags_effects');
  it('locks vouchers only on confirmed identity-fraud flags, and lifts it on reversal', () => {
    expect(eff).toMatch(
      /new\.status = 'confirmed'\s+and new\.reason_code in \('fake_profile','scam','bot','ban_evasion','impersonation'\)/,
    );
    expect(eff).toMatch(
      /elsif old\.status = 'confirmed' then\s+delete from public\.trust_vouch_liability/,
    );
    expect(eff).toContain("trust_cfg_num('vouching.liability_lock_days')");
  });
});

describe('exposure', () => {
  it('compute and recompute are not reachable by members', () => {
    for (const fn of [
      'trust_compute_authenticity(uuid)',
      'trust_recompute_user(uuid)',
      'trust_vouch_check(uuid, uuid)',
    ]) {
      expect(sql).toContain(`revoke all on function public.${fn}`);
    }
    expect(sql).not.toMatch(
      /grant execute on function public\.trust_(compute_authenticity|recompute_user|vouch_check)[^;]*authenticated/,
    );
  });

  it('members read only their own authenticity row', () => {
    expect(sql).toMatch(
      /create policy user_authenticity_owner_read on public\.user_authenticity\s+for select to authenticated\s+using \(\(select auth\.uid\(\)\) = user_id\)/,
    );
    expect(sql).not.toMatch(/grant select on public\.user_authenticity to anon/);
  });

  it('manual level is admin-only', () => {
    const body = fnBody('trust_set_manual_level');
    expect(body).toMatch(
      /if not public\.has_role_jwt\('admin'::public\.app_role\) then\s+raise exception/,
    );
  });
});

describe('schedule', () => {
  it('registers the cron and the registry row, and asserts the cron exists', () => {
    expect(sql).toMatch(/'user_authenticity_recompute',\s+'37 \* \* \* \*'/);
    expect(sql).toMatch(/"function":"run_user_authenticity_recompute"/);
    expect(verify).toMatch(
      /jobname = 'user_authenticity_recompute';\s+if v_n <> 1 then\s+raise exception/,
    );
  });
});

describe('helpers', () => {
  it('labels all four levels', () => {
    expect(Object.keys(AUTHENTICITY_LEVEL_LABELS)).toEqual(['0', '1', '2', '3']);
  });
  it('uncomputedMembers never goes negative', () => {
    expect(uncomputedMembers({ members: 10, computed: 4 })).toBe(6);
    expect(uncomputedMembers({ members: 3, computed: 5 })).toBe(0);
  });
});
