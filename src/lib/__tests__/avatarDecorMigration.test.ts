import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Guards avatar_decor: the only server path that decides whether a member's
 * flags or hanky pin may appear on their avatar for the current viewer.
 * Text check over comment-stripped SQL.
 */
const dir = join(process.cwd(), 'supabase', 'migrations');
const file = readdirSync(dir).find((f) => f.endsWith('_avatar_decor.sql'));
const raw = file ? readFileSync(join(dir, file), 'utf8') : '';
const sql = raw
  .split('\n')
  .map((l) => l.replace(/\s--.*$/, '').replace(/^--.*$/, ''))
  .join('\n');
const fn = sql.slice(
  sql.indexOf('function public.avatar_decor('),
  sql.indexOf('revoke all on function public.avatar_decor'),
);

describe('avatar_decor migration', () => {
  it('exists and the function slice is non-empty', () => {
    expect(file).toBeDefined();
    expect(fn.length).toBeGreaterThan(800);
  });

  it('is a definer with an empty search_path', () => {
    expect(fn).toMatch(/security definer/);
    expect(fn).toMatch(/set search_path to ''/);
  });

  it('caps the input at 100 ids', () => {
    expect(fn).toMatch(/\(p_user_ids\)\[1:100\]/);
  });

  it('hides everything across a block in either direction', () => {
    expect(fn).toMatch(/relationship_type = 'block'/);
    expect(fn).toMatch(/ur\.user_id = t\.user_id and ur\.target_user_id = v\.id/);
    expect(fn).toMatch(/ur\.user_id = v\.id and ur\.target_user_id = t\.user_id/);
  });

  it('requires the flag opt-in AND both visibility tiers', () => {
    expect(fn).toMatch(/g\.ps -> 'flags_on_avatar' = 'true'::jsonb/);
    expect(fn).toMatch(
      /resolve_profile_field_visibility\(\s*t\.ps, 'flags_visibility', 'flags_public', 'public'\)/,
    );
    expect(fn).toMatch(/g\.profile_vis = 'community' and g\.viewer is not null/);
    expect(fn).toMatch(/g\.flags_vis = 'community' and g\.viewer is not null/);
  });

  it('never allows the hanky pin for a signed-out viewer', () => {
    expect(fn).toMatch(/g\.viewer is not null and g\.ps -> 'hanky_on_avatar' = 'true'::jsonb/);
  });

  it('is not executable by PUBLIC', () => {
    expect(sql).toMatch(/revoke all on function public\.avatar_decor\(uuid\[\]\) from public;/);
  });
});
