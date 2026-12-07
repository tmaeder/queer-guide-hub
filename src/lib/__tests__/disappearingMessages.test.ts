import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const MIGRATION = 'supabase/migrations/99991796683686_disappearing_messages.sql';
const sql = readFileSync(MIGRATION, 'utf8')
  .split('\n')
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n');
const fn = (name: string) => {
  const start = sql.indexOf(`function public.${name}(`);
  expect(start, `${name} defined`).toBeGreaterThan(-1);
  return sql.slice(start, sql.indexOf('$$;', start) + 3);
};

describe('disappearing messages migration', () => {
  it('hides expired rows in the SELECT policy, not only in the purge', () => {
    const policy = sql.slice(sql.indexOf('create policy "Enhanced message privacy"'));
    expect(policy.slice(0, policy.indexOf(');'))).toMatch(
      /\(expires_at is null or expires_at > now\(\)\)\s+and exists/,
    );
  });

  it('stamps expires_at on insert from the conversation timer, overriding the client', () => {
    expect(sql).toMatch(
      /create trigger trg_messages_stamp_expiry\s+before insert on public\.messages/,
    );
    expect(fn('messages_stamp_expiry')).toMatch(/NEW\.expires_at := case/);
  });

  it('keeps expires_at on edit', () => {
    const guard = sql.slice(sql.indexOf('function public.messages_guard_update()'));
    expect(guard.slice(0, guard.indexOf('$function$;'))).toContain(
      'NEW.expires_at := OLD.expires_at;',
    );
  });

  it('refuses a direct write of the timer', () => {
    expect(fn('conversations_guard_message_ttl')).toMatch(
      /raise exception 'message_ttl_rpc_only' using errcode = '42501'/,
    );
    expect(sql).toMatch(/before update of message_ttl_seconds on public\.conversations/);
  });

  it('lets only group admins change a group timer and nobody change a system thread', () => {
    const rpc = fn('set_conversation_message_ttl');
    expect(rpc).toMatch(
      /v_type = 'group' and not coalesce\(v_admin, false\) then\s+raise exception/,
    );
    expect(rpc).toMatch(/v_type = 'system' then\s+raise exception/);
    expect(rpc).toMatch(/'kind', 'message_ttl'/);
  });

  it('keeps the purge private and scheduled', () => {
    expect(sql).toMatch(
      /revoke all on function public\.purge_expired_messages\(integer\) from public, anon, authenticated;/,
    );
    expect(sql).toMatch(/cron\.schedule\('purge_expired_messages', '\*\/5 \* \* \* \*'/);
    expect(sql).toMatch(
      /foreign key \(reply_to_id\) references public\.messages\(id\) on delete set null/,
    );
  });
});
