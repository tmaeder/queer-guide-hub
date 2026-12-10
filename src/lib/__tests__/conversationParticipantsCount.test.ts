import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// conversations.participants_count was written once at insert and never
// maintained, so every group chat created since July showed "0 members".
const MIGRATION = '99991796932321_conversation_participants_count_sync';
const sql = readFileSync(
  resolve(__dirname, `../../../supabase/migrations/${MIGRATION}.sql`),
  'utf8',
)
  .split('\n')
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n');
const chatView = readFileSync(
  resolve(__dirname, '../../components/messaging/chat/ChatView.tsx'),
  'utf8',
);

describe('conversation participants count', () => {
  it('keeps the column in step on both insert and delete', () => {
    expect(sql).toMatch(
      /create trigger trg_conversation_participants_count\s+after insert or delete on public\.conversation_participants/,
    );
    expect(sql).toMatch(/set participants_count = \(\s*select count\(\*\)::int/);
  });

  it('backfills from the real participant rows and asserts it', () => {
    expect(sql).toMatch(/update public\.conversations c\s+set participants_count = p\.n/);
    expect(sql).toMatch(/if v_bad <> 0 then\s+raise exception/);
  });

  it('the chat header counts the loaded participants first', () => {
    // `??` would stop at a stored 0 and never reach the real list.
    expect(chatView).toContain(
      'count: conv?.participants?.length || conv?.participants_count || 0',
    );
  });
});
