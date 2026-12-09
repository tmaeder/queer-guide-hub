import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Behaviour was proven on prod in a rolled-back transaction (owner read = true,
// other user = false, upload = false, soft-deleted email = false). This guards
// the rule against a later CREATE OR REPLACE dropping a clause.
const sql = readFileSync(
  'supabase/migrations/99991796803871_mailbox_attachment_downloads.sql',
  'utf8',
)
  .split('\n')
  .filter((line) => !line.trim().startsWith('--'))
  .join('\n');
const branch = sql.slice(
  sql.indexOf("when 'mailbox-attachments' then"),
  sql.indexOf('else false end;'),
);

describe('mailbox attachment access rule', () => {
  it('is read-only for users', () => {
    expect(branch).toContain("p_action = 'read'");
  });

  it('requires the caller to own a live email named in the path', () => {
    expect(branch).toContain("split_part(p_name,'/',1) = auth.uid()::text");
    expect(branch).toContain('e.owner_id = auth.uid()');
    expect(branch).toContain('e.deleted_at is null');
    expect(branch).toContain("e.id = split_part(p_name,'/',2)::uuid");
  });

  it('keeps the worker RPCs service-role only', () => {
    for (const fn of ['mailbox_attachment_bytes_24h(uuid)', 'mailbox_attachment_orphans(int)']) {
      expect(sql).toContain(
        `revoke all on function public.${fn} from public, anon, authenticated;`,
      );
      expect(sql).toContain(`grant execute on function public.${fn} to service_role;`);
    }
  });

  it('never allows HTML or SVG in the mailbox bucket', () => {
    const check = sql.slice(sql.indexOf('add constraint private_images_r2_content_type_check'));
    const allowlist = check.slice(0, check.indexOf('else'));
    expect(allowlist).not.toMatch(/html|svg|octet-stream|zip/);
  });
});
