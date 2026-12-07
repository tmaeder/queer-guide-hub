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
const norm = (x: string) => x.replace(/\s+/g, ' ');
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

  it('keeps the hanky opt-in on intimate_profiles, off by default', () => {
    expect(norm(sql)).toContain(
      'alter table public.intimate_profiles add column if not exists hanky_on_avatar boolean not null default false;',
    );
  });

  it('allows the hanky pin only to an eligible viewer, for an approved opted-in wearer', () => {
    const n = norm(fn);
    expect(n).toContain(
      'coalesce( g.viewer is not null and api_private.is_intimate_eligible(g.viewer)',
    );
    expect(n).toContain('ip.id = g.user_id and ip.hanky_on_avatar');
    expect(n).toContain('ip.opted_in_at is not null');
    expect(n).toContain("ip.moderation_status = 'approved'), false)");
  });

  it('never reads the hanky opt-in from privacy_settings (every member can read it)', () => {
    expect(fn).not.toContain("'hanky_on_avatar'");
  });

  it('is not executable by PUBLIC', () => {
    expect(sql).toMatch(/revoke all on function public\.avatar_decor\(uuid\[\]\) from public;/);
  });

  it('denies by default when the opt-in or tiers fail', () => {
    expect(norm(fn)).toContain("else '{}'::text[] end");
  });

  it('blocks in both directions, and only for a signed-in viewer', () => {
    expect(norm(fn)).toContain(
      "where not exists ( select 1 from public.user_relationships ur where v.id is not null and ur.relationship_type = 'block'",
    );
  });

  it('applies the full owner / profile tier / flags tier gate', () => {
    expect(norm(fn)).toContain(
      "g.is_owner or ((g.profile_vis = 'public' or (g.profile_vis = 'community' and g.viewer is not null) or (g.profile_vis = 'friends' and g.is_friend)) and (g.flags_vis = 'public' or (g.flags_vis = 'community' and g.viewer is not null) or (g.flags_vis = 'friends' and g.is_friend)))",
    );
  });

  it('defines owner and friend only for a signed-in viewer', () => {
    expect(norm(fn)).toContain('(v.id is not null and v.id = t.user_id) as is_owner');
    expect(norm(fn)).toContain(
      '(v.id is not null and v.id <> t.user_id and public.are_friends(v.id, t.user_id)) as is_friend',
    );
  });

  it('grants only to anon, authenticated and service_role', () => {
    const n = norm(sql);
    expect(n).toContain(
      'revoke all on function public.avatar_decor(uuid[]) from public; grant execute on function public.avatar_decor(uuid[]) to anon, authenticated, service_role;',
    );
    expect(n).not.toContain('to public');
  });
});
