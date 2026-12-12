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

describe('phase 2: last_read_at is not readable by other participants', () => {
  const dir = path.resolve(__dirname, '../../../../supabase/migrations');
  const file = readdirSync(dir).find((f) => f.endsWith('_read_receipts_revoke_last_read_at.sql'));
  const sql = (file ? readFileSync(path.join(dir, file), 'utf8') : '')
    .split('\n')
    .filter((l) => !l.trim().startsWith('--'))
    .join('\n');

  it('exists and sorts after phase 1', () => {
    const phase1 = readdirSync(dir).find((f) => f.endsWith('_read_receipts_opt_out.sql'));
    expect(file).toBeTruthy();
    expect(phase1).toBeTruthy();
    expect(file! > phase1!).toBe(true);
  });

  it('revokes the table-wide SELECT, otherwise the column revoke does nothing', () => {
    expect(sql).toMatch(
      /revoke select on table public\.conversation_participants from authenticated;/,
    );
  });

  it('grants back every column except last_read_at', () => {
    expect(sql).toMatch(/a\.attname <> 'last_read_at'/);
    expect(sql).toMatch(
      /grant select \(%s\) on public\.conversation_participants to authenticated/,
    );
  });

  it('asserts the result rather than trusting the statements', () => {
    expect(sql).toMatch(
      /if has_column_privilege\('authenticated', 'public\.conversation_participants', 'last_read_at', 'SELECT'\) then\s+raise exception/,
    );
    expect(sql).toMatch(
      /if not has_column_privilege\('authenticated', 'public\.conversation_participants', 'receipt_read_at', 'SELECT'\) then\s+raise exception/,
    );
    expect(sql).toMatch(
      /if not has_column_privilege\('authenticated', 'public\.conversation_participants', 'last_read_at', 'UPDATE'\) then\s+raise exception/,
    );
    expect(sql).toMatch(/if v_missing is not null then\s+raise exception/);
  });
});

describe('no client code reads last_read_at from conversation_participants', () => {
  const root = path.resolve(__dirname, '../../../..');
  const files = [
    'src/hooks/useMessaging.tsx',
    'src/hooks/useRailActions.ts',
    'src/hooks/useConversationOther.ts',
  ];

  it.each(files)('%s selects no * and no last_read_at from participants', (rel) => {
    const src = readFileSync(path.join(root, rel), 'utf8');
    // Case-insensitive so untypedFrom('conversation_participants') is covered too.
    const selects = [
      ...src.matchAll(/from\('conversation_participants'\)\s*\.select\(([^)]*)\)/gi),
    ];
    if (rel === 'src/hooks/useMessaging.tsx') expect(selects.length).toBeGreaterThan(0);
    for (const m of selects) {
      expect(m[1]).not.toMatch(/\*|last_read_at/);
    }
  });
});
