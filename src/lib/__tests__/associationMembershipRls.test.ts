// Static guard for the association-membership privacy contract. The live
// contract test is supabase/migrations/__tests__/association_memberships_rls.sql
// (psql); this one runs in `npm test` and fails if a later edit to the migration
// widens access. Assertions run over comment-stripped SQL so the header prose,
// which quotes some of these phrases, cannot satisfy them.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The table and grants come from the first migration; the decision functions and the
// inbox view were redefined by the second. Function/view lookups take the LAST
// definition, which is the one that is live.
const FILES = [
  '99991796834374_association_memberships.sql',
  '99991796837458_association_membership_revocation.sql',
  '99991796843089_association_membership_organization.sql',
];
const strip = (raw: string) => {
  const sql = raw
    .split('\n')
    .map((l) => l.replace(/--.*$/, ''))
    .join('\n')
    .replace(/\s+/g, ' ')
    .toLowerCase();
  return sql.slice(0, sql.indexOf('do $verify$'));
};
const statements = FILES.map((f) =>
  strip(readFileSync(resolve(__dirname, '../../../supabase/migrations', f), 'utf8')),
).join(' ');

describe('association_memberships privacy contract', () => {
  it('enables and forces RLS', () => {
    expect(statements).toContain(
      'alter table public.association_memberships enable row level security',
    );
    expect(statements).toContain(
      'alter table public.association_memberships force row level security',
    );
  });

  it('revokes the default grants and gives anon nothing', () => {
    expect(statements).toContain(
      'revoke all on public.association_memberships from anon, authenticated',
    );
    expect(statements).not.toMatch(/grant [^;]* on public\.association_memberships to [^;]*anon/);
  });

  it('lets a member write only the consent column', () => {
    const grants = statements.match(
      /grant update \(([^)]*)\) on public\.association_memberships to authenticated/,
    );
    expect(
      grants?.[1]
        .split(',')
        .map((c) => c.trim())
        .sort(),
    ).toEqual(['consent_public_name', 'updated_at']);
    expect(statements).not.toMatch(
      /grant (all|insert|delete|update) on public\.association_memberships to authenticated/,
    );
  });

  it('reads own row or board only', () => {
    const policy = statements.match(/create policy association_memberships_read [^;]*;/)?.[0] ?? '';
    expect(policy).toContain('for select to authenticated');
    expect(policy).toContain('user_id = (select auth.uid()) or public.has_role_jwt(');
    const update =
      statements.match(/create policy association_memberships_own_consent [^;]*;/)?.[0] ?? '';
    expect(update).toContain('using (user_id = (select auth.uid()))');
    expect(update).toContain('with check (user_id = (select auth.uid()))');
  });

  it('gates both board functions on the admin role and keeps them from anon', () => {
    for (const fn of ['association_membership_decide', 'association_membership_list']) {
      const body = statements.slice(
        statements.lastIndexOf(`create or replace function public.${fn}`),
      );
      const head = body.slice(0, body.indexOf('$fn$;'));
      expect(head).toMatch(
        /if not public\.has_role_jwt\('admin'::public\.app_role\) then raise exception 'unauthorized'/,
      );
      expect(statements).toMatch(
        new RegExp(`revoke all on function public\\.${fn}\\([^)]*\\) from public, anon`),
      );
    }
  });

  it('enforces the revocation window inside the RPC, not only in the UI', () => {
    const fn = statements.slice(
      statements.lastIndexOf('create or replace function public.association_membership_decide'),
    );
    const body = fn.slice(0, fn.indexOf('$fn$;', fn.indexOf('$fn$') + 4));
    expect(body).toMatch(
      /v_row\.admitted_at < now\(\) - make_interval\(days => v_days\) then raise exception/,
    );
    expect(body).toContain("set status = 'revoked'");
  });

  it('keeps identity out of the inbox view', () => {
    const view = statements.slice(
      statements.lastIndexOf('create or replace view public.triage_src_association_membership'),
      statements.lastIndexOf('revoke all on public.triage_src_association_membership'),
    );
    expect(view.length).toBeGreaterThan(100);
    for (const col of ['user_id', 'email', 'display_name', 'profiles', 'organisation_name']) {
      expect(view).not.toContain(col);
    }
    expect(statements).toContain(
      'revoke all on public.triage_src_association_membership from anon, authenticated',
    );
  });

  it('ships the maintenance cron disabled and unscheduled', () => {
    const insert = statements.slice(statements.indexOf('insert into public.admin_automations'));
    expect(insert.slice(0, insert.indexOf('on conflict'))).toMatch(
      /\), false, '\{"type":"schedule"\}'/,
    );
    expect(statements).not.toContain('cron.schedule(');
  });
});
