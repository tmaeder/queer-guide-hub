import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { friendsDisplay, groupsDisplay } from '../profileSocialDisplay';

describe('profileSocialDisplay', () => {
  it('defaults keep today’s behaviour: friends as a count, groups as a list', () => {
    expect(friendsDisplay({})).toBe('count');
    expect(groupsDisplay({})).toBe('list');
    expect(friendsDisplay(null)).toBe('count');
    expect(groupsDisplay(undefined)).toBe('list');
  });

  it('reads valid choices and ignores anything else', () => {
    expect(friendsDisplay({ friends_display: 'hidden' })).toBe('hidden');
    expect(friendsDisplay({ friends_display: 'list' })).toBe('list');
    expect(friendsDisplay({ friends_display: 'everyone' })).toBe('count');
    expect(groupsDisplay({ groups_display: 'count' })).toBe('count');
    expect(groupsDisplay({ groups_display: 'hidden' })).toBe('hidden');
    expect(groupsDisplay({ groups_display: 'everything' })).toBe('list');
  });
});

const MIGRATION = '99991797022792_profile_social_display';
const raw = readFileSync(resolve(process.cwd(), `supabase/migrations/${MIGRATION}.sql`), 'utf8');
// The header quotes what it describes; assert against code only.
const sql = raw
  .split('\n')
  .filter((l) => !l.trim().startsWith('--'))
  .join('\n');

function fn(name: string): string {
  const start = sql.indexOf(`create or replace function ${name}(`);
  expect(start, `${name} is defined`).toBeGreaterThan(-1);
  return sql.slice(start, sql.indexOf('$function$;', start));
}

describe(`migration ${MIGRATION}`, () => {
  const gate = fn('api_private.profile_social_access');
  const counts = fn('public.get_user_social_counts');
  const groups = fn('api_private.get_user_groups');

  it('the gate uses the same defaults as the client', () => {
    expect(gate).toMatch(/v_fd not in \('list', 'count', 'hidden'\) then v_fd := 'count'/);
    expect(gate).toMatch(/v_gd not in \('list', 'count', 'hidden'\) then v_gd := 'list'/);
  });

  it('the gate keeps block, profile_visibility and social_visibility before answering', () => {
    const block = gate.indexOf("relationship_type = 'block'");
    const answer = gate.lastIndexOf("jsonb_build_object('full', false");
    expect(block).toBeGreaterThan(-1);
    expect(block).toBeLessThan(answer);
    expect(gate).toMatch(/v_profile = 'friends' and not v_friend/);
    expect(gate).toMatch(
      /resolve_profile_field_visibility\(\s*v_ps, 'social_visibility', 'social_public', 'community'\)/,
    );
  });

  it('counts: a hidden choice skips the count for non-owners', () => {
    expect(counts).toMatch(/api_private\.profile_social_access\(p_user_id\)/);
    expect(counts).toMatch(/if v_full or v_fd <> 'hidden' then/);
    expect(counts).toMatch(/if v_full or v_gd <> 'hidden' then/);
    expect(counts).not.toMatch(/jsonb_agg|array_agg/);
  });

  it('group list: empty unless the member lists groups', () => {
    expect(groups).toMatch(/api_private\.profile_social_access\(p_user_id\)/);
    expect(groups).toMatch(/v_access ->> 'groups_display' <> 'list'/);
    const guard = groups.indexOf("<> 'list'");
    expect(groups.slice(guard, guard + 80)).toMatch(/return '\[\]'::jsonb;/);
  });

  it('the gate is not executable from the browser', () => {
    expect(sql).toMatch(
      /revoke all on function api_private\.profile_social_access\(uuid\) from public, anon, authenticated;/,
    );
    expect(sql).not.toMatch(
      /grant execute on function api_private\.profile_social_access\(uuid\) to (anon|authenticated)/,
    );
  });

  it('friend list: empty unless the member lists friends', () => {
    const friends = fn('public.get_user_friends');
    expect(friends).toMatch(/api_private\.profile_social_access\(p_user_id\)/);
    expect(friends).toMatch(
      /not v_full and v_access ->> 'friends_display' <> 'list' then\s+return '\[\]'::jsonb;/,
    );
  });

  it('friend list: each friend must consent, and blocks and test accounts are left out', () => {
    const friends = fn('public.get_user_friends');
    // The friend's own gate decides whether this viewer may see them listed.
    expect(friends).toMatch(
      /api_private\.profile_social_access\(f\.friend_id\) ->> 'friends_display',\s+'hidden'\) <> 'hidden'/,
    );
    expect(friends).toMatch(/b\.user_id = v_viewer and b\.target_user_id = f\.friend_id/);
    expect(friends).toMatch(/b\.user_id = p_user_id and b\.target_user_id = f\.friend_id/);
    expect(friends).toMatch(/not api_private\.test_account_hidden\(f\.friend_id\)/);
    // Names and avatars only, capped.
    expect(friends).toMatch(/limit 200/);
    expect(friends).not.toMatch(/'email'|'phone'|date_of_birth/);
  });
});
