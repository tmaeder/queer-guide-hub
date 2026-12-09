import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';

const file = readdirSync('supabase/migrations').find((f) =>
  f.endsWith('_backup_key_and_encrypted_vault.sql'),
)!;
const sql = readFileSync(`supabase/migrations/${file}`, 'utf8')
  .split('\n')
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n');

describe('backup key + vault migration', () => {
  it('exists', () => expect(file).toBeTruthy());

  it('keeps wraps owner-only and away from anon', () => {
    expect(sql).toMatch(
      /revoke all on public\.e2ee_backup_keys, public\.e2ee_backup_key_passkey_wraps from public, anon;/,
    );
    for (const t of ['e2ee_backup_keys', 'e2ee_backup_key_passkey_wraps']) {
      expect(sql).toMatch(
        new RegExp(
          `on public\\.${t}\\s+for all to authenticated\\s+using \\(user_id = \\(select auth\\.uid\\(\\)\\)\\)\\s+with check \\(user_id = \\(select auth\\.uid\\(\\)\\)\\)`,
        ),
      );
    }
  });

  it('refuses a passphrase wrap with fewer than 600,000 PBKDF2 rounds', () => {
    expect(sql).toMatch(/\(passphrase_wrap->>'iter'\)::int >= 600000/);
  });

  it('never lets an encrypted document sit on a shared trip', () => {
    expect(sql).toMatch(
      /e2ee_version = 1 and e2ee_key is not null and e2ee_iv is not null and trip_id is null/,
    );
  });
});
