import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const MIGRATION = '99991796562950_user_social_counts';
const raw = readFileSync(resolve(process.cwd(), `supabase/migrations/${MIGRATION}.sql`), 'utf8');
// The header quotes the gates it describes; assert against code only.
const sql = raw
  .split('\n')
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n');
const body = sql.slice(sql.indexOf('create or replace function'), sql.indexOf('$function$;'));

describe(`migration ${MIGRATION}`, () => {
  it('is SECURITY DEFINER with an empty search_path and reads the viewer from auth.uid()', () => {
    expect(body).toMatch(/security definer/);
    expect(body).toMatch(/set search_path to ''/);
    expect(body).toMatch(/v_viewer\s+uuid := auth\.uid\(\)/);
    expect(body).not.toMatch(/p_viewer/);
  });

  it('returns NULL to a blocked viewer before counting', () => {
    const block = body.indexOf("relationship_type = 'block'");
    const count = body.indexOf('with owner_friends');
    expect(block).toBeGreaterThan(-1);
    expect(block).toBeLessThan(count);
    expect(body.slice(block, count)).toMatch(/return null;/);
  });

  it('enforces profile_visibility and social_visibility for non-owners', () => {
    expect(body).toMatch(/v_profile = 'private'/);
    expect(body).toMatch(/v_profile = 'friends' and not v_friend/);
    expect(body).toMatch(
      /resolve_profile_field_visibility\(\s*v_ps, 'social_visibility', 'social_public', 'community'\)/,
    );
    expect(body).toMatch(/v_social = 'friends' and v_friend/);
  });

  it('excludes blocked friends from the count', () => {
    const vf = body.slice(body.indexOf('visible_friends as'));
    expect(vf).toMatch(/not exists[\s\S]*relationship_type = 'block'/);
  });

  it('returns counts only, never ids', () => {
    expect(body).toMatch(/jsonb_build_object\('friends', v_friends, 'mutual', v_mutual\)/);
    expect(body).not.toMatch(/jsonb_agg|array_agg/);
  });

  it('grants no editor-style role and keeps anon on the public tier', () => {
    expect(sql).toMatch(
      /revoke all on function public\.get_user_social_counts\(uuid\) from public;/,
    );
    expect(sql).not.toMatch(/to editor|to moderator/);
  });
});
