import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { readReceiptsEnabled } from '../readReceipts';

describe('readReceiptsEnabled', () => {
  it('is on by default', () => {
    expect(readReceiptsEnabled(null)).toBe(true);
    expect(readReceiptsEnabled(undefined)).toBe(true);
    expect(readReceiptsEnabled({})).toBe(true);
    expect(readReceiptsEnabled([])).toBe(true);
  });

  it('is off only for an explicit false', () => {
    expect(readReceiptsEnabled({ read_receipts: false })).toBe(false);
    expect(readReceiptsEnabled({ read_receipts: true })).toBe(true);
    expect(readReceiptsEnabled({ read_receipts: 'false' })).toBe(true);
  });
});

describe('read receipts migration', () => {
  const dir = path.resolve(__dirname, '../../../../supabase/migrations');
  const file = readdirSync(dir).find((f) => f.endsWith('_read_receipts_opt_out.sql'));
  const sql = (file ? readFileSync(path.join(dir, file), 'utf8') : '')
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n');

  it('exists', () => {
    expect(file).toBeTruthy();
  });

  it('freezes the shared value while the setting is off, whatever the client sends', () => {
    expect(sql).toMatch(/else\s+new\.receipt_read_at := old\.receipt_read_at;/);
  });

  it('never moves a receipt backwards', () => {
    expect(sql).toMatch(/greatest\(old\.receipt_read_at, new\.last_read_at\)/);
  });

  it('treats only an explicit false as off, matching the client', () => {
    expect(sql).toMatch(/'read_receipts' is distinct from 'false'::jsonb/);
  });

  it('fires on insert and update', () => {
    expect(sql).toMatch(/before insert or update on public\.conversation_participants/);
  });
});

describe('client reads only the shared column', () => {
  const root = path.resolve(__dirname, '../../../..');
  const chat = readFileSync(path.join(root, 'src/components/messaging/chat/ChatView.tsx'), 'utf8');
  const hook = readFileSync(path.join(root, 'src/hooks/useMessaging.tsx'), 'utf8');

  it('ChatView derives receipts from receipt_read_at, never last_read_at', () => {
    expect(chat).toContain('receipt_read_at');
    expect(chat).not.toMatch(/otherParticipant\?\.last_read_at/);
  });

  it('the participant select names its columns (no *), so last_read_at can be revoked', () => {
    const m = hook.match(/participants:conversation_participants\(([\s\S]*?)profile:/);
    expect(m).not.toBeNull();
    expect(m![1]).not.toContain('*');
    expect(m![1]).not.toContain('last_read_at');
    expect(m![1]).toContain('receipt_read_at');
  });
});
