import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const MIGRATION = '99991796492269_friends_only_online_status';
const raw = readFileSync(
  resolve(__dirname, `../../../supabase/migrations/${MIGRATION}.sql`),
  'utf8',
);
// Comments quote what must not happen; assert over executable SQL only.
const sql = raw
  .split('\n')
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n');
const statements = sql.slice(0, sql.indexOf('do $verify$'));

describe('friends-only online status migration', () => {
  it('closes the heartbeat table to every client role', () => {
    expect(statements).toMatch(
      /alter table public\.user_online_heartbeat enable row level security/,
    );
    expect(statements).toMatch(
      /revoke all on table public\.user_online_heartbeat from public, anon, authenticated/,
    );
    expect(statements).not.toMatch(/create policy/i);
    expect(statements).not.toMatch(/grant [a-z, ]+ on (table )?public\.user_online_heartbeat/i);
  });

  it('lets only signed-in users call the two functions', () => {
    for (const fn of ['touch_online_heartbeat', 'get_online_friends']) {
      expect(statements).toContain(`revoke all on function public.${fn}() from public, anon;`);
      expect(statements).toContain(`grant execute on function public.${fn}() to authenticated;`);
    }
  });

  it('returns only accepted friends who opted in and beat in the last 2 minutes', () => {
    const fn = statements.slice(statements.indexOf('function public.get_online_friends()'));
    expect(fn).toMatch(/ur\.relationship_type = 'friend'/);
    expect(fn).toMatch(/ur\.status = 'accepted'/);
    expect(fn).toMatch(/interval '2 minutes'/);
    expect(fn).toMatch(/presence_visibility ->> 'to_friends'/);
    // Ids only: no timestamp ever leaves the server.
    expect(fn).toMatch(/returns table \(user_id uuid\)/);
  });

  it('writes a heartbeat only for users who opted in, and clears it otherwise', () => {
    const fn = statements.slice(
      statements.indexOf('function public.touch_online_heartbeat()'),
      statements.indexOf('function public.get_online_friends()'),
    );
    expect(fn).toMatch(/presence_visibility ->> 'to_friends'/);
    expect(fn).toMatch(/delete from public\.user_online_heartbeat where user_id = v_uid/);
  });

  it('verify block raises on each failed postcondition', () => {
    const verify = sql.slice(sql.indexOf('do $verify$'));
    expect(verify.match(/raise exception/g)?.length).toBeGreaterThanOrEqual(5);
  });
});
