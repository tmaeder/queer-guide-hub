import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const MIGRATION = '99991796982096_inbox_delete_read_alerts';
const raw = readFileSync(join(process.cwd(), 'supabase/migrations', `${MIGRATION}.sql`), 'utf8');
// Comments quote the rules; assert against the statements only.
const sql = raw.replace(/--[^\n]*/g, '');
const fnBody = (name: string) => {
  const start = sql.indexOf(`create or replace function public.${name}`);
  const end = sql.indexOf('$function$;', start);
  expect(start).toBeGreaterThan(-1);
  return sql.slice(start, end);
};

describe(`${MIGRATION}`, () => {
  it('single delete only removes READ rows and never sos', () => {
    const body = fnBody('delete_inbox_alert');
    expect(body).toMatch(
      /delete from public\.notifications\s+where id = v_id and user_id = v_uid and read and type <> 'sos'/,
    );
    expect(body).toMatch(
      /delete from public\.group_notifications\s+where id = v_id and user_id = v_uid and read_at is not null/,
    );
    expect(body.match(/created_at <= v_seen/g)?.length).toBe(2);
    expect(body).toMatch(/if v_n = 0 then\s+raise exception/);
  });

  it('bulk delete spares sos and chat notifications and only hides seen likes/comments', () => {
    const body = fnBody('delete_read_alerts');
    expect(body).toMatch(
      /where user_id = v_uid and read and type not in \('sos', 'dm', 'message'\)/,
    );
    expect(body).toMatch(/read_at is not null/);
    expect(body.match(/created_at <= v_seen/g)?.length).toBe(2);
  });

  it('both RPCs are definer, authenticated-only', () => {
    expect(sql).toMatch(
      /revoke all on function public\.delete_inbox_alert\(text\) from public, anon/,
    );
    expect(sql).toMatch(/revoke all on function public\.delete_read_alerts\(\) from public, anon/);
    expect(sql.match(/security definer/g)?.length).toBe(2);
  });

  it('members cannot insert dismissals directly — only through the read-checking RPC', () => {
    expect(sql).toMatch(
      /revoke all on public\.inbox_dismissed_items from public, anon, authenticated/,
    );
    expect(sql).toMatch(/grant select, delete on public\.inbox_dismissed_items to authenticated/);
    expect(sql).not.toMatch(/for insert to authenticated/);
  });

  it('patches the feed to hide dismissed likes AND comments, and verifies it', () => {
    expect(sql).toContain("dis.item_id = ''like_'' || pl.id::text");
    expect(sql).toContain("dis.item_id = ''comment_'' || pco.id::text");
    const verify = sql.slice(sql.indexOf('do $verify$'));
    expect(verify).toMatch(/raise exception 'get_inbox_feed does not hide dismissed likes'/);
    expect(verify).toMatch(/raise exception 'get_inbox_feed does not hide dismissed comments'/);
  });
});
